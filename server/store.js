'use strict';
// Stockage SQLite (module intégré node:sqlite). Toutes les requêtes sur les enregistrements sont filtrées par user_id.
const { DatabaseSync } = require('node:sqlite');
const sec = require('./security');

const TABLES = new Set(['kv', 'subjects', 'homework', 'events', 'grades', 'docs', 'revs', 'slots', 'annales', 'archives', 'cards', 'quizzes', 'tries', 'focus']);
const PK = t => (t === 'kv' ? 'k' : 'id');
const MAX_RECORDS = 20000;

function openStore(path, master) {
  const db = new DatabaseSync(path);
  db.exec(`PRAGMA foreign_keys=ON;
  CREATE TABLE IF NOT EXISTS users(id TEXT PRIMARY KEY,email_hash TEXT UNIQUE NOT NULL,email_enc TEXT NOT NULL,pw_hash TEXT NOT NULL,minor INTEGER NOT NULL DEFAULT 0,parent_consent INTEGER NOT NULL DEFAULT 0,consent_at INTEGER NOT NULL,created_at INTEGER NOT NULL,is_admin INTEGER NOT NULL DEFAULT 0,must_change INTEGER NOT NULL DEFAULT 0);
  CREATE TABLE IF NOT EXISTS sessions(token_hash TEXT PRIMARY KEY,user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,created_at INTEGER NOT NULL,expires_at INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS records(user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,tbl TEXT NOT NULL,id TEXT NOT NULL,data TEXT NOT NULL,updated_at INTEGER NOT NULL,PRIMARY KEY(user_id,tbl,id));
  CREATE TABLE IF NOT EXISTS throttle(key TEXT PRIMARY KEY,fails INTEGER NOT NULL,first_at INTEGER NOT NULL,locked_until INTEGER NOT NULL DEFAULT 0);
  CREATE TABLE IF NOT EXISTS retired_admin(email_hash TEXT PRIMARY KEY);
  CREATE TABLE IF NOT EXISTS admin_log(id INTEGER PRIMARY KEY AUTOINCREMENT,at INTEGER NOT NULL,admin_enc TEXT NOT NULL,action TEXT NOT NULL,target_enc TEXT NOT NULL);`);
  // Bases créées avant l'administrateur modifiable : on ajoute les deux colonnes sans toucher aux données.
  const cols = db.prepare('PRAGMA table_info(users)').all().map(c => c.name);
  if (!cols.includes('is_admin')) db.exec('ALTER TABLE users ADD COLUMN is_admin INTEGER NOT NULL DEFAULT 0');
  if (!cols.includes('must_change')) db.exec('ALTER TABLE users ADD COLUMN must_change INTEGER NOT NULL DEFAULT 0');
  if (!cols.includes('blocked')) db.exec('ALTER TABLE users ADD COLUMN blocked INTEGER NOT NULL DEFAULT 0');
  db.exec('CREATE TABLE IF NOT EXISTS settings(k TEXT PRIMARY KEY,v TEXT NOT NULL)'); // réglages modifiables depuis /admin (ex. niveaux)
  // --- v4 : profils (rôles), essai gratuit, abonnements ---
  const addCol = (name, ddl) => { if (!cols.includes(name)) db.exec('ALTER TABLE users ADD COLUMN ' + name + ' ' + ddl); };
  addCol('role', "TEXT NOT NULL DEFAULT 'eleve'");
  addCol('name_enc', 'TEXT');
  addCol('profile', 'TEXT');
  addCol('trial_ends_at', 'INTEGER');
  addCol('paid_until', 'INTEGER NOT NULL DEFAULT 0');
  addCol('establishment_id', 'TEXT');
  db.exec("UPDATE users SET role='admin_general' WHERE is_admin=1 AND role='eleve'");
  // Comptes créés avant l'abonnement : 30 jours d'essai à partir de la migration (aucun compte n'est coupé du jour au lendemain).
  db.prepare('UPDATE users SET trial_ends_at=? WHERE trial_ends_at IS NULL AND is_admin=0').run(Date.now() + 30 * 864e5);
  require('./school-store').init(db);
  const q = s => db.prepare(s);
  const aad = (u, t, id) => `${u}|${t}|${id}`;
  const logKey = sec.userKey(master, 'admin-log'); // le journal contient des e-mails : il est chiffré comme le reste
  const logEnc = x => sec.encrypt(logKey, String(x), 'admin-log'), logDec = x => sec.decrypt(logKey, x, 'admin-log');
  const S = {
    db, TABLES, PK,
    userByEmail: email => q('SELECT * FROM users WHERE email_hash=?').get(sec.emailHash(master, email)),
    userById: id => q('SELECT * FROM users WHERE id=?').get(id),
    createUser(u) {
      q('INSERT INTO users(id,email_hash,email_enc,pw_hash,minor,parent_consent,consent_at,created_at,is_admin,must_change,role,name_enc,profile,trial_ends_at,paid_until,establishment_id) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,0,?)')
        .run(u.id, sec.emailHash(master, u.email), sec.encrypt(sec.userKey(master, 'email'), u.email, 'email'), u.pwHash, u.minor ? 1 : 0, u.parentConsent ? 1 : 0, u.now, u.now, u.admin ? 1 : 0, u.mustChange ? 1 : 0,
          u.role || (u.admin ? 'admin_general' : 'eleve'), u.name ? sec.encrypt(sec.userKey(master, 'name'), u.name, 'name') : null, u.profile ? JSON.stringify(u.profile) : null, u.trialEndsAt ?? null, u.establishmentId || null);
    },
    nameOf: row => (row && row.name_enc ? sec.decrypt(sec.userKey(master, 'name'), row.name_enc, 'name') : ''),
    setProfile: (id, name, profile) => q('UPDATE users SET name_enc=?,profile=? WHERE id=?').run(name ? sec.encrypt(sec.userKey(master, 'name'), name, 'name') : null, profile ? JSON.stringify(profile) : null, id),
    setEstablishment: (id, est) => q('UPDATE users SET establishment_id=? WHERE id=?').run(est || null, id),
    setRole: (id, role) => q('UPDATE users SET role=? WHERE id=?').run(role, id),
    setPaidUntil: (id, t) => q('UPDATE users SET paid_until=? WHERE id=?').run(t, id),
    setTrialEnd: (id, t) => q('UPDATE users SET trial_ends_at=? WHERE id=?').run(t, id),
    setEmail: (id, email) => q('UPDATE users SET email_hash=?,email_enc=? WHERE id=?').run(sec.emailHash(master, email), sec.encrypt(sec.userKey(master, 'email'), email, 'email'), id),
    setAdmin: (id, on) => { q('UPDATE users SET is_admin=? WHERE id=?').run(on ? 1 : 0, id); if (on) q("UPDATE users SET role='admin_general' WHERE id=?").run(id); },
    adminCount: () => q('SELECT COUNT(*) n FROM users WHERE is_admin=1').get().n,
    // Anciennes adresses d'administrateur (changées depuis) : la variable PLATUD_ADMIN_EMAILS ne doit plus leur donner de droits,
    // sinon n'importe qui pourrait s'inscrire avec l'ancienne adresse et devenir administrateur.
    retireAdminEmail: email => q('INSERT OR IGNORE INTO retired_admin VALUES(?)').run(sec.emailHash(master, email)),
    isRetiredAdminEmail: email => !!q('SELECT 1 FROM retired_admin WHERE email_hash=?').get(sec.emailHash(master, email)),
    emailOf: row => sec.decrypt(sec.userKey(master, 'email'), row.email_enc, 'email'),
    setPassword: (id, h) => q('UPDATE users SET pw_hash=?,must_change=0 WHERE id=?').run(h, id), // un nouveau mot de passe lève l'obligation de changer
    setBlocked: (id, b) => q('UPDATE users SET blocked=? WHERE id=?').run(b ? 1 : 0, id),
    getSetting: k => { const r = q('SELECT v FROM settings WHERE k=?').get(k); try { return r ? JSON.parse(r.v) : null; } catch { return null; } },
    setSetting: (k, v) => q('INSERT INTO settings(k,v) VALUES(?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v').run(k, JSON.stringify(v)),
    delSetting: k => q('DELETE FROM settings WHERE k=?').run(k),
    deleteUser: id => q('DELETE FROM users WHERE id=?').run(id), // cascade : sessions et enregistrements
    addSession(tokenHash, userId, now, ttl) {
      q('DELETE FROM sessions WHERE expires_at<?').run(now);
      q('DELETE FROM sessions WHERE token_hash IN (SELECT token_hash FROM sessions WHERE user_id=? ORDER BY created_at DESC LIMIT -1 OFFSET 4)').run(userId);
      q('INSERT INTO sessions VALUES(?,?,?,?)').run(tokenHash, userId, now, now + ttl);
    },
    sessionUser: (tokenHash, now) => (q('SELECT s.user_id FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token_hash=? AND s.expires_at>? AND u.blocked=0').get(tokenHash, now) || {}).user_id || null,
    dropSession: th => q('DELETE FROM sessions WHERE token_hash=?').run(th),
    dropUserSessions: (id, keep) => q('DELETE FROM sessions WHERE user_id=? AND token_hash<>?').run(id, keep || ''),
    // --- enregistrements : le user_id vient TOUJOURS de la session, jamais de la requête ---
    count: u => q('SELECT COUNT(*) n FROM records WHERE user_id=?').get(u).n,
    put(u, t, id, obj, now) {
      const exists = q('SELECT 1 FROM records WHERE user_id=? AND tbl=? AND id=?').get(u, t, id);
      if (!exists && S.count(u) >= MAX_RECORDS) throw Object.assign(new Error('quota'), { code: 'quota' });
      const data = sec.encrypt(sec.userKey(master, u), JSON.stringify(obj), aad(u, t, id));
      q('INSERT INTO records VALUES(?,?,?,?,?) ON CONFLICT(user_id,tbl,id) DO UPDATE SET data=excluded.data,updated_at=excluded.updated_at').run(u, t, id, data, now);
    },
    get(u, t, id) {
      const r = q('SELECT data FROM records WHERE user_id=? AND tbl=? AND id=?').get(u, t, id);
      if (!r) return null;
      try { return JSON.parse(sec.decrypt(sec.userKey(master, u), r.data, aad(u, t, id))); } catch { return undefined; } // undefined = donnée illisible
    },
    list(u, t) { return q('SELECT id FROM records WHERE user_id=? AND tbl=?').all(u, t).map(r => S.get(u, t, r.id)).filter(x => x); },
    del: (u, t, id) => q('DELETE FROM records WHERE user_id=? AND tbl=? AND id=?').run(u, t, id).changes > 0,
    replaceAll(u, tables, now) {
      db.exec('BEGIN');
      try {
        q('DELETE FROM records WHERE user_id=?').run(u);
        for (const [t, rows] of Object.entries(tables)) for (const o of rows) S.put(u, t, String(o[PK(t)]), o, now);
        db.exec('COMMIT');
      } catch (e) { db.exec('ROLLBACK'); throw e; }
    },
    snapshot(u) { const o = {}; for (const t of TABLES) o[t] = S.list(u, t); return o; },
    // --- administration : uniquement des compteurs et des informations de compte, JAMAIS le contenu scolaire ---
    adminStats(now) {
      const n = (sql, ...a) => q(sql).get(...a).n;
      return {
        users: n('SELECT COUNT(*) n FROM users'),
        minors: n('SELECT COUNT(*) n FROM users WHERE minor=1'),
        newLast7d: n('SELECT COUNT(*) n FROM users WHERE created_at>?', now - 7 * 864e5),
        activeSessions: n('SELECT COUNT(*) n FROM sessions WHERE expires_at>?', now),
        records: n('SELECT COUNT(*) n FROM records'),
        locks: n('SELECT COUNT(*) n FROM throttle WHERE locked_until>?', now)
      };
    },
    adminUsers: now => q(`SELECT u.id,u.email_enc,u.name_enc,u.role,u.establishment_id,u.trial_ends_at,u.paid_until,u.minor,u.parent_consent,u.created_at,u.is_admin,u.blocked,
      (SELECT COUNT(*) FROM records r WHERE r.user_id=u.id) records,
      (SELECT COUNT(*) FROM sessions s WHERE s.user_id=u.id AND s.expires_at>?) sessions
      FROM users u ORDER BY u.created_at DESC`).all(now),
    // Statistiques d'usage : uniquement des compteurs (type de table, jour), jamais le contenu.
    adminAnalytics(now) {
      const since = now - 30 * 864e5, n = (sql, ...a) => q(sql).get(...a).n;
      return {
        tables: q('SELECT tbl,COUNT(*) n FROM records GROUP BY tbl ORDER BY n DESC').all(),
        activity: q('SELECT CAST(updated_at/86400000 AS INTEGER) d,COUNT(*) n FROM records WHERE updated_at>? GROUP BY d').all(since),
        logins: q('SELECT CAST(created_at/86400000 AS INTEGER) d,COUNT(*) n FROM sessions WHERE created_at>? GROUP BY d').all(since),
        activeUsers7d: n('SELECT COUNT(DISTINCT user_id) n FROM records WHERE updated_at>?', now - 7 * 864e5),
        usersWithData: n('SELECT COUNT(DISTINCT user_id) n FROM records'),
        maxRecords: MAX_RECORDS
      };
    },
    adminLocks: now => q('SELECT key,fails,locked_until FROM throttle WHERE locked_until>? ORDER BY locked_until DESC').all(now),
    logAdd: (at, admin, action, target = '') => q('INSERT INTO admin_log(at,admin_enc,action,target_enc) VALUES(?,?,?,?)').run(at, logEnc(admin), action, logEnc(target)),
    logList: (limit = 100) => q('SELECT at,admin_enc,action,target_enc FROM admin_log ORDER BY id DESC LIMIT ?').all(limit).map(r => ({ at: r.at, admin: logDec(r.admin_enc), action: r.action, target: logDec(r.target_enc) })),
    // --- limitation des tentatives ---
    thr: k => q('SELECT * FROM throttle WHERE key=?').get(k),
    thrSet: (k, f, first, lock) => q('INSERT INTO throttle VALUES(?,?,?,?) ON CONFLICT(key) DO UPDATE SET fails=excluded.fails,first_at=excluded.first_at,locked_until=excluded.locked_until').run(k, f, first, lock),
    thrDel: k => q('DELETE FROM throttle WHERE key=?').run(k),
    close: () => db.close()
  };
  Object.assign(S, require('./school-store').methods(db, sec, master, S));
  return S;
}
module.exports = { openStore, TABLES, PK, MAX_RECORDS };

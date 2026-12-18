'use strict';
// Stockage scolaire et facturation de Platud (SQLite). Toutes les fonctions sont des requêtes simples ;
// les règles d'accès (qui peut voir quoi) sont appliquées dans server/school.js et server/app.js.

function init(db) {
  db.exec(`
  CREATE TABLE IF NOT EXISTS establishments(id TEXT PRIMARY KEY,name TEXT NOT NULL,code TEXT UNIQUE NOT NULL,created_at INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS classes(id TEXT PRIMARY KEY,est_id TEXT,teacher_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,name TEXT NOT NULL,level TEXT NOT NULL DEFAULT '',periods TEXT NOT NULL DEFAULT 'T1,T2,T3',join_code TEXT UNIQUE NOT NULL,created_at INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS class_students(class_id TEXT NOT NULL REFERENCES classes(id) ON DELETE CASCADE,student_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,joined_at INTEGER NOT NULL,PRIMARY KEY(class_id,student_id));
  CREATE TABLE IF NOT EXISTS class_subjects(id TEXT PRIMARY KEY,class_id TEXT NOT NULL REFERENCES classes(id) ON DELETE CASCADE,name TEXT NOT NULL,coef REAL NOT NULL DEFAULT 1);
  CREATE TABLE IF NOT EXISTS proposals(id TEXT PRIMARY KEY,class_id TEXT NOT NULL REFERENCES classes(id) ON DELETE CASCADE,subject_id TEXT NOT NULL REFERENCES class_subjects(id) ON DELETE CASCADE,student_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,period TEXT NOT NULL,title TEXT NOT NULL DEFAULT '',value REAL NOT NULL,status TEXT NOT NULL,final_value REAL,proposed_at INTEGER NOT NULL,due_at INTEGER,decided_at INTEGER,decided_by TEXT,comment TEXT NOT NULL DEFAULT '');
  CREATE TABLE IF NOT EXISTS grade_history(id INTEGER PRIMARY KEY AUTOINCREMENT,proposal_id TEXT NOT NULL,at INTEGER NOT NULL,actor TEXT NOT NULL,action TEXT NOT NULL,old_value REAL,new_value REAL,comment TEXT NOT NULL DEFAULT '');
  CREATE TABLE IF NOT EXISTS appreciations(class_id TEXT NOT NULL REFERENCES classes(id) ON DELETE CASCADE,student_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,period TEXT NOT NULL,text TEXT NOT NULL,updated_at INTEGER NOT NULL,PRIMARY KEY(class_id,student_id,period));
  CREATE TABLE IF NOT EXISTS bulletins_published(class_id TEXT NOT NULL REFERENCES classes(id) ON DELETE CASCADE,period TEXT NOT NULL,published_at INTEGER NOT NULL,PRIMARY KEY(class_id,period));
  CREATE TABLE IF NOT EXISTS announcements(id TEXT PRIMARY KEY,class_id TEXT,est_id TEXT,author_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,title TEXT NOT NULL,body TEXT NOT NULL,created_at INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS parent_links(parent_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,student_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,created_at INTEGER NOT NULL,PRIMARY KEY(parent_id,student_id));
  CREATE TABLE IF NOT EXISTS link_codes(code_hash TEXT PRIMARY KEY,student_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,expires_at INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS notifications(id INTEGER PRIMARY KEY AUTOINCREMENT,user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,title TEXT NOT NULL,body TEXT NOT NULL,created_at INTEGER NOT NULL,read INTEGER NOT NULL DEFAULT 0);
  CREATE TABLE IF NOT EXISTS payments(id TEXT PRIMARY KEY,user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,plan TEXT NOT NULL,amount INTEGER NOT NULL,currency TEXT NOT NULL DEFAULT 'XOF',provider TEXT NOT NULL,provider_ref TEXT UNIQUE NOT NULL,provider_tx TEXT UNIQUE,status TEXT NOT NULL,days INTEGER NOT NULL,created_at INTEGER NOT NULL,updated_at INTEGER NOT NULL,confirmed_at INTEGER);
  CREATE TABLE IF NOT EXISTS sub_log(id INTEGER PRIMARY KEY AUTOINCREMENT,at INTEGER NOT NULL,user_id TEXT,event TEXT NOT NULL,detail TEXT NOT NULL DEFAULT '');
  CREATE INDEX IF NOT EXISTS idx_prop_student ON proposals(student_id);
  CREATE INDEX IF NOT EXISTS idx_prop_class ON proposals(class_id,status);
  CREATE INDEX IF NOT EXISTS idx_notif_user ON notifications(user_id,read);
  CREATE INDEX IF NOT EXISTS idx_pay_user ON payments(user_id);`);
}

function methods(db, sec, master, S) {
  const q = s => db.prepare(s);
  const nm = id => { const r = S.userById(id); return r ? (S.nameOf(r) || S.emailOf(r)) : ''; };
  const hashCode = c => sec.sha256('linkcode|' + String(c).toUpperCase());
  return {
    displayName: nm,
    // ---- établissements ----
    createEst: (id, name, code, now) => q('INSERT INTO establishments VALUES(?,?,?,?)').run(id, name, code, now),
    estById: id => q('SELECT * FROM establishments WHERE id=?').get(id),
    estByCode: code => q('SELECT * FROM establishments WHERE code=?').get(String(code).toUpperCase()),
    listEsts: () => q('SELECT e.*,(SELECT COUNT(*) FROM users u WHERE u.establishment_id=e.id) members FROM establishments e ORDER BY e.created_at DESC').all(),
    estMembers: id => q('SELECT id,email_enc,name_enc,role,created_at,blocked FROM users WHERE establishment_id=? ORDER BY role,created_at').all(id),
    estSchoolAdmins: id => q("SELECT id,email_enc,name_enc FROM users WHERE establishment_id=? AND role='admin_secondaire'").all(id),
    // ---- classes ----
    createClass: c => q('INSERT INTO classes VALUES(?,?,?,?,?,?,?,?)').run(c.id, c.estId || null, c.teacherId, c.name, c.level || '', c.periods || 'T1,T2,T3', c.joinCode, c.now),
    classById: id => q('SELECT * FROM classes WHERE id=?').get(id),
    classByCode: code => q('SELECT * FROM classes WHERE join_code=?').get(String(code).toUpperCase()),
    classesOfTeacher: t => q('SELECT c.*,(SELECT COUNT(*) FROM class_students s WHERE s.class_id=c.id) students FROM classes c WHERE teacher_id=? ORDER BY created_at DESC').all(t),
    classesOfEst: e => q('SELECT c.*,(SELECT COUNT(*) FROM class_students s WHERE s.class_id=c.id) students FROM classes c WHERE est_id=? ORDER BY created_at DESC').all(e),
    classesOfStudent: s => q('SELECT c.* FROM classes c JOIN class_students cs ON cs.class_id=c.id WHERE cs.student_id=? ORDER BY c.name').all(s),
    delClass: id => q('DELETE FROM classes WHERE id=?').run(id).changes > 0,
    setClassEst: (id, est) => q('UPDATE classes SET est_id=? WHERE id=?').run(est || null, id),
    addStudent: (cid, sid, now) => q('INSERT OR IGNORE INTO class_students VALUES(?,?,?)').run(cid, sid, now).changes > 0,
    removeStudent: (cid, sid) => q('DELETE FROM class_students WHERE class_id=? AND student_id=?').run(cid, sid).changes > 0,
    isInClass: (cid, sid) => !!q('SELECT 1 FROM class_students WHERE class_id=? AND student_id=?').get(cid, sid),
    classStudentIds: cid => q('SELECT student_id FROM class_students WHERE class_id=? ORDER BY joined_at').all(cid).map(r => r.student_id),
    // ---- matières ----
    addSubject: (id, cid, name, coef) => q('INSERT INTO class_subjects VALUES(?,?,?,?)').run(id, cid, name, coef),
    subjectsOfClass: cid => q('SELECT * FROM class_subjects WHERE class_id=? ORDER BY name').all(cid),
    subjectById: id => q('SELECT * FROM class_subjects WHERE id=?').get(id),
    delSubject: id => q('DELETE FROM class_subjects WHERE id=?').run(id).changes > 0,
    setCoef: (id, coef) => q('UPDATE class_subjects SET coef=? WHERE id=?').run(coef, id),
    // ---- propositions de notes ----
    addProposal: p => q('INSERT INTO proposals VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)').run(p.id, p.classId, p.subjectId, p.studentId, p.period, p.title || '', p.value, p.status, p.finalValue ?? null, p.at, p.dueAt ?? null, p.decidedAt ?? null, p.decidedBy ?? null, p.comment || ''),
    proposalById: id => q('SELECT * FROM proposals WHERE id=?').get(id),
    proposalsOfClass: (cid, status) => (status ? q('SELECT * FROM proposals WHERE class_id=? AND status=? ORDER BY proposed_at').all(cid, status) : q('SELECT * FROM proposals WHERE class_id=? ORDER BY proposed_at DESC').all(cid)),
    pendingForTeacher: t => q("SELECT p.* FROM proposals p JOIN classes c ON c.id=p.class_id WHERE c.teacher_id=? AND p.status='pending' ORDER BY p.proposed_at").all(t),
    proposalsOfStudent: s => q('SELECT * FROM proposals WHERE student_id=? ORDER BY proposed_at DESC').all(s),
    decideProposal: (id, status, finalValue, at, by, comment) => q('UPDATE proposals SET status=?,final_value=?,decided_at=?,decided_by=?,comment=? WHERE id=?').run(status, finalValue, at, by, comment || '', id),
    // Validation automatique : une proposition en attente depuis plus de 7 jours est validée par le système (règle de la mission).
    dueProposals: now => q("SELECT * FROM proposals WHERE status='pending' AND due_at<=?").all(now),
    officialGrades: (cid, sid) => q("SELECT * FROM proposals WHERE class_id=? AND student_id=? AND status IN ('validated','corrected','auto_validated') ORDER BY proposed_at").all(cid, sid),
    histAdd: (pid, at, actor, action, oldV, newV, comment) => q('INSERT INTO grade_history(proposal_id,at,actor,action,old_value,new_value,comment) VALUES(?,?,?,?,?,?,?)').run(pid, at, actor, action, oldV ?? null, newV ?? null, comment || ''),
    histOf: pid => q('SELECT at,actor,action,old_value,new_value,comment FROM grade_history WHERE proposal_id=? ORDER BY id').all(pid),
    // ---- appréciations et bulletins ----
    setAppreciation: (cid, sid, period, text, now) => q('INSERT INTO appreciations VALUES(?,?,?,?,?) ON CONFLICT(class_id,student_id,period) DO UPDATE SET text=excluded.text,updated_at=excluded.updated_at').run(cid, sid, period, text, now),
    appreciation: (cid, sid, period) => (q('SELECT text FROM appreciations WHERE class_id=? AND student_id=? AND period=?').get(cid, sid, period) || {}).text || '',
    publishBulletin: (cid, period, now) => q('INSERT INTO bulletins_published VALUES(?,?,?) ON CONFLICT(class_id,period) DO UPDATE SET published_at=excluded.published_at').run(cid, period, now),
    publishedAt: (cid, period) => (q('SELECT published_at FROM bulletins_published WHERE class_id=? AND period=?').get(cid, period) || {}).published_at || 0,
    publishedPeriods: cid => q('SELECT period,published_at FROM bulletins_published WHERE class_id=?').all(cid),
    // ---- annonces ----
    addAnnouncement: a => q('INSERT INTO announcements VALUES(?,?,?,?,?,?,?)').run(a.id, a.classId || null, a.estId || null, a.authorId, a.title, a.body, a.now),
    annsOfClasses: ids => ids.length ? q(`SELECT * FROM announcements WHERE class_id IN (${ids.map(() => '?').join(',')}) ORDER BY created_at DESC LIMIT 50`).all(...ids) : [],
    annsOfEst: e => q('SELECT * FROM announcements WHERE est_id=? AND class_id IS NULL ORDER BY created_at DESC LIMIT 50').all(e),
    annsOfTeacher: t => q('SELECT * FROM announcements WHERE author_id=? ORDER BY created_at DESC LIMIT 50').all(t),
    // ---- parents ----
    newLinkCode: (sid, code, expires) => { q('DELETE FROM link_codes WHERE student_id=?').run(sid); q('INSERT INTO link_codes VALUES(?,?,?)').run(hashCode(code), sid, expires); },
    consumeLinkCode: (code, now) => {
      const r = q('SELECT * FROM link_codes WHERE code_hash=? AND expires_at>?').get(hashCode(code), now);
      if (r) q('DELETE FROM link_codes WHERE code_hash=?').run(r.code_hash);
      return r ? r.student_id : null;
    },
    linkParent: (pid, sid, now) => q('INSERT OR IGNORE INTO parent_links VALUES(?,?,?)').run(pid, sid, now).changes > 0,
    unlinkParent: (pid, sid) => q('DELETE FROM parent_links WHERE parent_id=? AND student_id=?').run(pid, sid).changes > 0,
    childrenOf: pid => q('SELECT student_id FROM parent_links WHERE parent_id=? ORDER BY created_at').all(pid).map(r => r.student_id),
    parentsOf: sid => q('SELECT parent_id FROM parent_links WHERE student_id=?').all(sid).map(r => r.parent_id),
    isLinked: (pid, sid) => !!q('SELECT 1 FROM parent_links WHERE parent_id=? AND student_id=?').get(pid, sid),
    // ---- notifications ----
    notify: (uid, title, body, now) => q('INSERT INTO notifications(user_id,title,body,created_at) VALUES(?,?,?,?)').run(uid, String(title).slice(0, 120), String(body).slice(0, 500), now),
    notifsOf: (uid, limit = 50) => q('SELECT id,title,body,created_at,read FROM notifications WHERE user_id=? ORDER BY id DESC LIMIT ?').all(uid, limit),
    unreadCount: uid => q('SELECT COUNT(*) n FROM notifications WHERE user_id=? AND read=0').get(uid).n,
    readNotifs: uid => q('UPDATE notifications SET read=1 WHERE user_id=?').run(uid),
    // ---- paiements et abonnements ----
    addPayment: p => q('INSERT INTO payments(id,user_id,plan,amount,currency,provider,provider_ref,provider_tx,status,days,created_at,updated_at,confirmed_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)').run(p.id, p.userId, p.plan, p.amount, p.currency || 'XOF', p.provider, p.ref, null, 'pending', p.days, p.now, p.now, null),
    paymentByRef: ref => q('SELECT * FROM payments WHERE provider_ref=?').get(ref),
    paymentById: id => q('SELECT * FROM payments WHERE id=?').get(id),
    paymentsOfUser: u => q('SELECT id,plan,amount,currency,provider,provider_ref ref,status,days,created_at,confirmed_at FROM payments WHERE user_id=? ORDER BY created_at DESC LIMIT 50').all(u),
    pendingOfUser: (u, now) => q("SELECT * FROM payments WHERE user_id=? AND status='pending' AND created_at>?").all(u, now - 30 * 60e3),
    markPayment: (id, status, tx, now) => q('UPDATE payments SET status=?,provider_tx=COALESCE(?,provider_tx),updated_at=?,confirmed_at=CASE WHEN ?=\'confirmed\' THEN ? ELSE confirmed_at END WHERE id=?').run(status, tx || null, now, status, now, id),
    expirePayments: now => q("UPDATE payments SET status='expired',updated_at=? WHERE status='pending' AND created_at<=?").run(now, now - 30 * 60e3).changes,
    txUsed: tx => !!q('SELECT 1 FROM payments WHERE provider_tx=?').get(tx),
    adminPayments: (limit = 200) => q('SELECT * FROM payments ORDER BY created_at DESC LIMIT ?').all(limit),
    subLogAdd: (at, uid, event, detail = '') => q('INSERT INTO sub_log(at,user_id,event,detail) VALUES(?,?,?,?)').run(at, uid || null, event, String(detail).slice(0, 300)),
    subLogList: (limit = 100) => q('SELECT at,user_id,event,detail FROM sub_log ORDER BY id DESC LIMIT ?').all(limit),
    billingStats: now => {
      const n = (sql, ...a) => q(sql).get(...a).n;
      const pay = ["role IN ('eleve','etudiant','enseignant','parent')"];
      return {
        trial: n(`SELECT COUNT(*) n FROM users WHERE ${pay[0]} AND paid_until<=? AND trial_ends_at>?`, now, now),
        active: n(`SELECT COUNT(*) n FROM users WHERE ${pay[0]} AND paid_until>?`, now),
        expired: n(`SELECT COUNT(*) n FROM users WHERE ${pay[0]} AND paid_until<=? AND COALESCE(trial_ends_at,0)<=?`, now, now),
        revenue30d: n("SELECT COALESCE(SUM(amount),0) n FROM payments WHERE status='confirmed' AND confirmed_at>?", now - 30 * 864e5),
        pendingPayments: n("SELECT COUNT(*) n FROM payments WHERE status='pending'"),
        byRole: q(`SELECT role,COUNT(*) n FROM users GROUP BY role`).all()
      };
    }
  };
}
module.exports = { init, methods };

'use strict';
// Serveur Platud : comptes, sessions, enregistrements chiffrés, assistant IA, fichiers statiques. Zéro dépendance.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const sec = require('./security');
const { openStore, TABLES, PK, MAX_RECORDS } = require('./store');
const assistant = require('./core.js');
const billing = require('./billing');
const makeSchool = require('./school');
const { SELF_ROLES, HOME, cleanProfile, str } = require('./profiles');

const MIME = { '.css': 'text/css; charset=utf-8', '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.webp': 'image/webp' };
const STATIC_OK = /^\/(index\.html|sw\.js|manifest\.json|config\.js|favicon\.png|apple-touch-icon\.png|icon-[\w-]+\.png|img\/[\w.-]+|js\/[\w.-]+\.js|robots\.txt|404\.html|admin\.html|admin\.js|(?:connexion|abonnement|enseignant|parent|ecole)\.html|css\/[\w.-]+\.css)$/;
// Images de l'appli que l'administrateur peut remplacer (clé -> [nom, où elle apparaît]). Fichier : img/<clé>.jpg
const IMG = { hero: ['Accueil', 'Écran d\'accueil et choix du niveau'], study: ['Étudiants', 'Espace étudiants et supérieur'], girl: ['Notes', 'Page « Mes notes »'], books: ['Devoirs', 'Page « Devoirs »'], laptop: ['Documents', 'Bibliothèque de documents'], building: ['Profil', 'Inscription et profil'], robot: ['Assistant', 'Assistant Platud'] };
// Niveaux modifiables depuis /admin : chaque niveau est indépendant (titre, phrase, couleur, photo, difficulté des quiz, conseils).
const LEVELS = ['6e', '5e', '4e', '3e', 'Seconde', 'Première', 'Terminale', 'CAP', 'BT', 'BTS', 'Licence', 'Master'];
const cleanLevel = b => {
  const o = {}, str = (v, n) => typeof v === 'string' ? v.trim().slice(0, n) : '';
  if (str(b.t, 60)) o.t = str(b.t, 60); if (str(b.sub, 140)) o.sub = str(b.sub, 140);
  if (/^#[0-9a-f]{6}$/i.test(b.c || '')) o.c = b.c; if (IMG[b.img]) o.img = b.img;
  if (Number.isInteger(b.tier) && b.tier >= 1 && b.tier <= 8) o.tier = b.tier;
  if (Array.isArray(b.tips)) { const t = b.tips.map(x => str(x, 120)).filter(Boolean).slice(0, 6); if (t.length) o.tips = t; }
  return o;
};
const IMG_MAX = 900 * 1024;
const ADMIN_FILE = /^\/admin\.(html|js)$/;
const SPACE_FILE = /^\/(connexion|abonnement|enseignant|parent|ecole)\.html$/;
const PRETTY = { '/': '/connexion.html', '/app': '/index.html', '/connexion': '/connexion.html', '/abonnement': '/abonnement.html', '/enseignant': '/enseignant.html', '/parent': '/parent.html', '/ecole': '/ecole.html', '/admin': '/admin.html' };
// Pages des espaces : aucun script en ligne, aucune ressource externe, pas d'affichage dans un cadre
const SPACE_CSP = "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";
// CSP stricte pour la page admin : aucun script en ligne, aucune ressource externe, pas d'affichage dans un cadre
const ADMIN_CSP = "default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";
const LOCK_TYPE = { i: 'ip', a: 'compte', r: 'inscription' };
const SESSION_TTL = 30 * 864e5;
const LIM = { acct: { max: 5, win: 15 * 60e3, lock: 15 * 60e3 }, ip: { max: 30, win: 15 * 60e3, lock: 15 * 60e3 }, reg: { max: 10, win: 3600e3, lock: 3600e3 } };
const EMAIL = /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,}$/;
const ID = /^[\w.-]{1,64}$/;

function createHandler(opts = {}) {
  const master = sec.parseMasterKey(opts.masterKey || process.env.PLATUD_MASTER_KEY);
  const pepper = opts.pepper ?? process.env.PLATUD_PEPPER ?? '';
  const now = opts.now || Date.now;
  const origins = (opts.allowedOrigins ?? process.env.ALLOWED_ORIGINS ?? '').split(',').map(s => s.trim()).filter(Boolean);
  const trustProxy = opts.trustProxy ?? process.env.TRUST_PROXY === '1';
  // Administrateurs : adresses e-mail séparées par des virgules. Vide = aucun administrateur (la page admin reste fermée).
  const adminSet = new Set((opts.adminEmails ?? process.env.PLATUD_ADMIN_EMAILS ?? '').split(',').map(x => x.trim().toLowerCase()).filter(Boolean));
  const imgDir = opts.imgDir ?? process.env.PLATUD_IMG_DIR ?? null; // images remplacées depuis /admin (l'original de img/ n'est jamais modifié)
  const dbFile = opts.dbPath || process.env.PLATUD_DB || ':memory:';
  const webRoot = opts.webRoot || path.resolve(__dirname, '..');
  const store = openStore(opts.dbPath || process.env.PLATUD_DB || ':memory:', master);
  const dummy = sec.hashPassword('mot de passe factice', pepper); // égalise le temps de réponse si le compte n'existe pas

  // Administrateur = compte marqué is_admin dans la base (l'adresse peut donc changer), ou adresse listée dans PLATUD_ADMIN_EMAILS.
  // Une adresse listée mais abandonnée depuis (changée dans /admin) ne donne plus aucun droit.
  const isAdminRow = row => {
    if (!row) return false;
    if (row.is_admin) return true;
    const email = store.emailOf(row).toLowerCase();
    if (!adminSet.has(email) || store.isRetiredAdminEmail(email)) return false;
    store.setAdmin(row.id, true); // on retient le droit : il survivra à un changement d'adresse
    return true;
  };
  // Compte administrateur par défaut (adresse + mot de passe donnés par l'appelant) : créé une seule fois, tant qu'aucun administrateur n'existe.
  // must_change = 1 : la page /admin demande de changer ce mot de passe tant que ce n'est pas fait.
  const da = opts.defaultAdmin;
  const ready = (async () => {
    for (const e of adminSet) { const r = store.userByEmail(e); if (r && !store.isRetiredAdminEmail(e)) store.setAdmin(r.id, true); }
    if (!da || !da.email || !da.password) return { seeded: false };
    const email = String(da.email).trim().toLowerCase();
    if (!EMAIL.test(email)) throw new Error('Adresse administrateur par défaut invalide : ' + email);
    if (store.adminCount() > 0 || store.userByEmail(email)) return { seeded: false };
    store.createUser({ id: crypto.randomUUID(), email, pwHash: await sec.hashPassword(da.password, pepper), minor: false, parentConsent: false, now: now(), admin: true, mustChange: true });
    return { seeded: true };
  })();
  ready.catch(() => {}); // l'erreur est renvoyée à la première requête (voir handler)

  // ---- limitation des tentatives ----
  const lockedFor = k => { const r = store.thr(k); return r && r.locked_until > now() ? Math.ceil((r.locked_until - now()) / 1000) : 0; };
  function fail(k, cfg) {
    const r = store.thr(k), t = now();
    if (!r || t - r.first_at > cfg.win || (r.locked_until && r.locked_until <= t)) return store.thrSet(k, 1, t, 0);
    const f = r.fails + 1;
    store.thrSet(k, f, r.first_at, f >= cfg.max ? t + cfg.lock : 0);
  }

  const clientIp = req => (trustProxy && req.headers['x-forwarded-for'] ? String(req.headers['x-forwarded-for']).split(',')[0].trim() : req.socket.remoteAddress) || '?';

  function send(res, status, body, extra = {}) {
    const buf = Buffer.from(typeof body === 'string' ? body : JSON.stringify(body));
    res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': buf.length, 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer', ...extra });
    res.end(buf);
  }
  const readBody = (req, max) => new Promise((ok, ko) => {
    let n = 0; const ch = [];
    req.on('data', c => { n += c.length; if (n > max) { ko(Object.assign(new Error('big'), { status: 413 })); req.destroy(); } else ch.push(c); });
    req.on('end', () => { try { ok(ch.length ? JSON.parse(Buffer.concat(ch).toString('utf8')) : {}); } catch { ko(Object.assign(new Error('json'), { status: 400 })); } });
    req.on('error', ko);
  });

  function authUser(req) {
    const m = /^Bearer ([\w-]{20,100})$/.exec(req.headers.authorization || '');
    if (!m) return null;
    const th = sec.sha256(m[1]), id = store.sessionUser(th, now());
    return id ? { id, th } : null;
  }
  const bad = (res, status, error, extra) => send(res, status, { error, ...extra });
  const isObj = o => o && typeof o === 'object' && !Array.isArray(o);
  const schoolApi = makeSchool({ store, send, bad, readBody, now, sec, pepper });
  const readRaw = (req, max) => new Promise((ok, ko) => { let n = 0; const ch = []; req.on('data', c => { n += c.length; if (n > max) { ko(Object.assign(new Error('big'), { status: 413 })); req.destroy(); } else ch.push(c); }); req.on('end', () => ok(Buffer.concat(ch).toString('utf8'))); req.on('error', ko); });

  // ---- administration (réservée aux adresses de PLATUD_ADMIN_EMAILS) ----
  // L'administrateur voit les comptes et des compteurs. Il ne peut JAMAIS lire les notes, devoirs ou documents des élèves.
  async function adminApi(req, res, p, m, uid, adminEmail, auth, ip) {
    if (p === '/api/admin/stats' && m === 'GET') return send(res, 200, store.adminStats(now()));
    if (p === '/api/admin/users' && m === 'GET') {
      const users = store.adminUsers(now()).map(r => {
        const email = store.emailOf(r);
        return { id: r.id, email, name: r.name_enc ? store.nameOf(r) : '', role: r.role, access: billing.access(r, now()), establishmentId: r.establishment_id, minor: !!r.minor, parentConsent: !!r.parent_consent, createdAt: r.created_at, records: r.records, sessions: r.sessions, admin: isAdminRow(r), blocked: !!r.blocked };
      });
      return send(res, 200, { users });
    }
    const u = /^\/api\/admin\/users\/([\w-]{1,64})(\/sessions)?$/.exec(p);
    if (u) {
      const [, id, sub] = u, row = store.userById(id);
      if (!row) return bad(res, 404, 'introuvable');
      const email = store.emailOf(row);
      if (sub && m === 'DELETE') { // déconnecter l'utilisateur de tous ses appareils
        store.dropUserSessions(id); store.logAdd(now(), adminEmail, 'sessions_revoquees', email);
        return send(res, 200, { ok: true });
      }
      if (!sub && m === 'DELETE') { // supprimer le compte : il faut retaper l'adresse e-mail pour confirmer
        const b = await readBody(req, 5e3);
        if (id === uid || isAdminRow(row)) return bad(res, 403, 'suppression_interdite');
        if (String(b.confirm || '').trim().toLowerCase() !== email.toLowerCase()) return bad(res, 400, 'confirmation_incorrecte');
        store.deleteUser(id); store.logAdd(now(), adminEmail, 'compte_supprime', email);
        return send(res, 200, { ok: true });
      }
      return bad(res, 405, 'methode_non_autorisee');
    }
    if (p === '/api/admin/locks' && m === 'GET') {
      const locks = store.adminLocks(now()).map(l => ({ key: l.key, type: LOCK_TYPE[l.key[0]] || '?', fails: l.fails, retryAfter: Math.max(1, Math.ceil((l.locked_until - now()) / 1000)) }));
      return send(res, 200, { locks });
    }
    if (p === '/api/admin/locks' && m === 'DELETE') { // débloquer une IP ou un compte bloqué par la limitation des tentatives
      const b = await readBody(req, 5e3), key = String(b.key || '');
      if (!/^[iar]:[\w.:-]{1,100}$/.test(key)) return bad(res, 400, 'cle_invalide');
      store.thrDel(key); store.logAdd(now(), adminEmail, 'blocage_leve', key);
      return send(res, 200, { ok: true });
    }
    const bl = /^\/api\/admin\/users\/([\w-]{1,64})\/block$/.exec(p);
    if (bl && m === 'POST') {
      const b = await readBody(req, 1e3), row = store.userById(bl[1]);
      if (!row) return bad(res, 404, 'introuvable');
      if (bl[1] === uid || isAdminRow(row)) return bad(res, 403, 'blocage_interdit');
      store.setBlocked(row.id, !!b.blocked); if (b.blocked) store.dropUserSessions(row.id);
      store.logAdd(now(), adminEmail, b.blocked ? 'compte_bloque' : 'compte_debloque', store.emailOf(row)); return send(res, 200, { ok: true });
    }
    if (p === '/api/admin/levels' && m === 'GET') return send(res, 200, { keys: LEVELS, levels: store.getSetting('levels') || {} });
    const lv = /^\/api\/admin\/levels\/([^/]{1,30})$/.exec(p), lk = lv && decodeURIComponent(lv[1]);
    if (lk && LEVELS.includes(lk)) {
      const all = store.getSetting('levels') || {};
      if (m === 'PUT') { const o = cleanLevel(await readBody(req, 6e3)); if (Object.keys(o).length) all[lk] = o; else delete all[lk]; }
      else if (m === 'DELETE') delete all[lk]; else return bad(res, 405, 'methode_non_autorisee');
      store.setSetting('levels', all); store.logAdd(now(), adminEmail, m === 'PUT' ? 'niveau_modifie' : 'niveau_retabli', lk); return send(res, 200, { ok: true });
    }
    if (p === '/api/admin/analytics' && m === 'GET') {
      let dbSize = 0; try { dbSize = fs.statSync(dbFile).size; } catch { /* base en mémoire */ }
      const custom = imgDir ? Object.keys(IMG).filter(k => fs.existsSync(path.join(imgDir, k + '.jpg'))).length : 0;
      return send(res, 200, { ...store.adminAnalytics(now()), system: { uptime: Math.round(process.uptime()), node: process.versions.node, dbSize, rss: process.memoryUsage().rss, imagesEnabled: !!imgDir, customImages: custom } });
    }
    if (p === '/api/admin/images' && m === 'GET') {
      const images = Object.entries(IMG).map(([key, [label, where]]) => {
        const c = imgDir && path.join(imgDir, key + '.jpg'); let st = null, custom = false;
        try { st = fs.statSync(c); custom = true; } catch { try { st = fs.statSync(path.join(webRoot, 'img', key + '.jpg')); } catch { /* illustration dessinée */ } }
        return { key, label, where, custom, size: st ? st.size : 0, updatedAt: st ? Math.round(st.mtimeMs) : 0 };
      });
      return send(res, 200, { enabled: !!imgDir, images });
    }
    const im = /^\/api\/admin\/images\/(\w{1,20})$/.exec(p);
    if (im) {
      const key = im[1]; if (!IMG[key]) return bad(res, 404, 'introuvable');
      if (!imgDir) return bad(res, 501, 'images_non_configurees');
      const file = path.join(imgDir, key + '.jpg');
      if (m === 'PUT') {
        const b = await readBody(req, 1.5e6), buf = Buffer.from(String(b.data || '').replace(/^data:[^,]*,/, ''), 'base64');
        if (buf.length < 100 || buf[0] !== 0xff || buf[1] !== 0xd8 || buf[2] !== 0xff) return bad(res, 400, 'image_invalide'); // JPEG uniquement
        if (buf.length > IMG_MAX) return bad(res, 413, 'image_trop_lourde');
        fs.mkdirSync(imgDir, { recursive: true }); fs.writeFileSync(file + '.tmp', buf); fs.renameSync(file + '.tmp', file);
        store.logAdd(now(), adminEmail, 'image_changee', key); return send(res, 200, { ok: true });
      }
      if (m === 'DELETE') {
        if (!fs.existsSync(file)) return bad(res, 404, 'introuvable');
        fs.unlinkSync(file); store.logAdd(now(), adminEmail, 'image_restauree', key); return send(res, 200, { ok: true });
      }
      return bad(res, 405, 'methode_non_autorisee');
    }
    if (p === '/api/admin/log' && m === 'GET') return send(res, 200, { log: store.logList(100) });
    // Changer SON adresse e-mail et/ou SON mot de passe d'administrateur. Le mot de passe actuel est toujours exigé
    // (une session volée ne suffit pas à prendre le compte) et ses essais ratés sont limités comme à la connexion.
    if (p === '/api/admin/credentials' && m === 'POST') {
      const b = await readBody(req, 20e3), me = store.userById(uid);
      const ak = 'a:' + sec.emailHash(master, adminEmail.toLowerCase());
      const wait = Math.max(lockedFor('i:' + ip), lockedFor(ak));
      if (wait) return bad(res, 429, 'trop_de_tentatives', { retryAfter: wait });
      if (typeof b.current !== 'string' || !(await sec.verifyPassword(b.current, me.pw_hash, pepper))) { fail('i:' + ip, LIM.ip); fail(ak, LIM.acct); return bad(res, 403, 'mot_de_passe_incorrect'); }
      const newEmail = b.email == null || b.email === '' ? adminEmail.toLowerCase() : String(b.email).trim().toLowerCase();
      const changeEmail = newEmail !== adminEmail.toLowerCase(), changePw = b.next != null && b.next !== '';
      if (!changeEmail && !changePw) return bad(res, 400, 'rien_a_modifier');
      if (changeEmail) {
        if (!EMAIL.test(newEmail) || newEmail.length > 254) return bad(res, 400, 'email_invalide');
        if (store.userByEmail(newEmail)) return bad(res, 409, 'email_deja_utilise');
      }
      if (changePw) {
        if (b.next === b.current) return bad(res, 400, 'meme_mot_de_passe');
        const errs = sec.checkPassword(b.next, newEmail); if (errs.length) return bad(res, 400, 'mot_de_passe_refuse', { raisons: errs });
      }
      const pwHash = changePw ? await sec.hashPassword(b.next, pepper) : null;
      store.thrDel(ak);
      if (changeEmail) {
        if (adminSet.has(adminEmail.toLowerCase())) store.retireAdminEmail(adminEmail); // l'ancienne adresse perd tout droit
        store.setAdmin(uid, true); store.setEmail(uid, newEmail);
      }
      if (changePw) store.setPassword(uid, pwHash);
      store.dropUserSessions(uid, auth.th); // les autres appareils connectés à ce compte sont déconnectés
      store.logAdd(now(), newEmail, changeEmail && changePw ? 'identifiants_modifies' : changeEmail ? 'email_modifie' : 'mot_de_passe_modifie', changeEmail ? adminEmail + ' → ' + newEmail : newEmail);
      return send(res, 200, { ok: true, email: newEmail, mustChange: !!store.userById(uid).must_change });
    }
    await schoolApi.adminExtra(req, res, p, m, adminEmail, uid); if (res.headersSent) return;
    return bad(res, 404, 'introuvable');
  }

  async function api(req, res, url) {
    const ip = clientIp(req), p = url.pathname, m = req.method;
    if (p === '/api/health') return send(res, 200, { ok: true });

    if (p === '/api/auth/register' && m === 'POST') {
      const wait = lockedFor('r:' + ip); if (wait) return bad(res, 429, 'trop_de_tentatives', { retryAfter: wait });
      const b = await readBody(req, 20e3); fail('r:' + ip, LIM.reg);
      const email = String(b.email || '').trim().toLowerCase();
      if (!EMAIL.test(email) || email.length > 254) return bad(res, 400, 'email_invalide');
      const errs = sec.checkPassword(b.password, email); if (errs.length) return bad(res, 400, 'mot_de_passe_refuse', { raisons: errs });
      // Chaque utilisateur choisit son profil : élève, étudiant, enseignant ou parent. Les administrateurs ne s'inscrivent pas eux-mêmes.
      if (!SELF_ROLES.includes(b.role)) return bad(res, 400, 'profil_requis');
      const name = str(b.name, 80); if (!name) return bad(res, 400, 'nom_requis');
      const pr = cleanProfile(b.role, b.profile); if (pr.error) return bad(res, 400, pr.error);
      if (b.acceptedTerms !== true) return bad(res, 400, 'consentement_requis');
      const learner = b.role === 'eleve' || b.role === 'etudiant';
      if (learner && b.minor === true && b.parentConsent !== true) return bad(res, 400, 'accord_parental_requis');
      let est = null; if (b.establishmentCode && b.role !== 'parent') { est = store.estByCode(str(b.establishmentCode, 20)); if (!est) return bad(res, 400, 'code_etablissement_invalide'); }
      if (store.userByEmail(email)) return bad(res, 409, 'email_deja_utilise');
      const id = crypto.randomUUID(), t = now();
      // 30 jours d'essai gratuit à partir de la création du compte
      store.createUser({ id, email, pwHash: await sec.hashPassword(b.password, pepper), minor: learner && b.minor === true, parentConsent: learner && b.parentConsent === true, now: t, role: b.role, name, profile: pr.profile, trialEndsAt: t + billing.TRIAL_DAYS * billing.DAY, establishmentId: est && est.id });
      store.subLogAdd(t, id, 'essai_demarre', `${b.role} : ${billing.TRIAL_DAYS} jours`);
      return send(res, 201, { ok: true });
    }

    if (p === '/api/config' && m === 'GET') return send(res, 200, { levels: store.getSetting('levels') || {} }); // public : lu par l'appli
    if (p === '/api/auth/login' && m === 'POST') {
      const b = await readBody(req, 20e3), email = String(b.email || '').trim().toLowerCase(), ak = 'a:' + sec.emailHash(master, email);
      const wait = Math.max(lockedFor('i:' + ip), lockedFor(ak));
      if (wait) return bad(res, 429, 'trop_de_tentatives', { retryAfter: wait });
      const u = EMAIL.test(email) && typeof b.password === 'string' && b.password.length <= sec.MAX_LEN ? store.userByEmail(email) : null;
      const ok = u ? await sec.verifyPassword(b.password, u.pw_hash, pepper) : (await sec.verifyPassword('x', await dummy, pepper), false);
      if (!ok) { fail('i:' + ip, LIM.ip); fail(ak, LIM.acct); return bad(res, 401, 'identifiants_invalides'); }
      if (u.blocked) return bad(res, 403, 'compte_bloque');
      store.thrDel(ak);
      const token = sec.newToken(); store.addSession(sec.sha256(token), u.id, now(), SESSION_TTL);
      return send(res, 200, { token, expiresAt: now() + SESSION_TTL, role: u.role, home: HOME[u.role] || '/index.html' });
    }

    // Confirmation officielle du prestataire : seule porte par laquelle un paiement devient « confirmé ».
    const wh = /^\/api\/billing\/webhook\/(\w{1,30})$/.exec(p);
    if (wh && m === 'POST') {
      const provider = wh[1]; if (!billing.PROVIDERS[provider] || billing.mode() === 'off') return bad(res, 404, 'introuvable');
      const raw = await readRaw(req, 20e3);
      if (!billing.checkSignature(process.env.PLATUD_PAY_WEBHOOK_SECRET || '', raw, req.headers['x-platud-signature'])) { store.subLogAdd(now(), null, 'webhook_signature_invalide', provider + ' ' + ip); return bad(res, 401, 'signature_invalide'); }
      let b; try { b = JSON.parse(raw); } catch { return bad(res, 400, 'json_invalide'); }
      const pay = store.paymentByRef(String(b.ref || ''));
      if (!pay || pay.provider !== provider) return bad(res, 404, 'paiement_inconnu');
      if (b.status === 'FAILED') { if (pay.status === 'pending') { store.markPayment(pay.id, 'failed', null, now()); store.subLogAdd(now(), pay.user_id, 'paiement_refuse', pay.provider_ref); } return send(res, 200, { ok: true }); }
      if (b.status !== 'SUCCESS') return bad(res, 400, 'statut_invalide');
      if (!['pending', 'expired'].includes(pay.status) && pay.status !== 'confirmed') return bad(res, 409, 'paiement_non_confirmable');
      if (b.amount !== pay.amount || b.currency !== pay.currency) { store.subLogAdd(now(), pay.user_id, 'montant_incorrect', `${b.amount} ${b.currency} ≠ ${pay.amount} ${pay.currency}`); return bad(res, 400, 'montant_incorrect'); }
      if (billing.mode() === 'live') { // double contrôle serveur à serveur : on redemande au prestataire avant d'ouvrir l'accès
        let v = null; try { const ad = billing.adapter(provider); v = ad && ad.verify ? await ad.verify(pay.provider_ref) : null; } catch { v = null; }
        if (!v || v.status !== 'SUCCESS' || v.amount !== pay.amount) { store.subLogAdd(now(), pay.user_id, 'verification_prestataire_echouee', pay.provider_ref); return bad(res, 502, 'verification_echouee'); }
      }
      const r = billing.applyConfirmation(store, pay, b.transactionId ? String(b.transactionId).slice(0, 80) : null, now());
      return r.ok ? send(res, 200, { ok: true }) : bad(res, 409, r.error);
    }

    const auth = authUser(req);
    if (!auth) return bad(res, 401, 'non_authentifie');
    const uid = auth.id; // identité issue de la session uniquement

    let meRow = store.userById(uid); if (isAdminRow(meRow)) meRow = store.userById(uid); // une adresse listée devient administrateur au premier passage
    const acc = billing.access(meRow, now());
    const publicMe = () => ({ email: store.emailOf(meRow), name: store.nameOf(meRow), role: meRow.role, home: HOME[meRow.role] || '/index.html', profile: meRow.profile ? JSON.parse(meRow.profile) : {}, minor: !!meRow.minor, records: store.count(uid), admin: isAdminRow(meRow), mustChange: (isAdminRow(meRow) || meRow.role === 'admin_secondaire') && !!meRow.must_change, access: acc, establishment: meRow.establishment_id ? (store.estById(meRow.establishment_id) || {}).name || null : null, unread: store.unreadCount(uid) });
    if (p === '/api/auth/me' && m === 'GET') return send(res, 200, publicMe());
    if (p === '/api/auth/logout' && m === 'POST') { store.dropSession(auth.th); return send(res, 200, { ok: true }); }
    if (p === '/api/auth/password' && m === 'POST') {
      const b = await readBody(req, 20e3);
      if (!(await sec.verifyPassword(String(b.current || ''), meRow.pw_hash, pepper))) return bad(res, 403, 'mot_de_passe_incorrect');
      const errs = sec.checkPassword(b.next, store.emailOf(meRow)); if (errs.length) return bad(res, 400, 'mot_de_passe_refuse', { raisons: errs });
      store.setPassword(uid, await sec.hashPassword(b.next, pepper)); store.dropUserSessions(uid, auth.th);
      return send(res, 200, { ok: true });
    }
    if (p === '/api/account' && m === 'DELETE') {
      const b = await readBody(req, 20e3);
      if (!(await sec.verifyPassword(String(b.password || ''), meRow.pw_hash, pepper))) return bad(res, 403, 'mot_de_passe_incorrect');
      store.deleteUser(uid); return send(res, 200, { ok: true });
    }

    // ---- abonnement : état, paiement, confirmation par le prestataire (jamais par le client) ----
    if (p === '/api/billing/status' && m === 'GET') {
      store.expirePayments(now());
      return send(res, 200, { access: acc, mode: billing.mode(), providers: billing.providerList(), prices: billing.PRICES, payments: store.paymentsOfUser(uid) });
    }
    if (p === '/api/billing/checkout' && m === 'POST') {
      if (!billing.PAID_ROLES.has(meRow.role)) return bad(res, 400, 'pas_d_abonnement');
      if (billing.mode() === 'off') return bad(res, 503, 'paiement_indisponible'); // aucun paiement réel sans intégration officielle
      const b = await readBody(req, 2e3), prov = billing.providerList().find(x => x.id === b.provider);
      if (!prov) return bad(res, 400, 'prestataire_inconnu');
      if (!prov.enabled) return bad(res, 503, 'prestataire_non_configure');
      const phone = String(b.phone || '').replace(/[\s.-]/g, ''); if (!/^\+?\d{8,15}$/.test(phone)) return bad(res, 400, 'telephone_invalide');
      store.expirePayments(now());
      if (store.pendingOfUser(uid, now()).length >= 3) return bad(res, 429, 'trop_de_paiements_en_attente');
      const pay = { id: crypto.randomUUID(), userId: uid, plan: meRow.role, amount: billing.PRICES[meRow.role], provider: prov.id, ref: billing.newRef(), days: billing.PERIOD_DAYS, now: now() };
      store.addPayment(pay);
      let instructions = 'Simulation : aucun argent réel n\'est débité.';
      if (billing.mode() === 'live') {
        try { const r = await billing.adapter(prov.id).initiate({ ref: pay.ref, amount: pay.amount, currency: 'XOF', phone }); instructions = (r && r.instructions) || 'Valide le paiement sur ton téléphone.'; }
        catch (e) { store.markPayment(pay.id, 'failed', null, now()); store.subLogAdd(now(), uid, 'paiement_echec_initiation', prov.id); return bad(res, 502, 'prestataire_indisponible'); }
      }
      store.subLogAdd(now(), uid, 'paiement_demande', `${prov.id} ${pay.amount} XOF réf ${pay.ref}`);
      return send(res, 201, { ref: pay.ref, amount: pay.amount, currency: 'XOF', provider: prov.id, status: 'pending', instructions });
    }
    if (p === '/api/billing/sandbox/confirm' && m === 'POST') { // simulateur de prestataire : désactivé hors du mode sandbox
      if (billing.mode() !== 'sandbox') return bad(res, 404, 'introuvable');
      const pay = store.paymentByRef(String((await readBody(req, 1e3)).ref || ''));
      if (!pay || pay.user_id !== uid || pay.status !== 'pending') return bad(res, 404, 'introuvable');
      return send(res, 200, billing.applyConfirmation(store, pay, 'SANDBOX-' + pay.provider_ref, now()));
    }
    // Garde d'abonnement : sans abonnement actif ni essai en cours, les fonctions protégées sont suspendues (compte et données conservés).
    const open = p.startsWith('/api/billing/') || p.startsWith('/api/admin/') && isAdminRow(meRow);
    if (!acc.allowed && !open) return bad(res, 402, 'abonnement_requis', { access: acc });
    const school = schoolApi;
    if (p.startsWith('/api/account/') || p.startsWith('/api/notifications')) { const r = await school.account(req, res, p, m, meRow); if (r !== null) return r; }
    if (p.startsWith('/api/teacher/')) return meRow.role === 'enseignant' ? school.teacher(req, res, p, m, meRow) : bad(res, 403, 'acces_refuse');
    if (p.startsWith('/api/student/')) return ['eleve', 'etudiant'].includes(meRow.role) ? school.student(req, res, p, m, meRow) : bad(res, 403, 'acces_refuse');
    if (p.startsWith('/api/parent/')) return meRow.role === 'parent' ? school.parent(req, res, p, m, meRow) : bad(res, 403, 'acces_refuse');
    if (p.startsWith('/api/school/')) return meRow.role === 'admin_secondaire' ? school.school(req, res, p, m, meRow) : bad(res, 403, 'acces_refuse');
    if ((p.startsWith('/api/records') || p === '/api/snapshot' || p === '/api/assistant') && !['eleve', 'etudiant'].includes(meRow.role)) return bad(res, 403, 'acces_refuse');
    if (p.startsWith('/api/admin/')) {
      const me = store.userById(uid), myEmail = me ? store.emailOf(me) : '';
      if (!isAdminRow(me)) return bad(res, 403, 'acces_refuse'); // l'identité vient de la session, jamais de la requête
      return await adminApi(req, res, p, m, uid, myEmail, auth, ip);
    }
    if (p === '/api/assistant' && m === 'POST') {
      const r = await assistant.answer(await readBody(req, 60e3), 'u:' + uid); return send(res, r.status, r.body);
    }

    const rec = /^\/api\/records\/([a-z]+)(?:\/([^/]+))?$/.exec(p);
    if (rec) {
      const [, t, id] = rec;
      if (!TABLES.has(t)) return bad(res, 400, 'table_inconnue');
      if (!id && m === 'GET') return send(res, 200, { rows: store.list(uid, t) });
      if (id && !ID.test(id)) return bad(res, 400, 'identifiant_invalide');
      if (id && m === 'GET') { const o = store.get(uid, t, id); return o ? send(res, 200, o) : bad(res, 404, 'introuvable'); }
      if (id && m === 'PUT') {
        const b = await readBody(req, 512e3); if (!isObj(b.data)) return bad(res, 400, 'donnees_invalides');
        if (String(b.data[PK(t)]) !== id) return bad(res, 400, 'identifiant_incoherent');
        try { store.put(uid, t, id, b.data, now()); } catch (e) { if (e.code === 'quota') return bad(res, 413, 'quota_depasse'); throw e; }
        return send(res, 200, { ok: true });
      }
      if (id && m === 'DELETE') return store.del(uid, t, id) ? send(res, 200, { ok: true }) : bad(res, 404, 'introuvable');
      return bad(res, 405, 'methode_non_autorisee');
    }
    if (p === '/api/snapshot' && m === 'GET') return send(res, 200, { tables: store.snapshot(uid) });
    if (p === '/api/snapshot' && m === 'PUT') {
      const b = await readBody(req, 8e6); if (!isObj(b.tables)) return bad(res, 400, 'donnees_invalides');
      let total = 0; const clean = {};
      for (const [t, rows] of Object.entries(b.tables)) {
        if (!TABLES.has(t) || !Array.isArray(rows)) return bad(res, 400, 'table_inconnue');
        for (const o of rows) { if (!isObj(o) || !ID.test(String(o[PK(t)] ?? ''))) return bad(res, 400, 'donnees_invalides'); total++; }
        clean[t] = rows;
      }
      if (total > MAX_RECORDS) return bad(res, 413, 'quota_depasse');
      store.replaceAll(uid, clean, now()); return send(res, 200, { ok: true, records: total });
    }
    return bad(res, 404, 'introuvable');
  }

  function serveStatic(req, res, url) {
    if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, { error: 'methode_non_autorisee' });
    let p; try { p = decodeURIComponent(url.pathname); } catch { return send(res, 400, { error: 'requete_invalide' }); }
    if (PRETTY[p]) p = PRETTY[p];
    if (p.includes('..') || p.includes('\0') || p.includes('\\') || !STATIC_OK.test(p)) return send(res, 404, { error: 'introuvable' });
    let file = path.join(webRoot, p);
    if (!file.startsWith(webRoot + path.sep)) return send(res, 404, { error: 'introuvable' });
    const mi = imgDir && /^\/img\/(\w+)\.jpg$/.exec(p), isImg = p.startsWith('/img/');
    if (mi && IMG[mi[1]] && fs.existsSync(path.join(imgDir, mi[1] + '.jpg'))) file = path.join(imgDir, mi[1] + '.jpg'); // image remplacée par l'administrateur
    fs.readFile(file, (e, buf) => {
      if (e) return send(res, 404, { error: 'introuvable' });
      const etag = isImg ? '"' + sec.sha256(buf).slice(0, 20) + '"' : null;
      if (etag && req.headers['if-none-match'] === etag) { res.writeHead(304, { ETag: etag }); return res.end(); }
      const adm = ADMIN_FILE.test(p), spc = SPACE_FILE.test(p); // page admin : jamais mise en cache, jamais indexée, jamais dans un cadre
      res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', ...(etag ? { ETag: etag } : {}), 'Cache-Control': adm ? 'no-store' : p === '/index.html' || spc || p === '/sw.js' || isImg ? 'no-cache' : 'public, max-age=3600', ...(adm ? { 'Content-Security-Policy': ADMIN_CSP, 'X-Frame-Options': 'DENY', 'X-Robots-Tag': 'noindex, nofollow' } : spc ? { 'Content-Security-Policy': SPACE_CSP, 'X-Frame-Options': 'DENY' } : {}) });
      res.end(req.method === 'HEAD' ? undefined : buf);
    });
  }

  const handler = async (req, res) => {
    try {
      await ready;
      const url = new URL(req.url, 'http://x'), origin = req.headers.origin;
      if (url.pathname.startsWith('/api/')) {
        if (origin && origins.includes(origin)) { res.setHeader('Access-Control-Allow-Origin', origin); res.setHeader('Vary', 'Origin'); res.setHeader('Access-Control-Allow-Headers', 'authorization,content-type'); res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,DELETE,OPTIONS'); }
        if (req.method === 'OPTIONS') { res.writeHead(204); return res.end(); }
        return await api(req, res, url);
      }
      return serveStatic(req, res, url);
    } catch (e) {
      if (e && e.status) return send(res, e.status, { error: e.status === 413 ? 'trop_volumineux' : 'requete_invalide' });
      console.error('Erreur interne :', e && e.message); // jamais de détail renvoyé au client
      return send(res, 500, { error: 'erreur_interne' });
    }
  };
  handler.store = store; handler.ready = ready;
  return handler;
}
module.exports = { createHandler };

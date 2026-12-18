'use strict';
// Lanceur Platud : démarre UN serveur qui sert l'appli (/) et l'administration (/admin), puis ouvre les deux pages.
// Usage : node lancer.js [--port 3000] [--no-open]
// Première utilisation : il crée la clé secrète et un compte administrateur général (adresse admin@platud.ci, mot de passe aléatoire affiché une seule fois).
// Connectez-vous à /admin avec ce compte, puis changez l'adresse et le mot de passe avec le bouton « Mon compte ».
// Tout est gardé dans le dossier donnees/ (config.json = clé + admin, platud.db = les comptes et les données).
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const crypto = require('node:crypto');
const { spawn } = require('node:child_process');

const [maj, min] = process.versions.node.split('.').map(Number);
if (maj < 22 || (maj === 22 && min < 5)) {
  console.error(`\nNode.js ${process.versions.node} est trop ancien : Platud demande la version 22.5 ou plus.\nTéléchargez la version LTS sur https://nodejs.org puis relancez.\n`);
  process.exit(1);
}
const { createHandler } = require('./server/app');

const dir = path.join(__dirname, 'donnees'), cfgFile = path.join(dir, 'config.json');
const arg = n => { const i = process.argv.indexOf('--' + n); return i > -1 ? process.argv[i + 1] : undefined; };
const EMAIL = /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,}$/;
// Compte administrateur par défaut. Il n'est créé qu'une fois, tant qu'aucun administrateur n'existe, puis modifiable dans /admin.
// Pour d'autres valeurs au premier démarrage : variables PLATUD_DEFAULT_ADMIN_EMAIL et PLATUD_DEFAULT_ADMIN_PASSWORD.
const DEFAULT_ADMIN = {
  email: (process.env.PLATUD_DEFAULT_ADMIN_EMAIL || 'admin@platud.ci').trim().toLowerCase(),
  // Mot de passe ALÉATOIRE à chaque création (jamais écrit dans le code) : il est affiché une seule fois dans cette fenêtre.
  password: process.env.PLATUD_DEFAULT_ADMIN_PASSWORD || `Plt-${crypto.randomBytes(9).toString('base64url')}`
};

async function main() {
  fs.mkdirSync(dir, { recursive: true });
  let cfg = {};
  try { cfg = JSON.parse(fs.readFileSync(cfgFile, 'utf8')); } catch { /* première utilisation */ }
  let changed = false;
  if (!/^[0-9a-f]{64}$/i.test(cfg.masterKey || '')) { cfg.masterKey = crypto.randomBytes(32).toString('hex'); changed = true; }

  // Ancienne méthode, toujours acceptée : --admin <adresse> (ou une adresse déjà enregistrée dans config.json) désigne un compte
  // que vous créez vous-même dans l'application. Sans cela, c'est le compte par défaut qui sert d'administrateur.
  let admin = arg('admin') ?? cfg.adminEmail;
  if (admin) {
    admin = String(admin).trim().toLowerCase();
    if (!EMAIL.test(admin)) { console.error('Adresse administrateur invalide : ' + admin); process.exit(1); }
    if (admin !== cfg.adminEmail) { cfg.adminEmail = admin; changed = true; }
  }
  if (changed) fs.writeFileSync(cfgFile, JSON.stringify(cfg, null, 2), { mode: 0o600 });

  // Mot de passe administrateur perdu : `node lancer.js --reset-admin` génère un NOUVEAU mot de passe aléatoire (données des élèves intactes).
  // Il faut avoir accès à cet ordinateur et au dossier donnees/ : c'est la preuve que vous êtes le propriétaire.
  if (process.argv.includes('--reset-admin')) {
    const { openStore } = require('./server/store'), sec = require('./server/security');
    const st = openStore(path.join(dir, 'platud.db'), sec.parseMasterKey(cfg.masterKey));
    const admins = st.db.prepare('SELECT id,email_enc FROM users WHERE is_admin=1').all();
    if (!admins.length) { console.log('\nAucun compte administrateur dans la base : lancez simplement demarrer.bat, le compte par défaut sera créé.\n'); st.close(); return; }
    const hash = await sec.hashPassword(DEFAULT_ADMIN.password, process.env.PLATUD_PEPPER ?? '');
    for (const a of admins) { st.setPassword(a.id, hash); st.db.prepare('UPDATE users SET must_change=1 WHERE id=?').run(a.id); st.dropUserSessions(a.id); }
    st.db.prepare('DELETE FROM throttle').run();
    st.logAdd(Date.now(), 'ordinateur local', 'mot_de_passe_reinitialise', 'administrateur');
    console.log(`\nMot de passe administrateur réinitialisé.\n  adresse      : ${st.emailOf(admins[0])}\n  mot de passe : ${DEFAULT_ADMIN.password}\nLancez demarrer.bat, ouvrez /admin et changez-le tout de suite (bouton « Mon compte »).\n`);
    st.close(); return;
  }

  const port = +(arg('port') || process.env.PORT) || 3000;
  const handler = createHandler({ masterKey: cfg.masterKey, dbPath: path.join(dir, 'platud.db'), imgDir: path.join(dir, 'img'), adminEmails: admin || '', defaultAdmin: DEFAULT_ADMIN });
  let seeded = false;
  try { seeded = (await handler.ready).seeded; } catch (e) { console.error('Erreur : ' + e.message); process.exit(1); }
  const srv = http.createServer(handler);
  srv.on('error', e => {
    console.error(e.code === 'EADDRINUSE' ? `\nLe port ${port} est déjà utilisé (Platud est peut-être déjà ouvert dans une autre fenêtre).\nFermez-le, ou choisissez un autre port : node lancer.js --port 3001\n` : '\nErreur : ' + e.message);
    process.exit(1);
  });
  srv.listen(port, '127.0.0.1', () => {
    const base = `http://localhost:${port}`;
    console.log(`\nPlatud tourne.\n  Connexion      : ${base}\n  Administration : ${base}/admin\n${seeded ? `\n  Compte administrateur créé :\n    adresse      : ${DEFAULT_ADMIN.email}\n    mot de passe : ${DEFAULT_ADMIN.password}\n  Changez-les dès la première connexion (bouton « Mon compte » dans /admin).\n` : ''}\nGardez cette fenêtre ouverte. Pour arrêter : fermez-la ou tapez Ctrl + C.\nSauvegardez le dossier « donnees » : il contient vos comptes et la clé qui les protège.\n`);
    if (!process.argv.includes('--no-open')) { openUrl(base); setTimeout(() => openUrl(base + '/admin'), 800); }
  });
  const stop = () => { srv.close(); try { handler.store.close(); } catch { /* déjà fermé */ } process.exit(0); };
  process.on('SIGINT', stop); process.on('SIGTERM', stop);
}

/** Ouvre une adresse dans le navigateur par défaut (Windows, Mac ou Linux). */
function openUrl(url) {
  const [cmd, args] = process.platform === 'win32' ? ['cmd', ['/c', 'start', '', url]] : process.platform === 'darwin' ? ['open', [url]] : ['xdg-open', [url]];
  try { spawn(cmd, args, { stdio: 'ignore', detached: true }).on('error', () => {}).unref(); } catch { /* ouvrez l'adresse à la main */ }
}

main().catch(e => { console.error('Erreur : ' + e.message); process.exit(1); });

'use strict';
// Administrateur par défaut + changement de son adresse et de son mot de passe depuis /admin.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { DatabaseSync } = require('node:sqlite');
const { start } = require('./helpers');

const DEF = { email: 'admin@platud.ci', password: 'Platud@Admin2026' };
const NEW_PW = 'Ma phrase secrète du jeudi 42';
const C = '/api/admin/credentials';

async function withDefault(opts = {}) {
  const s = await start({ defaultAdmin: DEF, ...opts });
  await s.handler.ready;
  const token = (await s.login(DEF.email, DEF.password)).json?.token;
  return { s, token };
}

test('compte par défaut : créé au démarrage, connexion possible, accès admin, changement de mot de passe exigé', async () => {
  const { s, token } = await withDefault();
  try {
    assert.ok(token, 'connexion avec l\'adresse et le mot de passe par défaut');
    const me = (await s.call('GET', '/api/auth/me', { token })).json;
    assert.equal(me.admin, true); assert.equal(me.mustChange, true); assert.equal(me.email, DEF.email);
    assert.equal((await s.call('GET', '/api/admin/stats', { token })).status, 200);
    assert.equal((await s.login(DEF.email, 'mauvais mot de passe')).status, 401);
  } finally { s.close(); }
});

test('sans defaultAdmin : aucun compte créé ; adresse invalide : erreur claire', async () => {
  const s = await start(); await s.handler.ready;
  try { assert.equal(s.store.adminCount(), 0); } finally { s.close(); }
  const t = await start({ defaultAdmin: { email: 'pas-une-adresse', password: DEF.password } });
  try { assert.equal((await t.call('GET', '/api/health')).status, 500, 'l\'erreur de configuration n\'est pas silencieuse'); } finally { t.close(); }
});

test('le compte par défaut n\'est créé qu\'une fois, même après un changement d\'adresse et un redémarrage', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'platud-')), db = path.join(dir, 'p.db'), key = crypto.randomBytes(32).toString('hex');
  try {
    let s = await start({ masterKey: key, dbPath: db, defaultAdmin: DEF }); await s.handler.ready;
    const t = (await s.login(DEF.email, DEF.password)).json.token;
    assert.equal((await s.call('POST', C, { token: t, body: { current: DEF.password, email: 'moi@mail.ci', next: NEW_PW } })).status, 200);
    s.close();
    s = await start({ masterKey: key, dbPath: db, defaultAdmin: DEF });
    assert.equal((await s.handler.ready).seeded, false, 'pas de second compte par défaut');
    assert.equal((await s.login(DEF.email, DEF.password)).status, 401, 'l\'ancien compte par défaut n\'existe plus');
    assert.equal((await s.login('moi@mail.ci', NEW_PW)).status, 200);
    assert.equal(s.store.adminCount(), 1);
    s.close();
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('changer le mot de passe : ancien refusé, nouveau accepté, autres appareils déconnectés, obligation levée', async () => {
  const { s, token } = await withDefault();
  try {
    const autre = (await s.login(DEF.email, DEF.password)).json.token;
    const r = await s.call('POST', C, { token, body: { current: DEF.password, next: NEW_PW } });
    assert.equal(r.status, 200); assert.equal(r.json.mustChange, false); assert.equal(r.json.email, DEF.email);
    assert.equal((await s.login(DEF.email, DEF.password)).status, 401, 'ancien mot de passe refusé');
    assert.equal((await s.login(DEF.email, NEW_PW)).status, 200);
    assert.equal((await s.call('GET', '/api/auth/me', { token })).status, 200, 'la session en cours continue');
    assert.equal((await s.call('GET', '/api/auth/me', { token: autre })).status, 401, 'les autres appareils sont déconnectés');
    assert.equal((await s.call('GET', '/api/auth/me', { token })).json.mustChange, false);
  } finally { s.close(); }
});

test('changer seulement l\'adresse : le mot de passe par défaut reste à changer ; l\'ancienne adresse ne marche plus', async () => {
  const { s, token } = await withDefault();
  try {
    const r = await s.call('POST', C, { token, body: { current: DEF.password, email: '  Chef@Mail.ci ' } });
    assert.equal(r.status, 200); assert.equal(r.json.email, 'chef@mail.ci', 'espaces et majuscules ignorés'); assert.equal(r.json.mustChange, true);
    assert.equal((await s.login(DEF.email, DEF.password)).status, 401);
    const t2 = (await s.login('chef@mail.ci', DEF.password)).json.token;
    const me = (await s.call('GET', '/api/auth/me', { token: t2 })).json;
    assert.equal(me.admin, true, 'le droit d\'administrateur suit le compte'); assert.equal(me.mustChange, true);
    assert.equal((await s.call('GET', '/api/admin/users', { token: t2 })).json.users[0].email, 'chef@mail.ci');
    assert.equal((await s.register(DEF.email)).status, 201, 'l\'ancienne adresse redevient libre…');
    const intrus = (await s.login(DEF.email)).json.token;
    assert.equal((await s.call('GET', '/api/auth/me', { token: intrus })).json.admin, false, '…mais sans aucun droit');
    assert.equal((await s.call('GET', '/api/admin/stats', { token: intrus })).status, 403);
  } finally { s.close(); }
});

test('refus : mauvais mot de passe actuel, mot de passe faible, identique, adresse invalide ou déjà prise, rien à changer', async () => {
  const { s, token } = await withDefault();
  try {
    await s.register('eleve@mail.ci');
    const go = body => s.call('POST', C, { token, body });
    assert.equal((await go({ current: 'faux', next: NEW_PW })).status, 403);
    assert.equal((await go({ next: NEW_PW })).status, 403, 'mot de passe actuel obligatoire');
    const faible = await go({ current: DEF.password, next: 'azerty123' });
    assert.equal(faible.status, 400); assert.equal(faible.json.error, 'mot_de_passe_refuse'); assert.ok(faible.json.raisons.length > 0);
    assert.equal((await go({ current: DEF.password, next: DEF.password })).json.error, 'meme_mot_de_passe');
    assert.equal((await go({ current: DEF.password, email: 'pas une adresse' })).json.error, 'email_invalide');
    assert.equal((await go({ current: DEF.password, email: 'ELEVE@mail.ci' })).status, 409, 'adresse d\'un autre compte');
    assert.equal((await go({ current: DEF.password })).json.error, 'rien_a_modifier');
    assert.equal((await go({ current: DEF.password, email: DEF.email })).json.error, 'rien_a_modifier', 'même adresse = rien à changer');
    assert.equal((await go({ current: DEF.password, email: 'x@mail.ci', next: 'moi' })).status, 400);
    assert.equal((await s.login('x@mail.ci')).status, 401, 'un refus ne change rien (pas de changement partiel)');
    assert.equal((await s.login(DEF.email, DEF.password)).status, 200);
  } finally { s.close(); }
});

test('essais du mot de passe actuel limités : une session volée ne permet pas de le deviner', async () => {
  const { s, token } = await withDefault();
  try {
    for (let i = 0; i < 5; i++) assert.equal((await s.call('POST', C, { token, body: { current: 'essai ' + i, next: NEW_PW } })).status, 403);
    const r = await s.call('POST', C, { token, body: { current: DEF.password, next: NEW_PW } });
    assert.equal(r.status, 429, 'bloqué même avec le bon mot de passe'); assert.ok(r.json.retryAfter > 0);
    s.clock.t += 16 * 60e3;
    assert.equal((await s.call('POST', C, { token, body: { current: DEF.password, next: NEW_PW } })).status, 200, 'le blocage se lève avec le temps');
  } finally { s.close(); }
});

test('un élève ne peut pas utiliser la route ; sans jeton : 401', async () => {
  const { s } = await withDefault();
  try {
    const E = await s.user('eleve@mail.ci');
    assert.equal((await s.call('POST', C, { token: E, body: { current: 'Correct cheval agrafe! 2026', next: NEW_PW } })).status, 403);
    assert.equal((await s.call('POST', C, { body: { current: DEF.password, next: NEW_PW } })).status, 401);
    assert.equal((await s.login('eleve@mail.ci')).status, 200, 'son mot de passe n\'a pas bougé');
  } finally { s.close(); }
});

test('administrateur de PLATUD_ADMIN_EMAILS qui change d\'adresse : droits conservés, ancienne adresse sans droit', async () => {
  const s = await start({ adminEmails: 'boss@mail.ci' });
  try {
    const A = await s.user('boss@mail.ci');
    assert.equal((await s.call('GET', '/api/auth/me', { token: A })).json.mustChange, false, 'pas d\'obligation pour un compte créé à la main');
    const pw = 'Correct cheval agrafe! 2026';
    assert.equal((await s.call('POST', C, { token: A, body: { current: pw, email: 'nouveau@mail.ci' } })).status, 200);
    const A2 = (await s.login('nouveau@mail.ci')).json.token;
    assert.equal((await s.call('GET', '/api/auth/me', { token: A2 })).json.admin, true);
    await s.register('boss@mail.ci');
    const pirate = (await s.login('boss@mail.ci')).json.token;
    assert.equal((await s.call('GET', '/api/admin/stats', { token: pirate })).status, 403, 'inscription avec l\'ancienne adresse : aucun droit');
  } finally { s.close(); }
});

test('ancienne base sans les nouvelles colonnes : migration automatique, comptes conservés', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'platud-')), db = path.join(dir, 'p.db'), key = crypto.randomBytes(32).toString('hex');
  try {
    let s = await start({ masterKey: key, dbPath: db, adminEmails: 'boss@mail.ci' });
    await s.user('boss@mail.ci'); await s.user('eleve@mail.ci'); s.close();
    const raw = new DatabaseSync(db); // on simule une base d'avant : sans is_admin ni must_change
    raw.exec('ALTER TABLE users DROP COLUMN is_admin; ALTER TABLE users DROP COLUMN must_change;'); raw.close();
    s = await start({ masterKey: key, dbPath: db, adminEmails: 'boss@mail.ci' });
    const A = (await s.login('boss@mail.ci')).json.token;
    assert.equal((await s.call('GET', '/api/auth/me', { token: A })).json.admin, true);
    assert.equal((await s.login('eleve@mail.ci')).status, 200, 'les comptes existants fonctionnent toujours');
    s.close();
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('journal : changement d\'identifiants enregistré, sans mot de passe', async () => {
  const { s, token } = await withDefault();
  try {
    await s.call('POST', C, { token, body: { current: DEF.password, email: 'chef@mail.ci', next: NEW_PW } });
    const t = (await s.login('chef@mail.ci', NEW_PW)).json.token;
    const log = (await s.call('GET', '/api/admin/log', { token: t })).json.log;
    assert.equal(log[0].action, 'identifiants_modifies'); assert.equal(log[0].admin, 'chef@mail.ci');
    assert.ok(log[0].target.includes(DEF.email) && log[0].target.includes('chef@mail.ci'));
    assert.ok(!JSON.stringify(log).includes(NEW_PW) && !JSON.stringify(log).includes(DEF.password));
  } finally { s.close(); }
});

test('page admin : contient la fenêtre « Mon compte » et le bandeau, toujours sans script en ligne', async () => {
  const s = await start();
  try {
    const html = await (await fetch(s.base + '/admin.html')).text(), js = await (await fetch(s.base + '/admin.js')).text();
    for (const id of ['credDlg', 'credForm', 'credEmail', 'credNext', 'credNext2', 'credCurrent', 'mustChange', 'account']) assert.ok(html.includes(`id="${id}"`), id);
    assert.ok(js.includes('/admin/credentials'));
    assert.ok(!/<script(?![^>]*\ssrc=)[^>]*>/i.test(html) && !/\son[a-z]+\s*=/i.test(html));
  } finally { s.close(); }
});

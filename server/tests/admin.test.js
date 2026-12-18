'use strict';
// Administration : réservée aux adresses de PLATUD_ADMIN_EMAILS, sans accès au contenu scolaire des élèves.
const test = require('node:test');
const assert = require('node:assert/strict');
const { start } = require('./helpers');

const ADMIN = 'admin@mail.ci';
const ROUTES = [['GET', '/api/admin/stats'], ['GET', '/api/admin/users'], ['DELETE', '/api/admin/users/abc'], ['DELETE', '/api/admin/users/abc/sessions'], ['GET', '/api/admin/locks'], ['DELETE', '/api/admin/locks'], ['GET', '/api/admin/log'], ['POST', '/api/admin/credentials']];

test('fermé par défaut : sans administrateur configuré, personne n\'y accède', async () => {
  const s = await start();
  try {
    const A = await s.user(ADMIN);
    for (const [m, p] of ROUTES) assert.equal((await s.call(m, p, { token: A, body: m === 'GET' ? undefined : {} })).status, 403, `${m} ${p}`);
    assert.equal((await s.call('GET', '/api/auth/me', { token: A })).json.admin, false);
  } finally { s.close(); }
});

test('sans jeton : 401 ; utilisateur ordinaire : 403 ; administrateur : accès', async () => {
  const s = await start({ adminEmails: ' Admin@Mail.ci , autre@mail.ci' });
  try {
    const A = await s.user(ADMIN), U = await s.user('eleve@mail.ci');
    for (const [m, p] of ROUTES) {
      assert.equal((await s.call(m, p, { body: m === 'GET' ? undefined : {} })).status, 401, `${m} ${p} sans jeton`);
      assert.equal((await s.call(m, p, { token: U, body: m === 'GET' ? undefined : {} })).status, 403, `${m} ${p} élève`);
    }
    assert.equal((await s.call('GET', '/api/auth/me', { token: A })).json.admin, true, 'majuscules et espaces ignorés');
    assert.equal((await s.call('GET', '/api/auth/me', { token: U })).json.admin, false);
    assert.equal((await s.call('GET', '/api/admin/stats', { token: A })).status, 200);
  } finally { s.close(); }
});

test('chiffres et liste des comptes : jamais de contenu scolaire ni de mot de passe', async () => {
  const s = await start({ adminEmails: ADMIN });
  try {
    const A = await s.user(ADMIN);
    await s.register('petit@mail.ci', undefined, { minor: true, parentConsent: true });
    const E = await s.user('eleve@mail.ci');
    await s.call('PUT', '/api/records/grades/g1', { token: E, body: { data: { id: 'g1', note: 17, label: 'Secret de l\'élève' } } });
    const st = (await s.call('GET', '/api/admin/stats', { token: A })).json;
    assert.deepEqual([st.users, st.minors, st.newLast7d, st.activeSessions, st.records, st.locks], [3, 1, 3, 2, 1, 0]);
    const raw = await s.call('GET', '/api/admin/users', { token: A });
    const users = raw.json.users;
    assert.deepEqual(users.map(u => u.email).sort(), [ADMIN, 'eleve@mail.ci', 'petit@mail.ci']);
    const petit = users.find(u => u.email === 'petit@mail.ci'), eleve = users.find(u => u.email === 'eleve@mail.ci');
    assert.equal(petit.minor, true); assert.equal(petit.parentConsent, true); assert.equal(eleve.records, 1); assert.equal(eleve.sessions, 1);
    assert.equal(users.find(u => u.email === ADMIN).admin, true);
    const txt = JSON.stringify(raw.json);
    for (const interdit of ['Secret', 'scrypt', 'pw_hash', 'email_enc', 'token']) assert.ok(!txt.includes(interdit), `ne doit pas contenir « ${interdit} »`);
  } finally { s.close(); }
});

test('suppression d\'un compte : adresse à retaper, pas soi-même, pas un autre administrateur', async () => {
  const s = await start({ adminEmails: `${ADMIN},second@mail.ci` });
  try {
    const A = await s.user(ADMIN); await s.user('second@mail.ci');
    const E = await s.user('eleve@mail.ci');
    await s.call('PUT', '/api/records/subjects/m1', { token: E, body: { data: { id: 'm1', name: 'Maths' } } });
    const list = (await s.call('GET', '/api/admin/users', { token: A })).json.users, id = e => list.find(u => u.email === e).id;
    assert.equal((await s.call('DELETE', '/api/admin/users/' + id('eleve@mail.ci'), { token: A, body: {} })).status, 400, 'sans confirmation');
    assert.equal((await s.call('DELETE', '/api/admin/users/' + id('eleve@mail.ci'), { token: A, body: { confirm: 'autre@mail.ci' } })).status, 400, 'mauvaise adresse');
    assert.equal((await s.call('DELETE', '/api/admin/users/' + id(ADMIN), { token: A, body: { confirm: ADMIN } })).status, 403, 'soi-même');
    assert.equal((await s.call('DELETE', '/api/admin/users/' + id('second@mail.ci'), { token: A, body: { confirm: 'second@mail.ci' } })).status, 403, 'autre administrateur');
    assert.equal((await s.call('DELETE', '/api/admin/users/' + id('eleve@mail.ci'), { token: A, body: { confirm: ' ELEVE@mail.ci ' } })).status, 200);
    assert.equal((await s.call('GET', '/api/auth/me', { token: E })).status, 401, 'ses sessions sont supprimées');
    assert.equal((await s.login('eleve@mail.ci')).status, 401, 'le compte n\'existe plus');
    assert.equal(s.store.count(id('eleve@mail.ci')), 0, 'ses données aussi');
    assert.equal((await s.call('DELETE', '/api/admin/users/' + id('eleve@mail.ci'), { token: A, body: { confirm: 'eleve@mail.ci' } })).status, 404);
  } finally { s.close(); }
});

test('déconnecter un compte de tous ses appareils', async () => {
  const s = await start({ adminEmails: ADMIN });
  try {
    const A = await s.user(ADMIN), E = await s.user('eleve@mail.ci'); const E2 = (await s.login('eleve@mail.ci')).json.token;
    const id = (await s.call('GET', '/api/admin/users', { token: A })).json.users.find(u => u.email === 'eleve@mail.ci').id;
    assert.equal((await s.call('DELETE', `/api/admin/users/${id}/sessions`, { token: A })).status, 200);
    for (const t of [E, E2]) assert.equal((await s.call('GET', '/api/auth/me', { token: t })).status, 401);
    assert.equal((await s.login('eleve@mail.ci')).status, 200, 'le compte lui-même reste utilisable');
    assert.equal((await s.call('GET', '/api/auth/me', { token: A })).status, 200, 'la session de l\'administrateur n\'est pas touchée');
  } finally { s.close(); }
});

test('blocages : liste, déblocage, clé invalide refusée', async () => {
  const s = await start({ adminEmails: ADMIN });
  try {
    const A = await s.user(ADMIN); await s.register('eleve@mail.ci');
    for (let i = 0; i < 5; i++) await s.login('eleve@mail.ci', 'mauvais mot de passe ' + i);
    assert.equal((await s.login('eleve@mail.ci')).status, 429, 'compte bloqué même avec le bon mot de passe');
    const locks = (await s.call('GET', '/api/admin/locks', { token: A })).json.locks;
    assert.equal(locks.length, 1); assert.equal(locks[0].type, 'compte'); assert.ok(locks[0].retryAfter > 0);
    assert.equal((await s.call('GET', '/api/admin/stats', { token: A })).json.locks, 1);
    for (const key of ['', 'x:1.2.3.4', 'a:../../etc', 'a:' + 'z'.repeat(200)]) assert.equal((await s.call('DELETE', '/api/admin/locks', { token: A, body: { key } })).status, 400, `clé « ${key.slice(0, 12)} »`);
    assert.equal((await s.call('DELETE', '/api/admin/locks', { token: A, body: { key: locks[0].key } })).status, 200);
    assert.equal((await s.call('GET', '/api/admin/locks', { token: A })).json.locks.length, 0);
    assert.equal((await s.login('eleve@mail.ci')).status, 200);
  } finally { s.close(); }
});

test('journal : actions enregistrées, e-mails chiffrés dans la base', async () => {
  const s = await start({ adminEmails: ADMIN });
  try {
    const A = await s.user(ADMIN), E = await s.user('eleve@mail.ci'); void E;
    const id = (await s.call('GET', '/api/admin/users', { token: A })).json.users.find(u => u.email === 'eleve@mail.ci').id;
    await s.call('DELETE', `/api/admin/users/${id}/sessions`, { token: A });
    s.clock.t += 1000;
    await s.call('DELETE', `/api/admin/users/${id}`, { token: A, body: { confirm: 'eleve@mail.ci' } });
    const log = (await s.call('GET', '/api/admin/log', { token: A })).json.log;
    assert.deepEqual(log.map(l => l.action), ['compte_supprime', 'sessions_revoquees'], 'le plus récent d\'abord');
    assert.equal(log[0].admin, ADMIN); assert.equal(log[0].target, 'eleve@mail.ci'); assert.ok(log[0].at > log[1].at);
    const brut = JSON.stringify(s.store.db.prepare('SELECT * FROM admin_log').all());
    assert.ok(!brut.includes('eleve@mail.ci') && !brut.includes(ADMIN), 'adresses illisibles sans la clé');
  } finally { s.close(); }
});

test('page admin : servie avec une CSP stricte, sans cache, non indexable', async () => {
  const s = await start({ adminEmails: ADMIN });
  try {
    for (const p of ['/admin', '/admin.html', '/admin.js']) {
      const r = await fetch(s.base + p), h = r.headers;
      assert.equal(r.status, 200, p);
      assert.equal(h.get('cache-control'), 'no-store'); assert.equal(h.get('x-frame-options'), 'DENY'); assert.match(h.get('x-robots-tag'), /noindex/);
      assert.match(h.get('content-security-policy'), /script-src 'self'(;|$)/); assert.match(h.get('content-security-policy'), /frame-ancestors 'none'/);
    }
    for (const p of ['/donnees/config.json', '/donnees/platud.db', '/lancer.js', '/server/app.js']) assert.equal((await fetch(s.base + p)).status, 404, p + ' ne doit pas être servi');
    const html = await (await fetch(s.base + '/admin.html')).text();
    assert.ok(!/<script(?![^>]*\ssrc=)[^>]*>/i.test(html), 'aucun script en ligne');
    assert.ok(!/\son[a-z]+\s*=/i.test(html), 'aucun gestionnaire onclick= dans le HTML');
    assert.ok(!/\.innerHTML\s*=|insertAdjacentHTML|document\.write/.test(await (await fetch(s.base + '/admin.js')).text()), 'jamais de HTML construit depuis des données');
  } finally { s.close(); }
});

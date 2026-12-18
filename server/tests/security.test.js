'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const sec = require('../security');
const { start } = require('./helpers');

test('mots de passe : refuse les mots de passe faciles', () => {
  for (const bad of ['123456', 'password', 'azerty123', 'motdepasse', 'aaaaaaaaaaaa', 'abcdefghijkl', '1234567890', 'educi2026', 'platud2026', 'court1!', 'abcabcabcabc'])
    assert.ok(sec.checkPassword(bad, 'eleve@mail.ci').length > 0, `devrait refuser : ${bad}`);
  assert.ok(sec.checkPassword('awa.kone.2010', 'awa.kone@mail.ci').length > 0, 'contient la partie locale de l\'e-mail');
});
test('mots de passe : accepte espaces, caractères spéciaux, accents et longues phrases', () => {
  for (const ok of ['Correct cheval agrafe! 2026', 'été ensoleillé à Abidjan ☀ très chaud', 'x'.repeat(5) + 'Zq9$' + ' ' + 'mélange raisonnable', 'a'.repeat(300) + 'B7!k'])
    assert.deepEqual(sec.checkPassword(ok, 'eleve@mail.ci'), [], `devrait accepter : ${ok.slice(0, 30)}`);
  assert.ok(sec.checkPassword('a1!'.repeat(400)).some(e => /trop long/.test(e)), 'plafond à 1024');
  assert.equal(sec.MAX_LEN, 1024);
});
test('hachage : jamais en clair, sel unique, vérification correcte', async () => {
  const h1 = await sec.hashPassword('Correct cheval agrafe! 2026'), h2 = await sec.hashPassword('Correct cheval agrafe! 2026');
  assert.match(h1, /^scrypt\$16384\$8\$1\$/);
  assert.notEqual(h1, h2);
  assert.ok(!h1.includes('cheval'));
  assert.ok(await sec.verifyPassword('Correct cheval agrafe! 2026', h1));
  assert.ok(!(await sec.verifyPassword('Correct cheval agrafe! 2027', h1)));
  assert.ok(!(await sec.verifyPassword('x', 'format-invalide')));
});
test('chiffrement : AES-GCM lié au propriétaire, altération détectée', () => {
  const key = sec.userKey(Buffer.alloc(32, 7), 'u1'), c = sec.encrypt(key, '{"note":15}', 'u1|grades|g1');
  assert.ok(!c.includes('note'));
  assert.equal(sec.decrypt(key, c, 'u1|grades|g1'), '{"note":15}');
  assert.throws(() => sec.decrypt(key, c, 'u2|grades|g1'), 'AAD différent');
  assert.throws(() => sec.decrypt(sec.userKey(Buffer.alloc(32, 7), 'u2'), c, 'u1|grades|g1'), 'autre utilisateur');
  const t = Buffer.from(c, 'base64'); t[t.length - 1] ^= 1;
  assert.throws(() => sec.decrypt(key, t.toString('base64'), 'u1|grades|g1'), 'altération');
});

test('inscription : refuse un mot de passe faible, exige le consentement et l\'accord parental', async () => {
  const s = await start();
  try {
    let r = await s.register('a@mail.ci', '123456'); assert.equal(r.status, 400); assert.equal(r.json.error, 'mot_de_passe_refuse'); assert.ok(r.json.raisons.length);
    r = await s.call('POST', '/api/auth/register', { body: { email: 'a@mail.ci', password: 'Correct cheval agrafe! 2026', role: 'eleve', name: 'A', profile: { parcours: 'general', niveau: '3e' } } }); assert.equal(r.json.error, 'consentement_requis');
    r = await s.call('POST', '/api/auth/register', { body: { email: 'a@mail.ci', password: 'Correct cheval agrafe! 2026', acceptedTerms: true } }); assert.equal(r.json.error, 'profil_requis', 'le profil est obligatoire');
    r = await s.register('m@mail.ci', undefined, { minor: true }); assert.equal(r.json.error, 'accord_parental_requis');
    r = await s.register('m@mail.ci', undefined, { minor: true, parentConsent: true }); assert.equal(r.status, 201);
    r = await s.register('M@mail.ci'); assert.equal(r.status, 409, 'e-mail insensible à la casse');
    r = await s.register('pas-un-email'); assert.equal(r.json.error, 'email_invalide');
  } finally { s.close(); }
});
test('base de données : ni mot de passe ni e-mail ni données en clair', async () => {
  const s = await start();
  try {
    const t = await s.user('secret.perso@mail.ci');
    await s.call('PUT', '/api/records/grades/g1', { token: t, body: { data: { id: 'g1', note: 17, label: 'MARQUEUR_SECRET_EDUCI' } } });
    const dump = JSON.stringify([s.store.db.prepare('SELECT * FROM users').all(), s.store.db.prepare('SELECT * FROM records').all(), s.store.db.prepare('SELECT * FROM sessions').all()]);
    for (const clair of ['secret.perso', 'Correct cheval', 'MARQUEUR_SECRET_EDUCI', t]) assert.ok(!dump.includes(clair), `fuite : ${clair}`);
    assert.match(s.store.db.prepare('SELECT pw_hash FROM users').get().pw_hash, /^scrypt\$/);
  } finally { s.close(); }
});
test('connexion : blocage après 5 erreurs, même avec le bon mot de passe, puis déblocage', async () => {
  const s = await start();
  try {
    await s.register('lock@mail.ci'); await s.register('autre@mail.ci');
    for (let i = 0; i < 5; i++) assert.equal((await s.login('lock@mail.ci', 'mauvais mot de passe ' + i)).status, 401);
    let r = await s.login('lock@mail.ci'); assert.equal(r.status, 429); assert.ok(r.json.retryAfter > 0);
    assert.equal((await s.login('autre@mail.ci')).status, 200, 'un autre compte n\'est pas bloqué');
    s.clock.t += 15 * 60e3 + 1000;
    assert.equal((await s.login('lock@mail.ci')).status, 200, 'débloqué après 15 minutes');
    for (let i = 0; i < 5; i++) await s.login('lock@mail.ci', 'faux faux faux ' + i);
    s.clock.t += 5 * 60e3; assert.equal((await s.login('lock@mail.ci')).status, 429, 'toujours bloqué après 5 minutes');
  } finally { s.close(); }
});

test('connexion : même réponse pour un compte inexistant et un mauvais mot de passe (pas d\'énumération)', async () => {
  const s = await start();
  try {
    await s.register('existe@mail.ci');
    const a = await s.login('existe@mail.ci', 'mauvais mot de passe 1'), b = await s.login('inconnu@mail.ci', 'mauvais mot de passe 1');
    assert.equal(a.status, 401); assert.equal(b.status, 401); assert.deepEqual(a.json, b.json);
    for (let i = 0; i < 5; i++) await s.login('inconnu@mail.ci', 'x' + i + 'mauvais');
    assert.equal((await s.login('inconnu@mail.ci')).status, 429, 'le blocage s\'applique aussi aux comptes inexistants');
  } finally { s.close(); }
});
test('blocage par adresse IP après 30 échecs sur des comptes différents', async () => {
  const s = await start();
  try {
    for (let i = 0; i < 30; i++) await s.login(`u${i}@mail.ci`, 'mauvais mot de passe');
    await s.register('ok@mail.ci').catch(() => {});
    assert.equal((await s.login('ok@mail.ci')).status, 429);
  } finally { s.close(); }
});
test('sessions : déconnexion invalide le jeton, changement de mot de passe révoque les autres sessions', async () => {
  const s = await start();
  try {
    await s.register('sess@mail.ci');
    const t1 = (await s.login('sess@mail.ci')).json.token, t2 = (await s.login('sess@mail.ci')).json.token;
    assert.equal((await s.call('GET', '/api/auth/me', { token: t1 })).json.email, 'sess@mail.ci');
    let r = await s.call('POST', '/api/auth/password', { token: t1, body: { current: 'mauvais', next: 'Un autre phrase de passe 77!' } }); assert.equal(r.status, 403);
    r = await s.call('POST', '/api/auth/password', { token: t1, body: { current: 'Correct cheval agrafe! 2026', next: '12345678' } }); assert.equal(r.status, 400);
    r = await s.call('POST', '/api/auth/password', { token: t1, body: { current: 'Correct cheval agrafe! 2026', next: 'Un autre phrase de passe 77!' } }); assert.equal(r.status, 200);
    assert.equal((await s.call('GET', '/api/auth/me', { token: t2 })).status, 401, 'autre session révoquée');
    assert.equal((await s.call('GET', '/api/auth/me', { token: t1 })).status, 200);
    await s.call('POST', '/api/auth/logout', { token: t1 });
    assert.equal((await s.call('GET', '/api/auth/me', { token: t1 })).status, 401);
    assert.equal((await s.login('sess@mail.ci', 'Un autre phrase de passe 77!')).status, 200);
    s.clock.t += 31 * 864e5; const t3 = 'x'.repeat(43);
    assert.equal((await s.call('GET', '/api/auth/me', { token: t3 })).status, 401);
  } finally { s.close(); }
});
test('en-têtes de sécurité et erreurs sans fuite d\'information', async () => {
  const s = await start();
  try {
    const r = await s.call('POST', '/api/auth/login', { body: { email: 'a@b.ci', password: 'x' } });
    assert.equal(r.headers.get('x-content-type-options'), 'nosniff'); assert.equal(r.headers.get('cache-control'), 'no-store');
    const bad = await fetch(s.base + '/api/auth/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{pas du json' });
    assert.equal(bad.status, 400); assert.ok(!/Error|at |node:/.test(await bad.text()));
    const big = await fetch(s.base + '/api/auth/login', { method: 'POST', body: 'x'.repeat(100000) }).then(r => r.status).catch(() => 'fermé');
    assert.ok(big === 413 || big === 'fermé');
  } finally { s.close(); }
});

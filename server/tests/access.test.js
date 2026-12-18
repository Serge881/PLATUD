'use strict';
// Contrôle d'accès : un utilisateur ne peut lire, modifier ni supprimer que SES propres données.
const test = require('node:test');
const assert = require('node:assert/strict');
const { start } = require('./helpers');

const grade = (id, note = 15) => ({ id, subjectId: 's1', period: 'T1', note, sur: 20, coef: 1, label: 'Secret de A' });

test('IDOR : B ne peut ni lire, ni modifier, ni supprimer l\'enregistrement de A', async () => {
  const s = await start();
  try {
    const A = await s.user('a@mail.ci'), B = await s.user('b@mail.ci');
    assert.equal((await s.call('PUT', '/api/records/grades/g1', { token: A, body: { data: grade('g1', 18) } })).status, 200);
    // B essaie d'atteindre l'identifiant de A
    assert.equal((await s.call('GET', '/api/records/grades/g1', { token: B })).status, 404);
    assert.equal((await s.call('DELETE', '/api/records/grades/g1', { token: B })).status, 404);
    // B écrit sur le MÊME identifiant : cela crée SA propre ligne et n'écrase pas celle de A
    assert.equal((await s.call('PUT', '/api/records/grades/g1', { token: B, body: { data: grade('g1', 1) } })).status, 200);
    assert.equal((await s.call('GET', '/api/records/grades/g1', { token: A })).json.note, 18, 'la note de A est intacte');
    assert.equal((await s.call('GET', '/api/records/grades/g1', { token: B })).json.note, 1);
    // listes et instantanés séparés
    assert.deepEqual((await s.call('GET', '/api/records/grades', { token: A })).json.rows.map(r => r.note), [18]);
    await s.call('DELETE', '/api/records/grades/g1', { token: B });
    assert.equal((await s.call('GET', '/api/records/grades/g1', { token: A })).status, 200, 'la suppression par B n\'affecte pas A');
  } finally { s.close(); }
});
test('l\'identité vient de la session : un user_id fourni dans la requête est ignoré', async () => {
  const s = await start();
  try {
    const A = await s.user('a@mail.ci'), B = await s.user('b@mail.ci');
    await s.call('PUT', '/api/records/subjects/m1?user_id=A&userId=A', { token: B, body: { data: { id: 'm1', name: 'Maths de B', user_id: 'A' }, user_id: 'A', userId: 'A' } });
    assert.equal((await s.call('GET', '/api/records/subjects', { token: A })).json.rows.length, 0);
    assert.equal((await s.call('GET', '/api/records/subjects', { token: B })).json.rows.length, 1);
    for (const h of [{ 'x-user-id': 'A' }, { 'x-forwarded-user': 'A' }]) assert.equal((await s.call('GET', '/api/records/subjects', { token: B, headers: h })).json.rows[0].name, 'Maths de B');
  } finally { s.close(); }
});
test('sans jeton, jeton falsifié ou jeton d\'un autre : accès refusé partout', async () => {
  const s = await start();
  try {
    const A = await s.user('a@mail.ci');
    const routes = [['GET', '/api/auth/me'], ['GET', '/api/records/grades'], ['GET', '/api/records/grades/x'], ['PUT', '/api/records/grades/x'], ['DELETE', '/api/records/grades/x'], ['GET', '/api/snapshot'], ['PUT', '/api/snapshot'], ['DELETE', '/api/account'], ['POST', '/api/assistant'], ['POST', '/api/auth/logout'], ['POST', '/api/auth/password']];
    for (const [m, p] of routes) {
      assert.equal((await s.call(m, p, { body: m === 'GET' ? undefined : {} })).status, 401, `${m} ${p} sans jeton`);
      assert.equal((await s.call(m, p, { token: A.slice(0, -1) + (A.endsWith('a') ? 'b' : 'a'), body: m === 'GET' ? undefined : {} })).status, 401, `${m} ${p} jeton falsifié`);
    }
    assert.equal((await s.call('GET', '/api/auth/me', { headers: { authorization: 'Basic ' + A } })).status, 401);
    assert.equal((await s.call('GET', '/api/auth/me', { headers: { authorization: 'Bearer ' } })).status, 401);
  } finally { s.close(); }
});
test('instantané : B ne lit ni ne remplace les données de A', async () => {
  const s = await start();
  try {
    const A = await s.user('a@mail.ci'), B = await s.user('b@mail.ci');
    await s.call('PUT', '/api/snapshot', { token: A, body: { tables: { subjects: [{ id: 'm1', name: 'Maths' }], grades: [grade('g1', 12), grade('g2', 14)], kv: [{ k: 'prenom', v: 'Awa' }] } } });
    assert.deepEqual((await s.call('GET', '/api/snapshot', { token: B })).json.tables.grades, []);
    await s.call('PUT', '/api/snapshot', { token: B, body: { tables: { grades: [grade('g9', 3)] } } });
    const a = (await s.call('GET', '/api/snapshot', { token: A })).json.tables;
    assert.equal(a.grades.length, 2); assert.equal(a.subjects.length, 1); assert.equal(a.kv[0].v, 'Awa');
  } finally { s.close(); }
});
test('validation : tables inconnues, identifiants dangereux, données invalides, quotas', async () => {
  const s = await start();
  try {
    const A = await s.user('a@mail.ci');
    assert.equal((await s.call('GET', '/api/records/users', { token: A })).status, 400, 'table users non exposée');
    assert.equal((await s.call('GET', '/api/records/sessions/x', { token: A })).status, 400);
    for (const id of ['..%2f..%2fusers', "x';DROP TABLE records;--", 'a b', 'x'.repeat(65)]) assert.equal((await s.call('GET', `/api/records/grades/${id}`, { token: A })).status, 400, id);
    assert.equal((await s.call('PUT', '/api/records/grades/g1', { token: A, body: { data: 'texte' } })).status, 400);
    assert.equal((await s.call('PUT', '/api/records/grades/g1', { token: A, body: { data: { id: 'AUTRE' } } })).status, 400, 'identifiant incohérent');
    assert.equal((await s.call('PUT', '/api/snapshot', { token: A, body: { tables: { users: [] } } })).status, 400);
    assert.equal((await s.call('PUT', '/api/snapshot', { token: A, body: { tables: { grades: [{ nope: 1 }] } } })).status, 400);
    // l'injection SQL ne modifie rien : la table des comptes est intacte
    assert.equal(s.store.db.prepare('SELECT COUNT(*) n FROM users').get().n, 1);
  } finally { s.close(); }
});
test('chiffrement lié au propriétaire : un chiffré recopié chez un autre utilisateur est illisible', async () => {
  const s = await start();
  try {
    const A = await s.user('a@mail.ci'), B = await s.user('b@mail.ci');
    await s.call('PUT', '/api/records/grades/g1', { token: A, body: { data: grade('g1', 19) } });
    const ua = s.store.db.prepare('SELECT id FROM users ORDER BY created_at, rowid').all();
    const row = s.store.db.prepare('SELECT * FROM records').get();
    // attaquant avec accès à la base : copie le chiffré de A dans le compte B
    s.store.db.prepare('INSERT INTO records VALUES(?,?,?,?,?)').run(ua.find(u => u.id !== row.user_id).id, row.tbl, row.id, row.data, 1);
    const r = await s.call('GET', '/api/records/grades/g1', { token: B });
    assert.ok(r.status === 404 || r.status === 500 || !JSON.stringify(r.json).includes('Secret de A'));
    assert.equal(s.store.get(ua.find(u => u.id !== row.user_id).id, 'grades', 'g1'), undefined, 'donnée illisible');
  } finally { s.close(); }
});
test('suppression du compte : données et sessions effacées, autres comptes intacts', async () => {
  const s = await start();
  try {
    const A = await s.user('a@mail.ci'), B = await s.user('b@mail.ci');
    await s.call('PUT', '/api/records/grades/g1', { token: A, body: { data: grade('g1') } });
    await s.call('PUT', '/api/records/grades/g1', { token: B, body: { data: grade('g1', 5) } });
    assert.equal((await s.call('DELETE', '/api/account', { token: A, body: { password: 'mauvais' } })).status, 403);
    assert.equal((await s.call('DELETE', '/api/account', { token: A, body: { password: 'Correct cheval agrafe! 2026' } })).status, 200);
    assert.equal((await s.call('GET', '/api/auth/me', { token: A })).status, 401);
    assert.equal((await s.login('a@mail.ci')).status, 401);
    assert.equal(s.store.db.prepare('SELECT COUNT(*) n FROM records').get().n, 1);
    assert.equal((await s.call('GET', '/api/records/grades/g1', { token: B })).json.note, 5);
  } finally { s.close(); }
});
test('CORS : seules les origines autorisées reçoivent les en-têtes', async () => {
  const s = await start({ allowedOrigins: 'https://serge881.github.io' });
  try {
    const ok = await s.call('GET', '/api/health', { headers: { origin: 'https://serge881.github.io' } });
    assert.equal(ok.headers.get('access-control-allow-origin'), 'https://serge881.github.io');
    const no = await s.call('GET', '/api/health', { headers: { origin: 'https://pirate.example' } });
    assert.equal(no.headers.get('access-control-allow-origin'), null);
  } finally { s.close(); }
});
test('fichiers statiques : pas de traversée de répertoire, pas de fuite du code serveur ni de la base', async () => {
  const s = await start();
  try {
    for (const p of ['/../package.json', '/%2e%2e/server/app.js', '/server/app.js', '/server/store.js', '/.git/config', '/package.json', '/SUIVI.md', '/..%2f..%2fetc/passwd', '/img/..%2f..%2fserver%2fapp.js'])
      assert.notEqual((await fetch(s.base + p)).status, 200, p);
    assert.equal((await fetch(s.base + '/')).status, 200);
    assert.equal((await fetch(s.base + '/manifest.json')).status, 200);
  } finally { s.close(); }
});
test('assistant : exige un compte et ne révèle pas la configuration', async () => {
  const s = await start();
  try {
    const A = await s.user('a@mail.ci');
    const r = await s.call('POST', '/api/assistant', { token: A, body: { messages: [{ role: 'user', content: 'Bonjour' }] } });
    assert.ok([500, 200, 502].includes(r.status)); assert.ok(!/sk-|api[_-]?key|ANTHROPIC/i.test(JSON.stringify(r.json)));
  } finally { s.close(); }
});

'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { start } = require('./helpers');
const DAY = 864e5, PW = 'Correct cheval agrafe! 2026';

async function monde(s) {
  const mk = async (email, role, extra = {}) => { await s.register(email, PW, { role, name: 'N ' + email, ...extra }); return (await s.login(email)).json.token; };
  const ens = await mk('prof@mail.ci', 'enseignant', { profile: {} });
  const ens2 = await mk('prof2@mail.ci', 'enseignant', { profile: {} });
  const el = await mk('eleve@mail.ci', 'eleve');
  const el2 = await mk('eleve2@mail.ci', 'eleve');
  const par = await mk('parent@mail.ci', 'parent', { profile: {} });
  const par2 = await mk('parent2@mail.ci', 'parent', { profile: {} });
  const cl = (await s.call('POST', '/api/teacher/classes', { token: ens, body: { name: '3e A', level: '3e' } })).json;
  const mat = (await s.call('POST', `/api/teacher/classes/${cl.id}/subjects`, { token: ens, body: { name: 'Maths', coef: 3 } })).json.id;
  const fr = (await s.call('POST', `/api/teacher/classes/${cl.id}/subjects`, { token: ens, body: { name: 'Français', coef: 1 } })).json.id;
  await s.call('POST', '/api/student/join', { token: el, body: { code: cl.joinCode } });
  return { ens, ens2, el, el2, par, par2, cl, mat, fr };
}

test('séparation des espaces : chaque profil n\'atteint que ses routes', async () => {
  const s = await start();
  try {
    const w = await monde(s);
    for (const [t, path] of [[w.el, '/api/teacher/overview'], [w.par, '/api/teacher/overview'], [w.ens, '/api/student/overview'], [w.ens, '/api/parent/children'], [w.el, '/api/school/overview'], [w.el, '/api/admin/users'], [w.ens, '/api/admin/billing'], [w.ens, '/api/records/kv'], [w.par, '/api/snapshot']])
      assert.equal((await s.call('GET', path, { token: t })).status, 403, path);
    // un enseignant ne voit pas la classe d'un collègue
    assert.equal((await s.call('GET', `/api/teacher/classes/${w.cl.id}`, { token: w.ens2 })).status, 404);
    assert.equal((await s.call('DELETE', `/api/teacher/classes/${w.cl.id}`, { token: w.ens2 })).status, 404);
  } finally { s.close(); }
});

test('notes : proposition ≠ note officielle ; validation, correction historisée, refus', async () => {
  const s = await start();
  try {
    const w = await monde(s);
    const pr = await s.call('POST', '/api/student/proposals', { token: w.el, body: { classId: w.cl.id, subjectId: w.mat, period: 'T1', title: 'Devoir 1', value: 14 } });
    assert.equal(pr.status, 201);
    let v = (await s.call('GET', '/api/student/overview', { token: w.el })).json.classes[0];
    assert.equal(v.averages.general, null, 'une proposition en attente n\'entre pas dans les moyennes');
    assert.equal((await s.call('POST', '/api/student/proposals', { token: w.el, body: { classId: w.cl.id, subjectId: w.mat, period: 'T1', value: 25 } })).status, 400, 'note hors 0–20');
    assert.equal((await s.call('POST', '/api/student/proposals', { token: w.el2, body: { classId: w.cl.id, subjectId: w.mat, period: 'T1', value: 10 } })).status, 404, 'élève hors classe');
    assert.equal((await s.call('GET', '/api/teacher/proposals', { token: w.ens2 })).json.proposals.length, 0);
    const dec = (id, body, tok = w.ens) => s.call('POST', `/api/teacher/proposals/${id}/decision`, { token: tok, body });
    assert.equal((await dec(pr.json.id, { action: 'validate' }, w.ens2)).status, 404, 'seul l\'enseignant de la classe décide');
    assert.equal((await dec(pr.json.id, { action: 'validate' }, w.el)).status, 403, 'un élève ne se valide pas lui-même');
    assert.equal((await dec(pr.json.id, { action: 'validate' })).status, 200);
    v = (await s.call('GET', '/api/student/overview', { token: w.el })).json.classes[0]; assert.equal(v.averages.general, 14);
    assert.equal((await dec(pr.json.id, { action: 'correct', value: 12, comment: 'erreur de report' })).status, 200);
    v = (await s.call('GET', '/api/student/overview', { token: w.el })).json.classes[0];
    assert.equal(v.averages.general, 12); assert.deepEqual(v.grades[0].history.map(h => h.action), ['proposition', 'validation', 'correction_ulterieure']);
    const p2 = (await s.call('POST', '/api/student/proposals', { token: w.el, body: { classId: w.cl.id, subjectId: w.fr, period: 'T1', value: 18 } })).json.id;
    await dec(p2, { action: 'reject', comment: 'ne correspond pas à la copie' });
    v = (await s.call('GET', '/api/student/overview', { token: w.el })).json.classes[0]; assert.equal(v.averages.general, 12, 'refusée : non comptée');
    const notes = (await s.call('GET', '/api/notifications', { token: w.el })).json.notifications.map(n => n.title); assert.ok(notes.includes('Note corrigée'));
  } finally { s.close(); }
});

test('notes : validation automatique au bout de 7 jours sans action', async () => {
  const s = await start();
  try {
    const w = await monde(s);
    const id = (await s.call('POST', '/api/student/proposals', { token: w.el, body: { classId: w.cl.id, subjectId: w.mat, period: 'T1', value: 15 } })).json.id;
    s.clock.t += 6 * DAY; let ens = (await s.login('prof@mail.ci')).json.token;
    assert.equal((await s.call('GET', '/api/teacher/proposals', { token: ens })).json.proposals.length, 1, 'jour 6 : toujours en attente');
    s.clock.t += 1 * DAY + 1000; ens = (await s.login('prof@mail.ci')).json.token; const el = (await s.login('eleve@mail.ci')).json.token;
    assert.equal((await s.call('GET', '/api/teacher/proposals', { token: ens })).json.proposals.length, 0);
    const v = (await s.call('GET', '/api/student/overview', { token: el })).json.classes[0];
    assert.equal(v.averages.general, 15); assert.equal(v.grades[0].status, 'auto_validated'); assert.equal(v.grades[0].history.at(-1).actor, 'système');
  } finally { s.close(); }
});

test('parent : ne voit que les enfants associés par code ; bulletin seulement une fois publié', async () => {
  const s = await start();
  try {
    const w = await monde(s);
    await s.call('POST', '/api/teacher/grades', { token: w.ens, body: { classId: w.cl.id, subjectId: w.mat, studentId: s.store.userByEmail('eleve@mail.ci').id, period: 'T1', title: 'Compo', value: 16 } });
    assert.equal((await s.call('POST', '/api/parent/link', { token: w.par, body: { code: 'FAUX1234' } })).status, 404);
    const code = (await s.call('POST', '/api/student/parent-code', { token: w.el })).json.code;
    assert.equal((await s.call('POST', '/api/parent/link', { token: w.par, body: { code } })).status, 200);
    assert.equal((await s.call('POST', '/api/parent/link', { token: w.par2, body: { code } })).status, 404, 'code à usage unique');
    const kids = (await s.call('GET', '/api/parent/children', { token: w.par })).json.children; assert.equal(kids.length, 1);
    const sid = kids[0].id;
    const view = (await s.call('GET', `/api/parent/children/${sid}`, { token: w.par })).json; assert.equal(view.classes[0].averages.general, 16);
    assert.equal((await s.call('GET', `/api/parent/children/${sid}`, { token: w.par2 })).status, 404, 'un autre parent n\'y accède pas');
    const sid2 = s.store.userByEmail('eleve2@mail.ci').id; assert.equal((await s.call('GET', `/api/parent/children/${sid2}`, { token: w.par })).status, 404);
    assert.equal((await s.call('GET', `/api/parent/children/${sid}/bulletin/${w.cl.id}?period=T1`, { token: w.par })).status, 404, 'bulletin non publié');
    await s.call('PUT', `/api/teacher/classes/${w.cl.id}/appreciations`, { token: w.ens, body: { studentId: sid, period: 'T1', text: 'Très bon trimestre' } });
    assert.equal((await s.call('POST', `/api/teacher/classes/${w.cl.id}/bulletins/publish`, { token: w.ens, body: { period: 'T1' } })).status, 200);
    const b = (await s.call('GET', `/api/parent/children/${sid}/bulletin/${w.cl.id}?period=T1`, { token: w.par })).json;
    assert.equal(b.appreciation, 'Très bon trimestre'); assert.equal(b.general, 16);
    assert.ok((await s.call('GET', '/api/notifications', { token: w.par })).json.notifications.some(n => /Bulletin/.test(n.title)), 'le parent est notifié');
    assert.equal((await s.call('DELETE', `/api/parent/children/${sid}`, { token: w.par })).status, 200);
    assert.equal((await s.call('GET', `/api/parent/children/${sid}`, { token: w.par })).status, 404);
  } finally { s.close(); }
});

test('moyenne pondérée : Σ(moyenne matière × coefficient) ÷ Σ coefficients', async () => {
  const s = await start();
  try {
    const w = await monde(s), sid = s.store.userByEmail('eleve@mail.ci').id;
    const g = (subjectId, value) => s.call('POST', '/api/teacher/grades', { token: w.ens, body: { classId: w.cl.id, subjectId, studentId: sid, period: 'T1', value } });
    await g(w.mat, 10); await g(w.mat, 14); await g(w.fr, 8); // Maths 12 (coef 3), Français 8 (coef 1) → (36+8)/4 = 11
    const v = (await s.call('GET', '/api/student/overview', { token: w.el })).json.classes[0]; assert.equal(v.averages.general, 11);
  } finally { s.close(); }
});

test('administration générale et d\'établissement : cloisonnement', async () => {
  const s = await start({ adminEmails: 'root@mail.ci' });
  try {
    await s.register('root@mail.ci', PW, { role: 'parent', profile: {} }); const root = (await s.login('root@mail.ci')).json.token;
    const est = (await s.call('POST', '/api/admin/establishments', { token: root, body: { name: 'Lycée Test' } })).json; assert.ok(est.code);
    const est2 = (await s.call('POST', '/api/admin/establishments', { token: root, body: { name: 'Collège Autre' } })).json;
    assert.equal((await s.call('POST', '/api/admin/school-admins', { token: root, body: { email: 'ecole@mail.ci', password: PW, establishmentId: est.id, name: 'Directeur' } })).status, 201);
    const adm = (await s.login('ecole@mail.ci')).json.token; assert.equal((await s.call('GET', '/api/auth/me', { token: adm })).json.role, 'admin_secondaire');
    await s.register('p@mail.ci', PW, { role: 'enseignant', profile: {}, establishmentCode: est.code }); await s.register('e@mail.ci', PW, { establishmentCode: est.code });
    await s.register('autre@mail.ci', PW, { role: 'enseignant', profile: {}, establishmentCode: est2.code });
    assert.equal((await s.register('bad@mail.ci', PW, { establishmentCode: 'ZZZZZZ' })).json.error, 'code_etablissement_invalide');
    const ov = (await s.call('GET', '/api/school/overview', { token: adm })).json; assert.equal(ov.counts.enseignants, 1); assert.equal(ov.counts.eleves, 1);
    const members = (await s.call('GET', '/api/school/members', { token: adm })).json.members; assert.equal(members.length, 2); assert.ok(!members.some(m => m.email === 'autre@mail.ci'), 'autre établissement invisible');
    const other = s.store.userByEmail('autre@mail.ci').id;
    assert.equal((await s.call('DELETE', `/api/school/members/${other}`, { token: adm })).status, 404);
    assert.equal((await s.call('GET', '/api/admin/users', { token: adm })).status, 403, 'admin d\'établissement ≠ admin général');
    assert.equal((await s.call('GET', '/api/records/kv', { token: adm })).status, 403, 'aucun accès aux données personnelles des élèves');
    // admin général : abonnements et prolongation offerte journalisée
    const bill = (await s.call('GET', '/api/admin/billing', { token: root })).json; assert.ok(bill.stats.trial >= 3); assert.equal(bill.mode, 'off');
    const eid = s.store.userByEmail('e@mail.ci').id;
    assert.equal((await s.call('POST', `/api/admin/users/${eid}/extend`, { token: root, body: { days: 15 } })).status, 200);
    assert.ok((await s.call('GET', '/api/admin/billing', { token: root })).json.log.some(l => l.event === 'prolongation_offerte'));
  } finally { s.close(); }
});

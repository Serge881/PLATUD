'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { start } = require('./helpers');
const billing = require('../billing');
const DAY = 864e5, PW = 'Correct cheval agrafe! 2026';
const SECRET = 'secret-de-test-webhook';
const hook = (s, provider, payload, secret = SECRET) => { const raw = JSON.stringify(payload); return s.call('POST', '/api/billing/webhook/' + provider, { body: payload, headers: { 'x-platud-signature': billing.sign(secret, raw) } }); };
const setMode = m => { process.env.PLATUD_PAY_MODE = m; process.env.PLATUD_PAY_WEBHOOK_SECRET = SECRET; };
test.afterEach(() => { delete process.env.PLATUD_PAY_MODE; delete process.env.PLATUD_PAY_WEBHOOK_SECRET; });

test('tarifs : élève 300, étudiant 400, enseignant 700, parent 700 FCFA', () => {
  assert.deepEqual(billing.PRICES, { eleve: 300, etudiant: 400, enseignant: 700, parent: 700 });
});

test('inscription : chaque compte reçoit 30 jours d\'essai et le profil choisi', async () => {
  const s = await start();
  try {
    for (const [role, profile] of [['eleve', { parcours: 'general', niveau: '3e' }], ['etudiant', { parcours: 'sup', niveau: 'BTS 1', filiere: 'Informatique' }], ['enseignant', {}], ['parent', {}]]) {
      const e = role + '@mail.ci'; const r = await s.register(e, PW, { role, profile, name: 'Nom ' + role }); assert.equal(r.status, 201, role);
      const t = (await s.login(e)).json.token, me = await s.call('GET', '/api/auth/me', { token: t });
      assert.equal(me.json.role, role); assert.equal(me.json.access.state, 'trial'); assert.equal(me.json.access.daysLeft, 30); assert.equal(me.json.access.price, billing.PRICES[role]);
    }
    assert.equal((await s.register('x@mail.ci', PW, { role: 'admin_general' })).json.error, 'profil_requis', 'on ne devient pas administrateur soi-même');
    assert.equal((await s.register('y@mail.ci', PW, { role: 'eleve', profile: { parcours: 'sup', niveau: 'BTS 1', filiere: 'x' } })).json.error, 'parcours_invalide', 'un élève ne voit que les niveaux d\'élève');
    assert.equal((await s.register('z@mail.ci', PW, { role: 'eleve', profile: { parcours: 'general', niveau: 'Terminale' } })).json.error, 'serie_invalide');
  } finally { s.close(); }
});

test('fin d\'essai : accès protégé suspendu (402), compte et données conservés', async () => {
  const s = await start();
  try {
    let t = await s.user('a@mail.ci');
    assert.equal((await s.call('PUT', '/api/records/kv/n', { token: t, body: { data: { k: 'n', v: 1 } } })).status, 200);
    s.clock.t += 29 * DAY; assert.equal((await s.call('GET', '/api/records/kv', { token: t })).status, 200, 'jour 29 : encore actif');
    s.clock.t += 2 * DAY; t = (await s.login('a@mail.ci')).json.token; // nouvelle session : l'ancienne a expiré
    let r = await s.call('GET', '/api/records/kv', { token: t }); assert.equal(r.status, 402); assert.equal(r.json.error, 'abonnement_requis');
    assert.equal((await s.call('GET', '/api/notifications', { token: t })).status, 402);
    assert.equal((await s.call('GET', '/api/auth/me', { token: t })).json.access.state, 'expired', 'le compte reste joignable pour payer');
    assert.equal((await s.call('GET', '/api/billing/status', { token: t })).status, 200);
    const row = s.store.userByEmail('a@mail.ci'); assert.equal(s.store.get(row.id, 'kv', 'n').v, 1, 'données conservées');
  } finally { s.close(); }
});

test('paiement : désactivé par défaut, aucun accès gratuit par cette voie', async () => {
  const s = await start();
  try {
    const t = await s.user('a@mail.ci');
    const r = await s.call('POST', '/api/billing/checkout', { token: t, body: { provider: 'orange_money', phone: '0707070707' } });
    assert.equal(r.status, 503); assert.equal(r.json.error, 'paiement_indisponible');
    assert.equal((await s.call('POST', '/api/billing/webhook/orange_money', { body: {} })).status, 404, 'webhook fermé en mode off');
  } finally { s.close(); }
});

test('paiement : en attente tant que le prestataire n\'a pas confirmé ; le client ne peut rien confirmer', async () => {
  setMode('sandbox');
  const s = await start();
  try {
    const t = await s.user('a@mail.ci', PW);
    const c = await s.call('POST', '/api/billing/checkout', { token: t, body: { provider: 'mtn_momo', phone: '+2250505050505' } });
    assert.equal(c.status, 201); assert.equal(c.json.amount, 300); assert.equal(c.json.status, 'pending');
    const st = await s.call('GET', '/api/billing/status', { token: t });
    assert.equal(st.json.payments[0].status, 'pending'); assert.equal(st.json.access.paidUntil, 0, 'aucune prolongation sans confirmation');
    // le client ne peut pas se déclarer payé en appelant le webhook sans signature valide
    assert.equal((await s.call('POST', '/api/billing/webhook/mtn_momo', { body: { ref: c.json.ref, status: 'SUCCESS', amount: 300, currency: 'XOF' } })).status, 401);
    assert.equal((await hook(s, 'mtn_momo', { ref: c.json.ref, status: 'SUCCESS', amount: 300, currency: 'XOF' }, 'mauvais-secret')).status, 401);
    assert.equal((await s.call('GET', '/api/billing/status', { token: t })).json.access.paidUntil, 0);
    // montant incorrect refusé
    assert.equal((await hook(s, 'mtn_momo', { ref: c.json.ref, status: 'SUCCESS', amount: 1, currency: 'XOF' })).json.error, 'montant_incorrect');
    // mauvais prestataire
    assert.equal((await hook(s, 'orange_money', { ref: c.json.ref, status: 'SUCCESS', amount: 300, currency: 'XOF' })).status, 404);
    assert.equal((await s.call('GET', '/api/billing/status', { token: t })).json.payments[0].status, 'pending');
  } finally { s.close(); }
});

test('paiement confirmé par le prestataire : accès réactivé, renouvellement cumulé, idempotence', async () => {
  setMode('sandbox');
  const s = await start();
  try {
    let t = await s.user('a@mail.ci', PW); const t0 = s.clock.t;
    s.clock.t += 31 * DAY; t = (await s.login('a@mail.ci')).json.token; assert.equal((await s.call('GET', '/api/records/kv', { token: t })).status, 402);
    const c = (await s.call('POST', '/api/billing/checkout', { token: t, body: { provider: 'orange_money', phone: '0707070707' } })).json;
    const ok = { ref: c.ref, status: 'SUCCESS', amount: 300, currency: 'XOF', transactionId: 'TX-1' };
    assert.equal((await hook(s, 'orange_money', ok)).status, 200);
    assert.equal((await s.call('GET', '/api/records/kv', { token: t })).status, 200, 'accès réactivé');
    const a = (await s.call('GET', '/api/auth/me', { token: t })).json.access; assert.equal(a.state, 'active'); assert.equal(a.paidUntil, s.clock.t + 30 * DAY);
    assert.equal((await hook(s, 'orange_money', ok)).status, 200); // rejeu du webhook
    assert.equal((await s.call('GET', '/api/auth/me', { token: t })).json.access.paidUntil, s.clock.t + 30 * DAY, 'un rejeu ne prolonge pas deux fois');
    // renouvellement anticipé : la période s'ajoute à la fin de l'abonnement en cours
    s.clock.t += 10 * DAY; t = (await s.login('a@mail.ci')).json.token;
    const c2 = (await s.call('POST', '/api/billing/checkout', { token: t, body: { provider: 'orange_money', phone: '0707070707' } })).json;
    await hook(s, 'orange_money', { ref: c2.ref, status: 'SUCCESS', amount: 300, currency: 'XOF', transactionId: 'TX-2' });
    assert.equal((await s.call('GET', '/api/auth/me', { token: t })).json.access.paidUntil, t0 + 31 * DAY + 60 * DAY);
    // un identifiant de transaction ne sert qu'une fois
    const c3 = (await s.call('POST', '/api/billing/checkout', { token: t, body: { provider: 'orange_money', phone: '0707070707' } })).json;
    assert.equal((await hook(s, 'orange_money', { ref: c3.ref, status: 'SUCCESS', amount: 300, currency: 'XOF', transactionId: 'TX-1' })).status, 409);
    // fin de l'abonnement : suspension
    s.clock.t += 61 * DAY; t = (await s.login('a@mail.ci')).json.token; assert.equal((await s.call('GET', '/api/records/kv', { token: t })).status, 402);
  } finally { s.close(); }
});

test('paiement refusé par le prestataire : aucun accès accordé', async () => {
  setMode('sandbox');
  const s = await start();
  try {
    let t = await s.user('a@mail.ci', PW); s.clock.t += 31 * DAY; t = (await s.login('a@mail.ci')).json.token;
    const c = (await s.call('POST', '/api/billing/checkout', { token: t, body: { provider: 'mtn_momo', phone: '0707070707' } })).json;
    await hook(s, 'mtn_momo', { ref: c.ref, status: 'FAILED' });
    assert.equal((await s.call('GET', '/api/billing/status', { token: t })).json.payments[0].status, 'failed');
    assert.equal((await s.call('GET', '/api/records/kv', { token: t })).status, 402);
  } finally { s.close(); }
});

test('mode live sans adaptateur de prestataire : aucun paiement ne peut démarrer', async () => {
  setMode('live');
  const s = await start();
  try {
    const t = await s.user('a@mail.ci', PW);
    const r = await s.call('POST', '/api/billing/checkout', { token: t, body: { provider: 'orange_money', phone: '0707070707' } });
    assert.equal(r.status, 503); assert.equal(r.json.error, 'prestataire_non_configure');
    assert.equal((await s.call('POST', '/api/billing/sandbox/confirm', { token: t, body: { ref: 'x' } })).status, 404, 'le simulateur n\'existe pas en live');
  } finally { s.close(); }
});

test('administrateurs : pas d\'abonnement ; parent et enseignant restent soumis à l\'essai', async () => {
  const s = await start({ adminEmails: 'boss@mail.ci' });
  try {
    await s.register('boss@mail.ci', PW, { role: 'parent' }); // l'adresse listée devient administrateur (compat. historique)
    const t = (await s.login('boss@mail.ci')).json.token;
    const me = (await s.call('GET', '/api/auth/me', { token: t })).json; assert.equal(me.role, 'admin_general'); assert.equal(me.access.state, 'exempt');
    s.clock.t += 400 * DAY; const t2 = (await s.login('boss@mail.ci')).json.token; assert.equal((await s.call('GET', '/api/admin/stats', { token: t2 })).status, 200);
  } finally { s.close(); }
});

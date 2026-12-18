/* Abonnement : essai de 30 jours, paiement mensuel, historique. Un paiement n'est « confirmé » que par le prestataire (jamais par cette page). */
(function () {
  'use strict';
  const { el, $, api, msg, clear, fcfa, date, dateTime } = Platud;
  const root = $('app');
  const ROLE = { eleve: 'Élève', etudiant: 'Étudiant', enseignant: 'Enseignant', parent: 'Parent' };
  const PAY = { pending: ['En attente de confirmation', 'warn'], confirmed: ['Confirmé', 'good'], failed: ['Refusé', 'bad'], expired: ['Expiré', 'bad'] };
  let me = null, billing = null, poll = null, pendingRef = null, note = '';

  async function boot() {
    if (!Platud.token()) return location.replace('connexion.html');
    const r = await api('GET', '/auth/me'); if (!r.ok) return;
    me = r.json;
    if (me.access.state === 'exempt') return location.replace(me.home.replace(/^\//, ''));
    await refresh();
  }
  async function refresh() {
    const r = await api('GET', '/billing/status'); if (!r.ok) return;
    billing = r.json; me.access = billing.access; draw();
    const open = billing.payments.find(p => p.status === 'pending');
    clearInterval(poll); if (open) poll = setInterval(check, 5000);
  }
  async function check() { // on interroge NOTRE serveur : il ne change l'état qu'après la confirmation du prestataire
    const r = await api('GET', '/billing/status', null, { quiet: true }); if (!r.ok) return;
    const was = billing.access.state; billing = r.json; me.access = billing.access;
    if (!billing.payments.some(p => p.status === 'pending')) { clearInterval(poll); const last = billing.payments[0]; note = last && last.status === 'confirmed' ? 'Paiement confirmé : ton accès est actif. Merci !' : 'Le paiement n\'a pas abouti. Tu peux réessayer.'; }
    if (was !== billing.access.state || !billing.payments.some(p => p.status === 'pending')) draw();
  }

  function stateCard() {
    const a = billing.access;
    if (a.state === 'trial') return el('div', { class: 'banner trial' }, `Essai gratuit : ${a.daysLeft} jour${a.daysLeft > 1 ? 's' : ''} restant${a.daysLeft > 1 ? 's' : ''} (jusqu'au ${date(a.endsAt)}).`);
    if (a.state === 'active') return el('div', { class: 'banner trial' }, `Abonnement actif jusqu'au ${date(a.endsAt)} (${a.daysLeft} jour${a.daysLeft > 1 ? 's' : ''}).`);
    return el('div', { class: 'banner expired' }, `Ton accès est suspendu depuis le ${date(a.endsAt)}. Ton compte et tes données sont conservés : ils seront de nouveau accessibles dès que ton paiement sera confirmé.`);
  }

  function payForm() {
    const open = billing.payments.find(p => p.status === 'pending');
    if (billing.mode === 'off') return el('div', { class: 'card' }, el('h2', {}, 'Payer mon abonnement'), el('p', {}, 'Le paiement par Orange Money et MTN Mobile Money n\'est pas encore ouvert. Ton essai gratuit continue normalement ; nous t\'indiquerons ici dès que le paiement sera disponible.'));
    if (open) return el('div', { class: 'card' }, el('h2', {}, 'Paiement en cours'), el('p', {}, `Référence : ${open.ref}`), el('p', {}, 'Valide le paiement sur ton téléphone. Ton accès sera activé automatiquement dès que l\'opérateur aura confirmé. Cette page se met à jour toute seule.'),
      billing.mode === 'sandbox' ? el('button', { class: 'warn', onclick: async () => { const r = await api('POST', '/billing/sandbox/confirm', { ref: open.ref }); if (r.ok) check(); else Platud.toast(msg(r), true); } }, 'MODE ESSAI : simuler la confirmation de l\'opérateur') : null);
    const err = el('div', { class: 'err', role: 'alert' }), phone = el('input', { id: 'ph', type: 'tel', inputmode: 'tel', placeholder: 'Ex : 07 07 07 07 07', maxlength: 20 });
    const sel = el('select', { id: 'pv' }, billing.providers.map(p => el('option', { value: p.id, disabled: !p.enabled }, p.label + (p.enabled ? '' : ' (bientôt)'))));
    return el('div', { class: 'card' }, el('h2', {}, 'Payer 1 mois'), el('div', { class: 'price' }, fcfa(billing.access.price)), el('p', { class: 'note' }, '30 jours ajoutés à la fin de ton accès actuel : tu ne perds aucun jour.'),
      el('label', { for: 'pv' }, 'Moyen de paiement'), sel, el('label', { for: 'ph' }, 'Numéro de téléphone Mobile Money'), phone, err,
      billing.mode === 'sandbox' ? el('p', { class: 'note' }, 'Mode essai : aucun argent réel n\'est débité.') : null,
      el('button', { class: 'primary', style: 'width:100%;margin-top:12px', onclick: async e => {
        err.textContent = ''; e.target.disabled = true;
        const r = await api('POST', '/billing/checkout', { provider: sel.value, phone: phone.value }, { quiet: true });
        if (!r.ok) { e.target.disabled = false; err.textContent = msg(r); return; }
        pendingRef = r.json.ref; note = r.json.instructions; await refresh();
      } }, 'Payer'));
  }

  function draw() {
    clear(root);
    root.append(el('div', { class: 'band' }), el('div', { class: 'wrap' },
      el('div', { class: 'top' }, el('div', {}, el('h1', {}, 'Mon abonnement'), el('div', { class: 'who' }, `${me.name || me.email} · ${ROLE[me.role] || ''}`)), el('button', { onclick: Platud.logout }, 'Se déconnecter')),
      stateCard(), note ? el('div', { class: 'banner soon', role: 'status' }, note) : null,
      me.access.allowed ? el('a', { href: me.home.replace(/^\//, ''), style: 'display:inline-block;margin:4px 0 8px;font-weight:700;color:#0b6b44' }, '← Retour à mon espace') : null,
      payForm(),
      el('div', { class: 'card' }, el('h2', {}, 'Tarifs mensuels'), Platud.table(['Profil', 'Prix'], Object.entries(billing.prices).map(([r, p]) => [ROLE[r] + (r === 'enseignant' ? ' (toutes les classes)' : r === 'parent' ? ' (tous les enfants)' : ''), fcfa(p)])), el('p', { class: 'note' }, 'Chaque nouveau compte bénéficie de 30 jours d\'essai gratuit. Sans abonnement actif, l\'accès est suspendu mais ton compte et tes données sont conservés.')),
      el('div', { class: 'card' }, el('h2', {}, 'Historique des paiements'), Platud.table(['Date', 'Montant', 'État'], billing.payments.map(p => [dateTime(p.created_at), fcfa(p.amount), el('span', { class: 'pill ' + (PAY[p.status] || ['', ''])[1] }, (PAY[p.status] || [p.status])[0])]), 'Aucun paiement pour le moment.'))));
  }
  boot();
})();

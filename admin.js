/* Page d'administration de Platud.
   - Fonctionne uniquement avec le serveur (server/), pour les comptes administrateur (compte par défaut, ou PLATUD_ADMIN_EMAILS).
   - Toute la sécurité est côté serveur : cette page ne fait qu'afficher et envoyer des demandes.
   - Aucun texte venant du serveur n'est inséré avec innerHTML : tout passe par textContent (voir el()). */
(function () {
  'use strict';
  const TOK = 'platud_admin_tok'; // sessionStorage : le jeton disparaît quand on ferme l'onglet
  const $ = id => document.getElementById(id);
  const nf = new Intl.NumberFormat('fr-FR');
  const fmtDay = new Intl.DateTimeFormat('fr-FR', { dateStyle: 'medium' });
  const fmtDate = new Intl.DateTimeFormat('fr-FR', { dateStyle: 'medium', timeStyle: 'short' });
  const plural = (n, mot) => `${nf.format(n)} ${mot}${n > 1 ? 's' : ''}`;

  let token = null;
  try { token = sessionStorage.getItem(TOK); } catch { /* stockage indisponible : on reste connecté le temps de la page */ }
  const state = { users: [], locks: [], log: [], tab: 'users', q: '', me: null, asked: false, an: null, imgs: null, stats: null, lvls: null };

  // ---------- petits outils ----------
  /** Crée un élément. Les textes passés en enfants deviennent des nœuds texte (jamais du HTML). */
  function el(tag, props, ...kids) {
    const n = document.createElement(tag);
    for (const [k, v] of Object.entries(props || {})) {
      if (v == null || v === false) continue;
      if (k === 'class') n.className = v;
      else if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
      else n.setAttribute(k, v === true ? '' : v);
    }
    for (const c of kids.flat()) if (c != null) n.append(c);
    return n;
  }
  const cell = (label, ...kids) => el('td', { role: 'cell', 'data-label': label }, ...kids);

  const MSG = {
    identifiants_invalides: 'E-mail ou mot de passe incorrect.',
    acces_refuse: 'Ce compte n\'a pas accès à l\'administration.',
    non_authentifie: 'Session expirée : reconnectez-vous.',
    confirmation_incorrecte: 'L\'adresse saisie ne correspond pas à celle du compte.',
    suppression_interdite: 'Ce compte ne peut pas être supprimé (c\'est le vôtre, ou un autre administrateur).',
    introuvable: 'Élément introuvable : il a peut-être déjà été supprimé.',
    mot_de_passe_incorrect: 'Le mot de passe actuel est incorrect.',
    email_invalide: 'Cette adresse e-mail n\'est pas valide.',
    email_deja_utilise: 'Cette adresse est déjà utilisée par un autre compte.',
    rien_a_modifier: 'Rien à modifier : changez l\'adresse ou saisissez un nouveau mot de passe.',
    blocage_interdit: 'Impossible de bloquer son propre compte ou un administrateur.', image_invalide: 'Image refusée : choisissez une photo (JPG, PNG ou WebP).', image_trop_lourde: 'Image trop lourde même après compression : choisissez-en une plus simple.', images_non_configurees: 'Le changement d\'images n\'est pas activé sur ce serveur (voir PLATUD_IMG_DIR).',
    meme_mot_de_passe: 'Le nouveau mot de passe doit être différent de l\'actuel.'
  };
  const errText = r => {
    if (r.status === 0) return 'Impossible de joindre le serveur. Cette page ne fonctionne qu\'avec le serveur Platud.';
    if (r.json.error === 'trop_de_tentatives') return `Trop de tentatives. Réessayez dans ${Math.max(1, Math.ceil((r.json.retryAfter || 60) / 60))} minute(s).`;
    if (r.json.error === 'mot_de_passe_refuse' && Array.isArray(r.json.raisons)) return r.json.raisons.join(' ');
    return MSG[r.json.error] || 'Une erreur est survenue. Réessayez.';
  };

  async function api(method, path, body) {
    let r;
    try {
      r = await fetch('/api' + path, {
        method,
        headers: { ...(body ? { 'content-type': 'application/json' } : {}), ...(token ? { authorization: 'Bearer ' + token } : {}) },
        body: body ? JSON.stringify(body) : undefined
      });
    } catch { return { status: 0, json: {} }; }
    let json = {};
    try { json = await r.json(); } catch { /* réponse vide */ }
    return { status: r.status, json };
  }

  function notify(msg, bad) {
    const s = $('status');
    s.textContent = msg; s.className = 'status ' + (bad ? 'bad' : 'ok');
    clearTimeout(notify.t);
    notify.t = setTimeout(() => { s.textContent = ''; s.className = 'status'; }, 6000);
  }

  // ---------- connexion / déconnexion ----------
  const show = view => { $('login').hidden = view !== 'login'; $('app').hidden = view !== 'app'; };
  function toLogin(msg) {
    token = null;
    try { sessionStorage.removeItem(TOK); } catch { /* rien à faire */ }
    $('password').value = ''; $('loginErr').textContent = msg || '';
    show('login');
    (msg ? $('password') : $('email')).focus();
  }
  async function leave(msg) { if (token) await api('POST', '/auth/logout'); toLogin(msg); }

  async function start() {
    if (!token) return toLogin();
    const me = await api('GET', '/auth/me');
    if (me.status === 200 && me.json.admin) {
      state.me = me.json; renderMe(); show('app'); await load();
      if (me.json.mustChange && !state.asked) { state.asked = true; openAccount(); } // une seule fois : le bandeau reste ensuite
      return;
    }
    if (me.status === 200) return leave(MSG.acces_refuse); // compte valide mais pas administrateur
    toLogin(me.status === 401 ? '' : errText(me));
  }

  $('loginForm').addEventListener('submit', async e => {
    e.preventDefault();
    const btn = $('loginBtn'); btn.disabled = true; $('loginErr').textContent = '';
    const r = await api('POST', '/auth/login', { email: $('email').value.trim(), password: $('password').value });
    btn.disabled = false;
    if (r.status !== 200) { $('loginErr').textContent = errText(r); return; }
    token = r.json.token;
    try { sessionStorage.setItem(TOK, token); } catch { /* rien à faire */ }
    start();
  });
  $('logout').addEventListener('click', () => leave(''));
  $('refresh').addEventListener('click', async () => { await load(); notify('Données actualisées.'); });

  function renderMe() {
    $('who').textContent = 'Connecté : ' + state.me.email;
    $('heroTitle').textContent = 'Bonjour ' + state.me.email.split('@')[0] + ' ';
    $('mustChange').hidden = !state.me.mustChange;
  }

  // ---------- chargement ----------
  async function load() {
    const res = await Promise.all([api('GET', '/admin/stats'), api('GET', '/admin/users'), api('GET', '/admin/locks'), api('GET', '/admin/log'), api('GET', '/admin/analytics'), api('GET', '/admin/images'), api('GET', '/admin/levels'), api('GET', '/admin/billing'), api('GET', '/admin/establishments')]);
    if (res.some(r => r.status === 401)) return toLogin(MSG.non_authentifie);
    const ko = res.find(r => r.status !== 200);
    if (ko) return notify(errText(ko), true);
    const [stats, users, locks, log, an, imgs, lvls, bill, ests] = res;
    state.bill = bill.json; state.ests = ests.json.establishments;
    state.lvls = lvls.json;
    state.an = an.json; state.imgs = imgs.json; state.stats = stats.json;
    state.users = users.json.users; state.locks = locks.json.locks; state.log = log.json.log;
    renderFigures(stats.json); renderTabs(); renderUsers(); renderLocks(); renderLog(); renderDash(); renderLevels(); renderImages(); renderSystem(); renderBilling(); renderEst();
  }

  // ---------- affichage ----------
  function renderFigures(s) {
    const st = state.an || {}, blocked = state.users.filter(u => u.blocked).length;
    const items = [['Comptes', s.users], ['Nouveaux en 7 jours', s.newLast7d], ['Actifs en 7 jours', st.activeUsers7d || 0], ['Mineurs', s.minors], ['Comptes bloqués', blocked], ['Blocages de connexion', s.locks]];
    $('figures').replaceChildren(...items.map(([label, n]) => el('div', {}, el('span', { class: 'tx' }, el('dt', {}, label), el('dd', {}, nf.format(n))))));
  }

  function renderTabs() {
    $('tab-users').textContent = ` Comptes (${nf.format(state.users.length)})`;
    $('tab-locks').textContent = ` Blocages (${nf.format(state.locks.length)})`;
    $('tab-log').textContent = ' Journal';
  }
  function selectTab(name, focus) {
    state.tab = name;
    for (const b of document.querySelectorAll('[role=tab]')) {
      const on = b.dataset.tab === name;
      b.setAttribute('aria-selected', on ? 'true' : 'false'); b.tabIndex = on ? 0 : -1;
      $('panel-' + b.dataset.tab).hidden = !on;
      if (on && focus) b.focus();
    }
  }
  const tabs = [...document.querySelectorAll('[role=tab]')];
  tabs.forEach((b, i) => {
    b.addEventListener('click', () => selectTab(b.dataset.tab));
    b.addEventListener('keydown', e => { // flèches gauche / droite entre les onglets
      const d = (e.key === 'ArrowRight' || e.key === 'ArrowDown') ? 1 : (e.key === 'ArrowLeft' || e.key === 'ArrowUp') ? -1 : 0;
      if (d) { e.preventDefault(); selectTab(tabs[(i + d + tabs.length) % tabs.length].dataset.tab, true); }
    });
  });

  const emptyRow = (cols, text) => el('tr', { role: 'row' }, el('td', { role: 'cell', colspan: cols, class: 'empty' }, text));

  function renderUsers() {
    const q = state.q.trim().toLowerCase();
    const rows = state.users.filter(u => !q || u.email.toLowerCase().includes(q));
    $('count').textContent = q ? `${plural(rows.length, 'résultat')} sur ${nf.format(state.users.length)}` : plural(state.users.length, 'compte');
    const body = $('usersBody');
    if (!rows.length) return body.replaceChildren(emptyRow(6, state.users.length ? 'Aucun compte ne correspond à cette recherche.' : 'Aucun compte pour le moment. Ils apparaîtront ici dès qu\'un élève s\'inscrit.'));
    body.replaceChildren(...rows.map(userRow));
  }
  function userRow(u) {
    const ROLE = { eleve: 'Élève', etudiant: 'Étudiant', enseignant: 'Enseignant', parent: 'Parent', admin_secondaire: 'Admin établissement', admin_general: 'Admin général' };
    const A = u.access || {}, ST = { trial: `essai (${A.daysLeft} j)`, active: `abonné (${A.daysLeft} j)`, expired: 'accès suspendu', exempt: '' };
    const profil = (ROLE[u.role] || u.role) + (ST[A.state] ? ' · ' + ST[A.state] : '') + (u.minor ? (u.parentConsent ? ' · mineur (accord reçu)' : ' · mineur') : '');
    return el('tr', { role: 'row' },
      el('td', { role: 'cell', class: 'mail' }, u.email, u.admin ? el('span', { class: 'tag' }, 'Administrateur') : null, u.blocked ? el('span', { class: 'tag o' }, 'Bloqué') : null),
      cell('Profil', profil),
      cell('Inscrit le', fmtDay.format(new Date(u.createdAt))),
      cell('Données', u.records ? plural(u.records, 'enregistrement') : 'Aucune'),
      cell('Appareils', u.sessions ? plural(u.sessions, 'appareil') : 'Aucun'),
      el('td', { role: 'cell', class: 'actions' },
        el('button', { type: 'button', disabled: u.admin, 'aria-label': (u.blocked ? 'Débloquer ' : 'Bloquer ') + u.email, onclick: () => toggleBlock(u) }, u.blocked ? 'Débloquer' : 'Bloquer'),
        ['eleve', 'etudiant', 'enseignant', 'parent'].includes(u.role) ? el('button', { type: 'button', 'aria-label': 'Offrir 30 jours à ' + u.email, onclick: () => extend(u) }, '+30 jours') : null,
        el('button', { type: 'button', disabled: !u.sessions, 'aria-label': 'Déconnecter ' + u.email + ' de tous ses appareils', onclick: () => revoke(u) }, 'Déconnecter'),
        el('button', { type: 'button', class: 'quiet-danger', disabled: u.admin, title: u.admin ? 'Un administrateur ne peut pas être supprimé ici.' : null, 'aria-label': 'Supprimer le compte ' + u.email, onclick: () => remove(u) }, 'Supprimer…')));
  }

  // ---------- abonnements, paiements, établissements ----------
  const PAYST = { pending: 'En attente', confirmed: 'Confirmé', failed: 'Refusé', expired: 'Expiré' };
  const ROLEL = { eleve: 'Élève', etudiant: 'Étudiant', enseignant: 'Enseignant', parent: 'Parent' };
  async function extend(u) {
    const ok = await ask({ title: 'Offrir 30 jours ?', text: `${u.email} reçoit 30 jours d'accès gratuits (geste commercial). Ce n'est pas un paiement : l'opération est enregistrée comme « prolongation offerte » dans le journal.`, confirm: 'Offrir 30 jours' });
    if (ok !== null) act('POST', '/admin/users/' + encodeURIComponent(u.id) + '/extend', { days: 30 }, '30 jours offerts à ' + u.email + '.');
  }
  function renderBilling() {
    const b = state.bill; if (!b) return;
    const S = b.stats, fmt = n => nf.format(n) + ' FCFA';
    const modeTxt = { off: 'Paiement fermé : aucun paiement possible (aucune intégration activée).', sandbox: 'MODE ESSAI : paiements simulés, aucun argent réel.', live: 'Mode réel : confirmations par le prestataire uniquement.' }[b.mode];
    $('billingBody').replaceChildren(
      el('div', { class: 'card' }, el('h3', {}, 'Abonnements'), el('p', { class: 'sub' }, modeTxt),
        el('dl', { class: 'kv', style: 'padding:0' }, [['En essai gratuit', S.trial], ['Abonnés actifs', S.active], ['Accès suspendus (expirés)', S.expired], ['Paiements en attente', S.pendingPayments], ['Encaissé sur 30 jours (confirmé)', fmt(S.revenue30d)]].map(([k, v]) => el('div', {}, el('dt', {}, k), el('dd', {}, typeof v === 'number' ? nf.format(v) : v)))),
        el('p', { class: 'sub' }, 'Tarifs : ' + Object.entries(b.prices).map(([r, p]) => `${ROLEL[r]} ${fmt(p)}`).join(' · '))),
      el('div', { class: 'card', style: 'margin-top:14px' }, el('h3', {}, 'Derniers paiements'), el('p', { class: 'sub' }, 'Un paiement n\'est « Confirmé » que sur confirmation officielle du prestataire.'),
        el('div', { class: 'scroll' }, el('table', {}, el('thead', {}, el('tr', {}, ['Date', 'Compte', 'Profil', 'Montant', 'Prestataire', 'État', 'Référence'].map(h => el('th', {}, h)))),
          el('tbody', {}, b.payments.length ? b.payments.map(p => el('tr', {}, cell('Date', fmtDate.format(new Date(p.createdAt))), cell('Compte', p.email), cell('Profil', ROLEL[p.plan] || p.plan), cell('Montant', fmt(p.amount)), cell('Prestataire', p.provider === 'orange_money' ? 'Orange Money' : p.provider === 'mtn_momo' ? 'MTN MoMo' : p.provider), cell('État', PAYST[p.status] || p.status), cell('Réf.', p.ref))) : [emptyRow(7, 'Aucun paiement pour le moment.')])))),
      el('div', { class: 'card', style: 'margin-top:14px' }, el('h3', {}, 'Journal des abonnements'), el('ul', { class: 'list' }, b.log.length ? b.log.map(l => el('li', {}, el('span', {}, l.event.replace(/_/g, ' ')), el('span', {}, fmtDate.format(new Date(l.at)) + (l.detail ? ' — ' + l.detail : '')))) : [el('li', {}, 'Rien pour le moment.')])));
  }
  function renderEst() {
    const list = state.ests || [];
    const nm = el('input', { type: 'text', id: 'estName', maxlength: 80, placeholder: 'Nom de l\'établissement' });
    const aEmail = el('input', { type: 'email', maxlength: 254, placeholder: 'E-mail de l\'administrateur' }), aName = el('input', { type: 'text', maxlength: 80, placeholder: 'Nom de l\'administrateur' }), aPw = el('input', { type: 'text', maxlength: 100, placeholder: 'Mot de passe provisoire (10 caractères minimum)' });
    const sel = el('select', {}, list.map(e => el('option', { value: e.id }, e.name)));
    const msgBox = el('p', { class: 'err', role: 'alert' });
    $('estBody').replaceChildren(
      el('div', { class: 'card' }, el('h3', {}, 'Nouvel établissement'), el('p', { class: 'sub' }, 'Un code est généré : les enseignants, élèves et étudiants le saisissent pour rejoindre l\'établissement.'), nm,
        el('button', { type: 'button', class: 'primary', style: 'margin-top:10px', onclick: async () => { const r = await api('POST', '/admin/establishments', { name: nm.value }); if (r.status === 201) { notify('Établissement créé. Code : ' + r.json.code); load(); } else notify(errText(r), true); } }, 'Créer')),
      el('div', { class: 'card', style: 'margin-top:14px' }, el('h3', {}, 'Nouvel administrateur d\'établissement'), list.length ? el('div', {}, sel, aName, aEmail, aPw, msgBox,
        el('button', { type: 'button', class: 'primary', style: 'margin-top:10px', onclick: async () => { msgBox.textContent = ''; const r = await api('POST', '/admin/school-admins', { establishmentId: sel.value, name: aName.value, email: aEmail.value, password: aPw.value }); if (r.status === 201) { notify('Administrateur créé : il devra changer son mot de passe à la première connexion.'); load(); } else msgBox.textContent = errText(r); } }, 'Créer le compte')) : el('p', { class: 'sub' }, 'Crée d\'abord un établissement.')),
      el('div', { class: 'card', style: 'margin-top:14px' }, el('h3', {}, `Établissements (${list.length})`), el('div', { class: 'scroll' }, el('table', {}, el('thead', {}, el('tr', {}, ['Nom', 'Code', 'Membres', 'Administrateurs'].map(h => el('th', {}, h)))),
        el('tbody', {}, list.length ? list.map(e => el('tr', {}, cell('Nom', e.name), cell('Code', e.code), cell('Membres', String(e.members)), cell('Admins', e.admins.join(', ') || '—'))) : [emptyRow(4, 'Aucun établissement.')])))));
  }

  const LOCK_CAUSE = { ip: 'Trop de connexions ratées depuis cette adresse IP', compte: 'Trop de connexions ratées sur ce compte', inscription: 'Trop d\'inscriptions depuis cette adresse IP' };
  /** Clé de blocage → texte lisible (« i:41.0.0.1 » devient « 41.0.0.1 », une empreinte de compte est raccourcie). */
  const lockWho = key => key.startsWith('a:') ? 'Compte (empreinte ' + key.slice(2, 10) + '…)' : key.slice(2);
  const wait = s => s >= 60 ? `${Math.floor(s / 60)} min ${String(s % 60).padStart(2, '0')} s` : `${s} s`;

  function renderLocks() {
    const body = $('locksBody');
    if (!state.locks.length) return body.replaceChildren(emptyRow(5, 'Aucun blocage en cours.'));
    body.replaceChildren(...state.locks.map(l => el('tr', { role: 'row' },
      cell('Cause', LOCK_CAUSE[l.type] || 'Blocage'),
      cell('Concerné', lockWho(l.key)),
      cell('Échecs', nf.format(l.fails)),
      cell('Se débloque dans', wait(l.retryAfter)),
      el('td', { role: 'cell', class: 'actions' }, el('button', { type: 'button', onclick: () => unlock(l) }, 'Débloquer')))));
  }

  const LOG_ACTION = { sessions_revoquees: 'Appareils déconnectés', compte_supprime: 'Compte supprimé', blocage_leve: 'Blocage levé', identifiants_modifies: 'Adresse et mot de passe modifiés', email_modifie: 'Adresse e-mail modifiée', mot_de_passe_modifie: 'Mot de passe modifié', image_changee: 'Image remplacée', compte_bloque: 'Compte bloqué', compte_debloque: 'Compte débloqué', niveau_modifie: 'Niveau modifié', niveau_retabli: 'Niveau rétabli', image_restauree: 'Image rétablie' };
  function renderLog() {
    const body = $('logBody');
    if (!state.log.length) return body.replaceChildren(emptyRow(4, 'Aucune action pour le moment.'));
    body.replaceChildren(...state.log.map(g => el('tr', { role: 'row' },
      cell('Date', fmtDate.format(new Date(g.at))),
      cell('Par', g.admin),
      cell('Action', LOG_ACTION[g.action] || g.action),
      cell('Concerné', /^[iar]:/.test(g.target) ? lockWho(g.target) : g.target))));
  }

  $('q').addEventListener('input', e => { state.q = e.target.value; renderUsers(); });

  // ---------- fenêtre de confirmation ----------
  /** Retourne une promesse : null si annulé, sinon le texte tapé (chaîne vide s'il n'y avait rien à taper). */
  function ask({ title, text, confirm, danger, typeToConfirm }) {
    return new Promise(resolve => {
      const dlg = $('dlg'), input = $('dlgInput'), ok = $('dlgOk');
      $('dlgTitle').textContent = title; $('dlgText').textContent = text;
      ok.textContent = confirm; ok.className = danger ? 'danger' : 'primary';
      $('dlgTypeWrap').hidden = !typeToConfirm;
      if (typeToConfirm) $('dlgTypeLabel').textContent = 'Pour confirmer, retapez l\'adresse : ' + typeToConfirm;
      input.value = ''; ok.disabled = !!typeToConfirm;
      let done = false;
      const finish = v => { if (done) return; done = true; if (dlg.open) dlg.close(); resolve(v); };
      input.oninput = () => { ok.disabled = !!typeToConfirm && input.value.trim().toLowerCase() !== typeToConfirm.toLowerCase(); };
      ok.onclick = () => finish(input.value);
      $('dlgCancel').onclick = () => finish(null);
      dlg.onclose = () => finish(null); // touche Échap
      dlg.showModal();
      (typeToConfirm ? input : $('dlgCancel')).focus();
    });
  }

  // ---------- actions ----------
  /** Envoie la demande, puis recharge les données ou affiche l'erreur. */
  async function act(method, path, body, okMsg) {
    const r = await api(method, path, body);
    if (r.status === 200) { notify(okMsg); return load(); }
    if (r.status === 401) return toLogin(MSG.non_authentifie);
    notify(errText(r), true);
  }
  async function revoke(u) {
    const ok = await ask({ title: 'Déconnecter ce compte ?', text: `${u.email} sera déconnecté de tous ses appareils. Ses données ne sont pas touchées.`, confirm: 'Déconnecter' });
    if (ok !== null) act('DELETE', '/admin/users/' + encodeURIComponent(u.id) + '/sessions', null, 'Appareils déconnectés : ' + u.email + '.');
  }
  async function remove(u) {
    const typed = await ask({ title: 'Supprimer ce compte ?', text: `Le compte ${u.email} et toutes ses données chiffrées seront effacés définitivement. Cette action est irréversible.`, confirm: 'Supprimer le compte', danger: true, typeToConfirm: u.email });
    if (typed !== null) act('DELETE', '/admin/users/' + encodeURIComponent(u.id), { confirm: typed }, 'Compte supprimé : ' + u.email + '.');
  }
  async function toggleBlock(u) {
    if (u.blocked) return act('POST', '/admin/users/' + encodeURIComponent(u.id) + '/block', { blocked: false }, 'Compte débloqué : ' + u.email + '.');
    const ok = await ask({ title: 'Bloquer ce compte ?', text: `${u.email} ne pourra plus se connecter et sera déconnecté de tous ses appareils. Ses données sont conservées ; vous pouvez le débloquer à tout moment.`, confirm: 'Bloquer' });
    if (ok !== null) act('POST', '/admin/users/' + encodeURIComponent(u.id) + '/block', { blocked: true }, 'Compte bloqué : ' + u.email + '.');
  }
  function unlock(l) { act('DELETE', '/admin/locks', { key: l.key }, 'Blocage levé.'); }

  // ---------- mon compte : changer l'adresse et le mot de passe ----------
  const credFields = ['credNext', 'credNext2', 'credCurrent'];
  function openAccount() {
    $('credEmail').value = state.me ? state.me.email : '';
    for (const id of credFields) { $(id).value = ''; $(id).type = 'password'; }
    $('credShow').checked = false; $('credErr').textContent = ''; $('credOk').disabled = false;
    $('credDlg').showModal();
    $('credNext').focus();
  }
  $('account').addEventListener('click', openAccount);
  $('mustChangeBtn').addEventListener('click', openAccount);
  $('credCancel').addEventListener('click', () => $('credDlg').close());
  $('credShow').addEventListener('change', e => { for (const id of credFields) $(id).type = e.target.checked ? 'text' : 'password'; });
  $('credForm').addEventListener('submit', async e => {
    e.preventDefault();
    const err = t => { $('credErr').textContent = t; };
    const email = $('credEmail').value.trim(), next = $('credNext').value, current = $('credCurrent').value;
    err('');
    if (next && next !== $('credNext2').value) return err('Les deux nouveaux mots de passe ne sont pas identiques.');
    if (!current) { $('credCurrent').focus(); return err('Saisissez votre mot de passe actuel pour valider.'); }
    const body = { current };
    if (email && email.toLowerCase() !== state.me.email.toLowerCase()) body.email = email;
    if (next) body.next = next;
    if (!body.email && !body.next) return err(MSG.rien_a_modifier);
    $('credOk').disabled = true;
    const r = await api('POST', '/admin/credentials', body);
    $('credOk').disabled = false;
    if (r.status === 401) { $('credDlg').close(); return toLogin(MSG.non_authentifie); }
    if (r.status !== 200) return err(errText(r));
    $('credDlg').close();
    state.me = { ...state.me, email: r.json.email, mustChange: r.json.mustChange };
    renderMe(); load();
    notify(body.email && body.next ? 'Adresse et mot de passe modifiés. Utilisez-les à la prochaine connexion.' : body.email ? 'Adresse e-mail modifiée : utilisez-la à la prochaine connexion.' : 'Mot de passe modifié.');
  });

  document.addEventListener('click', e => { const g = e.target.closest && e.target.closest('[data-go]'); if (g) selectTab(g.dataset.go, true); });

  // ---------- graphiques (SVG dessinés ici : aucune bibliothèque, aucun script externe) ----------
  const NS = 'http://www.w3.org/2000/svg', COL = ['#0b6b44', '#f77f00', '#009e60', '#e0a800', '#7fb89c', '#b35500', '#5f7268'];
  function sv(tag, a, ...kids) { const n = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(a || {})) n.setAttribute(k, v); for (const c of kids) if (c != null) n.append(c); return n; }
  const today = () => Math.floor(Date.now() / 864e5);
  const lastDays = n => Array.from({ length: n }, (_, i) => today() - n + 1 + i);
  const dayLabel = d => new Intl.DateTimeFormat('fr-FR', { day: '2-digit', month: '2-digit', timeZone: 'UTC' }).format(new Date(d * 864e5));
  const countBy = (rows, key) => { const m = new Map(); for (const r of rows) m.set(r[key], (m.get(r[key]) || 0) + (r.n ?? 1)); return m; };
  const fill = (id, ...k) => $(id).replaceChildren(...k);
  const noData = t => el('p', { class: 'hint' }, t || 'Pas encore de données.');

  /** Histogramme ou courbe. type : 'bar' | 'line'. */
  function chart(vals, labels, type, color, unit) {
    const W = 600, H = 190, L = 34, B = 22, T = 10, max = Math.max(1, ...vals), step = (W - L - 6) / vals.length;
    const y = v => T + (H - T - B) * (1 - v / max), g = sv('svg', { class: 'chart', viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': `${unit} : total ${nf.format(vals.reduce((a, b) => a + b, 0))}, maximum ${nf.format(max)}` });
    for (const f of [0, .5, 1]) { g.append(sv('line', { x1: L, x2: W - 4, y1: y(max * f), y2: y(max * f), stroke: '#e3dcc9', 'stroke-dasharray': f ? '3 4' : '0' }), sv('text', { x: L - 6, y: y(max * f) + 4, 'text-anchor': 'end' }, String(Math.round(max * f)))); }
    if (type === 'bar') vals.forEach((v, i) => g.append(sv('rect', { x: L + i * step + step * .15, y: y(v), width: step * .7, height: Math.max(v ? 2 : 0, H - B - y(v)), rx: 3, fill: color }, sv('title', {}, `${labels[i]} : ${nf.format(v)} ${unit}`))));
    else {
      const pts = vals.map((v, i) => [L + i * step + step / 2, y(v)]);
      g.append(sv('path', { d: `M${pts[0][0]},${H - B} ` + pts.map(p => `L${p[0]},${p[1]}`).join(' ') + ` L${pts.at(-1)[0]},${H - B}Z`, fill: color, opacity: .15 }), sv('polyline', { points: pts.map(p => p.join(',')).join(' '), fill: 'none', stroke: color, 'stroke-width': 3, 'stroke-linejoin': 'round' }));
      pts.forEach((p, i) => { if (vals.length <= 45 || i === vals.length - 1) g.append(sv('circle', { cx: p[0], cy: p[1], r: 3, fill: color }, sv('title', {}, `${labels[i]} : ${nf.format(vals[i])} ${unit}`))); });
    }
    [0, Math.floor((vals.length - 1) / 2), vals.length - 1].forEach(i => g.append(sv('text', { x: L + i * step + step / 2, y: H - 5, 'text-anchor': i === 0 ? 'start' : i === vals.length - 1 ? 'end' : 'middle' }, labels[i])));
    return g;
  }
  /** Anneau + légende. parts : [{label, value}] */
  function donut(parts) {
    const tot = parts.reduce((a, p) => a + p.value, 0); if (!tot) return noData();
    const R = 40, C = 2 * Math.PI * R; let off = 0;
    const g = sv('svg', { viewBox: '0 0 100 100', role: 'img', 'aria-label': parts.map(p => `${p.label} : ${p.value}`).join(', ') });
    parts.forEach((p, i) => { if (!p.value) return; const len = C * p.value / tot; g.append(sv('circle', { cx: 50, cy: 50, r: R, fill: 'none', stroke: COL[i % COL.length], 'stroke-width': 16, 'stroke-dasharray': `${len} ${C - len}`, 'stroke-dashoffset': -off, transform: 'rotate(-90 50 50)' })); off += len; });
    g.append(sv('text', { x: 50, y: 55, 'text-anchor': 'middle', style: 'font:800 16px system-ui;fill:#12281f' }, nf.format(tot)));
    return el('div', { class: 'donutwrap' }, g, el('ul', { class: 'legend' }, parts.map((p, i) => el('li', {}, el('i', { style: 'background:' + COL[i % COL.length] }), p.label, el('b', {}, `${nf.format(p.value)} (${Math.round(100 * p.value / tot)} %)`)))));
  }
  /** Barres horizontales. rows : [{label, value, text?}] ; max : valeur de 100 %. */
  function hbars(rows, max, empty) {
    if (!rows.length) return noData(empty);
    const m = max || Math.max(1, ...rows.map(r => r.value));
    return el('div', { class: 'hb' }, rows.map(r => el('div', {}, el('div', { class: 'l' }, el('span', {}, r.label), el('b', {}, r.text || nf.format(r.value))), el('div', { class: 't' }, el('i', { style: `width:${Math.max(2, Math.min(100, 100 * r.value / m))}%` })))));
  }
  const TBL = { kv: 'Réglages', subjects: 'Matières', homework: 'Devoirs', events: 'Événements', grades: 'Notes', docs: 'Documents', revs: 'Révisions', slots: 'Planning', annales: 'Annales', archives: 'Archives', cards: 'Cartes mémoire', quizzes: 'Quiz', tries: 'Essais de quiz', focus: 'Séances chrono' };
  const tablesRows = () => ((state.an && state.an.tables) || []).map(t => ({ label: TBL[t.tbl] || t.tbl, value: t.n }));
  const series = (rows, days) => { const m = countBy(rows || [], 'd'); return days.map(d => m.get(d) || 0); };

  function renderDash() {
    const u = state.users, d30 = lastDays(30), st = state.stats || {};
    const signups = series(u.map(x => ({ d: Math.floor(x.createdAt / 864e5) })), d30);
    fill('chSignups', u.length ? chart(signups, d30.map(dayLabel), 'bar', '#0b6b44', 'inscription(s)') : noData('Aucune inscription pour le moment.'));
    const adults = u.filter(x => !x.minor).length, mc = u.filter(x => x.minor && x.parentConsent).length, mn = u.filter(x => x.minor && !x.parentConsent).length;
    fill('chProfiles', donut([{ label: 'Adultes', value: adults }, { label: 'Mineurs avec accord parental', value: mc }, { label: 'Mineurs sans accord', value: mn }]));
    const d90 = lastDays(90), per = series(u.map(x => ({ d: Math.floor(x.createdAt / 864e5) })), d90); let cum = u.filter(x => Math.floor(x.createdAt / 864e5) < d90[0]).length;
    fill('chGrowth', u.length ? chart(per.map(v => (cum += v)), d90.map(dayLabel), 'line', '#009e60', 'compte(s)') : noData());
    $('recent').replaceChildren(...(u.length ? u.slice(0, 6).map(x => el('li', {}, el('span', {}, x.email), el('span', {}, fmtDay.format(new Date(x.createdAt))))) : [el('li', {}, 'Aucun compte pour le moment.')]));
    const w = [];
    w.push(state.me && state.me.mustChange ? ['Mot de passe par défaut', 'À changer', 1] : ['Mot de passe administrateur', 'Personnalisé', 0]);
    w.push([`Blocages en cours`, st.locks ? plural(st.locks, 'blocage') : 'Aucun', st.locks]);
    w.push(['Mineurs sans accord parental', mn ? plural(mn, 'compte') : 'Aucun', mn]);
    w.push(['Comptes bloqués', plural(u.filter(x => x.blocked).length, 'compte'), 0]);
    const sys = state.an && state.an.system; w.push(['Images personnalisées', sys ? `${sys.customImages} sur ${(state.imgs.images || []).length}` : '—', 0]);
    $('watch').replaceChildren(...w.map(([a, b, bad]) => el('li', {}, el('span', {}, a), el('span', { class: bad ? 'warn' : 'ok' }, b))));
    const n7 = st.newLast7d || 0;
    $('heroText').textContent = `${plural(u.length, 'compte')} au total, dont ${plural(n7, 'nouveau')} cette semaine.`;
    $('heroPills').replaceChildren(...[` ${plural(st.activeSessions || 0, 'appareil')} connecté${(st.activeSessions || 0) > 1 ? 's' : ''}`, ` ${plural(st.records || 0, 'enregistrement')}`, ` ${new Intl.DateTimeFormat('fr-FR', { dateStyle: 'full' }).format(new Date())}`].map(t => el('span', { class: 'pill' }, t)));
    const hi = $('heroImg'); hi.onerror = () => { hi.parentNode.hidden = true; }; hi.src = '/img/hero.jpg?v=' + ((state.imgs && state.imgs.images.find(i => i.key === 'hero') || {}).updatedAt || 0);
  }

  // ---------- images de l'appli ----------
  const readFile = f => new Promise((ok, ko) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = ko; r.readAsDataURL(f); });
  const loadImg = src => new Promise((ok, ko) => { const i = new Image(); i.onload = () => ok(i); i.onerror = ko; i.src = src; });
  /** Réduit à 1200 px de large et recompresse en JPEG (le serveur n'accepte que du JPEG de moins de 900 Ko). */
  async function toJpeg(file) {
    const img = await loadImg(await readFile(file)), k = Math.min(1, 1200 / img.width), cv = document.createElement('canvas');
    cv.width = Math.round(img.width * k); cv.height = Math.round(img.height * k);
    const cx = cv.getContext('2d'); cx.fillStyle = '#fff'; cx.fillRect(0, 0, cv.width, cv.height); cx.drawImage(img, 0, 0, cv.width, cv.height);
    for (const q of [.88, .78, .68, .55]) { const d = cv.toDataURL('image/jpeg', q); if (d.length < 1.1e6) return d.split(',')[1]; }
    return cv.toDataURL('image/jpeg', .4).split(',')[1];
  }
  async function pickImage(im, file) {
    if (!file) return;
    if (!/^image\//.test(file.type)) return notify(MSG.image_invalide, true);
    let data; try { data = await toJpeg(file); } catch { return notify(MSG.image_invalide, true); }
    const r = await api('PUT', '/admin/images/' + im.key, { data });
    if (r.status === 401) return toLogin(MSG.non_authentifie);
    if (r.status !== 200) return notify(errText(r), true);
    notify('Image « ' + im.label + ' » remplacée.'); load();
  }
  async function restoreImage(im) {
    const ok = await ask({ title: 'Rétablir l\'image d\'origine ?', text: 'L\'image « ' + im.label + ' » redeviendra celle fournie avec l\'application.', confirm: 'Rétablir' });
    if (ok !== null) act('DELETE', '/admin/images/' + im.key, null, 'Image « ' + im.label + ' » rétablie.');
  }
  function renderImages() {
    const d = state.imgs || { images: [] };
    $('imgsGrid').replaceChildren(...d.images.map(im => {
      const pic = el('img', { alt: 'Aperçu : ' + im.label, src: `/img/${im.key}.jpg?v=${im.updatedAt}` }), ph = el('div', { class: 'ph' }, pic);
      pic.addEventListener('error', () => ph.replaceChildren('Illustration dessinée (aucune photo)'));
      const input = el('input', { type: 'file', accept: 'image/*', hidden: true, 'aria-label': 'Choisir une image pour ' + im.label });
      input.addEventListener('change', () => { pickImage(im, input.files[0]); input.value = ''; });
      return el('article', { class: 'imgcard' }, ph, el('div', { class: 'bd' },
        el('span', { class: 'tag' + (im.custom ? ' o' : '') }, im.custom ? 'Personnalisée' : im.size ? 'Image d\'origine' : 'Illustration'),
        el('h3', {}, im.label), el('p', {}, im.where + (im.size ? ' · ' + Math.round(im.size / 1024) + ' Ko' : '')),
        el('div', { class: 'act' }, input,
          el('button', { type: 'button', class: 'primary', disabled: !d.enabled, onclick: () => input.click() }, im.size || im.custom ? 'Changer' : 'Ajouter une photo'),
          im.custom ? el('button', { type: 'button', onclick: () => restoreImage(im) }, 'Rétablir') : null)));
    }));
  }

  // ---------- niveaux ----------
  const TIERS = ['Très facile', 'Facile', 'Assez facile', 'Moyen', 'Assez difficile', 'Difficile', 'Très difficile', 'Expert'];
  const TIER_DEF = { '6e': 1, '5e': 2, '4e': 3, '3e': 4, CAP: 3, Seconde: 5, BT: 5, 'Première': 6, BTS: 6, Terminale: 7, Licence: 7, Master: 8 };
  function renderLevels() {
    const d = state.lvls || { keys: [], levels: {} }, imgs = (state.imgs && state.imgs.images) || [];
    const opt = (v, t, sel) => el('option', { value: v, selected: sel }, t);
    $('lvlGrid').replaceChildren(...d.keys.map(k => {
      const o = d.levels[k] || {}, f = {};
      f.t = el('input', { type: 'text', maxlength: 60, value: o.t || '', placeholder: 'Titre d\'origine' });
      f.sub = el('input', { type: 'text', maxlength: 140, value: o.sub || '', placeholder: 'Phrase d\'origine' });
      f.c = el('input', { type: 'color', value: o.c || '#0b6b44' }); let colorSet = !!o.c; f.c.addEventListener('input', () => { colorSet = true; });
      f.img = el('select', {}, opt('', 'Photo d\'origine', !o.img), ...imgs.map(i => opt(i.key, i.label, o.img === i.key)));
      f.tier = el('select', {}, opt('', 'Difficulté d\'origine (' + TIER_DEF[k] + '/8)', !o.tier), ...TIERS.map((n, i) => opt(String(i + 1), (i + 1) + '/8 · ' + n, o.tier === i + 1)));
      f.tips = el('textarea', { rows: 3, placeholder: 'Un conseil par ligne (vide = conseils d\'origine)' }, (o.tips || []).join('\n'));
      const save = async () => {
        const body = { t: f.t.value, sub: f.sub.value, tips: f.tips.value.split('\n') };
        if (colorSet) body.c = f.c.value; if (f.img.value) body.img = f.img.value; if (f.tier.value) body.tier = +f.tier.value;
        act('PUT', '/admin/levels/' + encodeURIComponent(k), body, 'Niveau « ' + k + ' » enregistré : l\'appli se met à jour automatiquement.');
      };
      const lab = (t, n) => [el('label', {}, t), n];
      return el('article', { class: 'lvl', style: 'border-top-color:' + (o.c || '#0b6b44') }, el('h4', {}, k, o.t || o.sub || o.c || o.img || o.tier || o.tips ? el('span', { class: 'tag o', style: 'margin-left:8px' }, 'Modifié') : null),
        ...lab('Titre', f.t), ...lab('Phrase d\'accueil', f.sub), ...lab('Couleur', f.c), ...lab('Photo', f.img), ...lab('Difficulté des quiz', f.tier), ...lab('Conseils', f.tips),
        el('div', { class: 'act' }, el('button', { type: 'button', class: 'primary', onclick: save }, 'Enregistrer'), d.levels[k] ? el('button', { type: 'button', onclick: () => act('DELETE', '/admin/levels/' + encodeURIComponent(k), null, 'Niveau « ' + k + ' » rétabli.') }, 'Rétablir') : null));
    }));
  }

  // ---------- système ----------
  const dur = s => s >= 86400 ? `${Math.floor(s / 86400)} j ${Math.floor(s % 86400 / 3600)} h` : s >= 3600 ? `${Math.floor(s / 3600)} h ${Math.floor(s % 3600 / 60)} min` : `${Math.floor(s / 60)} min`;
  const mo = b => b > 1048576 ? (b / 1048576).toFixed(1) + ' Mo' : Math.round(b / 1024) + ' Ko';
  function renderSystem() {
    const s = state.an && state.an.system; if (!s) return;
    const rows = [['Serveur allumé depuis', dur(s.uptime)], ['Version de Node.js', s.node], ['Taille de la base', s.dbSize ? mo(s.dbSize) : 'En mémoire'], ['Mémoire utilisée', mo(s.rss)], ['Images personnalisées', `${s.customImages} / ${(state.imgs.images || []).length}`], ['Changement d\'images', s.imagesEnabled ? 'Activé' : 'Désactivé']];
    $('sysKv').replaceChildren(...rows.map(([k, v]) => el('div', {}, el('dt', {}, k), el('dd', {}, v))));
  }

  selectTab('dash');
  start();
})();

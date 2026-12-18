/* Page unique d'entrée : connexion et création de compte. Après connexion, chacun est conduit vers SA page. */
(function () {
  'use strict';
  const { el, $, api, msg, clear } = Platud;
  const root = $('app');
  const ROLES = [
    ['eleve', 'Élève', 'Secondaire général ou technique', 'book'],
    ['etudiant', 'Étudiant', 'Enseignement supérieur (BTS)', 'cap'],
    ['enseignant', 'Enseignant', 'Classes, notes, bulletins', 'board'],
    ['parent', 'Parent', 'Suivre la scolarité de mes enfants', 'people']
  ];
  const PRICE = { eleve: 300, etudiant: 400, enseignant: 700, parent: 700 };
  const st = { mode: 'login', role: '', parcours: '', niveau: '', serie: '' };

  async function boot() {
    if (Platud.token()) { // déjà connecté ? on va directement à sa page
      const r = await api('GET', '/auth/me', null, { quiet: true });
      if (r.ok) return go(r.json);
      Platud.clearToken();
    }
    draw();
  }
  const go = me => location.replace(me.access && !me.access.allowed ? 'abonnement.html' : me.home.replace(/^\//, ''));

  // ---- Effet « double volet coulissant » : un panneau vert glisse d'un côté à l'autre entre Connexion et Inscription ----
  let slider, loginPane, regPane, loginErr, regBuilt = false;
  const setMode = m => {
    st.mode = m; if (m === 'register' && !regBuilt) renderRegister();
    apply(); const f = (m === 'login' ? loginPane : regPane).querySelector('input,button'); if (f && !matchMedia('(pointer:coarse)').matches) setTimeout(() => f.focus({ preventScroll: true }), 350);
  };
  function apply() {
    const reg = st.mode === 'register';
    slider.classList.toggle('reg', reg);
    loginPane.inert = reg; regPane.inert = !reg; // le volet caché n'est ni cliquable ni atteignable au clavier
    slider.querySelector('.ov-login').inert = reg; slider.querySelector('.ov-register').inert = !reg;
  }
  function renderRegister() {
    regBuilt = true; clear(regPane);
    regPane.append(el('h2', {}, 'Créer un compte'), registerForm(el('div', { class: 'err', role: 'alert' })), el('p', { class: 'swap' }, 'Déjà un compte ? ', el('button', { type: 'button', class: 'link', onclick: () => setMode('login') }, 'Se connecter')));
  }
  function draw(note) {
    if (!slider) {
      clear(root);
      loginErr = el('div', { class: 'err', role: 'alert' });
      loginPane = el('section', { class: 'pane pane-login', 'aria-label': 'Connexion' }, el('h2', {}, 'Se connecter'), loginForm(loginErr), el('p', { class: 'swap' }, 'Pas encore de compte ? ', el('button', { type: 'button', class: 'link', onclick: () => setMode('register') }, 'Créer un compte')));
      regPane = el('section', { class: 'pane pane-register', 'aria-label': 'Inscription' });
      const overlay = el('div', { class: 'overlay' },
        el('div', { class: 'ov ov-login' }, el('h2', {}, 'Nouveau sur Platud ?'), el('p', {}, 'Crée ton compte et profite de 30 jours d\'essai gratuit.'), el('button', { type: 'button', class: 'ghost', onclick: () => setMode('register') }, 'Créer un compte')),
        el('div', { class: 'ov ov-register' }, el('h2', {}, 'Déjà inscrit ?'), el('p', {}, 'Connecte-toi pour retrouver ton espace.'), el('button', { type: 'button', class: 'ghost', onclick: () => setMode('login') }, 'Se connecter')));
      slider = el('div', { class: 'dslider' }, loginPane, regPane, overlay);
      root.append(el('div', { class: 'band' }), el('div', { class: 'wrap auth' },
        el('div', { class: 'brand' }, el('img', { src: 'favicon.png', width: 44, height: 44, alt: '' }), el('div', {}, el('b', {}, 'Platud'), el('div', { class: 'note' }, 'Apprendre, enseigner, accompagner et réussir ensemble.'))), slider));
    }
    apply(); if (note) loginErr.textContent = note;
  }
  // Effet de sortie : le volet s'efface en glissant, puis on arrive sur sa page
  const leave = me => { if (matchMedia('(prefers-reduced-motion: reduce)').matches) return go(me); root.classList.add('leaving'); setTimeout(() => go(me), 420); };

  function pwField(id, auto) {
    const i = el('input', { id, type: 'password', autocomplete: auto, required: true, maxlength: 1024 });
    const b = el('button', { type: 'button', class: 'small', 'aria-label': 'Afficher ou masquer le mot de passe', onclick: () => { i.type = i.type === 'password' ? 'text' : 'password'; b.setAttribute('aria-pressed', String(i.type === 'text')); } }, Platud.icon('eye'));
    return el('div', { class: 'row', style: 'flex-wrap:nowrap' }, i, b);
  }

  function loginForm(err) {
    const keep = el('input', { type: 'checkbox', id: 'keep', checked: true, style: 'width:auto;min-height:0' });
    const f = el('form', { class: 'card', onsubmit: async e => {
      e.preventDefault(); err.textContent = ''; const btn = f.querySelector('button.primary'); btn.disabled = true;
      const r = await api('POST', '/auth/login', { email: $('le').value, password: $('lp').value }, { quiet: true });
      if (!r.ok) { btn.disabled = false; err.textContent = Platud.msg(r); return; }
      Platud.setToken(r.json.token, keep.checked);
      const me = await api('GET', '/auth/me', null, { quiet: true }); if (me.ok) leave(me.json); else err.textContent = Platud.msg(me);
    } },
      el('label', { for: 'le' }, 'Adresse e-mail'), el('input', { id: 'le', type: 'email', autocomplete: 'email', required: true, maxlength: 254 }),
      el('label', { for: 'lp' }, 'Mot de passe'), pwField('lp', 'current-password'),
      el('label', { class: 'row', style: 'font-weight:400' }, keep, 'Rester connecté sur cet appareil'),
      err, el('button', { class: 'primary', type: 'submit', style: 'width:100%;margin-top:12px' }, 'Se connecter'),
    );
    return f;
  }

  function chips(list, current, on) {
    return el('div', { class: 'chips' }, list.map(([v, l]) => el('button', { type: 'button', class: 'chip', 'aria-pressed': String(current === v), onclick: () => on(v) }, l)));
  }

  function registerForm(err) {
    const N = window.PLATUD_NIVEAUX, keep = {};
    const keepVals = () => ['rn', 're', 'rp', 'rf', 'rd', 'rc'].forEach(id => { const n = $(id); if (n) keep[id] = n.value; });
    const redraw = () => { keepVals(); renderRegister(); ['rn', 're', 'rp', 'rf', 'rd', 'rc'].forEach(id => { const n = $(id); if (n && keep[id] != null) n.value = keep[id]; }); };
    const roleBox = el('div', { class: 'roles', role: 'group', 'aria-label': 'Ton profil' }, ROLES.map(([v, t, s, ic]) => el('button', { type: 'button', class: 'role', 'aria-pressed': String(st.role === v), onclick: () => { st.role = v; st.parcours = v === 'etudiant' ? 'sup' : ''; st.niveau = ''; st.serie = ''; redraw(); } }, Platud.icon(ic, 22), el('b', {}, t), el('span', {}, s))));
    const parts = [];
    if (st.role === 'eleve') {
      parts.push(el('label', {}, 'Ton enseignement'), chips(Object.entries(N.eleve).map(([k, v]) => [k, v.nom]), st.parcours, v => { st.parcours = v; st.niveau = ''; st.serie = ''; redraw(); }));
      if (st.parcours) parts.push(el('label', {}, 'Ton niveau'), chips(N.eleve[st.parcours].niveaux.map(x => [x, x]), st.niveau, v => { st.niveau = v; st.serie = ''; redraw(); }));
      if (st.parcours === 'general' && N.series[st.niveau]) parts.push(el('label', {}, 'Ta série'), chips(N.series[st.niveau].map(x => [x, x]), st.serie, v => { st.serie = v; redraw(); }));
    }
    if (st.role === 'etudiant') {
      parts.push(el('label', {}, 'Ton niveau'), chips(N.etudiant.sup.niveaux.map(x => [x, x]), st.niveau, v => { st.niveau = v; redraw(); }), el('label', { for: 'rf' }, 'Ta filière'), el('input', { id: 'rf', maxlength: 80, placeholder: 'Ex : Informatique de gestion' }));
    }
    if (st.role === 'enseignant') parts.push(el('label', { for: 'rd' }, 'Discipline enseignée (facultatif)'), el('input', { id: 'rd', maxlength: 60, placeholder: 'Ex : Mathématiques' }));
    if (['eleve', 'etudiant', 'enseignant'].includes(st.role)) parts.push(el('label', { for: 'rc' }, 'Code de ton établissement (facultatif)'), el('input', { id: 'rc', maxlength: 20, autocapitalize: 'characters', placeholder: 'Donné par ton établissement' }));
    const minor = el('input', { type: 'checkbox', id: 'rminor', style: 'width:auto;min-height:0', onchange: () => { $('rpc').hidden = !minor.checked; } });
    const pc = el('input', { type: 'checkbox', id: 'rpc2', style: 'width:auto;min-height:0' });
    const terms = el('input', { type: 'checkbox', id: 'rterms', style: 'width:auto;min-height:0' });
    const f = el('form', { class: 'card', onsubmit: async e => {
      e.preventDefault(); err.textContent = '';
      if (!st.role) { err.textContent = 'Choisis ton profil.'; return; }
      const profile = {};
      if (st.role === 'eleve' || st.role === 'etudiant') {
        if (!st.parcours || !st.niveau) { err.textContent = 'Choisis ton niveau.'; return; }
        Object.assign(profile, { parcours: st.parcours, niveau: st.niveau }); if (N.series[st.niveau] && st.parcours === 'general') { if (!st.serie) { err.textContent = 'Choisis ta série.'; return; } profile.serie = st.serie; }
        if (st.role === 'etudiant') { if (!$('rf').value.trim()) { err.textContent = 'Renseigne ta filière.'; return; } profile.filiere = $('rf').value.trim(); }
      }
      if (st.role === 'enseignant' && $('rd').value.trim()) profile.discipline = $('rd').value.trim();
      const body = { email: $('re').value, password: $('rp').value, role: st.role, name: $('rn').value, profile, acceptedTerms: terms.checked };
      if ($('rc') && $('rc').value.trim()) body.establishmentCode = $('rc').value.trim();
      if (['eleve', 'etudiant'].includes(st.role)) { body.minor = minor.checked; body.parentConsent = pc.checked; }
      const btn = f.querySelector('button.primary'); btn.disabled = true;
      const r = await api('POST', '/auth/register', body, { quiet: true });
      if (!r.ok) { btn.disabled = false; err.textContent = Platud.msg(r); return; }
      const l = await api('POST', '/auth/login', { email: body.email, password: body.password }, { quiet: true });
      if (!l.ok) { setMode('login'); loginErr.textContent = 'Compte créé. Connecte-toi.'; return; }
      Platud.setToken(l.json.token, true);
      const me = await api('GET', '/auth/me', null, { quiet: true }); if (me.ok) leave(me.json);
    } },
      el('label', {}, 'Je suis…'), roleBox,
      st.role ? el('p', { class: 'note', style: 'margin-top:8px' }, `Abonnement : ${Platud.fcfa(PRICE[st.role])} par mois${st.role === 'enseignant' ? ', quel que soit le nombre de classes' : st.role === 'parent' ? ', quel que soit le nombre d\'enfants' : ''}. 30 jours d'essai gratuit, sans paiement.`) : null,
      st.role ? el('div', {}, el('label', { for: 'rn' }, 'Prénom et nom'), el('input', { id: 'rn', autocomplete: 'name', required: true, maxlength: 80 }),
        el('label', { for: 're' }, 'Adresse e-mail'), el('input', { id: 're', type: 'email', autocomplete: 'email', required: true, maxlength: 254 }),
        el('label', { for: 'rp' }, 'Mot de passe (10 caractères minimum)'), pwField('rp', 'new-password'),
        ...parts,
        ['eleve', 'etudiant'].includes(st.role) ? el('div', {}, el('label', { class: 'row', style: 'font-weight:400;margin-top:16px' }, minor, 'J\'ai moins de 15 ans'), el('label', { id: 'rpc', class: 'row', hidden: true, style: 'font-weight:400' }, pc, 'Un parent ou tuteur m\'autorise à créer ce compte')) : null,
        el('label', { class: 'row', style: 'font-weight:400;margin-top:16px' }, terms, 'J\'accepte les conditions d\'utilisation et la politique de confidentialité.'),
        err, el('button', { class: 'primary', type: 'submit', style: 'width:100%;margin-top:12px' }, 'Créer mon compte')) : el('div', {}, err));
    return f;
  }
  boot();
})();

/* Compte obligatoire, sauvegarde dans le cloud, import/export sécurisés. Toute la sécurité réelle est côté serveur (server/). */
(function () {
  'use strict';
  const LOCAL_ONLY = ['tok', 'acctEmail', 'lastSync', 'aiConsent', 'dirty']; // jamais envoyés, jamais écrasés par une restauration
  const TABLES = ['kv', 'subjects', 'homework', 'events', 'grades', 'docs', 'revs', 'slots', 'annales', 'archives', 'cards', 'quizzes', 'tries', 'focus'];
  const BAD_KEYS = ['__proto__', 'constructor', 'prototype'];
  const cache = { email: null, last: null, state: 'idle', msg: '' };
  let dirty = false, timer = null, applying = false;

  const MSG = {
    identifiants_invalides: 'E-mail ou mot de passe incorrect.', email_invalide: 'Adresse e-mail invalide.', email_deja_utilise: 'Cette adresse est déjà utilisée.',
    consentement_requis: 'Tu dois accepter les conditions et la politique de confidentialité.', accord_parental_requis: 'L\'accord d\'un parent ou tuteur est nécessaire.',
    non_authentifie: 'Connexion expirée : reconnecte-toi.', mot_de_passe_incorrect: 'Mot de passe incorrect.', quota_depasse: 'Trop de données pour le cloud.', trop_volumineux: 'Données trop volumineuses.'
  };
  const errText = r => {
    const j = r.json || {};
    if (r.status === 0 || r.status === 404 || r.status === 405 || r.status === 501 || r.status === 502 || r.status === 503) return 'Le serveur de comptes n\'est pas disponible sur ce site. Tu peux utiliser Platud sans compte.';
    if (j.error === 'trop_de_tentatives') return `Trop de tentatives. Réessaie dans ${Math.max(1, Math.ceil((j.retryAfter || 60) / 60))} minute(s).`;
    if (j.error === 'mot_de_passe_refuse') return 'Mot de passe refusé : ' + (j.raisons || []).join(' ');
    return MSG[j.error] || (r.status === 0 ? 'Impossible de joindre le serveur. Vérifie ta connexion.' : 'Une erreur est survenue. Réessaie plus tard.');
  };
  const apiBase = () => (window.PLATUD_API ? String(window.PLATUD_API).replace(/\/$/, '') + '/api' : 'api');
  window.apiBase = apiBase;
  const server = { ok: null, at: 0 };
  /** Le serveur de comptes est-il joignable ? (un site statique répond 404/405 ou du HTML) */
  window.checkServer = async force => {
    if (!force && server.ok !== null && Date.now() - server.at < 15000) return server.ok;
    try {
      const c = new AbortController(), t = setTimeout(() => c.abort(), 4000);
      const r = await fetch(apiBase() + '/health', { signal: c.signal }); clearTimeout(t);
      const j = await r.json(); server.ok = r.status === 200 && j && j.ok === true;
    } catch { server.ok = false; }
    server.at = Date.now(); return server.ok;
  };
  async function api(method, path, body) {
    const tok = await get('tok');
    try {
      const r = await fetch(apiBase() + path, { method, headers: { ...(body ? { 'content-type': 'application/json' } : {}), ...(tok ? { authorization: 'Bearer ' + tok } : {}) }, body: body ? JSON.stringify(body) : undefined });
      let json = {}; try { json = await r.json(); } catch {}
      if (r.status === 401 && tok && path !== '/auth/login') { cache.email = null; await window.platudClearSession(); location.replace('connexion.html'); }
      if (r.status === 402) location.replace('abonnement.html'); // accès suspendu : compte et données conservés
      return { status: r.status, json };
    } catch { return { status: 0, json: {} }; }
  }
  window.authHeader = async () => { const t = await get('tok'); return t ? { authorization: 'Bearer ' + t } : {}; };

  // ---------- données : nettoyage, (dé)sérialisation ----------
  const isBlob = v => typeof Blob !== 'undefined' && v instanceof Blob;
  const strip = v => (isBlob(v) ? null : Array.isArray(v) ? v.map(strip) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).filter(([k]) => !BAD_KEYS.includes(k)).map(([k, x]) => [k, strip(x)])) : v);
  const b2d = b => new Promise(r => { const f = new FileReader(); f.onload = () => r(f.result); f.readAsDataURL(b); });
  async function ser(v) { if (isBlob(v)) return { __b: await b2d(v) }; if (Array.isArray(v)) { const o = []; for (const x of v) o.push(await ser(x)); return o; } if (v && typeof v === 'object') { const o = {}; for (const k in v) if (!BAD_KEYS.includes(k)) o[k] = await ser(v[k]); return o; } return v; }
  async function deser(v) {
    if (v && typeof v === 'object' && typeof v.__b === 'string' && /^data:[\w/+.-]+;base64,/.test(v.__b)) return await (await fetch(v.__b)).blob();
    if (Array.isArray(v)) { const o = []; for (const x of v) o.push(await deser(x)); return o; }
    if (v && typeof v === 'object') { const o = {}; for (const k of Object.keys(v)) if (!BAD_KEYS.includes(k)) o[k] = await deser(v[k]); return o; }
    return v;
  }
  /** Valide la structure d'une sauvegarde. Lève une Error avec un message clair. Retourne le nombre d'éléments. */
  window.validateBackup = o => {
    if (!o || typeof o !== 'object' || Array.isArray(o)) throw new Error('Fichier non reconnu.');
    let n = 0;
    for (const k of Object.keys(o)) {
      if (k === '_meta') continue;
      if (!TABLES.includes(k)) throw new Error('Table inconnue : ' + String(k).slice(0, 30));
      if (!Array.isArray(o[k])) throw new Error('Format invalide pour ' + k);
      if (o[k].length > 20000) throw new Error('Trop d\'éléments dans ' + k);
      for (const r of o[k]) {
        const key = k === 'kv' ? r && r.k : r && r.id;
        if (!r || typeof r !== 'object' || Array.isArray(r) || typeof key !== 'string' || !key || key.length > 100) throw new Error('Enregistrement invalide dans ' + k);
        n++;
      }
    }
    if (!n) throw new Error('Le fichier ne contient aucune donnée.');
    return n;
  };
  async function applyTables(tables, { merge } = {}) {
    applying = true;
    try {
      for (const t of db.tables) {
        if (!tables[t.name]) continue;
        let rows = tables[t.name];
        const local = await t.toArray();
        if (t.name === 'kv') { rows = rows.filter(r => !LOCAL_ONLY.includes(r.k)).concat(local.filter(r => LOCAL_ONLY.includes(r.k))); }
        else if (merge) { // garde les fichiers locaux quand le cloud n'en contient pas
          const byId = new Map(local.map(r => [r.id, r]));
          rows = rows.map(r => { const l = byId.get(r.id); if (!l) return r; const o = { ...r }; for (const f of ['blob', 'photo']) if (!o[f] && l[f]) o[f] = l[f]; return o; });
        }
        await t.clear(); if (rows.length) await t.bulkPut(rows);
      }
    } finally { applying = false; }
  }

  // ---------- export / import ----------
  window.exportDb = async () => {
    try {
      const o = { _meta: { app: 'Platud', format: 2, exportedAt: new Date().toISOString() } };
      for (const t of db.tables) { let rows = await t.toArray(); if (t.name === 'kv') rows = rows.filter(r => !LOCAL_ONLY.includes(r.k)); o[t.name] = await ser(rows); }
      const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify(o)], { type: 'application/json' })); a.download = 'platud-sauvegarde.json'; a.click();
      toast('Sauvegarde exportée');
    } catch { alert('Échec de l\'export.'); }
  };
  window.importDb = async f => {
    if (!f) return;
    if (f.size > 60e6) return alert('Import refusé : fichier trop volumineux (60 Mo maximum).');
    let o, n;
    try { o = JSON.parse(await f.text()); n = validateBackup(o); } catch (e) { return alert('Import refusé : ' + (e.message === 'Unexpected end of JSON input' || e.name === 'SyntaxError' ? 'ce n\'est pas un fichier de sauvegarde Platud.' : e.message)); }
    if (!confirm(`Importer ${n} éléments ? Tes données actuelles seront REMPLACÉES. (Exporte d'abord une sauvegarde si tu n'es pas sûr.)`)) return;
    try {
      const tables = {}; for (const t of db.tables) if (o[t.name]) tables[t.name] = await deser(o[t.name]); // tout est préparé AVANT d'effacer quoi que ce soit
      await applyTables(tables); markDirty(); toast('Sauvegarde importée'); goTab('tableau');
    } catch { alert('L\'import a échoué. Tes données n\'ont pas été modifiées si l\'erreur est survenue avant l\'écriture.'); }
  };
  const wrapOpen = (name, tbl) => { const f = window[name]; window[name] = async id => { const r = await db[tbl].get(id); if (r && !r.blob) return alert('Ce fichier n\'est pas présent sur cet appareil (les fichiers ne sont pas sauvegardés dans le cloud).'); return f(id); }; };
  wrapOpen('openDoc', 'docs'); wrapOpen('openAn', 'annales');

  // ---------- synchronisation ----------
  const fmt = t => new Date(t).toLocaleString('fr-FR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
  window.syncStatus = () => {
    if (!cache.email) return 'Non connecté : tes données sont uniquement sur cet appareil.';
    if (!navigator.onLine && (dirty || cache.state === 'pending')) return 'Connexion Internet requise pour sauvegarder.';
    return { pending: 'Modifications en attente d\'envoi.', running: 'Sauvegarde en cours…', error: 'Échec de la sauvegarde : ' + cache.msg + ' Nouvelle tentative automatique.', ok: cache.last ? 'Sauvegardé le ' + fmt(cache.last) + '.' : 'Compte connecté.', idle: cache.last ? 'Sauvegardé le ' + fmt(cache.last) + '.' : 'Compte connecté, aucune sauvegarde pour l\'instant.' }[cache.state];
  };
  const refresh = () => { if (['parametres', 'compte'].includes(S.route)) render(); };
  async function localSnapshot() { const t = {}; for (const tb of db.tables) { let rows = await tb.toArray(); if (tb.name === 'kv') rows = rows.filter(r => !LOCAL_ONLY.includes(r.k)); t[tb.name] = strip(rows); } return t; }
  window.pushNow = async silent => {
    if (!(await get('tok'))) return false;
    cache.state = 'running'; if (!silent) refresh();
    const r = await api('PUT', '/snapshot', { tables: await localSnapshot() });
    if (r.status === 200) { cache.last = Date.now(); cache.state = 'ok'; await set('lastSync', cache.last); dirty = false; db.kv.delete('dirty'); if (!silent) toast('Sauvegarde envoyée'); refresh(); return true; }
    cache.state = 'error'; cache.msg = errText(r); dirty = true; refresh(); if (!silent) alert(cache.msg); return false;
  };
  window.pullNow = async () => {
    const r = await api('GET', '/snapshot'); if (r.status !== 200) return alert(errText(r));
    let n; try { n = validateBackup(r.json.tables); } catch { return alert('Ton compte ne contient pas encore de sauvegarde.'); }
    if (!confirm(`Restaurer ${n} éléments depuis ton compte ? Les données de cet appareil seront REMPLACÉES (les fichiers locaux sont conservés).`)) return;
    await applyTables(r.json.tables, { merge: true }); toast('Données restaurées'); goTab('tableau');
  };
  function markDirty() { if (applying || !cache.email) return; dirty = true; db.kv.put({ k: 'dirty', v: 1 }); /* mémorisé : survit à la fermeture de l'application */ cache.state = 'pending'; clearTimeout(timer); timer = setTimeout(auto, 4000); }
  async function auto() { if (!dirty || !navigator.onLine || !(await get('tok'))) return; await pushNow(true); }
  addEventListener('online', () => { if (dirty) auto(); });
  setInterval(() => { if (dirty) auto(); }, 60000);
  try { // détecte les modifications locales (hooks Dexie)
    const skip = k => LOCAL_ONLY.includes(k);
    for (const t of db.tables) {
      t.hook('creating', function (pk, obj) { if (t.name !== 'kv' || !skip(obj && obj.k)) markDirty(); });
      t.hook('updating', function (mods, pk) { if (t.name !== 'kv' || !skip(pk)) markDirty(); });
      t.hook('deleting', function (pk) { if (t.name !== 'kv' || !skip(pk)) markDirty(); });
    }
  } catch (e) { /* hooks indisponibles : la sauvegarde manuelle reste possible */ }
  (async () => { cache.email = await get('acctEmail') || null; cache.last = await get('lastSync') || null; if (cache.email && await get('dirty')) { dirty = true; cache.state = 'pending'; timer = setTimeout(auto, 3000); } })();

  // ---------- écrans ----------
  const pwBox = (id, ac) => `<div class="row"><input id="${id}" type="password" autocomplete="${ac}" required maxlength="1024"><button type="button" class="btn l" style="width:110px" onclick="togPw('${id}',this)">Afficher</button></div>`;
  window.togPw = (id, b) => { const i = document.getElementById(id); i.type = i.type === 'password' ? 'text' : 'password'; b.textContent = i.type === 'password' ? 'Afficher' : 'Masquer'; };
  const ageOf = d => { const b = new Date(d), n = new Date(); let a = n.getFullYear() - b.getFullYear(); if (n < new Date(n.getFullYear(), b.getMonth(), b.getDate())) a--; return a; };
  window.ageChk = () => { const v = document.getElementById('rb').value; document.getElementById('pc').style.display = v && ageOf(v) < 15 ? 'block' : 'none'; };
  const showErr = (id, t) => { const e = document.getElementById(id); e.textContent = t; };

  const down = `<div class="card err-card" role="alert"><b>Comptes indisponibles sur ce site</b><p class="note">Ce site est hébergé sans serveur de comptes, donc la création de compte et la connexion ne peuvent pas fonctionner ici. Platud marche très bien sans compte : tes données restent sur ton appareil et tu peux les sauvegarder dans un fichier (Paramètres). Pour activer les comptes, la personne qui héberge Platud doit lancer le serveur (guide docs/HEBERGEMENT.md).</p></div>`;
  P.inscription = async () => head('Créer un compte', 'accueil') + `<main>${(await checkServer()) ? '' : down}<div class="card lvcard"><b>Compte facultatif</b><p class="note">Il sert à sauvegarder tes données et à les retrouver sur un autre appareil. Tu peux utiliser Platud sans compte.</p></div>
  <form class="card" onsubmit="return doRegister(event)"><label>Adresse e-mail</label><input id="re" type="email" autocomplete="email" required maxlength="254">
  <label>Mot de passe</label>${pwBox('rp', 'new-password')}<p class="note">10 caractères minimum, sans limite maximale raisonnable. Espaces et caractères spéciaux autorisés : une phrase de passe est idéale. Les mots de passe trop courants sont refusés.</p>
  <label>Date de naissance</label><input id="rb" type="date" required onchange="ageChk()"><p class="note">Utilisée seulement pour vérifier ton âge. Elle n'est pas enregistrée.</p>
  <div id="pc" style="display:none"><label class="row"><input id="rpc" type="checkbox"> Un parent ou tuteur m'autorise à créer ce compte</label></div>
  <label class="row"><input id="rt" type="checkbox" required> J'accepte les <a href="#" onclick="go('cgu');return false">conditions d'utilisation</a> et la <a href="#" onclick="go('privacy');return false">politique de confidentialité</a></label>
  <p id="rerr" role="alert" class="err"></p><button class="btn o" id="rbtn" ${server.ok ? '' : 'disabled'}>Créer mon compte</button></form><button class="btn l" onclick="go('${(await get('parcours')) ? 'tableau' : 'niveau'}')">Continuer sans compte</button>
  <p class="note">Déjà un compte ? <a href="#" onclick="go('connexion');return false">Se connecter</a></p></main>`;
  window.doRegister = async e => {
    e.preventDefault(); const g = i => document.getElementById(i), minor = ageOf(g('rb').value) < 15, email = g('re').value.trim(), password = g('rp').value;
    g('rbtn').disabled = true; showErr('rerr', '');
    const r = await api('POST', '/auth/register', { email, password, acceptedTerms: g('rt').checked, minor, parentConsent: g('rpc').checked });
    if (r.status !== 201) { g('rbtn').disabled = false; showErr('rerr', errText(r)); return false; }
    if (await finishLogin(email, password, true)) go('compte'); else { g('rbtn').disabled = false; showErr('rerr', 'Compte créé, mais la connexion a échoué. Va dans « Se connecter ».'); }
    return false;
  };
  P.connexion = async () => head('Se connecter', 'accueil') + `<main>${(await checkServer()) ? '' : down}<form class="card" onsubmit="return doLogin(event)"><label>Adresse e-mail</label><input id="le" type="email" autocomplete="email" required maxlength="254"><label>Mot de passe</label>${pwBox('lp', 'current-password')}
  <p id="lerr" role="alert" class="err"></p><button class="btn" id="lbtn" ${server.ok ? '' : 'disabled'}>Se connecter</button></form>
  <p class="note">Pas de compte ? <a href="#" onclick="go('inscription');return false">Créer un compte</a>. Pour l'instant il n'existe pas de récupération par e-mail : exporte régulièrement une sauvegarde (Paramètres).</p><button class="btn l" onclick="go('${(await get('parcours')) ? 'tableau' : 'niveau'}')">Continuer sans compte</button></main>`;
  async function finishLogin(email, password, fresh) {
    const r = await api('POST', '/auth/login', { email, password }); if (r.status !== 200) return r;
    await set('tok', r.json.token); await set('acctEmail', email); cache.email = email;
    const mine = (await db.subjects.count()) + (await db.grades.count()) > 0, snap = await api('GET', '/snapshot');
    let theirs = false; try { theirs = snap.status === 200 && validateBackup(snap.json.tables) > 0; } catch {}
    if (theirs && mine && !fresh) {
      const c = await choose('Données déjà présentes', 'Ton compte et cet appareil contiennent déjà des données.', ['Garder celles de cet appareil (remplace le compte)', 'Récupérer celles du compte (remplace cet appareil)', 'Décider plus tard']);
      if (c === 0) await pushNow(true); else if (c === 1) await applyTables(snap.json.tables, { merge: true });
    } else if (theirs && !mine) await applyTables(snap.json.tables, { merge: true });
    else await pushNow(true);
    return true;
  }
  window.doLogin = async e => {
    e.preventDefault(); const g = i => document.getElementById(i); g('lbtn').disabled = true; showErr('lerr', '');
    const r = await finishLogin(g('le').value.trim(), g('lp').value, false);
    if (r === true) go('compte'); else { g('lbtn').disabled = false; showErr('lerr', errText(r)); }
    return false;
  };
  P.compte = async () => {
    const em = await get('acctEmail'), me = (await get('me')) || {}, a = me.access || {};
    const abo = a.state === 'trial' ? `Essai gratuit : ${a.daysLeft} jour(s) restant(s)` : a.state === 'active' ? `Abonnement actif jusqu'au ${new Date(a.endsAt).toLocaleDateString('fr-FR')}` : 'Accès suspendu';
    return head('Mon compte', 'profil') + `<main><div class="card lvcard"><b>${esc(me.name || em || '')}</b><p class="note">${esc(em || '')}</p><p class="note" id="ss">${esc(syncStatus())}</p></div>
    <div class="card"><b>Mon abonnement</b><p class="note">${esc(abo)}${a.price ? ' · ' + a.price + ' FCFA par mois' : ''}</p><a class="btn o" href="abonnement.html" style="display:block;text-align:center;text-decoration:none">Voir et payer mon abonnement</a></div>
    <button class="btn o" onclick="pushNow()">Sauvegarder maintenant</button><button class="btn l" onclick="pullNow()">Restaurer depuis mon compte</button>
    <button class="btn l" onclick="changePw()">Changer le mot de passe</button><button class="btn l" onclick="logout()">Se déconnecter</button><button class="btn r" onclick="delAccount()">Supprimer mon compte</button>
    <p class="note">Tes données sont chiffrées sur le serveur. Les fichiers (documents, photos de copies) restent sur cet appareil.</p></main>` + nav();
  };
  window.logout = async () => { await api('POST', '/auth/logout'); cache.email = null; await window.platudClearSession(); location.replace('connexion.html'); };
  window.changePw = async () => {
    const d = await form('Changer le mot de passe', [{ k: 'cur', l: 'Mot de passe actuel', t: 'password' }, { k: 'nw', l: 'Nouveau mot de passe', t: 'password' }]); if (!d) return;
    const r = await api('POST', '/auth/password', { current: d.cur, next: d.nw }); alert(r.status === 200 ? 'Mot de passe changé. Tes autres appareils sont déconnectés.' : errText(r));
  };
  window.delAccount = async () => {
    const d = await form('Supprimer mon compte', [{ k: 'pw', l: 'Confirme avec ton mot de passe', t: 'password' }]); if (!d) return;
    if (!confirm('Supprimer définitivement ton compte et sa copie en ligne ? Les données de cet appareil sont conservées.')) return;
    const r = await api('DELETE', '/account', { password: d.pw });
    if (r.status === 200) { cache.email = null; await window.platudClearSession(); location.replace('connexion.html'); } else alert(errText(r));
  };
  P.inscription = P.connexion = async () => { location.replace('connexion.html'); return ''; };
  P.accueil = async () => { S.route = 'tableau'; return P.tableau(); };
  window.__educiAccount = { validateBackup, strip, deser, ser }; // exposé pour les tests
})();

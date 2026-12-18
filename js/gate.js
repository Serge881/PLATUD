/* Porte d'entrée de l'application apprenant : compte obligatoire, bon profil, essai ou abonnement actif.
   Appelée par index.html au démarrage (window.platudGate). Connexion Internet obligatoire (pas de mode hors connexion). */
(function () {
  'use strict';
  const KEY = 'platud_tok', LEARNERS = ['eleve', 'etudiant'];
  const base = () => (window.PLATUD_API ? String(window.PLATUD_API).replace(/\/$/, '') : '') + '/api';
  const bounce = url => { location.replace(url); return false; };
  const sess = () => { try { return localStorage.getItem(KEY) || sessionStorage.getItem(KEY); } catch { return null; } };
  // nettoie un ancien cache hors ligne (version 3)
  try { if ('serviceWorker' in navigator) navigator.serviceWorker.getRegistrations().then(r => r.forEach(x => x.unregister())); if (window.caches) caches.keys().then(k => k.forEach(x => caches.delete(x))); } catch (e) { /* rien */ }
  window.platudClearSession = async () => {
    try { localStorage.removeItem(KEY); sessionStorage.removeItem(KEY); } catch { /* rien */ }
    for (const k of ['tok', 'acctEmail', 'me']) { try { await db.kv.delete(k); } catch { /* rien */ } }
  };

  /** Bandeau discret : jours d'essai ou d'abonnement restants. */
  function banner(a) {
    if (!a || a.state === 'exempt' || (a.state === 'active' && a.daysLeft > 5)) return;
    const d = document.createElement('a'); d.href = 'abonnement.html'; d.id = 'subb'; d.setAttribute('role', 'status');
    d.textContent = (a.state === 'trial' ? 'Essai gratuit : ' : 'Abonnement : ') + a.daysLeft + ' jour' + (a.daysLeft > 1 ? 's' : '') + ' restant' + (a.daysLeft > 1 ? 's' : '') + (a.daysLeft <= 5 ? ' · Renouveler' : ' · Voir');
    // pastille flottante au-dessus du menu : ne déplace pas la mise en page de l'application
    d.style.cssText = 'position:fixed;left:50%;transform:translateX(-50%);bottom:78px;z-index:40;max-width:calc(100% - 24px);text-align:center;padding:6px 14px;border-radius:99px;box-shadow:0 2px 10px rgba(0,0,0,.18);font:700 13px system-ui;text-decoration:none;white-space:nowrap;color:' + (a.daysLeft <= 5 ? '#8f4700' : '#0b6b44') + ';background:' + (a.daysLeft <= 5 ? '#fff1de' : '#e9f6ef');
    document.body.append(d);
  }

  window.platudGate = async function () {
    let tok = sess() || (await get('tok'));
    if (!tok) return bounce('connexion.html');
    if (tok !== (await get('tok'))) await set('tok', tok); // account.js (synchronisation) lit le jeton dans la base locale
    let me = null;
    try {
      const c = new AbortController(), t = setTimeout(() => c.abort(), 6000);
      const r = await fetch(base() + '/auth/me', { headers: { authorization: 'Bearer ' + tok }, signal: c.signal, cache: 'no-store' }); clearTimeout(t);
      if (r.status === 401) { await window.platudClearSession(); return bounce('connexion.html'); }
      if (r.ok) { me = await r.json(); await set('me', { role: me.role, name: me.name, email: me.email, profile: me.profile, access: me.access, at: Date.now() }); await set('acctEmail', me.email); }
    } catch { /* serveur injoignable : voir ci-dessous */ }
    if (!me) { // pas de mode hors connexion : Internet est obligatoire
      document.body.innerHTML = '<div style="max-width:420px;margin:60px auto;padding:20px;text-align:center;font:16px/1.5 system-ui"><h2>Connexion Internet requise</h2><p>Platud fonctionne uniquement en ligne. Vérifie ta connexion puis réessaie.</p><button onclick="location.reload()" style="min-height:44px;padding:0 20px;border-radius:10px;border:0;background:#00774a;color:#fff;font-weight:700">Réessayer</button></div>';
      return false;
    }
    if (me.access && !me.access.allowed) return bounce('abonnement.html');
    if (!LEARNERS.includes(me.role)) return bounce((me.home || '/connexion.html').replace(/^\//, ''));

    // Profil choisi à l'inscription : il remplace l'écran « tous les niveaux » (les données déjà présentes sur l'appareil sont conservées).
    const p = me.profile || {}; let setup = false;
    if (p.parcours && p.niveau && !((await get('parcours')) && (await get('niveau')))) {
      await set('parcours', p.parcours); await set('niveau', p.niveau); await set('serie', p.serie || ''); await set('filiere', p.filiere || '');
      if (me.name && !(await get('nom'))) await set('nom', me.name);
      if (!(await get('annee'))) await set('annee', curYear());
      if (!(await db.subjects.count())) { if (p.parcours === 'general') for (const m of MATS()) await db.subjects.add({ id: uid(), name: m, coef: 1 }); else setup = true; }
    }
    window.platudMe = me;
    if (document.body) banner(me.access); else addEventListener('DOMContentLoaded', () => banner(me.access));
    return { me, setup };
  };
})();

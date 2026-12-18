/* Accessibilité : libellés associés, noms des boutons-icônes, repères, lien d'évitement, annonces. */
(function () {
  'use strict';
  const ALT = { hero: 'Deux élèves souriants avec leurs ordinateurs', building: 'Élève en uniforme à l\'école', study: 'Étudiante qui travaille dans une bibliothèque', girl: 'Élève qui écrit ses exercices', books: 'Bloc de notes colorées' };
  const NAMES = { edit: 'Modifier', trash: 'Supprimer', eye: 'Ouvrir', cam: 'Voir la copie', send: 'Envoyer', cal: 'Date' };
  let n = 0;
  window.fixLabels = root => (root || document).querySelectorAll('label:not([for])').forEach(l => {
    const x = l.nextElementSibling;
    if (x && /^(INPUT|SELECT|TEXTAREA)$/.test(x.tagName) && !l.contains(x)) { if (!x.id) x.id = 'f' + (++n); l.htmlFor = x.id; }
  });
  window.postRender = () => {
    const a = document.getElementById('app'); if (!a) return;
    const m = a.querySelector('main'); if (m) { m.id = 'main'; m.tabIndex = -1; }
    a.querySelectorAll('nav').forEach(x => { x.setAttribute('aria-label', 'Navigation principale'); const on = x.querySelector('.on'); if (on) on.setAttribute('aria-current', 'page'); });
    a.querySelectorAll('.ph.art img').forEach(i => { const k = ((i.getAttribute('onerror') || '').match(/PHOTOS\['(\w+)'\]/) || [])[1]; i.alt = ALT[k] || ''; });
    a.querySelectorAll('.ph.art svg').forEach(s => { s.setAttribute('aria-hidden', 'true'); s.setAttribute('focusable', 'false'); });
    a.querySelectorAll('[role=button]').forEach(e => { if (!e.textContent.trim()) { const s = e.querySelector('svg[data-i]'); e.setAttribute('aria-label', s ? (NAMES[s.dataset.i] || 'Action') : 'Action'); } });
    a.querySelectorAll('header .back').forEach(b => b.setAttribute('aria-label', 'Retour'));
    a.querySelectorAll('header .add').forEach(b => b.setAttribute('aria-label', 'Ajouter'));
    a.querySelectorAll('header .ht').forEach(h => { h.setAttribute('role', 'heading'); h.setAttribute('aria-level', '1'); });
    fixLabels(a);
  };
  window.toast = m => { const t = document.createElement('div'); t.className = 'toast'; t.setAttribute('role', 'status'); t.textContent = m; document.body.appendChild(t); setTimeout(() => t.remove(), 2600); };
  /** Boîte de choix : retourne l'index du bouton cliqué, ou -1 si fermée. */
  window.choose = (title, msg, buttons) => new Promise(res => {
    const o = document.createElement('div'); o.className = 'modal c';
    o.innerHTML = `<div class="sheet" role="dialog" aria-modal="true" aria-label="${esc(title)}"><h3>${esc(title)}</h3><p class="note">${esc(msg)}</p>${buttons.map((b, i) => `<button class="btn ${i ? 'l' : ''}" data-i="${i}">${esc(b)}</button>`).join('')}</div>`;
    document.body.appendChild(o);
    o.onclick = e => { const b = e.target.closest('button'); if (b) { o.remove(); res(+b.dataset.i); } else if (e.target === o) { o.remove(); res(-1); } };
    o.querySelector('button').focus();
  });
  const skip = document.createElement('a'); skip.className = 'skip'; skip.href = '#main'; skip.textContent = 'Aller au contenu';
  skip.addEventListener('click', () => { const m = document.getElementById('main'); if (m) m.focus(); });
  document.body.prepend(skip);
})();

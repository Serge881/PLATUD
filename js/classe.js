/* Espace apprenant : classes, notes officielles, propositions de notes, bulletins, annonces, notifications, code parent.
   Les notes saisies dans « Résultats » restent personnelles ; ici ce sont les notes OFFICIELLES validées par l'enseignant. */
(function () {
  'use strict';
  const ACT = { proposition: 'Proposée', validation: 'Validée par l\'enseignant', correction: 'Corrigée', correction_ulterieure: 'Corrigée après validation', refus: 'Refusée', validation_auto: 'Validée automatiquement (7 jours)', saisie: 'Saisie par l\'enseignant' };
  const ST = { pending: ['En attente', '#8f4700'], validated: ['Validée', '#1b7a43'], auto_validated: ['Validée (auto)', '#1b7a43'], corrected: ['Corrigée', '#1b7a43'], rejected: ['Refusée', '#b3261e'] };
  const api = async (m, path, body) => {
    try { const r = await fetch(apiBase() + path, { method: m, headers: { ...(body ? { 'content-type': 'application/json' } : {}), ...(await authHeader()) }, body: body ? JSON.stringify(body) : undefined }); let j = {}; try { j = await r.json(); } catch {} if (r.status === 402) location.replace('abonnement.html'); if (r.status === 401) { await window.platudClearSession(); location.replace('connexion.html'); } return { status: r.status, json: j }; }
    catch { return { status: 0, json: {} }; }
  };
  const E = { code_invalide: 'Code invalide ou expiré.', donnees_invalides: 'Vérifie les informations saisies.', introuvable: 'Introuvable.' };
  const err = r => (r.status === 0 ? 'Il faut une connexion Internet pour cette page.' : E[(r.json || {}).error] || 'Une erreur est survenue.');
  const avg = v => (v == null ? '—' : String(v).replace('.', ',') + ' / 20');
  const d = t => new Date(t).toLocaleDateString('fr-FR');

  P.classe = async () => {
    const r = await api('GET', '/student/overview'), n = await api('GET', '/notifications');
    if (r.status !== 200) return head('Mes classes', 'tableau') + `<main>${empty('Connexion nécessaire', 'Cette page demande Internet : tes classes et tes notes officielles sont sur le serveur.')}</main>` + nav();
    const v = r.json, notifs = (n.json.notifications || []).slice(0, 5);
    const cls = v.classes.map(c => {
      const sub = id => (c.subjects.find(s => s.id === id) || {}).name || '';
      return `<div class="card"><b>${esc(c.name)}${c.level ? ' · ' + esc(c.level) : ''}</b><p class="note">Enseignant : ${esc(c.teacher)}</p>
      <p><span class="pill">Moyenne générale officielle : ${avg(c.averages.general)}</span></p>
      ${c.averages.subjects.map(s => `<p class="note">${esc(s.name)} (coef. ${s.coef}) : <b>${avg(s.avg)}</b></p>`).join('')}
      <h4>Mes notes</h4>${c.grades.length ? c.grades.map(g => { const [l, col] = ST[g.status] || [g.status, '#555']; return `<div class="row sp" style="padding:6px 0;border-top:1px solid #e3dcc9"><span>${esc(sub(g.subjectId))} · ${esc(g.period)}${g.title ? ' · ' + esc(g.title) : ''}<br><span class="note">${g.final != null && g.final !== g.proposed ? 'Proposée ' + g.proposed + ' → officielle ' + g.final : 'Note ' + g.proposed + ' / 20'}${g.status === 'pending' ? ' · validation auto le ' + d(g.dueAt) : ''}</span>${g.history.length > 1 ? `<br><span class="note">${g.history.map(h => esc(ACT[h.action] || h.action)).join(' → ')}</span>` : ''}${g.comment ? `<br><span class="note">« ${esc(g.comment)} »</span>` : ''}</span><b style="color:${col}">${l}</b></div>`; }).join('') : '<p class="note">Aucune note pour le moment.</p>'}
      <button class="btn o" onclick="proposeNote('${esc(c.id)}')">Proposer une note</button>
      ${c.published.length ? `<h4>Bulletins</h4><div class="row">${c.published.map(p => `<button class="btn l" onclick="openBulletin('${esc(c.id)}','${esc(p)}')">${esc(p)}</button>`).join('')}</div>` : ''}</div>`;
    }).join('');
    return head('Mes classes', 'tableau') + `<main>
    <div class="card"><b>Rejoindre une classe</b><p class="note">Saisis le code donné par ton enseignant.</p><div class="row"><input id="jc" maxlength="12" placeholder="Code de la classe" style="text-transform:uppercase"><button class="btn o" onclick="joinClass()">Rejoindre</button></div></div>
    ${cls || empty('Aucune classe', 'Rejoins la classe de ton enseignant avec son code pour voir tes notes officielles.')}
    ${v.announcements.length ? `<h3>Annonces</h3>${v.announcements.slice(0, 10).map(a => `<div class="card"><b>${esc(a.title)}</b><p>${esc(a.body)}</p><p class="note">${esc(a.from)} · ${d(a.at)}</p></div>`).join('')}` : ''}
    ${notifs.length ? `<h3>Notifications</h3>${notifs.map(x => `<div class="card"><b>${esc(x.title)}</b><p class="note">${esc(x.body)}</p></div>`).join('')}` : ''}
    <div class="card"><b>Associer un parent</b><p class="note">Génère un code (valable 7 jours, une seule utilisation) et donne-le à ton parent : il pourra suivre tes résultats, sans modifier quoi que ce soit.</p><button class="btn l" onclick="parentCode()">Générer un code</button></div></main>` + nav();
  };
  window.joinClass = async () => { const x = await api('POST', '/student/join', { code: document.getElementById('jc').value.trim() }); if (x.status === 200) { toast('Classe rejointe'); render(); } else alert(err(x)); };
  window.parentCode = async () => { const x = await api('POST', '/student/parent-code'); if (x.status === 200) alert('Code parent : ' + x.json.code + '\nValable jusqu\'au ' + d(x.json.expiresAt) + '. Une seule utilisation.'); else alert(err(x)); };
  window.proposeNote = async cid => {
    const r = await api('GET', '/student/overview'), c = (r.json.classes || []).find(x => x.id === cid); if (!c) return;
    const f = await form('Proposer une note', [{ k: 'subjectId', l: 'Matière', o: c.subjects.map(s => [s.id, s.name]) }, { k: 'period', l: 'Période', o: c.periods }, { k: 'title', l: 'Intitulé (ex : Devoir 1)', r: 0 }, { k: 'value', l: 'Note inscrite sur ta copie corrigée (sur 20)', t: 'number' }]); if (!f) return;
    const v = Number(String(f.value).replace(',', '.'));
    if (!(v >= 0 && v <= 20)) return alert('La note doit être entre 0 et 20.');
    const x = await api('POST', '/student/proposals', { classId: cid, subjectId: f.subjectId, period: f.period, title: f.title, value: v });
    if (x.status === 201) { toast('Note envoyée à ton enseignant'); render(); } else alert(err(x));
  };
  window.openBulletin = async (cid, per) => {
    const x = await api('GET', '/student/bulletin/' + encodeURIComponent(cid) + '?period=' + encodeURIComponent(per)); if (x.status !== 200) return alert(err(x)); const b = x.json;
    const o = document.createElement('div'); o.className = 'modal c';
    o.innerHTML = `<div class="sheet"><h3>Bulletin · ${esc(b.period)}</h3><p class="note">${esc(b.class.name)}</p>${b.subjects.map(s => `<p style="margin:4px 0">${esc(s.name)} (coef. ${s.coef}) : <b>${avg(s.avg)}</b></p>`).join('')}<p><b>Moyenne générale : ${avg(b.general)}</b></p>${b.appreciation ? `<p class="note">« ${esc(b.appreciation)} »</p>` : ''}<button class="btn" id="bc">Fermer</button></div>`;
    o.onclick = e => { if (e.target === o) o.remove(); }; document.body.appendChild(o); o.querySelector('#bc').onclick = () => o.remove();
  };
  // accès depuis le tableau de bord et le profil
  const t0 = P.tableau;
  P.tableau = async () => { const h = await t0(); return h.replace(/<\/main>/, `<div class="card" onclick="go('classe')" style="cursor:pointer"><b>Mes classes et notes officielles</b><br><span class="note">Notes validées par tes enseignants, bulletins, annonces</span></div></main>`); };
  const p0 = P.profil;
  P.profil = async () => { const h = await p0(); return h.replace(/(<div class="menu" onclick="go\('profilscolaire'\)")/, `<div class="menu" onclick="go('classe')"><span>🎓</span><span>Mes classes et notes officielles</span><span>›</span></div>$1`); };
  NAVMAP.classe = 'profil';
  if (typeof ROLES !== 'undefined') ROLES.classe = R('Tes classes : notes officielles validées par tes enseignants, propositions de notes, bulletins et annonces.');
})();

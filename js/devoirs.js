/* Devoirs : statuts, priorités, tri, vue "urgent" et document joint. */
(function () {
  'use strict';
  const L = window.EduLogic;
  S.tabDev = 'À faire';
  S.sortDev = 'echeance';
  Object.assign(NAVMAP, { devoirs: 'accueil' });

  const ETAT = {
    retard: ['En retard', '#b3261e'],
    urgent: ['Urgent', '#b35500'],
    'en cours': ['En cours', '#00774a'],
    'a faire': ['À faire', '#5f7268'],
    fait: ['Terminé', '#5f7268']
  };
  const PR = { haute: 'Priorité haute', normale: 'Priorité normale', basse: 'Priorité basse' };

  window.hwList = async () => {
    const all = await db.homework.toArray(), t = today();
    return all.map(h => ({ ...h, st: L.hwState(h, t) }));
  };

  const dueText = h => {
    if (!h.due) return 'Sans date';
    const n = L.dayDiff(today(), h.due);
    if (h.done) return h.due;
    if (n < 0) return n > -60 ? 'Il y a ' + (-n) + ' j' : h.due;
    if (n === 0) return 'Aujourd\'hui';
    if (n === 1) return 'Demain';
    return h.due;
  };

  P.devoirs = async () => {
    const all = await hwList(), map = await subMap(), docs = await db.docs.toArray();
    const urgents = all.filter(h => h.st === 'retard' || h.st === 'urgent');
    const views = { 'À faire': all.filter(h => !h.done), 'Urgents': urgents, 'Terminés': all.filter(h => h.done) };
    if (!views[S.tabDev]) S.tabDev = 'À faire';
    let list = L.hwSort(views[S.tabDev], S.sortDev, today());
    if (S.tabDev === 'Terminés') list = list.reverse();
    const card = h => {
      const c = (map[h.subject] || {}).color || '#00774a', e = ETAT[h.st], d = h.docId && docs.find(x => x.id === h.docId);
      return `<div class="card row" style="border-left-color:${c}"><input type="checkbox" style="width:22px" aria-label="Terminé" ${h.done ? 'checked' : ''} onchange="togHw('${h.id}')">
      <div style="flex:1;min-width:0" onclick="editHw('${h.id}')"><b>${esc(h.subject)}</b><br>${esc(h.text)}
      <br><span class="note">${h.st !== 'fait' && h.st !== 'a faire' ? `<b style="color:${e[1]}">${e[0]}</b> · ` : ''}${PR[h.prio || 'normale']}${d ? ' · ' + esc(d.name) : ''}</span></div>
      <span class="pill">${esc(dueText(h))}</span><span onclick="delHw('${h.id}')" style="cursor:pointer">🗑️</span></div>`;
    };
    const vide = { 'À faire': ['Aucun devoir', 'Appuie sur + pour en ajouter un.'], 'Urgents': ['Rien d\'urgent', 'Aucun devoir en retard ou à rendre sous 2 jours.'], 'Terminés': ['Rien de terminé', 'Les devoirs cochés apparaissent ici.'] }[S.tabDev];
    return head('Mes devoirs', 'tableau', 'addHw()') + `<main><div class="tabs sm">${Object.keys(views).map(t => `<div class="${S.tabDev === t ? 'on' : ''}" onclick="S.tabDev='${t}';render()">${t} (${views[t].length})</div>`).join('')}</div>
    <label>Trier par</label><select onchange="S.sortDev=this.value;render()">${[['echeance', 'Échéance'], ['priorite', 'Priorité'], ['matiere', 'Matière']].map(([k, l]) => `<option value="${k}" ${S.sortDev === k ? 'selected' : ''}>${l}</option>`).join('')}</select>
    ${list.length ? list.map(card).join('') : empty(vide[0], vide[1])}</main>` + nav();
  };

  const fields = async h => {
    h = h || {};
    const docs = await db.docs.toArray();
    return [
      await subField('Matière', 'subject'),
      { k: 'text', l: 'Consigne', p: 'Exercice 5, pages 78-79', v: h.text },
      { k: 'due', l: 'Échéance', t: 'date', v: h.due || today(), r: 0 },
      { k: 'prio', l: 'Priorité', o: [['haute', 'Haute'], ['normale', 'Normale'], ['basse', 'Basse']], v: h.prio || 'normale' },
      { k: 'status', l: 'Avancement', o: [['a faire', 'À faire'], ['en cours', 'En cours']], v: h.status || 'a faire' },
      { k: 'docId', l: 'Document joint (de ta bibliothèque)', o: [['', 'Aucun'], ...docs.map(d => [d.id, d.name])], v: h.docId || '', r: 0 }
    ].map(f => (f.k === 'subject' && h.subject ? { ...f, v: h.subject } : f));
  };

  window.addHw = async () => {
    const d = await form('Nouveau devoir', await fields());
    if (!d) return;
    await db.homework.add({ id: uid(), subject: d.subject, text: d.text.trim(), due: d.due, prio: d.prio, status: d.status, docId: d.docId, done: false });
    render();
  };

  window.editHw = async id => {
    const h = await db.homework.get(id);
    if (!h) return;
    const d = await form('Modifier le devoir', await fields(h));
    if (!d) return;
    await db.homework.update(id, { subject: d.subject, text: d.text.trim(), due: d.due, prio: d.prio, status: d.status, docId: d.docId });
    render();
  };

  window.delHw = async id => { if (confirm('Supprimer ce devoir ?')) { await db.homework.delete(id); render(); } };

  // on garde la date de fin pour les activités récentes du tableau de bord
  const togBase = window.togHw;
  window.togHw = async id => {
    const h = await db.homework.get(id);
    if (h && !h.done) await db.homework.update(id, { doneAt: today() });
    return togBase(id);
  };
})();

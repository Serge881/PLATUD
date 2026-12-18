/* Modules d'apprentissage : cartes mémoire (répétition espacée), séance de révision, statistiques. */
(function () {
  'use strict';
  const L = window.EduLogic;
  ROLES.cartes = R('Crée tes cartes question/réponse : Platud te les repose au bon moment pour mieux retenir.', 'Écris des questions et leurs réponses : on te les repose pour t\'aider à retenir.');
  ROLES.revue = R('Réponds de mémoire, puis dis si tu savais. La prochaine date est expliquée.');
  ROLES.stats = R('Tes progrès en un coup d\'œil, avec des idées pour avancer sans pression.', 'Tes progrès en images. Chaque effort compte !');
  ROLES.compte = R('Ton compte facultatif : sauvegarde en ligne, restauration et sécurité.');
  Object.assign(NAVMAP, { cartes: 'profil', revue: 'profil', stats: 'profil', compte: 'profil', mentions: 'profil', cookies: 'profil', refunds: 'profil' });

  const dueText = c => (c.due <= today() ? 'à revoir aujourd\'hui' : 'prochaine révision : ' + c.due);
  S.rv = { queue: [], i: 0, show: false, done: 0 };

  // ---------- cartes mémoire ----------
  window.cardsCard = async () => { const n = (await db.cards.filter(c => c.due <= today()).toArray()).length; return n ? `<div class="card lvcard" onclick="go('cartes')" style="cursor:pointer"><div class="row sp"><b>Cartes à réviser</b><span class="pill">${n}</span></div><p class="note">Quelques minutes suffisent pour bien retenir.</p></div>` : ''; };
  P.cartes = async () => {
    const all = (await db.cards.toArray()).sort((a, b) => (a.due > b.due ? 1 : -1)), t = today(), due = all.filter(c => c.due <= t), by = {};
    all.forEach(c => (by[c.subject || 'Sans matière'] = by[c.subject || 'Sans matière'] || []).push(c));
    return head('Cartes mémoire', 'profil', 'addCard()') + `<main><div class="card lvcard"><b>${due.length} carte${due.length > 1 ? 's' : ''} à réviser</b><p class="note">${all.length} carte(s) au total. Plus tu réponds juste, plus la prochaine révision est éloignée.</p>
    <button class="btn" onclick="startReview()" ${due.length ? '' : 'disabled'}>Réviser maintenant</button><div class="row"><button class="btn o" onclick="addCard()">Ajouter une carte</button><button class="btn l" onclick="genCards()">Générer avec l'assistant</button></div></div>
    ${all.length ? Object.entries(by).map(([m, l]) => `<h3>${esc(m)}</h3>${l.map(c => `<div class="card row sp"><span><b>${esc(c.front)}</b><br><span class="note">${esc(dueText(c))}</span></span><span><span onclick="editCard('${c.id}')" style="cursor:pointer">✏️</span> <span onclick="delCard('${c.id}')" style="cursor:pointer">🗑️</span></span></div>`).join('')}`).join('') : empty('Aucune carte', 'Ajoute ta première carte : une question d\'un côté, la réponse de l\'autre.')}</main>` + nav();
  };
  const subOpts = async () => [['', 'Sans matière'], ...(await db.subjects.toArray()).map(s => s.name)];
  window.addCard = async () => {
    const d = await form('Nouvelle carte', [{ k: 'front', l: 'Question' }, { k: 'back', l: 'Réponse' }, { k: 'subject', l: 'Matière', o: await subOpts(), r: 0 }]); if (!d) return;
    await db.cards.add({ id: uid(), front: d.front.trim(), back: d.back.trim(), subject: d.subject, ease: 2.5, interval: 0, reps: 0, lapses: 0, due: today(), created: today() }); toast('Carte ajoutée'); render();
  };
  window.editCard = async id => {
    const c = await db.cards.get(id), d = await form('Modifier la carte', [{ k: 'front', l: 'Question', v: c.front }, { k: 'back', l: 'Réponse', v: c.back }, { k: 'subject', l: 'Matière', o: await subOpts(), v: c.subject }, { k: 'due', l: 'Prochaine révision (tu peux changer la date proposée)', t: 'date', v: c.due }]);
    if (!d) return; await db.cards.update(id, { front: d.front.trim(), back: d.back.trim(), subject: d.subject, due: d.due }); render();
  };
  window.delCard = async id => { if (confirm('Supprimer cette carte ?')) { await db.cards.delete(id); render(); } };
  window.genCards = async () => {
    const d = await form('Générer des cartes', [{ k: 'm', l: 'Matière', o: await subOpts(), r: 0 }, { k: 'c', l: 'Chapitre ou notion', p: 'Les fractions' }, { k: 'txt', l: 'Extrait de cours (facultatif)', r: 0 }]); if (!d) return;
    if (!(await get('tok'))) return alert('Connecte-toi à ton compte pour utiliser l\'assistant (Profil › Mon compte).');
    toast('Génération en cours…');
    const prompt = `Crée 8 cartes de révision sur « ${d.c} »${d.m ? ' en ' + d.m : ''}${d.txt ? ' à partir de ce cours : ' + d.txt.slice(0, 1500) : ''}. Réponds uniquement avec une carte par ligne au format : Question | Réponse. Ne cite aucune source officielle. Si tu n'es pas sûr, n'invente pas.`;
    let r; try { r = await fetch((window.PLATUD_API ? window.PLATUD_API + '/api/assistant' : 'api/assistant'), { method: 'POST', headers: { 'content-type': 'application/json', ...(await authHeader()) }, body: JSON.stringify({ messages: [{ role: 'user', content: prompt }], context: { niveau: await get('niveau') || '' } }) }); } catch { return alert('Réseau indisponible : l\'assistant a besoin d\'Internet.'); }
    if (!r.ok) return alert('L\'assistant est indisponible pour le moment. Tu peux créer tes cartes à la main.');
    const cards = L.parseCards((await r.json()).answer); if (!cards.length) return alert('Aucune carte exploitable n\'a été proposée. Réessaie.');
    const o = document.createElement('div'); o.className = 'modal c';
    o.innerHTML = `<form class="sheet" role="dialog" aria-modal="true" aria-label="Valider les cartes"><h3>Vérifie avant d'ajouter</h3><p class="note">L'assistant peut se tromper : corrige ou décoche les cartes douteuses.</p>${cards.map((c, i) => `<div class="card"><label class="row"><input type="checkbox" name="k${i}" checked> Ajouter</label><label>Question</label><input name="f${i}" value="${esc(c.front)}"><label>Réponse</label><input name="b${i}" value="${esc(c.back)}"></div>`).join('')}<div class="row"><button type="button" class="btn l c">Annuler</button><button class="btn">Ajouter la sélection</button></div></form>`;
    document.body.appendChild(o); fixLabels(o); const fm = o.firstChild; o.onclick = e => { if (e.target === o) o.remove(); }; fm.querySelector('.c').onclick = () => o.remove();
    fm.onsubmit = async e => { e.preventDefault(); let n = 0; for (let i = 0; i < cards.length; i++) if (fm.elements['k' + i].checked && fm.elements['f' + i].value.trim() && fm.elements['b' + i].value.trim()) { await db.cards.add({ id: uid(), front: fm.elements['f' + i].value.trim(), back: fm.elements['b' + i].value.trim(), subject: d.m, ease: 2.5, interval: 0, reps: 0, lapses: 0, due: today(), created: today() }); n++; } o.remove(); toast(n + ' carte(s) ajoutée(s)'); render(); };
  };

  // ---------- séance de révision ----------
  window.startReview = async () => { const q = (await db.cards.filter(c => c.due <= today()).toArray()).map(c => c.id); if (!q.length) return; S.rv = { queue: q, i: 0, show: false, done: 0 }; go('revue'); };
  P.revue = async () => {
    const r = S.rv; if (r.i >= r.queue.length) return head('Séance terminée', 'cartes') + `<main><div class="card lvcard"><b>Bravo !</b><p class="note">${r.done} réponse(s) enregistrée(s). Les prochaines dates sont dans ta liste de cartes.</p></div><button class="btn o" onclick="go('cartes')">Retour aux cartes</button></main>` + nav();
    const c = await db.cards.get(r.queue[r.i]); if (!c) { r.i++; return P.revue(); }
    const btn = (q, l) => `<button class="btn ${q === 2 ? '' : 'l'}" onclick="answerCard(${q})">${l}<br><span class="note">${L.explain(L.sched(c, q, today()).interval)}</span></button>`;
    return head('Révision', 'cartes') + `<main><p class="note">Carte ${r.i + 1} sur ${r.queue.length}${c.subject ? ' · ' + esc(c.subject) : ''}</p><div class="card" style="min-height:120px"><div class="big" style="font-size:22px">${esc(c.front)}</div>${r.show ? `<hr><p>${esc(c.back)}</p>` : ''}</div>
    ${r.show ? btn(0, 'À revoir') + btn(1, 'Difficile') + btn(2, 'Bien') + btn(3, 'Facile') : '<button class="btn" onclick="S.rv.show=true;render()">Voir la réponse</button>'}</main>`;
  };
  window.answerCard = async q => {
    const r = S.rv, id = r.queue[r.i], c = await db.cards.get(id), n = L.sched(c, q, today()); await db.cards.update(id, n);
    await set('cardsReviewed', ((await get('cardsReviewed')) || 0) + 1); markAct(); r.done++;
    if (q === 0) r.queue.push(id); r.i++; r.show = false; render();
  };

  // ---------- statistiques ----------
  const num2 = x => (x == null ? '—' : x.toFixed(1).replace('.', ','));
  function lineChart(pts) {
    const w = 320, h = 150, px = i => 30 + (pts.length === 1 ? 130 : i * (270 / (pts.length - 1))), py = v => 130 - v / 20 * 110, ok = pts.filter(p => p.v != null);
    const d = ok.map(p => `${px(pts.indexOf(p))},${py(p.v)}`).join(' ');
    return `<svg viewBox="0 0 ${w} ${h}" role="img" aria-label="Évolution de la moyenne : ${pts.map(p => p.l + ' ' + num2(p.v)).join(', ')}" style="width:100%;height:auto">${[0, 10, 20].map(v => `<line x1="30" x2="310" y1="${py(v)}" y2="${py(v)}" stroke="#d3e4d9"/><text x="4" y="${py(v) + 4}" font-size="10" fill="#5f7268">${v}</text>`).join('')}<polyline points="${d}" fill="none" stroke="#00774a" stroke-width="3"/>${pts.map((p, i) => p.v == null ? '' : `<circle cx="${px(i)}" cy="${py(p.v)}" r="4" fill="#b35500"/><text x="${px(i)}" y="${py(p.v) - 9}" font-size="10" text-anchor="middle" fill="#12281f">${num2(p.v)}</text>`).join('')}${pts.map((p, i) => `<text x="${px(i)}" y="146" font-size="10" text-anchor="middle" fill="#5f7268">${p.l}</text>`).join('')}</svg>`;
  }
  const bars = l => l.map(x => `<div style="margin:8px 0"><div class="row sp"><span>${esc(x.n)}</span><b>${num2(x.a)}</b></div><div class="bar2" role="img" aria-label="${esc(x.n)} : ${num2(x.a)} sur 20"><div style="--w:${Math.round(x.a / 20 * 100)}%"></div></div></div>`).join('');
  P.stats = async () => {
    const k = await calc(), per = k.rp.map(p => ({ l: p, v: k.gen(p) })), subs = k.subs.map(s => ({ n: s.name, a: k.subjAvg(s.id, 'Année') })).filter(x => x.a != null).sort((a, b) => b.a - a.a);
    const hw = await db.homework.toArray(), hd = hw.filter(h => h.done).length, rv = (await db.events.filter(e => e.type === 'rev').toArray()), rd = rv.filter(e => e.done).length, act = ((await get('act')) || []).filter(d => d >= isoD(new Date(Date.now() - 29 * 864e5))).length, pomo = (await get('pomo')) || 0, cr = (await get('cardsReviewed')) || 0, mastered = (await db.cards.filter(c => c.interval >= 21).toArray()).length;
    const rec = subs.length > 1 ? `Une idée : planifie 2 séances de révision pour <b>${esc(subs[subs.length - 1].n)}</b> cette semaine (Planning › Plan de révision). Ton point fort : <b>${esc(subs[0].n)}</b>.` : 'Ajoute des notes dans plusieurs matières pour recevoir des idées personnalisées.';
    return head('Mes statistiques', 'profil') + `<main><div class="card lvcard"><b>Moyenne annuelle</b><div class="big">${num2(k.gen('Année'))} / 20</div></div>
    <div class="card"><b>Évolution de la moyenne générale</b>${per.some(p => p.v != null) ? lineChart(per) : '<p class="note">Aucune moyenne pour l\'instant.</p>'}</div>
    <div class="card"><b>Moyennes par matière</b>${subs.length ? bars(subs) : '<p class="note">Aucune note pour l\'instant.</p>'}</div>
    <div class="card lvcard"><b>Habitudes de travail</b><p class="note">Devoirs terminés : ${hd} sur ${hw.length}<br>Séances de révision faites : ${rd} sur ${rv.length}<br>Jours de travail ces 30 derniers jours : ${act}<br>Chronomètres terminés : ${pomo}<br>Cartes révisées : ${cr} · cartes bien maîtrisées : ${mastered}</p></div>
    <div class="card"><b>Une idée pour avancer</b><p class="note">${rec}</p></div></main>` + nav();
  };
})();

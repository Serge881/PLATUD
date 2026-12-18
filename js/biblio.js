/* Bibliothèque : recherche, filtres, favoris, source et droits de chaque document. Les fichiers restent sur l'appareil. */
(function () {
  'use strict';
  const L = window.EduLogic;
  S.bib = { q: '', fav: false, type: '', sub: '', sort: 'recent' };
  const DROITS = [['', 'Non précisé'], ['perso', 'Mes propres documents'], ['enseignant', 'Donné par un enseignant'], ['libre', 'Libre de droits ou licence ouverte'], ['verifier', 'Droits à vérifier']];
  const typeOf = x => (/pdf/i.test((x.type || '') + x.name) ? 'PDF' : /word|\.docx?$/i.test((x.type || '') + x.name) ? 'Word' : /image/.test(x.type || '') ? 'Image' : 'Autre');
  const keyOf = d => L.norm([d.name, d.tags, d.subject, d.source].join(' '));
  const match = (o, f) => (!f.q || o.n.includes(L.norm(f.q))) && (!f.fav || o.fav) && (!f.type || o.t === f.type) && (!f.sub || o.s === f.sub);

  P.documents = async () => {
    const all = await db.docs.toArray(), map = await subMap(), f = S.bib;
    const subs = [...new Set(all.map(d => d.subject).filter(Boolean))].sort();
    const list = all.slice().sort(f.sort === 'nom' ? (a, b) => a.name.localeCompare(b.name, 'fr') : f.sort === 'matiere' ? (a, b) => String(a.subject).localeCompare(String(b.subject), 'fr') || a.name.localeCompare(b.name, 'fr') : (a, b) => String(b.added || '').localeCompare(String(a.added || '')));
    const card = d => {
      const o = { n: keyOf(d), fav: !!d.fav, t: typeOf(d), s: d.subject || '' }, c = (map[d.subject] || {}).color || '#00774a';
      return `<div class="card doc" data-n="${esc(o.n)}" data-fav="${o.fav ? 1 : ''}" data-t="${o.t}" data-s="${esc(o.s)}" style="border-left-color:${c}" ${match(o, f) ? '' : 'hidden'}>
      <div class="row sp"><span style="min-width:0"><span class="pill">${o.t}</span> <b>${esc(d.name)}</b><br><span class="note">${(d.size / 1048576).toFixed(1)} Mo${d.subject ? ' · ' + esc(d.subject) : ''}${d.tags ? ' · ' + esc(d.tags) : ''}</span>
      ${d.source || d.droits ? `<br><span class="note">${d.source ? 'Source : ' + esc(d.source) : ''}${d.droits === 'verifier' ? ' <b style="color:#b35500">Droits à vérifier</b>' : d.droits ? ' · ' + esc(DROITS.find(x => x[0] === d.droits)[1]) : ''}</span>` : ''}</span>
      <span style="white-space:nowrap"><span onclick="togFav('${d.id}')" style="cursor:pointer" role="button" aria-label="${d.fav ? 'Retirer des favoris' : 'Ajouter aux favoris'}" aria-pressed="${!!d.fav}">${d.fav ? '★' : '☆'}</span> <span onclick="openDoc('${d.id}')" style="cursor:pointer">👁️</span> <span onclick="editDoc('${d.id}')" style="cursor:pointer">✏️</span> <span onclick="delDoc('${d.id}')" style="cursor:pointer">🗑️</span></span></div></div>`;
    };
    const opt = (v, l, cur) => `<option value="${esc(v)}" ${cur === v ? 'selected' : ''}>${esc(l)}</option>`;
    return head('Bibliothèque', 'profil', 'pickDoc()') + `<main><input type="file" id="up" hidden multiple accept=".pdf,image/*,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt" onchange="addDocs([...this.files]);this.value=''">
    <button class="btn o" onclick="pickDoc()">Importer un document</button>
    ${all.length ? `<input type="search" id="bq" placeholder="Rechercher un titre, une étiquette, une matière" value="${esc(f.q)}" oninput="bibSet('q',this.value)" aria-label="Rechercher">
    <div class="row"><select aria-label="Type" onchange="bibSet('type',this.value)">${opt('', 'Tous les types', f.type)}${['PDF', 'Word', 'Image', 'Autre'].map(t => opt(t, t, f.type)).join('')}</select>
    <select aria-label="Matière" onchange="bibSet('sub',this.value)">${opt('', 'Toutes les matières', f.sub)}${subs.map(s => opt(s, s, f.sub)).join('')}</select></div>
    <div class="row sp"><label class="row"><input type="checkbox" style="width:22px" ${f.fav ? 'checked' : ''} onchange="bibSet('fav',this.checked)"> Favoris seulement</label>
    <select style="width:auto" aria-label="Trier" onchange="S.bib.sort=this.value;render()">${opt('recent', 'Plus récents', f.sort)}${opt('nom', 'Nom', f.sort)}${opt('matiere', 'Matière', f.sort)}</select></div>
    <p class="note" id="bn"></p>` : ''}
    <div id="bl">${list.length ? list.map(card).join('') : empty('Aucun document', 'Importe tes cours en PDF, Word ou image. Ils restent sur ton appareil et ne sont pas sauvegardés dans le cloud.')}</div>
    <p class="note">Indique la source et les droits de chaque document, surtout si tu veux le partager.</p></main>` + nav();
  };
  P.biblio = P.documents;

  // filtre direct dans la page, sans tout redessiner (la saisie garde le focus)
  window.bibSet = (k, v) => {
    S.bib[k] = v;
    let n = 0;
    document.querySelectorAll('#bl .doc').forEach(e => {
      const ok = match({ n: e.dataset.n, fav: !!e.dataset.fav, t: e.dataset.t, s: e.dataset.s }, S.bib);
      e.hidden = !ok; if (ok) n++;
    });
    const c = document.getElementById('bn');
    if (c) c.textContent = n + ' document' + (n > 1 ? 's' : '') + ' affiché' + (n > 1 ? 's' : '');
  };

  window.togFav = async id => { const d = await db.docs.get(id); await db.docs.update(id, { fav: !d.fav }); render(); };

  window.editDoc = async id => {
    const d = await db.docs.get(id), subs = await db.subjects.toArray();
    if (!d) return;
    const r = await form('Modifier le document', [
      { k: 'name', l: 'Nom', v: d.name },
      { k: 'subject', l: 'Matière', o: [['', 'Aucune'], ...subs.map(s => s.name)], v: d.subject || '', r: 0 },
      { k: 'tags', l: 'Étiquettes (séparées par des virgules)', v: d.tags || '', r: 0, p: 'chapitre 3, formules' },
      { k: 'source', l: 'Source (d\'où vient ce document ?)', v: d.source || '', r: 0, p: 'Cours de M. Koné, manuel de 3e…' },
      { k: 'droits', l: 'Droits', o: DROITS, v: d.droits || '', r: 0 }
    ]);
    if (!r) return;
    await db.docs.update(id, { name: r.name.trim(), subject: r.subject, tags: r.tags.trim(), source: r.source.trim(), droits: r.droits });
    render();
  };

  window.addDocs = async fl => {
    const subs = await db.subjects.toArray(), sup = (await get('parcours')) === 'sup';
    let n = 0;
    for (const f of fl) {
      let sub = '';
      if (subs.length) {
        const d = await form('Classer « ' + f.name + ' »', [{ k: 'subject', l: sup ? 'UE' : 'Matière', o: [['', 'Aucune'], ...subs.map(x => x.name)], r: 0 }]);
        if (d) sub = d.subject;
      }
      await db.docs.add({ id: uid(), name: f.name, size: f.size, type: f.type, blob: f, subject: sub, done: false, fav: false, added: today() });
      n++;
    }
    render(); toast(n + ' document(s) ajouté(s)');
  };

  // un devoir ne doit pas garder un lien vers un document supprimé
  window.delDoc = async id => {
    const ok = confirm('Supprimer ce document ?');
    if (!ok) return;
    await db.docs.delete(id);
    for (const h of await db.homework.filter(h => h.docId === id).toArray()) await db.homework.update(h.id, { docId: '' });
    render();
  };
})();

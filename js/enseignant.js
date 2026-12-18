/* Espace enseignant : classes, matières et coefficients, notes à vérifier, bulletins, annonces. */
(function () {
  'use strict';
  const { el, api, msg, clear, avg, statusPill, table, form, confirm, toast, date, dateTime } = Platud;
  let me = null, body = null, cur = null;
  const TABS = [['home', 'Tableau de bord'], ['classes', 'Mes classes'], ['notes', 'Notes à vérifier'], ['ann', 'Annonces']];

  async function boot() {
    me = await Platud.guard('enseignant'); if (!me) return;
    body = Platud.shell(me, 'Espace enseignant', TABS, { onTab: show });
    show('home');
  }
  function show(tab, arg) {
    Platud.selectTab(tab === 'class' ? 'classes' : tab); clear(body);
    ({ home, classes, class: classView, notes, ann })[tab](arg);
  }
  const fail = r => toast(msg(r), true);
  const loading = () => body.append(el('p', { class: 'muted' }, 'Chargement…'));

  async function home() {
    loading(); const r = await api('GET', '/teacher/overview'); clear(body); if (!r.ok) return;
    const students = r.json.classes.reduce((t, c) => t + c.students, 0);
    body.append(el('div', { class: 'tiles' },
      el('div', { class: 'tile' }, el('b', {}, String(r.json.classes.length)), el('span', {}, 'Classes')),
      el('div', { class: 'tile' }, el('b', {}, String(students)), el('span', {}, 'Élèves')),
      el('div', { class: 'tile' }, el('b', {}, String(r.json.pending)), el('span', {}, 'Notes à vérifier'))),
      r.json.pending ? el('div', { class: 'banner soon' }, `${r.json.pending} note(s) attendent ta décision. Sans action sous 7 jours, elles sont validées automatiquement. `, el('a', { href: '#', onclick: e => { e.preventDefault(); show('notes'); } }, 'Vérifier')) : '',
      el('div', { class: 'card' }, el('h2', {}, 'Comment ça marche'), el('ol', {}, el('li', {}, 'Crée une classe et ajoute tes matières avec leurs coefficients.'), el('li', {}, 'Donne le code de la classe à tes élèves (ou ajoute-les par e-mail).'), el('li', {}, 'Tes élèves proposent leurs notes d\'après leurs copies corrigées : tu valides ou tu corriges.'), el('li', {}, 'Les moyennes se calculent seules ; publie les bulletins quand tu es prêt.'))));
  }

  async function classes() {
    loading(); const r = await api('GET', '/teacher/overview'); clear(body); if (!r.ok) return;
    body.append(el('div', { class: 'row sp', style: 'margin-top:12px' }, el('h2', {}, 'Mes classes'), el('button', { class: 'primary', onclick: async () => {
      const d = await form('Nouvelle classe', [{ k: 'name', label: 'Nom de la classe', placeholder: 'Ex : 3e A' }, { k: 'level', label: 'Niveau', placeholder: 'Ex : 3e' }, { k: 'periods', label: 'Périodes (séparées par des virgules)', value: 'T1, T2, T3' }], 'Créer');
      if (!d) return; const x = await api('POST', '/teacher/classes', { name: d.name, level: d.level, periods: d.periods.split(',').map(s => s.trim()).filter(Boolean) });
      if (x.ok) { toast('Classe créée. Code : ' + x.json.joinCode); show('class', x.json.id); } else fail(x);
    } }, '+ Nouvelle classe')),
      table(['Classe', 'Niveau', 'Élèves', 'Code', ''], r.json.classes.map(c => [el('b', {}, c.name), c.level || '—', String(c.students), el('code', {}, c.joinCode), el('button', { class: 'small', onclick: () => show('class', c.id) }, 'Ouvrir')]), 'Aucune classe pour le moment. Crée ta première classe.'));
  }

  async function classView(id) {
    cur = id; loading(); const r = await api('GET', '/teacher/classes/' + id); clear(body); if (!r.ok) return show('classes');
    const c = r.json;
    const reload = () => show('class', id);
    body.append(el('div', { class: 'row sp', style: 'margin-top:12px' }, el('div', {}, el('button', { class: 'small', onclick: () => show('classes') }, '← Classes'), ' ', el('b', { style: 'font-size:20px' }, c.name), el('span', { class: 'note' }, c.level ? '  ·  ' + c.level : '')), el('div', { class: 'row' }, el('span', { class: 'pill' }, 'Code élèves : ' + c.joinCode), el('button', { class: 'small danger', onclick: async () => { if (await confirm(`Supprimer la classe « ${c.name} » avec ses notes ? Cette action est définitive.`, 'Supprimer')) { const x = await api('DELETE', '/teacher/classes/' + id); x.ok ? show('classes') : fail(x); } } }, 'Supprimer'))));

    // matières
    body.append(el('div', { class: 'card' }, el('div', { class: 'row sp' }, el('h2', {}, 'Matières et coefficients'), el('button', { class: 'small primary', onclick: async () => {
      const d = await form('Ajouter une matière', [{ k: 'name', label: 'Matière', placeholder: 'Ex : Mathématiques' }, { k: 'coef', label: 'Coefficient', type: 'number', value: '1', step: '0.5', min: '0.5' }], 'Ajouter'); if (!d) return;
      const x = await api('POST', `/teacher/classes/${id}/subjects`, { name: d.name, coef: Number(d.coef) }); x.ok ? reload() : fail(x);
    } }, '+ Matière')),
      table(['Matière', 'Coefficient', ''], c.subjects.map(s => [s.name, String(s.coef), el('span', { class: 'row' }, el('button', { class: 'small', onclick: async () => { const d = await form('Coefficient : ' + s.name, [{ k: 'coef', label: 'Coefficient', type: 'number', value: String(s.coef), step: '0.5', min: '0.5' }]); if (!d) return; const x = await api('PUT', `/teacher/classes/${id}/subjects/${s.id}`, { coef: Number(d.coef) }); x.ok ? reload() : fail(x); } }, 'Modifier'), el('button', { class: 'small danger', onclick: async () => { if (await confirm(`Supprimer « ${s.name} » et ses notes ?`, 'Supprimer')) { const x = await api('DELETE', `/teacher/classes/${id}/subjects/${s.id}`); x.ok ? reload() : fail(x); } } }, 'Retirer'))]), 'Ajoute au moins une matière.')));

    // élèves
    body.append(el('div', { class: 'card' }, el('div', { class: 'row sp' }, el('h2', {}, `Élèves (${c.students.length})`), el('div', { class: 'row' }, el('button', { class: 'small primary', onclick: async () => {
      const d = await form('Ajouter un élève', [{ k: 'email', label: 'Adresse e-mail de son compte Platud', type: 'email' }], 'Ajouter'); if (!d) return;
      const x = await api('POST', `/teacher/classes/${id}/students`, { email: d.email }); x.ok ? reload() : fail(x);
    } }, '+ Élève'), c.subjects.length && c.students.length ? el('button', { class: 'small', onclick: () => directGrade(c, reload) }, 'Saisir une note') : null)),
      table(['Élève', 'E-mail', 'Moyenne générale', ''], c.students.map(s => [el('b', {}, s.name), s.email, avg(s.averages.general), el('button', { class: 'small danger', onclick: async () => { if (await confirm(`Retirer ${s.name} de la classe ?`, 'Retirer')) { const x = await api('DELETE', `/teacher/classes/${id}/students/${s.id}`); x.ok ? reload() : fail(x); } } }, 'Retirer')]), 'Aucun élève : donne-leur le code de la classe ou ajoute-les par e-mail.')));

    // bulletins
    body.append(el('div', { class: 'card' }, el('h2', {}, 'Appréciations et bulletins'), el('p', { class: 'note' }, 'Les moyennes sont calculées à partir des notes validées. Un bulletin n\'est visible par les élèves et les parents qu\'une fois publié.'),
      c.periods.map(per => {
        const pub = c.published.find(x => x.period === per);
        return el('div', { class: 'row sp', style: 'padding:8px 0;border-top:1px solid #e3dcc9' }, el('b', {}, per), el('span', { class: 'row' }, pub ? el('span', { class: 'pill good' }, 'Publié le ' + date(pub.published_at)) : el('span', { class: 'pill warn' }, 'Non publié'),
          el('button', { class: 'small', disabled: !c.students.length, onclick: () => appreciations(c, per, reload) }, 'Appréciations'), el('button', { class: 'small', disabled: !c.students.length, onclick: () => previewBulletin(c, per) }, 'Aperçu'),
          el('button', { class: 'small primary', disabled: !c.students.length, onclick: async () => { if (await confirm(`Publier le bulletin « ${per} » ? Les élèves et leurs parents seront notifiés.`, 'Publier')) { const x = await api('POST', `/teacher/classes/${id}/bulletins/publish`, { period: per }); x.ok ? (toast('Bulletin publié'), reload()) : fail(x); } } }, pub ? 'Republier' : 'Publier')));
      })));
  }

  async function directGrade(c, reload) {
    const d = await form('Saisir une note (note officielle)', [
      { k: 'studentId', label: 'Élève', options: c.students.map(s => [s.id, s.name]) }, { k: 'subjectId', label: 'Matière', options: c.subjects.map(s => [s.id, s.name]) },
      { k: 'period', label: 'Période', options: c.periods }, { k: 'title', label: 'Intitulé (facultatif)', placeholder: 'Ex : Devoir 2' }, { k: 'value', label: 'Note sur 20', type: 'number', step: '0.25', min: '0', maxv: '20' }], 'Enregistrer');
    if (!d) return; const x = await api('POST', '/teacher/grades', { classId: c.id, studentId: d.studentId, subjectId: d.subjectId, period: d.period, title: d.title, value: Number(d.value) });
    x.ok ? (toast('Note enregistrée'), reload()) : fail(x);
  }
  async function appreciations(c, per, reload) {
    const out = {};
    const dlg = el('dialog', {}, el('h2', {}, 'Appréciations · ' + per), ...c.students.map(s => { const t = el('textarea', { maxlength: 500, 'aria-label': 'Appréciation pour ' + s.name }); out[s.id] = t; return el('div', {}, el('label', {}, s.name), t); }),
      el('div', { class: 'row', style: 'margin-top:12px' }, el('button', { class: 'primary', onclick: async () => { for (const s of c.students) if (out[s.id].value.trim()) { const x = await api('PUT', `/teacher/classes/${c.id}/appreciations`, { studentId: s.id, period: per, text: out[s.id].value }); if (!x.ok) return fail(x); } dlg.close(); toast('Appréciations enregistrées'); } }, 'Enregistrer'), el('button', { onclick: () => dlg.close() }, 'Fermer')));
    dlg.addEventListener('close', () => dlg.remove()); document.body.append(dlg); dlg.showModal();
    for (const s of c.students) { const b = await api('GET', `/teacher/classes/${c.id}/bulletin/${s.id}?period=${encodeURIComponent(per)}`, null, { quiet: true }); if (b.ok) out[s.id].value = b.json.appreciation || ''; }
  }
  async function previewBulletin(c, per) {
    const dlg = el('dialog', {}, el('h2', {}, `Bulletin · ${per}`)); dlg.addEventListener('close', () => dlg.remove()); document.body.append(dlg); dlg.showModal();
    for (const s of c.students) { const b = await api('GET', `/teacher/classes/${c.id}/bulletin/${s.id}?period=${encodeURIComponent(per)}`, null, { quiet: true }); if (!b.ok) continue; dlg.append(el('div', { class: 'card' }, el('b', {}, s.name), table(['Matière', 'Coef.', 'Moyenne'], b.json.subjects.map(x => [x.name, String(x.coef), avg(x.avg)])), el('p', {}, el('b', {}, 'Moyenne générale : ' + avg(b.json.general))), b.json.appreciation ? el('p', { class: 'note' }, '« ' + b.json.appreciation + ' »') : null)); }
    dlg.append(el('button', { onclick: () => dlg.close() }, 'Fermer'));
  }

  async function notes() {
    loading(); const r = await api('GET', '/teacher/proposals'); clear(body); if (!r.ok) return;
    body.append(el('h2', { style: 'margin-top:12px' }, 'Notes proposées par les élèves'), el('p', { class: 'note' }, 'Compare avec la copie corrigée : valide, corrige ou refuse. Sans action sous 7 jours, la note est validée automatiquement.'));
    if (!r.json.proposals.length) return body.append(el('p', { class: 'empty card' }, 'Aucune note à vérifier.'));
    const act = async (p, action, extra = {}) => { const x = await api('POST', `/teacher/proposals/${p.id}/decision`, { action, ...extra }); x.ok ? (toast('Fait'), notes()) : fail(x); };
    body.append(table(['Élève', 'Classe · matière', 'Note proposée', 'Validation auto', ''], r.json.proposals.map(p => [el('b', {}, p.student), `${p.class} · ${p.subject} (${p.period}${p.title ? ', ' + p.title : ''})`, el('b', {}, p.proposed + ' / 20'), date(p.dueAt),
      el('span', { class: 'row' }, el('button', { class: 'small primary', onclick: () => act(p, 'validate') }, 'Valider'),
        el('button', { class: 'small', onclick: async () => { const d = await form('Corriger la note', [{ k: 'value', label: `Note réelle sur la copie (proposée : ${p.proposed})`, type: 'number', step: '0.25', min: '0', maxv: '20' }, { k: 'comment', label: 'Motif (facultatif)' }]); if (d) act(p, 'correct', { value: Number(d.value), comment: d.comment }); } }, 'Corriger'),
        el('button', { class: 'small danger', onclick: async () => { const d = await form('Refuser la proposition', [{ k: 'comment', label: 'Motif (vu par l\'élève)' }], 'Refuser'); if (d) act(p, 'reject', { comment: d.comment }); } }, 'Refuser'))])));
  }

  async function ann() {
    loading(); const [o, a] = await Promise.all([api('GET', '/teacher/overview'), api('GET', '/teacher/announcements')]); clear(body); if (!o.ok || !a.ok) return;
    const err = el('div', { class: 'err', role: 'alert' }), sel = el('select', {}, o.json.classes.map(c => el('option', { value: c.id }, c.name))), t = el('input', { maxlength: 100 }), b = el('textarea', { maxlength: 1000 });
    body.append(el('div', { class: 'card' }, el('h2', {}, 'Nouvelle annonce'), o.json.classes.length ? el('div', {}, el('label', {}, 'Classe'), sel, el('label', {}, 'Titre'), t, el('label', {}, 'Message'), b, err,
      el('button', { class: 'primary', style: 'margin-top:12px', onclick: async () => { const x = await api('POST', '/teacher/announcements', { classId: sel.value, title: t.value, body: b.value }); x.ok ? (toast('Annonce envoyée aux élèves et à leurs parents'), ann()) : err.textContent = msg(x); } }, 'Envoyer')) : el('p', { class: 'muted' }, 'Crée d\'abord une classe.')),
      el('div', { class: 'card' }, el('h2', {}, 'Annonces envoyées'), table(['Date', 'Titre', 'Message'], a.json.announcements.map(x => [dateTime(x.at), el('b', {}, x.title), x.body]), 'Aucune annonce.')));
  }
  boot();
})();

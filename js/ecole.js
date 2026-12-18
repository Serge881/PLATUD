/* Espace administrateur d'établissement (admin secondaire) : membres, classes, annonces. Aucun accès aux notes ni aux données personnelles des élèves. */
(function () {
  'use strict';
  const { el, api, msg, clear, table, toast, confirm, dateTime } = Platud;
  let me = null, body = null;
  const TABS = [['home', 'Vue d\'ensemble'], ['members', 'Membres'], ['classes', 'Classes'], ['ann', 'Annonces']];
  const ROLE = { enseignant: 'Enseignant', eleve: 'Élève', etudiant: 'Étudiant', parent: 'Parent' };
  async function boot() {
    me = await Platud.guard('admin_secondaire'); if (!me) return;
    body = Platud.shell(me, 'Administration de l\'établissement', TABS, { onTab: show, noSub: true }); show('home'); if (me.mustChange) Platud.account(me, true);
  }
  const show = tab => { Platud.selectTab(tab); clear(body); ({ home, members, classes, ann })[tab](); };
  async function home() {
    const r = await api('GET', '/school/overview'); if (!r.ok) return body.append(el('p', { class: 'empty card' }, msg(r))); const o = r.json;
    body.append(el('div', { class: 'tiles' }, [['Enseignants', o.counts.enseignants], ['Élèves', o.counts.eleves], ['Étudiants', o.counts.etudiants], ['Classes', o.classes.length]].map(([l, n]) => el('div', { class: 'tile' }, el('b', {}, String(n)), el('span', {}, l)))),
      el('div', { class: 'card' }, el('h2', {}, o.establishment.name), el('p', {}, 'Code à donner aux enseignants, élèves et étudiants pour qu\'ils rejoignent l\'établissement (à saisir à l\'inscription ou dans leur profil) :'), el('p', {}, el('span', { class: 'price' }, o.establishment.code)), el('p', { class: 'note' }, 'Tu vois la liste des membres et des classes. Les notes, devoirs et documents personnels des élèves ne te sont jamais accessibles.')));
  }
  async function members() {
    const r = await api('GET', '/school/members'); if (!r.ok) return;
    body.append(el('h2', { style: 'margin-top:12px' }, 'Membres'), table(['Nom', 'E-mail', 'Profil', ''], r.json.members.map(m => [el('b', {}, m.name || '—'), m.email, ROLE[m.role] || m.role, el('button', { class: 'small danger', onclick: async () => { if (await confirm(`Retirer ${m.name || m.email} de l'établissement ? Son compte n'est pas supprimé.`, 'Retirer')) { const x = await api('DELETE', '/school/members/' + m.id); x.ok ? show('members') : toast(msg(x), true); } } }, 'Retirer')]), 'Aucun membre pour le moment. Partage le code de l\'établissement.'));
  }
  async function classes() {
    const r = await api('GET', '/school/overview'); if (!r.ok) return;
    body.append(el('h2', { style: 'margin-top:12px' }, 'Classes de l\'établissement'), table(['Classe', 'Niveau', 'Enseignant', 'Élèves'], r.json.classes.map(c => [el('b', {}, c.name), c.level || '—', c.teacher, String(c.students)]), 'Aucune classe : elles apparaissent quand les enseignants rattachés en créent.'));
  }
  async function ann() {
    const a = await api('GET', '/school/announcements'); if (!a.ok) return; const err = el('div', { class: 'err', role: 'alert' }), t = el('input', { maxlength: 100 }), b = el('textarea', { maxlength: 1000 });
    body.append(el('div', { class: 'card' }, el('h2', {}, 'Annonce à tout l\'établissement'), el('label', {}, 'Titre'), t, el('label', {}, 'Message'), b, err, el('button', { class: 'primary', style: 'margin-top:12px', onclick: async () => { const x = await api('POST', '/school/announcements', { title: t.value, body: b.value }); x.ok ? (toast('Annonce envoyée'), show('ann')) : err.textContent = msg(x); } }, 'Envoyer')),
      el('div', { class: 'card' }, el('h2', {}, 'Annonces envoyées'), table(['Date', 'Titre', 'Message'], a.json.announcements.map(x => [dateTime(x.at), el('b', {}, x.title), x.body]), 'Aucune annonce.')));
  }
  boot();
})();

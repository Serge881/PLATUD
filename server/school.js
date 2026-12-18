'use strict';
// Routes scolaires de Platud : espaces enseignant, apprenant (partie scolaire), parent, administrateur d'établissement,
// notifications, et administration générale des établissements et abonnements.
// Chaque route vérifie : 1) le rôle, 2) l'appartenance (classe de l'enseignant, enfant du parent, établissement de l'admin).
const crypto = require('node:crypto');
const billing = require('./billing');
const { cleanProfile, str } = require('./profiles');

const DAY = 864e5, AUTO_DAYS = 7;
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const code = n => Array.from(crypto.randomBytes(n), b => CODE_CHARS[b % CODE_CHARS.length]).join('');
const ID = /^[\w-]{1,64}$/;
const EMAIL = /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,}$/;
const PERIOD = /^[\p{L}\p{N} ]{1,20}$/u;
const isNote = v => typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 20;
const round2 = x => Math.round(x * 100) / 100;

module.exports = function makeSchool({ store, send, bad, readBody, now, sec, pepper }) {
  const nm = id => store.displayName(id);

  // ---- validation automatique à 7 jours (exécutée à chaque lecture concernée : pas de tâche de fond à gérer) ----
  function sweep() {
    for (const p of store.dueProposals(now())) {
      store.decideProposal(p.id, 'auto_validated', p.value, now(), 'système', 'Validée automatiquement après 7 jours sans action.');
      store.histAdd(p.id, now(), 'système', 'validation_auto', p.value, p.value, 'Délai de 7 jours dépassé');
      tell(p.student_id, 'Note validée automatiquement', `Ta note proposée (${p.value}/20) a été validée automatiquement après 7 jours.`);
      const c = store.classById(p.class_id); if (c) store.notify(c.teacher_id, 'Validation automatique', `Une note de ${nm(p.student_id)} a été validée automatiquement (7 jours).`, now());
    }
  }
  const tell = (studentId, title, body) => { store.notify(studentId, title, body, now()); for (const pid of store.parentsOf(studentId)) store.notify(pid, `${title} — ${nm(studentId)}`, body, now()); };

  // ---- calculs : moyennes pondérées (note sur 20 × coefficient) ----
  function averages(cid, sid, period) {
    const subs = store.subjectsOfClass(cid), grades = store.officialGrades(cid, sid).filter(g => !period || g.period === period);
    const rows = subs.map(s => {
      const gs = grades.filter(g => g.subject_id === s.id);
      return { subjectId: s.id, name: s.name, coef: s.coef, n: gs.length, avg: gs.length ? round2(gs.reduce((t, g) => t + g.final_value, 0) / gs.length) : null };
    });
    const w = rows.filter(r => r.avg !== null), tot = w.reduce((t, r) => t + r.coef, 0);
    return { subjects: rows, general: tot ? round2(w.reduce((t, r) => t + r.avg * r.coef, 0) / tot) : null };
  }
  const gradeView = p => ({ id: p.id, subjectId: p.subject_id, period: p.period, title: p.title, proposed: p.value, final: p.final_value, status: p.status, proposedAt: p.proposed_at, dueAt: p.due_at, decidedAt: p.decided_at, decidedBy: p.decided_by, comment: p.comment });
  const periodsOf = c => String(c.periods).split(',').filter(Boolean);

  function bulletin(c, sid, period) {
    const a = averages(c.id, sid, period);
    return { class: { id: c.id, name: c.name, level: c.level }, period, student: { id: sid, name: nm(sid) }, subjects: a.subjects, general: a.general, appreciation: store.appreciation(c.id, sid, period), publishedAt: store.publishedAt(c.id, period) };
  }

  // Vue scolaire d'un apprenant (utilisée par l'élève lui-même ET, en lecture seule, par ses parents).
  function learnerView(sid) {
    const classes = store.classesOfStudent(sid);
    const ids = classes.map(c => c.id);
    return {
      classes: classes.map(c => ({
        id: c.id, name: c.name, level: c.level, teacher: nm(c.teacher_id), periods: periodsOf(c),
        subjects: store.subjectsOfClass(c.id).map(s => ({ id: s.id, name: s.name, coef: s.coef })),
        averages: averages(c.id, sid), published: store.publishedPeriods(c.id).map(x => x.period),
        grades: store.proposalsOfClass(c.id).filter(p => p.student_id === sid).map(gradeView).map(g => ({ ...g, history: store.histOf(g.id) }))
      })),
      announcements: [...store.annsOfClasses(ids)].sort((a, b) => b.created_at - a.created_at).map(a => ({ id: a.id, title: a.title, body: a.body, at: a.created_at, from: nm(a.author_id) }))
    };
  }

  const classOf = (res, id, teacherId) => {
    const c = ID.test(id) ? store.classById(id) : null;
    if (!c || c.teacher_id !== teacherId) { bad(res, 404, 'introuvable'); return null; } // même réponse si la classe existe chez un autre : rien à deviner
    return c;
  };

  // ======================= ENSEIGNANT =======================
  async function teacher(req, res, p, m, me) {
    sweep();
    const uid = me.id;
    if (p === '/api/teacher/overview' && m === 'GET') {
      const classes = store.classesOfTeacher(uid);
      return send(res, 200, { classes: classes.map(c => ({ id: c.id, name: c.name, level: c.level, students: c.students, joinCode: c.join_code })), pending: store.pendingForTeacher(uid).length });
    }
    if (p === '/api/teacher/classes' && m === 'POST') {
      const b = await readBody(req, 5e3), name = str(b.name, 60), level = str(b.level, 40);
      if (!name) return bad(res, 400, 'nom_requis');
      const periods = Array.isArray(b.periods) ? b.periods.map(x => str(x, 20)).filter(x => PERIOD.test(x)).slice(0, 6) : [];
      const id = crypto.randomUUID(), joinCode = code(6);
      store.createClass({ id, estId: me.establishment_id, teacherId: uid, name, level, periods: (periods.length ? periods : ['T1', 'T2', 'T3']).join(','), joinCode, now: now() });
      return send(res, 201, { id, joinCode });
    }
    const cm = /^\/api\/teacher\/classes\/([\w-]{1,64})(?:\/(subjects|students|appreciations|bulletins\/publish|bulletin)(?:\/([\w-]{1,64}))?)?$/.exec(p);
    if (cm) {
      const c = classOf(res, cm[1], uid); if (!c) return;
      const [, , sub, arg] = cm;
      if (!sub && m === 'GET') {
        const subjects = store.subjectsOfClass(c.id);
        const students = store.classStudentIds(c.id).map(sid => { const r = store.userById(sid); return { id: sid, name: nm(sid), email: r ? store.emailOf(r) : '', averages: averages(c.id, sid) }; });
        const pending = store.proposalsOfClass(c.id, 'pending').map(x => ({ ...gradeView(x), student: nm(x.student_id), studentId: x.student_id, subject: (subjects.find(s => s.id === x.subject_id) || {}).name }));
        return send(res, 200, { id: c.id, name: c.name, level: c.level, joinCode: c.join_code, periods: periodsOf(c), subjects: subjects.map(s => ({ id: s.id, name: s.name, coef: s.coef })), students, pending, published: store.publishedPeriods(c.id) });
      }
      if (!sub && m === 'DELETE') { store.delClass(c.id); return send(res, 200, { ok: true }); }
      if (sub === 'subjects' && !arg && m === 'POST') {
        const b = await readBody(req, 2e3), name = str(b.name, 60), coef = Number(b.coef ?? 1);
        if (!name) return bad(res, 400, 'nom_requis');
        if (!(coef > 0 && coef <= 20)) return bad(res, 400, 'coefficient_invalide');
        const id = crypto.randomUUID(); store.addSubject(id, c.id, name, coef); return send(res, 201, { id });
      }
      if (sub === 'subjects' && arg) {
        const s = store.subjectById(arg); if (!s || s.class_id !== c.id) return bad(res, 404, 'introuvable');
        if (m === 'DELETE') { store.delSubject(s.id); return send(res, 200, { ok: true }); }
        if (m === 'PUT') { const coef = Number((await readBody(req, 1e3)).coef); if (!(coef > 0 && coef <= 20)) return bad(res, 400, 'coefficient_invalide'); store.setCoef(s.id, coef); return send(res, 200, { ok: true }); }
      }
      if (sub === 'students' && !arg && m === 'POST') {
        const email = str((await readBody(req, 2e3)).email, 254).toLowerCase();
        const u = EMAIL.test(email) ? store.userByEmail(email) : null;
        if (!u || !['eleve', 'etudiant'].includes(u.role) || u.blocked) return bad(res, 404, 'apprenant_introuvable');
        store.addStudent(c.id, u.id, now()); store.notify(u.id, 'Nouvelle classe', `Tu as été ajouté à la classe « ${c.name} ».`, now());
        return send(res, 200, { ok: true, id: u.id });
      }
      if (sub === 'students' && arg && m === 'DELETE') return store.removeStudent(c.id, arg) ? send(res, 200, { ok: true }) : bad(res, 404, 'introuvable');
      if (sub === 'appreciations' && m === 'PUT') {
        const b = await readBody(req, 4e3), text = str(b.text, 500), period = str(b.period, 20);
        if (!store.isInClass(c.id, String(b.studentId)) || !periodsOf(c).includes(period)) return bad(res, 400, 'donnees_invalides');
        store.setAppreciation(c.id, b.studentId, period, text, now()); return send(res, 200, { ok: true });
      }
      if (sub === 'bulletins/publish' && m === 'POST') {
        const period = str((await readBody(req, 1e3)).period, 20); if (!periodsOf(c).includes(period)) return bad(res, 400, 'periode_invalide');
        store.publishBulletin(c.id, period, now());
        for (const sid of store.classStudentIds(c.id)) tell(sid, 'Bulletin disponible', `Le bulletin « ${period} » de la classe ${c.name} est publié.`);
        return send(res, 200, { ok: true });
      }
      if (sub === 'bulletin' && arg && m === 'GET') {
        const period = str(new URL(req.url, 'http://x').searchParams.get('period'), 20);
        if (!store.isInClass(c.id, arg) || !periodsOf(c).includes(period)) return bad(res, 404, 'introuvable');
        return send(res, 200, bulletin(c, arg, period));
      }
      return bad(res, 405, 'methode_non_autorisee');
    }
    if (p === '/api/teacher/proposals' && m === 'GET') {
      const list = store.pendingForTeacher(uid).map(x => ({ ...gradeView(x), student: nm(x.student_id), studentId: x.student_id, class: (store.classById(x.class_id) || {}).name, classId: x.class_id, subject: (store.subjectById(x.subject_id) || {}).name }));
      return send(res, 200, { proposals: list });
    }
    const pm = /^\/api\/teacher\/proposals\/([\w-]{1,64})\/(decision|history)$/.exec(p);
    if (pm) {
      const pr = store.proposalById(pm[1]), c = pr && store.classById(pr.class_id);
      if (!pr || !c || c.teacher_id !== uid) return bad(res, 404, 'introuvable');
      if (pm[2] === 'history' && m === 'GET') return send(res, 200, { history: store.histOf(pr.id) });
      if (pm[2] === 'decision' && m === 'POST') {
        const b = await readBody(req, 3e3), action = b.action, comment = str(b.comment, 300);
        const old = pr.final_value ?? pr.value;
        if (action === 'validate') {
          if (pr.status !== 'pending') return bad(res, 409, 'deja_traitee');
          store.decideProposal(pr.id, 'validated', pr.value, now(), 'enseignant', comment); store.histAdd(pr.id, now(), 'enseignant', 'validation', pr.value, pr.value, comment);
          tell(pr.student_id, 'Note validée', `Ta note (${pr.value}/20) a été validée par ton enseignant.`);
        } else if (action === 'correct') {
          if (!isNote(b.value)) return bad(res, 400, 'note_invalide');
          const was = pr.status === 'pending' ? 'correction' : 'correction_ulterieure'; // une correction après validation est aussi historisée
          store.decideProposal(pr.id, 'corrected', b.value, now(), 'enseignant', comment); store.histAdd(pr.id, now(), 'enseignant', was, old, b.value, comment);
          tell(pr.student_id, 'Note corrigée', `Ta note a été corrigée : ${old}/20 → ${b.value}/20.${comment ? ' ' + comment : ''}`);
        } else if (action === 'reject') {
          if (pr.status !== 'pending') return bad(res, 409, 'deja_traitee');
          store.decideProposal(pr.id, 'rejected', null, now(), 'enseignant', comment); store.histAdd(pr.id, now(), 'enseignant', 'refus', pr.value, null, comment);
          tell(pr.student_id, 'Note refusée', `Ta proposition (${pr.value}/20) n'a pas été retenue.${comment ? ' ' + comment : ''}`);
        } else return bad(res, 400, 'action_invalide');
        return send(res, 200, { ok: true });
      }
    }
    if (p === '/api/teacher/grades' && m === 'POST') { // saisie directe par l'enseignant : note officielle tout de suite
      const b = await readBody(req, 3e3), c = classOf(res, String(b.classId), uid); if (!c) return;
      const s = store.subjectById(String(b.subjectId)), period = str(b.period, 20);
      if (!s || s.class_id !== c.id || !store.isInClass(c.id, String(b.studentId)) || !periodsOf(c).includes(period) || !isNote(b.value)) return bad(res, 400, 'donnees_invalides');
      const id = crypto.randomUUID();
      store.addProposal({ id, classId: c.id, subjectId: s.id, studentId: b.studentId, period, title: str(b.title, 80), value: b.value, status: 'validated', finalValue: b.value, at: now(), decidedAt: now(), decidedBy: 'enseignant' });
      store.histAdd(id, now(), 'enseignant', 'saisie', null, b.value, '');
      tell(b.studentId, 'Nouvelle note', `${s.name} : ${b.value}/20.`);
      return send(res, 201, { id });
    }
    if (p === '/api/teacher/announcements' && m === 'GET') return send(res, 200, { announcements: store.annsOfTeacher(uid).map(a => ({ id: a.id, title: a.title, body: a.body, at: a.created_at, classId: a.class_id })) });
    if (p === '/api/teacher/announcements' && m === 'POST') {
      const b = await readBody(req, 5e3), c = classOf(res, String(b.classId), uid); if (!c) return;
      const title = str(b.title, 100), body = str(b.body, 1000); if (!title || !body) return bad(res, 400, 'donnees_invalides');
      store.addAnnouncement({ id: crypto.randomUUID(), classId: c.id, authorId: uid, title, body, now: now() });
      for (const sid of store.classStudentIds(c.id)) tell(sid, `Annonce : ${title}`, body);
      return send(res, 201, { ok: true });
    }
    return bad(res, 404, 'introuvable');
  }

  // ======================= APPRENANT (partie scolaire) =======================
  async function student(req, res, p, m, me) {
    sweep();
    const uid = me.id;
    if (p === '/api/student/overview' && m === 'GET') return send(res, 200, learnerView(uid));
    if (p === '/api/student/join' && m === 'POST') {
      const c = store.classByCode(str((await readBody(req, 1e3)).code, 12)); if (!c) return bad(res, 404, 'code_invalide');
      store.addStudent(c.id, uid, now()); store.notify(c.teacher_id, 'Nouvel élève', `${nm(uid)} a rejoint la classe « ${c.name} ».`, now());
      return send(res, 200, { ok: true, classId: c.id });
    }
    if (p === '/api/student/proposals' && m === 'POST') {
      const b = await readBody(req, 3e3), c = ID.test(String(b.classId)) ? store.classById(b.classId) : null;
      const s = store.subjectById(String(b.subjectId)), period = str(b.period, 20);
      if (!c || !store.isInClass(c.id, uid)) return bad(res, 404, 'introuvable');
      if (!s || s.class_id !== c.id || !periodsOf(c).includes(period) || !isNote(b.value)) return bad(res, 400, 'donnees_invalides');
      if (store.proposalsOfClass(c.id, 'pending').filter(x => x.student_id === uid).length >= 50) return bad(res, 429, 'trop_de_propositions');
      const id = crypto.randomUUID(), t = now();
      // La proposition n'est JAMAIS une note officielle : elle attend la décision de l'enseignant (ou la validation automatique à 7 jours).
      store.addProposal({ id, classId: c.id, subjectId: s.id, studentId: uid, period, title: str(b.title, 80), value: b.value, status: 'pending', at: t, dueAt: t + AUTO_DAYS * DAY });
      store.histAdd(id, t, 'élève', 'proposition', null, b.value, '');
      store.notify(c.teacher_id, 'Note à vérifier', `${nm(uid)} propose ${b.value}/20 en ${s.name}.`, t);
      return send(res, 201, { id, dueAt: t + AUTO_DAYS * DAY });
    }
    const bm = /^\/api\/student\/bulletin\/([\w-]{1,64})$/.exec(p);
    if (bm && m === 'GET') {
      const c = store.classById(bm[1]), period = str(new URL(req.url, 'http://x').searchParams.get('period'), 20);
      if (!c || !store.isInClass(c.id, uid) || !store.publishedAt(c.id, period)) return bad(res, 404, 'introuvable'); // jamais de bulletin non publié
      return send(res, 200, bulletin(c, uid, period));
    }
    if (p === '/api/student/parent-code' && m === 'POST') {
      const c = code(8), exp = now() + 7 * DAY; store.newLinkCode(uid, c, exp); return send(res, 200, { code: c, expiresAt: exp });
    }
    return bad(res, 404, 'introuvable');
  }

  // ======================= PARENT =======================
  async function parent(req, res, p, m, me) {
    sweep();
    const uid = me.id;
    if (p === '/api/parent/link' && m === 'POST') {
      const wait = store.thr('p:' + uid); if (wait && wait.locked_until > now()) return bad(res, 429, 'trop_de_tentatives');
      const sid = store.consumeLinkCode(str((await readBody(req, 1e3)).code, 12), now());
      if (!sid) { // limite les essais au hasard sur les codes
        const t = now(), r = store.thr('p:' + uid), f = r && t - r.first_at < 3600e3 ? r.fails + 1 : 1;
        store.thrSet('p:' + uid, f, r && f > 1 ? r.first_at : t, f >= 8 ? t + 3600e3 : 0); return bad(res, 404, 'code_invalide');
      }
      store.thrDel('p:' + uid); store.linkParent(uid, sid, now()); store.notify(sid, 'Parent associé', 'Un parent a été associé à ton compte.', now());
      return send(res, 200, { ok: true });
    }
    if (p === '/api/parent/children' && m === 'GET') return send(res, 200, { children: store.childrenOf(uid).map(sid => ({ id: sid, name: nm(sid), classes: store.classesOfStudent(sid).map(c => ({ id: c.id, name: c.name })) })) });
    const cm = /^\/api\/parent\/children\/([\w-]{1,64})(?:\/bulletin\/([\w-]{1,64}))?$/.exec(p);
    if (cm) {
      if (!store.isLinked(uid, cm[1])) return bad(res, 404, 'introuvable'); // un parent ne voit QUE ses enfants associés
      if (!cm[2] && m === 'GET') return send(res, 200, { id: cm[1], name: nm(cm[1]), ...learnerView(cm[1]) });
      if (!cm[2] && m === 'DELETE') { store.unlinkParent(uid, cm[1]); return send(res, 200, { ok: true }); }
      if (cm[2] && m === 'GET') {
        const c = store.classById(cm[2]), period = str(new URL(req.url, 'http://x').searchParams.get('period'), 20);
        if (!c || !store.isInClass(c.id, cm[1]) || !store.publishedAt(c.id, period)) return bad(res, 404, 'introuvable');
        return send(res, 200, bulletin(c, cm[1], period));
      }
    }
    return bad(res, 404, 'introuvable');
  }

  // ======================= ADMINISTRATEUR D'ÉTABLISSEMENT (admin secondaire) =======================
  // Il voit les membres et des compteurs de son établissement. Jamais les notes ni les documents des apprenants.
  async function school(req, res, p, m, me) {
    const est = me.establishment_id && store.estById(me.establishment_id); if (!est) return bad(res, 403, 'aucun_etablissement');
    if (p === '/api/school/overview' && m === 'GET') {
      const members = store.estMembers(est.id);
      const count = r => members.filter(x => x.role === r).length;
      return send(res, 200, { establishment: { id: est.id, name: est.name, code: est.code }, counts: { enseignants: count('enseignant'), eleves: count('eleve'), etudiants: count('etudiant') }, classes: store.classesOfEst(est.id).map(c => ({ id: c.id, name: c.name, level: c.level, teacher: nm(c.teacher_id), students: c.students })) });
    }
    if (p === '/api/school/members' && m === 'GET') return send(res, 200, { members: store.estMembers(est.id).filter(x => x.id !== me.id).map(x => ({ id: x.id, name: x.name_enc ? store.nameOf(x) : '', email: store.emailOf(x), role: x.role, blocked: !!x.blocked })) });
    const dm = /^\/api\/school\/members\/([\w-]{1,64})$/.exec(p);
    if (dm && m === 'DELETE') { // retire du seul établissement (le compte, lui, reste)
      const u = store.userById(dm[1]); if (!u || u.establishment_id !== est.id || u.role === 'admin_secondaire') return bad(res, 404, 'introuvable');
      store.setEstablishment(u.id, null); return send(res, 200, { ok: true });
    }
    if (p === '/api/school/announcements' && m === 'POST') {
      const b = await readBody(req, 5e3), title = str(b.title, 100), body = str(b.body, 1000); if (!title || !body) return bad(res, 400, 'donnees_invalides');
      store.addAnnouncement({ id: crypto.randomUUID(), estId: est.id, authorId: me.id, title, body, now: now() });
      for (const x of store.estMembers(est.id)) if (x.id !== me.id) { store.notify(x.id, `Annonce de l'établissement : ${title}`, body, now()); if (['eleve', 'etudiant'].includes(x.role)) for (const pid of store.parentsOf(x.id)) store.notify(pid, `Annonce de l'établissement : ${title}`, body, now()); }
      return send(res, 201, { ok: true });
    }
    if (p === '/api/school/announcements' && m === 'GET') return send(res, 200, { announcements: store.annsOfEst(est.id).map(a => ({ id: a.id, title: a.title, body: a.body, at: a.created_at })) });
    return bad(res, 404, 'introuvable');
  }

  // ======================= COMPTE : profil, établissement, notifications =======================
  async function account(req, res, p, m, me) {
    if (p === '/api/account/join-establishment' && m === 'POST') {
      if (!['eleve', 'etudiant', 'enseignant'].includes(me.role)) return bad(res, 403, 'acces_refuse');
      const est = store.estByCode(str((await readBody(req, 1e3)).code, 20)); if (!est) return bad(res, 404, 'code_invalide');
      store.setEstablishment(me.id, est.id); return send(res, 200, { ok: true, name: est.name });
    }
    if (p === '/api/account/profile' && m === 'PUT') {
      const b = await readBody(req, 5e3), name = str(b.name, 80); if (!name) return bad(res, 400, 'nom_requis');
      let profile = me.profile ? JSON.parse(me.profile) : {};
      if (b.profile) { const r = cleanProfile(me.role, b.profile); if (r.error) return bad(res, 400, r.error); profile = r.profile; }
      store.setProfile(me.id, name, profile); return send(res, 200, { ok: true });
    }
    if (p === '/api/notifications' && m === 'GET') return send(res, 200, { unread: store.unreadCount(me.id), notifications: store.notifsOf(me.id).map(n => ({ id: n.id, title: n.title, body: n.body, at: n.created_at, read: !!n.read })) });
    if (p === '/api/notifications/read' && m === 'POST') { store.readNotifs(me.id); return send(res, 200, { ok: true }); }
    return null;
  }

  // ======================= ADMINISTRATION GÉNÉRALE : établissements, abonnements, paiements =======================
  async function adminExtra(req, res, p, m, adminEmail, uid) {
    if (p === '/api/admin/establishments' && m === 'GET') return send(res, 200, { establishments: store.listEsts().map(e => ({ id: e.id, name: e.name, code: e.code, members: e.members, createdAt: e.created_at, admins: store.estSchoolAdmins(e.id).map(a => store.emailOf(a)) })) });
    if (p === '/api/admin/establishments' && m === 'POST') {
      const name = str((await readBody(req, 2e3)).name, 80); if (!name) return bad(res, 400, 'nom_requis');
      const id = crypto.randomUUID(), c = code(6); store.createEst(id, name, c, now()); store.logAdd(now(), adminEmail, 'etablissement_cree', name);
      return send(res, 201, { id, code: c });
    }
    if (p === '/api/admin/school-admins' && m === 'POST') { // crée un compte administrateur d'établissement avec mot de passe provisoire
      const b = await readBody(req, 5e3), email = str(b.email, 254).toLowerCase(), est = store.estById(String(b.establishmentId));
      if (!EMAIL.test(email) || !est) return bad(res, 400, 'donnees_invalides');
      const errs = sec.checkPassword(b.password, email); if (errs.length) return bad(res, 400, 'mot_de_passe_refuse', { raisons: errs });
      if (store.userByEmail(email)) return bad(res, 409, 'email_deja_utilise');
      store.createUser({ id: crypto.randomUUID(), email, pwHash: await sec.hashPassword(b.password, pepper), now: now(), role: 'admin_secondaire', name: str(b.name, 80), establishmentId: est.id, mustChange: true });
      store.logAdd(now(), adminEmail, 'admin_etablissement_cree', `${email} → ${est.name}`); return send(res, 201, { ok: true });
    }
    if (p === '/api/admin/billing' && m === 'GET') { store.expirePayments(now()); return send(res, 200, { stats: store.billingStats(now()), prices: billing.PRICES, mode: billing.mode(), providers: billing.providerList(), payments: store.adminPayments(100).map(x => ({ id: x.id, email: (() => { const u = store.userById(x.user_id); return u ? store.emailOf(u) : '—'; })(), plan: x.plan, amount: x.amount, provider: x.provider, status: x.status, ref: x.provider_ref, createdAt: x.created_at, confirmedAt: x.confirmed_at })), log: store.subLogList(60) }); }
    const ex = /^\/api\/admin\/users\/([\w-]{1,64})\/extend$/.exec(p);
    if (ex && m === 'POST') { // geste commercial : ce n'est PAS un paiement, il est journalisé comme tel
      const row = store.userById(ex[1]); if (!row || !billing.PAID_ROLES.has(row.role)) return bad(res, 404, 'introuvable');
      const days = Number((await readBody(req, 1e3)).days); if (!Number.isInteger(days) || days < 1 || days > 365) return bad(res, 400, 'duree_invalide');
      store.setPaidUntil(row.id, billing.nextEnd(row, now(), days)); store.subLogAdd(now(), row.id, 'prolongation_offerte', `${days} jours par ${adminEmail}`);
      store.logAdd(now(), adminEmail, 'prolongation_offerte', `${store.emailOf(row)} +${days} j`); store.notify(row.id, 'Accès prolongé', `Ton accès a été prolongé de ${days} jours.`, now());
      return send(res, 200, { ok: true });
    }
    return undefined;
  }

  return { teacher, student, parent, school, account, adminExtra, sweep };
};

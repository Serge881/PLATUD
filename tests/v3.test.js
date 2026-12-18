// Tests de la logique de la version 3.0 : devoirs, conflits d'horaires, quiz, minuteur.
const test = require('node:test'), assert = require('node:assert/strict');
const L = require('../js/logic.js');

test('état d\'un devoir', () => {
  const t = '2026-12-09';
  assert.equal(L.hwState({ done: true, due: '2020-01-01' }, t), 'fait');
  assert.equal(L.hwState({ due: '2026-12-08' }, t), 'retard');
  assert.equal(L.hwState({ due: '2026-12-09' }, t), 'urgent');
  assert.equal(L.hwState({ due: '2026-12-11' }, t), 'urgent');
  assert.equal(L.hwState({ due: '2026-12-12' }, t), 'a faire');
  assert.equal(L.hwState({ due: '2026-12-20', status: 'en cours' }, t), 'en cours');
  assert.equal(L.hwState({ due: '' }, t), 'a faire');
});

test('différence de jours à travers un changement de mois et d\'année', () => {
  assert.equal(L.dayDiff('2026-12-30', '2027-01-02'), 3);
  assert.equal(L.dayDiff('2026-03-01', '2026-02-28'), -1);
});

test('tri des devoirs', () => {
  const l = [{ id: 1, subject: 'B', due: '2026-12-20', prio: 'basse' }, { id: 2, subject: 'A', due: '', prio: 'haute' }, { id: 3, subject: 'C', due: '2026-12-10', prio: 'normale' }];
  assert.deepEqual(L.hwSort(l, 'echeance').map(h => h.id), [3, 1, 2]);
  assert.deepEqual(L.hwSort(l, 'priorite').map(h => h.id), [2, 3, 1]);
  assert.deepEqual(L.hwSort(l, 'matiere').map(h => h.id), [2, 1, 3]);
  assert.equal(l[0].id, 1, 'la liste d\'origine n\'est pas modifiée');
});

test('chevauchements d\'horaires', () => {
  const o = L.overlaps([
    { id: 'a', start: '08:00', end: '10:00' }, { id: 'b', start: '09:30', end: '11:00' },
    { id: 'c', start: '10:00', end: '12:00' }, { id: 'd', start: '13:00' }, { id: 'e', start: '14:00', end: '13:00' }
  ]);
  assert.deepEqual(o.map(p => p.map(x => x.id).join('')), ['ab', 'bc']);
  assert.deepEqual(L.overlaps([]), []);
});

test('réponses courtes : accents, casse, variantes, nombres', () => {
  assert.ok(L.shortOk('  YAMOUSSOUKRO ', 'Yamoussoukro|Abidjan'));
  assert.ok(L.shortOk('Élève', 'eleve'));
  assert.ok(L.shortOk('3,5', '3.5'));
  assert.ok(L.shortOk('abidjan', 'Yamoussoukro|Abidjan'));
  assert.ok(!L.shortOk('', 'x'));
  assert.ok(!L.shortOk('abidjan ville', 'abidjan'));
  assert.ok(!L.shortOk('4', '5'));
});

test('correction d\'un quiz', () => {
  const q = { questions: [{ type: 'qcm', q: 'a', options: ['x', 'y'], ans: 1 }, { type: 'court', q: 'b', ans: 'oui' }, { type: 'carte', q: 'c', ans: 'd' }, { type: 'qcm', q: 'e', options: ['x', 'y'], ans: 0 }] };
  const g = L.gradeQuiz(q, [1, 'Oui', true]);
  assert.equal(g.score, 3);
  assert.equal(g.total, 4);
  assert.equal(g.res[3].ok, false, 'une question sans réponse est fausse');
  assert.equal(L.pct(3, 4), 75);
  assert.equal(L.pct(0, 0), 0);
});

test('import de quiz : nettoyage et refus', () => {
  assert.equal(L.cleanQuiz(null), null);
  assert.equal(L.cleanQuiz({ questions: [] }), null);
  assert.equal(L.cleanQuiz({ questions: [{ type: 'qcm', q: 'x', options: ['a'], ans: 0 }] }), null, 'un QCM a au moins deux choix');
  assert.equal(L.cleanQuiz({ questions: [{ type: 'qcm', q: 'x', options: ['a', 'b'], ans: 2 }] }), null, 'bonne réponse hors liste');
  assert.equal(L.cleanQuiz({ questions: [{ type: 'script', q: 'x', ans: 'y' }] }), null);
  const c = L.cleanQuiz({ title: 'T'.repeat(500), limit: 9999, questions: [{ type: 'court', q: 'q', ans: 'r', extra: '<script>' }, { type: 'qcm', q: 'x', options: ['a', 'b'], ans: 1 }, 42] });
  assert.equal(c.title.length, 120);
  assert.equal(c.limit, 0);
  assert.equal(c.questions.length, 2);
  assert.equal(c.questions[0].extra, undefined);
  const gros = L.cleanQuiz({ questions: Array.from({ length: 500 }, () => ({ type: 'court', q: 'q', ans: 'r' })) });
  assert.equal(gros.questions.length, 200);
});

test('minuteur : enchaînement des phases', () => {
  const c = { work: 25, short: 5, long: 15, every: 3 };
  let p = L.nextPhase('work', 0, c); assert.deepEqual(p, { phase: 'short', done: 1, min: 5 });
  p = L.nextPhase(p.phase, p.done, c); assert.equal(p.phase, 'work');
  p = L.nextPhase('work', 2, c); assert.deepEqual(p, { phase: 'long', done: 3, min: 15 });
  p = L.nextPhase('long', 3, c); assert.deepEqual(p, { phase: 'work', done: 0, min: 25 });
});

test('réglages du minuteur : valeurs hors limites remplacées', () => {
  assert.deepEqual(L.cleanTimer(null), { work: 25, short: 5, long: 15, every: 4, sound: true });
  const c = L.cleanTimer({ work: 0, short: 'abc', long: 9999, every: 1, sound: false });
  assert.equal(c.work, 25); assert.equal(c.short, 5); assert.equal(c.long, 15); assert.equal(c.every, 4); assert.equal(c.sound, false);
  assert.equal(L.cleanTimer({ work: 50.4 }).work, 50);
});

test('minutes par jour sur 7 jours', () => {
  const d = L.lastDays([{ date: '2026-12-09', minutes: 25 }, { date: '2026-12-09', minutes: 25 }, { date: '2026-12-03', minutes: 10 }, { date: '2026-12-01', minutes: 99 }], '2026-12-09', 7);
  assert.equal(d.length, 7);
  assert.equal(d[0].date, '2026-12-03'); assert.equal(d[0].min, 10);
  assert.equal(d[6].min, 50);
  assert.equal(d.reduce((t, x) => t + x.min, 0), 60, 'le 1er décembre est hors de la fenêtre');
});

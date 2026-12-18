'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const L = require('../js/logic.js');
const PARCOURS = { general: { periodes: ['T1', 'T2', 'T3', 'Année'] }, sup: { periodes: ['Semestre 1', 'Semestre 2', 'Session 2', 'Année'] } };
const near = (a, b, m) => assert.ok(Math.abs(a - b) < 1e-9, `${m || ''} attendu ${b}, obtenu ${a}`);
const g = (subjectId, period, note, sur = 20, coef = 1) => ({ subjectId, period, note, sur, coef });

test('moyenne pondérée d\'une matière : exemple calculé à la main', () => {
  // (12×1 + 15×2 + 8×1) ÷ 4 = 12,5
  near(L.wavg([g('m', 'T1', 12), g('m', 'T1', 15, 20, 2), g('m', 'T1', 8)]), 12.5);
});
test('barèmes différents ramenés sur 20', () => {
  near(L.wavg([g('m', 'T1', 7, 10), g('m', 'T1', 15, 20)]), (14 + 15) / 2);
  near(L.wavg([g('m', 'T1', 3, 5, 2), g('m', 'T1', 40, 100, 1)]), (12 * 2 + 8) / 3);
});
test('notes absentes ou invalides ignorées, aucune note = null', () => {
  assert.equal(L.wavg([]), null); assert.equal(L.wavg(undefined), null);
  near(L.wavg([g('m', 'T1', 10), g('m', 'T1', NaN), g('m', 'T1', 5, 0), g('m', 'T1', 5, 20, 0), g('m', 'T1', -1)]), 10);
});
test('moyenne générale : coefficients différents, matière non évaluée exclue', () => {
  const subs = [{ id: 'a', coef: 2 }, { id: 'b', coef: 1 }, { id: 'c', coef: 5 }]; // c : aucune note
  const k = L.calc('general', subs, [g('a', 'T1', 16), g('b', 'T1', 10)], [1, 2, 2], PARCOURS);
  near(k.gen('T1'), (16 * 2 + 10 * 1) / 3); // c ne tire pas la moyenne vers 0
  assert.equal(k.subjAvg('c', 'T1'), null); assert.equal(k.gen('T2'), null);
});
test('moyenne annuelle : (T1×1 + T2×2 + T3×2) ÷ 5', () => {
  const subs = [{ id: 'a', coef: 1 }];
  const k = L.calc('general', subs, [g('a', 'T1', 10), g('a', 'T2', 12), g('a', 'T3', 14)], [1, 2, 2], PARCOURS);
  near(k.subjAvg('a', 'Année'), 12.4); near(k.gen('Année'), 12.4);
});
test('moyenne annuelle avec un trimestre manquant : pondération renormalisée', () => {
  const k = L.calc('general', [{ id: 'a', coef: 1 }], [g('a', 'T1', 10), g('a', 'T2', 16)], [1, 2, 2], PARCOURS);
  near(k.gen('Année'), (10 * 1 + 16 * 2) / 3);
});
test('pondérations personnalisées (1,1,1)', () => {
  const k = L.calc('general', [{ id: 'a', coef: 1 }], [g('a', 'T1', 10), g('a', 'T2', 12), g('a', 'T3', 14)], [1, 1, 1], PARCOURS);
  near(k.gen('Année'), 12);
});
test('moyenne annuelle générale = pondération des moyennes générales de chaque trimestre', () => {
  const subs = [{ id: 'a', coef: 3 }, { id: 'b', coef: 1 }];
  const gr = [g('a', 'T1', 10), g('b', 'T1', 18), g('a', 'T2', 14), g('b', 'T2', 6), g('a', 'T3', 12), g('b', 'T3', 12)];
  const k = L.calc('general', subs, gr, [1, 2, 2], PARCOURS);
  const t1 = (10 * 3 + 18) / 4, t2 = (14 * 3 + 6) / 4, t3 = 12;
  near(k.gen('T1'), t1); near(k.gen('T2'), t2); near(k.gen('T3'), t3); near(k.gen('Année'), (t1 + 2 * t2 + 2 * t3) / 5);
});
test('supérieur : deux semestres à poids égaux, session 2 séparée', () => {
  const k = L.calc('sup', [{ id: 'u', coef: 1 }], [g('u', 'Semestre 1', 10), g('u', 'Semestre 2', 14), g('u', 'Session 2', 18)], [1, 2, 2], PARCOURS);
  near(k.gen('Année'), 12); near(k.gen('Session 2'), 18);
});
test('coefficients de matière invalides (0, négatif) ignorés', () => {
  const k = L.calc('general', [{ id: 'a', coef: 0 }, { id: 'b', coef: 2 }], [g('a', 'T1', 20), g('b', 'T1', 10)], [1, 2, 2], PARCOURS);
  near(k.gen('T1'), 10);
});
test('modifier une note ou un coefficient change bien le résultat', () => {
  const gr = [g('a', 'T1', 10), g('a', 'T1', 14)], k1 = L.calc('general', [{ id: 'a', coef: 1 }], gr, [1, 2, 2], PARCOURS);
  near(k1.gen('T1'), 12); gr[1].coef = 3; near(L.calc('general', [{ id: 'a', coef: 1 }], gr, [1, 2, 2], PARCOURS).gen('T1'), 13);
});
test('objectif de moyenne : note à obtenir au prochain devoir', () => {
  near(L.needed([g('a', 'T1', 10), g('a', 'T1', 12)], 14), 14 * 3 - 22); // 20
  assert.ok(L.needed([g('a', 'T1', 18)], 14) < 14);
  near(L.needed([], 14), 14);
});

test('répétition espacée : progression, difficulté et oubli', () => {
  const t = '2026-01-10';
  let c = {}; c = { ...c, ...L.sched(c, 2, t) }; assert.equal(c.interval, 1); assert.equal(c.due, '2026-01-11');
  c = { ...c, ...L.sched(c, 2, '2026-01-11') }; assert.equal(c.interval, 3); assert.equal(c.due, '2026-01-14');
  c = { ...c, ...L.sched(c, 2, '2026-01-14') }; assert.equal(c.interval, Math.round(3 * 2.5)); // 8
  const hard = L.sched(c, 1, '2026-01-22'); assert.ok(hard.interval >= 1 && hard.ease < c.ease);
  const easy = L.sched(c, 3, '2026-01-22'); assert.ok(easy.interval > L.sched(c, 2, '2026-01-22').interval && easy.ease > c.ease);
  const lapse = L.sched(c, 0, '2026-01-22'); assert.equal(lapse.interval, 0); assert.equal(lapse.reps, 0); assert.equal(lapse.lapses, 1); assert.equal(lapse.due, '2026-01-22');
  let e = { ease: 1.3 }; e = { ...e, ...L.sched(e, 0, t) }; assert.ok(e.ease >= 1.3, 'facilité plancher');
});
test('explication des dates proposées', () => {
  assert.equal(L.explain(0), 'à revoir aujourd\'hui'); assert.equal(L.explain(1), 'demain'); assert.equal(L.explain(8), 'dans 8 jours');
});

test('génération assistée : analyse des cartes proposées, rien d\'inventé', () => {
  const c = L.parseCards('Voici des cartes :\n1. Q: Capitale de la Côte d\'Ivoire ? | R: Yamoussoukro\n- Définition de x² | le carré de x\n* ligne sans séparateur\n\n| réponse seule');
  assert.equal(c.length, 2); assert.equal(c[0].back, 'Yamoussoukro'); assert.equal(c[1].front, 'Définition de x²');
  assert.deepEqual(L.parseCards(''), []); assert.equal(L.parseCards('a|b\n'.repeat(50)).length, 20, 'plafond de 20 cartes');
});

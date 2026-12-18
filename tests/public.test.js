'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { check } = require('../scripts/check-public.js');
const cfg = (L, extra = '') => `window.PLATUD_API='';window.PLATUD_LEGAL=${JSON.stringify(L)};${extra}`;
const full = { nom: 'A', adresse: 'B', email: 'c@d.ci', directeur: 'E', hebergeur: 'F', titulaireDroits: 'G', photosRights: true, reviewed: true };

test('configuration vide : tous les points bloquants sont signalés', () => {
  const r = check(cfg({}));
  assert.ok(r.block.length >= 8); assert.ok(r.block.some(x => /juriste/.test(x))); assert.ok(r.block.some(x => /Photos/.test(x)));
});
test('configuration complète : rien de bloquant', () => assert.deepEqual(check(cfg(full)).block, []));
test('photos désactivées : plus besoin de prouver les droits', () => {
  const r = check(cfg({ ...full, photosRights: false }, 'window.PLATUD_PHOTOS=false;')); assert.deepEqual(r.block, []);
  assert.ok(check(cfg({ ...full, photosRights: false })).block.some(x => /Photos/.test(x)));
});
test('textes non relus : bloquant', () => assert.ok(check(cfg({ ...full, reviewed: false })).block.some(x => /relus/.test(x))));
test('le projet livré contient bien les fichiers de publication', () => {
  const r = check(cfg(full), require('path').resolve(__dirname, '..')); assert.deepEqual(r.block, []);
});

'use strict';
// Profils (rôles) de Platud et validation des informations d'inscription.
// Les niveaux sont ceux de l'ancienne version (6e → Terminale avec séries, technique G1/G2 sur 3 ans, BTS) ; chaque profil ne voit que les siens.
const SELF_ROLES = ['eleve', 'etudiant', 'enseignant', 'parent']; // rôles qu'on peut choisir soi-même à l'inscription
const ALL_ROLES = [...SELF_ROLES, 'admin_secondaire', 'admin_general'];
const HOME = { eleve: '/index.html', etudiant: '/index.html', enseignant: '/enseignant.html', parent: '/parent.html', admin_secondaire: '/ecole.html', admin_general: '/admin.html' };
const SER = { Seconde: ['A', 'C'], Première: ['A1', 'A2', 'C', 'D'], Terminale: ['A1', 'A2', 'C', 'D', 'E'] };
const LEVELS = {
  general: ['6e', '5e', '4e', '3e', 'Seconde', 'Première', 'Terminale'],
  tech: ['G1', 'G2'].flatMap(g => ['1re', '2e', '3e'].map(y => `${g} ${y} année`)),
  sup: ['BTS 1', 'BTS 2']
};
const LEARNER_PARCOURS = { eleve: ['general', 'tech'], etudiant: ['sup'] };
const str = (v, n) => (typeof v === 'string' ? v.trim().slice(0, n) : '');

/** Retourne { profile } ou { error }. */
function cleanProfile(role, p) {
  p = p && typeof p === 'object' ? p : {};
  if (role === 'eleve' || role === 'etudiant') {
    const par = str(p.parcours, 10), niv = str(p.niveau, 30);
    if (!LEARNER_PARCOURS[role].includes(par)) return { error: 'parcours_invalide' };
    if (!LEVELS[par].includes(niv)) return { error: 'niveau_invalide' };
    const out = { parcours: par, niveau: niv };
    if (SER[niv] && par === 'general') { const s = str(p.serie, 4); if (!SER[niv].includes(s)) return { error: 'serie_invalide' }; out.serie = s; }
    if (par === 'sup') { const f = str(p.filiere, 80); if (!f) return { error: 'filiere_requise' }; out.filiere = f; }
    const e = str(p.etablissement, 80); if (e) out.etablissement = e;
    return { profile: out };
  }
  if (role === 'enseignant') { const d = str(p.discipline, 60), e = str(p.etablissement, 80); return { profile: { ...(d ? { discipline: d } : {}), ...(e ? { etablissement: e } : {}) } }; }
  return { profile: {} };
}
module.exports = { SELF_ROLES, ALL_ROLES, HOME, LEVELS, SER, LEARNER_PARCOURS, cleanProfile, str };

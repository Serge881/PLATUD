# Audit initial (état du dépôt avant la refonte)

Source : dépôt `Serge881/educi` (1 commit) et site `serge881.github.io/educi/`. Le site publié sert la même page que le code livré.

## Ce qui fonctionnait
- Les 13 écrans principaux, la navigation, les 4 parcours, les matières, notes, moyennes pondérées, bulletin imprimable, planning, devoirs, annales, documents, années archivées, thèmes, PWA de base.
- 52 vérifications automatisées dans un navigateur réel (voir `docs/TESTS.md`).

## Ce qui fonctionnait partiellement
- Sauvegarde : export/import par fichier sans validation, sans les fichiers joints fiables.
- Assistant IA : fonction serveur isolée, limite d'usage seulement en mémoire.
- Accessibilité : navigation clavier partielle, libellés non associés, boutons-icônes sans nom.

## Ce qui était défectueux ou manquant
- **Aucun compte** : pages d'inscription/connexion informatives seulement (aucune sécurité à vérifier, mais promesse « sauvegarde cloud » non tenue).
- **Faille XSS** : le titre des fenêtres de formulaire n'était pas échappé (nom d'un fichier importé injecté dans le HTML). Corrigée.
- **Import non validé** : un fichier JSON arbitraire pouvait remplacer les données. Corrigé (validation de structure, taille, clés dangereuses).
- Polices Google chargées sans consentement. Corrigé (consentement, refus par défaut).
- Pas de pages légales, pas de bandeau de consentement. Ajoutés (provisoires).
- Contrastes insuffisants (texte blanc sur orange / vert clair). Corrigés pour les boutons et tuiles.
- Logique de calcul enfouie dans `index.html`, non testable. Extraite dans `js/logic.js` (15 tests).
- Aucun test dans le dépôt. Ajoutés (36 tests Node + 97 vérifications navigateur).

## Risques techniques restants
Voir `docs/LIMITES.md` (CSP avec `unsafe-inline`, bibliothèque Dexie chargée depuis un CDN sans empreinte, jeton de session dans le stockage local, etc.).

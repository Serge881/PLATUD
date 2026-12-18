# Mettre Platud en public — liste de contrôle
Rien n'est publié à votre place. Suivez ces étapes, puis lancez `npm run check-public` : il liste ce qui bloque encore (code de sortie 1 tant qu'il reste un point).

## 1. Compléter `config.js`
- `PLATUD_LEGAL` : nom, adresse, e-mail, directeur de la publication, hébergeur, titulaire des droits. Ces informations remplissent automatiquement les mentions légales et la politique de confidentialité (plus aucun champ « À COMPLÉTER »).
- `reviewed: true` **seulement après** relecture des textes par un juriste (seuil d'âge, loi applicable, formalités ARTCI, accord parental). Le bandeau « Version provisoire » disparaît alors.
- Photos : `photosRights: true` si vous avez les droits de toutes les images de `img/` (accord des personnes, y compris des mineurs). Sinon `PLATUD_PHOTOS = false` : des illustrations dessinées remplacent les photos.
- `PLATUD_API` : vide si le serveur sert aussi l'application ; sinon l'adresse du serveur.

## 2. Choisir l'hébergement (`docs/HEBERGEMENT.md`)
Site statique seul (sans comptes) ou serveur Node (comptes, sauvegarde, assistant). HTTPS obligatoire. Fichiers de publication fournis : `robots.txt`, `404.html`, `manifest.json`, icônes, service worker.

## 3. Serveur (si comptes ou assistant)
Clé `PLATUD_MASTER_KEY` générée et **sauvegardée à part**, `PLATUD_DB` sur disque persistant, `TRUST_PROXY=1` derrière un proxy, `ALLOWED_ORIGINS` si front et serveur sont séparés, `ANTHROPIC_API_KEY` pour l'assistant. Voir `docs/CONFIGURATION.md`.

## 4. Vérifier avant d'ouvrir
`npm test`, `npm run e2e`, puis un essai sur de vrais téléphones (Android et iPhone) en ligne **et** hors connexion.

## 5. Ce que Platud ne fait pas encore
Voir `docs/LIMITES.md` (quiz et examens blancs, bibliothèque, statuts des devoirs, conflits d'horaires, chronomètre réglable, récupération de mot de passe par e-mail…). Aucun bouton factice : ces fonctions ne sont simplement pas proposées.

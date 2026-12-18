# Hébergement (vous restez maître de la mise en ligne)
Rien n'a été déployé. Trois possibilités :
**A. Site statique seul : NON SUPPORTÉ depuis la version 4** (les comptes et abonnements exigent le serveur Node). HTTPS obligatoire.
**B. Tout-en-un avec le serveur Node** (recommandé) : un hébergeur Node ≥ 22.5 avec **disque persistant** (VPS, Render, Railway…). Commande de démarrage `node server/index.js`, variables de `docs/CONFIGURATION.md`. Le serveur sert aussi l'application. Ajouter HTTPS (souvent fourni) et `TRUST_PROXY=1`.
**C. Front statique + serveur séparé** : front sur GitHub Pages, serveur ailleurs. Définir `ALLOWED_ORIGINS=https://votre-site`, et `window.PLATUD_API='https://votre-serveur'` dans `config.js`.
Assistant seul (sans comptes) : fonctions `api/assistant.js` (Vercel) ou `netlify/functions/assistant.js` (import depuis Git, variable `ANTHROPIC_API_KEY`).
Avant d'ouvrir au public : `docs/A-FAIRE-PAR-VOUS.md`.

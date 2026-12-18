# Installation
Raccourci : `demarrer.bat` / `./demarrer.sh` font les étapes 2 à 4 (voir `LISEZMOI-DEMARRER.txt`).
Prérequis : **Node.js 22.5 ou plus** (module SQLite intégré). Aucune dépendance npm à installer.
1. Récupérer le dossier du projet.
2. `node server/genkey.js` → copier la clé affichée.
3. Lancer : `PLATUD_MASTER_KEY=<clé> PLATUD_DB=./platud.db node server/index.js` (Windows PowerShell : `$env:PLATUD_MASTER_KEY="<clé>"; $env:PLATUD_DB=".\platud.db"; node server/index.js`).
4. Ouvrir http://localhost:3000.
**Garde la clé** : sans elle, les données du serveur sont définitivement illisibles.
Mode « sans serveur » : servir le dossier avec n'importe quel serveur de fichiers statiques (GitHub Pages, WAMP…). Les comptes et l'assistant sont alors indisponibles (l'application l'indique).

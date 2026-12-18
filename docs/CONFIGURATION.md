# Configuration
## Variables d'environnement du serveur
| Variable | Obligatoire | Rôle |
|---|---|---|
| `PLATUD_MASTER_KEY` | oui | 64 caractères hexadécimaux (`node server/genkey.js`). Chiffre les données et les e-mails. **À sauvegarder séparément.** |
| `PLATUD_DB` | conseillé | Chemin du fichier SQLite (sinon base en mémoire : tout est perdu à l'arrêt). |
| `PORT` | non | Port d'écoute (3000 par défaut). |
| `ALLOWED_ORIGINS` | si front et serveur séparés | Origines autorisées (CORS), séparées par des virgules. |
| `TRUST_PROXY` | derrière un proxy | `1` pour lire l'IP réelle dans `X-Forwarded-For` (sinon le blocage par IP est faussé). |
| `PLATUD_ADMIN_EMAILS` | non | Adresses e-mail d'administrateurs supplémentaires, séparées par des virgules (le compte doit exister). Voir `docs/ADMIN.md`. |
| `PLATUD_DEFAULT_ADMIN_EMAIL` + `PLATUD_DEFAULT_ADMIN_PASSWORD` | non | Compte administrateur créé au tout premier démarrage s'il n'existe aucun administrateur (le lanceur `lancer.js` a ses propres valeurs par défaut). À changer ensuite dans `/admin` > « Mon compte ». |
| `PLATUD_PEPPER` | non | Secret supplémentaire mélangé aux mots de passe avant hachage. **Ne jamais changer ensuite** (les comptes existants ne pourraient plus se connecter). |
| `ANTHROPIC_API_KEY` | pour l'assistant | Clé de l'API (jamais dans le navigateur ni dans le dépôt). |
| `ANTHROPIC_MODEL` | non | Modèle utilisé (par défaut `claude-sonnet-5-5`). |
| `DAILY_LIMIT` | non | Questions par jour et par utilisateur (40 par défaut, compteur en mémoire). |
## Côté application
`config.js` : `window.PLATUD_API = ''` (même origine). Si l'API est ailleurs : `window.PLATUD_API = 'https://api.exemple.ci'`.

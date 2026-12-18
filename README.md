# Platud — plateforme éducative (version 4.0)

*Apprendre, enseigner, accompagner et réussir ensemble.*

Plateforme web (connexion Internet obligatoire, pas de mode hors connexion) qui réunit **élèves, étudiants, enseignants, parents et administrateurs**. **Compte obligatoire**, **30 jours d'essai gratuit**, puis **abonnement mensuel** : élève 300 FCFA · étudiant 400 FCFA · enseignant 700 FCFA · parent 700 FCFA.
Sans abonnement, l'accès est suspendu (compte et données conservés) ; il revient dès que le prestataire confirme le paiement. **Aucun paiement réel n'est actif** tant qu'un prestataire n'est pas branché (`server/providers/README.md`).

## Les espaces
| Page | Pour qui | Contenu |
|---|---|---|
| `/` (`connexion.html`) | tous | connexion, création de compte et choix du profil (niveaux propres à chaque profil) |
| `/index.html` | élève, étudiant | planning, devoirs, révisions, quiz, notes personnelles (ancienne appli conservée) + classes, notes officielles, bulletins, code parent |
| `/enseignant` | enseignant | classes, matières et coefficients, notes à vérifier, bulletins, annonces |
| `/parent` | parent | enfants associés par code, notes, bulletins, corrections, annonces |
| `/ecole` | admin d'établissement | membres, classes, annonces de l'établissement |
| `/admin` | admin général | comptes, établissements, abonnements et paiements, niveaux, images, journal |
| `/abonnement` | payants | essai, paiement, historique |

## Démarrage (ordinateur)
Installer Node.js 22.5 ou plus, puis double-clic sur `demarrer.bat` (Windows) ou `./demarrer.sh`. Le **serveur Node est obligatoire** (comptes, abonnements). Voir `LISEZMOI-DEMARRER.txt`.
Hébergement : `docs/HEBERGEMENT.md`, variables : `docs/CONFIGURATION.md`.

## Tests
```bash
npm test      # serveur, administration, abonnements, espaces, calculs
```
`npm run e2e` : parcours navigateur v4 (Python + Playwright). Les anciens parcours v3 (sans compte) sont obsolètes : voir `SUIVI.md`.

## Contenu
| Dossier / fichier | Rôle |
|---|---|
| `server/` | serveur Node sans dépendance : comptes, rôles, `billing.js` (abonnements), `school.js` (enseignant/élève/parent/établissement), stockage SQLite chiffré |
| `server/providers/` | adaptateurs de paiement (à écrire) |
| `js/filigrane3d.js` | filigranes 3D animés (WebGL natif) derrière toutes les pages ; scène choisie par `data-fili` sur `<body>` |
| `index.html`, `js/` | application apprenant ; `js/gate.js` (porte d'entrée), `js/classe.js` (classes et notes officielles) |
| `connexion.html`, `abonnement.html`, `enseignant.html`, `parent.html`, `ecole.html`, `js/spaces.js`, `css/spaces.css` | pages des espaces |
| `admin.html`, `admin.js` | administration générale |
| `docs/` | `ABONNEMENT.md`, `PLAN-DE-DEVELOPPEMENT.md`, sécurité, sauvegarde, publication… |
| `SUIVI.md` | état d'avancement — **à lire pour reprendre le travail** |

> Le projet s'appelait EduCI. Le nom interne de la base locale du navigateur (`educi`) est conservé pour ne pas faire perdre leurs données aux utilisateurs.

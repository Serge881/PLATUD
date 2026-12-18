# Journal des changements

## 4.0.3 — Filigranes 3D réalistes
- Nouveau `js/filigrane3d.js` : objets scolaires en 3D (toque, livre relié, globe sur pied, atome, crayon, ampoule en verre, médaille, engrenage) derrière toutes les pages, avec lumière en haut à gauche comme le reste de l'interface, reflets, métal, verre, globe aux continents procéduraux, électrons en orbite.
- Couleurs d'origine conservées : vert Platud, orange, crème (le thème sombre éclaircit les matières).
- Chaque espace a sa composition (`data-fili` sur `<body>` : connexion, eleve, enseignant, parent, ecole, admin, abonnement). Parallaxe au défilement et à la souris, entrée en fondu.
- WebGL natif : aucune bibliothèque, aucune image, aucune requête ; compatible avec les CSP strictes (y compris l'administration).
- Sobre : 30 images/s au plus, pause onglet masqué, qualité réduite automatiquement si l'appareil peine, image fixe avec « réduire les animations » et le mode calme, masqué à l'impression.
- Sans WebGL (ou contexte perdu) : les motifs 2D de `css/filigrane.css` reviennent.
- Les cartes blanches sont légèrement translucides (thème clair) pour laisser deviner les objets.

## 4.0.2 — Administration et filigranes
- Page admin : menu à gauche (icônes dessinées, onglet actif en relief, flèches haut/bas au clavier), compte et déconnexion en bas du menu ; sur téléphone, les onglets restent en haut.
- Nouveau `css/filigrane.css` : filigranes scolaires animés derrière toutes les pages (livre, toque, crayon, atome…), états vides avec motif animé. La page admin en contient une copie intégrée (sa politique de sécurité n'autorise que les styles intégrés).
- Coupés avec « réduire les animations » et le mode calme.
- Correction : quand deux affichages de page se chevauchaient au démarrage, le plus lent pouvait écraser le plus récent (on revenait à l'accueil). Seule la dernière demande s'affiche maintenant.

## 4.0.1 — Interface vivante
- En-tête de l'appli : logo et titre alignés à gauche, en-tête collant qui se resserre au défilement.
- Nouveau `css/vivant.css` (remplace le rendu plat) : surfaces avec relief, boutons « touche » qui s'enfoncent, dock de navigation surélevé, entrée des blocs en perspective, reflet sur l'en-tête.
- Nouveau `js/vivant.js` : inclinaison douce des cartes et tuiles au survol (souris uniquement), coupée avec « réduire les animations » et le mode calme.
- Pages connexion, enseignant, parent, abonnement : même langage visuel (`css/spaces.css`).
- Plus aucun emoji dans l'interface : icônes dessinées (`Platud.icon`).
- Corrections : mot « null » affiché sur l'accueil enseignant ; cartes coupées en deux sur grand écran.

## 4.0 — Plateforme éducative par abonnement
Effets visuels (inspirés de deux vidéos fournies, aux couleurs de Platud, sans leur design) : page connexion/inscription à **double volet coulissant** (un panneau vert glisse d'un côté à l'autre ; sur téléphone, les deux formulaires glissent) avec sortie en fondu après connexion ; **entrée en cascade** des cartes et chiffres des tableaux de bord. Désactivés si l'appareil demande « réduire les animations ».
Changé
- **Compte obligatoire pour tous** ; le mode « sans compte » est supprimé. L'application apprenant redirige vers la connexion si aucun compte valide.
- Écran de choix de niveau : chaque profil ne voit que ses niveaux (élève : général et technique ; étudiant : BTS). Le niveau est choisi à l'inscription.
- Administrateur par défaut : mot de passe aléatoire affiché une seule fois (plus de mot de passe fixe dans le code).
- Textes légaux (CGU, confidentialité) adaptés au compte obligatoire et à l'abonnement (à faire relire).
Ajouté
- Rôles et pages : `connexion.html`, `abonnement.html`, `enseignant.html`, `parent.html`, `ecole.html` (admin d'établissement), `admin.html` (admin général, nouveaux onglets Abonnements et Établissements), application apprenant `index.html` (+ `js/classe.js`).
- Essai de 30 jours, abonnements, renouvellements, expirations, paiements (`server/billing.js`, `docs/ABONNEMENT.md`).
- Établissements, classes, matières/coefficients, propositions de notes avec validation à 7 jours et historique, bulletins, annonces, parents, notifications (`server/school.js`, `server/school-store.js`).
- 21 nouveaux tests (`abonnement.test.js`, `espaces.test.js`).
Supprimé (mode hors connexion, décision du propriétaire) : `js/offline.js`, `scripts/precache.js`, cache du service worker (`sw.js` nettoie désormais les anciens appareils). Internet est obligatoire.
Supprimé (justifié par la décision « plus de mode gratuit sans compte »)
- `api/assistant.js`, `netlify/`, `netlify.toml` : ils servaient l'assistant IA sans compte ni abonnement, ce qui contournait le paiement. Le déploiement « site statique seul » n'est plus possible : le serveur Node est obligatoire.

## 3.1 (non publiée)
Ajouté
- Page d'administration `/admin` (`admin.html`, `admin.js`) : chiffres clés, liste et recherche des comptes, déconnexion d'un compte de tous ses appareils, suppression d'un compte avec confirmation, blocages de connexion et déblocage, journal des actions.
- Variable `PLATUD_ADMIN_EMAILS`, routes `/api/admin/*` et champ `admin` dans `/api/auth/me`.
- Table `admin_log` (créée automatiquement au démarrage, journal chiffré). 8 tests dans `server/tests/admin.test.js`.

- Administrateur par défaut et « Mon compte » : au premier démarrage, `lancer.js` crée un compte administrateur (adresse et mot de passe par défaut, affichés une seule fois). La page `/admin` a un bouton **Mon compte** (fenêtre) pour changer l'adresse e-mail et le mot de passe ; bandeau d'alerte et fenêtre automatique tant que le mot de passe par défaut n'est pas changé.
  - Route `POST /api/admin/credentials` : mot de passe actuel exigé, essais limités, mêmes règles de mot de passe que les élèves, autres appareils déconnectés, action au journal. `GET /api/auth/me` renvoie aussi `mustChange`.
  - Le droit d'administrateur est maintenant attaché au compte (colonne `users.is_admin`, ajoutée automatiquement aux bases existantes) ; une ancienne adresse d'administrateur perd tout droit (table `retired_admin`).
  - Hébergement : `server/index.js` ne crée un compte initial que si `PLATUD_DEFAULT_ADMIN_EMAIL` et `PLATUD_DEFAULT_ADMIN_PASSWORD` sont définies (aucun mot de passe par défaut dans le code). 12 tests dans `server/tests/admin-compte.test.js` et un parcours navigateur `tests/e2e/admin.py`.
- Lanceur `lancer.js` + `demarrer.bat` / `demarrer.sh` : un double-clic démarre le serveur (appli + admin), crée la clé et la base dans `donnees/` et ouvre les deux pages (plus de question à l'écran : le compte administrateur par défaut est créé automatiquement). Guide : `LISEZMOI-DEMARRER.txt`.

Modifié
- `sw.js` : la page admin n'est jamais mise en cache. `robots.txt` : `/admin` non indexé.

## 3.0
Ajouté
- Quiz : création de questions (QCM, réponse courte, carte), entraînement, examen blanc chronométré, correction détaillée, historique, quiz à partir des cartes mémoire, import et export d'un quiz en fichier.
- Devoirs : priorité, avancement, onglet « Urgents », tri, modification, document joint.
- Planning : alerte sur les horaires qui se chevauchent (cours et événements avec durée).
- Chronomètre : durées réglables, pause longue, son, historique des séances, lien avec une matière ou un devoir.
- Bibliothèque : recherche, filtres par type et matière, favoris, étiquettes, source et droits.
- Tableau de bord : devoirs prioritaires, objectifs, graphique des 7 jours, activité récente.
- Matières : couleur, icône, objectif de moyenne, note à viser au prochain devoir.

Modifié
- Base locale : version 7 (tables `quizzes`, `tries`, `focus`). Les données existantes sont conservées.
- Les trois nouvelles tables sont sauvegardées avec le compte (`js/account.js`, `server/store.js`).
- Renommer une matière met à jour ses devoirs, documents et cartes.
- Le cache hors connexion passe en `platud-v3`.

## 2.x
Hors connexion complet, navigation avec pile, enseignement technique G1 et G2, préparation à la mise en public.

## 1.0
Première version : notes, planning, révisions, documents.

# Page d'administration

Une page pour **voir les comptes, débloquer quelqu'un, supprimer un compte** sans toucher à la base de données.
Elle fonctionne uniquement avec le serveur (`server/`), pas avec un site statique seul ni avec les fonctions Vercel / Netlify « assistant seul ».

## Mettre en route
**Sur votre ordinateur** : double-clic sur `demarrer.bat` (voir `LISEZMOI-DEMARRER.txt`). Au premier démarrage, un **compte administrateur par défaut** est créé et affiché dans la fenêtre noire :

| | Valeur par défaut |
|---|---|
| Adresse e-mail | `admin@platud.ci` |
| Mot de passe | aléatoire, affiché une seule fois au premier démarrage |

Ouvrez `/admin`, connectez-vous, puis changez les deux avec **Mon compte** (voir plus bas). Tant que le mot de passe par défaut n'est pas changé, la page affiche un bandeau d'alerte et ouvre la fenêtre toute seule. Pour partir d'autres valeurs : variables `PLATUD_DEFAULT_ADMIN_EMAIL` et `PLATUD_DEFAULT_ADMIN_PASSWORD` au tout premier démarrage.

Le compte par défaut n'est créé **qu'une seule fois**, et seulement s'il n'existe aucun administrateur : si vous changez l'adresse, il ne revient pas au redémarrage.

**Sur un hébergeur** (aucun mot de passe par défaut dans le code) : soit définissez `PLATUD_DEFAULT_ADMIN_EMAIL` et `PLATUD_DEFAULT_ADMIN_PASSWORD` pour le premier démarrage (puis changez-les aussitôt dans `/admin`), soit procédez comme ci-dessous.

**Ancienne méthode, toujours possible** (compte que vous créez vous-même) :
1. Créez d'abord votre compte normalement dans Platud (l'administrateur est un compte comme les autres).
2. Démarrez le serveur en indiquant votre adresse e-mail dans `PLATUD_ADMIN_EMAILS` :
   ```bash
   PLATUD_MASTER_KEY=<la clé> PLATUD_DB=./platud.db PLATUD_ADMIN_EMAILS=vous@exemple.ci node server/index.js
   ```
   Plusieurs administrateurs : séparez les adresses par des virgules. Variable vide ou absente : la page reste **fermée** pour tout le monde.
3. Ouvrez `http://localhost:3000/admin` et connectez-vous avec cette adresse et votre mot de passe.

## Changer son adresse et son mot de passe (« Mon compte »)
Bouton **Mon compte** en haut de la page : une fenêtre permet de changer l'adresse e-mail, le mot de passe, ou les deux. Laissez vide ce que vous ne changez pas.
- Le **mot de passe actuel est toujours demandé** pour valider (une session laissée ouverte ne suffit pas à prendre le compte). Les essais ratés sont limités comme à la connexion (5 échecs : 15 minutes de blocage).
- Le nouveau mot de passe suit les mêmes règles que pour les élèves : 10 caractères au minimum, pas un mot de passe courant, pas votre adresse. Il doit être différent de l'ancien.
- Après le changement, **les autres appareils** connectés à ce compte sont déconnectés ; celui que vous utilisez reste connecté. Utilisez les nouveaux identifiants à la prochaine connexion.
- L'action est inscrite dans le journal (sans aucun mot de passe).
- Le droit d'administrateur est attaché au **compte**, pas à l'adresse : changer d'adresse ne le fait pas perdre. L'ancienne adresse n'a plus aucun droit, même si elle figure encore dans `PLATUD_ADMIN_EMAILS`.
- Cette fenêtre ne change que **votre** compte. Le mot de passe d'un élève ne peut toujours pas être réinitialisé ici.

## Mot de passe oublié
Double-cliquez sur `reinitialiser-mot-de-passe.bat` (Windows) ou lancez `./reinitialiser-mot-de-passe.sh` (Mac/Linux), ou tapez `node lancer.js --reset-admin`. Un nouveau mot de passe aléatoire est généré et affiché, l'adresse et **toutes les données des élèves restent intactes**. Reconnectez-vous sur `/admin` et changez-le tout de suite avec « Mon compte ». Il faut être sur l'ordinateur qui contient le dossier `donnees/` : c'est ce qui prouve que vous êtes le propriétaire.

## Ce que la page permet
| Section | Contenu |
|---|---|
| Mon compte | Changer son adresse e-mail et son mot de passe d'administrateur |
| Chiffres | Comptes, mineurs, nouveaux en 7 jours, appareils connectés, enregistrements chiffrés, blocages en cours |
| Comptes | Recherche par adresse ; **Déconnecter** (ferme toutes les sessions du compte, ses données restent) ; **Supprimer** (efface le compte et ses données, définitif) |
| Blocages | Adresses IP et comptes bloqués après trop d'échecs ; bouton **Débloquer** |
| Journal | Les 100 dernières actions d'administration (qui, quoi, quand) |

## Ce que l'administrateur ne voit pas
Les notes, devoirs, documents, cartes et quiz des élèves. Ils sont chiffrés avec une clé propre à chaque élève et aucune route d'administration ne les renvoie (test dans `server/tests/admin.test.js`). Les adresses e-mail, elles, sont visibles : c'est nécessaire pour aider un élève. Mentionnez-le dans la politique de confidentialité.

## Garde-fous
- Le droit d'administrateur est vérifié **côté serveur** à chaque requête, d'après le compte connecté (jamais d'après ce que la page envoie). Cacher un bouton dans la page ne protège de rien : seule la vérification serveur compte.
- Supprimer un compte demande de **retaper son adresse** (page et serveur). Impossible de supprimer son propre compte ou celui d'un autre administrateur.
- Chaque action est inscrite dans le journal (table `admin_log`, adresses chiffrées).
- La page est servie sans cache, avec une CSP stricte (aucun script en ligne, aucune ressource externe, pas d'affichage dans un cadre) ; elle n'est pas indexée (`robots.txt`, `X-Robots-Tag`) et n'est jamais mise en cache hors connexion (`sw.js`).
- Le jeton de session est gardé dans `sessionStorage` : il disparaît à la fermeture de l'onglet. Le bouton « Se déconnecter » le révoque côté serveur.
- Les tentatives de connexion restent limitées (5 échecs : compte bloqué 15 min), y compris pour un administrateur.

## Limites actuelles
- Pas de double authentification : choisissez un mot de passe long et unique pour le compte administrateur.
- Pas de récupération de mot de passe par e-mail (voir `SUIVI.md`) : voir « Mot de passe oublié » plus haut.
- Le mot de passe par défaut est écrit dans le projet (et dans son historique Git). Il ne doit servir qu'à la toute première connexion : changez-le tout de suite, surtout avant toute mise en ligne.
- Le blocage « compte » se lève ici, mais le mot de passe d'un élève ne peut pas être réinitialisé depuis cette page.
- Pas de modification du contenu d'un compte, volontairement.


## Version 4 : abonnements et établissements
- Onglet **Abonnements** : essais en cours, abonnés, accès suspendus, paiements, journal ; bouton **+30 jours** (geste commercial journalisé) sur chaque compte payant. Voir `docs/ABONNEMENT.md`.
- Onglet **Établissements** : créer un établissement (un code est généré pour que enseignants, élèves et étudiants le rejoignent) et créer un **administrateur d'établissement** (mot de passe provisoire à changer à la première connexion, page `/ecole`).
- La liste des comptes indique le profil et l'état d'abonnement. L'administration ne lit jamais les notes ni les documents des apprenants.

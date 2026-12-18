# Suivi du projet Platud

À lire en premier pour reprendre le travail. Version 4.0 (branche `feature/educi-professional`). Rien n'est déployé, aucune clé dans le dépôt.

## Décisions du propriétaire (appliquées)
Compte obligatoire pour tous ; choix du profil à l'inscription ; 30 jours d'essai ; abonnement mensuel (élève 300, étudiant 400, enseignant 700, parent 700 FCFA) ; accès suspendu sans abonnement mais données conservées ; réactivation après confirmation officielle du prestataire ; **aucun paiement réussi sans cette confirmation**. Détails : `docs/ABONNEMENT.md`, plan : `docs/PLAN-DE-DEVELOPPEMENT.md`.

## Ce qui est fait et testé (`npm test`)
Rôles et permissions, inscription par profil, essai/abonnement/expiration/renouvellement, paiements (webhook signé, montant, idempotence, simulateur), classes, matières, notes (proposition, validation, correction historisée, validation auto à 7 jours), moyennes pondérées, bulletins publiés, annonces, notifications, parents (code à usage unique, lecture seule), établissements et leur administrateur, administration générale étendue.

## Ce qui n'est PAS fait / non vérifié
1. **Paiement réel** : aucun adaptateur Orange Money / MTN MoMo (je n'ai pas leurs accès ni leur documentation). À écrire dans `server/providers/`, tester en sandbox puis en réel.
2. **Interface : recette partielle.** Un parcours navigateur réel (`npm run e2e` → `tests/e2e/v4.py`, Chromium, 23 vérifications) couvre : redirection sans compte, inscription et redirection de chaque profil, essai de 30 jours, création de classe/matière par l'enseignant, rejoindre la classe, proposer une note, la valider, association parent par code, cloisonnement, onglets Abonnements/Établissements de l'admin, paiement en mode simulation. **Non parcouru** : Orange/MTN réels, hors connexion de l'app apprenant, page `/ecole` (testée côté serveur seulement), bulletins/appréciations/annonces dans l'interface, Safari/Firefox, vrais téléphones. Faire une recette manuelle de ces points.
3. `tests/e2e` v3 (sans compte) : obsolètes, conservés sous `npm run e2e:v3-obsolete` (ils échoueront) ; à réécrire ou supprimer.
4. Textes légaux : adaptés au compte obligatoire mais à faire relire ; ils ne sont pas encore affichés sur la page d'inscription (la case à cocher y renvoie). Condition de remboursement à définir.
5. Récupération de mot de passe / vérification d'e-mail (service d'e-mails requis). Double authentification de l'administration.
6. Devoirs donnés par l'enseignant aux classes, quiz/examens publiés par l'enseignant, ressources par niveau, copies corrigées archivées côté enseignant : phase 4.
7. Niveaux étudiants : BTS 1 et BTS 2 seulement (comme dans l'ancienne version) ; Licence/Master à ajouter dans `js/niveaux.js` et `server/profiles.js` (les calculs de l'appli apprenant sont à vérifier pour ces niveaux).
8. **Pas de mode hors connexion** (décision du propriétaire) : le cache hors ligne est supprimé ; `sw.js` ne sert qu'à nettoyer les anciens appareils. Les données de l'élève restent dans le navigateur et sont sauvegardées sur son compte quand il est en ligne.

## Décisions techniques
Pas de framework ; serveur Node sans dépendance (`node:sqlite`) ; pages des espaces sans script en ligne (CSP stricte) et sans `innerHTML` pour les textes du serveur ; l'expiration est calculée à chaque requête ; un paiement ne peut être confirmé que par le webhook signé.

## Avant de continuer
`npm test`, puis recette manuelle (voir point 2).

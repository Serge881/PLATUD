# Plan de développement PLATUD (version 4)

Décision appliquée : comptes obligatoires, 30 jours d'essai, abonnement mensuel, accès suspendu sans abonnement (données conservées), réactivation après confirmation officielle du prestataire.

## Phase 1 — Fondations (FAIT, testé)
- Rôles : élève, étudiant, enseignant, parent, admin d'établissement, admin général ; permissions vérifiées côté serveur.
- Page unique de connexion / inscription (choix du profil, niveaux propres à chaque profil) ; chacun est conduit vers sa page.
- Essai, abonnement, renouvellement cumulé, expiration, historique des paiements, journal (`docs/ABONNEMENT.md`).
- Paiement : architecture prête (webhook signé, double vérification, idempotence, simulateur) ; **aucun paiement réel actif**.

## Phase 2 — Cœur scolaire (FAIT, testé)
- Enseignant : classes, code de classe, matières et coefficients, ajout d'élèves, notes à vérifier (valider / corriger / refuser), saisie directe, appréciations, bulletins publiés, annonces.
- Notes : proposition de l'élève → décision de l'enseignant sous 7 jours, **validation automatique à 7 jours**, historique complet des corrections.
- Apprenant : classes, notes officielles, propositions, bulletins, annonces, code parent. Son espace personnel d'avant (planning, devoirs, quiz, révisions…) est conservé.
- Parent : association par code (usage unique, 7 jours), lecture seule des seuls enfants associés, notifications.
- Administration d'établissement : membres, classes, annonces (sans accès aux notes). Administration générale : comptes, établissements, abonnements, paiements.

## Phase 3 — À faire avant l'ouverture au public
1. Choisir le prestataire Mobile Money, obtenir les accès officiels, écrire les adaptateurs (`server/providers/`), recette en sandbox puis en réel avec de petits montants.
2. Textes légaux relus (abonnement, remboursement, mineurs) et affichés sur la page d'inscription.
3. Récupération de mot de passe et vérification d'e-mail (service d'e-mails).
4. Hébergement HTTPS, sauvegardes régulières de `donnees/`, clé maître conservée séparément.
5. Tests sur vrais appareils ; réécriture des parcours navigateur (`tests/e2e`) pour le parcours avec compte.

## Phase 4 — Évolutions (non commencées)
Examens blancs et quiz publiés par l'enseignant, devoirs donnés aux classes, ressources par niveau/matière, copies corrigées archivées côté enseignant, statistiques par classe, mode établissement avec abonnement groupé, double authentification de l'administration, journal d'audit élargi.

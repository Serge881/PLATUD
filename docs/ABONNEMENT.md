# Abonnements, essai gratuit et paiements

## Règles (décidées par le propriétaire du projet)
- **Tous les utilisateurs ont un compte** et choisissent leur profil : élève, étudiant, enseignant, parent. Plus aucun mode personnel sans compte.
- Les administrateurs (général, d'établissement) n'ont pas d'abonnement ; ils sont créés par l'administration, jamais à l'inscription.
- **30 jours d'essai gratuit** à la création du compte.
- Ensuite, **abonnement mensuel obligatoire** : élève 300 FCFA · étudiant 400 FCFA · enseignant 700 FCFA (toutes classes) · parent 700 FCFA (tous enfants).
- **Sans abonnement actif** : toutes les fonctions protégées répondent `402 abonnement_requis` et l'application redirige vers la page « Mon abonnement ». Le **compte et les données sont conservés**.
- **Après confirmation du paiement** par le prestataire : accès réactivé automatiquement (sans intervention).

## Dates et calculs (`server/billing.js`)
| État | Condition |
|---|---|
| `trial` | `trial_ends_at` > maintenant et pas d'abonnement |
| `active` | `paid_until` > maintenant |
| `expired` | les deux dates sont dépassées |
| `exempt` | administrateurs |

- Un paiement confirmé ajoute **30 jours à partir de la fin de l'accès en cours** (essai ou abonnement) ; payer en avance ne fait perdre aucun jour. Si l'accès est déjà fini, les 30 jours partent de la confirmation.
- L'expiration est calculée à chaque requête (aucune tâche planifiée à surveiller). Le bandeau « N jours restants » apparaît dans chaque espace ; il devient orange à 5 jours ou moins.
- Comptes créés avant l'abonnement : 30 jours d'essai à partir de la mise à jour (migration automatique).
- Pas de mode hors connexion : Internet est obligatoire, l'abonnement est donc vérifié par le serveur à chaque ouverture.

## Paiements
Modes (`PLATUD_PAY_MODE`) : `off` (défaut : aucun paiement possible), `sandbox` (simulation pour tester, aucun argent), `live` (prestataire réel).
Flux : l'utilisateur choisit Orange Money ou MTN MoMo et saisit son numéro → un paiement **« en attente »** est créé (référence `PLT-…`) →
le prestataire confirme par webhook signé → seulement alors le paiement passe à « confirmé » et l'accès est prolongé.
**Le navigateur ne peut jamais confirmer un paiement.** Détails et sécurité : `server/providers/README.md`.
Un paiement en attente expire au bout de 30 minutes ; une confirmation tardive d'un prestataire reste acceptée (l'argent a été débité).
Les numéros de téléphone ne sont **pas** enregistrés.

## Administration
Onglet **Abonnements** de `/admin` : essais en cours, abonnés, accès suspendus, paiements récents, journal.
Bouton **+30 jours** sur un compte : geste commercial journalisé comme « prolongation offerte » (distinct d'un paiement).

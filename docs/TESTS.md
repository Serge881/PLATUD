# Tests réellement exécutés (derniers résultats)
| Suite | Commande | Résultat |
|---|---|---|
| Serveur : mots de passe, hachage, chiffrement, blocage, sessions, énumération, en-têtes | `node --test server/tests/security.test.js` | 11 réussis |
| Serveur : contrôle d'accès (IDOR, jetons, instantanés, injection, CORS, fichiers statiques, suppression de compte) | `node --test server/tests/access.test.js` | 10 réussis |
| Publication : vérificateur de configuration | `node --test tests/public.test.js` | 5 réussis |
| Calculs : moyennes, barèmes, coefficients, trimestres, semestres, répétition espacée, objectif | `node --test tests/logic.test.js` | 15 réussis |
| Version 3.0 : état et tri des devoirs, chevauchements, correction des quiz, import de quiz, minuteur | `node --test tests/v3.test.js` | 10 réussis |
| Base locale (js/localdb.js) sur le **vrai IndexedDB** : CRUD, index, fichiers, crochets, parallélisme, migration d'une base existante | `python3 tests/e2e/localdb.py` | 15 sur 15 |
| Navigateur : boutons, formulaires, notes, validations de période, planning, annales, documents… | `python3 tests/e2e/flow.py` | 52 sur 52 |
| Navigateur + vrai serveur : consentement, légal, inscription, restauration, isolation, blocage, mineurs, import, cartes, accessibilité | `python3 tests/e2e/auth.py` | 45 sur 45, aucune erreur JavaScript |
| Navigation (retour vers la page précédente, bouton retour du téléphone, défilement conservé), niveaux techniques G1/G2 sur 3 ans + BT en 3e année, migration, configuration légale, photos désactivables, écran d'erreur | `python3 tests/e2e/nav.py` | 27 sur 27 |
| Version 3.0 dans le navigateur : matières, bibliothèque, devoirs, quiz, chronomètre, conflits, tableau de bord | `python3 tests/e2e/v3.py` | 56 sur 56 |
| Administration : accès réservé, chiffres, suppression, blocages, journal, page servie avec CSP stricte | `node --test server/tests/admin.test.js` | 8 réussis |
| Administrateur par défaut et changement d'adresse / mot de passe : création unique, mot de passe actuel exigé, essais limités, autres appareils déconnectés, ancienne adresse sans droit, migration d'une ancienne base | `node --test server/tests/admin-compte.test.js` | 12 réussis |
| `/admin` dans le navigateur + vrai serveur : compte par défaut, bandeau, fenêtre « Mon compte », erreurs, changement, reconnexion, aucune erreur de console ni de CSP | `python3 tests/e2e/admin.py` | 17 sur 17 |
| **Hors connexion** avec un vrai service worker : installation, coupure du réseau, rechargement, 10 pages, ajout de données, retour du réseau | `python3 tests/e2e/offline.py` | 21 sur 21 |
Vérification de la pertinence : une faille volontaire (lecture d'un enregistrement sans filtrer l'utilisateur) fait échouer le test d'accès, ce qui prouve qu'il détecte bien le problème.
**Limites** : Chromium sans écran uniquement (Firefox, Safari, Android et iOS non testés) ; pas d'audit d'accessibilité automatisé complet ; le hors-ligne est testé sur http://127.0.0.1 (le service worker exige HTTPS en ligne).

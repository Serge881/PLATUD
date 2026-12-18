# Limites actuelles
## Pas encore développé (voir SUIVI.md)
Récupération de mot de passe et vérification d'e-mail (il faut un service d'e-mails) ; plusieurs pièces jointes par devoir ; banques de questions déjà prêtes (les quiz sont écrits par l'utilisateur).
## Services externes nécessaires
Assistant IA (clé API Anthropic, serveur, Internet) ; comptes et sauvegarde en ligne (serveur Node avec disque persistant).
## Sécurité : points à améliorer
- La CSP contient `unsafe-inline` (l'interface utilise des gestionnaires en ligne).
- Plus aucune bibliothèque n'est téléchargée : la base locale (`js/localdb.js`) est fournie avec le projet.
- Le jeton de session est dans le stockage local du navigateur (exposé en cas de faille XSS).
- Le plafond de l'assistant (`DAILY_LIMIT`) est en mémoire : il se remet à zéro au redémarrage.
- Chiffrement « au repos » côté serveur : le serveur peut lire les données (pas de chiffrement de bout en bout).
- Liste de mots de passe courants courte (≈ 100 entrées) : pas de consultation de bases de fuites.
- Synchronisation = instantané complet (dernier envoi gagnant) ; pas de fusion champ par champ.
## Compatibilité
Testé avec Chromium (sans écran) sur le vrai IndexedDB et un vrai service worker. Firefox, Safari, Android, iOS et Capacitor ne sont **pas** testés.
## Comptes
La création de compte et la connexion exigent le serveur Node (`server/`). Elles sont obligatoires pour utiliser Platud : un site statique seul n'est plus supporté ; Platud reste utilisable sans compte.

# Procédure de mise à jour
1. Travailler sur une branche, lancer `npm test` et `npm run e2e`.
2. Changer le **schéma local** uniquement en AJOUTANT une `db.version(n+1).stores({...})` dans `index.html` (jamais en modifiant une version existante) : Dexie migre les données des utilisateurs.
3. Rien à faire côté cache : Platud n'utilise plus de cache hors ligne (`sw.js` ne sert qu'à nettoyer les anciens appareils).
4. Serveur : ne jamais changer `PLATUD_MASTER_KEY` ni `PLATUD_PEPPER` ; sauvegarder `PLATUD_DB` avant toute migration.
5. Ajouter une table synchronisée : l'ajouter à `TABLES` dans `server/store.js` **et** à `TABLES` dans `js/account.js`.

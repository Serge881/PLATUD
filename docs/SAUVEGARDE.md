# Sauvegarde et restauration
- **Automatique sur l'appareil** : les données sont enregistrées en continu (IndexedDB).
- **Fichier** (Paramètres › Exporter / Importer) : contient toutes les données, y compris documents et photos de copies. L'import est validé (structure, taille ≤ 60 Mo, tables connues, clés dangereuses retirées) **avant** tout effacement et demande confirmation.
- **Compte** (facultatif) : sauvegarde chiffrée sur le serveur, envoyée automatiquement quelques secondes après une modification (si connecté et en ligne), sinon au retour du réseau. **Les fichiers (documents, photos de copies) ne sont pas envoyés.** Restauration : Profil › Mon compte › Restaurer (les fichiers locaux sont conservés).
- **Années précédentes** : Profil › Années scolaires (archivage au passage de classe, jamais de suppression).
- Côté serveur : sauvegarder le fichier `PLATUD_DB` **et** la clé `PLATUD_MASTER_KEY`.

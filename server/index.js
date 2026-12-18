'use strict';
const http = require('node:http');
const { createHandler } = require('./app');
if (!process.env.PLATUD_MASTER_KEY) { console.error('PLATUD_MASTER_KEY manquante. Génère-la avec : node server/genkey.js'); process.exit(1); }
if (!process.env.PLATUD_DB) console.warn('PLATUD_DB non défini : base en mémoire (données perdues à l\'arrêt). Définis un chemin, ex. PLATUD_DB=/var/data/educi.db');
const port = +process.env.PORT || 3000;
// Compte administrateur initial (facultatif) : à définir uniquement si besoin, puis à changer dans /admin. Aucun mot de passe n'est écrit dans le code.
const defaultAdmin = process.env.PLATUD_DEFAULT_ADMIN_EMAIL && process.env.PLATUD_DEFAULT_ADMIN_PASSWORD ? { email: process.env.PLATUD_DEFAULT_ADMIN_EMAIL, password: process.env.PLATUD_DEFAULT_ADMIN_PASSWORD } : undefined;
http.createServer(createHandler({ defaultAdmin })).listen(port, () => console.log(`Platud en écoute sur le port ${port}`));

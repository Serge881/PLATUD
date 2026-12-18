// Platud ne fonctionne PAS hors connexion (décision du propriétaire : connexion Internet obligatoire).
// Ce fichier ne sert qu'à NETTOYER les anciens appareils qui avaient installé l'ancien cache hors ligne (version 3) :
// il supprime les caches, se désinscrit et recharge la page. Il ne met plus rien en cache.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil((async () => {
  for (const k of await caches.keys()) await caches.delete(k);
  await self.registration.unregister();
  for (const c of await self.clients.matchAll({ type: 'window' })) c.navigate(c.url);
})()));

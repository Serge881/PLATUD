# Prestataires de paiement (Orange Money, MTN Mobile Money)

Aucun prestataire n'est branché : **aucun paiement réel n'est possible** tant que vous n'avez pas choisi un prestataire,
obtenu ses accès officiels et écrit son adaptateur.

Pour activer un prestataire, créez `server/providers/orange_money.js` et/ou `server/providers/mtn_momo.js` qui exportent :

```js
module.exports = {
  // Demande le paiement au prestataire (envoie la demande de validation sur le téléphone du client).
  async initiate({ ref, amount, currency, phone }) { /* ... */ return { instructions: 'Valide le paiement sur ton téléphone.' }; },
  // Interroge le prestataire (serveur à serveur) sur l'état réel du paiement `ref`.
  async verify(ref) { /* ... */ return { status: 'SUCCESS' | 'PENDING' | 'FAILED', amount: 300 }; }
};
```

Puis définissez : `PLATUD_PAY_MODE=live` et `PLATUD_PAY_WEBHOOK_SECRET=<secret partagé avec le prestataire>`.
Le prestataire (ou votre passerelle) appelle `POST /api/billing/webhook/<orange_money|mtn_momo>` avec le corps JSON
`{ "ref", "status": "SUCCESS"|"FAILED", "amount", "currency": "XOF", "transactionId" }` et l'en-tête
`x-platud-signature` = HMAC-SHA256 hexadécimal du corps brut avec le secret.

Un paiement n'est confirmé (et l'accès prolongé de 30 jours) que si : la signature est valide, le montant et la devise correspondent,
la transaction n'a jamais servi, **et** `verify(ref)` répond `SUCCESS` avec le bon montant. Les formats réels des API de chaque
opérateur sont à adapter dans ces deux fonctions : je n'y ai pas accès. Testez d'abord en `PLATUD_PAY_MODE=sandbox` (paiements simulés).

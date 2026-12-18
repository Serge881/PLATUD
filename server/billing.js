'use strict';
// Abonnements Platud : essai gratuit de 30 jours, abonnement mensuel, expiration, paiements.
// RÈGLE ABSOLUE : un paiement n'est « confirmé » que par une confirmation officielle du prestataire
// (webhook à signature valide + vérification serveur à serveur en mode live). Le client ne confirme jamais rien.
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const DAY = 864e5, TRIAL_DAYS = 30, PERIOD_DAYS = 30, PENDING_TTL = 30 * 60e3;
const PRICES = { eleve: 300, etudiant: 400, enseignant: 700, parent: 700 }; // FCFA par mois
const PAID_ROLES = new Set(Object.keys(PRICES));
const PROVIDERS = { orange_money: 'Orange Money', mtn_momo: 'MTN Mobile Money' };

/** État d'accès d'un compte à l'instant `now`. Les administrateurs n'ont pas d'abonnement. */
function access(row, now) {
  if (!row) return { state: 'expired', allowed: false };
  if (!PAID_ROLES.has(row.role)) return { state: 'exempt', allowed: true };
  const paid = row.paid_until || 0, trial = row.trial_ends_at || 0;
  const price = PRICES[row.role];
  const base = { role: row.role, price, currency: 'XOF', trialEndsAt: trial, paidUntil: paid };
  if (paid > now) return { ...base, state: 'active', allowed: true, endsAt: paid, daysLeft: Math.ceil((paid - now) / DAY) };
  if (trial > now) return { ...base, state: 'trial', allowed: true, endsAt: trial, daysLeft: Math.ceil((trial - now) / DAY) };
  return { ...base, state: 'expired', allowed: false, endsAt: Math.max(paid, trial), daysLeft: 0 };
}

/** Mode de paiement : off (défaut, aucun paiement possible), sandbox (essais, simulation), live (prestataire réel configuré). */
const mode = () => (['sandbox', 'live'].includes(process.env.PLATUD_PAY_MODE) ? process.env.PLATUD_PAY_MODE : 'off');

/** Adaptateur d'un prestataire : server/providers/<id>.js doit exporter initiate(payment, phone) et verify(ref). Absent = non configuré. */
function adapter(id) {
  if (!PROVIDERS[id]) return null;
  const f = path.join(__dirname, 'providers', id + '.js');
  try { return fs.existsSync(f) ? require(f) : null; } catch { return null; }
}
const providerList = () => Object.entries(PROVIDERS).map(([id, label]) => ({ id, label, enabled: mode() === 'sandbox' || (mode() === 'live' && !!adapter(id)) }));

const newRef = () => 'PLT-' + crypto.randomBytes(8).toString('hex').toUpperCase();
const sign = (secret, raw) => crypto.createHmac('sha256', secret).update(raw).digest('hex');
function checkSignature(secret, raw, given) {
  if (!secret || typeof given !== 'string' || !/^[0-9a-f]{64}$/i.test(given)) return false;
  const a = Buffer.from(sign(secret, raw), 'hex'), b = Buffer.from(given.toLowerCase(), 'hex');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

/** Nouvelle date de fin : on prolonge à partir de la fin actuelle (essai ou abonnement) si elle n'est pas passée, sinon à partir de maintenant. */
const nextEnd = (row, now, days) => Math.max(now, row.paid_until || 0, row.trial_ends_at || 0) + days * DAY;

/** Applique une confirmation de paiement (idempotent : un paiement déjà confirmé ne prolonge jamais deux fois). */
function applyConfirmation(store, pay, tx, now) {
  if (pay.status === 'confirmed') return { ok: true, already: true };
  if (tx && store.txUsed(tx)) return { ok: false, error: 'transaction_deja_utilisee' };
  const row = store.userById(pay.user_id);
  if (!row) return { ok: false, error: 'compte_introuvable' };
  store.db.exec('BEGIN');
  try {
    store.setPaidUntil(row.id, nextEnd(row, now, pay.days));
    store.markPayment(pay.id, 'confirmed', tx, now);
    store.subLogAdd(now, row.id, 'paiement_confirme', `${pay.provider} ${pay.amount} ${pay.currency} réf ${pay.provider_ref}`);
    store.notify(row.id, 'Abonnement activé', 'Ton paiement est confirmé : ton accès est actif.', now);
    store.db.exec('COMMIT');
  } catch (e) { store.db.exec('ROLLBACK'); throw e; }
  return { ok: true };
}

module.exports = { DAY, TRIAL_DAYS, PERIOD_DAYS, PENDING_TTL, PRICES, PAID_ROLES, PROVIDERS, access, mode, adapter, providerList, newRef, sign, checkSignature, nextEnd, applyConfirmation };

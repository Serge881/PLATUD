'use strict';
// Mots de passe, hachage, chiffrement. Aucune dépendance externe (modules Node intégrés).
const crypto = require('node:crypto');
const { promisify } = require('node:util');
const scrypt = promisify(crypto.scrypt);

const N = 16384, R = 8, P = 1, KEYLEN = 64, MAXMEM = 64 * 1024 * 1024;
const MIN_LEN = 10, MAX_LEN = 1024; // longueur maximale volontairement très large

// Liste courte de mots de passe courants (non exhaustive : voir docs/SECURITE.md).
const COMMON = new Set(`123456 1234567 12345678 123456789 1234567890 0123456789 987654321 0987654321 111111 000000 123321 654321 123123 123123123
password password1 passw0rd p@ssw0rd p@ssword motdepasse motdepasse1 motdepasse123 monmotdepasse azerty azerty123 azertyuiop azerty1234 1234azer azer1234 12345azerty
qwerty qwerty123 qwertyuiop qwer1234 abc123 abcd1234 abcdefgh abcdefghij iloveyou jetaime bonjour bienvenue admin administrateur letmein welcome changeme test1234
monkey dragon football soleil doudou chouchou 1q2w3e4r 1q2w3e4r5t zaq12wsx abidjan abidjan225 cotedivoire ivoire ivoirien educi educi123 educi1234 educi2025 educi2026 platud platud123 platud1234 platud2025 platud2026
eleve eleve123 ecole ecole123 terminale baccalaureat bepc2025 bepc2026 bac2026 motdepasse2026 azerty2026 0000000000 1111111111`.split(/\s+/));

function isSimple(s) {
  const c = [...s].map(x => x.codePointAt(0));
  if (c.length > 1 && (c.every((x, i) => i === 0 || x === c[i - 1] + 1) || c.every((x, i) => i === 0 || x === c[i - 1] - 1))) return true;
  for (let p = 1; p <= 3; p++) if (s.length >= p * 3 && s === s.slice(0, p).repeat(Math.ceil(s.length / p)).slice(0, s.length)) return true;
  return false;
}

/** Retourne la liste des raisons de refus (vide = accepté). Espaces et caractères spéciaux autorisés. */
function checkPassword(pw, email = '') {
  if (typeof pw !== 'string') return ['Mot de passe invalide.'];
  const p = pw.normalize('NFKC'), len = [...p].length, errs = [];
  if (len < MIN_LEN) errs.push(`Utilise au moins ${MIN_LEN} caractères.`);
  if (len > MAX_LEN) errs.push(`Mot de passe trop long (${MAX_LEN} caractères au maximum).`);
  const low = p.toLowerCase().replace(/\s+/g, '');
  const stripped = low.replace(/[0-9!@#$%^&*._\-]+$/, '');
  if (COMMON.has(low) || COMMON.has(stripped)) errs.push('Ce mot de passe est trop courant.');
  const local = String(email).split('@')[0].toLowerCase();
  if (local.length >= 4 && low.includes(local)) errs.push('N\'utilise pas ton adresse e-mail dans ton mot de passe.');
  if (/^(educi|platud)/.test(low) && len < 14) errs.push('Trop facile à deviner (contient le nom de l\'application).');
  if (len >= MIN_LEN && new Set([...low]).size < 5) errs.push('Utilise des caractères plus variés.');
  if (len >= MIN_LEN && isSimple(low)) errs.push('Évite les suites et répétitions faciles (abcdef, 123456, aaaa…).');
  return errs;
}

const prep = (pw, pepper) => pepper
  ? crypto.createHmac('sha256', pepper).update(pw.normalize('NFKC')).digest()
  : Buffer.from(pw.normalize('NFKC'), 'utf8');

async function hashPassword(pw, pepper = '') {
  const salt = crypto.randomBytes(16);
  const k = await scrypt(prep(pw, pepper), salt, KEYLEN, { N, r: R, p: P, maxmem: MAXMEM });
  return `scrypt$${N}$${R}$${P}$${salt.toString('base64')}$${k.toString('base64')}`;
}
async function verifyPassword(pw, stored, pepper = '') {
  try {
    const [alg, n, r, p, s, h] = String(stored).split('$');
    if (alg !== 'scrypt') return false;
    const want = Buffer.from(h, 'base64');
    const got = await scrypt(prep(pw, pepper), Buffer.from(s, 'base64'), want.length, { N: +n, r: +r, p: +p, maxmem: MAXMEM });
    return crypto.timingSafeEqual(got, want);
  } catch { return false; }
}

const sha256 = x => crypto.createHash('sha256').update(x).digest('hex');
const newToken = () => crypto.randomBytes(32).toString('base64url');

function parseMasterKey(v) {
  const b = /^[0-9a-f]{64}$/i.test(v || '') ? Buffer.from(v, 'hex') : Buffer.from(v || '', 'base64');
  if (b.length !== 32) throw new Error('PLATUD_MASTER_KEY doit contenir 32 octets (64 caractères hexadécimaux).');
  return b;
}
const userKey = (master, userId) => Buffer.from(crypto.hkdfSync('sha256', master, Buffer.from(userId), Buffer.from('educi-records-v1'), 32));
function encrypt(key, plain, aad) {
  const iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', key, iv);
  c.setAAD(Buffer.from(aad));
  const ct = Buffer.concat([c.update(plain, 'utf8'), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), ct]).toString('base64');
}
function decrypt(key, b64, aad) {
  const b = Buffer.from(b64, 'base64'), d = crypto.createDecipheriv('aes-256-gcm', key, b.subarray(0, 12));
  d.setAAD(Buffer.from(aad)); d.setAuthTag(b.subarray(12, 28));
  return Buffer.concat([d.update(b.subarray(28)), d.final()]).toString('utf8');
}
const emailHash = (master, email) => crypto.createHmac('sha256', master).update('email:' + email).digest('hex');

module.exports = { checkPassword, hashPassword, verifyPassword, sha256, newToken, parseMasterKey, userKey, encrypt, decrypt, emailHash, MIN_LEN, MAX_LEN };

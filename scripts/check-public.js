// Vérifie que le projet est prêt à être mis en public. Usage : node scripts/check-public.js
// Code de sortie 1 s'il reste un point BLOQUANT.
const fs = require('fs'), path = require('path'), vm = require('vm');
function check(cfgSource, root) {
  const w = {}; vm.runInNewContext(cfgSource, { window: w });
  const L = w.PLATUD_LEGAL || {}, block = [], warn = [];
  const names = { nom: 'nom ou raison sociale', adresse: 'adresse', email: 'e-mail de contact', directeur: 'directeur de la publication', hebergeur: 'hébergeur', titulaireDroits: 'titulaire des droits' };
  for (const [k, t] of Object.entries(names)) if (!String(L[k] || '').trim()) block.push(`config.js : renseigner « ${t} » (PLATUD_LEGAL.${k}).`);
  if (!L.reviewed) block.push('Textes légaux non relus : faire relire par un juriste puis mettre PLATUD_LEGAL.reviewed = true.');
  if (w.PLATUD_PHOTOS !== false && !L.photosRights) block.push('Photos : prouver les droits (photosRights = true) ou mettre PLATUD_PHOTOS = false.');
  if (!process.env.PLATUD_PAY_MODE || process.env.PLATUD_PAY_MODE === 'off') warn.push('Paiement fermé (PLATUD_PAY_MODE=off) : personne ne peut payer ; voir server/providers/README.md.');
  if (!w.PLATUD_API) warn.push('PLATUD_API vide : correct si le serveur sert aussi l\'application ; sinon les comptes seront indisponibles.');
  if (root) {
    for (const f of ['index.html', 'connexion.html', 'manifest.json', 'icon-192.png', 'icon-512.png', 'robots.txt', '404.html']) if (!fs.existsSync(path.join(root, f))) block.push(`Fichier manquant : ${f}`);
  }
  return { block, warn };
}
module.exports = { check };
if (require.main === module) {
  const root = path.resolve(__dirname, '..'), r = check(fs.readFileSync(path.join(root, 'config.js'), 'utf8'), root);
  r.block.forEach(x => console.log('BLOQUANT :', x)); r.warn.forEach(x => console.log('Attention :', x));
  console.log(r.block.length ? `\n${r.block.length} point(s) bloquant(s) avant la mise en public.` : '\nPrêt pour la mise en public (relire quand même docs/PUBLICATION.md).');
  process.exit(r.block.length ? 1 : 0);
}

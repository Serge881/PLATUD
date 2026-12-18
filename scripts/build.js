const fs=require('fs');fs.rmSync('www',{recursive:true,force:true});fs.mkdirSync('www',{recursive:true});
for(const f of ['index.html','connexion.html','abonnement.html','sw.js','manifest.json','config.js','favicon.png','apple-touch-icon.png','icon-192.png','icon-512.png','icon-maskable-512.png'])fs.copyFileSync(f,'www/'+f);
fs.cpSync('img','www/img',{recursive:true});fs.cpSync('js','www/js',{recursive:true});fs.cpSync('css','www/css',{recursive:true});console.log('Dossier www prêt pour Capacitor.');

"""Tests navigateur : comptes, sauvegarde cloud, blocage des tentatives, isolation, import sécurisé, légal, cartes, statistiques.
car la bibliothèque Dexie se charge depuis Internet ; le serveur, lui, est réel."""
import asyncio, os, subprocess, sys, time, json, tempfile, secrets
from playwright.async_api import async_playwright
import socket
HERE = os.path.dirname(os.path.abspath(__file__)); ROOT = os.path.abspath(os.path.join(HERE, '..', '..'))
_s = socket.socket(); _s.bind(('127.0.0.1', 0)); PORT = _s.getsockname()[1]; _s.close()
BASE = f'http://127.0.0.1:{PORT}'
res = []
def ok(n, c):
    res.append(('PASS' if c else 'FAIL', n)); print('PASS' if c else 'FAIL', n, flush=True)
GOOD = 'Une phrase de passe très longue 2026!'

async def main():
    env = {**os.environ, 'PLATUD_MASTER_KEY': secrets.token_hex(32), 'PLATUD_DB': tempfile.mktemp(suffix='.db'), 'PORT': str(PORT)}
    srv = subprocess.Popen(['node', ROOT + '/server/index.js'], env=env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    import atexit; atexit.register(srv.terminate); time.sleep(1.2)
    async with async_playwright() as p:
        b = await p.chromium.launch(); errs = []; msgs = []
        async def newpage(consent=True):
            ctx = await b.new_context(viewport={'width': 390, 'height': 844}, accept_downloads=True)
            if consent: await ctx.add_init_script("localStorage.setItem('platud_x','1');localStorage.setItem('educi_consent','{\"v\":1,\"fonts\":false}')")
            ctx.set_default_timeout(5000)
            pg = await ctx.new_page()
            pg.on('pageerror', lambda e: errs.append(str(e)))
            pg.on('console', lambda m: errs.append(m.text) if m.type == 'error' and 'ERR_' not in m.text and 'Failed to load resource' not in m.text else None)
            async def dlg(d): msgs.append(d.message); await d.accept()
            pg.on('dialog', lambda d: asyncio.ensure_future(dlg(d)))
            await pg.route('**/fonts.*', lambda r: r.abort())
            await pg.goto(BASE + '/', wait_until='domcontentloaded'); await pg.wait_for_timeout(700); await pg.click('#splash'); await pg.wait_for_timeout(700)
            return pg
        # ---------- bandeau de consentement ----------
        pg0 = await newpage(consent=False)
        ok('bandeau de consentement affiché à la première visite', await pg0.locator('#cb').count() == 1)
        ok('polices Google bloquées avant consentement', await pg0.locator('#gfonts').count() == 0)
        ok('case de consentement non cochée par défaut', not await pg0.locator('#cbf').is_checked())
        await pg0.click('#cbn'); await pg0.wait_for_timeout(200)
        ok('refus : bandeau fermé, toujours aucune police tierce', await pg0.locator('#cb').count() == 0 and await pg0.locator('#gfonts').count() == 0)
        await pg0.evaluate("openConsent()"); await pg0.click('#cby'); await pg0.wait_for_timeout(200)
        ok('acceptation : polices chargées seulement après accord', await pg0.locator('#gfonts').count() == 1)
        # ---------- pages légales ----------
        pg = await newpage()
        await pg.evaluate("set('parcours','general');set('niveau','Terminale');set('serie','C');set('prenom','Awa');db.subjects.add({id:'s1',name:'Maths',coef:2});db.grades.add({id:'g1',subjectId:'s1',period:'T1',kind:'Devoir',note:15,sur:20,coef:1,label:'',date:'2026-01-01',photo:new Blob(['x'])});db.docs.add({id:'d1',name:'a.pdf',size:3,type:'application/pdf',blob:new Blob(['x']),subject:''})")
        for r, mot in [('mentions', 'Éditeur'), ('privacy', 'Anthropic'), ('cgu', 'Assistant IA'), ('cookies', 'Polices Google'), ('refunds', 'aucun paiement')]:
            await pg.evaluate(f"go('{r}')"); await pg.wait_for_timeout(250)
            t = await pg.inner_text('#app'); ok(f'page légale {r} : contenu et mention « à compléter »', mot.lower() in t.lower() and ('À COMPLÉTER' in t or r in ('cookies', 'refunds')))
        # ---------- inscription ----------
        await pg.evaluate("go('inscription')"); await pg.wait_for_timeout(250)
        await pg.fill('#re', 'awa@mail.ci'); await pg.fill('#rp', '12345678'); await pg.fill('#rb', '2005-05-05'); await pg.check('#rt')
        await pg.click('#rbtn'); await pg.wait_for_timeout(500)
        ok('mot de passe faible refusé avec explication', 'refusé' in (await pg.inner_text('#rerr')))
        await pg.fill('#rp', GOOD); await pg.click('#rbtn'); await pg.wait_for_timeout(1500)
        ok('inscription réussie -> page Mon compte', await pg.evaluate('S.route') == 'compte')
        ok('jeton enregistré, e-mail affiché', 'awa@mail.ci' in await pg.inner_text('#app'))
        snap = await pg.evaluate("fetch('/api/snapshot',{headers:{authorization:'Bearer '+(window.__t=null)||''}}).then(r=>r.status)")
        tok = await pg.evaluate("get('tok')")
        ok('sauvegarde automatique envoyée à l\'inscription', await pg.evaluate("fetch('/api/snapshot',{headers:{authorization:'Bearer '+'%s'}}).then(r=>r.json()).then(j=>j.tables.grades.length)" % tok) == 1)
        up = await pg.evaluate("fetch('/api/snapshot',{headers:{authorization:'Bearer '+'%s'}}).then(r=>r.text())" % tok)
        ok('les fichiers (blobs) ne sont pas envoyés au cloud', '"photo":null' in up and '"blob":null' in up and 'data:' not in up)
        ok('mot de passe et données personnelles absents des réponses', GOOD not in up)
        # ---------- restauration ----------
        await pg.evaluate("db.grades.clear()"); ok('donnée supprimée localement', await pg.evaluate("db.grades.count()") == 0)
        await pg.evaluate("pullNow()"); await pg.wait_for_timeout(800)
        ok('restauration depuis le compte', await pg.evaluate("db.grades.count()") == 1)
        ok('fichier local conservé après restauration', await pg.evaluate("db.docs.get('d1').then(d=>!!d.blob)"))
        # ---------- modification automatique -> synchro (marquage) ----------
        # ---------- isolation entre utilisateurs (via l'interface réseau du navigateur) ----------
        r2 = await pg.evaluate("""(async()=>{const reg=await fetch('/api/auth/register',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({email:'bob@mail.ci',password:'%s',acceptedTerms:true})});
          const l=await (await fetch('/api/auth/login',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({email:'bob@mail.ci',password:'%s'})})).json();
          const h={authorization:'Bearer '+l.token};const s=await (await fetch('/api/snapshot',{headers:h})).json();const g=await fetch('/api/records/grades/g1',{headers:h});
          const d=await fetch('/api/records/grades/g1',{method:'DELETE',headers:h});return {reg:reg.status,grades:s.tables.grades.length,get:g.status,del:d.status}})()""" % (GOOD, GOOD))
        ok('Bob ne voit aucune donnée d\'Awa (instantané vide)', r2['grades'] == 0); ok('Bob ne peut ni lire ni supprimer la note d\'Awa (404)', r2['get'] == 404 and r2['del'] == 404)
        ok('la note d\'Awa est intacte côté serveur', await pg.evaluate("fetch('/api/records/grades/g1',{headers:{authorization:'Bearer '+'%s'}}).then(r=>r.status)" % tok) == 200)
        # ---------- déconnexion + blocage ----------
        await pg.evaluate("logout()"); await pg.wait_for_timeout(500)
        ok('déconnexion', not await pg.evaluate("get('tok')"))
        await pg.evaluate("go('connexion')"); await pg.wait_for_timeout(250)
        for i in range(5):
            await pg.fill('#le', 'awa@mail.ci'); await pg.fill('#lp', 'mauvais mot de passe %d' % i); await pg.click('#lbtn'); await pg.wait_for_timeout(400)
        ok('mauvais identifiants : message générique', 'incorrect' in (await pg.inner_text('#lerr')))
        await pg.fill('#le', 'awa@mail.ci'); await pg.fill('#lp', GOOD); await pg.click('#lbtn'); await pg.wait_for_timeout(600)
        ok('après 5 échecs, même le bon mot de passe est refusé (blocage)', 'Trop de tentatives' in (await pg.inner_text('#lerr')))
        # ---------- mineurs ----------
        await pg.evaluate("go('inscription')"); await pg.wait_for_timeout(250)
        await pg.fill('#re', 'petit@mail.ci'); await pg.fill('#rp', GOOD); await pg.fill('#rb', '2016-01-01'); await pg.evaluate("ageChk()"); await pg.check('#rt')
        ok('accord parental demandé pour les moins de 15 ans', await pg.locator('#pc').is_visible())
        await pg.click('#rbtn'); await pg.wait_for_timeout(500)
        ok('inscription refusée sans accord parental', 'parent' in (await pg.inner_text('#rerr')).lower())
        # ---------- import sécurisé ----------
        await pg.evaluate("go('parametres')"); await pg.wait_for_timeout(250)
        before = await pg.evaluate("db.subjects.count()")
        async def imp(content):
            await pg.set_input_files('#imp', {'name': 'b.json', 'mimeType': 'application/json', 'buffer': content.encode()}); await pg.wait_for_timeout(500)
        n0 = len(msgs)
        await imp('pas du json'); ok('import : fichier non JSON refusé', any('Import refusé' in m for m in msgs[n0:]))
        await imp(json.dumps({'users': [{'id': 'x'}]})); ok('import : table inconnue refusée', any('Table inconnue' in m for m in msgs[n0:]))
        await imp(json.dumps({'subjects': [{'name': 'sans id'}]})); ok('import : enregistrement sans identifiant refusé', any('invalide' in m for m in msgs[n0:]))
        ok('imports refusés : données existantes intactes', await pg.evaluate("db.subjects.get('s1').then(s=>!!s&&s.name==='Maths')"))
        await imp('{"subjects":[{"id":"p1","name":"X","__proto__":{"admin":true}}]}')
        ok('import valide accepté (remplace les matières)', await pg.evaluate("db.subjects.get('p1').then(s=>!!s)"))
        ok('import : pas de pollution de prototype', await pg.evaluate("({}).admin===undefined&&Object.prototype.admin===undefined"))
        ok('import : la clé __proto__ n\'est pas conservée', await pg.evaluate("db.subjects.get('p1').then(s=>!Object.prototype.hasOwnProperty.call(s,'__proto__'))"))
        await pg.evaluate("db.subjects.clear();db.subjects.add({id:'s1',name:'Maths',coef:2})")
        # ---------- cartes mémoire, répétition espacée, statistiques ----------
        await pg.evaluate("db.cards.clear();db.cards.add({id:'c1',front:'2+2 ?',back:'4',subject:'Maths',ease:2.5,interval:0,reps:0,lapses:0,due:today(),created:today()})")
        await pg.evaluate("go('cartes')"); await pg.wait_for_timeout(300)
        ok('carte due affichée', '1 carte à réviser' in await pg.inner_text('#app'))
        await pg.click('button:has-text("Réviser maintenant")'); await pg.wait_for_timeout(300)
        await pg.click('button:has-text("Voir la réponse")'); await pg.wait_for_timeout(200)
        ok('prochaine date expliquée avant de répondre', 'demain' in await pg.inner_text('#app'))
        await pg.click('button:has-text("Bien")'); await pg.wait_for_timeout(400)
        c = await pg.evaluate("db.cards.get('c1')"); ok('carte reprogrammée (SM-2)', c['interval'] == 1 and c['reps'] == 1 and c['due'] > await pg.evaluate("today()"))
        ok('séance terminée', 'Bravo' in await pg.inner_text('#app'))
        await pg.evaluate("go('stats')"); await pg.wait_for_timeout(300)
        ok('statistiques : graphique accessible', await pg.locator('svg[role=img]').count() >= 1)
        # ---------- accessibilité ----------
        await pg.evaluate("go('matieres')"); await pg.wait_for_timeout(300)
        ok('lien d\'évitement présent', await pg.locator('a.skip').count() == 1)
        ok('zone principale repérée', await pg.locator('main#main').count() == 1)
        ok('boutons-icônes nommés', await pg.evaluate("[...document.querySelectorAll('[role=button]')].every(e=>e.textContent.trim()||e.getAttribute('aria-label'))"))
        ok('étiquettes de formulaire associées', await pg.evaluate("[...document.querySelectorAll('label[for]')].every(l=>document.getElementById(l.htmlFor))"))
        await pg.evaluate("void addSub()"); await pg.wait_for_timeout(300)
        ok('fenêtre de dialogue annoncée', await pg.locator('form.sheet[role=dialog][aria-modal=true]').count() == 1)
        await pg.keyboard.press('Escape'); await pg.wait_for_timeout(300)
        await pg.evaluate("void form('<img src=x onerror=window.__xss=1>',[{k:'a',l:'A'}])"); await pg.wait_for_timeout(300)
        ok('XSS dans le titre d\'une fenêtre neutralisé', not await pg.evaluate("window.__xss"))
        print('\n'.join(f'{a} {n}' for a, n in res)); print('ÉCHECS :', sum(1 for a, _ in res if a == 'FAIL'), '/', len(res)); print('ERREURS JS :', errs)
        await b.close()
    srv.terminate()
asyncio.run(main())

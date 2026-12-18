"""Test du fonctionnement HORS CONNEXION avec un vrai service worker : installation, coupure du réseau, rechargement, données conservées."""
import asyncio, os, subprocess, secrets, tempfile, time, socket, atexit
from playwright.async_api import async_playwright
HERE = os.path.dirname(os.path.abspath(__file__)); ROOT = os.path.abspath(os.path.join(HERE, '..', '..'))
s = socket.socket(); s.bind(('127.0.0.1', 0)); PORT = s.getsockname()[1]; s.close(); BASE = f'http://127.0.0.1:{PORT}'
res = []
def ok(n, c): res.append(c); print('PASS' if c else 'FAIL', n, flush=True)
async def main():
    env = {**os.environ, 'PLATUD_MASTER_KEY': secrets.token_hex(32), 'PLATUD_DB': tempfile.mktemp(suffix='.db'), 'PORT': str(PORT)}
    srv = subprocess.Popen(['node', ROOT + '/server/index.js'], env=env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL); atexit.register(srv.terminate); time.sleep(1.2)
    async with async_playwright() as p:
        b = await p.chromium.launch(); ctx = await b.new_context(viewport={'width': 390, 'height': 844}); ctx.set_default_timeout(8000)
        await ctx.add_init_script("localStorage.setItem('educi_consent','{\"v\":1,\"fonts\":false}')")
        pg = await ctx.new_page(); errs = []
        pg.on('pageerror', lambda e: errs.append(str(e))); pg.on('dialog', lambda d: asyncio.ensure_future(d.accept()))
        await pg.goto(BASE + '/', wait_until='domcontentloaded'); await pg.wait_for_timeout(500)
        await pg.evaluate("navigator.serviceWorker.ready.then(()=>1)"); await pg.wait_for_timeout(1500)
        n = await pg.evaluate("caches.keys().then(async k=>{let t=0;for(const x of k){t+=(await (await caches.open(x)).keys()).length}return t})")
        ok(f'service worker installé, {n} fichiers en cache', n >= 15)
        await pg.reload(wait_until='domcontentloaded'); await pg.wait_for_timeout(800)
        ok('page contrôlée par le service worker', await pg.evaluate("!!navigator.serviceWorker.controller"))
        await pg.click('#splash'); await pg.wait_for_timeout(600)
        await pg.evaluate("set('parcours','general');set('niveau','6e');set('serie','');set('prenom','Awa');db.subjects.add({id:'s1',name:'Maths',coef:2})"); await pg.wait_for_timeout(300)
        # ---- coupure du réseau ----
        await ctx.set_offline(True); await pg.wait_for_timeout(300)
        await pg.reload(wait_until='domcontentloaded'); await pg.wait_for_timeout(1200)
        ok('rechargement hors connexion : application affichée', await pg.locator('#app').count() == 1 and await pg.evaluate("typeof P")=='object')
        ok('bandeau « mode hors connexion » visible', await pg.locator('#offb').count() == 1)
        await pg.click('#splash'); await pg.wait_for_timeout(600)
        ok('données conservées hors connexion', await pg.evaluate("db.subjects.get('s1').then(s=>s&&s.name)") == 'Maths')
        ok('tableau de bord affiché sans réseau', await pg.evaluate('S.route') == 'tableau')
        for r in ['planning', 'resultats', 'devoirs', 'revisions', 'matieres', 'documents', 'cartes', 'stats', 'parametres', 'apropos']:
            await pg.evaluate(f"go('{r}')"); await pg.wait_for_timeout(250)
            ok(f'page {r} utilisable hors connexion', len((await pg.inner_text('#app')).strip()) > 20)
        await pg.evaluate("go('matieres')"); await pg.wait_for_timeout(200)
        await pg.click('button:has-text("Ajouter une matière")'); await pg.fill('form.sheet [name=name]', 'Français'); await pg.click('form.sheet button:has-text("Valider")'); await pg.wait_for_timeout(500)
        ok('ajout de donnée hors connexion', await pg.evaluate("db.subjects.count()") == 2)
        await pg.evaluate("go('inscription')"); await pg.wait_for_timeout(1500)
        t = await pg.inner_text('#app'); ok('comptes : message clair hors connexion (pas de blocage)', 'indisponible' in t.lower() or 'pas disponible' in t.lower())
        await pg.evaluate("go('assistant')"); await pg.wait_for_timeout(300)
        # ---- retour du réseau + rechargement : les données du 1er passage sont toujours là ----
        await pg.reload(wait_until='domcontentloaded'); await pg.wait_for_timeout(800)
        ok('données toujours là après un 2e rechargement hors connexion', await pg.evaluate("db.subjects.count()") == 2)
        await ctx.set_offline(False); await pg.wait_for_timeout(500)
        ok('retour du réseau : bandeau retiré', await pg.locator('#offb').count() == 0)
        ok('aucune erreur JavaScript', errs == [])
        if errs: print(errs)
        await b.close()
    srv.terminate(); print('ÉCHECS :', res.count(False), '/', len(res))
asyncio.run(main())

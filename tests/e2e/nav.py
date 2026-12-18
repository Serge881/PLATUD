"""Navigation (retour vers la page précédente, bouton retour du téléphone), défilement conservé, niveaux techniques G1/G2 sur 3 ans,
configuration légale, photos désactivables, écran d'erreur."""
import asyncio, os
from playwright.async_api import async_playwright
HERE = os.path.dirname(os.path.abspath(__file__)); ROOT = os.path.abspath(os.path.join(HERE, '..', '..')); URL = 'file://' + ROOT + '/index.html'
res = []
def ok(n, c): res.append(c); print('PASS' if c else 'FAIL', n, flush=True)
async def page(b, init='', w=390, h=700):
    ctx = await b.new_context(viewport={'width': w, 'height': h}); ctx.set_default_timeout(6000)
    await ctx.add_init_script("localStorage.setItem('educi_consent','{\"v\":1,\"fonts\":false}');")
    if init: await ctx.route('**/config.js', lambda r: r.fulfill(body=init, content_type='text/javascript'))
    pg = await ctx.new_page(); pg.errs = []
    pg.on('pageerror', lambda e: pg.errs.append(str(e))); pg.on('dialog', lambda d: asyncio.ensure_future(d.accept()))
    await pg.goto(URL, wait_until='domcontentloaded'); await pg.wait_for_timeout(700); await pg.click('#splash'); await pg.wait_for_timeout(500)
    return pg
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch()
        pg = await page(b)
        R = lambda: pg.evaluate('S.route')
        await pg.evaluate("set('parcours','general');set('niveau','Terminale');set('serie','C');set('prenom','Awa');db.subjects.add({id:'s1',name:'Maths',coef:2})"); await pg.wait_for_timeout(300)
        await pg.evaluate("goTab('tableau')"); await pg.wait_for_timeout(400)
        # ---------- défilement conservé ----------
        await pg.evaluate("(async()=>{for(let i=0;i<25;i++)await db.homework.add({id:'h'+i,subject:'Maths',text:'Devoir '+i,due:'2030-01-01',done:false})})()"); await pg.wait_for_timeout(400)
        await pg.evaluate("go('devoirs')"); await pg.wait_for_timeout(500)
        ok('arrivée sur une nouvelle page : en haut', await pg.evaluate("scrollY") == 0)
        await pg.evaluate("window.scrollTo(0,900)"); await pg.wait_for_timeout(200); y0 = await pg.evaluate("scrollY")
        await pg.locator('input[type=checkbox]').nth(20).check(); await pg.wait_for_timeout(500)
        ok(f'cocher un devoir ne ramène PAS en haut (y={y0})', await pg.evaluate("scrollY") > 600)
        # ---------- retour vers la page précédente ----------
        await pg.evaluate("goTab('profil')"); await pg.wait_for_timeout(300)
        await pg.click('.menu:has-text("Matières")'); await pg.wait_for_timeout(300); ok('profil → matières', await R() == 'matieres')
        await pg.click('header .back'); await pg.wait_for_timeout(300); ok('flèche retour : revient à Profil (page précédente)', await R() == 'profil')
        await pg.evaluate("goTab('tableau')"); await pg.wait_for_timeout(300)
        await pg.click('.tile:has-text("Mes notes")'); await pg.wait_for_timeout(300)
        await pg.evaluate("go('objectif')"); await pg.wait_for_timeout(300)
        await pg.click('header .back'); await pg.wait_for_timeout(300); ok('objectif → retour : Résultats (et non une page au hasard)', await R() == 'notes')
        await pg.evaluate("goTab('tableau')"); await pg.wait_for_timeout(300)
        await pg.evaluate("go('devoirs')"); await pg.wait_for_timeout(300); await pg.evaluate("go('planning')"); await pg.wait_for_timeout(300); await pg.evaluate("go('parametres')"); await pg.wait_for_timeout(300)
        await pg.click('header .back'); await pg.wait_for_timeout(300); ok('parcours devoirs → planning → paramètres : retour = planning', await R() == 'planning')
        await pg.click('header .back'); await pg.wait_for_timeout(300)
        ok('puis retour = devoirs', await R() == 'devoirs')
        # défilement restauré au retour
        await pg.evaluate("window.scrollTo(0,700)"); await pg.wait_for_timeout(200)
        await pg.evaluate("go('planning')"); await pg.wait_for_timeout(300); await pg.evaluate("history.back()"); await pg.wait_for_timeout(500)
        ok('retour par le bouton du téléphone : page précédente', await R() == 'devoirs')
        ok('position de défilement retrouvée au retour', await pg.evaluate("scrollY") > 500)
        # retour du téléphone avec une fenêtre ouverte : ferme la fenêtre d'abord
        await pg.evaluate("go('matieres')"); await pg.wait_for_timeout(300); await pg.evaluate("void addSub()"); await pg.wait_for_timeout(300)
        ok('fenêtre ouverte', await pg.locator('.modal').count() == 1)
        await pg.evaluate("history.back()"); await pg.wait_for_timeout(400)
        ok('retour du téléphone : ferme la fenêtre sans quitter la page', await pg.locator('.modal').count() == 0 and await R() == 'matieres')
        # après enregistrement d'un formulaire : le retour ne repasse pas par le formulaire
        await pg.evaluate("goTab('profil')"); await pg.wait_for_timeout(300); await pg.click('.menu:has-text("Profil scolaire")'); await pg.wait_for_timeout(300)
        await pg.fill('#pn', 'Awa'); await pg.click('button:has-text("Enregistrer")'); await pg.wait_for_timeout(500)
        ok('après « Enregistrer » : retour sur Profil', await R() == 'profil')
        ok('onglet du bas : pile vide (pas de flèche retour)', await pg.locator('header .back').count() == 0)
        # ---------- enseignement technique ----------
        pg2 = await page(b)
        await pg2.evaluate("db.kv.clear();goTab('niveau')"); await pg2.wait_for_timeout(500)
        await pg2.click('.tabs div:has-text("Technique")'); await pg2.wait_for_timeout(300)
        chips = await pg2.locator('.chip').all_inner_texts()
        ok('technique : 6 choix (G1 et G2 × 3 années)', len(chips) == 6 and sum('3e année' in c for c in chips) == 2 and sum('Secrétariat' in c for c in chips) == 3 and sum('Comptabilité' in c for c in chips) == 3)
        await pg2.click('.chip:has-text("G1 Secrétariat · 3e année")'); await pg2.click('button:has-text("OK")'); await pg2.wait_for_timeout(600)
        ok('G1 : saisie des matières à la première arrivée', await pg2.evaluate('S.route') == 'matieres')
        await pg2.click('button:has-text("Continuer")'); await pg2.wait_for_timeout(500)
        t = await pg2.inner_text('#app'); ok('3e année G1 : page dédiée avec le BT', 'Secrétariat' in t and '3e année' in t and 'Annales du BT' in t)
        ok('niveau enregistré', await pg2.evaluate("get('niveau')") == 'G1 3e année')
        await pg2.evaluate("set('niveau','G2 1re année');goTab('tableau')"); await pg2.wait_for_timeout(600)
        t = await pg2.inner_text('#app'); ok('1re année G2 : pas d\'annales (le BT est en 3e année)', 'Comptabilité' in t and 'Annales du' not in t)
        await pg2.evaluate("set('niveau','G2');goTab('tableau')"); await pg2.wait_for_timeout(300)
        await pg2.reload(wait_until='domcontentloaded'); await pg2.wait_for_timeout(900)
        ok('anciennes données « G2 » migrées vers « G2 1re année »', await pg2.evaluate("get('niveau')") == 'G2 1re année')
        # ---------- publication : configuration légale, photos, erreurs ----------
        init = "window.PLATUD_LEGAL={nom:'Association Platud',adresse:'Abidjan',email:'contact@platud.ci',directeur:'S. K.',hebergeur:'Hébergeur SA',titulaireDroits:'Association Platud',photosRights:true,reviewed:true};window.PLATUD_PHOTOS=false;"
        pg3 = await page(b, init)
        await pg3.evaluate("go('mentions')"); await pg3.wait_for_timeout(400); t = await pg3.inner_text('#app')
        ok('mentions légales remplies depuis la configuration', 'Association Platud' in t and 'contact@platud.ci' in t and 'À COMPLÉTER' not in t)
        ok('plus de bandeau « version provisoire » une fois relu', 'Version provisoire' not in t)
        await pg3.evaluate("go('privacy')"); await pg3.wait_for_timeout(300); t = await pg3.inner_text('#app'); ok('confidentialité : e-mail de contact affiché', 'contact@platud.ci' in t and 'À COMPLÉTER' not in t)
        await pg3.evaluate("set('parcours','general');set('niveau','6e');goTab('tableau')"); await pg3.wait_for_timeout(600)
        ok('photos désactivées : aucune photo, illustrations dessinées', await pg3.locator('.ph.art img').count() == 0 and await pg3.locator('.ph.art svg').count() >= 1)
        pg4 = await page(b)
        await pg4.evaluate("go('mentions')"); await pg4.wait_for_timeout(300); ok('sans configuration : champs à compléter visibles + bandeau provisoire', 'À COMPLÉTER' in await pg4.inner_text('#app') and 'Version provisoire' in await pg4.inner_text('#app'))
        await pg4.evaluate("P.bug=async()=>{throw new Error('test')};go('bug')"); await pg4.wait_for_timeout(500)
        t = await pg4.inner_text('#app'); ok('erreur inattendue : écran d\'aide au lieu d\'une page blanche', 'Une erreur est survenue' in t and 'Retour à l\'accueil' in t)
        await pg4.click('button:has-text("Retour à l\'accueil")'); await pg4.wait_for_timeout(400); ok('…et retour possible', await pg4.evaluate('S.route') == 'tableau')
        ok('aucune erreur JavaScript non gérée', pg.errs == [] and pg2.errs == [] and pg3.errs == [] and pg4.errs == [])
        if pg.errs + pg2.errs + pg3.errs + pg4.errs: print(pg.errs + pg2.errs + pg3.errs + pg4.errs)
        await b.close()
    print('ÉCHECS :', res.count(False), '/', len(res))
asyncio.run(main())

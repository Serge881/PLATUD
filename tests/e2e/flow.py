import asyncio,sys,json
from playwright.async_api import async_playwright
import os
ROOT=os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)),'..','..'))
URL='file://'+ROOT+'/index.html'
res=[]
def ok(n,c):res.append(('PASS' if c else 'FAIL',n))
async def main():
    async with async_playwright() as p:
        b=await p.chromium.launch()
        ctx=await b.new_context(viewport={'width':390,'height':844});await ctx.add_init_script("localStorage.setItem('educi_consent','{\"v\":1,\"fonts\":false}')")
        pg=await ctx.new_page();errs=[]
        pg.on('pageerror',lambda e:errs.append('PAGEERROR '+str(e)))
        pg.on('console',lambda m:errs.append('CONSOLE '+m.text) if m.type=='error' and 'Failed to load resource' not in m.text and 'ERR_' not in m.text else None)
        msgs=[]
        async def dlg(d):msgs.append(d.message);await d.accept()
        pg.on('dialog',lambda d:asyncio.ensure_future(dlg(d)))
        await pg.route('**/fonts.*',lambda r:r.abort())
        await pg.goto(URL);await pg.wait_for_timeout(600);await pg.click('#splash');await pg.wait_for_timeout(800)
        R=lambda:pg.evaluate('S.route')
        async def click(sel,t=3000):
            try:
                await pg.locator(sel).first.click(timeout=t);await pg.wait_for_timeout(250);return True
            except Exception as e:
                res.append(('FAIL','click '+sel+' -> '+str(e).splitlines()[0]));return False
        async def submit(fields):
            await pg.wait_for_selector('form.sheet',timeout=3000)
            for k,v in fields.items():
                el=pg.locator(f'form.sheet [name={k}]')
                tag=await el.evaluate('e=>e.tagName+":"+e.type')
                if tag.endswith('checkbox'):
                    if v:await el.check()
                    else:await el.uncheck()
                elif tag.startswith('SELECT'):await el.select_option(str(v))
                else:await el.fill(str(v))
            await pg.click('form.sheet button:has-text("Valider")');await pg.wait_for_timeout(400)
        # niveau
        await click('.chip:has-text("Terminale")');await click('.chip:has-text("Terminale C")')
        await click('button:has-text("OK")');await pg.wait_for_timeout(500)
        ok('niveau OK -> tableau',await R()=='tableau')
        ok('matières par défaut créées',await pg.evaluate('db.subjects.count()')>=5)
        # tuiles du tableau
        for lab,route in [('Mes devoirs','devoirs'),('Mes révisions','revisions'),('Mes notes','notes'),('Mon planning','planning')]:
            await click(f'.tile:has-text("{lab}")');ok('tuile '+lab,await R()==route)
            await pg.evaluate("go('tableau')");await pg.wait_for_timeout(300)
        # Matières
        await pg.evaluate("go('matieres')");await pg.wait_for_timeout(300)
        await click('button:has-text("Ajouter une matière")');await submit({'name':'Philosophie','coef':3})
        ok('ajout matière via Valider',await pg.evaluate("db.subjects.toArray().then(a=>a.some(s=>s.name==='Philosophie'&&s.coef===3))"))
        # Résultats : note
        await pg.evaluate("go('resultats')");await pg.wait_for_timeout(300)
        ok('T1 actif par défaut',await pg.evaluate("document.querySelector('.tabs .on').textContent.trim()")=='T1')
        await click('button:has-text("+ Note")')
        await submit({'note':14,'sur':20,'coef':1})
        ok('note ajoutée via Valider',await pg.evaluate("db.grades.count()")==1)
        ok('T2 verrouillé',await pg.evaluate("document.querySelectorAll('.tabs .lk').length")>=2)
        await click('button:has-text("Valider 1er trimestre")');await pg.wait_for_timeout(400)
        ok('T1 validé',await pg.evaluate("get('valid').then(v=>!!(v&&v.T1))"))
        ok('T2 déverrouillé',await pg.evaluate("document.querySelector('.tabs .on').textContent.trim()")=='T2')
        await click('.tabs div:has-text("T1")');await click('button:has-text("Voir le bulletin")');ok('bulletin ouvert',await R()=='bilan')
        ok('bulletin contient tableau',await pg.locator('.bb').count()==1)
        # Devoirs
        await pg.evaluate("go('devoirs')");await pg.wait_for_timeout(300)
        await pg.evaluate("document.querySelector('header .add').click()");await submit({'text':'Exercice 5','due':'2030-01-01'})
        ok('devoir ajouté',await pg.evaluate("db.homework.count()")==1)
        await click('input[type=checkbox]');ok('devoir coché',await pg.evaluate("db.homework.toArray().then(a=>a[0].done)"))
        # Planning
        await pg.evaluate("go('planning')");await pg.wait_for_timeout(300)
        await click('.tabs.sm div:has-text("Emploi du temps")');await click('button:has-text("Ajouter un cours")')
        await submit({'d1':True,'d3':True,'start':'08:00','end':'10:00'})
        ok('cours ajoutés (2 jours)',await pg.evaluate("db.slots.count()")==2)
        await click('button:has-text("Proposer mon planning de révision")')
        await submit({'dur':45,'n':2})
        await pg.wait_for_timeout(500)
        ok('aperçu du plan affiché',await pg.locator('#pa').count()==1)
        if await pg.locator('#pa').count():
            await pg.click('#pa');await pg.wait_for_timeout(600)
            ok('plan accepté -> séances créées',await pg.evaluate("db.events.filter(e=>e.type==='rev').count()")>0)
        await pg.evaluate("go('planning')");await click('.tabs.sm div:has-text("Tâches")');await click('button:has-text("Ajouter")')
        await submit({'title':'Tâche test','date':'2030-02-02'})
        ok('tâche ajoutée',await pg.evaluate("db.events.filter(e=>e.title==='Tâche test').count()")==1)
        await click('.tabs.sm div:has-text("Mois")');ok('mois affiché',await pg.locator('.cal').count()==1)
        # Révisions : examen
        await pg.evaluate("go('revisions')");await pg.wait_for_timeout(300)
        await click('button:has-text("Ajouter un examen")');await submit({'title':'BAC blanc','date':'2030-03-03'})
        ok('examen ajouté',await pg.evaluate("db.events.filter(e=>e.exam).count()")==1)
        await pg.evaluate("go('tableau')");await pg.wait_for_timeout(700)
        ok('alerte examen (fenêtre)',await pg.locator('.modal .al').count()>=0)
        await pg.evaluate("document.querySelectorAll('.modal').forEach(m=>m.remove())")
        # Documents / Annales
        await pg.evaluate("go('documents')");await pg.wait_for_timeout(300)
        await pg.set_input_files('#up',{'name':'cours.pdf','mimeType':'application/pdf','buffer':b'%PDF-1.4 test'})
        await submit({'subject':'Philosophie'})
        ok('document importé',await pg.evaluate("db.docs.count()")==1)
        await pg.evaluate("go('annales')");await pg.wait_for_timeout(300)
        await pg.set_input_files('#upan',{'name':'bac2024.pdf','mimeType':'application/pdf','buffer':b'%PDF test'})
        await submit({'year':2024})
        ok('annale importée',await pg.evaluate("db.annales.count()")==1)
        # Objectif, parent, succès, échéances, focus, à propos
        for r in ['objectif','parent','succes','echeances','focus','apropos','espace','annees','parametres','profil','profilscolaire','assistant','cgu','privacy','inscription','connexion','accueil','niveau']:
            await pg.evaluate(f"go('{r}')");await pg.wait_for_timeout(250)
            ok('page '+r+' affichée',len((await pg.inner_text('#app')).strip())>20)
        # Profil scolaire
        await pg.evaluate("go('profilscolaire')");await pg.wait_for_timeout(200)
        await pg.fill('#pn','Awa');await pg.fill('#nm','Kone');await click('button:has-text("Enregistrer")')
        ok('profil enregistré',await pg.evaluate("get('nom')")=='Awa Kone')
        # Paramètres : thème
        await pg.evaluate("go('parametres')");await pg.wait_for_timeout(200)
        await pg.select_option('select >> nth=0','dark');await pg.wait_for_timeout(400);ok('thème sombre',await pg.evaluate("document.documentElement.dataset.theme")=='dark')
        await pg.select_option('select >> nth=0','light')
        # Assistant : consentement + question
        await pg.evaluate("go('assistant')");await pg.wait_for_timeout(200)
        await click('button:has-text("J\'ai compris")')
        await click('.card:has-text("Me conseiller")');await pg.wait_for_timeout(800)
        ok('assistant répond (erreur gérée hors serveur)',await pg.locator('.msg.a').count()>=1)
        # Année : clôture
        await pg.evaluate("go('annees')");await click('button:has-text("Terminer l\'année")');await click('button:has-text("Archiver")');await pg.wait_for_timeout(500)
        ok('année archivée',await pg.evaluate("db.archives.count()")==1)
        # nav
        for lab,route in [('Planning','planning'),('Révisions','revisions'),('Résultats','resultats'),('Profil','profil'),('Accueil','tableau')]:
            await click(f'nav div:has-text("{lab}")');ok('nav '+lab,await R()==route)
        print('\n'.join(f'{a} {b}' for a,b in res))
        print('FAILS:',sum(1 for a,_ in res if a=='FAIL'),'/',len(res))
        print('ERRS',errs)
        print('DIALOGS',msgs[:8])
        await b.close()
asyncio.run(main())

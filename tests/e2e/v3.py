# Parcours navigateur des fonctions de la version 3.0
import asyncio, os, json
from playwright.async_api import async_playwright
ROOT = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..'))
URL = 'file://' + ROOT + '/index.html'
res = []
def ok(n, c): res.append(('PASS' if c else 'FAIL', n))

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch()
        ctx = await b.new_context(viewport={'width': 390, 'height': 844})
        await ctx.add_init_script("localStorage.setItem('educi_consent','{\"v\":1,\"fonts\":false}')")
        pg = await ctx.new_page(); errs = []
        pg.on('pageerror', lambda e: errs.append('PAGEERROR ' + str(e)))
        pg.on('console', lambda m: errs.append('CONSOLE ' + m.text) if m.type == 'error' and 'Failed to load resource' not in m.text and 'ERR_' not in m.text else None)
        msgs = []
        async def dlg(d): msgs.append(d.message); await d.accept()
        pg.on('dialog', lambda d: asyncio.ensure_future(dlg(d)))
        await pg.route('**/fonts.*', lambda r: r.abort())
        await pg.goto(URL); await pg.wait_for_timeout(600); await pg.click('#splash'); await pg.wait_for_timeout(800)
        ev = lambda s: pg.evaluate(s)
        async def click(sel, t=3000):
            try:
                await pg.locator(sel).first.click(timeout=t); await pg.wait_for_timeout(250); return True
            except Exception as e:
                res.append(('FAIL', 'click ' + sel + ' -> ' + str(e).splitlines()[0])); return False
        async def submit(fields):
            await pg.wait_for_selector('form.sheet', timeout=3000)
            for k, v in fields.items():
                el = pg.locator(f'form.sheet [name={k}]')
                tag = await el.evaluate('e=>e.tagName+":"+e.type')
                if tag.endswith('checkbox'):
                    await (el.check() if v else el.uncheck())
                elif tag.startswith('SELECT'): await el.select_option(str(v))
                else: await el.fill(str(v))
            await pg.click('form.sheet button:has-text("Valider")'); await pg.wait_for_timeout(400)
        async def go(r): await ev(f"go('{r}')"); await pg.wait_for_timeout(350)

        await click('.chip:has-text("Terminale")'); await click('.chip:has-text("Terminale C")')
        await click('button:has-text("OK")'); await pg.wait_for_timeout(500)
        T = await ev('today()')
        names = await ev('db.tables.map(t=>t.name)')
        ok('nouvelles tables présentes', all(x in names for x in ['quizzes', 'tries', 'focus']))

        # matières : objectif, couleur, icône
        await go('matieres')
        await click('.card:has-text("Mathématiques") [onclick^="editSub"]')
        await submit({'objective': 15, 'color': '#1f5fa8', 'icon': 'calcul'})
        m = await ev("db.subjects.toArray().then(a=>a.find(s=>s.name==='Mathématiques'))")
        ok('objectif et couleur enregistrés', m['objective'] == 15 and m['color'] == '#1f5fa8' and m['icon'] == 'calcul')
        ok('objectif affiché sur la matière', 'objectif 15' in (await pg.inner_text('#app')))
        # renommer une matière met à jour les devoirs
        await ev("db.homework.add({id:'h0',subject:'Anglais',text:'x',due:'',done:false})")
        await click('.card:has-text("Anglais") [onclick^="editSub"]'); await submit({'name': 'Anglais LV1'})
        ok('renommage suit dans les devoirs', await ev("db.homework.get('h0').then(h=>h.subject)") == 'Anglais LV1')
        await ev("db.homework.delete('h0')")

        # bibliothèque
        await go('documents')
        ok('page bibliothèque', 'Bibliothèque' in (await pg.inner_text('header')))
        await pg.set_input_files('#up', [{'name': 'maths-chap1.pdf', 'mimeType': 'application/pdf', 'buffer': b'%PDF-1.4 a'},
                                         {'name': 'photo-tableau.png', 'mimeType': 'image/png', 'buffer': b'png'}])
        await submit({'subject': 'Mathématiques'}); await submit({'subject': 'Français'})
        ok('deux documents importés', await ev('db.docs.count()') == 2)
        await click('.doc:has-text("maths-chap1") [onclick^="editDoc"]')
        await submit({'tags': 'formules, chapitre 1', 'source': 'Cours de M. Koné', 'droits': 'verifier'})
        d = await ev("db.docs.toArray().then(a=>a.find(x=>x.name==='maths-chap1.pdf'))")
        ok('source, étiquettes et droits enregistrés', d['source'] == 'Cours de M. Koné' and d['droits'] == 'verifier' and 'formules' in d['tags'])
        ok('alerte droits à vérifier', 'Droits à vérifier' in (await pg.inner_text('#bl')))
        await click('.doc:has-text("maths-chap1") [aria-label^="Ajouter aux favoris"]')
        ok('favori', await ev("db.docs.toArray().then(a=>a.filter(x=>x.fav).length)") == 1)
        await pg.fill('#bq', 'formules'); await pg.wait_for_timeout(200)
        ok('recherche par étiquette', await ev("document.querySelectorAll('#bl .doc:not([hidden])').length") == 1)
        await pg.fill('#bq', 'accents é'); await pg.wait_for_timeout(200)
        ok('recherche sans résultat', await ev("document.querySelectorAll('#bl .doc:not([hidden])').length") == 0)
        await pg.fill('#bq', '')
        await pg.select_option('select[aria-label=Type]', 'Image'); await pg.wait_for_timeout(200)
        ok('filtre par type', await ev("document.querySelectorAll('#bl .doc:not([hidden])').length") == 1)
        await pg.select_option('select[aria-label=Type]', '')

        # devoirs
        await go('devoirs')
        docid = await ev("db.docs.toArray().then(a=>a[0].id)")
        for t, d_, pr in [('Exercice en retard', '2020-01-01', 'normale'), ('Pour aujourd\'hui', T, 'basse'), ('Plus tard', '2099-01-01', 'haute')]:
            await ev("document.querySelector('header .add').click()")
            await submit({'text': t, 'due': d_, 'prio': pr, 'docId': docid})
        ok('trois devoirs', await ev('db.homework.count()') == 3)
        txt = await pg.inner_text('#app')
        ok('onglet Urgents compte 2', 'Urgents (2)' in txt)
        ok('retard signalé', 'En retard' in txt)
        await click('.tabs.sm div:has-text("Urgents")')
        ok('vue urgent', await ev("document.querySelectorAll('main .card.row').length") == 2)
        await click('.tabs.sm div:has-text("À faire")')
        await pg.select_option('main select', 'priorite'); await pg.wait_for_timeout(300)
        first = await ev("document.querySelector('main .card.row').innerText")
        ok('tri par priorité', 'Plus tard' in first)
        await click('.card.row:has-text("Plus tard") [onclick^="editHw"]')
        await submit({'status': 'en cours'})
        ok('statut modifié', await ev("db.homework.toArray().then(a=>a.find(h=>h.text==='Plus tard').status)") == 'en cours')
        ok('document joint affiché', 'maths-chap1' in (await pg.inner_text('#app')) or 'photo-tableau' in (await pg.inner_text('#app')))
        await click('.card.row:has-text("Pour aujourd") input[type=checkbox]')
        ok('devoir terminé avec date', await ev("db.homework.toArray().then(a=>a.find(h=>h.text.startsWith('Pour')).doneAt)") == T)

        # quiz
        await go('quiz')
        await click('button:has-text("Nouveau quiz")'); await submit({'title': 'Fractions', 'subject': 'Mathématiques', 'limit': 5})
        ok('quiz créé, page d\'édition', await ev('S.route') == 'quizedit')
        await click('button:has-text("Ajouter une question")')
        await submit({'type': 'qcm', 'q': '1/2 + 1/2 = ?', 'o0': '1', 'o1': '2', 'o2': '1/4', 'good': 0})
        await click('button:has-text("Ajouter une question")')
        await submit({'type': 'court', 'q': 'Capitale de la Côte d\'Ivoire ?', 'ans': 'Yamoussoukro|Abidjan (économique)'})
        await click('button:has-text("Ajouter une question")')
        await submit({'type': 'qcm', 'q': 'Invalide', 'o0': 'a', 'o1': '', 'good': 0})
        ok('QCM invalide refusé', any('au moins' in m for m in msgs))
        n = await ev("db.quizzes.toArray().then(a=>a[0].questions.length)")
        ok('deux questions enregistrées', n == 2)
        await go('quiz')
        await click('button:has-text("Examen blanc")')
        ok('examen : minuteur affiché', await pg.locator('#qt').count() == 1)
        await click('.card:has-text("A.")')
        ok('examen : pas de correction immédiate', 'Bonne réponse' not in (await pg.inner_text('#app')))
        await click('button:has-text("Suivant")')
        await pg.fill('#qa', 'yamoussoukro'); await click('button:has-text("Valider")')
        await click('button:has-text("Terminer")')
        await pg.wait_for_timeout(500)
        t = await ev("db.tries.toArray().then(a=>a[0])")
        ok('résultat 2/2 enregistré', t and t['score'] == 2 and t['total'] == 2 and t['mode'] == 'examen')
        ok('page résultat', await ev('S.route') == 'quizfin' and '2 / 2' in (await pg.inner_text('#app')))
        # entraînement avec erreur, puis réponse acceptée à la main
        await go('quiz'); await click('button:has-text("Entraînement")')
        await click('.card:has-text("B.")'); ok('entraînement : correction immédiate', 'Mauvaise réponse' in (await pg.inner_text('#app')))
        await click('button:has-text("Question suivante")')
        await pg.fill('#qa', 'Paris'); await click('button:has-text("Valider")'); await click('button:has-text("Voir mon résultat")')
        await pg.wait_for_timeout(400)
        ok('score 0/2', await ev("db.tries.toArray().then(a=>a.sort((x,y)=>y.at-x.at)[0].score)") == 0)
        await click('button:has-text("Ma réponse était juste")')
        ok('validation manuelle', await ev("db.tries.toArray().then(a=>a.sort((x,y)=>y.at-x.at)[0].score)") == 1)
        # carte -> quiz
        await ev("db.cards.add({id:'c1',front:'Aire du cercle ?',back:'pi r2',subject:'Mathématiques',ease:2.5,interval:0,reps:0,lapses:0,due:'2020-01-01'})")
        await go('quiz'); await click('button:has-text("À partir de mes cartes")'); await submit({'n': 5})
        ok('quiz depuis les cartes', await ev("db.quizzes.toArray().then(a=>a.some(q=>q.questions[0].type==='carte'))"))
        # import valide et invalide
        await go('quiz')
        good = json.dumps({'title': 'Importé', 'questions': [{'type': 'qcm', 'q': 'q', 'options': ['a', 'b'], 'ans': 1}]}).encode()
        await pg.set_input_files('#qimp', {'name': 'q.json', 'mimeType': 'application/json', 'buffer': good}); await pg.wait_for_timeout(500)
        ok('import quiz valide', await ev("db.quizzes.toArray().then(a=>a.some(q=>q.title==='Importé'))"))
        await pg.set_input_files('#qimp', {'name': 'q.json', 'mimeType': 'application/json', 'buffer': b'{"questions":[{"type":"qcm","q":"x","options":["a"],"ans":5}]}'}); await pg.wait_for_timeout(400)
        ok('import quiz invalide refusé', any('pas un quiz' in m for m in msgs))
        await go('quizhisto'); ok('historique', await pg.locator('.card:has-text("Fractions")').count() >= 2)

        # chronomètre
        await go('focus')
        await ev("tmPreset(1,1,2)"); await pg.wait_for_timeout(300)
        ok('durée réglée', '01:00' in (await pg.inner_text('#tmt')))
        await pg.select_option('main select >> nth=0', 'Mathématiques')
        await click('button:has-text("Démarrer")')
        await ev("window.__o=Date.now;Date.now=()=>window.__o()+70000"); await pg.wait_for_timeout(900)
        await ev("Date.now=window.__o")
        ok('séance enregistrée avec la matière', await ev("db.focus.toArray().then(a=>a.length===1&&a[0].subject==='Mathématiques'&&a[0].minutes===1)"))
        ok('alarme affichée à la fin du temps', await pg.locator('#alarme').count() == 1)
        await click('#alarme button')
        ok('alarme arrêtée', await pg.locator('#alarme').count() == 0)
        ok('retour à zéro après la fin', '00:00' in (await pg.inner_text('#tmt')))

        # conflits d'horaires
        wd = await ev('new Date().getDay()')
        await ev(f"db.slots.add({{id:'s1',subject:'Maths',day:{wd},start:'08:00',end:'10:00'}})")
        await ev(f"db.slots.add({{id:'s2',subject:'Physique',day:{wd},start:'09:00',end:'11:00'}})")
        await ev(f"db.slots.add({{id:'s3',subject:'Français',day:{wd},start:'10:00',end:'12:00'}})")
        await ev(f"db.slots.add({{id:'s4',subject:'Anglais',day:{wd},start:'12:00',end:'13:00'}})")  # colle au cours précédent sans le chevaucher
        c = await ev('conflictsAhead().then(c=>c.length)')
        ok('deux chevauchements (Maths/Physique, Physique/Français)', c == 2)
        await go('planning'); ok('alerte dans le planning', 'se chevauchent' in (await pg.inner_text('#app')))

        # tableau de bord
        await ev("db.subjects.toArray().then(a=>db.grades.add({id:'g1',subjectId:a[0].id,period:'T1',note:12,sur:20,coef:1,label:'',date:today()}))")
        await go('tableau'); await pg.wait_for_timeout(500)
        txt = await pg.inner_text('#app')
        for lab in ['À faire en priorité', 'Horaires qui se chevauchent', 'Objectifs', 'Cette semaine', 'Activité récente']:
            ok('tableau : ' + lab, lab in txt)
        # pages
        for r in ['quiz', 'quizhisto', 'focus', 'documents', 'matieres', 'devoirs', 'planning', 'revisions', 'stats']:
            await go(r); ok('page ' + r, len((await pg.inner_text('#app')).strip()) > 20)
        await go('revisions'); ok('carte quiz sur Révisions', 'Quiz et examens blancs' in (await pg.inner_text('#app')))
        # thème sombre : pas de plantage
        await ev("document.documentElement.dataset.theme='dark'"); await go('tableau'); await go('devoirs')
        await pg.screenshot(path=os.environ.get('V3_SHOT', '/tmp/v3-devoirs.png'))
        ok('aucune erreur JavaScript', not errs)
        if errs: print(errs[:5])
        await b.close()
    f = [r for r in res if r[0] == 'FAIL']
    for r in res: print(*r)
    print(f'ÉCHECS : {len(f)} / {len(res)}')
    raise SystemExit(1 if f else 0)
asyncio.run(main())

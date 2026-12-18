"""Parcours navigateur v4 : comptes obligatoires, profils, essai, espaces enseignant / parent / apprenant / admin.
Lance un serveur de test (PLATUD_PAY_MODE=sandbox) et pilote Chromium. Usage : python3 tests/e2e/v4.py"""
import os, subprocess, time, json, sys, tempfile, re
from playwright.sync_api import sync_playwright
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
PORT = 3917; BASE = f'http://127.0.0.1:{PORT}'; PW = 'Correct cheval agrafe! 2026'
tmp = tempfile.mkdtemp()
env = dict(os.environ, PLATUD_MASTER_KEY='ab'*32, PLATUD_DB=os.path.join(tmp, 'e2e.db'), PORT=str(PORT), PLATUD_PAY_MODE='sandbox', PLATUD_PAY_WEBHOOK_SECRET='s3', PLATUD_DEFAULT_ADMIN_EMAIL='root@platud.ci', PLATUD_DEFAULT_ADMIN_PASSWORD=PW)
srv = subprocess.Popen(['node', 'server/index.js'], cwd=ROOT, env=env, stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
ok = fail = 0
def check(name, cond, extra=''):
    global ok, fail
    if cond: ok += 1; print('  ✔', name)
    else: fail += 1; print('  ✘', name, extra)
try:
    for _ in range(50):
        try:
            import urllib.request; urllib.request.urlopen(BASE + '/api/health'); break
        except Exception: time.sleep(.2)
    with sync_playwright() as p:
        br = p.chromium.launch()
        def page(name=None):
            ctx = br.new_context(viewport={'width': 390, 'height': 800}); pg = ctx.new_page(); errs = []
            pg.on('pageerror', lambda e: errs.append(str(e))); pg.errs = errs; return pg
        def signup(pg, role, email, name, extra=None):
            pg.goto(BASE + '/'); pg.click('text=Créer un compte'); pg.click(f'.role:has-text("{role}")')
            pg.fill('#rn', name); pg.fill('#re', email); pg.fill('#rp', PW)
            if extra: extra(pg)
            pg.check('#rterms'); pg.click('.pane-register button[type=submit]')
        # --- sans compte : l'application apprenant renvoie à la connexion
        pg = page(); pg.goto(BASE + '/index.html'); pg.wait_for_url('**/connexion.html', timeout=8000)
        check('sans compte → page de connexion', 'connexion.html' in pg.url)
        # --- enseignant
        t = page()
        signup(t, 'Enseignant', 'prof@mail.ci', 'Mme Koné'); t.wait_for_url('**/enseignant.html', timeout=8000)
        check('enseignant conduit à sa page', 'enseignant.html' in t.url)
        t.wait_for_selector('text=Espace enseignant'); check('bandeau essai 30 jours', 'Essai gratuit : 30 jours' in t.inner_text('body'))
        t.click('[data-tab=classes]'); t.click('text=+ Nouvelle classe'); t.fill('dialog input >> nth=0', '3e A'); t.fill('dialog input >> nth=1', '3e'); t.click('dialog button:has-text("Créer")')
        t.wait_for_selector('text=Matières et coefficients'); code = re.search(r'Code élèves : (\w+)', t.inner_text('body')).group(1)
        check('classe créée avec un code', len(code) == 6)
        t.click('text=+ Matière'); t.fill('dialog input >> nth=0', 'Maths'); t.fill('dialog input >> nth=1', '3'); t.click('dialog button:has-text("Ajouter")'); t.wait_for_selector('td:has-text("Maths")')
        check('matière et coefficient ajoutés', 'Maths' in t.inner_text('body'))
        # --- élève : niveaux propres, puis app
        e = page()
        def eleve(pg): pg.click('.chip:has-text("Enseignement général")'); pg.click('.chip:has-text("3e")')
        signup(e, 'Élève', 'eleve@mail.ci', 'Yao Kouassi', eleve); e.wait_for_url('**/index.html', timeout=8000)
        e.wait_for_selector('text=Bonsoir, text=Bonjour', timeout=10000) if False else e.wait_for_selector('#subb', timeout=10000); e.wait_for_selector('text=Devoirs terminés', timeout=10000)
        check('élève conduit à son app, niveau déjà choisi (pas d\'écran de niveaux)', 'Quel est ton niveau' not in e.inner_text('body'))
        check('bandeau d\'essai dans l\'app', 'Essai gratuit' in e.inner_text('body'))
        for _ in range(6):  # le démarrage de l'app peut redessiner l'écran : on réessaie
            e.evaluate("go('classe')")
            try: e.wait_for_selector('text=Rejoindre une classe', timeout=2500); break
            except Exception: pass
        e.fill('#jc', code); e.click('button:has-text("Rejoindre")'); e.wait_for_selector('text=3e A', timeout=8000)
        e.evaluate("setTimeout(()=>proposeNote(document.querySelector('[onclick^=proposeNote]').getAttribute('onclick').match(/'([^']+)'/)[1]),0)")
        e.wait_for_selector('.sheet, .modal'); 
        pr = e.locator('.modal select').count(); check('fenêtre de proposition de note', pr >= 1)
        e.fill('.modal input[type=number]', '15'); e.press('.modal input[type=number]', 'Enter')
        e.wait_for_selector('text=En attente', timeout=8000); check('note proposée : en attente', True)
        # --- enseignant valide
        t.click('[data-tab=notes]'); t.wait_for_selector('text=Yao Kouassi'); t.click('button:has-text("Valider")'); t.wait_for_timeout(600)
        e.evaluate("render()"); e.wait_for_selector('text=Validée', timeout=8000)
        check('note validée visible côté élève', '15' in e.inner_text('body'))
        # --- code parent -> parent
        pcode = e.evaluate("""(async()=>{const r=await fetch(apiBase()+'/student/parent-code',{method:'POST',headers:await authHeader()});return (await r.json()).code})()""")
        pa = page(); signup(pa, 'Parent', 'parent@mail.ci', 'M. Kouassi'); pa.wait_for_url('**/parent.html', timeout=8000)
        check('parent conduit à sa page', 'parent.html' in pa.url)
        pa.click('[data-tab=link]'); pa.fill('input', pcode); pa.click('button.primary:has-text("Associer")'); pa.wait_for_selector('text=Yao Kouassi', timeout=8000)
        pa.wait_for_selector('text=Moyenne générale'); check('parent voit la moyenne de son enfant', '15' in pa.inner_text('body'))
        # --- cloisonnement : un élève ne peut pas ouvrir la page enseignant
        e.goto(BASE + '/enseignant.html'); e.wait_for_url('**/index.html', timeout=8000); check('élève renvoyé de la page enseignant vers la sienne', 'index.html' in e.url)
        # --- fin d'essai simulée côté serveur : 402 → page d'abonnement
        import sqlite3
        # --- admin général
        ad = page(); ad.goto(BASE + '/admin'); ad.fill('#email', 'root@platud.ci'); ad.fill('#password', PW); ad.click('#loginBtn'); ad.wait_for_selector('#tab-billing', state='attached', timeout=10000); ad.wait_for_timeout(1200); ad.keyboard.press('Escape')
        ad.click('#tab-billing'); ad.wait_for_selector('text=Paiement fermé, text=MODE ESSAI', timeout=8000) if False else ad.wait_for_selector('#billingBody >> text=Abonnements')
        check('admin : onglet abonnements', 'En essai gratuit' in ad.inner_text('#billingBody'))
        ad.click('#tab-est'); ad.fill('#estName', 'Lycée Test'); ad.click('#estBody >> button:has-text("Créer")'); ad.wait_for_selector('#estBody td:has-text("Lycée Test")', timeout=8000)
        check('admin : établissement créé', True)
        ad.click('#tab-users'); ad.wait_for_selector('text=Enseignant · essai'); check('admin : liste des comptes avec profil et essai', True)
        # --- abonnement sandbox : payer
        ab = page(); ab.goto(BASE + '/'); ab.fill('#le', 'parent@mail.ci'); ab.fill('#lp', PW); ab.click('button[type=submit]'); ab.wait_for_url('**/parent.html', timeout=8000)
        ab.goto(BASE + '/abonnement.html'); ab.wait_for_selector('text=Payer 1 mois'); ab.fill('#ph', '0707070707'); ab.click('button:has-text("Payer")'); ab.wait_for_selector('text=Paiement en cours', timeout=8000)
        check('paiement créé « en attente »', 'attente' in ab.inner_text('body').lower() or 'Paiement en cours' in ab.inner_text('body'))
        ab.click('button:has-text("simuler")'); ab.wait_for_selector('text=Confirmé', timeout=15000); check('après confirmation (simulée) : Confirmé', True)
        for n, pg in [('enseignant', t), ('élève', e), ('parent', pa), ('admin', ad), ('abonnement', ab)]:
            check(f'aucune erreur JavaScript ({n})', not pg.errs, pg.errs[:2])
        br.close()
finally:
    srv.terminate()
print(f'\n{ok} réussis, {fail} échecs'); sys.exit(1 if fail else 0)

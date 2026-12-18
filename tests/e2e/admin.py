"""Test navigateur de /admin : compte par défaut, bandeau, fenêtre « Mon compte », changement d'adresse et de mot de passe.
Le serveur est réel (server/index.js) ; le compte par défaut vient de PLATUD_DEFAULT_ADMIN_EMAIL / _PASSWORD."""
import asyncio, os, subprocess, sys, time, tempfile, secrets, socket
from playwright.async_api import async_playwright
HERE = os.path.dirname(os.path.abspath(__file__)); ROOT = os.path.abspath(os.path.join(HERE, '..', '..'))
_s = socket.socket(); _s.bind(('127.0.0.1', 0)); PORT = _s.getsockname()[1]; _s.close()
BASE = f'http://127.0.0.1:{PORT}'
DEF_MAIL, DEF_PW = 'admin@platud.ci', 'Platud@Admin2026'
NEW_MAIL, NEW_PW = 'directeur@exemple.ci', 'Une phrase de passe très longue 2026!'
res = []
def ok(n, c):
    res.append(c); print('PASS' if c else 'FAIL', n, flush=True)

async def main():
    env = {**os.environ, 'PLATUD_MASTER_KEY': secrets.token_hex(32), 'PLATUD_DB': tempfile.mktemp(suffix='.db'), 'PORT': str(PORT),
           'PLATUD_DEFAULT_ADMIN_EMAIL': DEF_MAIL, 'PLATUD_DEFAULT_ADMIN_PASSWORD': DEF_PW}
    srv = subprocess.Popen(['node', ROOT + '/server/index.js'], env=env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    import atexit; atexit.register(srv.terminate); time.sleep(1.5)
    async with async_playwright() as p:
        b = await p.chromium.launch(); ctx = await b.new_context(viewport={'width': 1000, 'height': 800}); pg = await ctx.new_page()
        errs = []
        pg.on('pageerror', lambda e: errs.append(str(e)))
        # les « Failed to load resource » sont les refus 400/401/403 que ce test provoque exprès ; tout le reste (CSP, script) est une vraie erreur
        pg.on('console', lambda m: errs.append(m.text) if m.type == 'error' and 'Failed to load resource' not in m.text else None)
        async def login(mail, pw):
            await pg.goto(BASE + '/admin'); await pg.wait_for_selector('#login:not([hidden]), #app:not([hidden])')
            if await pg.is_visible('#login'):
                await pg.fill('#email', mail); await pg.fill('#password', pw); await pg.click('#loginBtn')
        # 1. connexion avec le compte par défaut : le bandeau et la fenêtre s'affichent
        await login(DEF_MAIL, DEF_PW)
        await pg.wait_for_selector('#app:not([hidden])')
        await pg.wait_for_selector('#credDlg[open]', timeout=5000)
        ok('connexion par défaut : la fenêtre « Mon compte » s\'ouvre toute seule', True)
        ok('bandeau « mot de passe par défaut » visible', await pg.is_visible('#mustChange'))
        await pg.screenshot(path='/tmp/admin-dialog.png')
        # 2. annuler : le bandeau reste, le bouton rouvre la fenêtre
        await pg.click('#credCancel')
        ok('annuler ferme la fenêtre, le bandeau reste', not await pg.is_visible('#credDlg') and await pg.is_visible('#mustChange'))
        await pg.click('#account'); await pg.wait_for_selector('#credDlg[open]')
        ok('le champ adresse est prérempli', await pg.input_value('#credEmail') == DEF_MAIL)
        # 3. erreurs affichées dans la fenêtre
        async def submit(): await pg.click('#credOk')
        await pg.fill('#credNext', NEW_PW); await pg.fill('#credNext2', NEW_PW + 'x'); await pg.fill('#credCurrent', DEF_PW); await submit()
        ok('mots de passe différents : message', 'identiques' in await pg.inner_text('#credErr'))
        await pg.fill('#credNext2', NEW_PW); await pg.fill('#credCurrent', 'faux'); await submit()
        await pg.wait_for_selector('#credErr:has-text("incorrect")')
        ok('mauvais mot de passe actuel : message', True)
        await pg.fill('#credNext', 'azerty123'); await pg.fill('#credNext2', 'azerty123'); await pg.fill('#credCurrent', DEF_PW); await submit()
        await pg.wait_for_selector('#credErr:has-text("caractères")')
        ok('mot de passe faible : raisons affichées', 'courant' in await pg.inner_text('#credErr') or 'caractères' in await pg.inner_text('#credErr'))
        ok('la fenêtre reste ouverte après une erreur', await pg.is_visible('#credDlg'))
        # 4. affichage des mots de passe
        await pg.check('#credShow'); ok('« Afficher les mots de passe » révèle les champs', await pg.get_attribute('#credNext', 'type') == 'text')
        await pg.uncheck('#credShow')
        # 5. changement valide : adresse + mot de passe
        await pg.fill('#credEmail', NEW_MAIL); await pg.fill('#credNext', NEW_PW); await pg.fill('#credNext2', NEW_PW); await pg.fill('#credCurrent', DEF_PW); await submit()
        await pg.wait_for_selector('#credDlg', state='hidden')
        ok('changement accepté : la fenêtre se ferme', True)
        ok('bandeau disparu', not await pg.is_visible('#mustChange'))
        ok('la page affiche la nouvelle adresse', NEW_MAIL in await pg.inner_text('#who'))
        ok('la liste des comptes affiche la nouvelle adresse', NEW_MAIL in await pg.inner_text('#usersBody'))
        # 6. déconnexion, ancien compte refusé, nouveau accepté sans fenêtre
        await pg.click('#logout'); await pg.wait_for_selector('#login:not([hidden])')
        await pg.fill('#email', DEF_MAIL); await pg.fill('#password', DEF_PW); await pg.click('#loginBtn')
        await pg.wait_for_selector('#loginErr:not(:empty)')
        ok('anciens identifiants refusés', 'incorrect' in await pg.inner_text('#loginErr'))
        await pg.fill('#email', NEW_MAIL); await pg.fill('#password', NEW_PW); await pg.click('#loginBtn')
        await pg.wait_for_selector('#app:not([hidden])')
        await asyncio.sleep(0.5)
        ok('nouveaux identifiants acceptés', NEW_MAIL in await pg.inner_text('#who'))
        ok('plus de fenêtre automatique ni de bandeau', not await pg.is_visible('#credDlg') and not await pg.is_visible('#mustChange'))
        # 7. pas d'erreur de console ni de violation de la CSP
        ok('aucune erreur de console (CSP comprise)', not errs)
        if errs: print(errs)
        await b.close()
    srv.terminate()
    sys.exit(0 if all(res) else 1)
asyncio.run(main())

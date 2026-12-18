"""Tests de js/localdb.js dans un vrai navigateur, avec le vrai IndexedDB (aucune simulation)."""
import asyncio, os, subprocess, secrets, tempfile, time, socket, atexit
from playwright.async_api import async_playwright
HERE = os.path.dirname(os.path.abspath(__file__)); ROOT = os.path.abspath(os.path.join(HERE, '..', '..'))
s = socket.socket(); s.bind(('127.0.0.1', 0)); PORT = s.getsockname()[1]; s.close()
res = []
def ok(n, c): res.append(c); print('PASS' if c else 'FAIL', n, flush=True)
JS = r"""
(async () => {
  const out = {};
  const mk = (name, extra) => { const d = new LocalDB(name); d.version(1).stores({ kv: 'k', items: 'id,day,name' }); if (extra) d.version(2).stores(extra); return d; };
  const name = 'test_' + Math.random().toString(36).slice(2);
  const db = mk(name);
  await db.items.add({ id: 'a', day: 1, name: 'A', n: 3 }); await db.items.add({ id: 'b', day: 2, name: 'B', n: 1 }); await db.items.put({ id: 'c', day: 1, name: 'C', n: 2 });
  out.count = await db.items.count();
  out.get = (await db.items.get('a')).name;
  out.getMissing = (await db.items.get('zzz')) === undefined;
  try { await db.items.add({ id: 'a' }); out.dup = 'accepté'; } catch (e) { out.dup = 'refusé'; }
  out.update = [await db.items.update('a', { n: 9 }), await db.items.update('nope', { n: 1 }), (await db.items.get('a')).n, (await db.items.get('a')).name];
  out.whereIdx = (await db.items.where('day').equals(1).toArray()).map(x => x.id).sort().join('');
  out.whereNoIdx = (await db.items.where('n').equals(1).toArray()).map(x => x.id).join('');
  out.filter = (await db.items.filter(x => x.n > 1).toArray()).length;
  out.filterCount = await db.items.filter(x => x.n > 1).count();
  out.sortBy = (await db.items.filter(() => true).sortBy('n')).map(x => x.id).join('');
  await db.items.delete('b'); out.afterDelete = await db.items.count();
  await db.items.bulkPut([{ id: 'x1', day: 5 }, { id: 'x2', day: 5 }]); out.bulk = await db.items.count();
  await db.kv.put({ k: 'tok', v: 'abc' }); out.kv = (await db.kv.get('tok')).v;
  const blob = new Blob(['bonjour'], { type: 'text/plain' }); await db.items.put({ id: 'f', file: blob }); const back = (await db.items.get('f')).file;
  out.blob = (back instanceof Blob) && (await back.text()) === 'bonjour' && back.type === 'text/plain';
  const ev = []; db.items.hook('creating', () => ev.push('c')); db.items.hook('updating', () => ev.push('u')); db.items.hook('deleting', () => ev.push('d'));
  await db.items.add({ id: 'h1' }); await db.items.update('h1', { z: 1 }); await db.items.delete('h1'); out.hooks = ev.join('');
  await Promise.all(Array.from({ length: 30 }, (_, i) => db.items.add({ id: 'p' + i, day: 7 }))); out.parallel = (await db.items.where('day').equals(7).toArray()).length;
  out.tables = db.tables.map(t => t.name).join(',');
  await db.items.clear(); out.cleared = await db.items.count(); out.kvKept = await db.kv.count();
  await db.items.put({ id: 'persist', v: 1 });
  out.name = name; return out;
})()
"""
async def main():
    env = {**os.environ, 'PLATUD_MASTER_KEY': secrets.token_hex(32), 'PLATUD_DB': tempfile.mktemp(suffix='.db'), 'PORT': str(PORT)}
    srv = subprocess.Popen(['node', ROOT + '/server/index.js'], env=env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL); atexit.register(srv.terminate); time.sleep(1.2)
    async with async_playwright() as p:
        b = await p.chromium.launch(); ctx = await b.new_context(); ctx.set_default_timeout(8000); pg = await ctx.new_page(); errs = []
        pg.on('pageerror', lambda e: errs.append(str(e)))
        await pg.goto(f'http://127.0.0.1:{PORT}/manifest.json'); await pg.add_script_tag(path=ROOT + '/js/localdb.js')
        o = await pg.evaluate(JS)
        ok('ajout, lecture, comptage', o['count'] == 3 and o['get'] == 'A' and o['getMissing'])
        ok('doublon refusé par add()', o['dup'] == 'refusé')
        ok('update : fusionne, 1/0, garde les autres champs', o['update'] == [1, 0, 9, 'A'])
        ok('where().equals() sur index et hors index', o['whereIdx'] == 'ac' and o['whereNoIdx'] == 'b')
        ok('filter / count / sortBy', o['filter'] == 2 and o['filterCount'] == 2 and o['sortBy'] == 'bca')
        ok('suppression et bulkPut', o['afterDelete'] == 2 and o['bulk'] == 4)
        ok('fichiers (Blob) conservés tels quels', o['blob'] is True)
        ok('crochets : création, modification, suppression', o['hooks'] == 'cud')
        ok('30 écritures parallèles sans perte', o['parallel'] == 30)
        ok('liste des tables', o['tables'] == 'kv,items')
        ok('clear() ne touche que sa table', o['cleared'] == 0 and o['kvKept'] == 1)
        await pg.reload(); await pg.add_script_tag(path=ROOT + '/js/localdb.js')
        ok('données conservées après rechargement', await pg.evaluate("(async()=>{const d=new LocalDB('%s');d.version(1).stores({kv:'k',items:'id,day,name'});return (await d.items.get('persist')).v})()" % o['name']) == 1)
        # migration : base créée « à la manière de Dexie » (version 50, ancien schéma) puis ouverte avec un schéma plus récent
        mig = await pg.evaluate(r"""(async()=>{
          await new Promise((ok,ko)=>{const r=indexedDB.open('legacy',50);r.onupgradeneeded=()=>{const s=r.result.createObjectStore('grades',{keyPath:'id'});s.createIndex('subjectId','subjectId');r.result.createObjectStore('kv',{keyPath:'k'}).put({k:'prenom',v:'Awa'});s.put({id:'g1',subjectId:'m',note:14})};r.onsuccess=()=>{r.result.close();ok()};r.onerror=()=>ko(r.error)});
          const d=new LocalDB('legacy');d.version(1).stores({grades:'id,subjectId',kv:'k'});d.version(6).stores({cards:'id,due'});d.version(7).stores({questions:'id,subject'});
          const out={grade:(await d.grades.get('g1')).note,kv:(await d.kv.get('prenom')).v};
          await d.cards.add({id:'c1',due:'2026-01-01'});await d.questions.add({id:'q1',subject:'m'});
          out.newTables=(await d.cards.count())+(await d.questions.count());out.byIndex=(await d.grades.where('subjectId').equals('m').toArray()).length;
          const idb=await d._open();out.version=idb.version;out.stores=[...idb.objectStoreNames].sort().join(',');return out})()""")
        ok('migration depuis une base existante : anciennes données lisibles', mig['grade'] == 14 and mig['kv'] == 'Awa' and mig['byIndex'] == 1)
        ok('migration : nouvelles tables créées, version × 10', mig['newTables'] == 2 and mig['version'] == 70 and mig['stores'] == 'cards,grades,kv,questions')
        ok('aucune erreur JavaScript', errs == [])
        await b.close()
    srv.terminate(); print('ÉCHECS :', res.count(False), '/', len(res))
asyncio.run(main())

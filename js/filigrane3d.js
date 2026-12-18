/* Platud : filigranes 3D réalistes et animés.
   Objets scolaires modélisés ici (toque, livre, globe, atome, crayon, ampoule, médaille, engrenage), éclairés comme
   le reste de l'interface (une source de lumière en haut à gauche), avec reflets, métal, verre et parallaxe au défilement.
   WebGL natif, aucune bibliothèque, aucune image, aucune requête : compatible avec la CSP stricte des pages.
   Sobre : calque fixe derrière le contenu, 30 images/s au plus, qualité adaptative, pause onglet masqué.
   Image fixe avec « réduire les animations » et le mode calme. Sans WebGL : les motifs 2D de filigrane.css restent. */
(function () {
  'use strict';
  if (window.__fili3d) return; window.__fili3d = 1;
  const D = document, R = D.documentElement, reduce = matchMedia('(prefers-reduced-motion:reduce)');
  const lite = (navigator.hardwareConcurrency || 4) <= 2 || (navigator.deviceMemory || 4) <= 2;

  /* ---------- matrices (colonnes, comme WebGL) ---------- */
  const I = () => { const m = new Float32Array(16); m[0] = m[5] = m[10] = m[15] = 1; return m; };
  const mul = (a, b) => { const o = new Float32Array(16); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) { let s = 0; for (let k = 0; k < 4; k++) s += a[k * 4 + r] * b[c * 4 + k]; o[c * 4 + r] = s; } return o; };
  const mm = (...a) => a.reduce(mul);
  const T = (x, y, z) => { const m = I(); m[12] = x; m[13] = y; m[14] = z; return m; };
  const S = s => { const m = I(); m[0] = m[5] = m[10] = s; return m; };
  const RX = a => { const m = I(), c = Math.cos(a), s = Math.sin(a); m[5] = c; m[6] = s; m[9] = -s; m[10] = c; return m; };
  const RY = a => { const m = I(), c = Math.cos(a), s = Math.sin(a); m[0] = c; m[2] = -s; m[8] = s; m[10] = c; return m; };
  const RZ = a => { const m = I(), c = Math.cos(a), s = Math.sin(a); m[0] = c; m[1] = s; m[4] = -s; m[5] = c; return m; };
  const PERSP = (f, a, n, fa) => { const t = 1 / Math.tan(f / 2), m = new Float32Array(16); m[0] = t / a; m[5] = t; m[10] = (fa + n) / (n - fa); m[11] = -1; m[14] = 2 * fa * n / (n - fa); return m; };

  /* ---------- maillages : sommets [x y z nx ny nz r g b matière] ---------- */
  class Mesh {
    constructor() { this.v = []; this.i = []; }
    vert(p, n, c, m) { this.v.push(p[0], p[1], p[2], n[0], n[1], n[2], c[0], c[1], c[2], m); return this.v.length / 10 - 1; }
    quad(a, b, c, d) { this.i.push(a, b, c, a, c, d); }
    xf(M) {
      const v = this.v;
      for (let k = 0; k < v.length; k += 10) {
        const x = v[k], y = v[k + 1], z = v[k + 2], a = v[k + 3], b = v[k + 4], c = v[k + 5];
        v[k] = M[0] * x + M[4] * y + M[8] * z + M[12]; v[k + 1] = M[1] * x + M[5] * y + M[9] * z + M[13]; v[k + 2] = M[2] * x + M[6] * y + M[10] * z + M[14];
        const nx = M[0] * a + M[4] * b + M[8] * c, ny = M[1] * a + M[5] * b + M[9] * c, nz = M[2] * a + M[6] * b + M[10] * c, l = Math.hypot(nx, ny, nz) || 1;
        v[k + 3] = nx / l; v[k + 4] = ny / l; v[k + 5] = nz / l;
      }
      return this;
    }
    add(o) { const b = this.v.length / 10; for (const x of o.v) this.v.push(x); for (const x of o.i) this.i.push(x + b); return this; }
  }
  const cat = (...ms) => { const r = new Mesh(); ms.forEach(m => r.add(m)); return r; };

  /* Solide de révolution autour de Y. pts = profil [rayon, y] de bas en haut ; smooth : normales lissées le long du profil ;
     flat : facettes (prisme) ; closed : profil fermé (tore). Sert pour cylindres, sphères, tores, ampoule, socle… */
  function lathe(pts, seg, col, mat, o = {}) {
    const m = new Mesh(), n = pts.length, ns = o.closed ? n : n - 1, sn = [];
    for (let j = 0; j < ns; j++) { const a = pts[j], b = pts[(j + 1) % n], dr = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dr, dy) || 1; sn.push([dy / l, -dr / l]); }
    const vn = (k, j) => { // normale du point k pour le segment j
      if (!o.smooth) return sn[j];
      const p = sn[(k - 1 + ns) % ns], q = sn[k % ns];
      if (!o.closed && k === 0) return q; if (!o.closed && k === n - 1) return p;
      const x = p[0] + q[0], y = p[1] + q[1], l = Math.hypot(x, y) || 1; return [x / l, y / l];
    };
    for (let j = 0; j < ns; j++) {
      const A = pts[j], B = pts[(j + 1) % n], nA = vn(j, j), nB = vn(j + 1, j);
      for (let k = 0; k < seg; k++) {
        const t0 = k / seg * 6.28319, t1 = (k + 1) / seg * 6.28319, tm = (t0 + t1) / 2, id = [];
        for (const [P, t, N] of [[A, t0, nA], [A, t1, nA], [B, t1, nB], [B, t0, nB]]) {
          const tn = o.flat ? tm : t; id.push(m.vert([P[0] * Math.cos(t), P[1], P[0] * Math.sin(t)], [N[0] * Math.cos(tn), N[1], N[0] * Math.sin(tn)], col, mat));
        }
        m.quad(id[0], id[1], id[2], id[3]);
      }
    }
    return m;
  }
  const sph = (r, n = 12) => Array.from({ length: n + 1 }, (_, i) => { const f = -Math.PI / 2 + i / n * Math.PI; return [Math.max(r * Math.cos(f), 0.0001), r * Math.sin(f)]; });
  const ball = (r, col, mat, n = 12, seg = 20) => lathe(sph(r, n), seg, col, mat, { smooth: 1 });
  const ring = (Rr, r, col, mat, seg = 44) => lathe(Array.from({ length: 12 }, (_, i) => [Rr + r * Math.cos(i / 12 * 6.28319), r * Math.sin(i / 12 * 6.28319)]), seg, col, mat, { smooth: 1, closed: 1 });

  /* Boîte à arêtes arrondies : sommets d'un cube projetés sur une coque arrondie (reflets doux sur les bords). */
  function rbox(w, h, d, r, col, mat, k = 4) {
    const m = new Mesh(), H = [w / 2, h / 2, d / 2];
    const ax = i => { const q = []; for (let s = 0; s <= k; s++) q.push(-H[i] + r * s / k); for (let s = 0; s <= k; s++) q.push(H[i] - r + r * s / k); return q; };
    const L = [ax(0), ax(1), ax(2)], cl = (v, i) => Math.max(-(H[i] - r), Math.min(H[i] - r, v));
    for (let a = 0; a < 3; a++) for (const sg of [1, -1]) {
      const u = (a + 1) % 3, v = (a + 2) % 3, g = [];
      for (const pu of L[u]) { const row = []; for (const pv of L[v]) {
        const p = []; p[a] = sg * H[a]; p[u] = pu; p[v] = pv;
        const q = p.map(cl), nn = p.map((x, i) => x - q[i]), l = Math.hypot(...nn) || 1, N = nn.map(x => x / l);
        row.push(m.vert(q.map((x, i) => x + N[i] * r), N, col, mat)); } g.push(row); }
      for (let i = 0; i < g.length - 1; i++) for (let j = 0; j < g[i].length - 1; j++) m.quad(g[i][j], g[i + 1][j], g[i + 1][j + 1], g[i][j + 1]);
    }
    return m;
  }

  /* Extrusion biseautée d'un polygone en étoile autour de 0 (sens trigonométrique) : étoile, engrenage… */
  function extrude(pts, d, b, col, mat, inset = .9) {
    const m = new Mesh(), n = pts.length, h = d / 2;
    for (const sg of [1, -1]) {
      const c = m.vert([0, 0, sg * h], [0, 0, sg], col, mat), rg = pts.map(p => m.vert([p[0] * inset, p[1] * inset, sg * h], [0, 0, sg], col, mat));
      for (let i = 0; i < n; i++) m.i.push(c, rg[i], rg[(i + 1) % n]);
    }
    for (let i = 0; i < n; i++) {
      const a = pts[i], c = pts[(i + 1) % n], ex = c[0] - a[0], ey = c[1] - a[1], l = Math.hypot(ex, ey) || 1, nx = ey / l, ny = -ex / l;
      for (const sg of [1, -1]) {
        const q = [[a[0] * inset, a[1] * inset, sg * h], [c[0] * inset, c[1] * inset, sg * h], [c[0], c[1], sg * (h - b)], [a[0], a[1], sg * (h - b)]], nn = [nx * .7, ny * .7, sg * .7];
        m.quad(...q.map(p => m.vert(p, nn, col, mat)));
      }
      const q = [[a[0], a[1], h - b], [c[0], c[1], h - b], [c[0], c[1], b - h], [a[0], a[1], b - h]];
      m.quad(...q.map(p => m.vert(p, [nx, ny, 0], col, mat)));
    }
    return m;
  }

  /* ---------- palette d'origine : vert Platud, orange, crème ---------- */
  const C = { g: [.043, .42, .267], g2: [0, .467, .29], gd: [.02, .25, .16], gl: [.56, .83, .63], o: [.97, .5, 0], ol: [1, .68, .26], cr: [.98, .96, .9], pg: [.94, .9, .79], pg2: [.84, .79, .65], mt: [.82, .87, .84], k: [.12, .16, .14], gv: [.82, .93, .86] };
  // matières : 0 mate · 1 brillante · 2 métal · 3 globe (procédural) · 4 lumineux · 5 verre
  const U = Math.PI;
  const part = (mesh, local) => ({ mesh, local });

  const MODEL = {
    cap() { // toque de diplômé
      const bd = rbox(1.7, .07, 1.7, .03, C.g, 1), sk = lathe([[.52, -.03], [.47, -.4], [.001, -.4]], 30, C.gd, 0, { smooth: 1 }),
        bt = ball(.07, C.ol, 2).xf(T(0, .1, 0)), cd = lathe([[.014, 0], [.014, .8]], 8, C.ol, 0).xf(mm(T(0, .095, 0), RZ(-U / 2))),
        hg = lathe([[.012, -.3], [.012, .09]], 8, C.ol, 0).xf(T(.8, 0, 0)),
        ts = lathe([[.001, -.3], [.05, -.31], [.07, -.4], [.055, -.62], [.001, -.64]], 14, C.o, 1, { smooth: 1 }).xf(T(.8, 0, 0));
      return [part(cat(bd, sk, bt, cd, hg, ts))];
    },
    book() { // livre relié : couverture verte, tranche de pages, signet orange
      const g = [rbox(1, .04, 1.3, .015, C.g, 1).xf(T(0, -.11, 0)), rbox(1, .04, 1.3, .015, C.g, 1).xf(T(0, .11, 0)), rbox(.06, .26, 1.3, .025, C.g2, 1).xf(T(-.5, 0, 0))];
      for (let i = 0; i < 6; i++) g.push(rbox(.92, .03, 1.24, .004, i % 2 ? C.pg2 : C.pg, 0, 1).xf(T(.02, -.075 + i * .03, 0)));
      g.push(lathe([[.21, 0], [.21, .014]], 28, C.ol, 2).xf(T(.05, .13, 0)), lathe([[.15, .014], [.15, .02]], 28, C.gd, 1).xf(T(.05, .13, 0)), rbox(.05, .012, .36, .004, C.o, 0, 1).xf(T(.2, -.02, .74)));
      return [part(cat(...g))];
    },
    globe() { // globe terrestre incliné sur son pied, méridien en métal orange
      const gl = ball(.62, C.g, 3, 22, 44), rg = ring(.72, .02, C.ol, 2, 56).xf(mm(RZ(.4), RX(U / 2))),
        st = lathe([[.001, -.98], [.42, -.98], [.44, -.93], [.34, -.89], [.05, -.85], [.04, -.66]], 36, C.gd, 1, { smooth: 1 });
      return [part(gl, t => mm(RZ(.4), RY(t * .5))), part(cat(rg, st))];
    },
    atom() { // noyau, trois orbites, électrons en mouvement
      const nu = cat(ball(.17, C.o, 1).xf(T(.09, .05, 0)), ball(.17, C.g, 1).xf(T(-.09, .05, .05)), ball(.16, C.ol, 1).xf(T(0, -.1, .08)), ball(.15, C.g2, 1).xf(T(.02, -.02, -.1)));
      const tl = [I(), RZ(1.05), RZ(-1.05)], rs = cat(...tl.map(m => ring(.85, .018, C.mt, 2).xf(m))), out = [part(nu), part(rs)];
      tl.forEach((m, i) => out.push(part(ball(.07, C.o, 4, 8, 14).xf(T(.85, 0, 0)), t => mm(m, RY(-(t * (1 + .3 * i)) - i * 2.1)))));
      return out;
    },
    pencil() { // crayon à six pans : gomme, virole métal, mine
      const bd = lathe([[.15, -.62], [.15, .5]], 6, C.o, 1, { flat: 1 }), wd = lathe([[.15, .5], [.03, .88]], 6, C.pg, 0, { flat: 1 }),
        gr = lathe([[.03, .88], [.001, .95]], 8, C.k, 1), fe = lathe([[.155, -.8], [.155, -.62]], 24, C.mt, 2), er = lathe([[.14, -.95], [.14, -.8]], 24, C.g2, 0);
      return [part(cat(bd, wd, gr, fe, er))];
    },
    bulb() { // ampoule en verre, culot métal, filament lumineux
      const gl = lathe([[.21, -.32], [.22, -.2], [.3, -.05], [.43, .08], [.5, .26], [.46, .45], [.33, .62], [.12, .74], [.001, .76]], 36, C.gv, 5, { smooth: 1 }),
        ba = lathe([[.22, -.32], [.23, -.4], [.2, -.42], [.23, -.48], [.2, -.5], [.23, -.56], [.2, -.58], [.18, -.64], [.001, -.66]], 28, C.mt, 2),
        fl = cat(ring(.09, .012, C.ol, 4, 24).xf(mm(T(0, .3, 0), RX(U / 2))), lathe([[.012, -.2], [.012, .25]], 6, C.ol, 4).xf(T(-.09, 0, 0)), lathe([[.012, -.2], [.012, .25]], 6, C.ol, 4).xf(T(.09, 0, 0)));
      return [part(cat(ba, fl)), part(gl)];
    },
    star() { // médaille de l'excellence : étoile orange en métal, cœur vert, ruban
      const st = (ro, ri) => Array.from({ length: 10 }, (_, i) => { const a = U / 2 + i * U / 5, r = i % 2 ? ri : ro; return [r * Math.cos(a), r * Math.sin(a)]; });
      const rb = [-1, 1].map(s => rbox(.2, .62, .025, .008, s < 0 ? C.g : C.gd, 1, 2).xf(mm(T(s * .13, .92, -.03), RZ(-s * .22))));
      return [part(cat(extrude(st(.62, .27), .16, .04, C.o, 2), extrude(st(.36, .16), .05, .015, C.g, 1).xf(T(0, 0, .09)), ...rb))];
    },
    gear() { // engrenage à dix dents, moyeu métal
      const p = []; for (let i = 0; i < 10; i++) { const a = i * U / 5, d = U / 5, q = (r, f) => [r * Math.cos(a + f * d), r * Math.sin(a + f * d)]; p.push(q(.5, .1), q(.64, .18), q(.64, .42), q(.5, .5), q(.5, .8)); }
      return [part(cat(extrude(p, .22, .04, C.g, 1), lathe([[.2, -.12], [.2, .12]], 28, C.ol, 2).xf(RX(U / 2)), lathe([[.1, -.14], [.1, .14]], 20, C.gd, 1).xf(RX(U / 2))))];
    }
  };
  // mouvement : sway = balancement · spin = rotation complète · zspin = rotation de face · roll = roulis autour de l'axe
  const CFG = { cap: { s: 1, tilt: [.55, 0, 0], mode: 'sway', a: .8 }, book: { s: 1, tilt: [.6, 0, .1], mode: 'sway', a: .7 }, globe: { s: 1, tilt: [.1, 0, 0], mode: 'sway', a: .5 }, atom: { s: 1.05, tilt: [.4, 0, .25], mode: 'spin' },
    pencil: { s: 1, tilt: [.2, 0, .85], mode: 'roll' }, bulb: { s: 1, tilt: [.1, 0, -.18], mode: 'sway', a: .6 }, star: { s: 1.05, tilt: [.12, 0, 0], mode: 'spin' }, gear: { s: 1.1, tilt: [.15, 0, 0], mode: 'zspin' } };
  const SCENES = {
    connexion: ['cap', 'globe', 'book', 'atom', 'star', 'bulb'], eleve: ['book', 'pencil', 'atom', 'bulb', 'globe', 'cap'], enseignant: ['pencil', 'book', 'globe', 'star', 'bulb', 'cap'],
    parent: ['star', 'cap', 'bulb', 'book', 'globe', 'pencil'], ecole: ['cap', 'book', 'gear', 'globe', 'star', 'pencil'], admin: ['gear', 'globe', 'atom', 'star', 'bulb', 'book'], abonnement: ['star', 'cap', 'bulb', 'book', 'atom', 'globe']
  };

  /* ---------- shaders : lumière haut-gauche, ambiance, reflets d'environnement, métal, verre, globe procédural ---------- */
  const VS = 'attribute vec3 aP,aN,aC;attribute float aM;uniform mat4 uM,uVP;varying vec3 vN,vW,vC,vO;varying float vM;' +
    'void main(){vec4 w=uM*vec4(aP,1.);vW=w.xyz;vN=mat3(uM)*aN;vC=aC;vM=aM;vO=aP;gl_Position=uVP*w;}';
  const FS = '#ifdef GL_FRAGMENT_PRECISION_HIGH\nprecision highp float;\n#else\nprecision mediump float;\n#endif\n' +
    'varying vec3 vN,vW,vC,vO;varying float vM;uniform vec3 uCam;uniform float uA,uDk;' +
    'float h(vec3 p){return fract(sin(dot(p,vec3(127.1,311.7,74.7)))*43758.5453);}' +
    'float vn(vec3 p){vec3 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(mix(h(i),h(i+vec3(1,0,0)),f.x),mix(h(i+vec3(0,1,0)),h(i+vec3(1,1,0)),f.x),f.y),mix(mix(h(i+vec3(0,0,1)),h(i+vec3(1,0,1)),f.x),mix(h(i+vec3(0,1,1)),h(i+vec3(1,1,1)),f.x),f.y),f.z);}' +
    'vec3 env(vec3 r){float y=r.y*.5+.5;vec3 c=mix(vec3(.10,.22,.16),vec3(.93,.97,.94),smoothstep(.25,.85,y));' +
    'c+=vec3(1.,.96,.88)*pow(max(dot(r,normalize(vec3(-.5,.8,.6))),0.),18.)*1.2;c+=vec3(.25,.11,0.)*pow(max(dot(r,normalize(vec3(.8,-.2,.4))),0.),8.);return c;}' +
    'bool is(float m,float k){return abs(m-k)<.5;}' +
    'void main(){vec3 N=normalize(vN),V=normalize(uCam-vW),L=normalize(vec3(-.5,.8,.6)),base=vC;if(dot(N,V)<0.)N=-N;' +
    'if(is(vM,3.)){vec3 o=normalize(vO);float ln=vn(o*2.3+3.)*.58+vn(o*5.1)*.28+vn(o*11.)*.14,ld=smoothstep(.5,.54,ln);' +
    'float a=asin(clamp(o.y,-1.,1.))*3.8197,b=atan(o.z,o.x)*3.8197;float gl=max(1.-smoothstep(0.,.05,abs(fract(a+.5)-.5)),1.-smoothstep(0.,.05,abs(fract(b+.5)-.5)));' +
    'base=mix(base,vec3(.56,.83,.63),ld);base=mix(base,vec3(1.,.92,.72),gl*.3);}' +
    'float nl=dot(N,L),df=max(nl,0.),wr=max(nl*.5+.5,0.);vec3 amb=mix(vec3(.30,.38,.34),vec3(.78,.86,.80),N.y*.5+.5);' +
    'vec3 col=base*(amb*.62+vec3(1.,.97,.9)*df*.78+vec3(.9,.95,1.)*wr*wr*.12);' +
    'vec3 H=normalize(L+V);float nv=max(dot(N,V),0.),fr=pow(1.-nv,3.);vec3 e=env(reflect(-V,N));float sp=pow(max(dot(N,H),0.),is(vM,1.)?60.:90.);' +
    'if(is(vM,1.))col+=sp*.55+e*fr*.35;else if(is(vM,2.))col=mix(col,base*e*1.5,.65)+sp*.8;else if(is(vM,3.))col+=sp*.5+e*fr*.3;' +
    'else if(is(vM,4.))col=base*1.15+vec3(.35,.12,0.)*fr;else if(is(vM,5.))col=mix(base*e*.9,e,fr*.8+.12)+sp;' +
    'col+=vec3(1.,.85,.6)*fr*.16;col=mix(col,pow(clamp(col,0.,1.),vec3(.75))*1.12,uDk);col=clamp(col,0.,1.);gl_FragColor=vec4(col*uA,uA);}';

  /* ---------- scène ---------- */
  let c, gl, prog, loc = {}, objs = [], W = 0, H = 0, q = 1, raf = 0, last = 0, ema = 33, slow = 0, px = 0, py = 0, tx = 0, ty = 0, dark = false, t0 = 0, frozen = false, parts = {};
  const calm = () => { const a = D.getElementById('app'); return !!(a && a.classList.contains('calm')); };
  const still = () => reduce.matches || calm();
  const isDark = () => R.getAttribute('data-theme') === 'dark';
  const rnd = s => () => { s |= 0; s = s + 0x6D2B79F5 | 0; let t = Math.imul(s ^ s >>> 15, 1 | s); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
  const sceneName = () => { const k = (D.body.getAttribute('data-fili') || '').trim(); if (SCENES[k]) return k; const p = location.pathname; return /enseignant/.test(p) ? 'enseignant' : /parent/.test(p) ? 'parent' : /ecole/.test(p) ? 'ecole' : /admin/.test(p) ? 'admin' : /abonnement/.test(p) ? 'abonnement' : /index|\/$/.test(p) && !/connexion/.test(p) && p !== '/' ? 'eleve' : 'connexion'; };

  function compile(type, src) { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s)); return s; }
  function setup() {
    gl = c.getContext('webgl', { alpha: true, antialias: !lite, premultipliedAlpha: true, powerPreference: 'low-power' });
    if (!gl) return false;
    prog = gl.createProgram(); gl.attachShader(prog, compile(gl.VERTEX_SHADER, VS)); gl.attachShader(prog, compile(gl.FRAGMENT_SHADER, FS)); gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return false;
    gl.useProgram(prog);
    ['uM', 'uVP', 'uCam', 'uA', 'uDk'].forEach(n => loc[n] = gl.getUniformLocation(prog, n));
    ['aP', 'aN', 'aC', 'aM'].forEach(n => { loc[n] = gl.getAttribLocation(prog, n); gl.enableVertexAttribArray(loc[n]); });
    gl.enable(gl.DEPTH_TEST); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.clearColor(0, 0, 0, 0);
    return true;
  }
  function upload(type) { // construit et envoie un modèle une seule fois
    if (parts[type]) return parts[type];
    return parts[type] = MODEL[type]().map(p => {
      const vb = gl.createBuffer(), ib = gl.createBuffer(), n = p.mesh.i.length;
      gl.bindBuffer(gl.ARRAY_BUFFER, vb); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(p.mesh.v), gl.STATIC_DRAW);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(p.mesh.i), gl.STATIC_DRAW);
      return { vb, ib, n, local: p.local };
    });
  }

  function layout() { // positions stables d'une page à l'autre (graine = nom de la scène), grille avec écarts
    const list = SCENES[sceneName()], r = rnd([...sceneName()].reduce((a, ch) => a * 31 + ch.charCodeAt(0), 7));
    const n = Math.round(Math.max(lite ? 5 : 7, Math.min(lite ? 6 : 10, W * H / 150000))), cols = Math.ceil(Math.sqrt(n * W / H)), rows = Math.ceil(n / cols), cells = [];
    for (let i = 0; i < cols * rows; i++) cells.push(i);
    for (let i = cells.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [cells[i], cells[j]] = [cells[j], cells[i]]; }
    const zs = [-1.5, -.7, .1, .9];
    objs = cells.slice(0, n).map((cell, i) => {
      const type = list[i % list.length], z = zs[Math.floor(r() * zs.length)];
      return { type, z, nx: ((cell % cols + .5 + (r() - .5) * .4) / cols) * 2 - 1, ny: ((Math.floor(cell / cols) + .5 + (r() - .5) * .4) / rows) * 2 - 1, ph: r() * 6.28, dir: r() < .5 ? -1 : 1, a: Math.max(.5, Math.min(1, .55 + (z + 1.5) / 2.4 * .45)) };
    }).sort((a, b) => a.z - b.z);
    objs.forEach(o => upload(o.type));
  }

  function resize() {
    const w = innerWidth, h = innerHeight, dpr = Math.min(devicePixelRatio || 1, lite ? 1 : 1.5) * q;
    const rel = W ? Math.abs(w * h - W * H) / (W * H) : 1, rebuild = !objs.length || rel > .3;
    W = w; H = h; c.width = Math.max(2, Math.round(w * dpr)); c.height = Math.max(2, Math.round(h * dpr));
    if (rebuild) layout();
  }

  function draw(t) {
    const halfH = Math.tan(17.5 * U / 180) * 6, halfW = halfH * W / H, wpp = 2 * halfH / H, size = Math.max(110, Math.min(210, Math.min(W, H) * .3 + 40)) * wpp / 1.8;
    const sc = still() ? 0 : (window.scrollY || R.scrollTop || 0), span = 2 * (halfH + .7);
    const VP = mul(PERSP(35 * U / 180, W / H, 1, 20), T(-px * .3, py * .2, -6));
    gl.viewport(0, 0, c.width, c.height); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.uniformMatrix4fv(loc.uVP, false, VP); gl.uniform3f(loc.uCam, px * .3, -py * .2, 6); gl.uniform1f(loc.uDk, dark ? 1 : 0);
    for (const o of objs) {
      const cf = CFG[o.type], f = (o.z + 3) / 3 * .3, y0 = o.ny * -halfH + sc * wpp * f;
      const y = ((y0 + halfH + .7) % span + span) % span - halfH - .7 + Math.sin(t * .4 + o.ph * 2) * .07, x = o.nx * halfW + Math.sin(t * .23 + o.ph) * .06;
      const an = cf.mode === 'sway' ? RY(Math.sin(t * .35 + o.ph) * cf.a) : cf.mode === 'spin' ? RY(t * .5 * o.dir + o.ph) : cf.mode === 'zspin' ? mm(RZ(t * .3 * o.dir + o.ph), RY(Math.sin(t * .25 + o.ph) * .35)) : RY(t * .7 * o.dir + o.ph);
      const M = mm(T(x, y, o.z), RZ(cf.tilt[2]), RX(cf.tilt[0] + Math.sin(t * .3 + o.ph) * .1), an, S(size * cf.s)), ps = parts[o.type];
      gl.clear(gl.DEPTH_BUFFER_BIT);
      for (let pass = 0; pass < 2; pass++) {
        gl.colorMask(pass, pass, pass, pass); gl.depthFunc(pass ? gl.LEQUAL : gl.LESS); gl.uniform1f(loc.uA, o.a);
        for (const p of ps) {
          gl.uniformMatrix4fv(loc.uM, false, p.local ? mul(M, p.local(t)) : M);
          gl.bindBuffer(gl.ARRAY_BUFFER, p.vb); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, p.ib);
          gl.vertexAttribPointer(loc.aP, 3, gl.FLOAT, false, 40, 0); gl.vertexAttribPointer(loc.aN, 3, gl.FLOAT, false, 40, 12);
          gl.vertexAttribPointer(loc.aC, 3, gl.FLOAT, false, 40, 24); gl.vertexAttribPointer(loc.aM, 1, gl.FLOAT, false, 40, 36);
          gl.drawElements(gl.TRIANGLES, p.n, gl.UNSIGNED_SHORT, 0);
        }
      }
    }
    gl.colorMask(true, true, true, true);
  }

  const level = () => dark ? .42 : .42;
  function frame(now) {
    raf = requestAnimationFrame(frame);
    if (D.hidden) return;
    const dt = now - last; if (dt < 32) return; last = now;
    px += (tx - px) * .05; py += (ty - py) * .05;
    draw((now - t0) / 1000);
    ema += (Math.min(dt, 200) - ema) * .05; // qualité adaptative : si l'appareil peine, on baisse la définition puis on fige
    if (ema > 52) { if (++slow > 40) { slow = 0; if (q > .55) { q *= .75; resize(); } else { freeze(); } } } else slow = 0;
  }
  function freeze() { cancelAnimationFrame(raf); raf = 0; frozen = true; px = py = 0; draw(3); }
  function run() {
    cancelAnimationFrame(raf); raf = 0; dark = isDark(); c.style.opacity = level();
    if (still() || frozen) { px = py = 0; draw(3); return; }
    last = 0; raf = requestAnimationFrame(frame);
  }

  function start() {
    c = D.createElement('canvas'); c.setAttribute('aria-hidden', 'true'); c.id = 'fili3d';
    const s = c.style; s.cssText = ''; s.position = 'fixed'; s.left = s.top = '0'; s.width = '100%'; s.height = '100%'; s.zIndex = '-1'; s.pointerEvents = 'none'; s.opacity = '0'; s.transition = 'opacity 1.6s ease';
    try { if (!setup()) return; } catch (e) { return; }
    D.body.appendChild(c); R.classList.add('fili3d'); resize(); t0 = performance.now(); dark = isDark();
    requestAnimationFrame(() => { run(); });
    let rt = 0; addEventListener('resize', () => { clearTimeout(rt); rt = setTimeout(() => { resize(); if (!raf) draw(3); }, 150); });
    addEventListener('pointermove', e => { if (e.pointerType === 'touch') return; tx = e.clientX / innerWidth - .5; ty = e.clientY / innerHeight - .5; }, { passive: true });
    D.addEventListener('visibilitychange', () => { if (!D.hidden && !raf && !still() && !frozen) run(); });
    reduce.addEventListener && reduce.addEventListener('change', run);
    let was = still(), wd = dark; setInterval(() => { const n = still(), d = isDark(); if (n !== was || d !== wd) { was = n; wd = d; run(); } }, 1200);
    addEventListener('beforeprint', () => { s.display = 'none'; }); addEventListener('afterprint', () => { s.display = ''; });
    c.addEventListener('webglcontextlost', e => { e.preventDefault(); cancelAnimationFrame(raf); raf = 0; R.classList.remove('fili3d'); c.remove(); }); // les motifs 2D reprennent
  }
  if (D.body) start(); else D.addEventListener('DOMContentLoaded', start);
})();

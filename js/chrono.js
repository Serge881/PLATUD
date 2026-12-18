/* Chronomètre de travail : durées réglables, pauses longues, son, historique, lien avec une matière ou un devoir. */
(function () {
  'use strict';
  const L = window.EduLogic;
  ROLES.focus = R('Choisis la durée, puis lance le chronomètre : une alarme sonne quand le temps est écoulé. Chaque séance est enregistrée.', 'Règle un temps de travail et laisse l\'alarme te prévenir.');
  const NOMS = { work: 'Travail', short: 'Pause courte', long: 'Pause longue' };
  const CH = { cfg: L.cleanTimer(), phase: 'work', t: 0, total: 0, on: 0, end: 0, done: 0, subject: '', hwId: '', h: null };
  const fmt = t => String(Math.floor(t / 60)).padStart(2, '0') + ':' + String(t % 60).padStart(2, '0');
  const setPhase = (phase, min) => { CH.phase = phase; CH.total = CH.t = min * 60; };

  get('minuteur').then(c => {
    CH.cfg = L.cleanTimer(c);
  });

  // Alarme : sonne en boucle jusqu'à ce qu'on l'arrête (ou 60 s), avec vibration et fenêtre « Temps écoulé ».
  let AC = null, alarmH = null;
  const audio = () => { try { AC = AC || new (window.AudioContext || window.webkitAudioContext)(); if (AC.state === 'suspended') AC.resume(); } catch (e) { /* pas de son */ } return AC; };
  function bell() {
    const c = audio(); if (!c) return;
    [0, .22, .44].forEach((d, i) => {
      const o = c.createOscillator(), g = c.createGain(); o.type = 'square'; o.frequency.value = [988, 784, 988][i];
      o.connect(g); g.connect(c.destination); g.gain.setValueAtTime(.25, c.currentTime + d); g.gain.exponentialRampToValueAtTime(.001, c.currentTime + d + .2);
      o.start(c.currentTime + d); o.stop(c.currentTime + d + .21);
    });
    navigator.vibrate && navigator.vibrate([300, 150, 300]);
  }
  function stopAlarm() { clearInterval(alarmH); alarmH = null; const a = document.getElementById('alarme'); if (a) a.remove(); }
  window.stopAlarm = stopAlarm;
  function ring() {
    stopAlarm(); bell(); alarmH = setInterval(bell, 1400); setTimeout(stopAlarm, 60000);
    const d = document.createElement('div'); d.id = 'alarme'; d.setAttribute('role', 'alertdialog'); d.setAttribute('aria-label', 'Temps écoulé');
    d.style.cssText = 'position:fixed;inset:0;z-index:99;background:#0b6b44ee;color:#fff;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:18px;text-align:center;padding:24px';
    d.innerHTML = '<h2 style="font-size:34px;margin:0">Temps écoulé</h2><p style="margin:0">Le chronomètre a atteint zéro.</p><button class="btn o" style="max-width:320px" onclick="stopAlarm()">Arrêter l\'alarme</button>';
    document.body.appendChild(d); d.querySelector('button').focus();
  }
  function beep() {
    if (!CH.cfg.sound) return;
    try {
      const A = window.AudioContext || window.webkitAudioContext, c = new A();
      [0, .25].forEach((d, i) => {
        const o = c.createOscillator(), g = c.createGain();
        o.frequency.value = i ? 660 : 880; o.connect(g); g.connect(c.destination);
        g.gain.setValueAtTime(.2, c.currentTime + d); g.gain.exponentialRampToValueAtTime(.001, c.currentTime + d + .22);
        o.start(c.currentTime + d); o.stop(c.currentTime + d + .24);
      });
      setTimeout(() => c.close(), 800);
    } catch (e) { /* pas de son possible : on continue sans */ }
  }

  async function logSession(minutes) {
    if (minutes < 1) return;
    await db.focus.add({ id: uid(), date: today(), at: Date.now(), minutes, subject: CH.subject, hwId: CH.hwId });
    await set('pomo', ((await get('pomo')) || 0) + 1);
    markAct();
  }

  // passe à la phase suivante ; log = durée réellement travaillée (en minutes)
  async function endPhase(log) {
    clearInterval(CH.h); CH.on = 0;
    if (CH.phase === 'work') await logSession(log);
    setPhase('work', 0); // le chronomètre revient à zéro : on choisit la durée suivante soi-même
  }

  function tick() {
    CH.t = Math.max(0, Math.ceil((CH.end - Date.now()) / 1000));
    if (CH.t > 0) return draw();
    const wasWork = CH.phase === 'work', total = CH.total;
    endPhase(Math.round(total / 60)).then(() => {
      ring(); toast('Temps écoulé');
      if (S.route === 'focus') render();
    });
  }
  function draw() {
    const a = document.getElementById('tmt'); if (!a) return;
    a.textContent = fmt(CH.t);
    document.getElementById('tmr').style.setProperty('--p', CH.total ? 100 - CH.t / CH.total * 100 : 0);
  }

  window.tmGo = () => {
    audio(); // le navigateur n'autorise le son qu'après un clic : on prépare l'audio ici
    if (CH.on) { clearInterval(CH.h); CH.on = 0; }
    else if (CH.t > 0) { CH.on = 1; CH.end = Date.now() + CH.t * 1000; CH.h = setInterval(tick, 250); }
    render();
  };
  window.tmReset = () => { clearInterval(CH.h); CH.on = 0; CH.done = 0; setPhase('work', 0); stopAlarm(); render(); };
  window.tmSetTime = () => {
    const m = Math.max(0, Math.min(600, Math.floor(+document.getElementById('tmm').value) || 0)), s = Math.max(0, Math.min(59, Math.floor(+document.getElementById('tms').value) || 0));
    if (CH.on) return; CH.phase = 'work'; CH.total = CH.t = m * 60 + s; render();
  };
  window.tmSkip = async () => {
    const elapsed = Math.floor((CH.total - CH.t) / 60);
    await endPhase(elapsed);
    render();
  };
  window.tmPick = (k, v) => { CH[k] = v; };
  window.tmPreset = async (w, s, l) => {
    CH.cfg = L.cleanTimer({ ...CH.cfg, work: w, short: s, long: l });
    await set('minuteur', CH.cfg);
    if (!CH.on) { CH.done = 0; setPhase('work', CH.cfg.work); }
    render();
  };
  window.tmConfig = async () => {
    const c = CH.cfg;
    const d = await form('Régler le minuteur', [
      { k: 'work', l: 'Travail (minutes)', t: 'number', v: c.work }, { k: 'short', l: 'Pause courte (minutes)', t: 'number', v: c.short },
      { k: 'long', l: 'Pause longue (minutes)', t: 'number', v: c.long }, { k: 'every', l: 'Pause longue après combien de séances', t: 'number', v: c.every },
      { k: 'sound', l: 'Son à la fin d\'une phase', t: 'check', v: c.sound }
    ]);
    if (!d) return;
    CH.cfg = L.cleanTimer({ work: d.work, short: d.short, long: d.long, every: d.every, sound: d.sound });
    await set('minuteur', CH.cfg);
    if (!CH.on) { CH.done = 0; setPhase('work', CH.cfg.work); }
    render();
  };

  P.focus = async () => {
    const subs = await db.subjects.toArray(), hw = (await db.homework.filter(h => !h.done).toArray()).sort((a, b) => (a.due || '9') > (b.due || '9') ? 1 : -1);
    const ses = (await db.focus.toArray()).sort((a, b) => b.at - a.at), days = L.lastDays(ses, today(), 7), max = Math.max(30, ...days.map(d => d.min));
    const todayMin = days[6].min, c = CH.cfg, filled = CH.phase === 'long' ? c.every : CH.done;
    
    const sel = (k, o, v) => `<select onchange="tmPick('${k}',this.value)">${o.map(x => `<option value="${esc(x[0])}" ${String(v) === String(x[0]) ? 'selected' : ''}>${esc(x[1])}</option>`).join('')}</select>`;
    const bars = days.map(d => `<div style="flex:1;text-align:center"><div style="height:80px;display:flex;align-items:flex-end"><div role="img" aria-label="${d.date} : ${d.min} minutes" style="width:100%;height:${Math.max(d.min ? 4 : 0, Math.round(d.min / max * 80))}px;background:var(--b2);border-radius:6px 6px 0 0"></div></div>
      <span class="note" style="font-size:11px">${'DLMMJVS'[new Date(d.date + 'T12:00').getDay()]}</span><br><span style="font-size:11px">${d.min || ''}</span></div>`).join('');
    return head('Chronomètre', 'tableau') + `<main>
    <div class="card" style="text-align:center"><span class="pill">Minuteur</span>
      <div class="ring" id="tmr" style="--p:${CH.total ? 100 - CH.t / CH.total * 100 : 0}"><div id="tmt">${fmt(CH.t)}</div></div>
      
      <div class="row"><button class="btn" ${CH.t || CH.on ? '' : 'disabled'} onclick="tmGo()">${CH.on ? 'Pause' : 'Démarrer'}</button><button class="btn l" onclick="tmSkip()">Terminer</button></div>
      <button class="btn l" onclick="tmReset()">Remise à zéro</button></div>
    <div class="card"><label>Matière</label>${sel('subject', [['', 'Aucune'], ...subs.map(s => [s.name, s.name])], CH.subject)}
      <label>Devoir en cours</label>${sel('hwId', [['', 'Aucun'], ...hw.map(h => [h.id, h.subject + ' : ' + h.text.slice(0, 40)])], CH.hwId)}</div>
    <div class="card"><b>Durée</b><p class="note">Le chronomètre démarre à zéro : choisis le temps, puis appuie sur Démarrer. Une alarme sonne à la fin.</p>
      <div class="chips2">${[5, 10, 15, 25, 45, 60].map(m => `<span class="chip sm" onclick="tmPreset(${m},5,15)">${m} min</span>`).join('')}</div>
      <div class="row" style="align-items:flex-end;margin-top:8px"><div><label>Minutes</label><input id="tmm" type="number" min="0" max="600" value="${Math.floor(CH.total / 60)}"></div><div><label>Secondes</label><input id="tms" type="number" min="0" max="59" value="${CH.total % 60}"></div><button class="btn l" style="margin:0" onclick="tmSetTime()">Régler</button></div></div>
    <div class="card"><div class="row sp"><b>7 derniers jours</b><span class="note">Aujourd'hui : ${todayMin} min</span></div><div class="row" style="align-items:flex-end;gap:6px;margin-top:10px">${bars}</div>
      <p class="note">Minutes travaillées par jour.</p></div>
    ${ses.length ? `<div class="card"><b>Dernières séances</b>${ses.slice(0, 5).map(s => `<div class="row sp" style="margin-top:6px"><span>${esc(s.date)}${s.subject ? ' · ' + esc(s.subject) : ''}</span><span class="pill">${s.minutes} min</span></div>`).join('')}</div>` : ''}
    <p class="note">Le chronomètre continue si tu changes de page ; l'alarme sonne même si tu es sur une autre page de Platud. Une séance n'est enregistrée que si elle dure au moins une minute.</p></main>` + nav();
  };
})();

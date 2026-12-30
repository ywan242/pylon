'use strict';
// Talking to Pylon from a phone: its microphone and speaker, as ui/voice.js on the Mac. The phone makes the
// call's offer, the Mac starts it (src/voice.js) and hands back the answer; the sound itself goes straight
// between the phone and ChatGPT. V.to: the agent they talk to, or null for Pylon. o: { call(does, d) → the Mac's answer, changed() }
function talker(o) {
  // V.call: whom it's with and what the others do, as the Mac says it (src/voice-call.js): { to, sub, offer, card }; V.picked: an answer given, ticked before it goes.
  // V.can: whether a call can begin, or why not, and how connecting ChatGPT goes (src/talk-main.js, talkView): { ready, why, line, connect }. null: an older Mac, which doesn't say.
  const V = { state: 'off', why: '', said: null, about: null, can: null, busy: false, me: 0, it: 0, speaking: false, talking: false, to: null, call: null, picked: null };
  let pc = null, mic = null, audio = null, ctx = null, timer = null, cut = null, heard = 0, turn = 0, awake = null, made = false, there = true, owed = false, tick = null, meAt = 0, toldMe = 0, tellAt = 0, cued = ''; // cued: how long the sound took to be steady, for pyl pylon log; there: the Mac is connected; owed: it hasn't heard yet that the call ended
  const set = (x) => { Object.assign(V, x); o.changed(V); };
  // The screen stays on while they talk: asleep, the phone would end the call.
  async function stayOn(mine) {
    try {
      const w = await navigator.wakeLock.request('screen');
      if (mine !== turn) { w.release().catch(() => {}); return; }
      awake = w;
      // (The phone may take it back: asked for again, while the call goes on.)
      w.addEventListener('release', () => { if (mine === turn && awake === w) { awake = null; setTimeout(() => { if (mine === turn && !document.hidden) stayOn(mine); }, 1000); } });
    } catch (e) { /* an older phone, or one saving its battery: it sleeps as it always does */ }
  }
  function quiet() {
    turn++; made = false;
    if (awake) { const w = awake; awake = null; w.release().catch(() => {}); }
    clearInterval(timer); timer = null; clearTimeout(cut); cut = null;
    if (pc) { pc.onconnectionstatechange = null; pc.close(); pc = null; }
    if (mic) { for (const t of mic.getTracks()) t.stop(); mic = null; }
    if (audio) { audio.srcObject = null; audio.remove(); audio = null; }
    if (ctx) { ctx.close().catch(() => {}); ctx = null; }
    V.me = V.it = 0; V.speaking = V.talking = V.busy = false; clearInterval(tick); tick = null;
  }
  const ear = (stream) => { const a = ctx.createAnalyser(); a.fftSize = 512; ctx.createMediaStreamSource(stream).connect(a); return a; };
  const loud = (a) => { if (!a) return 0; const d = new Uint8Array(a.fftSize); a.getByteTimeDomainData(d); let m = 0; for (const x of d) m = Math.max(m, Math.abs(x - 128)); return Math.min(1, m / 64); };
  // Said on the phone itself, so they know without looking; the microphone waits for that second, or the call would hear it.
  async function cue() {
    const t = mic.getAudioTracks()[0];
    await Promise.race([say(ctx, () => { t.enabled = false; }).catch(() => {}), new Promise((y) => setTimeout(y, 3500))]); // (it won't play: then without it)
    t.enabled = true;
  }
  // While Pylon looks something up, the voice is silent: a soft tick every few seconds says it's still at it. The
  // microphone is off for the tick, or the call would hear it; so never just as they may begin to speak (quiet a while first).
  function ticking() {
    clearInterval(tick); tick = null;
    if (!V.busy || V.state !== 'live') return;
    tick = setInterval(() => {
      if (!V.busy || V.state !== 'live' || !ctx || !mic || V.speaking || V.talking || Date.now() - meAt < 1200) { if (!V.busy || V.state !== 'live') { clearInterval(tick); tick = null; } return; }
      const t = mic.getAudioTracks()[0], c = ctx, at = c.currentTime + 0.02, o = c.createOscillator(), g = c.createGain();
      t.enabled = false;
      o.type = 'sine'; o.frequency.value = 880;
      g.gain.setValueAtTime(0, at); g.gain.linearRampToValueAtTime(0.08, at + 0.01); g.gain.exponentialRampToValueAtTime(0.001, at + 0.18);
      o.connect(g).connect(c.destination); o.start(at); o.stop(at + 0.2);
      setTimeout(() => { if (mic && mic.getAudioTracks()[0] === t) t.enabled = true; }, 350);
    }, 3000);
  }
  // As the call's sound comes on, an iPhone sets its speaker (or headphones) up anew, and what plays meanwhile is
  // chopped. Its clock halts or jumps then: this waits until it has run evenly for a quarter of a second, or 1.5 at most.
  async function steady(c) {
    const t0 = performance.now();
    let p = t0, a = c.currentTime, ok = 0;
    while (ok < 2 && performance.now() - t0 < 1500) {
      await new Promise((y) => setTimeout(y, 125));
      const p1 = performance.now(), a1 = c.currentTime, went = (a1 - a) / ((p1 - p) / 1000);
      ok = c.state === 'running' && went > 0.7 && went < 1.3 ? ok + 1 : 0;
      p = p1; a = a1;
    }
    return { ms: Math.round(performance.now() - t0), ok: ok >= 2 };
  }
  // A sound, no words: two soft rising notes, made here.
  async function say(c, begins) {
    if (c.state !== 'running') await Promise.race([c.resume(), new Promise((y) => setTimeout(y, 500))]);
    // A tone too soft to hear, from before the notes until after them: headphones that sleep are awake by then.
    const w = c.createOscillator(), wg = c.createGain();
    wg.gain.value = 0.0005; w.connect(wg).connect(c.destination); w.start();
    const s = await steady(c), t = c.currentTime + 0.15, late = Math.min(0.4, c.outputLatency || 0);
    cued = `${s.ms} ms${s.ok ? '' : ', never steady'}, ${Math.round(late * 1000)} ms behind`;
    begins();
    [[660, 0], [990, 0.13]].forEach(([hz, at]) => {
      const o = c.createOscillator(), g = c.createGain();
      o.type = 'sine'; o.frequency.value = hz;
      g.gain.setValueAtTime(0, t + at); g.gain.linearRampToValueAtTime(0.25, t + at + 0.015); g.gain.exponentialRampToValueAtTime(0.001, t + at + 0.32);
      o.connect(g).connect(c.destination); o.start(t + at); o.stop(t + at + 0.35);
    });
    // Until the last of it is heard: the microphone coming on would cut it off.
    await new Promise((y) => setTimeout(y, 800 + late * 1000));
    w.stop();
  }

  // Called in the tap itself: an iPhone lets sound begin only then.
  async function start(to) {
    if (V.state === 'starting' || V.state === 'live') return;
    // ChatGPT isn't connected for it: said at once, and no microphone.
    if (V.can && V.can.ready === false) { set({ why: V.can.line }); return; }
    quiet(); owed = false;
    const mine = turn, still = () => mine === turn;
    set({ state: 'starting', why: '', said: null, about: null, to: to || null, call: null, picked: null });
    stayOn(mine);
    ctx = new (window.AudioContext || window.webkitAudioContext)();
    ctx.resume().catch(() => {});
    audio = document.createElement('audio'); audio.autoplay = true; audio.setAttribute('playsinline', ''); audio.hidden = true; document.body.append(audio);
    try {
      if (V.can && V.can.ready === null) { const c = await o.call('ready', {}); if (!still()) return; V.can = c; if (c.ready === false) throw new Error(c.line); }
      let got;
      try { got = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } }); } catch (e) { throw Object.assign(new Error('mic'), { mic: true }); }
      if (!still()) { for (const t of got.getTracks()) t.stop(); return; }
      mic = got;
      const c = pc = new RTCPeerConnection(), A = { me: ear(mic), it: null };
      c.addTrack(mic.getAudioTracks()[0], mic);
      c.createDataChannel('oai-events');
      c.ontrack = (e) => { if (!still()) return; audio.srcObject = e.streams[0]; audio.play().catch(() => {}); A.it = ear(e.streams[0]); };
      c.onconnectionstatechange = () => { if (still() && c.connectionState === 'failed') stop('lost'); };
      await c.setLocalDescription(await c.createOffer());
      const through = new Promise((y) => { c.addEventListener('connectionstatechange', () => { if (c.connectionState === 'connected') y(true); }); setTimeout(() => y(false), 10000); });
      const sdp = await o.call('start', { sdp: c.localDescription.sdp, to: to ? to.id : '' });
      if (!still()) return;
      if (!sdp) throw new Error('It was stopped.');
      made = true;
      await c.setRemoteDescription({ type: 'answer', sdp });
      const ok = await through; // it hears them from here on, not before
      if (!still()) return;
      if (!ok) { stop('lost'); return; }
      await cue();
      if (!still()) return;
      let quietAt = 0, mumAt = 0;
      timer = setInterval(() => {
        V.me = loud(A.me); V.it = loud(A.it);
        // The Mac turns a call off when nobody speaks for two minutes: told that someone does.
        if ((V.me > 0.04 || V.it > 0.04) && Date.now() - heard > 10000) { ask(); }
        if (V.it > 0.04) quietAt = Date.now() + 1100;
        if (V.me > 0.06) mumAt = Date.now() + 600;
        if (V.me > 0.03) meAt = Date.now();
        // Told at once that they speak: Pylon doesn't begin something then, nor send an answer they may be changing.
        if (V.me > 0.1 && Date.now() - toldMe > 1500) { toldMe = Date.now(); o.call('heard', { me: true }).catch(() => {}); }
        V.speaking = Date.now() < quietAt; V.talking = !V.speaking && Date.now() < mumAt;
        o.changed(V, true);
      }, 150);
      set({ state: 'live' });
      if (!there) link(false); // lost while it started
    } catch (e) { if (!still()) return; quiet(); set({ state: 'off', why: e.mic ? 'mic' : e.message }); if (!e.mic) over(); }
  }
  function stop(why) { if (V.state === 'off') return; quiet(); set({ state: 'off', why: why || '' }); over(); }
  function over() { const mine = turn; owed = false; o.call('stop', {}).catch(() => { if (mine === turn) owed = true; }); }
  // Told that someone speaks, the Mac says whether the call is still its own. After Pylon reopened there it isn't: the
  // voice would go on, with nobody behind it.
  function ask(more) { const mine = turn; heard = Date.now(); setTimeout(() => { cued = ''; }, 0); o.call('heard', Object.assign(cued ? { cue: cued } : {}, more)).then((on) => { if (on === false && mine === turn && V.state === 'live') stop('quit'); }, () => {}); }
  // The connection to the Mac: lost for a while, the call ends too; there again, asked at once.
  function link(up) {
    there = up;
    clearTimeout(cut); cut = null;
    if (up && owed && V.state === 'off') over();
    if (V.state !== 'live') return;
    if (up) ask(); else cut = setTimeout(() => stop('lost'), 10000);
  }
  // What the Mac says of the call (made: it has answered this one; an end before that was the last one's).
  function event(e) {
    if (V.state === 'off') return;
    if (e.type === 'state' && (e.state === 'off' || e.state === 'error') && made) { quiet(); set({ state: 'off', why: e.message || { idle: 'idle', taken: 'taken', quit: 'quit' }[e.reason] || '' }); }
    // (Their words come written down late: not over what Pylon said to them since.)
    else if (e.type === 'said' && e.role === 'user' && Date.now() - tellAt < 5000) set({ about: null });
    else if (e.type === 'said' && e.text) set(Object.assign({ said: { me: e.role === 'user', text: e.text, quiet: !!e.quiet } }, e.role === 'user' ? { about: null } : {}));
    else if (e.type === 'tell' && e.text) { tellAt = Date.now(); if (V.picked && V.picked.words && V.picked.words !== e.text) V.picked.words = ''; set({ said: { me: false, text: e.text, quiet: !!e.quiet } }); }
    else if (e.type === 'busy') { set({ busy: !!e.on }); ticking(); }
    else if (e.type === 'to') set({ to: e.task, said: null, about: null });
    else if (e.type === 'call') set({ call: e, to: e.to });
    else if (e.type === 'picked') set({ picked: e.picked ? { q: e.q, labels: e.picked, words: e.words || '' } : null });
    else if (e.type === 'about' && e.task) set({ about: { id: e.task.id, name: e.task.name, needs: !!e.open, sent: !!e.sent } });
  }
  // Whether they can talk now; what the screen said of it goes once they can, or says what it is now.
  function can(c) { const was = V.can && V.can.line; set(Object.assign({ can: c || null }, c && was && V.why === was ? { why: c.line || '' } : {})); }
  // connect: ChatGPT's page and the code for it come in V.can.connect. again: looked at anew.
  const connect = () => o.call('connect', {}).then(can), unconnect = () => o.call('unconnect', {}).then(can), again = () => o.call('ready', { again: true }).then(can);
  return { V, start, stop, event, link, can, connect, unconnect, again, take: () => ask({ take: true }), close: () => set({ why: '' }) };
}
module.exports = { talker };

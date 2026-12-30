'use strict';
// Voice, the window's side (src/voice.js has the rest): the microphone and the speaker over WebRTC.
// It makes the offer; Pylon starts the session with Codex and hands back the answer. GPT-Live hears
// the microphone and talks through the speaker; its events come over the 'oai-events' channel.
// Voice.start() with the microphone; Voice.start({ wav: <base64> }) plays that instead (for tests).
(() => {
  const V = { pc: null, audio: null, mic: null, ctx: null, meter: null, state: 'off', said: [] };
  // How loud the user (me) and Pylon (it) are, 0 to 1, a few times a second: for the bar's level
  // and the mic's Speaking…; and so voice knows someone is still talking.
  function meter(mine, theirs) {
    const ctx = new AudioContext();
    const an = (stream) => { const a = ctx.createAnalyser(); a.fftSize = 512; ctx.createMediaStreamSource(stream).connect(a); return a; };
    const A = { me: mine ? an(mine) : null, it: null, ctx, timer: null };
    const lvl = (a) => { if (!a) return 0; const d = new Uint8Array(a.fftSize); a.getByteTimeDomainData(d); let m = 0; for (const x of d) m = Math.max(m, Math.abs(x - 128)); return Math.min(1, m / 64); };
    A.listen = (stream) => { A.it = an(stream); };
    A.timer = setInterval(() => {
      const l = { me: lvl(A.me), it: lvl(A.it) };
      document.dispatchEvent(new CustomEvent('pylon-voice-level', { detail: l }));
      api.invoke('voice-level', l);
    }, 150);
    return A;
  }
  const stopMedia = () => {
    if (V.pc) { try { V.pc.close(); } catch (e) { /* closed */ } }
    if (V.mic) for (const t of V.mic.getTracks()) t.stop();
    if (V.ctx) { V.ctx.close().catch(() => {}); }
    if (V.audio) { V.audio.srcObject = null; V.audio.remove(); }
    if (V.meter) { clearInterval(V.meter.timer); V.meter.ctx.close().catch(() => {}); }
    Object.assign(V, { pc: null, mic: null, ctx: null, audio: null, meter: null, heard: null });
  };
  async function input(o) {
    if (!o || !o.wav) {
      const pc = V.pc, mic = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
      if (V.pc === pc) V.mic = mic;
      return mic;
    }
    // A recording, played once into the call after a moment, then silence.
    V.ctx = new AudioContext();
    const dst = V.ctx.createMediaStreamDestination();
    const bytes = Uint8Array.from(atob(o.wav), (c) => c.charCodeAt(0));
    const buf = await V.ctx.decodeAudioData(bytes.buffer);
    setTimeout(() => { if (!V.ctx) return; const s = V.ctx.createBufferSource(); s.buffer = buf; s.connect(dst); s.start(); }, o.after || 2500);
    return dst.stream;
  }
  async function start(o) {
    if (V.pc) await stop();
    V.said = [];
    const pc = V.pc = new RTCPeerConnection(), t0 = performance.now(), ms = {};
    // The microphone opens (a second or more with Bluetooth headphones) while Pylon starts the call: the
    // offer has an audio line without it, and the microphone goes on it once it's open.
    const micP = input(o);
    micP.catch(() => {}); // (taken below)
    const tr = pc.addTransceiver('audio', { direction: 'sendrecv' });
    pc.createDataChannel('oai-events');
    pc.ontrack = (e) => { V.audio = document.createElement('audio'); V.audio.autoplay = true; V.audio.srcObject = e.streams[0]; document.body.appendChild(V.audio); V.audio.hidden = true; V.heard = e.streams[0]; if (V.meter) V.meter.listen(e.streams[0]); };
    pc.onconnectionstatechange = () => { if (['failed', 'closed'].includes(pc.connectionState) && V.pc === pc) stop(); };
    await pc.setLocalDescription(await pc.createOffer());
    const through = new Promise((y) => { pc.addEventListener('connectionstatechange', () => { if (pc.connectionState === 'connected') { ms.connected = Math.round(performance.now() - t0); y(true); } }); setTimeout(() => y(false), 10000); });
    const sdpP = api.invoke('voice-start', { sdp: pc.localDescription.sdp, test: !!(o && o.wav) });
    sdpP.catch(() => {}); // (taken below)
    let stream;
    // Not allowed yet: Pylon asks macOS for it as the call starts; then once more.
    try { stream = await micP; } catch (e) { await sdpP.catch(() => {}); if (V.pc !== pc) return false; stream = await input(o); }
    ms.mic = Math.round(performance.now() - t0);
    // Stopped while macOS asked about the microphone: let go of it.
    if (V.pc !== pc) { for (const t of stream.getTracks()) t.stop(); return false; }
    await tr.sender.replaceTrack(stream.getAudioTracks()[0]);
    V.meter = meter(stream);
    if (V.heard) V.meter.listen(V.heard);
    const sdp = await sdpP;
    ms.answer = Math.round(performance.now() - t0);
    if (!sdp || V.pc !== pc) return false;
    await pc.setRemoteDescription({ type: 'answer', sdp });
    // It hears them from here on: two rising notes say so, as on the phone (phone/voice.js).
    if (await through && V.pc === pc) await cue(stream);
    ms.ready = Math.round(performance.now() - t0);
    api.invoke('voice-times', ms).catch(() => {}); // for pyl pylon log: how long each part took
    return true;
  }
  // The two notes, with the microphone off meanwhile, or the call would hear them.
  async function cue(stream) {
    const t = stream.getAudioTracks()[0], c = V.meter && V.meter.ctx;
    if (!t || !c) return;
    t.enabled = false;
    try {
      if (c.state !== 'running') await Promise.race([c.resume(), new Promise((y) => setTimeout(y, 500))]);
      const at0 = c.currentTime + 0.05;
      [[660, 0], [990, 0.13]].forEach(([hz, at]) => {
        const o = c.createOscillator(), g = c.createGain();
        o.type = 'sine'; o.frequency.value = hz;
        g.gain.setValueAtTime(0, at0 + at); g.gain.linearRampToValueAtTime(0.25, at0 + at + 0.015); g.gain.exponentialRampToValueAtTime(0.001, at0 + at + 0.32);
        o.connect(g).connect(c.destination); o.start(at0 + at); o.stop(at0 + at + 0.35);
      });
      await new Promise((y) => setTimeout(y, 600));
    } catch (e) { /* no sound: on without it */ } finally { t.enabled = true; }
  }
  async function stop() {
    stopMedia();
    // The mic says so at once, also when Pylon hadn't begun yet.
    V.state = 'off';
    document.dispatchEvent(new CustomEvent('pylon-voice', { detail: { type: 'state', state: 'off' } }));
    await api.invoke('voice-stop');
  }
  api.on('voice', (e) => {
    if (!e) return;
    if (e.type === 'state') { V.state = e.state; if (e.state === 'off' || e.state === 'error') stopMedia(); if (e.message) V.error = e.message; }
    if (['said', 'desk', 'tool', 'tell'].includes(e.type)) V.said.push(e);
    document.dispatchEvent(new CustomEvent('pylon-voice', { detail: e }));
  });
  // Connecting ChatGPT for it, from the window itself (src/talk-main.js); how it goes comes in the state: S.talk.connect.
  window.Talk = { connect: () => api.invoke('talk-connect'), open: () => api.invoke('talk-connect-open'), stop: () => api.invoke('talk-connect-stop'), again: () => api.invoke('talk-ready', { again: true }), plans: () => api.invoke('talk-plans') };
  window.Voice = { start: (o) => start(o).catch((e) => { stopMedia(); V.error = e.message; api.invoke('voice-stop'); throw e; }), stop, get state() { return V.state; }, get said() { return V.said; }, get error() { return V.error; } };
})();

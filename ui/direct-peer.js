'use strict';
// One direct connection to another device (WebRTC), as src/ways.js uses it beside the relay: in a page out of sight on a Mac
// (ui/direct.html, src/direct.js), in the phone's own page on a phone. It carries the same sealed notes the relay does.
//
// Only addresses on the internet are given and taken, never one of the network the device is in: macOS asks its user before
// Pylon may send to one of those (also for the .local names a browser puts in their place). Two devices behind the same
// address are in the same network: they stay on the relay ('same').
(function () {
  const GATHER_MS = 4000, MORE_MS = 1000, OPEN_MS = 12000, REACH_MS = 6000; // (MORE_MS: the first address there, for the rest. REACH_MS: both have each other's)
  const AT_ONCE = 8;
  const PART = 48 * 1024, FULL = 1 << 20; // a message every browser takes; this much waiting, and no more is handed over

  /* ---------- Addresses ---------- */
  const lines = (sdp) => String(sdp || '').split(/\r?\n/);
  const isCand = (l) => /^a=(candidate:|end-of-candidates)/.test(l);
  // The bare description, and the outside addresses in it: { ip, line }.
  const bare = (sdp) => lines(sdp).filter((l) => l && !isCand(l)).join('\r\n') + '\r\n';
  const outside = (sdp, near) => lines(sdp).map((l) => { const m = /^a=(candidate:\S+ \d+ udp \d+ (\S+) \d+ typ (\S+).*)$/i.exec(l); return m && m[3] === 'srflx' && isPublic(m[2], near) ? { ip: m[2].toLowerCase(), line: m[1] } : null; }).filter(Boolean);
  // One address, with a port for each who was asked.
  const mixed = (l) => l.some((x, i) => l.findIndex((y) => y.ip === x.ip) < i);
  function isPublic(ip, near) {
    if (near) return true;
    if (/^\d+(\.\d+){3}$/.test(ip)) {
      const [a, b, c] = ip.split('.').map(Number);
      return !(a === 0 || a === 10 || a === 127 || a >= 224 || (a === 100 && b >= 64 && b < 128) || (a === 169 && b === 254) || (a === 172 && b >= 16 && b < 32) || (a === 192 && b === 168) || (a === 198 && (b === 18 || b === 19)) || (a === 192 && b === 0 && c === 0));
    }
    return /^[23][0-9a-f]{0,3}:[0-9a-f:]+$/i.test(ip); // (the internet's own; no .local name is one)
  }
  // Where it is: all of an IPv4 address, the network (64 bits) of an IPv6 one.
  function netOf(ip) {
    if (!ip.includes(':')) return ip;
    const [head, tail] = ip.toLowerCase().split('::'), h = head ? head.split(':') : [], t = tail ? tail.split(':') : [];
    return (tail === undefined ? h : h.concat(Array(Math.max(0, 8 - h.length - t.length)).fill('0'), t)).slice(0, 4).map((x) => parseInt(x || '0', 16).toString(16)).join(':');
  }

  /* ---------- The connection ---------- */
  // o: { stun: its addresses (two ports of one machine), nets: the networks this device is in (IPv6, as netOf), open(), note(text), moved() (something went or
  //   came), over(why) (words: src/comings.js) }. One offers, the other answers; a description is { sdp } with its outside addresses, or { no, why }: whoever
  // asked then ends it (not itself: the word that it's over would come before the why).
  class Peer {
    constructor(o) {
      this.o = o; this.parts = []; this.waits = []; this.over = false; this.far = null; this.seen = {};
      this.near = /^stun:(127\.0\.0\.1|localhost):/.test(o.stun[0]); // the relay is on this very device (a test): so is the other side
      this.pc = new RTCPeerConnection({ iceServers: [{ urls: o.stun }] }); this.watch();
      this.by(OPEN_MS + GATHER_MS);
    }
    by(ms) { clearTimeout(this.late); this.late = setTimeout(() => { if (!this.isOpen()) this.end(this.stopped()); }, ms); }
    // pc ends: this does, with how far it came.
    watch() { this.pc.onconnectionstatechange = () => { if (['failed', 'closed', 'disconnected'].includes(this.pc.connectionState)) this.end(this.was ? 'cut' : this.stopped()); }; }
    // How far a try came that never opened. (What was seen of it is kept as it goes: once it has failed, the browser forgets.)
    stopped() {
      if (!this.far) return 'noanswer';
      const kinds = (l) => new Set(l.map((x) => x.ip.includes(':'))), own = kinds(this.own);
      if (![...kinds(this.far)].some((k) => own.has(k))) return 'kinds';
      return this.seen.back ? 'slow' : this.seen.came ? 'half' : mixed(this.own) || mixed(this.far) ? 'mixed' : 'nothing';
    }
    async look() {
      const all = await this.pc.getStats().catch(() => null);
      if (all) all.forEach((x) => { if (x.type === 'candidate-pair') { if (x.requestsReceived) this.seen.came = true; if (x.responsesReceived) this.seen.back = true; } });
    }
    isOpen() { return !!this.ch && this.ch.readyState === 'open' && !this.over; }
    use(ch) {
      this.ch = ch; ch.bufferedAmountLowThreshold = FULL / 2;
      let had = 0;
      // What waits to go gets less: it's getting there, however slowly.
      this.tick = setInterval(() => { const n = ch.bufferedAmount; if (n < had) this.o.moved(); had = n; }, 500);
      ch.onopen = () => { this.was = true; clearTimeout(this.late); clearInterval(this.looks); this.o.open(); };
      ch.onclose = () => this.end(this.was ? 'closed' : this.stopped());
      ch.onbufferedamountlow = () => { for (const w of this.waits.splice(0)) w(); };
      // First letter of a message: whether more of it follows.
      ch.onmessage = (e) => {
        const s = String(e.data);
        if (s === '=') { this.o.taken(); return; }
        this.o.moved(); this.parts.push(s.slice(1));
        if (s[0] === '+') return;
        const whole = this.parts.join(''); this.parts = [];
        this.o.note(whole);
      };
    }
    // Its own addresses, once they're known. None: no way out but the relay.
    async mine() {
      const pc = this.pc;
      if (pc.iceGatheringState !== 'complete') await new Promise((r) => {
        let t = setTimeout(r, GATHER_MS), some = false;
        pc.addEventListener('icecandidate', (e) => { if (!some && e.candidate && outside(`a=${e.candidate.candidate}`, this.near).length) { some = true; clearTimeout(t); t = setTimeout(r, MORE_MS); } });
        pc.addEventListener('icegatheringstatechange', () => { if (pc.iceGatheringState === 'complete') { clearTimeout(t); r(); } });
      });
      if (this.over) return { no: 'over' };
      const sdp = pc.localDescription.sdp, l = this.own = outside(sdp, this.near);
      return l.length ? { sdp: bare(sdp) + l.map((x) => `a=${x.line}\r\n`).join('') } : { no: 'none' };
    }
    async offer() {
      this.use(this.pc.createDataChannel('pylon'));
      await this.pc.setLocalDescription(await this.pc.createOffer());
      return this.mine();
    }
    // (Theirs without their addresses first: nothing is sent to any before they've been looked at.)
    async answer(d) {
      this.pc.ondatachannel = (e) => this.use(e.channel);
      await this.pc.setRemoteDescription({ type: 'offer', sdp: bare(d.sdp) });
      await this.pc.setLocalDescription(await this.pc.createAnswer());
      const me = await this.mine(), no = me.no || this.wrong(d.sdp);
      if (no) return { no, why: !me.no && no === 'none' ? 'farnone' : no };
      await this.reach(d.sdp);
      return me;
    }
    async take(d) {
      const no = d.no || this.wrong(d.sdp);
      if (no) return { no, why: no === 'same' ? no : no === 'none' ? 'farnone' : 'farfailed' };
      await this.pc.setRemoteDescription({ type: 'answer', sdp: bare(d.sdp) });
      await this.reach(d.sdp);
      return {};
    }
    // Why not: the same network as this device's, by any of their addresses.
    wrong(sdp) {
      const l = outside(sdp, this.near), here = new Set(this.own.map((x) => netOf(x.ip)).concat(this.o.nets || []));
      return !l.length ? 'none' : !this.near && l.some((x) => here.has(netOf(x.ip))) ? 'same' : '';
    }
    async reach(sdp) {
      this.far = outside(sdp, this.near); this.by(REACH_MS); this.looks = setInterval(() => this.look(), 1000);
      for (const x of this.far) await this.pc.addIceCandidate({ candidate: x.line, sdpMLineIndex: 0 }).catch(() => {});
    }
    // Settles once there's room for more; fails when the connection is over.
    async send(text) {
      if (!this.isOpen()) throw new Error('Not connected');
      for (let i = 0; i < text.length || !i; i += PART) this.ch.send((i + PART < text.length ? '+' : '.') + text.slice(i, i + PART));
      if (this.ch.bufferedAmount > FULL) await new Promise((r) => this.waits.push(r));
      if (this.over) throw new Error('Not connected');
    }
    end(why) {
      if (this.over) return;
      this.over = true;
      clearTimeout(this.late); clearInterval(this.tick); clearInterval(this.looks);
      for (const w of this.waits.splice(0)) w();
      try { this.pc.close(); } catch (e) { /* closed */ }
      this.o.over(why);
    }
  }
  // What src/ways.js has: several of them begun at once, and the first that opens is the one; the rest are closed. Some routers give
  // a socket the same port towards some devices and a new one towards others (measured on a real one: half and half, by the
  // socket's port and the device's address together). The other device can only be told the port the relay saw, so about every
  // second socket can't be reached, and nothing shows which before it's tried. The relay answers on two ports, for it may see
  // the new one on the first. The side that offers picks, and says so there ('='). An older Pylon knows of one: then it's that one.
  const RANK = ['slow', 'half', 'mixed', 'nothing'];
  class Direct {
    constructor(o) { this.o = o; this.all = []; this.on = null; this.over = false; this.whys = []; }
    one() {
      const p = new Peer({ stun: this.o.stun, nets: this.o.nets,
        open: () => { if (this.offers || !this.many) this.pick(p); }, taken: () => { if (!this.offers) this.pick(p); },
        note: (s) => { if (this.on === p) this.o.note(s); }, moved: () => { if (this.on === p) this.o.moved(); }, over: (why) => this.gone(p, why) });
      this.all.push(p); return p;
    }
    pick(p) {
      if (this.on || this.over) return;
      this.on = p;
      if (this.offers && this.many) p.ch.send('=');
      for (const x of this.all.splice(0)) if (x !== p) x.end();
      this.o.open();
    }
    gone(p, why) {
      if (this.on) { if (this.on === p) this.end(why); return; }
      this.all = this.all.filter((x) => x !== p); this.whys.push(why);
      if (!this.all.length && !this.asking) this.end(RANK.find((w) => this.whys.includes(w)) || why);
    }
    // All of them asked at once. One that can't is no longer among them; none can: why the first couldn't. (Whoever asked ends it.)
    async each(list, fn) {
      this.asking = true;
      const r = await Promise.all(list.map((p, i) => (p ? fn(p, i).catch(() => ({ no: 'failed' })) : { no: 'none' })));
      r.forEach((x, i) => { if (x.no && list[i]) list[i].end(); });
      this.asking = false;
      return this.over ? { no: 'over' } : r.every((x) => x.no) ? r[0] : { r };
    }
    async offer() {
      this.offers = true;
      const l = Array.from({ length: AT_ONCE }, () => this.one()), d = await this.each(l, (p) => p.offer());
      if (d.no) return d;
      const sdps = d.r.map((x) => x.sdp).filter(Boolean);
      this.sent = l.filter((p, i) => d.r[i].sdp); // (what comes back is in this order)
      return { sdp: sdps[0], more: sdps.slice(1) };
    }
    async answer(d) {
      const l = several(d); this.many = l.length > 1;
      const a = await this.each(l.map(() => this.one()), (p, i) => p.answer({ sdp: l[i] }));
      return a.no ? a : { sdp: a.r[0].sdp || '', more: a.r.slice(1).map((x) => x.sdp || '') };
    }
    async take(d) {
      if (d.no) return this.all.length ? this.all[0].take(d) : { no: d.no };
      const l = several(d); this.many = l.length > 1;
      const r = await this.each(this.sent, (p, i) => (l[i] && !p.over ? p.take({ sdp: l[i] }) : Promise.resolve({ no: 'none' })));
      return r.no ? r : {};
    }
    send(text) { return this.on ? this.on.send(text) : Promise.reject(new Error('Not connected')); }
    end(why) {
      if (this.over) return;
      this.over = true;
      for (const x of this.all.splice(0).concat(this.on || [])) x.end();
      this.o.over(why);
    }
  }
  const several = (d) => [d.sdp].concat(Array.isArray(d.more) ? d.more : []).slice(0, AT_ONCE).map((x) => String(x || ''));
  const all = { Direct, AT_ONCE, Peer, outside, mixed, bare, isPublic, netOf };
  if (typeof module === 'object' && module.exports) module.exports = all; else globalThis.DIRECT = all;
})();

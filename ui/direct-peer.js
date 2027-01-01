'use strict';
// One direct connection to another device (WebRTC), as src/ways.js uses it beside the relay: in a page out of sight on a Mac
// (ui/direct.html, src/direct.js), in the phone's own page on a phone. It carries the same sealed notes the relay does.
//
// Only addresses on the internet are given and taken, never one of the network the device is in: macOS asks its user before
// Pylon may send to one of those (also for the .local names a browser puts in their place). Two devices behind the same
// address are in the same network: they stay on the relay ('same').
(function () {
  const GATHER_MS = 4000, MORE_MS = 1000, OPEN_MS = 12000, REACH_MS = 6000; // (MORE_MS: the first address there, for the rest. REACH_MS: both have each other's)
  const SOCKETS = 8;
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
      this.by(OPEN_MS + GATHER_MS);
    }
    by(ms) { clearTimeout(this.late); this.late = setTimeout(() => { if (!this.isOpen()) this.end(this.stopped()); }, ms); }
    // A socket the other device can reach. Many routers give some of a device's sockets the same port towards everyone and others
    // a new one towards each (which, goes by the socket's own port): of those, the port learned here is no use to the other
    // device. The relay's machine answers on two ports, so it shows at once, and another socket is taken, some eighth of a second
    // each. None of them: the last, for the other side's router may let it in all the same.
    async socket(begin) {
      for (let i = 1; ; i++) {
        const pc = this.pc = new RTCPeerConnection({ iceServers: [{ urls: this.o.stun }] });
        await begin(pc);
        const me = await this.mine();
        if (!this.over && !me.no && mixed(this.own) && i < SOCKETS) { pc.close(); continue; }
        pc.onconnectionstatechange = () => { if (['failed', 'closed', 'disconnected'].includes(pc.connectionState)) this.end(this.was ? 'cut' : this.stopped()); };
        return me;
      }
    }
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
      let ch;
      const me = await this.socket(async (pc) => { ch = pc.createDataChannel('pylon'); await pc.setLocalDescription(await pc.createOffer()); });
      if (!this.over) this.use(ch);
      return me;
    }
    // (Theirs without their addresses first: nothing is sent to any before they've been looked at.)
    async answer(d) {
      const me = await this.socket(async (pc) => {
        pc.ondatachannel = (e) => this.use(e.channel);
        await pc.setRemoteDescription({ type: 'offer', sdp: bare(d.sdp) });
        await pc.setLocalDescription(await pc.createAnswer());
      }), no = me.no || this.wrong(d.sdp);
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
  const all = { Peer, outside, mixed, bare, isPublic, netOf };
  if (typeof module === 'object' && module.exports) module.exports = all; else globalThis.DIRECT = all;
})();

'use strict';
// What's written here to an agent on the user's other Mac while that Mac is off (asleep, closed, no network): kept with that Mac's
// connection (h.out, devices.js) and on the relay, sealed (src/mailbox.js), and done once, in order, when it's back; also when its
// window isn't shown here by then. There it's taken as a phone's messages are (src/phone.js, writes).
const { EventEmitter } = require('events');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { Link } = require('./link');
const { Waiting, old } = require('./mailbox');

const PIECE = 240 * 1024;

// h: the Mac, as it's kept. o: { dir (where files of these wait), save() (h changed), put({ path }) → a copy among the files being
// written with, outside(fn) }
// 'change': what waits; 'over': that Mac disconnected this one while it was away. A row: { id, task (its number there), text, files, at, q, choice, picked, own (of an answer: as in visit.js), box, … }
class Waits extends EventEmitter {
  constructor(h, o) {
    super();
    this.h = h; this.o = o; this.link = null; this.own = null;
    if (!h.out) h.out = [];
    this.box = new Waiting({ dev: h, up: () => this.up(), room: () => this.link && this.link.room, all: () => h.out.filter((m) => !m.sent && !m.no && !m.why),
      size: (m) => m.files.reduce((n, f) => { try { return n + fs.statSync(f).size; } catch (e) { return n; } }, m.text.length),
      mark: (m, patch) => this.note(m, patch),
      pack: async (m) => {
        const files = [];
        for (const p of m.files) files.push({ f: crypto.randomBytes(8).toString('hex'), name: path.basename(p), b: await fs.promises.readFile(p) });
        return { ...this.asked(m, files.map((x) => x.f)), files };
      } });
    this.seen = setInterval(() => { if (this.up()) { h.last = Date.now(); o.save(); } }, 300000);
    if (this.seen.unref) this.seen.unref();
    this.use(null);
  }
  up() { return !!this.link && this.link.isOpen; }
  moved() { this.o.save(); this.emit('change'); }
  note(m, patch) { if (!this.h.out.includes(m)) return; Object.assign(m, patch); this.moved(); }
  // The connection: the window's while it shows that Mac; else one of its own, only while something waits.
  use(link) {
    if (link && this.own) { this.own.end(); this.own = null; }
    if (!link && (this.held || this.h.out.some((m) => !m.sent && !m.no && !m.sure))) link = this.own = this.own || this.o.outside(() => new Link(Object.assign({ home: false }, this.h)).start());
    if (link === this.link) return;
    this.link = link || null;
    if (!link) return;
    const mine = (fn) => () => { if (this.link === link) fn(); };
    link.on('open', mine(() => { this.h.last = Date.now(); this.box.open(); this.pump(); }));
    link.on('lost', mine(() => { this.h.last = Date.now(); this.o.save(); this.box.lost(); }));
    link.room.on('up', mine(() => this.box.soon()));
    link.on('gone', mine(() => this.box.mail.over().then((yes) => { if (yes && this.link === link) this.emit('over'); }, () => {})));
    if (link.isOpen) this.pump(); else this.box.lost();
  }
  // Nothing waits any more: its own connection goes.
  rest() {
    if (this.held || !this.own || this.link !== this.own || this.h.out.some((m) => !m.sent && !m.no && !m.sure)) return;
    if (this.own.calls.size) { const t = setTimeout(() => this.rest(), 5000); if (t.unref) t.unref(); return; } // (devices.js asks over it)
    this.own.end(); this.own = this.link = null;
  }

  // Something else needs the connection for a while (src/moving-main.js).
  hold(on) { this.held = Math.max(0, (this.held || 0) + (on ? 1 : -1)); if (!on) this.rest(); else if (!this.link) this.use(null); }

  // files: among those being written with (attach-main.js); they're moved here. q: the question it answers ({ id, choice, picked }). → its number
  say({ task, text, files, q }) {
    const id = crypto.randomBytes(8).toString('hex'), dir = path.join(this.o.dir, id), own = String(text || '').trim();
    const old_ = q && this.h.out.find((m) => m.q === q.id && !m.no && !m.why);
    if (old_) return old_.id; // (one answer for each)
    const at = (files || []).map((f) => { const to = path.join(dir, String(fs.existsSync(dir) ? fs.readdirSync(dir).length : 0), path.basename(f)); fs.mkdirSync(path.dirname(to), { recursive: true }); fs.renameSync(f, to); return to; });
    const picked = q ? (q.picked || []).map(String) : [];
    this.h.out.push({ id, task: String(task), text: q && q.choice === 'skip' ? '' : picked.concat(own || []).join('\n'), files: at, at: Date.now(), ...(q ? { q: String(q.id), choice: q.choice === 'skip' ? 'skip' : 'answer', picked, own } : {}) });
    this.moved();
    if (!this.link) this.use(null);
    this.pump(); this.box.soon();
    return id;
  }
  // Those for one agent there, as its page shows them.
  list(task) {
    return this.h.out.filter((m) => m.task === task).map((m) => ({ id: m.id, text: m.text, files: m.files, at: m.at, out: m.sent || (this.up() && !m.no && !m.why) ? 'going' : 'waits', box: m.box || '', no: m.no || '', why: m.why || (m.no ? 'other' : ''), ...(m.q ? { q: m.q, skip: m.choice === 'skip' } : {}) }));
  }
  has(id) { return this.h.out.some((m) => m.id === id); }
  // Something for this agent still has to go: what's written next goes after it.
  first(task) { return this.h.out.some((m) => m.task === task && !m.sent && !m.no && !m.why); }
  // → { text, files }, and of an answer { q, picked } (text: what was written beside); null: it's there already
  async back(id) {
    const of = () => this.h.out.find((m) => m.id === id && !m.sent && this.going !== id), m = of();
    if (!m) return null;
    if (!m.no && !m.why) { if (this.up() && m.box === 'in') return null; await this.box.undo(m); }
    if (!of()) return null;
    const files = m.files.flatMap((f) => { try { return [this.o.put({ path: f })]; } catch (e) { return []; } });
    this.drop(m);
    return m.q ? { text: m.own, files, q: m.q, picked: m.picked } : { text: m.text, files };
  }
  drop(m) {
    const i = this.h.out.indexOf(m);
    if (i < 0) return;
    this.h.out.splice(i, 1);
    fs.rmSync(path.join(this.o.dir, m.id), { recursive: true, force: true });
    this.moved(); this.rest();
  }

  asked(m, files) { return m.choice === 'skip' ? { fn: 'answer', a: { id: m.task, q: m.q, choice: 'skip' } } : { fn: 'say', a: { id: m.task, text: m.q ? m.own : m.text, files, ...(m.q ? { q: m.q, picked: m.picked } : {}) } }; }
  async send(link, files) {
    const ids = [];
    for (const p of files) {
      const f = crypto.randomBytes(8).toString('hex'), b = await fs.promises.readFile(p);
      for (let at = 0; at === 0 || at < b.length; at += PIECE) await link.call('file', { f, name: path.basename(p), first: !at, last: at + PIECE >= b.length, d: b.subarray(at, at + PIECE).toString('base64') });
      ids.push(f);
    }
    return ids;
  }
  async pump() {
    if (this.pumping || !this.up()) return;
    this.pumping = true;
    try {
      for (let m; this.up() && (m = this.h.out.find((x) => !x.sent && !x.no && !x.sure && (!x.why || x.why === 'days')));) {
        const { link } = this;
        try {
          this.going = m.id;
          // One that waited too long goes only if that Mac had it in time.
          if (m.why || old(m)) {
            if (!await link.call('had', { mid: m.id })) { this.note(m, { why: 'days', sure: true }); continue; }
          } else {
            const { fn, a } = this.asked(m, await this.send(link, m.files)), r = await link.call(fn, { ...a, mid: m.id });
            if (r && r.files) continue; // (Pylon started anew there since they came: they go again)
          }
          this.note(m, { sent: Date.now(), why: '' }); // (shown until its conversation has it)
          setTimeout(() => this.drop(m), 3000);
        } catch (e) {
          if (e.lost || !this.up() || this.link !== link) continue; // (it goes again, now or once it's back; its number says it's the same one)
          this.note(m, { no: e.message, why: /isn’t there any more/.test(e.message) ? 'gone' : 'other' });
        } finally { this.going = ''; }
      }
    } finally { this.pumping = false; }
    this.rest();
  }
  // gone: that Mac isn't connected with this one any more, by this one's word.
  end(gone) {
    clearInterval(this.seen);
    if (gone) { for (const m of this.h.out) if (m.box === 'in' && !m.sent && !m.why) this.box.mail.undo(m.id, m.boxSeq).catch(() => {}); for (const m of this.h.out) fs.rmSync(path.join(this.o.dir, m.id), { recursive: true, force: true }); }
    this.box.end();
    if (this.own) this.own.end();
    this.link = this.own = null;
  }
}
module.exports = { Waits };

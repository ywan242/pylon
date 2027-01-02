'use strict';
// The user's cloud on a phone (docs/PHONE-PYLONS.md, "The cloud's pages"): ordering a Pylon there, its page, bringing it back, the
// bills. What's known and done is the Mac's (cloud-page.js, cloud-mine.js), and so are the words (ui/pages/cloud-words.js and
// cloud-say.js). Here they become pages a phone draws as they come: it's never told more than is on one, and it can ask for nothing
// but what's on the list below. What's signed, paid or confirmed in a browser goes on in this Mac's. Cards and keys are never typed there.
const W = require('../ui/pages/cloud-words.js');
const M = require('../ui/pages/cloud-say.js');

const SHOWN = 6; // earlier bills, until they ask for all
const ID = /^[\w.:-]{1,80}$/;
const s = (v, n = 80) => String(v === undefined || v === null ? '' : v).slice(0, n);
const KEEPS = [true, 'last'];

// What a phone may ask of one (cloud-page.js, act) → that, with nothing else in it; null: not from a phone.
function mayPage(a) {
  const x = a || {}, id = s(x.id), one = (o) => (ID.test(id) ? { id, ...o } : null);
  switch (x.do) {
    case 'order': return { do: 'order', offer: s(x.offer), rate: typeof x.rate === 'number' ? x.rate : s(x.rate), tier: s(x.tier), ...(x.was ? { was: s(x.was) } : { move: (Array.isArray(x.move) ? x.move : []).slice(0, 200).map((w) => s(w)) }) };
    case 'open-again': case 'cancel': return { do: x.do };
    case 'card': case 'connect': case 'update': case 'pause': case 'go-on': case 'stay': case 'paper': case 'paper-kept': return one({ do: x.do });
    case 'restart': return one({ do: 'restart', what: 'machine' });
    // (Without any backup only on the Mac: that can't be taken back.)
    case 'remove': return KEEPS.includes(x.keep) ? one({ do: 'remove', keep: x.keep, ...(x.now === true ? { now: true } : {}) }) : null;
    case 'move': return !x.ws && !x.name ? null : one({ do: 'move', ws: s(x.ws), ...(x.ws ? {} : { name: s(x.name) }), dir: x.dir === 'back' ? 'back' : 'to', ...(x.keysSeen === true ? { keysSeen: true } : {}) });
    case 'keep-here': return one({ do: 'keep-here', ws: s(x.ws) });
    case 'key': return one({ do: 'key', ...(x.key ? { key: s(x.key, 200) } : {}) }); // (one this Mac has: never a typed one)
    // Its page opens on the phone, as it's the one in their hand.
    case 'ai': return ['start', 'code', 'cancel'].includes(x.what) ? one({ do: 'ai', ai: s(x.ai, 20), what: x.what, ...(x.what === 'start' ? { far: true } : {}), ...(x.what === 'code' ? { code: s(x.code, 4000) } : {}) }) : null;
    default: return null;
  }
}
function mayMine(a) {
  const x = a || {};
  switch (x.do) {
    case 'card': case 'again': case 'not-now': return { do: x.do };
    case 'limit': { const to = M.cloudTyped(s(x.to, 20)); return { do: 'limit', to }; }
    case 'raise': return { do: 'raise', id: s(x.id) };
    case 'bill': return { do: 'bill', number: s(x.number) };
    default: return null;
  }
}

class PhoneCloud {
  // o: { page(), pageDo(a), side(), aiPage(home, ai), mine(), mineDo(a): account-main.js's, mac(): this Mac's name, project(id): of Cloud's id → { id } or null }
  constructor(o) { this.o = o; this.fors = new Map(); this.soon = null; }

  // For the sheet under the Mac's name. null: nothing of the cloud shows.
  brief() {
    const side = this.o.side(), m = this.o.mine(), fee = m.on && m.known ? m.things.filter((x) => x.state !== 'copy').reduce((n, x) => n + x.month, 0) : 0;
    const bills = m.on && m.known && (m.things.length || (m.pay && m.pay.past.length)) ? { fee: fee ? M.cloudFee(fee) : '', needs: M.cloudAsks(m).some((a) => a.act === 'card') } : null;
    if (!side.offer && !side.list.length && !bills) return null;
    return { offer: !!side.offer, list: side.list.map((x) => ({ id: x.id, name: x.name, home: x.home, state: x.state, needs: !!x.needs })), bills };
  }

  /* ---------- What's on a phone's screen ---------- */
  // Its answer has the sheet's rows too: the Mac is also asked while another Pylon is on the phone's screen.
  // p: the phone (phone.js). a: { at: 'page' (id: which; '': where it begins), 'bills', or '': none }. → { page } or {}
  open(p, a) {
    const at = a.at === 'bills' ? 'bills' : a.at === 'page' ? 'page' : '', id = at === 'page' ? s(a.id) : '';
    const b = this.brief();
    p.brief = JSON.stringify(b);
    if (!at || !b) { p.cloud = null; return { brief: b, page: null }; }
    const same = p.cloud && p.cloud.at === at && p.cloud.id === id;
    if (!same) p.cloud = { at, id, ui: { move: {}, tier: '', sure: '', which: null }, all: false, ordering: false, last: this.o.page().last || '' };
    if (at === 'page') Promise.resolve(this.o.pageDo({ do: 'look', ...(id ? { id } : {}) })).catch(() => {});
    return { brief: b, ...this.now(p) };
  }
  // → { page, to: another is its page now }. What's sent is remembered: only what's new goes out by itself.
  now(p) {
    const c = p.cloud;
    if (!c) return { page: null };
    if (!this.brief()) { p.cloud = null; return { at: c.at, id: c.id, page: null }; } // (signed out, or not offered any more)
    const to = c.at === 'page' ? this.moved(c) : '';
    if (to) Object.assign(c, { id: to, ui: { move: {}, tier: '', sure: '', which: null }, ordering: false });
    const page = c.at === 'bills' ? this.bills(c) : this.page(c), r = { at: c.at, id: c.id, page };
    c.sent = JSON.stringify(r);
    return r;
  }
  // What was ordered here, or waited for in the browser, is there: its page.
  moved(c) {
    const v = this.o.page(), r = v.list.find((x) => x.id === c.id);
    if (v.order && (!c.id || v.order.from === c.id)) { c.ordering = true; return ''; }
    return c.ordering && !v.order && v.last && v.last !== c.last && v.last !== c.id && (!c.id || !r || r.state === 'copy') ? v.last : '';
  }
  // Something changed: the sheet's rows, and the page that's open, to each phone that asked.
  tell(open) {
    if (this.soon) return;
    this.soon = setTimeout(() => {
      this.soon = null;
      const b = this.brief(), t = JSON.stringify(b);
      for (const p of open()) {
        if (p.brief !== undefined && p.brief !== t) { p.brief = t; p.link.event('cloud', { brief: b }); }
        if (!p.cloud) continue;
        const was = p.cloud.sent, r = this.now(p);
        if (!p.cloud || p.cloud.sent !== was) p.link.event('cloud', { brief: b, ...r });
      }
    }, 150);
  }

  /* ---------- The words, for a phone ---------- */
  here(t) { const mac = this.o.mac(); return s(t, 2000).replace(/\b[Tt]his Mac\b/g, () => mac).replace(/\b([Yy]our|the) browser\b/g, () => `the browser on ${mac}`).replace(/^(Left|Not connected|Paused|Stays) here\b/gm, (_, w) => `${w} on ${mac}`); }
  // (Names stay as they are: only the lines under them, and the titles of ours, speak of a place.)
  row(r) {
    const x = { ...r, t: this.here(r.t), d: this.here(r.d) };
    if (r.r) x.r = this.here(r.r);
    // (A box's words are under its name, a line each: on the Mac they're at the right.)
    if (x.r && r.box !== undefined) { x.d = [x.d, x.r].filter(Boolean).join('\n'); x.r = ''; }
    // (So is what’s too long for there; a time stays.)
    if (x.r && x.r.length > 14 && !/\d:\d\d/.test(x.r)) { x.d = [x.d, x.r].filter(Boolean).join('\n'); x.r = ''; }
    if (r.ab) { x.d = [this.here(r.ab), x.d].filter(Boolean).join('\n'); delete x.ab; }
    if (x.acts) x.acts = x.acts.map((a) => ({ ...a, label: this.here(a.label), ...(a.ui && a.ui[0] === 'sure' && a.ui[1] && { label: 'Remove', cls: 'danger' }) }));
    return this.once(x);
  }
  // “Down”, and under it “Down since 2:14 PM”: said once.
  once(x) { return x.st && x.d && x.d.startsWith(`${x.st.text} `) ? { ...x, st: { ...x.st, text: x.d }, d: '' } : x; }
  page(c) {
    const v = this.o.page(), r = v.list.find((x) => x.id === c.id), last = r && r.said;
    // (Removing it didn't work: asked once more, as it then can go without a new backup.)
    if (last && last.do === 'remove' && last.result && last.result !== 'done' && r.state !== 'removing' && c.ui.saidAt !== last.at) { c.ui.saidAt = last.at; c.ui.sure = 'failed'; }
    const p = W.cpPage(v, c.id, c.ui), off = W.cpOff(v);
    const sections = p.sections.map((x) => ({ h: x.h || '', right: x.right || '', rows: x.rows.map((y) => this.pageRow(y, r)) }));
    const health = p.live && sections.find((x) => x.h === 'Health' && !x.right);
    if (health) health.live = p.live;
    const open = r && r.home && r.state === 'running' && !r.leaving ? { label: 'Open', ui: ['show', r.home] } : null;
    const said = p.live && sections.some((x) => x.rows.some((y) => y.st && y.st.text === p.live.text)); // (once is enough)
    return { title: p.title, live: health || said ? null : p.live, off, sections, open, pay: p.pay ? { t: this.here(p.pay.t), d: this.here(p.pay.d), bad: p.pay.bad || '', act: p.pay.act } : null, fine: p.fine.map((t) => this.here(t)) };
  }
  pageRow(y, r) {
    const mac = this.o.mac(), x = this.row(y), f = x.field, acts = (x.acts || []).filter((a) => a.ui ? ['sure', 'paper', 'begin'].includes(a.ui[0]) : mayPage(a.x)), none = (x.acts || []).some((a) => a.ui && a.ui[0] === 'none');
    delete x.field; x.acts = acts;
    if (none) x.d = `${x.d} Without one it can only be removed on ${mac}.`.trim();
    if (f && /^paper/.test(f.name)) x.d = `${x.d} Type it on ${mac}.`;
    // An AI's sign-in that goes on: its page opens here, if it was begun here.
    const ai = ['claude', 'codex'].includes(y.icon) && r && r.ais && r.ais[y.icon];
    if (ai && (ai.going || ai.here) && ai.page) {
      const g = this.o.aiPage(r.home, y.icon);
      if (!g) x.d = `Finish on ${mac}.`;
      else if (ai.way === 'type') Object.assign(x, { d: 'Type this code on its page.', code: g.type, link: { label: 'Open its page', url: g.url } });
      else Object.assign(x, { d: 'Its page shows a code to bring back.', link: { label: 'Open its page', url: g.url }, field: f ? { ph: 'Code', label: 'Continue', x: { do: 'ai', id: r.id, ai: y.icon, what: 'code' } } : null });
    }
    return x;
  }

  /* ---------- The bills ---------- */
  bills(c) {
    const v = this.o.mine(), mac = this.o.mac(), page = { title: 'Cloud bills', live: null, off: v.on ? M.cloudOff(v) : '', sections: [], pay: null, fine: [] };
    if (!v.on || !v.known) return { ...page, wait: v.on && !v.down };
    const p = v.pay, names = Object.fromEntries(v.things.map((x) => [x.id, x.name])), x = (o) => ({ mine: o });
    for (const a of M.cloudAsks(v)) {
      const u = p && p.unpaid, refused = a.act === 'card' && p && p.state !== 'fine' && a.label === 'Change card', acts = [...(a.cancel ? [{ label: 'Cancel', cls: 'quiet', x: x({ do: 'not-now' }) }] : []), { label: a.label, cls: refused ? 'primary' : '', x: x({ do: a.act, ...(a.id ? { id: a.id } : {}) }) }];
      if (refused && u) page.sections.push({ h: a.t, rows: [{ icon: 'card', t: `${M.cloudMoney(u.total)} from ${M.cloudDay(u.date)}`, d: this.here(a.d), acts }] });
      else page.sections.push({ h: '', rows: [this.row({ icon: a.icon === 'limit' ? 'shield' : a.icon, t: a.t, d: a.d, acts })] });
    }
    if (v.things.length) page.sections.push({ h: 'What you have', right: 'A month', rows: v.things.map((y) => this.thing(y)) });
    if (p) {
      const rows = [], n = M.cloudNext(v);
      if (n) rows.push({ icon: 'again', t: n.t, d: n.d, r: n.total, ui: ['next'] });
      if (p.state === 'fine') rows.push({ icon: 'card', t: M.cloudCard(p.card), acts: [{ label: p.card ? 'Change' : 'Add', x: x({ do: 'card' }) }] });
      for (const b of c.all ? p.past : p.past.slice(0, SHOWN)) rows.push({ icon: 'disk', t: M.cloudDay(b.date), d: [this.what(b, names), M.CLOUD_PAST[b.state]].filter(Boolean).join('. '), r: M.cloudMoney(b.total), ui: ['bill', b.number] });
      if (!c.all && p.past.length > SHOWN) rows.push({ t: `Show all ${p.past.length}`, ui: ['all'] });
      if (rows.length) page.sections.push({ h: 'Bills', rows });
      const l = M.cloudLimit(v), w = v.waits && !v.waits.id;
      if (l) page.sections.push({ h: 'Limit', rows: [w ? { icon: 'shield', t: `Finish on ${mac}`, d: `Confirm ${M.cloudMoney(v.waits.to)} a month in the browser there.`, acts: [{ label: 'Cancel', cls: 'quiet', x: x({ do: 'not-now' }) }, { label: 'Open again', x: x({ do: 'again' }) }] }
        : { icon: 'shield', t: `${l.text}${l.part === null ? '' : ' a month'}`, ...(l.part === null ? {} : { bar: l.part / 100, barCls: l.part >= 100 ? 'wa' : '' }), acts: [{ label: 'Change', ui: ['limit', v.limit.limit === null ? '' : String(v.limit.limit / 1e6)] }] }] });
      if (p.pretend) page.fine.push('A trial: the money is pretend.');
    }
    return page;
  }
  thing(y) {
    const t = M.cloudThing(y), well = t.state && t.state.cls === 'ok', pj = y.kind === 'project' && this.o.project(y.id);
    const row = this.once({ icon: { pylon: 'cloud', project: 'box', database: 'memory', storage: 'disk', website: 'globe', server: 'chip' }[y.kind] || 'box', t: t.t, d: well ? '' : this.here(t.d), st: t.state && { ...t.state, work: !t.state.cls }, r: t.fee.replace(/ a month$/, '') });
    if (t.used !== null) Object.assign(row, { bar: t.used / 100, barCls: 'wa', d: this.here(t.d) });
    if (t.back) return y.kind === 'pylon' ? { ...row, acts: [{ label: 'Bring it back', ui: ['page', y.id] }] } : row;
    return y.kind === 'pylon' ? { ...row, ui: ['page', y.id] } : pj ? { ...row, ui: ['project', pj.id] } : row;
  }
  // What an earlier one was for, once it's known: each is asked for once.
  what(b, names) {
    const k = `${b.number} ${b.state}`, had = this.fors.get(k);
    if (had) return M.cloudFor(had, names);
    if (had === undefined) {
      this.fors.set(k, null);
      Promise.resolve(this.o.mineDo({ do: 'bill', number: b.number })).then((r) => { if (r && r.bill) { this.fors.set(k, r.bill); if (this.o.changed) this.o.changed(); } else this.fors.delete(k); }, () => this.fors.delete(k));
      while (this.fors.size > 300) this.fors.delete(this.fors.keys().next().value);
    }
    return '';
  }

  /* ---------- What's pressed there ---------- */
  // a: { x: a button's } or { ui: [what, value] }. → { page, say, paper, bill }
  async press(p, a) {
    const c = p.cloud, ui = Array.isArray(a.ui) ? a.ui.map((y) => s(y, 200)) : null;
    if (!c) return { page: null };
    if (ui) return ui[0] === 'bill' || ui[0] === 'next' ? this.bill(ui) : this.own(p, c, ui);
    const mine = a.x && a.x.mine;
    return mine ? this.money(p, mayMine(mine)) : this.pylon(p, c, mayPage(a.x));
  }
  own(p, c, [what, v]) {
    const { ui } = c;
    if (what === 'tier') ui.tier = v;
    if (what === 'move') { const w = this.o.page().movable.find((y) => y.ws === v); if (w) ui.move[v] = !(v in ui.move ? ui.move[v] : !w.stays); }
    if (what === 'sure') ui.sure = v === 'yes' ? 'yes' : '';
    if (what === 'all') c.all = true;
    return this.now(p);
  }
  async pylon(p, c, x) {
    if (!x) return { say: `That’s only done on ${this.o.mac()}.`, ...this.now(p) };
    if (x.do === 'order') { c.ui.sure = ''; c.ordering = true; c.last = this.o.page().last || ''; }
    const r = (await this.o.pageDo(x)) || {}, f = r.fault, word = f && f.word, more = {};
    if (x.do === 'paper') return f ? { say: this.here(f.say) } : { paper: this.paper(c, r) };
    if (x.do === 'remove') c.ui.sure = ['no_key', 'remove_failed'].includes(word) ? 'nokey' : '';
    if (x.do === 'stay') c.ui.sure = '';
    if (x.do === 'key') { c.ui.which = word === 'which' ? (f.needs || {}).keys || [] : null; if (word === 'no_key') c.ui.paperBack = true; }
    const quiet = x.do === 'order' || (x.do === 'remove' && c.ui.sure) || (x.do === 'key' && ['which', 'no_key'].includes(word));
    if (f && !quiet) more.say = this.here(f.say);
    else if (!f && (x.do === 'card' || x.do === 'open-again')) more.say = this.opens();
    return p.cloud === c ? { ...more, ...this.now(p) } : more; // (they went on to another page meanwhile)
  }
  opens() { return `It’s open in the browser on ${this.o.mac()}.`; }
  paper(c, r) {
    const one = this.o.page().list.find((y) => y.id === c.id), w = W.cpPaper(one ? one.title : 'Pylon Cloud');
    return { h: w.h, lead: w.lead.replace('Your Mac', () => this.o.mac()).replace('your Mac', () => this.o.mac()), fine: `${w.fine}${r.works ? '' : ' It works once Pylon Cloud has taken it in, in a few minutes.'}`, groups: W.cpGroups(r.paper) };
  }
  async money(p, x) {
    if (!x) return { say: `That’s only done on ${this.o.mac()}.`, ...this.now(p) };
    if (x.do === 'limit' && Number.isNaN(x.to)) return { say: 'Type an amount.' };
    const r = (await this.o.mineDo(x)) || {}, opened = ['card', 'again'].includes(x.do) || r.opened;
    return { ...(r.fault ? { say: this.here(r.fault), bad: true } : opened ? { say: this.opens() } : {}), ...this.now(p) };
  }
  async bill([what, number]) {
    const v = this.o.mine(), names = Object.fromEntries((v.things || []).map((x) => [x.id, x.name]));
    if (what === 'next') return v.pay && v.pay.next ? { bill: M.cloudBill(v.pay.next, true, names) } : {};
    const r = await this.o.mineDo({ do: 'bill', number: s(number) });
    return r.fault ? { say: r.fault } : { bill: M.cloudBill(r.bill, false, names) };
  }
}
module.exports = { PhoneCloud, mayPage, mayMine };

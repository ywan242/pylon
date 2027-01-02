'use strict';
// Pylon on a phone (phone/app.js, in the phone's browser): what it may see and do here.
//
// Unlike another Mac (home.js) a phone gets no screen of its own. It asks a few fixed things: the agents
// and what needs the user; one conversation; say something in it, answer its card, stop it. Nothing else
// here can be reached from it: no page, no file but those in a conversation, no key, password or card.
// Of commands, only the ones an agent suggested in one: it says which card, never the words of a command.
// What it looks at is sent again whenever it changes, only the part that did.
const crypto = require('crypto');
const { EventEmitter } = require('events');
const { Link, Room } = require('./link');
const { push, cleanSub } = require('./push');
const STEPS = require('../ui/pages/steps.js');
const { mayTake } = require('../ui/pages/offline.js');
const { turnsOf, aheadOf, listOf, compactedOnce, setsLast } = require('../ui/pages/turns.js');
const { tail } = require('./suggested');
const { WordsOut } = require('./words-out');
const { mailIn, single, MailIn } = require('./mailbox');

const V = 1; // what's said between the two: the phone's app may be newer or older than this Pylon
const IN_USE = 5 * 60000, SOON = 200;
const FILE_MAX = 50 * 1024 * 1024, KEPT = 200;
const MORE = 40, STEP_CUT = 100, OUT_MAX = 60000;

/* ---------- What it sees ---------- */
const cut = (s, n) => { s = String(s || ''); return s.length > n ? [...s.slice(0, n)].slice(0, -1).join('') + '…' : s; };
const base = (p) => String(p).split('/').pop();
const IMG = /\.(png|jpe?g|gif|webp|heic)$/i;
const { IS_SOUND } = require('../ui/pages/sounds');
const files = (l) => (l || []).map((p) => ({ name: base(p), img: IMG.test(p), ...(IS_SOUND.test(p) ? { aud: true } : {}) }));
const THING = Object.assign({ shown: 'File' }, Object.fromEntries(require('./kinds').KINDS.map((k) => [k.kind, k.name])));
const noteOf = (now) => (['gone', 'arch'].includes(now.state) ? '' : [now.long, now.work ? 'in progress' : ''].filter(Boolean).join(' · '));
const things = (t, l) => (l || []).map((x) => {
  const now = (t.thingNow || {})[`${x.kind}|${x.ws}|${x.item}|${x.at}`] || { title: x.title, state: '' };
  return { kind: x.kind, name: now.title, sub: [THING[x.kind], now.state === 'gone' ? 'can’t be found' : now.state === 'arch' ? 'archived' : now.work ? 'in progress' : ''].filter(Boolean).join(' · '), pic: !!x.pic, ...(noteOf(now) ? { note: noteOf(now) } : {}) };
});

// What an agent at work is doing, in a few words, and since when. look: it can be opened (doing).
const nowOf = (t) => { if (t.waitsFor) return { text: `Waiting for ${t.waitsFor}` }; const n = STEPS.nowOf(t); return n && Object.assign(n, { look: true }); };
// Its last words, as a row of the list says them.
function lineOf(t) {
  const now = nowOf(t);
  if (now) return now.text;
  if (t.far) return `Waits for ${t.far.name}`;
  if (t.ai && t.status === 'waits') return t.ai.short;
  if (t.error && t.status === 'failed') return cut(STEPS.gist(t.error).first, 140);
  for (let i = t.steps.length - 1; i >= 0 && i > t.steps.length - 200; i--) {
    const s = t.steps[i];
    if (s.kind === 'text' && !s.sub && s.text.trim()) return cut(STEPS.gist(s.text).first, 140);
    if (s.kind === 'you' && !s.from && s.text) return cut(STEPS.gist(s.text).first, 140);
  }
  return cut(t.prompt ? STEPS.gist(t.prompt).first : t.about, 140);
}
// A conversation as a list of things to draw (t: phone-main.js, phoneTask). → { items, more: there's earlier }
function itemsOf(t, want, mac) {
  const n = t.steps.length, w = maker(t, mac, false);
  // Only as far back as is shown: whole hundreds of steps, so what's on screen doesn't change its groups as it grows.
  const from = Math.max(0, Math.floor((n - want * 12) / STEP_CUT) * STEP_CUT);
  if (!from) w.prompt();
  w.walk(from, n);
  return lastOf(w.out, want, from);
}
// Which step an item begins at ('w12', a turn in its line; 'p', the prompt).
const stepOf = (k) => (k === 'p' ? 0 : parseInt(String(k).replace(/^w/, ''), 10));
// So many at a time, and not one fewer at the top for each one more at the end.
// had: the first step it shows already. It stays the first until there are three times as many: cut off sooner, the page is drawn
// anew while they read, and what they read further up is gone. Never later than without it: a turn that's over is one line, and what
// it had is few then. more: so many more before it (Show earlier).
function lastOf(out, want, from, had = -1, more = 0) {
  let at = Math.max(0, Math.ceil((out.length - want) / (MORE / 2)) * (MORE / 2));
  const was = had < 0 ? -1 : out.findIndex((x) => stepOf(x.k) >= had);
  if (was >= 0 && out.length - was <= want * 3) at = Math.max(0, Math.min(at, was - more));
  return { items: out.slice(at), more: at > 0 || from > 0 };
}
// The job a message is part of; in someone else's agent there's only its name to say.
const jobOf = (t, s) => (s.job && s.job.name ? { job: t.there ? { name: s.job.name } : { id: s.job.id, project: s.job.project, name: s.job.name } } : {});
// Makes them of its steps. each: one for each thing it did (row), and a message it sent is one of those (ui/pages/fold.js, rowHtml).
function maker(t, mac, each) {
  const out = [];
  const you = (k, s) => {
    if (s.comments) out.push({ k, t: 'you', ...(s.mid ? { mid: s.mid } : {}), text: (s.comments.items || []).map((x) => `${x.n}. ${x.text}`).join('\n'), on: s.comments.on, at: s.at });
    else if (s.from) out.push({ k, t: 'msg', who: s.from.name, text: s.text, files: files(s.files), things: things(t, s.things), at: s.at, ...jobOf(t, s) });
    else out.push({ k, t: 'you', ...(s.mid ? { mid: s.mid } : {}), ...(s.who ? { by: s.who.name } : {}), text: s.safe || s.text, on: s.on || '', re: s.re || '', files: files(s.files), at: s.at });
  };
  const prompt = () => { if (t.kind !== 'agent' || t.prompt) you('p', { text: t.prompt, from: t.from, ...(t.there ? { who: { name: t.there.from } } : {}), files: t.attached, at: t.created }); };
  let run = [];
  // Steps, one after another: one line for all of them, what each did behind it.
  const done = () => {
    if (!run.length) return;
    if (each) { for (const x of run) if (x.msg) out.push(x.it); else if (!x.going) out.push({ k: x.k, t: 'row', text: x.d.text, ...(x.bad ? { bad: 1 } : {}) }); run = []; return; }
    const bad = run.filter((x) => x.bad).length, l = run.filter((x) => !x.going);
    if (l.length) out.push({ k: run[0].k, t: 'did', text: l.length === 1 && l[0].n === 1 ? l[0].d.text : STEPS.sumText(l, 3), bad, list: l.length > 1 ? l.slice(-30).map((x) => cut(x.d.text, 120) + (x.n > 1 ? ` ×${x.n}` : '')) : [] });
    run = [];
  };
  const near = (i) => ((t.needsIn || {})[i] || []).forEach((n, j) => out.push({ k: `${i}n${j}`, t: 'need', id: n.task, who: n.name, text: `${n.name}${n.card ? `: ${n.card.title}` : ` · ${n.said}`}`, ...(n.card ? { card: nearCard(n.card, mac) } : { said: n.said }) }));
  // may(i): whether that one is among them.
  function walk(from, to, may = () => true) {
    for (let i = from; i < to; i++) {
      const s = t.steps[i], k = String(i);
      if (s.sub || !may(i) || (s.kind === 'made' && !(s.things || []).length)) continue; // (sub: a subagent's; no things: its cards moved under the answer)
      if (s.kind === 'cmd') {
        if ((/^pyl crew\b/.test(s.cmd || '') && s.state !== 'error') || STEPS.sentHere(t, s, i)) continue;
        const read = /^read (\S+)$/.exec(s.cmd || '');
        if (read && (s.image || STEPS.IS_SHOT.test(read[1]))) continue;
        const d = STEPS.describe(s.cmd || '', s.out, s.desc), bad = s.state === 'error', last = run[run.length - 1];
        if (last && !each && !bad && !last.bad && last.d.text === d.text && last.d.icon === d.icon && s.state !== 'run') last.n++;
        else run.push({ k, d, n: 1, bad, going: s.state === 'run' });
        continue;
      }
      if (s.kind === 'plan' || (s.kind === 'compacted' && !compactedOnce(t.steps, i))) continue;
      const job = s.kind === 'sent' && !!((t.assist && t.assist.jobs) || {})[i], who = s.kind === 'sent' ? s.to || {} : s.kind === 'you' && !s.comments && !s.ran ? s.from : null;
      if (each && who && !job) {
        const to = s.kind === 'sent', name = (who.kind === 'loop' ? 'Keep going' : who.name) || '';
        run.push({ msg: true, it: { k, t: 'msg', line: true, ...(to ? { to } : {}), ...(who.hook ? { hook: true } : {}), who: name, text: s.text, files: files(s.files), things: things(t, s.things), at: s.at, ...jobOf(t, s) } });
        continue;
      }
      done();
      if (s.kind === 'you' && s.ran) continue; // (a command they ran: its card says so)
      if (s.kind === 'you') you(k, s);
      else if (s.kind === 'text') {
        if (s.text.trim()) out.push({ k, t: 'say', text: s.text, at: s.at || 0 });
        // The cards of the agents it speaks of (asks-main.js, needsIn): each to answer here, or how it ended.
        near(i);
      }
      else if (s.kind === 'sent') out.push({ k, t: 'msg', to: true, who: (s.to || {}).name || '', text: s.text, files: files(s.files), things: things(t, s.things), at: s.at, ...jobOf(t, s) });
      else if (s.kind === 'made') out.push({ k, t: 'things', things: things(t, s.things) });
      else if (s.kind === 'files' && s.shown) out.push({ k, t: 'things', files: files(s.names) });
      else if (s.kind === 'agent') out.push({ k, t: 'did', text: `Subagent: ${s.title}`, bad: s.state === 'error' ? 1 : 0, list: [], going: s.state === 'run', sign: s.state === 'run' ? 'run' : s.state === 'error' ? 'bad' : 'ok' });
      else if (s.kind === 'crew' && s.op === 'msg') out.push({ k, t: 'msg', who: s.from, text: s.text, files: [], things: [], at: s.at });
      else if (s.kind === 'signup') out.push({ k, t: 'did', text: `Signed up to ${s.name}${s.as ? ` as ${s.as}` : ''}`, bad: 0, list: [], sign: 'ok' });
      else if (s.kind === 'online') out.push({ k, t: 'did', text: `${s.name} ${s.what === 'domain' ? 'has its own domain' : 'is online'}: ${s.to}`, bad: 0, list: [], sign: 'ok' });
      else if (s.kind === 'setup') out.push({ k, t: 'setup', name: s.name, task: s.task, set: (t.setups || {})[s.task] || null });
      else if (s.kind === 'changed') out.push({ k, t: 'did', text: `Changed ${(s.names || []).join(', ') || 'it'}`, bad: 0, list: [], sign: 'ok' });
      else if (s.kind === 'note' && s.text) out.push({ k, t: 'meta', text: s.text, bad: s.tone === 'error' });
      else if (s.kind === 'compacted') out.push({ k, t: 'compacted', text: 'Conversation compacted', at: s.at || 0 });
      else if (s.kind === 'hooknote') out.push({ k, t: 'meta', text: s.text, bad: false });
    }
    done();
  }
  return { out, walk, prompt, near };
}

/* ---------- Turn by turn, its work in one line (ui/pages/turns.js) ---------- */
const turnsAt = (t, from) => turnsOf(t, from, { on: t.status === 'running' || (t.status === 'needs' && !!(t.working || t.there)), stopped: t.status === 'stopped' && !t.interrupted, ahead: aheadOf(t.steps, from) });
const foldK = (x) => `w${x.key}`;
// The same list, where a turn has a line for its work: { t: 'fold', text, at, stop, on: it goes on, v: another once there's more in it }.
// What it stands for comes when it's opened (foldOf). At work its newest words are there too, now: the next ones take their place
// (keeps: not theirs; did: something was done after them, so they're in the line as well). → turn: the last one's, on: it goes on.
function foldedOf(t, want, mac, had = -1, more = 0) {
  const n = t.steps.length;
  for (let back = want * 12, tries = 0; ; back += want * 24, tries++) {
    // (had: as far back as Show earlier goes below, or the next message takes away again what it brought.)
    // Back to where a turn begins, unless that's far: the line knows what it doesn't see (aheadOf).
    const far = Math.max(0, Math.floor((n - back) / STEP_CUT) * STEP_CUT), a = had >= 0 && n - had < want * 240 ? Math.min(far, had) : far, x0 = a && aheadOf(t.steps, a), from = x0 && a - x0.i < 600 ? x0.i : a;
    const w = maker(t, mac, true), l = turnsAt(t, from), z = l[l.length - 1];
    if (!from) w.prompt();
    // (It began with something that's in its turn's line now: with that turn, then.)
    const over = l.find((x) => x.line && x.fold.has(had)), first = over ? over.from : had;
    const isSet = (x) => x.t === 'setup';
    for (const x of l) {
      const at = w.out.length, last = () => { if (w.out.slice(at).some(isSet)) w.out.push(...setsLast(w.out.splice(at), isSet)); };
      if (!x.line) { w.walk(x.from, x.to); last(); continue; }
      const head = x.from + x.head;
      w.walk(x.from, head);
      w.out.push({ k: foldK(x), t: 'fold', text: x.line, at: x.on ? 0 : x.at, ...(x.stopped ? { stop: true } : {}), ...(x.on ? { on: true } : {}), v: inOf(t, x).filter((i) => t.steps[i].state !== 'run').length });
      // (What the user did about a card under words in the line stays: it's theirs.)
      let i = head;
      for (const f of x.fold) if ((t.needsIn || {})[f]) { w.walk(i, f, (j) => !x.fold.has(j)); w.near(f); i = f; }
      w.walk(i, x.to, (j) => !x.fold.has(j));
      const now = x.now >= 0 && w.out.find((y) => y.t === 'say' && y.k === String(x.now));
      if (now) Object.assign(now, { now: true, ...(x.keeps ? { keeps: true } : x.did ? { did: true } : {}) });
      last();
    }
    // Many steps may be few lines: further back then, till there's enough to read.
    if (from && w.out.length < want / 2 && tries < 8) continue;
    if (from && more && w.out.findIndex((x) => stepOf(x.k) >= first) < more && tries < 8) continue;
    return Object.assign(lastOf(w.out, want, from, first, more), z ? { turn: foldK(z), on: z.on, said: !!z.stopped } : {}); // (said: the line says it was stopped)
  }
}
const inOf = (t, x) => [...x.fold, ...(x.now >= 0 && x.did && !x.keeps ? [x.now] : [])].sort((a, b) => a - b);
// What one line stands for, k: its item's: { t: 'step', x: what it said or was told (or did, saying nothing), in: what it did then }. null: there's none such.
function foldOf(t, k, mac) {
  const i = /^w\d+$/.test(k) ? Number(k.slice(1)) : -1;
  if (i < 0 || i >= t.steps.length) return null;
  const x = turnsAt(t, i)[0];
  if (!x || !x.line) return null;
  const w = maker(Object.assign({}, t, { needsIn: null }), mac, true), l = new Set(inOf(t, x));
  w.walk(x.from, x.to, (j) => l.has(j));
  return listOf(w.out, (y) => y.t === 'say' || (y.t === 'msg' && !y.to), (y) => y.t === 'compacted').map((e) => ({ k: `s${e.x.k}`, t: 'step', ...e }));
}
/* ---------- Commands it suggested (a ```sh block in what it said) ---------- */
// What's on its card, in one word: the command, and how it stands there. Run counts only for just that, so once.
const markOf = (id, cmd, r) => crypto.createHash('sha256').update(JSON.stringify([id, cmd, r ? [r.state, r.at || 0] : 0])).digest('hex').slice(0, 24);
const said = (t, at) => { const s = /^\d+$/.test(String(at)) ? t.steps[Number(at)] : null; return s && s.kind === 'text' && !s.sub ? STEPS.shells(s.text) : []; };
// → { at: which words, n: which block in them, h, state: '' | 'running' | 'waiting' | 'done' | 'failed' | 'stopped', … }
function runsOf(t, items) {
  if (t.there) return []; // (someone else's agent: nothing it says runs here with a tap)
  const out = [];
  for (const x of items) {
    if (x.t !== 'say') continue;
    STEPS.shells(x.text).forEach(({ cmd }, n) => {
      if (!cmd) return;
      const r = STEPS.runFor((t.runs || {})[cmd], x.at), c = { at: x.k, n, h: markOf(t.id, cmd, r), state: '' };
      if (r && r.state === 'running') Object.assign(c, { state: r.ask ? 'waiting' : 'running', since: r.at, tail: r.ask ? '' : tail(t.outOf(cmd, x.at), 5), stop: !!r.stopAt, force: !!r.force });
      else if (r) Object.assign(c, { state: r.stopped ? 'stopped' : r.code ? 'failed' : 'done', code: r.code || 0, ms: r.ms || 0, since: r.at, tail: tail(r.out, 5) });
      out.push(c);
    });
  }
  return out.slice(-60);
}
// The one card that waits for the user. Those that need a key, a password or a card are only said: they're for the Mac.
function cardOf(t, mac) {
  const a = t.ask;
  // What it's about, as a row: a design, a note, a sheet, a picture or a file (an answer's picture: only that there is one).
  const about = a ? (a.things || []).map((x) => ({ kind: x.kind, name: x.title, sub: [THING[x.kind], x.kind === 'pic' ? x.sub : ''].filter(Boolean).join(' · '), pic: !!x.pic, still: x.kind === 'pic' && !x.pic })).concat((a.files || []).map((f) => ({ kind: 'file', name: String(f).split('/').pop(), sub: 'File', pic: false }))) : [];
  if (a && a.type === 'question') return { q: a.id, k: 'question', title: a.ask, options: (a.options || []).map((o) => ({ label: o.label, what: o.desc || '', ...(o.pic ? { pic: true } : {}) })), multi: !!a.multi, own: true, ...(about.length ? { about } : {}) };
  if (a) return { q: a.id, k: 'approve', title: a.ask || a.title, detail: String(a.detail || '').length > 4000 ? `${cut(a.detail, 4000)}\n\nAll of it is on ${mac}.` : a.detail || '', mono: !!a.mono, yes: a.yes || 'Allow', no: a.no || 'Don’t allow', risky: !!a.risky, ...(a.left ? { left: true } : {}), ...(about.length ? { about } : {}) };
  const NEVER = 'Keys and cards are never typed on a phone.';
  if (t.key) return { q: t.key.id, k: 'mac', title: t.key.title, ...(t.key.left ? { left: true } : {}), detail: `Add it on ${mac}. ${NEVER}`, no: 'Not now' };
  if (t.pay) return { q: t.pay.id, k: 'mac', title: t.pay.title, ...(t.pay.left ? { left: true } : {}), detail: `Pay on ${mac}. ${NEVER}`, no: 'Not now' };
  // page: its page can be opened from here (site, mark: whose); acts: what its card offers that needs nothing typed.
  const P = t.signin && t.signin.page ? { page: true, site: t.signin.name, mark: t.signin.at || null, ...(t.signin.going ? { going: true } : {}), ...(t.signin.acts.length ? { acts: t.signin.acts } : {}) } : {};
  if (t.signin && t.signin.went) return { q: t.signin.id, k: 'mac', title: `Signing in to ${t.signin.name}…`, detail: 'The code went in. The agent carries on by itself.' };
  if (t.signin && t.signin.code) return { q: t.signin.id, k: 'code', title: `What’s the code from ${t.signin.name}?`, detail: 'It goes straight into the page. The agent doesn’t see it.', n: t.signin.code.n, letters: t.signin.code.letters, no: 'Not now', ...P };
  if (t.signin && t.signin.mac) return { q: t.signin.id, k: 'mac', title: t.signin.title, detail: t.signin.mac.replace('{mac}', mac), no: 'Not now' };
  if (t.signin) return { q: t.signin.id, k: 'mac', title: t.signin.title, detail: !t.signin.page ? `Sign in on ${mac}.` : t.signin.chrome ? `That’s on ${mac}. Here, try another way to sign in on the page.` : '', no: 'Not now', ...P };
  // A step on a page, for the user: done there, or from here.
  if (t.guide) return { q: t.guide.id, k: 'page', title: cut(t.guide.say, 1200), site: t.guide.name, mark: t.guide.at || null, no: 'Not now' };
  // A command they ran asks something. A password is never typed, or shown, on a phone.
  const r = t.runAsk;
  if (r && r.kind === 'yesno') return { q: r.id, k: 'run', title: 'The command asks', detail: r.lines, mono: true, yes: 'Yes', no: 'No' };
  if (r && r.kind === 'password') return { q: r.id, k: 'mac', run: true, title: `Type your password on ${mac}`, detail: 'The command asks for it there. It can’t be typed on the phone.' };
  if (r) return { q: r.id, k: 'mac', run: true, title: `Answer on ${mac}`, detail: r.lines, mono: true };
  if (t.far) return farCard(t.far);
  return t.status === 'needs' ? { q: '', k: 'mac', title: 'Waiting for you on the page', detail: `Open this conversation on ${mac}.` } : null;
}
// On a server: the AI it waits for, to be signed in to here (signin-far.js, card).
const farCard = (f) => Object.assign({ q: `ai:${f.ai}`, k: 'ai', title: `Sign in to ${f.name}`, detail: f.say || '' }, f.way ? { way: f.way, name: f.name, run: f.run, url: f.url, type: f.type, opened: f.opened, checking: f.checking, bad: f.bad } : {});
// The same for a card in another agent's words, from what asks-main.js makes of it (needs.js).
function nearCard(c, mac) {
  if (c.k === 'question') return cardOf({ ask: { id: c.q, type: 'question', ask: c.title, options: c.options, multi: c.multi, things: c.things, files: c.files } }, mac);
  if (c.k === 'approve') { const l = (v) => (c.opts.find((x) => x.v === v) || {}).label; return cardOf({ ask: { id: c.q, ask: c.title, detail: c.detail, mono: c.mono, risky: c.risky, yes: l('allow'), no: l('deny'), things: c.things, files: c.files, left: c.left } }, mac); }
  // (A setup's sign-in says which site; that opens in its own conversation.)
  const at = c.for && c.k === 'signin' && !c.noPage && !c.plain && c.site;
  return { q: c.q, k: 'mac', title: c.title, detail: '', ...(at ? { site: at.name, mark: { letter: at.letter, color: at.color, fg: at.fg }, no: 'Not now' } : {}) };
}
// All that wait over its message box (asks-main.js, cardsOver), each with whose it is. Its own key, sign-in or step on a page says
// what to do about it; another agent's is settled in that one's conversation.
function cardsOf(t, mac) {
  return (t.far ? [Object.assign(farCard(t.far), { id: t.id, who: t.name })] : []).concat((t.cards || []).map((c) => {
    const own = c.task === t.id, is = (x) => x && x.id === c.q, one = (o) => cardOf(o, mac);
    const x = !own || c.k === 'question' || c.k === 'approve' ? nearCard(c, mac) : c.k === 'key' ? one({ key: { id: c.q, title: c.title, left: c.left } }) : c.k === 'pay' ? one({ pay: { id: c.q, title: c.title, left: c.left } })
      : c.k === 'signin' ? one({ signin: is(t.signin) ? t.signin : { id: c.q, title: c.title } }) : is(t.guide) ? one({ guide: t.guide }) : is(t.runAsk) ? one({ runAsk: t.runAsk }) : Object.assign(one({ status: 'needs' }), { q: c.q });
    return Object.assign(x, { id: c.task, who: c.name, at: c.at, ...(c.for ? { for: c.for } : {}) });
  }));
}
function talkOf(t, want, mac, had = -1, more = 0) {
  const l = foldedOf(t, want, mac, had, more);
  const waits = (m) => ({ id: m.id, k: 'q' + m.id, ...(mayTake(m) && !(m.files || []).length ? { back: 1 } : {}), ...(m.mid ? { mid: m.mid } : {}), ...(m.out ? { out: m.out, box: m.box, why: m.why, no: m.no, ...(m.q ? { q: m.q } : {}) } : {}), at: m.at, who: m.from ? m.from.name : '', ...(m.who ? { by: m.who.name } : {}), ...(((m.who || {}).id || '') !== ((t.turnOf || {}).id || '') ? { after: t.turnOf ? `${t.turnOf.name}’s` : 'yours' } : {}), text: m.comments ? (m.comments.items || []).map((x) => x.text).join('\n') : m.safe || m.text, re: m.re || '', files: files(m.files) });
  return Object.assign({ id: t.id, name: t.name, status: t.status, working: !!t.working && !(t.there && t.nostop), now: nowOf(t), stops: !!(t.left && t.left.stops && t.status === 'running'), card: cardOf(t, mac), cards: cardsOf(t, mac), ...(t.signedIn ? { in: t.signedIn } : {}), site: t.site ? { conn: t.site.conn, name: t.site.name, host: t.site.host || '' } : null, error: t.error || '', ...(t.paused ? { paused: t.paused } : {}), ...(t.ai ? { ai: { name: t.ai.name, line: t.ai.line.replace('on this Mac', 'on your Mac'), ...(t.ai.needs ? { needs: true } : {}), ...(t.far ? { card: true } : {}) } } : {}), cut: t.status === 'stopped' && !!t.interrupted,
    first: t.first && t.first.about ? { about: t.first.about.replace('on this Mac', 'on your Mac'), starts: t.first.starts, wait: !!t.first.wait } : null,
    ...(t.there ? { there: t.there } : {}), took: t.status === 'done' || t.status === 'failed' ? t.ms || 0 : 0,
    queue: (t.queue || []).filter((m) => !m.ran).map(waits), ...((t.news || []).length ? { news: t.news.map(waits) } : {}), runs: runsOf(t, l.items) }, l);
}
const WAITS = { guide: 'your turn', approval: 'approval', question: 'question', 'sign-in': 'sign-in', manual: 'sign-in', key: 'key', pay: 'payment', command: 'command' };
// rows: phone-main.js's list, each with its task; pins: what's pinned in the left panel that a phone can open. → what needs the user first, then every agent by workspace, as a tree.
// ai: the rows of AIs to sign in to (farsign-main.js).
function homeOf(rows, spaces, mac, projects, pins, ai) {
  const word = (r) => WAITS[r.waiting] || 'needs you';
  const needs = rows.filter((r) => r.status === 'needs' && !r.setup) // (what it had set up is there itself)
    .map((r) => { const c = cardOf(r.task, mac); return { id: r.id, q: (c && c.q) || '', name: r.name, title: cut((c && c.title) || r.name, 160), kind: word(r), at: (r.task.ask && r.task.ask.at) || r.updated }; }).concat(ai || []).sort((a, b) => b.at - a.at);
  const groups = spaces.map((w) => {
    const mine = rows.filter((r) => r.ws === w.id && r.agent), ids = new Set(mine.map((r) => r.id)), out = [];
    const walk = (p, d) => { for (const r of mine.filter((x) => (ids.has(x.parent) ? x.parent : '') === p).sort((a, b) => a.n - b.n)) { out.push({ id: r.id, name: r.name, d, ...(r.project ? { pj: r.project } : {}), line: lineOf(r.task), mark: r.status === 'needs' || r.task.far ? 'needs' : r.status === 'running' ? 'work' : r.paused ? 'paused' : r.unseen ? 'new' : '', ...(r.paused ? { paused: r.paused } : {}) }); walk(r.id, d + 1); } };
    walk('', 0);
    const all = (projects || []).filter((x) => x.ws === w.id), at = (x) => all.indexOf(x); // (at: its place among them all)
    const pj = all.filter((x) => !x.there).map((x) => ({ id: x.id, name: x.name, at: at(x), ...(x.pylon ? { pylon: true } : {}), ...(x.online ? { online: x.online } : {}) }));
    // Someone else's, shared with the user, are apart: they have no page of their own.
    const th = all.filter((x) => x.there).map((x) => ({ id: x.id, name: x.name, at: at(x), from: x.there.from, ...(x.there.on ? {} : { off: true, since: x.there.since }) }));
    const pn = (pins || []).filter((x) => x.ws === w.id).map((x) => ({ key: x.key, look: x.look, name: x.name, ...(x.project ? { pj: x.project } : {}) }));
    return Object.assign({ name: w.name, rows: out }, pn.length ? { pins: pn } : {}, pj.length ? { projects: pj } : {}, th.length ? { theirs: th } : {});
  }).filter((g) => g.rows.length || g.projects || g.pins);
  return { mac, needs, groups };
}

/* ---------- What runs now, opened ---------- */
// t: a task, with what it left running (left) and leftOut(id): what one of those printed. → what the row
// opens; one: a key of runningOf, all of it. What's gone by now: null.
function doingOf(t, one) {
  const all = STEPS.runningOf(t);
  if (!one) return { now: STEPS.nowOf(t), list: all.map(({ key, text, since, sub }) => ({ key, text, since, sub: sub || '', tail: key[0] === 'b' ? tail(t.leftOut(key.slice(1)), 3) : '' })), before: STEPS.beforeOf(t, 3) };
  const x = all.find((y) => y.key === one);
  if (!x) return null;
  if (x.kind === 'helper') return { text: x.text, since: x.since, did: t.steps.filter((s) => s.sub === x.id && x.id && (s.kind === 'cmd' || s.kind === 'text')).slice(-60).map((s) => (s.kind === 'text' ? cut(STEPS.gist(s.text).first, 200) : STEPS.describe(s.cmd || '', s.out, s.desc).text)) };
  const b = one[0] === 'b' ? t.left.list.find((y) => 'b' + y.id === one) : t.steps[Number(one.slice(1))], out = one[0] === 'b' ? t.leftOut(b.id) : '';
  return { text: x.text, since: x.since, out: out.slice(-OUT_MAX), cut: out.length > OUT_MAX, cmd: cut(b.cmd, 20000) };
}

/* ---------- Each phone ---------- */
class Phone {
  constructor(d, link) {
    this.phone = true; this.live = null; // live: the page it uses (site-far.js): { id: the conversation, at: last asked for }
    Object.assign(this, { d, id: d.id, name: d.name, link, on: false, used: 0, talk: '', want: MORE, last: {}, files: new Map() });
  }
  inUse() { return this.on && this.link.isOpen && Date.now() - this.used < IN_USE; }
}

// o: { name(), rows(), spaces(), task(id) (null: not one a phone may see), steps(id) (its steps, as they are), say(id, text, files), answer(id, a, name), asked(id, q): that question still waits, decline(id, q, name),
//      ai: { needs(), opened(ai), code(ai, code) } (farsign-main.js),
//      pins() (those it can open; view and bytes take one's key, a.pin, for no conversation),
//      run: { start(id, cmd, said), stop(id, force), answer(id, q, yes), out(id, cmd, said) }, stop(id), now(id, qid), seen(id), save(name, type, data) → a path, pic(id, at, n, what, big) → data URL, view(id, a), bytes(id, a) (phone-view.js), page(id, does, a) (phone-page.js), livePage(id) (the tab it may use now), far() (site-far.js), touched(tab), signAct(id, q, act) (a button of a sign-in's card), keep(device), out(device) (it disconnected itself), off(id) (an agent off the list), pushKeys(),
//      cloud: phone-cloud.js's,
//      pylons() → { list, gone } (the user's in the cloud), pylonJoin(device, { id, room }), phonesAre(device, a) }
// 'change' (phone): it began or stopped using this Pylon.
class Phones extends EventEmitter {
  constructor(o) {
    super();
    this.o = o; this.all = new Map();
    setInterval(() => { const s = this.using().map((x) => x.id).join(); if (s !== this.was) { this.was = s; this.emit('change', null); } }, 15000).unref();
  }
  using() { return [...this.all.values()].filter((p) => p.inUse()); }
  // On someone's screen, also one that's only watched.
  open() { return [...this.all.values()].filter((p) => p.on && p.link.isOpen); }
  // Whether one shows this conversation now: it isn't unread then.
  shows(id) { return this.open().some((p) => p.talk === id); }

  add(d) {
    const l = new Link({ name: d.name, key: d.key, room: d.room, relay: d.relay, home: true }), p = new Phone(d, l);
    this.all.set(d.id, p);
    // The words of an answer as they're written, in the conversation on its screen: { id, k (the item it will be), from, text }.
    p.words = new WordsOut({ steps: this.o.steps, first: () => this.send(p), send: (id, { at, from, text }) => { if (p.on && p.talk === id) l.event('say', { id, k: String(at), from, text }); } });
    const may = (id) => { const t = this.o.task(String(id || '')); if (!t) throw new Error('That conversation isn’t there any more.'); return t; };
    const did = (fn) => async (a) => { p.used = Date.now(); if (!p.on && l.isOpen) { p.on = true; this.emit('change', p); } return fn(a || {}); };
    // What's on its screen: the list, or one conversation (talk), so far back (want). It's sent as it is, then as it changes.
    l.handle('look', did((a) => {
      // (own: the Mac that brought this phone isn't on it any more, so it takes this Pylon's own key for notifications.)
      if (a.own && d.pushKeys) { d.pushKeys = null; d.push = null; this.o.keep(d); }
      const talk = a.talk && this.o.task(String(a.talk)) ? String(a.talk) : '', T = talk && this.o.task(talk);
      // (to: a step to go to. So many that the list begins before it: lastOf.)
      const to = T && a.to >= 0 ? Math.max(0, Math.min(Math.floor(a.to), T.steps.length - 1) - 6) : -1;
      const want = Math.min(2000, Math.max(MORE, a.want | 0, to < 0 ? 0 : Math.ceil((T.steps.length - to) / 3)));
      // The same one again (Show earlier, unlocked, back online): from the first it had, or as many more before it as it asks for.
      const again = !!talk && talk === p.talk && want >= p.want;
      p.more = again ? (p.more || 0) + want - p.want : 0;
      p.last = to >= 0 ? { first: to } : again ? { first: p.last.first } : {};
      p.talk = talk; p.want = want; p.words.clear();
      if (p.talk) this.o.seen(p.talk);
      this.o.looked(); p.limits = JSON.stringify(this.o.limits());
      setImmediate(() => this.send(p));
      const cloud = this.o.cloud ? this.o.cloud.brief() : null; p.brief = JSON.stringify(cloud);
      return { v: V, ...(cloud ? { cloud } : {}), offs: true, mac: this.o.name(), talk: p.talk, want, push: !!d.push, key: (d.pushKeys || this.o.pushKeys()).pub, voice: this.o.talk(), limits: JSON.parse(p.limits) };
    }));
    // The sheet with how much of the AIs' plans is used opened: what's known now; what's new comes as the event limits.
    l.handle('limits', did(() => { const v = this.o.limits(true); p.limits = JSON.stringify(v); return v; }));
    // Talking to Pylon: its call's offer in, the answer out (src/voice.js); what's said and done comes as events.
    const voice = { id: d.id, talk: () => p.talk, send: (e) => l.event('voice', e) };
    l.handle('voice', did((a) => this.o.voice(voice, { does: ['stop', 'heard', 'ready'].includes(a.does) ? a.does : 'start', sdp: String(a.sdp || '').slice(0, 100000), to: String(a.to || ''), take: a.does === 'heard' && !!a.take, me: a.does === 'heard' && !!a.me, cue: String(a.cue || '').replace(/[^\w ,]/g, '').slice(0, 60) })));
    p.hush = () => Promise.resolve(this.o.voice(voice, { does: 'stop' })).catch(() => {});
    // The message box had been tapped and no keyboard came: it got a new box. Said in the log, as nobody sees it here.
    l.handle('nokeys', did((a) => { this.o.noKeys(String(a.tap || '').replace(/[^\w ,+-]/g, '').slice(0, 200)); return true; }));
    l.handle('away', () => { p.hush(); this.unlive(p); if (p.on) { p.on = false; this.emit('change', p); } return true; });
    // What a turn's one line stands for, opened there.
    l.handle('fold', did((a) => ({ items: foldOf(may(a.id), String(a.k || ''), this.o.name()) })));
    l.handle('past', did((a) => this.o.past({ before: String(a.before || ''), n: a.n | 0 })));
    l.handle('say', single(did((a) => this.say(p, this.o.off(String(a.id || '')) || may(a.id), a)))); // (off: an agent off the list, which this brings back)
    l.handle('file', did((a) => this.file(p, a)));
    l.handle('answer', did((a) => { may(a.id); if (!['allow', 'deny', 'answer', 'skip'].includes(a.choice)) return false; return this.o.answer(String(a.id), { q: String(a.q), choice: String(a.choice), picked: (Array.isArray(a.picked) ? a.picked : []).map(String) }, p.name); }));
    l.handle('decline', did((a) => { may(a.id); return this.o.decline(String(a.id), String(a.q), p.name); }));
    // An AI signed in to from here, on a server: its page was opened, or the code from it, which goes to its program and is kept nowhere.
    l.handle('ai', did((a) => (a.does === 'code' ? this.o.ai.code(String(a.ai || ''), String(a.code || '').slice(0, 4000)) : this.o.ai.opened(String(a.ai || '')))));
    l.handle('stop', did((a) => { may(a.id); return this.o.stop(String(a.id)); }));
    l.handle('now', did((a) => { may(a.id); return this.o.now(String(a.id), String(a.qid)); }));
    l.handle('pic', did((a) => { may(a.id); return this.o.pic(String(a.id), String(a.at), a.n | 0, ['thing', 'answer', 'about'].includes(a.what) ? a.what : 'file', !!a.big); }));
    // What's shown there, looked at: an artboard, a page, a note, a sheet; or a file, a piece at a time.
    const one = (a) => ({ at: String(a.at), n: a.n | 0, what: ['thing', 'link', 'answer', 'about'].includes(a.what) ? a.what : 'file', to: String(a.to || ''), ...(a.in ? { in: String(a.in).slice(0, 2000) } : {}), ...(a.pin ? { pin: String(a.pin) } : {}) });
    // (Something pinned is in no conversation: it's asked for by its pin, and seen only while it's pinned, phone-main.js.)
    const from = (a) => { if (a.pin) return ''; may(a.id); return String(a.id); };
    l.handle('view', did((a) => this.o.view(from(a), Object.assign(one(a), { part: a.part | 0, turned: !!a.turned, want: Math.min(5000, a.want | 0) }))));
    l.handle('bytes', did((a) => this.o.bytes(from(a), Object.assign(one(a), { from: Math.max(0, a.from | 0) }))));
    l.handle('sound', did((a) => this.o.sound(from(a), Object.assign(one(a), { from: Math.max(-1, a.from | 0) }))));
    // The website it's on: as it looks now; and, while it waits for the user there, used from here (phone-page.js).
    l.handle('page', did((a) => {
      may(a.id);
      if (a.does === 'live') return this.live(p, String(a.id), a);
      if (a.does === 'act') return this.o.signAct(String(a.id), String(a.q || ''), String(a.act || ''));
      if (p.live && a.does === 'look' && a.live) p.live.at = Date.now();
      const does = ['look', 'tap', 'scroll', 'type', 'choose', 'back', 'code', 'box'].includes(a.does) ? a.does : 'look';
      return this.o.page(String(a.id), does, { live: !!(a.live && p.live), have: String(a.have || ''), big: !!a.big, x: a.x, y: a.y, by: a.by, n: a.n | 0, text: String(a.text || ''), pw: !!a.pw, q: String(a.q || ''), not: !!a.not, ok: !!a.ok });
    }));
    l.on('event', (name, a) => { if (name === 'site' && p.live && a) this.touch(p, a); });
    l.handle('run', did((a) => this.run(may(a.id), a)));
    // A project (docs/PROJECTS.md): its page, a file of its Resources a piece at a time; files added, a version gone back to, a new agent on it.
    l.handle('project', did(async (a) => {
      const id = String(a.id || ''), rel = String(a.rel || '');
      if (a.does === 'bytes') return this.o.project.bytes(id, rel, Math.max(0, a.from | 0));
      if (a.does === 'back') return this.o.project.back(id, String(a.to || ''));
      if (a.does === 'agent') return this.o.project.agent(id, cut(a.name, 60), cut(a.about, 300));
      if (a.does === 'job') return this.o.project.job(id, String(a.job || ''));
      if (a.does !== 'add') return this.o.project.look(id, rel);
      const ids = (Array.isArray(a.files) ? a.files : []).map(String), list = ids.map((f) => (p.files.get(f) || {}).path);
      if (list.some((x) => !x)) throw new Error('Those files didn’t arrive. Add them again.');
      const n = await this.o.project.add(id, list, rel);
      for (const f of ids) p.files.delete(f);
      return n;
    }));
    // A message of theirs to someone else's agent, that waits for that one's Mac, taken back. → { text, files: their names } or null
    l.handle('takeback', did((a) => { may(a.id); return this.o.takeBack(String(a.id), String(a.mid)); }));
    l.handle('doing', did((a) => { const t = may(a.id), one = String(a.one || ''); return doingOf(t, one) || { gone: true }; }));
    // Where its notifications go (none: it doesn't want them).
    l.handle('push', did((a) => { const was = JSON.stringify(d.push || null); d.push = a.sub ? cleanSub(a.sub) : null; if (JSON.stringify(d.push) !== was) this.o.keep(d); return !!d.push; }));
    // The user's other Pylons, for this phone to connect with by itself (phone-pylons.js); which there are comes as an event from then on.
    l.handle('pylons', did(() => { const said = this.o.pylons(); p.pylons = JSON.stringify(said); return said; }));
    l.handle('pylon-join', did((a) => this.o.pylonJoin(d, { id: String(a.id || ''), room: String(a.room || '') })));
    // The user's cloud: its pages, and what their buttons do (phone-cloud.js).
    l.handle('cloud', did((a) => this.o.cloud.open(p, a)));
    l.handle('cloud-do', did((a) => this.o.cloud.press(p, a)));
    l.handle('off', () => { setImmediate(() => this.o.out(d)); return true; });
    l.on('open', () => { p.cloud = null; p.brief = undefined; p.last = { first: p.last.first }; p.words.clear(); this.emit('change', p); });
    l.on('lost', () => { this.unlive(p); if (p.on) { p.on = false; this.emit('change', p); } });
    l.room.on('gone', () => l.room.make(d.owner).catch(() => {}));
    p.box = mailIn(d, l, () => this.o.keep(d), { off: () => this.o.out(d) }); // what was written on it while this Mac was away
    l.start();
    return l;
  }
  remove(d) {
    const p = this.all.get(d.id);
    if (!p) { // (not let in yet, since this start: devices.js)
      if (d.room) { new MailIn({ key: d.key, relay: d.relay, owner: d.owner, mids: {} }).bye().catch(() => {}); new Room(d.relay, d.room).remove(d.owner); }
      return;
    }
    this.all.delete(d.id);
    // (Not there now: it finds on the relay that it's disconnected, and forgets what it kept of this Mac.)
    p.hush(); this.unlive(p); p.box.bye().catch(() => p.box.end(true));
    p.link.fns.clear(); // (until it has heard that, nothing it still asks is done)
    p.link.event('bye', {});
    setTimeout(() => p.link.end(d.owner), 1500);
  }
  quit() { for (const p of this.all.values()) p.link.end(); }
  // What another Mac of the user's writes while this one is off (src/waits.js): taken as a phone's. l: its connection. → where it waits
  writes(d, l) {
    const p = { d, name: d.name, files: new Map() }, may = (id) => { const t = this.o.off(String(id || '')) || this.o.task(String(id || '')); if (!t) throw new Error('That conversation isn’t there any more.'); return t; };
    l.handle('file', (a) => this.file(p, a || {}));
    l.handle('say', single(async (a) => this.say(p, may(a.id), a)));
    l.handle('answer', (a) => { may(a.id); return a.choice === 'skip' && this.o.answer(String(a.id), { q: String(a.q), choice: 'skip', picked: [] }, p.name); });
    return mailIn(d, l, () => this.o.keep(d), { phones: (a) => this.o.phonesAre(d, a) });
  }

  /* ---------- A page used from it, live (site-far.js) ---------- */
  live(p, id, a) {
    this.unlive(p);
    if (a.off) return true;
    const t = this.o.livePage(id), size = (n) => Math.min(1400, Math.max(200, Math.round(Number(n) || 0)));
    if (!t) return { live: false };
    this.o.far().on(p, { g: a.g, k: a.k }, { wc: t.wc, b: [0, 0, size(a.w), size(a.h)] });
    p.live = { id, at: Date.now(), tick: setInterval(() => { if (Date.now() - p.live.at > 6000 || this.o.livePage(id) !== t) this.unlive(p); else this.o.far().fits(p); }, 1000) };
    return { live: true, tab: t.wc.id };
  }
  unlive(p) { if (!p.live) return; clearInterval(p.live.tick); p.live = null; this.o.far().gone(p); }
  // Fingers only: words go by `type`, which looks at the box first.
  touch(p, a) {
    const t = this.o.livePage(p.live.id), l = (Array.isArray(a.l) ? a.l : []).filter((x) => x && ['down', 'up', 'move', 'wheel'].includes(x.t));
    if (!t || t.wc.id !== a.v) return;
    if (l.length) { p.used = Date.now(); this.o.touched(t); }
    this.o.far().got(p, { v: a.v, g: a.g, drew: a.drew, l });
  }

  /* ---------- What changed, to those looking ---------- */
  project(id) { for (const p of this.open()) if (p.on && !p.talk) p.link.event('project', { id }); }
  tell() {
    if (this.soon || !this.open().length) return;
    this.soon = setTimeout(() => { this.soon = null; for (const p of this.open()) this.send(p); }, SOON);
  }
  saying(id, text) { for (const p of this.open()) if (p.talk === id) p.words.more(id, text); }
  send(p) {
    if (!p.on || !p.link.isOpen) return;
    try { if (p.talk) this.sendTalk(p); else this.sendHome(p); } catch (e) { console.error('Phone:', e); }
  }
  sendHome(p) {
    // (past: the last card that ended; another one, and the history of Needs you has more.)
    const h = Object.assign(homeOf(this.o.rows(), this.o.spaces(), this.o.name(), this.o.projects(), this.o.pins(), this.o.ai.needs()), { past: this.o.pastNew() }), s = JSON.stringify(h);
    if (p.last.home === s) return;
    // An agent paused, or on again: its project's page, if that's the one on show, is asked for anew.
    const paused = {}, had = p.last.paused;
    for (const r of h.groups.flatMap((g) => g.rows)) if (r.pj) paused[r.pj] = (paused[r.pj] || '') + (r.paused ? `${r.id} ${r.paused};` : '');
    p.last = { home: s, paused };
    p.link.event('home', Object.assign({ clock: Date.now() }, h));
    if (had) for (const id of Object.keys(paused)) if (paused[id] !== (had[id] || '')) p.link.event('project', { id });
  }
  sendTalk(p) {
    const t = this.o.task(p.talk, true);
    if (!t) { p.link.event('gone', { id: p.talk }); p.talk = ''; return; }
    const { items, ...head } = talkOf(t, p.want, this.o.name(), p.last.first, p.more);
    p.more = 0;
    const all = items.map((x) => JSON.stringify(x)), was = p.last.items || [], h = JSON.stringify(head);
    let same = 0;
    while (same < all.length && same < was.length && all[same] === was[same]) same++;
    if (p.last.head === h && same === all.length && same === was.length) return;
    p.last = { head: h, items: all, first: items.length ? stepOf(items[0].k) : -1 };
    // keep: how many of the first it has already; the rest follow. clock: this Mac's, for how long things take.
    p.link.event('talk', Object.assign(head, { clock: Date.now(), keep: same, items: items.slice(same) }));
  }
  // Whether they can talk to Pylon is another answer, or connecting ChatGPT went on (talk-main.js): each its own.
  talks() { for (const p of this.open()) if (p.on) p.link.event('talks', this.o.talk()); }
  // How much of an AI's plan is used changed.
  limits() {
    const on = this.open().filter((p) => p.on);
    if (!on.length) return;
    const v = this.o.limits(), s = JSON.stringify(v);
    for (const p of on) if (p.limits !== s) { p.limits = s; p.link.event('limits', v); }
  }
  // Something of the cloud changed: those that asked hear it.
  cloud() { if (this.o.cloud) this.o.cloud.tell(() => this.open()); }
  // A card answered: the other phones that show it say where, for a moment.
  answered(id, q, by, not) { for (const p of this.open()) if (p.name !== not && p.talk === id) p.link.event('answered', { id, q, by }); }

  // A notification on every phone that takes them: who, what it wants, and what it's about (src/notice.js: a lock screen shows it).
  wants() { return [...this.all.values()].some((p) => p.d.push); }
  ping(o) {
    for (const { d } of this.all.values()) {
      if (!d.push) continue;
      const at = d.push;
      // (py: which of the phone's Pylons says it)
      push(d.pushKeys || this.o.pushKeys(), at, Object.assign({ py: d.room.slice(0, 12) }, o)).then((r) => { if (r === 'gone' && d.push === at) { d.push = null; this.o.keep(d); } else if (r !== 'ok') console.error('Phone notification:', r); }, (e) => console.error('Phone notification:', e.message));
    }
  }

  /* ---------- What it does ---------- */
  // A command on a card, by where the card is and what was on it (h). Another by now: it's not run, and the new one comes.
  async run(t, a) {
    if (a.does === 'yes' || a.does === 'no') return { ok: this.o.run.answer(t.id, String(a.q || ''), a.does === 'yes') };
    const { cmd } = said(t, a.at)[a.n | 0] || {};
    if (!cmd) return { gone: true };
    const when = t.steps[Number(a.at)].at || 0, r = STEPS.runFor((t.runs || {})[cmd], when);
    if (a.does === 'out') { const s = this.o.run.out(t.id, cmd, when), cut = s.length > OUT_MAX; return { cmd, text: cut ? s.slice(-OUT_MAX) : s, cut: cut || !!(r && r.cut) }; }
    if (markOf(t.id, cmd, r) !== a.h) return { gone: true };
    if (a.does === 'stop' || a.does === 'force') return { ok: !!(r && r.live) && this.o.run.stop(t.id, a.does === 'force') };
    if (a.does !== 'start') return { ok: false };
    const x = await this.o.run.start(t.id, cmd, when);
    return x && x.busy ? { busy: true } : { ok: !!x };
  }
  // A file for a message, in pieces: kept here until the message comes.
  file(p, a) {
    const f = String(a.f), d = Buffer.from(String(a.d || ''), 'base64');
    if (a.first) p.files.set(f, { name: base(a.name || 'File'), type: String(a.type || ''), parts: [], size: 0 });
    const x = p.files.get(f);
    if (!x || x.path) throw new Error('Send that file again.');
    x.size += d.length; x.parts.push(d);
    if (x.size > FILE_MAX) { p.files.delete(f); throw new Error(`${x.name} is over 50 MB.`); }
    if (a.last) { x.path = this.o.save(x.name, x.type, Buffer.concat(x.parts)); x.parts = []; }
    while (p.files.size > 100) p.files.delete(p.files.keys().next().value);
    return true;
  }
  // mid: the message's own number. One said again (its answer was lost on the way) isn't said twice, over a new start of Pylon too.
  async say(p, t, a) {
    const d = p.d, mid = cut(a.mid, 40), text = String(a.text || '').trim();
    if (!mid || (d.said || []).includes(mid)) return true;
    const list = (Array.isArray(a.files) ? a.files : []).map((f) => (p.files.get(String(f)) || {}).path);
    if (list.some((x) => !x)) return { files: true }; // Pylon started anew since they came: they come again
    const picked = (Array.isArray(a.picked) ? a.picked : []).map(String);
    if (!text && !list.length && !picked.length) return false;
    if (list.length > 20) throw new Error('Up to 20 files in one message.');
    d.said = (d.said || []).concat(mid).slice(-KEPT);
    try {
      const card = t.ask;
      // Words while a question waits are its answer.
      // (Written on a card, it's for that question wherever it stands in line; one that's over by now is told as a message.)
      if ((a.q && this.o.asked(t.id, String(a.q))) || (card && card.type === 'question' && a.q === card.id)) await this.o.answer(t.id, { q: String(a.q), choice: 'answer', picked, text, files: list, mid }, p.name);
      else await this.o.say(t.id, picked.concat(text || []).join('\n'), list, mid);
    } catch (e) { d.said = d.said.filter((x) => x !== mid); throw e; }
    this.o.keep(d);
    for (const f of a.files || []) p.files.delete(String(f));
    return true;
  }
}
module.exports = { nearCard, Phones, doingOf, homeOf, talkOf, itemsOf, foldOf, cardOf, lineOf };

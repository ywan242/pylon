'use strict';
// Signing in to Claude and ChatGPT where Pylon runs on a server (docs/SERVER-SIGNIN.md): the person has only a laptop
// or a phone, and the page can't lead back to the server as it does on a Mac. So each program's own way for that:
//   paste   `claude auth login` prints an address; its last page shows a code, which is pasted here
//   type    `codex login --device-auth` prints an address and a code, which is typed on that page
// The sign-in itself is between the person, that page and the program, which keeps it. Pylon passes the one code on,
// and writes neither down: not in a log, not in a file, not where an agent sees it (veil).
const { spawn } = require('child_process');
const fs = require('fs');
const OWN = require('./own-start');
const path = require('path');
const { SignIn } = require('./signin');

const on = process.platform === 'linux';
const NAMES = { claude: 'Claude', codex: 'ChatGPT' };
const WAYS = {
  claude: { way: 'paste', args: ['auth', 'login'], page: /https:\/\/\S+\/oauth\/\S+/, minutes: 30 },
  codex: { way: 'type', args: ['login', '--device-auth'], page: /https:\/\/\S+\/device\S*/, code: /^\s*([A-Z0-9]{4,}-[A-Z0-9]{4,})\s*$/m, minutes: 15 },
};
const plain = (s) => String(s).replace(/\x1b\[[0-9;?]*[A-Za-z]/g, '').replace(/\r/g, '');

/* ---------- What the programs say, for the person ---------- */
const QUIET = /^(Opening browser|If the browser didn.t|Welcome to Codex|OpenAI's command-line|Follow these steps|\d\. |Continue only if|Paste code here|Couldn.t log in)/i;
// (Never a line with a code in it, whoever's it is.)
const lines = (s, code) => s.replace(/Paste code here[^>\n]*>/gi, '\n').split('\n').map((l) => l.trim())
  .filter((l) => l && !QUIET.test(l) && !/https?:\/\//.test(l) && !WAYS.codex.code.test(l) && !(code && l.includes(code)));
const PART = 'That isn’t the whole code. Copy all of it, with the # in the middle.';
// How it ended: end is wrong, out, no (not allowed yet) or '' (its own words); cut is by a restart.
function ending(out, code) {
  if (/n.t accepted|invalid code|status code 4\d\d/i.test(out)) return { end: 'wrong' };
  if (/timed out after|code has expired|expired;/i.test(out)) return { end: 'out' };
  if (/login is not enabled/i.test(out)) return { end: 'no' };
  const own = /Couldn.t log in: ([^\n]+)/i.exec(out), last = (own && !(code && own[1].includes(code)) && own[1]) || lines(out, code).pop() || '';
  return { end: '', words: last.replace(/^Error[^:]*:\s*/i, '').slice(0, 300) || 'Sign-in didn’t finish. Try again.' };
}
// On the laptop, where a new sign-in is started with its button.
const SAID = {
  wrong: 'That code is wrong or too old. Sign in again for a new one.',
  out: 'The code ran out. Sign in again for a new one.',
  cut: 'Pylon restarted while you were signing in. Sign in again: the old code no longer works.',
  no: 'ChatGPT doesn’t allow this yet. Turn on device code login in its security settings, then sign in again.',
};
// On the phone's card, which has a new one ready already.
const CARD = {
  paste: { wrong: 'That code is wrong or too old. Open the page for a new one.', out: 'The code ran out. Open the page for a new one.', cut: 'Pylon restarted while you were signing in. Open the page for a new code.' },
  type: { wrong: 'That code didn’t work. This is a new one.', out: 'The code ran out. This is a new one.', cut: 'Pylon restarted while you were signing in. This is a new code.', no: SAID.no },
};

class FarSignIn extends SignIn {
  // file: says that one is under way, so a Pylon that starts anew knows it was cut off.
  constructor({ file, ...o }) {
    super(Object.assign(o, { args: WAYS[o.id].args }));
    Object.assign(this, { file, said: '', end: '', fails: 0, notBefore: 0, began: 0 });
    this.clear();
    this.cutOff();
  }

  clear() { Object.assign(this, { url: '', out: '', type: '', note: '', at: 0, sent: '', checking: false, opened: false }); }
  get way() { return WAYS[this.id].way; }
  // What the pages show while it's going on.
  now() { return this.busy ? { url: this.url, way: this.way, type: this.type, note: this.note, quiet: this.quiet, away: !!this.away } : null; }

  // One that Pylon's last run began. Its programs may still be there, waiting for a code nobody can give them any more.
  cutOff() {
    let was = null;
    try { was = JSON.parse(fs.readFileSync(this.file, 'utf8')); fs.rmSync(this.file, { force: true }); } catch (e) { return; }
    // (Codex starts another: all of the group it began, and only if that's still a sign-in.)
    for (const p of fs.readdirSync('/proc').filter((x) => /^\d+$/.test(x))) try {
      const group = Number(fs.readFileSync(`/proc/${p}/stat`, 'utf8').split(') ').pop().split(' ')[2]);
      if (group === was.pid && fs.readFileSync(`/proc/${p}/cmdline`, 'utf8').split('\0').join(' ').includes(this.args.join(' '))) process.kill(Number(p), 'SIGKILL');
    } catch (e) { /* gone, or not ours */ }
    if (Date.now() - was.at < 60 * 60000) { this.end = 'cut'; this.said = SAID.cut; }
  }

  // quiet: for a card on a phone, which has the page's address before anyone presses. Pressed on a laptop, it opens there.
  // away: pressed on the owner's Mac, in its own Pylon (home-ai.js), which opens the page itself.
  async start(quiet, away) {
    if (this.proc || this.starting) { if (!quiet) { this.quiet = false; this.away = !!away; if (this.url && !away) this.emit('open', this.url); } return Object.assign({ ok: true }, this.now()); }
    this.starting = true; // (two presses, on two devices: one sign-in)
    try {
      const c = await this.find();
      if (!c.ok) return { ok: false, message: `${this.name} isn’t installed.` };
      this.clear(); this.began = Date.now(); this.quiet = !!quiet; this.away = !!away; this.said = '';
      if (!quiet) this.end = '';
      this.run(c);
      return Object.assign({ ok: true }, this.now());
    } finally { this.starting = false; }
  }

  run(c) {
    const w = WAYS[this.id];
    // (No browser: the address it would open leads back to this machine, which no other device reaches. The printed one doesn't.)
    const p = spawn(c.path, this.args, { env: Object.assign({}, c.env, { BROWSER: '/bin/true' }), cwd: OWN.where(), stdio: ['pipe', 'pipe', 'pipe'], detached: true });
    this.proc = p;
    if (p.pid) try { fs.writeFileSync(this.file, JSON.stringify({ pid: p.pid, at: Date.now() }), { mode: 0o600 }); } catch (e) { console.error('Sign-in:', e.message); }
    p.stdin.on('error', () => { /* it has closed: 'close' says how */ });
    p.stdout.setEncoding('utf8'); p.stderr.setEncoding('utf8');
    const read = (d) => {
      this.out = (this.out + plain(d)).slice(-20000);
      if (this.url) { this.heard(); return; }
      const m = w.page.exec(this.out), code = w.code && w.code.exec(this.out);
      if (!m || !/\s/.test(this.out[m.index + m[0].length] || '') || (w.code && !code)) return; // (not all of it yet)
      this.url = m[0]; this.type = code ? code[1] : ''; this.at = this.out.length;
      this.emit('open', this.url);
    };
    p.stdout.on('data', read); p.stderr.on('data', read);
    let late = false;
    const limit = setTimeout(() => { late = true; this.kill(); }, (w.minutes + 0.5) * 60000);
    const finish = (r) => {
      clearTimeout(limit);
      if (this.proc !== p) return;
      // Ran out with nobody at it: nothing to say.
      if (r.end === 'out' && !this.opened && this.quiet) r = { ok: false, cancelled: true };
      this.proc = null;
      if (!this.left) fs.rmSync(this.file, { force: true });
      this.end = r.end || ''; this.said = r.message || '';
      this.clear(); this.cancelled = false;
      if (r.ok || r.cancelled || r.end) { this.fails = 0; this.notBefore = 0; } else this.later();
      this.emit('done', r);
    };
    p.on('close', (code) => {
      if (this.cancelled || code === 0) { finish(this.cancelled ? { ok: false, cancelled: true } : { ok: true }); return; }
      const e = late ? { end: 'out' } : ending(this.out.slice(this.at), this.sent);
      finish({ ok: false, end: e.end, message: SAID[e.end] || e.words });
    });
    p.on('error', (e) => finish({ ok: false, message: e.message }));
  }

  // What it says of a code while it waits for a better one ("Copy all of it, including the #").
  heard() {
    if (!this.sent) return;
    const l = lines(this.out.slice(this.at, this.out.lastIndexOf('\n') + 1), this.sent).pop();
    if (!l) return;
    this.note = /full code/i.test(l) ? PART : l.slice(0, 300);
    this.checking = false;
    this.emit('note', this.note);
  }

  code(text) {
    const s = String(text || '').replace(/\s+/g, '');
    if (!this.proc || !s || this.way !== 'paste') return false;
    Object.assign(this, { sent: s, note: '', at: this.out.length, checking: true, opened: true });
    this.proc.stdin.write(s + '\n');
    return true;
  }

  // Codex is two programs, one inside the other.
  // (One that's just being started is missed by the first: again, until all are gone.)
  kill(pid = this.proc.pid, n = 0) { try { process.kill(-pid, 'SIGKILL'); } catch (e) { return; } if (n < 20) setTimeout(() => this.kill(pid, n + 1), 50); }
  cancel() { if (!this.proc) return; this.cancelled = true; this.kill(); }
  // Pylon stops: the file stays, so the next one says what became of it.
  quit() { this.left = true; this.cancel(); }

  /* ---------- The phone's card ---------- */
  // Its page was opened there: what the card says next, also after the phone was put away.
  open() { if (this.url) { this.opened = true; this.end = ''; this.note = ''; } }
  // It couldn't be begun (no network, a full disk), or gave up for a reason of its own: the card tries again, later each time.
  later() { this.fails++; const ms = Math.min(5 * 60000, 3000 * 2 ** this.fails); this.notBefore = Date.now() + ms; setTimeout(() => this.emit('again'), ms + 50).unref(); }
  failed(why) { this.end = ''; this.said = String(why || 'It didn’t install.'); this.later(); }
  // → { ai, name, way, run (which try this is), url, type (the code to type there), opened, checking, getting (it isn't ready yet), say, bad }
  card() {
    const n = NAMES[this.id], paste = this.way === 'paste', of = CARD[this.way][this.end];
    const r = { ai: this.id, name: n, way: this.way, run: this.began, url: this.url, type: this.type, opened: this.opened, checking: this.checking, getting: !this.url, bad: false };
    if (this.note) return Object.assign(r, { say: this.note, bad: true });
    if (of && (this.url || paste || this.end === 'no')) return Object.assign(r, { say: of, bad: ['wrong', 'no'].includes(this.end) });
    if (this.said && !of) return Object.assign(r, { say: this.said, bad: true });
    if (!this.url) return Object.assign(r, { say: `Getting ${n} ready…` });
    if (!this.opened) return Object.assign(r, { say: paste ? 'Its page shows a code. Copy it and come back.' : `Paste this code on ${n}’s page.` });
    return Object.assign(r, { say: paste ? `Paste the code from ${n}’s page.` : `Paste this code on ${n}’s page. If it’s refused, turn on device code login in ${n}’s security settings.` });
  }
}

// The phone's list: one row for an AI, however many wait for it. names: who waits, the first one first.
const needOf = (id, names, first, at) => ({ id: first, name: names[0], title: `Sign in to ${NAMES[id]}`, kind: 'sign-in', at, say: names.length > 1 ? `${names[0]} and ${names.length - 1} more wait` : `${names[0]} waits` });

// What a page in an agent's own window gets (operate.js): that someone signs in, not with what.
function veil(x) {
  if (!on || !x || typeof x !== 'object') return x;
  const bare = (o) => Object.assign({}, o, { url: '', type: '' });
  if (['paste', 'type'].includes(x.way)) return bare(x);
  const out = Array.isArray(x) ? x : Object.assign({}, x);
  for (const id of Object.keys(NAMES)) if (x[id] && x[id].signingIn) out[id] = Object.assign({}, x[id], { signingIn: bare(x[id].signingIn) });
  return out;
}

// The sign-in of one AI: on a Mac its page leads back by itself (signin.js); Gemini has no way for a server here yet.
const make = ({ dir, openScript, ...o }) => (on && WAYS[o.id] ? new FarSignIn(Object.assign(o, { file: path.join(dir, `signing-in-${o.id}.json`) })) : new SignIn(Object.assign(o, { openScript })));

module.exports = { on, make, FarSignIn, NAMES, SAID, needOf, veil };

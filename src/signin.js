'use strict';
// Signs a command-line agent in (`claude auth login`, `codex login`) without Terminal, with the
// sign-in page in a tab of this browser rather than the Mac's default browser.
//
// The CLI opens its page with $BROWSER, which is set to bin/pylon-open: that script writes the
// address to a file this watches, and the browser opens it in a tab. The CLI then finishes by
// itself when you approve (it listens on localhost). If the CLI prints an address instead, that
// one is used. If the page shows a code, `code()` passes it to the CLI.
const { spawn } = require('child_process');
const EventEmitter = require('events');
const fs = require('fs');
const os = require('os');
const OWN = require('./own-start');
const path = require('path');
const PLACE = require('./maker-place');

class SignIn extends EventEmitter {
  constructor({ id, name, args, find, openScript }) {
    super();
    Object.assign(this, { id, name, args, find, openScript });
    this.proc = null; this.url = ''; this.out = ''; this.opened = '';
  }

  get busy() { return !!this.proc; }
  now() { return this.busy ? { url: this.url } : null; }
  quit() { this.cancel(); }

  async start() {
    if (this.proc) return { ok: true, url: this.url };
    const c = await this.find();
    if (!c.ok) return { ok: false, message: `${this.name} isn’t installed.` };
    this.url = ''; this.out = ''; this.opened = '';
    // (Where no agent reaches: an address it wrote there was opened as the sign-in page.)
    let dir = '', file = '';
    try { dir = PLACE.folder('open-'); file = path.join(dir, 'address.txt'); fs.writeFileSync(file, ''); } catch (e) { /* none: fall back to the printed address */ }
    const env = Object.assign({}, c.env, { BROWSER: this.openScript, PYLON_OPEN_FILE: file });
    const p = spawn(c.path, this.args, { env, cwd: OWN.where(), stdio: ['pipe', 'pipe', 'pipe'] });
    this.proc = p;
    p.stdin.on('error', () => { /* it has closed: 'close' says how */ });
    p.stdout.setEncoding('utf8'); p.stderr.setEncoding('utf8');
    const open = (u) => {
      if (!u || this.opened) return;
      this.opened = u; this.url = u;
      this.emit('open', u);
    };
    // The address the CLI meant to open, from the script.
    const watch = setInterval(() => {
      let s = '';
      try { s = fs.readFileSync(file, 'utf8'); } catch (e) { return; }
      const u = s.split('\n').map((l) => l.trim()).find((l) => /^https?:\/\//.test(l));
      if (u) open(u);
    }, 250);
    let printedTimer = null;
    const read = (d) => {
      this.out += String(d);
      const m = this.out.match(/https:\/\/\S+(oauth|authorize)\S+/);
      // An address it printed, in case it didn't use $BROWSER: give the script a moment first.
      if (m && !this.opened && !printedTimer) printedTimer = setTimeout(() => open(m[0]), 2500);
      if (m) this.url = this.url || m[0];
      const bad = String(d).match(/Invalid code[^\n]*/i);
      if (bad) this.emit('note', bad[0].trim());
    };
    p.stdout.on('data', read);
    p.stderr.on('data', read);
    // Nobody finishes a sign-in after 10 minutes; don't leave the listener running.
    const limit = setTimeout(() => p.kill('SIGINT'), 10 * 60 * 1000);
    const finish = (r) => {
      clearTimeout(limit); clearInterval(watch); clearTimeout(printedTimer);
      if (dir) PLACE.gone(dir);
      if (this.proc !== p) return;
      this.proc = null;
      this.emit('done', r);
      this.cancelled = false;
    };
    p.on('close', (code) => {
      const said = this.out.replace(/Paste code here if prompted >\s*/gi, '\n').split('\n').map((s) => s.trim())
        .filter((s) => s && !/https?:\/\//.test(s) && !/Opening browser|navigate to this URL|local login server/i.test(s)).pop() || '';
      finish(this.cancelled ? { ok: false, cancelled: true }
        : code === 0 ? { ok: true }
          : { ok: false, message: /status code 4\d\d/.test(said) ? 'That code wasn’t accepted. Sign in again and paste the new code.' : said || 'Sign-in didn’t finish.' });
    });
    p.on('error', (e) => finish({ ok: false, message: e.message }));
    return { ok: true };
  }

  code(text) {
    const s = String(text || '').trim();
    if (this.proc && s) this.proc.stdin.write(s + '\n');
  }

  cancel() {
    if (!this.proc) return;
    this.cancelled = true;
    this.proc.kill('SIGINT');
  }
}

module.exports = { SignIn };

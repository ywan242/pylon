'use strict';
// Which apps may have the seller's calls (docs/APPS.md, needs: ["seller"]; account.js, seller). An app's page does by itself what its files say, and
// an agent can write those, also in a turn of somebody the user shares it with. So where nobody else has ever had an agent at work, the user's own
// apps just have them. Once somebody has, files that changed since need the user's yes: a card, as nothing else tells whose the change was.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const KEEP = require('./keep');

// A no with its fixed word, which the app gets as err.code (docs/APPS.md); the services' own have theirs (account.js, Refused).
const no = (word, say) => Object.assign(new Error(say), { word });
const sha = (x) => crypto.createHash('sha256').update(x).digest('hex');
const same = (rel) => rel.normalize('NFC').toLowerCase(); // a Mac finds App.js as app.js too, and an é typed either way
const PARTS = ['app.json', 'functions.js', 'page', 'assets']; // all it runs (not data/: nothing in there runs in such an app, apps-main.js, serve)

class AppSeller {
  // o: { file, tasks(): every agent and task, prompt: Pylon's card, again(ws, cmd): its open pages load again, stale(ws, cmd): its functions load again }
  constructor(o) {
    this.o = o; this.sums = new Map(); this.asking = new Set(); this.no = new Map(); this.turns = new Map();
    this.d = KEEP.readJson(o.file, {}, KEEP.isMap);
    if (!KEEP.isMap(this.d.yes)) this.d.yes = {};
  }
  save() { KEEP.writeJson(this.o.file, this.d, { mode: 0o600 }); }
  // Somebody else has an agent at work, or had once. It stays so: what such a turn left running can write later.
  came() { if (!this.d.others) { this.d.others = true; this.save(); } }
  others() {
    if (!this.d.others && this.o.tasks().some((t) => t.turnOf || (t.alsoOf || []).length || (t.jobs || []).some((j) => j.who))) this.came();
    return !!this.d.others;
  }
  // Its files: { word: as one word, sums: of each }. word '': it can't be told (a link leads to files that change unseen). With which file it is and when it or its folder last
  // changed: others put there for a moment, and the old ones back, make it another word.
  print(dir) {
    const h = crypto.createHash('sha256'), sums = {};
    const add = (rel) => {
      const f = path.join(dir, rel); let s;
      try { s = fs.lstatSync(f); } catch (e) { return true; }
      if (s.isDirectory() || s.isFile()) h.update(JSON.stringify([rel, s.ino, s.ctimeMs]));
      if (s.isDirectory()) return fs.readdirSync(f).sort().every((n) => add(path.join(rel, n)));
      if (!s.isFile()) return false;
      const now = [s.ino, s.size, s.mtimeMs, s.ctimeMs].join(), had = this.sums.get(f);
      if (!had || had.now !== now) this.sums.set(f, { now, sum: sha(fs.readFileSync(f)) });
      h.update(JSON.stringify([rel, sums[rel] = this.sums.get(f).sum]));
      return true;
    };
    try { if (PARTS.every(add)) return { word: h.digest('hex'), sums }; } catch (e) { /* changed while it was read */ }
    return { word: '', sums: {} };
  }
  // A folder above them moved away and back leaves no mark on them. So what really runs is compared with what the yes is for: the functions in may,
  // and here each file as it's sent to a page. rel: from its folder. Another than that: the yes is gone, and so are the pages that are open.
  allowed(ws, cmd) { return Object.hasOwn(this.d.yes, `${ws}:${cmd}`); }
  sent(ws, cmd, rel, bytes) {
    const k = `${ws}:${cmd}`, y = this.d.yes[k];
    if (!y || !this.others()) return;
    const sum = sha(bytes), name = same(rel);
    if (Object.keys(y.sums).some((f) => y.sums[f] === sum && same(f) === name)) return;
    this.over(k); delete this.d.yes[k]; this.save();
  }
  // Pages that began to load before a yes, or before a wrong file was sent, can't use a later one. turn: taken as one begins to load.
  turn(ws, cmd) { return this.turns.get(`${ws}:${cmd}`) || 0; }
  over(k) { this.turns.set(k, (this.turns.get(k) || 0) + 1); }
  page(dir, turn) { return `${this.print(dir).word} ${turn}`; }
  // Its files changed: a yes was for what they were, also when they're put back before anyone looks.
  changed(ws, cmd, dir) { const k = `${ws}:${cmd}`; if (this.d.yes[k] && this.others() && this.print(dir).word !== this.d.yes[k].word) { delete this.d.yes[k]; this.save(); } }
  // Throws unless it may. page: page()'s word when the one that asks was loaded (undefined: no page asks). code: the functions.js that runs.
  may(ws, app, dir, page, code) {
    const k = `${ws}:${app.cmd}`, now = this.print(dir), p = now.word, yes = this.d.yes[k];
    if (!p) throw no('not_allowed', 'An app with “seller” has only plain files in its folder, no links to others.');
    if (now.sums['functions.js'] !== sha(code)) { this.o.stale(ws, app.cmd); throw no('changed', 'Its functions.js changed while it ran. Call it again.'); }
    if (page !== undefined && page !== `${p} ${this.turn(ws, app.cmd)}`) throw no('old_page', 'Its files changed since this page was loaded. Load it again.');
    if (!this.others()) { if (!yes || yes.word !== p) { this.d.yes[k] = now; this.save(); } return; }
    if (yes && yes.word === p) return;
    if (this.no.get(k) === p) throw no('declined', `The user didn’t let ${app.name} see what the seller sees.`);
    if (this.o.tasks().some((t) => t.turnOf && t.status === 'running')) throw no('busy', `${app.name} changed, so the user is asked first, and not while an agent works for somebody else. Try again after that.`);
    this.ask(ws, app, dir, k, p);
    throw no('asked', `The user is asked whether ${app.name} may see what the seller sees. It works once they say yes.`);
  }
  ask(ws, app, dir, k, p) {
    if (this.asking.has(k)) return;
    this.asking.add(k);
    this.o.prompt({ lasts: true, type: 'approve', tone: 'needs', from: app.name, state: '', title: `Let ${app.name} see the seller’s accounts and payments?`, detail: 'It’s new or was changed, and agents here have also worked for others. It can only look.',
      buttons: [{ id: 'yes', label: 'Allow', primary: true }, { id: 'no', label: 'Not now' }] }, (c) => {
      this.asking.delete(k);
      if (c !== 'yes') { if (c === 'no') this.no.set(k, p); return; }
      const now = this.print(dir);
      if (now.word !== p) return; // (changed while the card stood: asked anew when it's used)
      this.no.delete(k); this.over(k); this.d.yes[k] = now; this.save(); this.o.again(ws, app.cmd);
    });
  }
}

module.exports = { AppSeller, no };

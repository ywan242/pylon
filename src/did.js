'use strict';
// Each pyl command of an agent has a number of its own (bin/pyl.js). When Pylon goes in the middle of one (an update, a crash),
// pyl waits for it to come back and asks again with the same number. What Pylon did is written down as it's done, beside
// what the agent said (runs/<run>/did.log, holder.js): so a command is done once, and its answer still arrives.
// A line each: { n, a: the command } as it begins, { n, w: whether it waits for the user now }, { n, r: its answer }.
// And { k: a script's run (pyl run) } while it goes on, { x: its key } when it's over: its calls are taken after a restart too. { c: a
// call of a script that changes something } before it's made.
const fs = require('fs');
const path = require('path');

const isHelp = (w) => /^(help|--help|-h|guide)$/.test(w || '');
// Done again, nothing is different: it only looks, or goes somewhere.
const LOOKS = {
  web: /^(open|goto|text|read|find|screenshot|shot|wait|requests|request|tabs|reload|scroll|links|state)$/,
  tasks: /^(list|show|inbox|brief)?$/, agents: /^(list)?$/, hooks: /^(list)?$/, notes: /^(list|read|search|files|check)?$/, files: /^(tree|list|search|read|path|folder)?$/,
  sheet: /^(list|read|show|files|check)?$/, sheets: /^(list|read|show|files|check)?$/, calendar: /^(list|show|files|check)?$/, designs: /^(list|read|shot|files|check)?$/, dashboards: /^(list|read|shot|files|check)?$/, video: /^(list|look|words|files|check|versions)?$/,
  cloud: /^(offers|guide|show|logs|money|account)?$/, pylon: /^(state|errors|log|versions)$/, connections: /^/, screen: /^/, list: /^/, ls: /^/, help: /^/, ping: /^/, browse: /^/, tools: /^$/, skills: /^/, ask: /^/, 'check-edits': /^/, 'run-start': /^/, 'call-start': /^/, 'run-end': /^/, call: /^$/,
};
function looks(argv) {
  const [verb, a, b, c] = argv;
  if (!verb || isHelp(verb) || isHelp(a) || isHelp(b)) return true;
  if (verb === 'web') return LOOKS.web.test(b || '');
  if (verb === 'memo') return !b;
  if (verb === 'api') return /^(GET|HEAD)$/i.test(b || '') && !!c;
  return !!LOOKS[verb] && LOOKS[verb].test(a || '');
}
const several = (argv) => argv[0] === 'web' && argv[2] === 'do';

class Did {
  // o: { dir (runs), closing() → Pylon is going: what ends now ended because of that }
  constructor(o) { this.o = o; this.runs = new Map(); }
  of(run) { let r = this.runs.get(run); if (!r) this.runs.set(run, r = { began: new Map(), done: new Map(), live: new Map(), scripts: new Map(), calls: new Set() }); return r; }
  file(run) { return path.join(this.o.dir, run, 'did.log'); }
  write(run, x) { try { fs.appendFileSync(this.file(run), JSON.stringify(x) + '\n', { mode: 0o600 }); } catch (e) { if (e.code !== 'ENOENT') console.error('Commands done:', e.message); } }
  // What the Pylon before this one did in that run.
  take(run) {
    const r = this.of(run);
    let text = '';
    try { text = fs.readFileSync(this.file(run), 'utf8'); } catch (e) { return; }
    for (const l of text.split('\n')) {
      let x; try { x = JSON.parse(l); } catch (e) { continue; } // (cut off as it was written: it isn't known, then)
      if (x.k) r.scripts.set(x.k.key, x.k);
      if (x.x) r.scripts.delete(x.x);
      if (x.c) r.calls.add(x.c);
      if (x.a) r.began.set(x.n, { a: x.a, w: false });
      if ('w' in x && r.began.has(x.n)) r.began.get(x.n).w = x.w;
      if (x.r) r.done.set(x.n, x.r);
    }
    // (That line cut off goes no further into what's written next.)
    if (text && !text.endsWith('\n')) try { fs.appendFileSync(this.file(run), '\n'); } catch (e) { /* full */ }
  }
  forget(run) { this.runs.delete(run); }
  script(run, x) { this.of(run).scripts.set(x.key, x); this.write(run, { k: x }); }
  scriptOver(run, key) { if (this.of(run).scripts.delete(key)) this.write(run, { x: key }); }
  // Whether that call is new: one asked for again, that was begun, isn't made twice.
  call(run, n) { const r = this.of(run); if (r.calls.has(n)) return false; r.calls.add(n); this.write(run, { c: n }); return true; }
  scripts(run) { return [...this.of(run).scripts.values()]; }
  // Whether a command of that run waited for the user as Pylon went, and hasn't asked again yet.
  waited(run) { const r = this.runs.get(run); return !!r && [...r.began].some(([n, x]) => x.w && !r.done.has(n) && !r.live.has(n)); }
  // Those at work now, not waiting for the user.
  busy() { let n = 0; for (const r of this.runs.values()) for (const x of r.live.values()) if (!x.w) n++; return n; }
  // One command, by its number: do(waits) does it, and says as it begins and ends to wait for the user.
  once(run, n, argv, go) {
    const r = this.of(run);
    if (r.live.has(n)) return r.live.get(n).p;
    if (r.done.has(n)) return Promise.resolve(r.done.get(n));
    const was = r.began.get(n);
    if (was && !looks(argv) && (!was.w || several(argv))) {
      const x = { out: several(argv) ? 'Pylon restarted in the middle of these steps. Some may have been done, and the page was opened anew: look at it, then go on with those that weren’t.' : 'Pylon restarted in the middle of this command. It may or may not have been done: look before you run it again.', code: 69 };
      this.write(run, { n, r: x }); r.done.set(n, x);
      return Promise.resolve(x);
    }
    const x = { w: false, p: null };
    if (!was) this.write(run, { n, a: argv.slice(0, 3).map((a) => String(a).slice(0, 80)) });
    r.live.set(n, x);
    x.p = Promise.resolve().then(() => go((w) => { if (x.w === !!w) return; x.w = !!w; this.write(run, { n, w: x.w }); })).catch((e) => ({ out: e.message, code: 1 })).then((a) => {
      r.live.delete(n);
      // (A question's answer is written as Pylon goes too: it was given, and isn't asked for twice.)
      if (!this.o.closing() || (argv[0] === 'ask' && !a.code)) { this.write(run, { n, r: a }); r.done.set(n, a); if (r.done.size > 40) r.done.delete(r.done.keys().next().value); }
      return a;
    });
    return x.p;
  }
}

module.exports = { Did, looks };

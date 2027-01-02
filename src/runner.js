'use strict';
// What every task's agent runner shares (claude.js, codex.js, antigravity.js): one turn at a time.
// A turn counts as working from the moment it's asked for, not only once its program runs: finding
// the program can take a while, and a message or Stop that came then would start a second one, or
// be lost. Each runner's launch() does the starting; it calls fail() or began().
const { EventEmitter } = require('events');
const { spawn } = require('child_process');

// A program Pylon left at work and found again (holder.js) says all it said once more, from the start: what was done with
// already (past) only brings back what's known in memory. Each line has its place in what it says, so each thing that came
// of it has a name of its own (item.k), the same one every time.
const STEPS = new Set(['tool', 'text', 'compact']);
class Runner extends EventEmitter {
  // hold(cmd, args, options): starts it so that it outlives Pylon; without, it ends with Pylon.
  constructor() { super(); this.proc = null; this.starting = false; this.stopped = false; this.hold = null; this.past = false; this.catching = false; this.cut = false; }
  emit(what, it, ...more) {
    // (cut: the computer ended it, as it restarted. What it says of that is no trouble of its own: wireTask has it go on.)
    if (this.cut && what === 'item' && it && ((it.kind === 'note' && it.tone === 'error') || (it.kind === 'done' && it.isError))) return false;
    if (what === 'item' && it && this.lineAt && !it.k) {
      it.k = `${this.proc && this.proc.run ? this.proc.run : ''}.${this.lineAt}.${this.lineN++}`;
      if (STEPS.has(it.kind)) it.nth = this.stepN++; // (read again, a line may say less than it did: a count of tokens, say)
    }
    return super.emit(what, it, ...more);
  }
  start(cmd, args, opts) { return this.hold ? this.hold(cmd, args, opts) : spawn(cmd, args, opts); }
  // It was at work when Pylon went, and is still, or ended meanwhile. upTo: how far what it said was done with.
  again(proc, upTo) {
    const was = proc.told();
    Object.assign(this, { stopped: was.stopped, goesOn: was.on, catching: true, cut: !!proc.cut, upTo: upTo || 0 });
    this.began(proc);
    proc.once('caught', () => { this.past = this.catching = false; super.emit('caught'); });
    this.wire(proc, proc.meta.at || Date.now());
    if (was.words) this.toldAgain(was.words);
    proc.watch();
  }
  toldAgain() {}
  // What it prints, a line of JSON at a time: on(ev).
  lines(proc, on) {
    let rest = '', off = 0;
    proc.stdout.on('data', (d) => {
      const s = rest + d;
      let from = 0;
      for (let i; (i = s.indexOf('\n', from)) >= 0; from = i + 1) {
        const raw = s.slice(from, i), text = raw.trim();
        off += Buffer.byteLength(raw) + 1;
        if (!text) continue;
        this.past = this.catching && off <= this.upTo;
        if (!(this.catching && this.skips && this.skips(text))) {
          let ev = null;
          try { ev = JSON.parse(text); } catch (e) { /* not for us */ }
          this.lineAt = off; this.lineN = this.stepN = 0; this.at = this.catching && proc.when ? proc.when(off) : 0;
          try { if (ev) on(ev); } finally { this.lineAt = 0; this.at = 0; }
        }
        if (!this.past) super.emit('line', off);
      }
      rest = s.slice(from);
    });
  }
  get busy() { return this.starting || !!this.proc; }
  async run(prompt, opts) {
    if (this.busy) return;
    this.starting = true;
    this.stopped = false; this.goesOn = false; this.cut = false;
    // ready: what has to be done before it starts (a copy of the project's code); what it says goes before the message.
    try { const { ready, ...o } = opts || {}; if (ready) prompt = (await ready()) + prompt; await this.launch(prompt, o); } catch (e) { if (this.starting) this.fail(`It couldn’t start: ${e.message}`); else throw e; }
  }
  // It didn't start: said, and the turn is over.
  fail(text) {
    this.starting = false;
    this.emit('item', { kind: 'note', tone: 'error', text });
    this.emit('item', { kind: 'end' });
  }
  // Stopped while it was starting: nothing runs. True when so.
  halted() {
    if (!this.stopped) return false;
    this.starting = false;
    this.emit('item', { kind: 'note', tone: 'meta', text: 'Stopped.' });
    this.emit('item', { kind: 'end' });
    return true;
  }
  // Its program runs. Text is read as text: a letter that comes in two parts is put together.
  began(proc) {
    this.proc = proc;
    this.starting = false;
    proc.stdout.setEncoding('utf8');
    proc.stderr.setEncoding('utf8');
    if (proc.stdin) proc.stdin.on('error', () => { /* it ended before it read everything: its close says why */ });
  }
  // on: not the user's Stop: a message is to go now, and the agent goes on with it.
  stop(on) {
    if (!this.busy) return;
    this.goesOn = !!on;
    this.stopped = true;
    const p = this.proc;
    if (!p) return; // launch() sees it
    p.kill('SIGINT', this.goesOn);
    setTimeout(() => { if (this.proc === p) p.kill('SIGKILL'); }, 3000);
  }
}
module.exports = { Runner };

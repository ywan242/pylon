'use strict';
// What every task's agent runner shares (claude.js, codex.js, antigravity.js): one turn at a time.
// A turn counts as working from the moment it's asked for, not only once its program runs: finding
// the program can take a while, and a message or Stop that came then would start a second one, or
// be lost. Each runner's launch() does the starting; it calls fail() or began().
const { EventEmitter } = require('events');

class Runner extends EventEmitter {
  constructor() { super(); this.proc = null; this.starting = false; this.stopped = false; }
  get busy() { return this.starting || !!this.proc; }
  async run(prompt, opts) {
    if (this.busy) return;
    this.starting = true;
    this.stopped = false; this.goesOn = false;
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
    p.kill('SIGINT');
    setTimeout(() => { if (this.proc === p) p.kill('SIGKILL'); }, 3000);
  }
}
module.exports = { Runner };

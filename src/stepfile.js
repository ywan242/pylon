'use strict';
// A conversation's steps on the disk: <id>.json, all of them, and beside it <id>.log, what changed
// since: a line for each save. A save adds a line instead of writing megabytes again; once the log is
// as long as the file, when a turn ends, and as Pylon quits, the two become one file. So an older Pylon
// (after an update is taken back) finds everything in <id>.json too.
//   first line   {"on":"<sha1 of the .json it goes on from>"}
//   then         {"n":<how many steps there are now>,"set":[[<place>,<step>],…]}
// A log that goes on from another .json is not used: the file was made one after it (a crash before
// the log could go), or written by an older Pylon. A last line cut off by a crash is left out.
// The log only ever goes once the .json is written whole. When not all in it was read (it, or the .json, couldn't
// be; a line is damaged; it's of another .json), it's kept beside them first, as <id>.log.other-<when>.
const fs = require('fs');
const crypto = require('crypto');
const KEEP = require('./keep');

const SMALL = 256 * 1024; // a log this short is never worth folding
const sum = (body) => crypto.createHash('sha1').update(body).digest('hex');
const logOf = (file) => file.replace(/\.json$/, '') + '.log';

// What to add to get from one list to the other, or null when writing it all is no more work.
// A step that changes is a new object, never the old one altered (main's stepsSince goes by it too).
function change(was, now) {
  const set = [];
  for (let i = 0; i < now.length; i++) if (i >= was.length || was[i] !== now[i]) set.push([i, now[i]]);
  return set.length > 20 && set.length > now.length / 2 ? null : JSON.stringify({ n: now.length, set }) + '\n';
}

// The list with one line of the log put in it, or null when that's no change that can follow on it.
function put(list, line) {
  let x;
  try { x = JSON.parse(line); } catch (e) { return null; }
  if (!KEEP.isMap(x) || !Number.isInteger(x.n) || x.n < 0 || !Array.isArray(x.set)) return null;
  let long = list.length;
  for (const p of x.set) {
    if (!Array.isArray(p) || !Number.isInteger(p[0]) || p[0] < 0 || p[0] > long || !KEEP.isMap(p[1])) return null;
    long = Math.max(long, p[0] + 1);
  }
  if (x.n > long) return null;
  for (const [i, s] of x.set) list[i] = s;
  list.length = x.n;
  return list;
}

class StepFile {
  // on: '' until the .json is known → the next save writes it all. more: the log there may hold what isn't in the steps.
  constructor(file) { this.file = file; this.log = logOf(file); this.on = ''; this.size = 0; this.logged = 0; this.more = true; }

  // The steps, or fallback when there are none or they can't be read (then nothing here is touched: the next start tries again).
  read(fallback) {
    this.on = ''; this.logged = 0; this.more = true;
    let body = '';
    const list = KEEP.readJson(this.file, fallback, KEEP.isList, (text) => { body = text; });
    if (list === fallback) return fallback;
    const on = sum(body);
    this.size = Buffer.byteLength(body);
    let text;
    try { text = KEEP.readText(this.log); } catch (e) {
      if (e.code === 'ENOENT') { this.on = on; this.more = false; } else console.error(`Couldn't read ${this.log}, the latest of it is missing:`, e.message);
      return list;
    }
    const lines = text.split('\n'), cut = lines.pop() !== ''; // (a whole line ends in \n)
    let head = null;
    try { head = JSON.parse(lines[0]); } catch (e) { /* cut off as it began */ }
    if (!head || head.on !== on) return list;
    this.logged = Buffer.byteLength(text);
    if (!lines.slice(1).every((line) => put(list, line))) {
      console.error(`${this.log}: a line couldn't be read, what follows it is left out.`);
      try { this.whole(list); } catch (e) { console.error('Saving what could be read:', e.message); } // (else with the next save, or at quitting)
      return list;
    }
    this.more = false;
    if (!cut) this.on = on; // (else all of it next time, without the half line)
    return list;
  }

  // now: the steps; was: as last saved (none: all of it is written). → how many bytes went out.
  save(now, was) {
    const add = this.on && was ? change(was, now) : null;
    if (add === null || (this.logged + add.length > SMALL && this.logged + add.length > this.size)) return this.whole(now);
    const text = this.logged ? add : JSON.stringify({ on: this.on }) + '\n' + add, n = Buffer.byteLength(text);
    try { KEEP.append(this.log, text, this.logged); } catch (e) { this.on = ''; throw e; } // it may have written half: all of it next time
    this.logged += n;
    return n;
  }

  whole(now) {
    const body = JSON.stringify(now), n = Buffer.byteLength(body);
    this.on = '';
    if (this.more) this.keep();
    KEEP.write(this.file, body, { mode: 0o600 });
    // (left behind by a crash here, the log is of another .json: not used)
    try { fs.unlinkSync(this.log); } catch (e) { if (e.code !== 'ENOENT') throw e; }
    this.on = sum(body); this.size = n; this.logged = 0; this.more = false;
    return n;
  }

  // The log under another name too, so that it can go from here once the .json is written. It needn't be readable. When
  // it can't be kept, nothing is written over. (The same log gets the same name: tried again, it's there once.)
  keep() {
    let at;
    try { at = fs.lstatSync(this.log); } catch (e) { if (e.code === 'ENOENT') return; throw e; }
    const to = `${this.log}.other-${Math.round(at.mtimeMs)}`;
    try { fs.linkSync(this.log, to); } catch (e) {
      if (e.code === 'EEXIST' && fs.lstatSync(to).ino === at.ino) return;
      fs.renameSync(this.log, e.code === 'EEXIST' ? `${to}-${Date.now()}` : to); // (a disk without links)
    }
  }

  drop() { for (const f of [this.file, this.log]) try { fs.unlinkSync(f); } catch (e) { /* none */ } }
}

module.exports = { StepFile };

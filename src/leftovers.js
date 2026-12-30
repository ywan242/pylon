'use strict';
// What still runs of a builder's copy of Pylon (its folder in .Builders: source, test data). A test copy isn't always
// alone: a test starts more from it (a guest's Pylon, a relay), which Pylon didn't start itself and has no number of.
// They're found by what they run and where their data is, in the computer's own list (improve.js, sweep).
const { execFile } = require('child_process');

const ELECTRON = /\.app\/Contents\/MacOS\/(?:Electron|Pylon)( Helper(?: \([^)]*\))?)?$/;
const LINE = /^\s*(\d+)\s+(\d+)\s+(\w{3}\s+\w{3}\s+\d+\s+[\d:]{8}\s+\d{4})\s+(.*)$/;
// Of a folder in base: Pylon itself (the folder is all it's given), its relay, or a helper process of its source. Not the
// commands an agent at work runs from there (bin/pyl, scripts/), nor what holds an agent of the test copy (holder.js), nor a
// script of its own beside the source.
const PART = /^(?![^/ ]+\.[cm]?js(?: |$))[^/ ]+(?:\/|\/relay\/server\.js|\/src\/(?!holder\.js)[\w-]+\.js)?(?: |$)/;

const read = (text) => String(text || '').split('\n').map((l) => LINE.exec(l)).filter(Boolean).map((m) => ({ pid: Number(m[1]), ppid: Number(m[2]), born: m[3].trim(), cmd: m[4] }));
function ps(args, last) {
  return new Promise((ok) => execFile('/bin/ps', args.concat(['-ww', '-o', `pid=,ppid=,lstart=,${last}=`]), { encoding: 'utf8', timeout: 5000, maxBuffer: 32 * 1024 * 1024, env: { LC_ALL: 'C' } }, (e, out) => ok(read(out))));
}
// Pylon's own processes in a list: { helper, args }. What runs is asked of the computer (exes: the same list with the
// program for its words), never read from the words: a shell's or an agent's can hold a whole command line of Pylon's.
function pylons(list, exes) {
  const exe = new Map(exes.map((p) => [p.pid + ' ' + p.born, p.cmd])), all = new Map();
  for (const p of list) {
    const e = exe.get(p.pid + ' ' + p.born), m = e && ELECTRON.exec(e);
    if (m && p.cmd.startsWith(e + ' ')) all.set(p.pid, { helper: !!m[1], args: p.cmd.slice(e.length + 1).trim() });
  }
  return all;
}
// Those of base in a list of processes. but: the number of one that stays (the test copy in use), with all it started.
function of(list, exes, base, but) {
  const is = pylons(list, exes), by = new Map(list.map((p) => [p.pid, p])), dir = base.replace(/\/+$/, '') + '/', found = new Set();
  for (const p of list) {
    const m = is.get(p.pid);
    if (!m) continue;
    if (!m.helper) { const what = m.args.replace(/^(?:--\S+ |-r .*?\/unseen\.js )+/, ''); if (what.startsWith(dir) && PART.test(what.slice(dir.length))) found.add(p.pid); continue; }
    // A source from elsewhere on this copy's test data: its helpers name the data.
    const up = is.get(p.ppid);
    if (m.args.includes(`--user-data-dir=${dir}`) && up && !up.helper && !/\/holder\.js(?: |$)/.test(up.args)) found.add(p.ppid);
  }
  const stays = (pid) => { for (let n = 0, p = by.get(pid); p && n < 50; n++, p = by.get(p.ppid)) if (p.pid === but) return true; return pid === process.pid; };
  return list.filter((p) => found.has(p.pid) && !stays(p.pid));
}
// (but() is asked once the list is there: one started meanwhile is in it.)
async function find(base, but) { const [list, exes] = await Promise.all([ps(['-ax'], 'command'), ps(['-ax'], 'comm')]); return of(list, exes, base, but()); }
// Those of l that are still there: a number is given out again in time, when it began says whether it's the same one.
async function still(l) {
  if (!l.length) return [];
  const now = await ps(['-p', l.map((x) => x.pid).join(',')], 'comm');
  return l.filter((x) => now.some((y) => y.pid === x.pid && y.born === x.born));
}
module.exports = { find, still, of, read };

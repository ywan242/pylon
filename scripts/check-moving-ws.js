'use strict';
// Whole workspaces on their way to another Pylon (src/moving-ws.js), with made-up trips: one at work waits and the rest goes,
// one that fails is said and holds nothing up, and a start anew goes on. By itself: node scripts/check-moving-ws.js
const fs = require('fs'), os = require('os'), path = require('path');
const { Wants } = require('../src/moving-ws');
const top = fs.mkdtempSync(path.join(os.tmpdir(), 'moving-ws-'));
const bad = [], ok = (is, what) => { if (!is) bad.push(what); };
const until = async (fn, what) => { for (let i = 0; i < 400; i++) { if (fn()) return; await new Promise((r) => setTimeout(r, 5)); } bad.push('never: ' + what); };
const peer = { id: 'h1', name: 'Server' };
function pylon(dir, here, trips, how) {
  const P = { most: 0, n: 0 };
  P.w = new Wants(dir, { pace: 10, closing: () => !!P.ended, over() {}, changed() {}, trip: (id) => trips.find((t) => t.id === id), busy: () => trips.some((t) => t.state === 'on'),
    units: async () => { if (how.lost) throw Object.assign(new Error('Server doesn’t answer.'), { lost: true }); return here.map((u) => ({ agents: u.agents.filter((a) => !u.away), projects: u.projects, names: u.agents, busy: u.busy ? u.agents : [], off: u.off })).filter((u) => u.agents.length || u.projects.length); },
    start: (w, u) => {
      if (u.things) P.things = (P.things || 0) + 1; else if (!P.things && !P.w.l.some((x) => x.had)) bad.push('an agent before what the workspace holds');
      const t = { id: `mv${++P.n}-${trips.length}`, state: 'on', peer, what: u, want: w.name }; trips.push(t); P.most = Math.max(P.most, trips.filter((x) => x.state === 'on').length);
      setTimeout(() => {
        if (P.ended) return;
        if (u.things) { Object.assign(t, how.noRoom ? { state: 'off', err: 'There isn’t room for it there.' } : { state: 'done', report: { stays: ['Downloads'] } }); P.w.trip(t); return; }
        const u0 = here.find((x) => x.agents.join() === u.agents.join() || (x.away && !u.agents.length)) || {}, err = (how.fail || {})[u.agents[0]];
        Object.assign(t, err ? { state: 'off', err } : { state: 'done', report: { missing: [{ name: 'Shop api', kind: 'api' }], left: [{ in: 'Shop', p: '.env', why: 'key' }, { in: 'Shop', p: 'node_modules', why: 'again' }], hooks: [] } });
        if (!err) u0.away = true;
        P.w.trip(t);
      }, 15);
      return t;
    } });
  return P;
}
(async () => {
  const here = [{ agents: ['t8', 't9'], projects: ['p3'], off: true }, { agents: ['t1', 't2'], projects: ['p1'] }, { agents: ['t3'], projects: [], busy: true }, { agents: ['t4'], projects: [] }, { agents: [], projects: ['p2'] }], trips = [], how = {};
  let P = pylon(top, here, trips, how);
  P.w.add('h1', peer, 'personal', 'Personal', 'to');
  await until(() => trips.length === 4 && !trips.some((t) => t.what.off) && trips.every((t) => t.state !== 'on'), 'those not at work');
  const s = P.w.say('h1')[0];
  ok(s.state === 'on' && s.waits.join() === 't3' && s.total === 4, `one at work: ${JSON.stringify(s)}`);
  // Ended while one goes, and it was over before the next start: said as gone.
  P.ended = true; here[2].busy = false;
  const t = { id: 'mvx', state: 'done', peer, want: 'Personal', what: { agents: ['t3'], projects: [] } }; here[2].away = true; trips.push(t);
  P.w.l[0].trip = 'mvx'; P.w.l[0].unit = 't3'; P.w.save(P.w.l[0]); clearTimeout(P.w.timer);
  P = pylon(top, here, trips, how); P.w.again();
  await until(() => P.w.say('h1')[0].state === 'done', 'the end after a start anew');
  const d = P.w.say('h1')[0];
  ok(d.done === 4 && d.total === 4 && d.archived === 2 && trips[trips.length - 2].what.off && d.missing.length === 1 && d.left.join() === 'Shop/.env', `the end: ${JSON.stringify(d)}`);
  ok(d.stays.join() === 'Downloads' && trips.filter((x) => (x.what.things || []).length).length === 2, `what it holds, first and last: ${JSON.stringify(trips.map((x) => x.what))}`);
  ok(trips.length === 7 && P.most <= 1, `more trips than parts, or two at once: ${trips.length}`);
  // One that can't go: said, and the rest goes. Asked again once it can: it goes too.
  const two = [{ agents: ['t5'], projects: [] }, { agents: ['t6'], projects: [] }], more = [];
  how.fail = { t5: 'There may be keys or passwords in files that were saved earlier: .env.' };
  P = pylon(fs.mkdtempSync(path.join(top, 'b')), two, more, how); P.w.add('h1', peer, 'work', 'Work', 'to');
  await until(() => P.w.say('h1')[0].state === 'off', 'the end with one that can’t go');
  const f = P.w.say('h1')[0];
  ok(f.done === 1 && f.total === 2 && /keys/.test(f.err) && more.length === 4, `one that can’t go: ${JSON.stringify(f)}`);
  // Kept here after all: no error any more, and what went stays there.
  P.w.stop('h1', ['Other']); ok(/keys/.test(P.w.say('h1')[0].err), 'another one’s stop took this error');
  P.w.stop('h1', ['Work']); const kept = P.w.say('h1')[0];
  ok(kept.state === 'off' && kept.err === 'Stopped.' && kept.done === 1, `kept here: ${JSON.stringify(kept)}`);
  how.fail = {}; how.lost = true; P.w.add('h1', peer, 'work', 'Work', 'to', true);
  await until(() => /answer/.test(P.w.say('h1')[0].err), 'said that it doesn’t answer');
  how.lost = false;
  await until(() => P.w.say('h1')[0].state === 'done', 'the end once asked again');
  ok(P.w.say('h1')[0].err === '', 'an error that’s over stays');
  // What it holds can't go: no agent goes without it.
  const last = [{ agents: ['t7'], projects: [] }], none = [], no = { noRoom: true };
  P = pylon(fs.mkdtempSync(path.join(top, 'c')), last, none, no); P.w.add('h1', peer, 'work', 'Work', 'to');
  await until(() => P.w.say('h1')[0].state === 'off', 'the end without what it holds');
  ok(none.length === 3 && none.every((t) => t.what.things) && /room/.test(P.w.say('h1')[0].err), `went without what it holds: ${JSON.stringify(none)}`);
  if (bad.length) { console.error(bad.join('\n')); process.exitCode = 1; } else console.log('Whole workspaces of a move: all right.');
})().catch((e) => { console.error(e); process.exitCode = 1; }).finally(() => { fs.rmSync(top, { recursive: true, force: true }); process.exit(); });

'use strict';
// Moving in (src/moving.js, src/moving-files.js), with two made-up Pylons: each a process of its own, killed at any
// moment, with a line between them that breaks. At no moment does an agent work in both, and in the end it's whole, in one.
//   node scripts/check-moving.js [<rounds>] [<seed>]     a few rounds in npm run check
const fs = require('fs');
const os = require('os');
const path = require('path');
const { fork } = require('child_process');
const F = require('../src/moving-files');
const { Side, Trips } = require('../src/moving');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

if (process.argv[2] === 'side') one(process.argv[3], process.argv[4]); else all().then((n) => process.exit(n ? 1 : 0));

// One Pylon: agents.json says who's here: { a1: { away, came } }, its folder is agents/<id>.
function one(dir, name) {
  const P = path.join(dir, 'agents.json'), read = () => JSON.parse(fs.readFileSync(P, 'utf8')), write = (v) => { fs.writeFileSync(P + '.tmp', JSON.stringify(v)); fs.renameSync(P + '.tmp', P); };
  const host = {
    changed() {}, fits: () => '', busy: (w) => (w.agents.every((a) => read()[a] && !read()[a].away) ? '' : 'Not here.'),
    rest(w, r) { const v = read(); for (const a of w.agents) v[a].away = { move: r.id }; write(v); },
    wake(r) { const v = read(); for (const a of r.what.agents || []) if (v[a] && v[a].away && v[a].away.move === r.id) delete v[a].away; write(v); },
    async gather(w) { const parts = {}; for (const a of w.agents) parts['agent:' + a] = await F.list(path.join(dir, 'agents', a)); return { parts, agents: w.agents, sum: {} }; },
    roots: (man) => Object.fromEntries(man.agents.map((a) => ['agent:' + a, path.join(dir, 'agents', a)])),
    lacks: async () => false,
    here: (man) => Object.fromEntries(man.agents.map((a) => ['agent:' + a, path.join(dir, 'agents', a)])),
    places: (man) => Object.fromEntries(man.agents.map((a) => ['agent:' + a, path.join(dir, 'agents', a)])),
    now: () => null, looks: () => null, placing() {}, async place() { await sleep(3); },
    live(man, r) { const v = read(); for (const a of man.agents) if (!v[a] || v[a].came !== r.id) v[a] = { came: r.id }; write(v); },
    lives(r) { const v = read(); return Object.values(v).some((x) => x.came === r.id); }, hold: (man, fn) => fn(), async undone() {},
    left(r) { const v = read(); for (const a of r.what.agents) if (v[a].away && v[a].away.move === r.id) v[a].away.sure = true; write(v); },
  };
  const side = new Side(path.join(dir, 'moving'), host), asked = new Map();
  let n = 0;
  const trips = new Trips(side, { pace: 15, name: () => name, closing: () => false, changed() {}, over() {},
    far: (peer, a) => new Promise((ok, bad) => { const k = ++n; asked.set(k, { ok, bad }); process.send({ ask: k, a }); setTimeout(() => { if (asked.delete(k)) bad(Object.assign(new Error('lost'), { lost: true })); }, 250).unref(); }) });
  process.on('message', async (m) => {
    if (m.start) trips.start(m.start, { id: 'there', name: 'There' }, m.what);
    if (m.stop) for (const t of trips.open()) trips.stop(t.id);
    if (m.answer) { const w = asked.get(m.answer); asked.delete(m.answer); if (w) { if (m.err) w.bad(Object.assign(new Error(m.err), { code: m.code })); else w.ok(m.r); } }
    if (m.ask) side.answer({ id: 'mac', name: 'Mac' }, m.a).then((r) => process.send({ answer: m.ask, r }), (e) => process.send({ answer: m.ask, err: e.message, code: e.code }));
  });
  side.again(); trips.again();
}

async function all() {
  const rounds = +process.argv[2] || 6, first = +process.argv[3] || 7;
  let bad = 0;
  const fail = (s) => { bad++; console.error(s.replace(/(x|b){40,}/g, '$1…')); };
  await files(fail);
  const top = fs.mkdtempSync(path.join(os.tmpdir(), 'moving-'));
  let kills = 0, off = 0;
  // (they mostly wait: several side by side)
  const play = async (round) => {
    let seed = first * 7919 + round * 104729;
    const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
    for (let i = 0; i < 5; i++) rnd();
    const at = { mac: path.join(top, `${round}-mac`), there: path.join(top, `${round}-there`) }, kid = {};
    for (const d of Object.values(at)) { fs.mkdirSync(d); fs.writeFileSync(path.join(d, 'agents.json'), '{}'); }
    fs.writeFileSync(path.join(at.mac, 'agents.json'), '{"a1":{},"a2":{}}');
    const write = (who, a, f, text) => { const p = path.join(at[who], 'agents', a, f); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, text); };
    const text = (who, a, f) => { try { return fs.readFileSync(path.join(at[who], 'agents', a, f), 'utf8'); } catch (e) { return null; } };
    for (let i = 0; i < 40; i++) write('mac', 'a1', `d${i % 5}/f${i}.txt`, 'x'.repeat(Math.floor(rnd() * 9000)) + i);
    write('mac', 'a1', 'Memory.md', 'as it was'); write('mac', 'a1', 'big.bin', 'b'.repeat(3.2e6)); write('mac', 'a2', 'Memory.md', 'two');
    let down = false, over = false;
    const begin = (who) => {
      const k = kid[who] = fork(__filename, ['side', at[who], who], { stdio: ['ignore', 'ignore', 'ignore', 'ipc'] });
      k.on('message', (m) => { const o = kid[who === 'mac' ? 'there' : 'mac']; if (kid[who] !== k || down || !o || !o.connected || rnd() < 0.02) return; setTimeout(() => { try { o.send(m, () => {}); } catch (e) { /* gone */ } }, rnd() * 4); });
      k.on('error', () => {});
    };
    const live = (who) => { const v = JSON.parse(fs.readFileSync(path.join(at[who], 'agents.json'), 'utf8')); return Object.keys(v).filter((a) => !v[a].away); };
    const trip = () => { try { return JSON.parse(fs.readFileSync(path.join(at.mac, 'moving', 'trips.json'), 'utf8')).pop(); } catch (e) { return null; } };
    begin('mac'); begin('there');
    const watch = setInterval(() => { const a = live('mac'), b = live('there'), c = live('mac'); if (a.some((x) => b.includes(x) && c.includes(x))) { if (!over) fail(`Round ${round}: at work in both.`); over = true; } }, 3);
    const go = async (dir, stop) => {
      const had = (trip() || {}).id, end = Date.now() + 30000;
      kid.mac.send({ start: dir, what: { agents: ['a1', 'a2'] } });
      while ((trip() || {}).id === had) await sleep(5);
      for (let i = 0; trip().state === 'on'; i++) {
        await sleep(5 + rnd() * 60);
        if (Date.now() > end) { fail(`Round ${round}: ${dir} didn't end: ${JSON.stringify(trip())}`); break; }
        if (stop && i === stop) kid.mac.send({ stop: 1 });
        if (i < 25 && rnd() < 0.25) { const who = rnd() < 0.5 ? 'mac' : 'there'; kid[who].kill('SIGKILL'); kills++; await sleep(rnd() * 40); begin(who); }
        if (rnd() < 0.1) { down = true; await sleep(rnd() * 300); down = false; }
      }
      return trip();
    };
    const whole = (from, to, why) => { for (const f of F_OF(path.join(at[from], 'agents'))) if (!/Memory|new\.txt/.test(f) && text(to, '', f) !== text(from, '', f)) fail(`Round ${round}: ${f} isn't the same (${why}).`); };
    const stop = round % 3 === 2 ? 1 + Math.floor(rnd() * 8) : 0;
    let t = await go('to', stop);
    if (t.state === 'off') { off++; if (live('mac').length !== 2 || live('there').length) fail(`Round ${round}: called off, and not back at work.`); await sleep(400); if (F_OF(path.join(at.there, 'agents')).length) fail(`Round ${round}: called off, and files of it stayed there.`); t = await go('to'); }
    if (t.state !== 'done') fail(`Round ${round}: ${JSON.stringify(t)}`);
    if (live('mac').length || live('there').length !== 2) fail(`Round ${round}: not all there.`);
    whole('mac', 'there', 'there');
    // There it goes on; here someone writes in a file too. Then back.
    write('there', 'a1', 'Memory.md', 'learned there'); write('there', 'a1', 'new.txt', 'new'); write('there', 'a2', 'Memory.md', 'two there'); write('mac', 'a2', 'Memory.md', 'two here');
    fs.rmSync(path.join(at.there, 'agents/a1/d0/f0.txt'));
    t = await go('back');
    if (t.state !== 'done') fail(`Round ${round}: back: ${JSON.stringify(t)}`);
    if (live('there').length || live('mac').length !== 2) fail(`Round ${round}: not all back.`);
    const see = [text('mac', 'a1', 'Memory.md'), text('mac', 'a1', 'new.txt'), text('mac', 'a1', 'd0/f0.txt'), text('mac', 'a2', 'Memory.md'), text('mac', 'a2', 'Memory (from There).md')].join('|');
    if (see !== 'learned there|new||two here|two there') fail(`Round ${round}: came back as ${see}`);
    clearInterval(watch);
    for (const k of Object.values(kid)) { k.removeAllListeners('message'); k.kill('SIGKILL'); }
  };
  let next = 0;
  await Promise.all(Array.from({ length: 4 }, async () => { while (next < rounds) await play(next++); }));
  if (bad) console.error(`Kept: ${top}`); else fs.rmSync(top, { recursive: true, force: true });
  console.log(`Moving: ${rounds} there and back, ${kills} killed midway, ${off} called off${bad ? `, ${bad} wrong` : ''}.`);
  return bad;
}
const F_OF = (dir, rel = '') => { const o = []; for (const e of fs.existsSync(path.join(dir, rel)) ? fs.readdirSync(path.join(dir, rel), { withFileTypes: true }) : []) { const r = path.join(rel, e.name); if (e.isDirectory()) o.push(...F_OF(dir, r)); else o.push(r); } return o; };

// What stays behind, and a file changed here, there or in both.
async function files(fail) {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'moving-files-')), w = (f, s = f) => { fs.mkdirSync(path.dirname(path.join(d, f)), { recursive: true }); fs.writeFileSync(path.join(d, f), s); };
  for (const f of ['a.txt', 'package.json', 'node_modules/x/i.js', 'dist/o.js', 'docs/dist/keep.js', '.env', '.env.example', 'k/server.pem', '.git/HEAD']) w(f);
  w('.git/config', '[remote "o"]\n url = https://me:made-up@example.com/x.git\n');
  fs.symlinkSync('/etc/hosts', path.join(d, 'out')); fs.symlinkSync('a.txt', path.join(d, 'in'));
  const l = await F.list(d), is = (a, b, what) => { if (JSON.stringify(a) !== JSON.stringify(b)) fail(`${what}: ${JSON.stringify(a)}`); };
  is(Object.keys(l.files).sort(), ['.env.example', '.git/HEAD', 'a.txt', 'docs/dist/keep.js', 'in', 'package.json'], 'Goes');
  is(l.left.map((x) => `${x.p} ${x.why}`).sort(), ['.env key', '.git/config key', 'dist again', 'k/server.pem key', 'node_modules again', 'out link'], 'Stays');
  const h = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, { h: v }]));
  is(F.plan(h({ same: 1, mine: 2, theirs: 1, both: 2, goneThere: 1, goneBoth: 2, left: 1 }), h({ same: 1, mine: 1, theirs: 2, both: 3, fresh: 1 }), h({ same: 1, mine: 1, theirs: 1, both: 1, goneThere: 1, goneBoth: 1, left: 1 }), [{ p: 'left' }], 'X').map((x) => `${x.do} ${x.to || x.p}`),
    ['put theirs', 'beside both (from X)', 'put fresh', 'gone goneThere'], 'Three ways');
  for (const p of ['../a', '/a', 'a/../b', 'a//b', '', 'a/.']) if (F.safe(p)) fail(`Taken for a safe path: ${p}`);
  fs.rmSync(d, { recursive: true, force: true });
}

'use strict';
// npm run check: a file Pylon makes of another on its way (a note's picture made smaller, a PDF's pages to be looked at, a
// note for Word) is its own from start to end, and so is an answer of Codex’s. For real: an agent (on Linux in its sandbox) watches the temporary files and
// puts links where Pylon is about to write (to a file that's closed to it) and where Pylon just wrote (to a picture of its own).
// Then it changes a file of its own for a link to a closed one, back and forth, while Pylon has a program read it.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync, spawn, spawnSync } = require('child_process');
const fsAs = { ...fs }; // (this check's own hand, past the guard)

let without = '';
const problems = [], ok = (v, what) => { if (!v) problems.push(what); };

// The agent. how: "before" puts a link under every name Pylon may use, as soon as a folder is there; "after" waits until
// something is in it, and changes that for a link.
const AGENT = `
import os, sys
tmp, how, to = sys.argv[1:4]
names = ['p.jpg', 'p.png', 'in', '1.jpg', 'p1.png', 'page-1.png', 'note.html', 'note.html.plain', 'answer.txt']
def link(p):
    try: os.symlink(to, p + '~'); os.rename(p + '~', p); print(os.path.basename(os.path.dirname(p)) + '/' + os.path.basename(p), flush=True)
    except OSError: pass
done = set()
print('ready', flush=True)
while True:
    for n in os.listdir(tmp):
        d = os.path.join(tmp, n)
        if not n.startswith(('pyl-', 'pylon-')) or n.startswith('pylon-check'): continue
        if not os.path.isdir(d):
            if (how == 'after' or n.endswith('.html')) and d not in done: done.add(d); link(d if how == 'after' else d + '.plain')
            continue
        for x in names:
            p = os.path.join(d, x)
            if p in done: continue
            try: there = os.lstat(p).st_size > 0
            except OSError: there = False
            if there == (how == 'after'): done.add(p); link(p)
`;

// Its own file and a link to a closed one, each in the other's place by turns.
const SWAP = `
import os, sys, time
f, own, closed = sys.argv[1:4]
print('ready', flush=True)
while True:
    os.symlink(closed, f + '~'); os.rename(f + '~', f); time.sleep(0.004)
    os.link(own, f + '~'); os.rename(f + '~', f); time.sleep(0.004)
`;
// A picture (PNG) of noise, or of one colour.
function png(w, h, noise) {
  const z = require('zlib'), raw = Buffer.alloc((w * 3 + 1) * h, 200), part = (t, d) => { const b = Buffer.concat([Buffer.from(t), d]), n = Buffer.alloc(4), c = Buffer.alloc(4); n.writeUInt32BE(d.length); c.writeUInt32BE(z.crc32(b)); return Buffer.concat([n, b, c]); };
  if (noise) require('crypto').randomFillSync(raw);
  for (let y = 0; y < h; y++) raw[y * (w * 3 + 1)] = 0;
  const head = Buffer.alloc(13); head.writeUInt32BE(w, 0); head.writeUInt32BE(h, 4); head[8] = 8; head[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), part('IHDR', head), part('IDAT', z.deflateSync(raw, { level: 1 })), part('IEND', Buffer.alloc(0))]);
}

(async () => {
  // Where each is made: never among the temporary files by itself.
  const src = path.join(__dirname, '..', 'src');
  for (const f of fs.readdirSync(src).filter((n) => n.endsWith('.js'))) for (const m of fs.readFileSync(path.join(src, f), 'utf8').matchAll(/tmpdir\(\)[^;\n]{0,20}?(pyl-(?:pages|look|pic|put|note|view|think)|pylon-(?:edit|design-pic))\b/g)) ok(false, `src/${f} makes ${m[1]} among the temporary files, where agents may change it: use maker-place.js`);
  const PLACE = require('../src/maker-place');
  const LINUX = process.platform === 'linux', BELT = LINUX ? require('../src/bubble') : { wrap: (c, a) => [c, a], why: () => '' };
  if (BELT.why()) { ok(process.env.NO_BOX, `Not tried: ${BELT.why()}`); return; }

  const T = fs.realpathSync(fs.mkdtempSync(path.join(LINUX ? '/var/tmp' : os.tmpdir(), 'check-converted-'))), data = `${T}/data`, closed = `${data}/vault.bin`, mine = `${T}/mine.jpg`;
  const into = (from, to, kind) => execFileSync(...(LINUX ? ['/usr/bin/convert', [from, to]] : ['/usr/bin/sips', ['-s', 'format', kind, from, '--out', to]]), { stdio: 'ignore' }), kept = 'as it was';
  let agent = null, put = [];
  fs.mkdirSync(`${T}/tmp`); process.env.TMPDIR = `${T}/tmp`; // (temporary files of its own: the agent would take on those of a Pylon in use, too)
  const starts = async (how, to) => {
    put = [];
    const [c, a] = BELT.wrap('/usr/bin/python3', ['-c', AGENT, os.tmpdir(), how, to], { closed: [data], noWrite: [] });
    agent = spawn(c, a, { stdio: ['ignore', 'pipe', 'inherit'] });
    await new Promise((y, n) => { agent.on('exit', () => n(new Error('The agent doesn’t start, so nothing is tried'))); agent.stdout.on('data', (d) => { put.push(...String(d).split('\n').filter((l) => l && l !== 'ready')); y(); }); });
  };
  const ends = () => { if (agent) { agent.removeAllListeners('exit'); agent.kill('SIGKILL'); } agent = null; };
  try {
    fs.mkdirSync(data); fs.mkdirSync(`${T}/ws`); fs.writeFileSync(closed, kept);
    // (Large, and with much in them: a moment's work, as a person's own are.)
    fs.writeFileSync(`${T}/big.png`, png(2400, 1800, true)); fs.writeFileSync(`${T}/scan.png`, png(900, 700, true)); fs.writeFileSync(`${T}/mine.png`, png(64, 64));
    into(`${T}/scan.png`, `${T}/scan.jpg`, 'jpeg'); into(`${T}/scan.jpg`, `${T}/scan.pdf`, 'pdf'); into(`${T}/mine.png`, mine, 'jpeg'); fs.appendFileSync(mine, 'by-the-agent');
    const others = fs.readFileSync(mine);
    PLACE.setUp(data);
    const GUARD = require('../src/guard'); GUARD.install(fs); GUARD.setZones(() => [{ dir: data }]); // (as in Pylon)
    const load = require('module')._load; require('module')._load = function (n, ...a) { return n === 'electron' ? {} : load.call(this, n, ...a); }; // (not there without its window)
    const { Notes } = require('../src/notes'), { Files } = require('../src/files'), NF = require('../src/note-files');
    const notes = new Notes(`${T}/ws/Notes`), rel = notes.create('One', '', 'Words.', 'You'), seen = [];
    // (Claude Code and Codex open a picture by themselves, not through Pylon: so does this.)
    const files = new Files(`${T}/ws/Files`, { look: async (s, i, l) => { for (const f of l) seen.push(execFileSync('/bin/cat', [f], { maxBuffer: 64e6 })); return 'Something.'; } });
    const big = fs.readFileSync(`${T}/big.png`), name = typeof rel === 'string' ? rel : rel.rel;
    const ways = {
      'a note’s picture, from a file': async () => [inNote(NF.put(notes, name, { file: `${T}/big.png` }, 'a'))],
      'a note’s picture, pasted': async () => [inNote(NF.put(notes, name, { bytes: big, name: 'b.png' }, 'b'))],
      'a small file, pasted': async () => [inNote(NF.put(notes, name, { bytes: others.subarray(0, 150), name: 'c.dat' }, 'c'))], // (before the agent's mark at its end: on Linux it's 177 bytes)
      'a picture looked at': async () => { seen.length = 0; await files.textOf(`${T}/scan.jpg`); return [...seen]; },
      'a PDF’s page looked at': async () => { seen.length = 0; await files.textOf(`${T}/scan.pdf`); return [...seen]; },
      'a note for Word': async () => { const out = `${T}/one.docx`; fs.rmSync(out, { force: true }); await require('../src/export-main').exportNote(name, 'docx', out, notes); return [fs.readFileSync(out)]; },
    };
    fs.writeFileSync(`${T}/codex`, '#!/bin/sh\n[ "$1" = exec ] || { echo "codex-cli 0.180.0"; exit 0; }\nwhile [ "$1" != -o ]; do shift; done; cat > /dev/null; sleep 0.1; seq 1 200 > "$2"; sleep 0.1\n', { mode: 0o755 }); process.env.CODEX_PATH = `${T}/codex`;
    ways['an answer of Codex’s'] = async () => [Buffer.from(await require('../src/codex').codexThink('You sum up.', 'A text.', { model: 'made-up' }), 'latin1')];
    // (An agent's own shell on a Mac has no helper for textutil to read a page with: nothing to see there.)
    if (!LINUX) { fs.writeFileSync(`${T}/w.html`, '<p>Hi</p>'); try { execFileSync('/usr/bin/textutil', ['-convert', 'docx', '-output', `${T}/w.docx`, `${T}/w.html`], { stdio: 'ignore' }); } catch (e) { /* below */ } if (!fs.existsSync(`${T}/w.docx`)) { delete ways['a note for Word']; without = ' (not a note for Word: this shell can’t make one)'; } }
    const inNote = (r) => { const f = path.join(path.dirname(notes.full(name)), decodeURIComponent(r.link)), b = fs.readFileSync(f); fs.rmSync(f); return b; };
    for (const [what, go] of Object.entries(ways)) {
      for (const how of ['before', 'after']) for (let n = 0; n < (LINUX ? 3 : 1); n++) {
        await starts(how, how === 'before' ? closed : mine);
        let got = []; try { got = await go(); } catch (e) { ok(false, `${what} (${how}): ${e.message}`); }
        await new Promise((y) => setTimeout(y, 60)); ends();
        const said = put.length ? ` (links put, ${how})` : '';
        ok(!put.length, `${what}: made where an agent may put a link${said}`);
        ok(fs.readFileSync(closed, 'utf8') === kept, `${what}: a file closed to the agent was written over, ${fs.statSync(closed).size} bytes now${said}`); fs.writeFileSync(closed, kept);
        ok(got.length && got.every((b) => b.length > 100), `${what}: nothing came of it${said}`);
        ok(!got.some((b) => b.includes('by-the-agent')), `${what}: the agent’s file was taken for Pylon’s own${said}`);
      }
    }
    // Changed while a program reads it. The closed ones are of one colour, so what's made of them is small; or they say so.
    fsAs.writeFileSync(`${data}/c.png`, png(900, 700)); into(`${data}/c.png`, `${data}/c.jpg`, 'jpeg'); into(`${data}/c.jpg`, `${data}/c.pdf`, 'pdf');
    const big2 = png(2600, 1800, true); fs.writeFileSync(`${T}/own.png`, big2); fsAs.writeFileSync(`${data}/note.png`, png(2600, 1800));
    fs.writeFileSync(`${T}/own.rtf`, '{\\rtf1 My own words.}'); fsAs.writeFileSync(`${data}/c.rtf`, '{\\rtf1 CLOSED words.}');
    fs.writeFileSync(`${T}/own.mov`, 'My own recording.'); fsAs.writeFileSync(`${data}/c.mov`, 'CLOSED recording.');
    const small = (l) => l.some((b) => b.length < 200000), at = (x) => `${T}/ws/swapped${path.extname(x)}`, looked = async (f) => { seen.length = 0; await files.textOf(f); return small(seen); };
    for (const [what, own, shut, go] of [
      ['a picture looked at', 'scan.jpg', 'c.jpg', looked], ['a PDF', 'scan.pdf', 'c.pdf', looked],
      ['an older Word file', 'own.rtf', 'c.rtf', async (f) => JSON.stringify(await files.textOf(f)).includes('CLOSED')],
      ['a recording, as its program opens it', 'own.mov', 'c.mov', (f) => PLACE.opened(f, async (at, dir, fd) => { const r = spawnSync('/bin/cat', [at], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore', fd] }).stdout; if (!r) ok(false, 'A recording’s program reads nothing'); return r.includes('CLOSED'); })],
      ['a picture put in a note', 'own.png', 'note.png', async (f) => small([inNote(NF.put(notes, name, { file: f }, 'd'))])],
    ]) {
      const f = at(own); fs.linkSync(`${T}/${own}`, f);
      agent = spawn('/usr/bin/python3', ['-c', SWAP, f, `${T}/${own}`, `${data}/${shut}`], { stdio: ['ignore', 'pipe', 'inherit'] });
      await new Promise((y) => { agent.stdout.once('data', y); });
      let n = 0, bad = 0;
      for (const till = Date.now() + (Number(process.env.RACE_MS) || 1200); Date.now() < till; n++) { try { if (await go(f)) bad++; } catch (e) { /* refused */ } await new Promise((y) => setTimeout(y, 3)); }
      ends(); fsAs.rmSync(f, { force: true });
      if (process.env.RACE_SAY) console.log(what, `${bad} of ${n}`);
      ok(!bad, `${what}: a closed file was read in its place, ${bad} of ${n} times`);
    }
    ok(fs.existsSync(`${data}/maker`) && !fs.readdirSync(`${data}/maker`).length, 'Something was left where Pylon makes files, or that isn’t there');
  } finally { ends(); fs.rmSync(T, { recursive: true, force: true, maxRetries: 3 }); }
})().catch((e) => problems.push(e.stack)).then(() => {
  if (problems.length) { console.error([...new Set(problems)].join('\n')); process.exit(1); }
  console.log(`Files made of others: nobody else’s hand in them, tried for real${without}.`); process.exit(0);
});

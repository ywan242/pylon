'use strict';
// npm run check: a file Pylon makes of another on its way (a note's picture made smaller, a PDF's pages to be looked at, a
// note for Word) is its own from start to end, and so is an answer of Codex’s. On Linux for real: an agent, in its sandbox, watches the temporary files and
// puts links where Pylon is about to write (to a file that's closed to it) and where Pylon just wrote (to a picture of its own).
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync, spawn } = require('child_process');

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

(async () => {
  // Where each is made: never among the temporary files by itself (on a Mac maker-place.js gives those, as ever).
  const src = path.join(__dirname, '..', 'src');
  for (const f of fs.readdirSync(src).filter((n) => n.endsWith('.js'))) for (const m of fs.readFileSync(path.join(src, f), 'utf8').matchAll(/tmpdir\(\)[^;\n]{0,20}?(pyl-(?:pages|look|pic|put|note|view|think)|pylon-(?:edit|design-pic))\b/g)) ok(false, `src/${f} makes ${m[1]} among the temporary files, where agents may change it: use maker-place.js`);
  const PLACE = require('../src/maker-place');
  if (process.platform !== 'linux') { const d = PLACE.folder('pylon-check-'); ok(path.dirname(d) === os.tmpdir(), 'On a Mac it’s made somewhere else than it was'); PLACE.gone(d); return; }
  const BELT = require('../src/bubble');
  if (BELT.why()) { ok(process.env.NO_BOX, `Not tried: ${BELT.why()}`); return; }

  const T = fs.realpathSync(fs.mkdtempSync('/var/tmp/check-converted-')), data = `${T}/data`, closed = `${data}/vault.bin`, mine = `${T}/mine.jpg`;
  const magick = (...a) => execFileSync('/usr/bin/convert', a, { stdio: 'ignore' }), kept = 'as it was';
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
    magick('-size', '3000x2400', 'plasma:white-blue', `${T}/big.png`); magick('-size', '900x700', 'plasma:white-blue', `${T}/scan.jpg`); magick(`${T}/scan.jpg`, `${T}/scan.pdf`);
    magick('-size', '64x64', 'xc:red', mine); fs.appendFileSync(mine, 'by-the-agent');
    const others = fs.readFileSync(mine);
    PLACE.setUp(data);
    const load = require('module')._load; require('module')._load = function (n, ...a) { return n === 'electron' ? {} : load.call(this, n, ...a); }; // (not there without its window)
    const { Notes } = require('../src/notes'), { Files } = require('../src/files'), NF = require('../src/note-files');
    const notes = new Notes(`${T}/ws/Notes`), rel = notes.create('One', '', 'Words.', 'You'), seen = [];
    // (Claude Code and Codex open a picture by themselves, not through Pylon: so does this.)
    const files = new Files(`${T}/ws/Files`, { look: async (s, i, l) => { for (const f of l) seen.push(execFileSync('/bin/cat', [f], { maxBuffer: 64e6 })); return 'Something.'; } });
    const big = fs.readFileSync(`${T}/big.png`), name = typeof rel === 'string' ? rel : rel.rel;
    const ways = {
      'a note’s picture, from a file': async () => [inNote(NF.put(notes, name, { file: `${T}/big.png` }, 'a'))],
      'a note’s picture, pasted': async () => [inNote(NF.put(notes, name, { bytes: big, name: 'b.png' }, 'b'))],
      'a small file, pasted': async () => [inNote(NF.put(notes, name, { bytes: others.subarray(0, 300), name: 'c.dat' }, 'c'))],
      'a picture looked at': async () => { seen.length = 0; await files.textOf(`${T}/scan.jpg`); return [...seen]; },
      'a PDF’s page looked at': async () => { seen.length = 0; await files.textOf(`${T}/scan.pdf`); return [...seen]; },
      'a note for Word': async () => { const out = `${T}/one.docx`; fs.rmSync(out, { force: true }); await require('../src/export-main').exportNote(name, 'docx', out, notes); return [fs.readFileSync(out)]; },
    };
    fs.writeFileSync(`${T}/codex`, '#!/bin/sh\n[ "$1" = exec ] || { echo "codex-cli 0.180.0"; exit 0; }\nwhile [ "$1" != -o ]; do shift; done; cat > /dev/null; sleep 0.1; seq 1 200 > "$2"; sleep 0.1\n', { mode: 0o755 }); process.env.CODEX_PATH = `${T}/codex`;
    ways['an answer of Codex’s'] = async () => [Buffer.from(await require('../src/codex').codexThink('You sum up.', 'A text.', { model: 'made-up' }), 'latin1')];
    const inNote = (r) => { const f = path.join(path.dirname(notes.full(name)), decodeURIComponent(r.link)), b = fs.readFileSync(f); fs.rmSync(f); return b; };
    for (const [what, go] of Object.entries(ways)) {
      for (const how of ['before', 'after']) for (let n = 0; n < 3; n++) {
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
    ok(!fs.readdirSync(`${data}/maker`).length, `Something was left: ${fs.readdirSync(`${data}/maker`).join(', ')}`);
  } finally { ends(); fs.rmSync(T, { recursive: true, force: true, maxRetries: 3 }); }
})().catch((e) => problems.push(e.stack)).then(() => {
  if (problems.length) { console.error([...new Set(problems)].join('\n')); process.exit(1); }
  console.log(`Files made of others: nobody else’s hand in them${process.platform === 'linux' ? ', tried for real' : ''}.`); process.exit(0);
});

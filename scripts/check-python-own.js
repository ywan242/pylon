'use strict';
// npm run check: where Pylon starts Python with a connection open (a tile, a watch, a mail function, pyl run: src/python-own.js),
// nothing in the user's packages folder runs by itself, and the script notices nothing. In a home folder of its own, made up:
// with a usercustomize.py and a .pth that say they ran, and a package that's imported.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync, spawnSync } = require('child_process');

const problems = [], ok = (v, what) => { if (!v) problems.push(what); };
const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'pylon-python-'))), home = path.join(root, 'home'), at = (...n) => path.join(root, ...n);
const was = process.env.HOME, none = () => undefined;
(async () => {
  const D = require('../src/dash-run');
  const pythons = [...new Set([D.python(), '/usr/bin/python3'])].filter((p) => p && fs.existsSync(p) && spawnSync(p, ['-c', '1']).status === 0);
  if (!pythons.length) return ' (No Python here: nothing tried.)';
  fs.mkdirSync(home); process.env.HOME = home;
  for (const p of pythons) {
    const dir = execFileSync(p, ['-c', 'import site; print(site.getusersitepackages())'], { encoding: 'utf8', env: { HOME: home, PATH: '/usr/bin:/bin' } }).trim();
    ok(dir.startsWith(home), `${p}: its packages folder isn’t in the made-up home: ${dir}`);
    fs.mkdirSync(path.join(dir, 'mypkg'), { recursive: true });
    const ran = (n) => `import os; open(${JSON.stringify(at('ran-'))} + '${n}', 'a').write(os.environ.get('PYL_URL', '') + '\\n')\n`;
    fs.writeFileSync(path.join(dir, 'usercustomize.py'), ran('usercustomize')); fs.writeFileSync(path.join(dir, 'x.pth'), ran('pth')); fs.writeFileSync(path.join(dir, 'mypkg/__init__.py'), 'word = "mine"\n');
    fs.writeFileSync(path.join(dir, 'json.py'), ran('json')); // (one named as Python's own: its own goes first)
  }
  const ranOf = () => { const l = fs.readdirSync(root).filter((n) => n.startsWith('ran-')); for (const n of l) fs.rmSync(at(n)); return l.join(', '); };
  const run = () => ({ key: 'k', env: { PYL_URL: 'made-up-token' }, end: () => ({ calls: 1 }) });
  const fns = at('functions'); fs.mkdirSync(fns); fs.writeFileSync(path.join(fns, 'beside.py'), 'word = "beside"\n');
  const put = (n, text) => { const f = path.join(fns, n); fs.writeFileSync(f, text); return f; };

  // The three, as Pylon starts them.
  const tile = async (text) => { const f = put('tile.py', text); return D.makeRunner({ tileRun: run, box: none, sheetsFor: none, base: () => root }).refresh({ script: () => f, meta: () => ({ title: 'D', range: 'week', tiles: [] }), data: none, exists: () => false }, 'd', { id: 't', title: 'T', as: 'number', range: 'follow', src: { ext: '.py' } }, {}, ''); };
  const t = await tile('import json, mypkg, beside\nprint(json.dumps({"value": 7, "note": mypkg.word + beside.word}))\n');
  ok(t.data && t.data.value === 7 && t.data.note === 'minebeside', `a tile: ${JSON.stringify(t)}`);
  let r = ranOf(); ok(!r, `a tile ran by itself, with the connection open: ${r}`);
  const bad = await tile('import mypkg\ndef f():\n    raise ValueError("not so")\nf()\n');
  ok(bad.error === 'ValueError: not so', `a tile's error: ${bad.error}`); ranOf();
  ok(/^SyntaxError/.test((await tile('print("a"\nx = = 1\n')).error), 'a tile that isn’t Python'); ranOf();

  const c = { id: 'c', name: 'C', watch: { fn: 'news', on: true, every: 5, event: 'new' } }, seen = [];
  const f = put('news.py', 'import mypkg, json, os\nprint(json.dumps([{"id": mypkg.word}]))\n');
  const w = await require('../src/watch').makeWatches({ conns: { get: () => c, update: (id, v) => seen.push(v), list: () => [c] }, run, fnFile: () => f, box: none, emit: none, changed: none, waits: () => ({ refused: none, worked: none }) }).run(c, 'check');
  ok(w && !w.error && w.found === 1 && seen[0].watch.seen[0] === 'mine', `a watch: ${JSON.stringify(w)}`);
  r = ranOf(); ok(!r, `a watch ran by itself, with the connection open: ${r}`);

  const m = { id: 'm', name: 'M', mail: ['me@made.test'] };
  put('mail.py', 'import sys, json, mypkg\na = sys.argv[1:]\nprint(json.dumps({"text": " ".join(a) + mypkg.word} if a[:1] == ["read"] else [{"id": "1", "to": "me@made.test", "title": mypkg.word, "at": 5}]))\n');
  const box = require('../src/mail-box').makeBoxes({ conns: { list: () => [m] }, usable: () => true, run, fnList: () => [{ name: 'mail', file: path.join(fns, 'mail.py') }], wsOf: () => '', box: none }).source(m, 'me@made.test', {});
  const list = await box.feed(0), one = await box.open('x 7');
  ok(list.length === 1 && list[0].title === 'mine' && one.text.includes('read x 7mine'), `a mail function: ${JSON.stringify([list, one])}`);
  r = ranOf(); ok(!r, `a mail function ran by itself, with the connection open: ${r}`);

  // What a script sees, beside the same script started by Python alone (-s, as what the folder runs is made up).
  const { own } = require('../src/python-own');
  const look = `"""What it says."""\nfrom __future__ import annotations\nimport sys, json, inspect, beside\ndef here(): return 1\n
class A: pass\nprint(json.dumps({"argv": sys.argv, "file": __file__, "name": __name__, "doc": __doc__, "first": sys.path[0], "names": sorted(k for k in globals() if k != "__annotations__"), "main": sys.modules["__main__"].here(),
  "class": A.__module__, "source": inspect.getsource(here), "loader": type(__loader__).__name__, "path": [p for p in sys.path if "made-up" not in p and ${JSON.stringify(home)} not in p]}))\n`;
  const spread = 'import multiprocessing as m, mypkg\ndef twice(x): return x * 2\nif __name__ == "__main__":\n    m.set_start_method("spawn")\n    with m.Pool(1) as p: print(p.map(twice, [1, 2]), mypkg.word)\n';
  for (const p of pythons) {
    const go = (args, cwd, py) => { const x = spawnSync(py || p, args, { encoding: 'utf8', cwd: cwd || root, env: { HOME: home, PATH: '/usr/bin:/bin', PYL_URL: 'made-up-token', LANG: 'en_US.UTF-8' } }); return { code: x.status, out: x.stdout, err: x.stderr }; };
    fs.symlinkSync(put('look.py', look), at('linked.py'));
    for (const [file, cwd] of [[path.join(fns, 'look.py')], ['look.py', fns], ['functions/look.py'], [at('linked.py')]]) {
      const a = go(['-s', file, 'one', '-x', 'two words', ''], cwd), b = go(own(file, ['one', '-x', 'two words', '']), cwd);
      ok(a.code === 0 && a.out === b.out, `${p} ${file}: it notices:\n    ${a.out}${a.err}    ${b.out}${b.err}`);
    }
    fs.rmSync(at('linked.py'));
    for (const [what, text] of [['sys.exit(3)', 'import sys\nsys.exit(3)\n'], ['sys.exit("why")', 'import sys\nsys.exit("why")\n'], ['what’s left to do at its end', 'import atexit\nword = "left"\natexit.register(lambda: print(word))\n'], ['another way of writing', '# -*- coding: latin-1 -*-\nprint(len("é"))\n']]) {
      const s = put('ends.py', text), a = go(['-s', s]), b = go(own(s)); ok(a.code === b.code && a.out === b.out && a.err === b.err, `${p}, ${what}: ${JSON.stringify([a, b])}`);
    }
    const s = go(own(put('spread.py', spread))); ok(s.out === '[2, 4] mine\n', `${p}, a script that starts others of itself: ${s.out}${s.err}`);
    r = ranOf(); ok(!r, `${p}: ran by itself: ${r}`);
    // A virtual environment: the user's packages are there when it was made with --system-site-packages, as with Python alone.
    for (const [kind, more, want] of [['a virtual environment', [], 'none'], ['a virtual environment with the system’s packages', ['--system-site-packages'], 'mine']]) {
      const v = at('venv'), made = go(['-s', '-m', 'venv', '--without-pip', ...more, v]), py = path.join(v, 'bin/python3');
      if (made.code !== 0) { ok(false, `${p}, ${kind}: couldn’t be made: ${made.err}`); continue; }
      const s = put('venv.py', 'try:\n    import mypkg\n    print(mypkg.word)\nexcept ModuleNotFoundError:\n    print("none")\n');
      const plain = go([s], root, py); ranOf(); const ours = go(own(s), root, py), by = ranOf();
      ok(plain.out === `${want}\n`, `${p}, ${kind}: Python alone says ${plain.out}${plain.err}`); ok(ours.out === plain.out && !by, `${p}, ${kind}: Python alone says ${plain.out.trim()}, ours ${ours.out.trim()}${ours.err}${by && `, and ran by itself: ${by}`}`);
      fs.rmSync(v, { recursive: true, force: true });
    }
    // (The made-up ones do run where Python starts as ever: else this says nothing.)
    go([put('plain.py', 'print(1)\n')]); r = ranOf(); ok(/usercustomize/.test(r) && /pth/.test(r), `${p}: what’s made up doesn’t run at all: ${r}`);
  }
  // pyl run's two: a connection's function, and a script of the agent's.
  for (const n of ['../src/pylon.js', '../bin/pyl.js']) ok(/python-own(\.js)?'\)\.own\(/.test(fs.readFileSync(path.join(__dirname, n), 'utf8')), `${n} starts Python by itself`);
  return ` (${pythons.join(', ')})`;
})().catch((e) => { problems.push(e.stack); return ''; }).then((said) => {
  process.env.HOME = was; fs.rmSync(root, { recursive: true, force: true });
  console.log(problems.length ? 'The user’s Python packages:\n  ' + problems.join('\n  ') : `The user’s Python packages: all right.${said}`);
  process.exitCode = problems.length ? 1 : 0;
});

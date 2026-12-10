'use strict';
// Making pictures without API keys: the coding agents the person already signed in to have image
// tools. Codex (signed in with ChatGPT) makes OpenAI images; Antigravity (signed in with Google)
// makes Nano Banana images. Pylon asks one in a scratch folder, finds the picture it made, and
// copies it where it was wanted. The images count against the person's own plans.
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const SOURCES = {
  openai: { name: 'OpenAI', via: 'Codex', agent: 'codex', sign: 'ChatGPT' },
  nanobanana: { name: 'Nano Banana', via: 'Antigravity', agent: 'antigravity', sign: 'Google' },
};
const PICS = /\.(png|jpe?g|webp)$/i;
const SHAPES = { square: 'square (1:1)', wide: 'wide (16:9)', tall: 'tall (9:16)', landscape: 'landscape (3:2)', portrait: 'portrait (2:3)' };

// Pictures under a folder changed since a time: where an agent put what it made.
function newPics(dir, since, depth) {
  const out = [];
  const walk = (d, n) => {
    let list = [];
    try { list = fs.readdirSync(d, { withFileTypes: true }); } catch (e) { return; }
    for (const e of list) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) { if (n > 0) walk(p, n - 1); continue; }
      if (!PICS.test(e.name)) continue;
      try { const st = fs.statSync(p); if (st.mtimeMs >= since && st.size > 1000) out.push({ p, t: st.mtimeMs }); } catch (e2) { /* gone */ }
    }
  };
  walk(dir, depth);
  return out.sort((a, b) => b.t - a.t).map((x) => x.p);
}

function run(cmd, args, o) {
  return new Promise((resolve) => {
    let out = '', p;
    try { p = spawn(cmd, args, { cwd: o.cwd, env: o.env, stdio: ['ignore', 'pipe', 'pipe'] }); } catch (e) { resolve({ code: -1, out: e.message }); return; }
    p.stdout.on('data', (d) => { out = (out + d).slice(-20000); });
    p.stderr.on('data', (d) => { out = (out + d).slice(-20000); });
    const timer = setTimeout(() => { try { p.kill('SIGTERM'); } catch (e) { /* gone */ } }, o.ms || 4 * 60 * 1000);
    if (o.signal) o.signal.addEventListener('abort', () => { try { p.kill('SIGTERM'); } catch (e) { /* gone */ } });
    p.on('error', (e) => { clearTimeout(timer); resolve({ code: -1, out: e.message }); });
    p.on('exit', (code) => { clearTimeout(timer); resolve({ code, out }); });
  });
}

function setUp({ findCodex, codexAuth, liveModel, findAgy, agyAuth, settings }) {
  // Whether each can make pictures now: installed and signed in.
  async function ready() {
    const [x, g] = await Promise.all([findCodex(), findAgy()]);
    const [xa, ga] = await Promise.all([x.ok ? codexAuth().catch(() => ({})) : {}, g.ok ? agyAuth().catch(() => ({})) : {}]);
    return {
      openai: { installed: !!x.ok, signedIn: !!(x.ok && xa.signedIn) },
      nanobanana: { installed: !!g.ok, signedIn: !!(g.ok && ga.signedIn) },
    };
  }
  // Which to use: the one chosen in Settings › Images, or (Automatic) the first signed in.
  async function pick(want) {
    const r = await ready();
    const choice = want || settings.get('imageWith');
    const order = choice === 'nanobanana' ? ['nanobanana', 'openai'] : ['openai', 'nanobanana'];
    if (choice && choice !== 'auto' && !want) return r[choice].signedIn ? [choice] : [];
    return order.filter((k) => r[k].signedIn);
  }

  function ask(prompt, o, saveHint) {
    if (o.edit) return `Use your image generation tool to edit the attached picture (${o.like}): ${prompt}. Change only that; keep everything else exactly as it is (the subject, framing, shape, colors and style). ${saveHint} Don't ask questions; make your best version. Reply with only the file's path.`;
    const shape = SHAPES[o.size] ? ` Make it ${SHAPES[o.size]}.` : '';
    const like = o.like ? ` Use the attached picture (${o.like}) as the reference: keep what it shows unless told otherwise.` : '';
    return `Use your image generation tool to make this picture: ${prompt}.${shape}${like} ${saveHint} Don't ask questions; make your best version. Reply with only the file's path.`;
  }

  async function viaCodex(prompt, o, dir) {
    const c = await findCodex();
    const model = await liveModel(c).catch(() => '');
    const args = ['exec', '--skip-git-repo-check', '-s', 'workspace-write', '-C', dir, '-c', 'model_reasoning_effort="low"'];
    if (model) args.push('-m', model);
    // -i takes several pictures: -- ends them, or the prompt is read as another.
    if (o.like) args.push('-i', o.like, '--');
    args.push(ask(prompt, o, 'Save it in the current folder as image.png.'));
    const started = Date.now();
    const r = await run(c.path, args, { cwd: dir, env: c.env, signal: o.signal });
    const got = newPics(dir, started, 1).concat(newPics(path.join(os.homedir(), '.codex', 'generated_images'), started, 2));
    return { file: got[0] || '', out: r.out };
  }
  async function viaAgy(prompt, o, dir) {
    const g = await findAgy();
    const started = Date.now();
    const r = await run(g.path, ['-p', ask(prompt, o, 'Save it as image.png in the current folder if you can.'), '--output-format', 'text'], { cwd: dir, env: g.env, signal: o.signal });
    // It keeps what it makes in its own folder, and says where.
    const said = (r.out.match(/\/[^\s)`'"]+\.(?:png|jpe?g|webp)/gi) || []).filter((p) => { try { return fs.statSync(p).mtimeMs >= started; } catch (e) { return false; } });
    const got = said.concat(newPics(dir, started, 1), newPics(path.join(os.homedir(), '.gemini', 'antigravity-cli', 'brain'), started, 3));
    return { file: got[0] || '', out: r.out };
  }

  // Makes a picture and saves it at out (its extension follows what was made). o: { size, like,
  // with: 'openai' | 'nanobanana', signal }. Tries the other source when the first fails.
  async function make(prompt, out, o) {
    o = o || {};
    prompt = String(prompt || '').trim().slice(0, 4000);
    if (!prompt) throw new Error('Say what the picture shows.');
    const order = await pick(o.with);
    if (!order.length) throw new Error('No image maker is ready: sign in to Codex (ChatGPT) or Antigravity (Google) in Settings › Agents.');
    const tried = [];
    for (const k of order) {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pylon-image-'));
      try {
        const started = Date.now();
        const r = k === 'openai' ? await viaCodex(prompt, o, dir) : await viaAgy(prompt, o, dir);
        if (r.file) {
          const ext = path.extname(r.file).toLowerCase() || '.png';
          const dest = out.replace(/\.(png|jpe?g|webp)$/i, '') + ext;
          fs.mkdirSync(path.dirname(dest), { recursive: true });
          fs.copyFileSync(r.file, dest);
          return { file: dest, with: k, name: SOURCES[k].name, ms: Date.now() - started };
        }
        tried.push(`${SOURCES[k].name}: ${lastLine(r.out) || 'no picture came back'}`);
      } finally { fs.rmSync(dir, { recursive: true, force: true }); }
      if (o.signal && o.signal.aborted) break;
    }
    throw new Error('Couldn’t make the picture. ' + tried.join(' · '));
  }
  const lastLine = (s) => String(s || '').split('\n').map((l) => l.trim()).filter(Boolean).filter((l) => /error|limit|quota|not |can.t|unable|refus/i.test(l)).pop() || '';

  return { ready, make, pick };
}

module.exports = { setUp, SOURCES, SHAPES };

'use strict';
// Making pictures without API keys: the coding agents the person already signed in to have image
// tools. Codex (signed in with ChatGPT) makes OpenAI images; Antigravity (signed in with Google)
// makes Nano Banana images. Pylon asks one in a scratch folder, finds the picture it made, and
// copies it where it was wanted. The images count against the person's own plans.
const { spawn, execFile } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const MAKER = require('./maker');
const PLACE = require('./maker-place');
const { server } = require('./where');

const SOURCES = {
  openai: { name: 'OpenAI', via: 'Codex', agent: 'codex', sign: 'ChatGPT' },
  nanobanana: { name: 'Nano Banana', via: 'Antigravity', agent: 'antigravity', sign: 'Google' },
};
const PICS = /\.(png|jpe?g|webp)$/i;
// A name no other picture has or is about to have: several can be made at once.
const claimed = new Set();
function fresh(file) {
  const ext = path.extname(file), stem = file.slice(0, -ext.length || undefined);
  const taken = (s) => claimed.has(s) || ['.png', '.jpg', '.jpeg', '.webp'].some((e) => fs.existsSync(s + e));
  let s = stem;
  for (let n = 2; taken(s); n++) s = `${stem}-${n}`;
  claimed.add(s);
  return s + ext;
}
// A picture as it came, beside where it was wanted (stem: that name without its ending): under the first free name, never over
// what's there, a link to nothing too. → where it is.
function beside(from, stem) {
  const ext = path.extname(from).toLowerCase();
  for (let n = 1; ; n++) {
    const to = `${stem}${n > 1 ? `-${n}` : ''}${ext}`;
    try { fs.copyFileSync(from, to, fs.constants.COPYFILE_EXCL); return to; } catch (e) { if (e.code !== 'EEXIST') throw e; }
  }
}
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
      try { const st = fs.lstatSync(p); if (st.isFile() && st.mtimeMs >= since && st.size > 1000) out.push({ p, t: st.mtimeMs }); } catch (e2) { /* gone */ }
    }
  };
  walk(dir, depth);
  return out.sort((a, b) => b.t - a.t).map((x) => x.p);
}

function run(cmd, args, o) {
  return new Promise((resolve) => {
    let out = '', p, late = false, hard = null;
    const sig = o.signal;
    if (sig && sig.aborted) { resolve({ code: -1, out: 'Stopped.' }); return; }
    try { p = spawn(cmd, args, { cwd: o.cwd, env: o.env, stdio: ['ignore', 'pipe', 'pipe'] }); } catch (e) { resolve({ code: -1, out: e.message }); return; }
    let session = '';
    const take = (d) => { out += d; if (!session) session = (/"(?:thread|conversation)_id":"([0-9a-f-]{20,})"/i.exec(out) || [])[1] || ''; out = out.slice(-20000); };
    for (const s of [p.stdout, p.stderr]) { s.setEncoding('utf8'); s.on('data', take); }
    const end = () => { try { p.kill('SIGTERM'); } catch (e) { /* gone */ } if (!hard) hard = setTimeout(() => { try { p.kill('SIGKILL'); } catch (e) { /* gone */ } }, 5000); };
    const ms = o.ms || 4 * 60 * 1000;
    const timer = setTimeout(() => { late = true; end(); }, ms);
    if (sig) sig.addEventListener('abort', end);
    const done = (code, text) => { clearTimeout(timer); clearTimeout(hard); if (sig) sig.removeEventListener('abort', end); resolve({ code, out: late ? `${text}\nNot done after ${Math.round(ms / 60000)} minutes.` : text, session }); };
    p.on('error', (e) => done(-1, e.message));
    p.on('exit', (code) => done(code, out));
  });
}

function setUp({ findCodex, codexAuth, liveModel, findAgy, agyAuth, settings }) {
  // Whether each can make pictures now: installed and signed in.
  async function ready() {
    const [x, g] = await Promise.all([findCodex(), server ? {} : findAgy()]); // (Gemini: not on a server yet, maker.js)
    const [xa, ga] = await Promise.all([x.ok ? codexAuth().catch(() => ({})) : {}, g.ok ? agyAuth().catch(() => ({})) : {}]);
    return {
      openai: Object.assign({ installed: !!x.ok, signedIn: !!(x.ok && xa.signedIn) }, MAKER.keyOnly(xa) ? { signedIn: false, key: true } : {}),
      nanobanana: Object.assign({ installed: !!g.ok, signedIn: !!(g.ok && ga.signedIn) }, server ? { no: true } : {}),
    };
  }
  // Which to use: the one chosen in Settings › AI, or (Automatic) the first signed in.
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

  // The newest it made, as a copy of Pylon's own: what's looked at is what's saved (maker.js).
  function taken(m, got, out) {
    try { return { file: got[0] ? m.picture(got[0]) : '', out, end: m.end }; } catch (e) { m.end(); throw e; }
  }
  async function viaCodex(prompt, o, dir) {
    const c = await findCodex();
    const model = await liveModel(c).catch(() => '');
    const started = Date.now();
    let m;
    await MAKER.fresh(c);
    try { m = MAKER.codex(c, dir, { pictures: true, model, like: o.like, prompt: ask(prompt, o, 'It is saved by itself: don’t copy or move it.') }); } catch (e) { return { file: '', out: e.message, plain: e.plain }; }
    const r = await run(m.cmd, m.args, { cwd: dir, env: m.env, signal: o.signal });
    // Its own conversation's folder, so two pictures made at the same time don't get swapped.
    const own = r.session && path.join(m.home, 'generated_images', r.session);
    return taken(m, own && fs.existsSync(own) ? newPics(own, started, 1) : [], r.out);
  }
  async function viaAgy(prompt, o, dir) {
    const g = await findAgy();
    const started = Date.now();
    let m;
    try { m = MAKER.agy(g, dir, { prompt: ask(prompt, o, 'It is saved by itself: don’t copy or move it.') }); } catch (e) { return { file: '', out: e.message }; }
    const r = await run(m.cmd, m.args, { cwd: dir, env: m.env, signal: o.signal });
    // Only this conversation's own pictures: another's may be made at the same time.
    return taken(m, r.session ? newPics(MAKER.agyPics(r.session, m.home), started, 0) : [], r.out);
  }

  // Saved as asked, in the kind its name says; when it can't be made into that kind, as it came,
  // beside it and never over another picture.
  const kind = (f) => path.extname(f).slice(1).toLowerCase().replace('jpg', 'jpeg');
  async function save(from, out) {
    const stem = out.replace(PICS, ''), was = kind(from) || 'png';
    const want = PICS.test(out) ? kind(out) : was;
    fs.mkdirSync(path.dirname(out), { recursive: true });
    if (was === want) { const to = PICS.test(out) ? out : `${out}.${was === 'jpeg' ? 'jpg' : was}`; fs.copyFileSync(from, to); return to; }
    if (want !== 'webp') {
      const tmp = path.join(server ? path.dirname(from) : os.tmpdir(), `pylon-as-${process.pid}-${Date.now()}.${want}`);
      const ok = await new Promise((res) => execFile(...require('./convert').picture(from, tmp, { kind: want }), { timeout: 60000 }, (e) => res(!e && fs.existsSync(tmp))));
      if (ok) { fs.copyFileSync(tmp, out); fs.rmSync(tmp, { force: true }); return out; }
    }
    return beside(from, stem);
  }

  // Makes a picture and saves it at out. o: { size, like,
  // with: 'openai' | 'nanobanana', signal }. Tries the other source when the first fails.
  async function make(prompt, out, o) {
    o = Object.assign({}, o);
    const like = o.like;
    prompt = String(prompt || '').trim().slice(0, 4000);
    if (!prompt) throw new Error('Say what the picture shows.');
    const order = await pick(o.with);
    if (!order.length && (await ready()).openai.key) throw new Error(MAKER.NO_KEY);
    if (!order.length) throw new Error(!server ? 'No image maker is ready: sign in to Codex (ChatGPT) or Antigravity (Google) in Settings › AI.'
      : (await ready()).openai.signedIn ? `${MAKER.NO_GEMINI} Settings › AI says to use it: choose ChatGPT or Automatic there.` : `No image maker is ready: sign in to ChatGPT in Settings › AI. ${MAKER.NO_GEMINI}`);
    const tried = [];
    for (const k of order) {
      const dir = PLACE.folder('pylon-image-');
      let r = {};
      try {
        const started = Date.now();
        // The picture to start from, as a copy beside it: it can open no other file.
        if (o.like) { const to = path.join(dir, 'reference' + path.extname(like).toLowerCase()); fs.copyFileSync(like, to); o.like = to; }
        r = k === 'openai' ? await viaCodex(prompt, o, dir) : await viaAgy(prompt, o, dir);
        if (r.file) {
          const dest = await save(r.file, out);
          return { file: dest, with: k, name: SOURCES[k].name, ms: Date.now() - started };
        }
        tried.push(`${SOURCES[k].name}: ${(r.plain && r.out) || MAKER.why(MAKER.answerOf(r.out), r.out) || 'No picture came back. Say it another way.'}`);
      } finally { if (r.end) r.end(); fs.rmSync(dir, { recursive: true, force: true }); }
      if (o.signal && o.signal.aborted) break;
    }
    throw new Error('Couldn’t make the picture. ' + tried.join(' · '));
  }

  return { ready, make, pick };
}

module.exports = { setUp, SOURCES, SHAPES, fresh, beside };

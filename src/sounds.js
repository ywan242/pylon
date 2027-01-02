'use strict';
// pyl sound: sound effects, ambience, instrumental music and speech, made by OpenAI's sound maker with the person's
// own ChatGPT sign-in, through Codex (its "audiogen" plugin, on by default; there's no API for it, 24 Dec 2026).
// Codex only asks for the sound. Pylon takes the link to it from Codex's --json events and downloads it: the plugin's own
// way of saving needs a helper of the ChatGPT app. The link is signed: it's never printed, logged or kept.
const { spawn, execFile } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const MAKER = require('./maker');
const PLACE = require('./maker-place');
const LINUX = process.platform === 'linux' ? require('./sound-linux') : null; // (a Mac has afconvert)

const LONGEST = 180, TAKES = 4, MOST = 116e6; // seconds in one sound; takes at once; bytes (the plugin's own limit)
const clean = (s) => String(s || '').replace(/https?:\/\/\S+/g, '(link)').replace(/\s+/g, ' ').trim();

// One line of codex exec --json: the finished sounds in it, and what it says.
function read(line, got) {
  let e; try { e = JSON.parse(line); } catch (x) { return; }
  const it = e.item || {};
  if (e.type === 'error' || e.type === 'turn.failed') got.error = clean(e.message || (e.error && e.error.message));
  if (e.type !== 'item.completed') return;
  if (it.type === 'agent_message') got.said = clean(it.text);
  if (it.type !== 'mcp_tool_call' || !/(^|\.)(generate_audio|extend_audio|get_audio_result)$/.test(it.tool || '')) return;
  got.asked = true;
  for (const c of (it.result && it.result.content) || []) {
    const url = c && c._meta && c._meta['openai/downloadUrl'];
    if (c.type === 'resource_link' && c.mimeType === 'audio/wav' && url) got.sounds.set(c.uri, { url, size: c.size });
  }
}

async function download(x, to, signal) {
  const u = new URL(x.url);
  if (u.protocol !== 'https:' || !/^sdmnt[a-z0-9]+\.oaiusercontent\.com$/.test(u.host)) throw new Error('The sound is at an address Pylon doesn’t know.');
  if (!(x.size > 44 && x.size <= MOST)) throw new Error('The sound has an odd size.');
  let b;
  const get = async () => {
    const r = await fetch(u, { redirect: 'error', signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(120000)]) : AbortSignal.timeout(120000) });
    if (!r.ok) throw new Error(String(r.status));
    return Buffer.from(await r.arrayBuffer());
  };
  // Once more when it fails: the sound has been paid for.
  try { b = await get().catch((e) => { if (signal && signal.aborted) throw e; return new Promise((y) => setTimeout(y, 2000)).then(get); }); } catch (e) { throw new Error(`The sound was made, but couldn’t be downloaded (${clean(e.message).slice(0, 80)}).`); }
  if (b.length !== x.size || b.toString('latin1', 0, 4) !== 'RIFF') throw new Error('The sound was made, but came incomplete.');
  fs.writeFileSync(to, b);
}

// The loudest moment, 0 to 1 (16-bit sound, as it comes): under a hundredth nobody hears anything.
const loudest = (file) => { const b = fs.readFileSync(file); let m = 0; for (let i = 44; i + 1 < b.length; i += 2) m = Math.max(m, Math.abs(b.readInt16LE(i))); return m / 32768; };
// Speech comes quiet: made as loud as it goes without clipping (ten times at most).
function louder(file) {
  const k = Math.min(10, 0.7 / loudest(file));
  if (!(k > 1.1)) return;
  const b = fs.readFileSync(file);
  for (let i = 44; i + 1 < b.length; i += 2) b.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(b.readInt16LE(i) * k))), i);
  fs.writeFileSync(file, b);
}
const lengthOf = (file) => { // seconds, from a WAV's own header
  const b = fs.readFileSync(file);
  for (let i = 12, rate = 0; i + 8 <= b.length;) {
    const id = b.toString('latin1', i, i + 4), n = b.readUInt32LE(i + 4);
    if (id === 'fmt ') rate = b.readUInt32LE(i + 16);
    if (id === 'data') return rate ? Math.min(n, b.length - i - 8) / rate : 0;
    i += 8 + n + (n % 2);
  }
  return 0;
};

function setUp({ findCodex, codexAuth, liveModel }) {
  function ask(what, o) {
    if (o.say && !o.seconds) o = Object.assign({}, o, { seconds: Math.min(LONGEST, Math.ceil(o.say.split(/\s+/).length / 2.3 + 1.5)) });
    const many = o.takes > 1 ? `Make ${o.takes} different takes of it, each with one call and a seed of its own.` : 'Make one take, with one call.';
    const say = o.say ? ` It is speech. The exact words, nothing added: ${JSON.stringify(o.say)}. Choose one fitting voice from the VoiceCaster library by its profile, without auditions, and use it with extend_audio for a single take; don't save a new voice. Give every transcript row a start and an end in seconds, the first at 0 and the last half a second before the sound ends; never "throughout" (it comes out silent).` : '';
    return `With the Sound app's tools (generate_audio; for speech extend_audio), make this sound: ${JSON.stringify(what)}.${o.seconds ? ` It lasts ${o.seconds} seconds.` : ' Choose the length that fits it.'}${say} ${many} Wait until it's completed. Don't save, download, convert or check any file: the program that runs you takes it from the tool's result. Don't ask questions. Reply only "done", or in one plain sentence why it couldn't be made.`;
  }
  function run(c, model, prompt, dir, signal) {
    return new Promise((resolve) => {
      const got = { sounds: new Map(), said: '', error: '', asked: false };
      let p, m, buf = '', err = '', hard = null;
      try { m = MAKER.codex(c, dir, { app: 'connector_openai_audiogen', model, prompt }); p = spawn(m.cmd, m.args, { cwd: dir, env: m.env, stdio: ['ignore', 'pipe', 'pipe'] }); } catch (e) { got.printed = e.message; got.plain = e.plain && e.message; if (m && m.end) m.end(); resolve(got); return; }
      const end = () => { p.kill('SIGTERM'); hard = hard || setTimeout(() => p.kill('SIGKILL'), 5000); };
      const timer = setTimeout(() => { got.error = 'Not done after 10 minutes.'; end(); }, 600000);
      if (signal) { if (signal.aborted) end(); signal.addEventListener('abort', end); }
      p.stderr.setEncoding('utf8'); p.stderr.on('data', (d) => { err = (err + d).slice(-4000); });
      p.stdout.setEncoding('utf8');
      p.stdout.on('data', (d) => { buf += d; let n; while ((n = buf.indexOf('\n')) >= 0) { read(buf.slice(0, n), got); buf = buf.slice(n + 1); } });
      const done = () => { clearTimeout(timer); clearTimeout(hard); if (signal) signal.removeEventListener('abort', end); got.printed = got.printed || err; if (m.end) m.end(); resolve(got); };
      p.on('error', (e) => { got.printed = e.message; done(); });
      p.on('close', done);
    });
  }
  async function ready() {
    const c = await findCodex();
    const a = c.ok ? await codexAuth().catch(() => ({})) : {};
    return MAKER.keyOnly(a) ? { installed: true, signedIn: false, key: true } : { installed: !!c.ok, signedIn: !!a.signedIn };
  }
  // Makes it and saves it as out (.wav or .m4a); more takes: <name>-2 and so on. o: { seconds, say, takes, signal }.
  async function make(what, out, o) {
    const t0 = Date.now(), r = await ready();
    if (r.key) throw new Error(MAKER.NO_KEY);
    if (!r.signedIn) throw new Error(r.installed ? 'Sounds need Codex signed in with ChatGPT (Settings › AI), on a paid plan.' : `Sounds are made through Codex, which isn’t on ${require('./where').HERE}: install it in Settings › AI, and sign in with ChatGPT.`);
    if (LINUX && /\.m4a$/i.test(out) && !LINUX.ready()) throw new Error(LINUX.NONE); // (before it's made and paid for)
    // dir is what it works in; what Pylon saves on the way goes where it can't put anything in the way.
    const c = await findCodex(), dir = PLACE.folder('pylon-sound-'), own = PLACE.folder('pylon-sound-');
    try {
      // Somewhere it can be saved, before it's made and paid for.
      try { fs.mkdirSync(path.dirname(out), { recursive: true }); fs.accessSync(path.dirname(out), fs.constants.W_OK); } catch (e) { throw new Error(`Couldn’t save it at ${out}.`); }
      await MAKER.fresh(c);
      const got = await run(c, await liveModel(c).catch(() => ''), ask(what, o), dir, o.signal);
      if (o.signal && o.signal.aborted) throw new Error('Stopped.');
      if (!got.sounds.size) throw new Error(`Couldn’t make the sound. ${got.plain || MAKER.why([got.error, got.said].filter(Boolean).join('\n'), got.printed) || (!got.asked ? 'It needs a paid ChatGPT plan and a recent Codex. If you have both, say the sound another way (for spoken words, use --say).' : 'Say it another way: no singing, no real person’s voice, no artist’s style.')}`);
      const ext = path.extname(out).toLowerCase(), stem = out.slice(0, -ext.length), files = [];
      let silent = 0;
      for (const x of [...got.sounds.values()].slice(0, o.takes)) {
        const wav = path.join(own, `${files.length}.wav`);
        await download(x, wav, o.signal);
        if (loudest(wav) < 0.01) { silent++; continue; }
        if (o.say) louder(wav);
        let to = files.length ? `${stem}-${files.length + 1}${ext}` : out;
        for (let n = files.length + 2; files.length && fs.existsSync(to); n++) to = `${stem}-${n}${ext}`; // (never over another file)
        let from = wav;
        if (ext === '.m4a') { from = path.join(own, `${files.length}.m4a`); await (LINUX ? LINUX.m4a(wav, from, 192000).catch(() => { throw new Error('Couldn’t save it as .m4a.'); }) : new Promise((y, n) => execFile('/usr/bin/afconvert', ['-f', 'm4af', '-d', 'aac', '-b', '192000', wav, from], { timeout: 60000 }, (e) => (e ? n(new Error('Couldn’t save it as .m4a.')) : y())))); }
        try { fs.copyFileSync(from, to); } catch (e) { throw new Error(`Couldn’t save it at ${to}.`); }
        files.push({ file: to, seconds: Math.round(lengthOf(wav) * 10) / 10 });
      }
      if (!files.length) throw new Error('It came out silent, so nothing was saved. Try again, or say it another way.');
      return { files, silent, ms: Date.now() - t0 };
    } finally { for (const d of [dir, own]) fs.rmSync(d, { recursive: true, force: true }); }
  }
  return { ready, make };
}
// A name to know it by: its first words ("Light rain on a cafe window").
const nameOf = (what) => { const w = String(what).split(/[,.;:\n]/)[0].replace(/[^\p{L}\p{N} '-]/gu, ' ').split(/\s+/).filter(Boolean).slice(0, 6).join(' ').slice(0, 60).trim() || 'Sound'; return w[0].toUpperCase() + w.slice(1); };
module.exports = { setUp, read, download, louder, nameOf, lengthOf, LONGEST, TAKES };

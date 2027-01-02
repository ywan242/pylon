'use strict';
// Videos in the main process (docs/VIDEO.md): their pages, the hidden window that draws their pictures
// and files, what's said in a recording, and what pyl video asks. The store is src/videos.js.
const fs = require('fs');
const os = require('os');
const path = require('path');
const PLACE = require('./maker-place');
const ORDER = require('./memory-order');
const { shotFile } = require('./shots');
const crypto = require('crypto');
const { spawn } = require('child_process');
const { app, BrowserWindow } = require('electron');
const { serveFile, typeOf } = require('./serve-file');
const KEEP = require('./keep');
const PLAN = require('../ui/pages/video-plan');

const HEAR = ['faster-whisper==1.2.1', 'av==19.1.0'];
const MODELS = path.join(os.homedir(), 'Library', 'Caches', 'Pylon', 'speech');
// Agents write in uv's own folders, and what it runs here has no sandbox: on a server it has others, in Pylon's data.
const uvOwn = () => (process.platform === 'linux' ? { UV_CACHE_DIR: path.join(app.getPath('userData'), 'uv', 'cache'), UV_PYTHON_INSTALL_DIR: path.join(app.getPath('userData'), 'uv', 'python'), UV_PYTHON_PREFERENCE: 'only-managed', UV_NO_CONFIG: '1' } : {});

// o: { key (Pylon's own pages' key for files), partition, bundle(ws), has(ws), wsNow(), shots (folder), send(what), env() }
function setUp(o) {
  const jobs = new Map(); // id → { fd, progress, failed, writes }
  // Where a page finds a video's files; the file's name goes after it.
  const mediaAt = (ws, item) => `/media?k=${o.key}&ws=${encodeURIComponent(ws)}&d=${encodeURIComponent(item)}&f=`;

  // browser://video/media and browser://videowork/…: null when it isn't one of these.
  function respond(u, req) {
    if (!['video', 'videos', 'videowork'].includes(u.hostname)) return null;
    const no = (status) => new Response('', { status });
    if (u.pathname === '/media') {
      const q = u.searchParams, ws = q.get('ws') || '';
      if (q.get('k') !== o.key || !o.has(ws)) return no(404);
      let p = '';
      try { p = o.bundle(ws).videos.media(q.get('d') || '', q.get('f') || ''); } catch (e) { /* not a video */ }
      return p ? serveFile(p, typeOf(p), req, { 'cache-control': 'no-store' }) : no(404);
    }
    if (u.hostname === 'videowork' && u.pathname === '/out') {
      const j = jobs.get(u.searchParams.get('job'));
      if (!j || req.method !== 'POST') return no(410);
      if (u.searchParams.has('p')) { if (j.progress) j.progress(Number(u.searchParams.get('p')) || 0); return no(200); }
      const at = Number(u.searchParams.get('at'));
      if (!Number.isSafeInteger(at) || at < 0) return no(400);
      return req.arrayBuffer().then((b) => {
        // (Stopped while this was on its way: its file is closed, and its number may be another file's by now.)
        if (!jobs.has(u.searchParams.get('job'))) return no(410);
        const buf = Buffer.from(b), w = new Promise((res) => fs.write(j.fd, buf, 0, buf.length, at, (e, n) => { if (e || n !== buf.length) { j.failed = e ? e.message : 'The disk is full.'; res(no(507)); } else res(no(200)); }));
        j.writes.add(w);
        return w.finally(() => j.writes.delete(w));
      });
    }
    return null;
  }

  // One job in a hidden window of its own. to: the file it makes, there only once it's whole.
  async function work(x, to, progress, signal) {
    if (signal && signal.stopped) throw new Error('stopped');
    const job = crypto.randomBytes(12).toString('hex'), tmp = `${to}.${job.slice(0, 6)}.part`;
    fs.mkdirSync(path.dirname(to), { recursive: true });
    const j = { fd: fs.openSync(tmp, 'w'), progress, writes: new Set() };
    jobs.set(job, j);
    const w = new BrowserWindow({ show: false, width: 320, height: 200, webPreferences: { partition: o.partition, sandbox: true, contextIsolation: true, backgroundThrottling: false } });
    let done = false;
    try {
      w.webContents.setAudioMuted(true);
      const over = new Promise((res, rej) => {
        w.webContents.once('render-process-gone', (e, d) => rej(new Error(`the page that draws it ended (${d.reason})`)));
        w.once('closed', () => rej(new Error('Pylon closed before it was done. Run it again.')));
        if (signal) signal.stop = () => rej(new Error('stopped'));
      });
      over.catch(() => {});
      const r = await Promise.race([over, (async () => {
        await w.loadURL('browser://videowork/');
        await w.webContents.executeJavaScript('new Promise((r) => { const f = () => (window.ready ? r(1) : setTimeout(f, 20)); f(); })');
        return w.webContents.executeJavaScript(`work(${JSON.stringify(Object.assign({ job }, x))})`);
      })()]);
      if (r.error) throw new Error(j.failed || r.error);
      done = true;
      return r;
    } finally {
      jobs.delete(job);
      await Promise.all(j.writes);
      fs.closeSync(j.fd);
      if (!w.isDestroyed()) w.destroy();
      if (done) fs.renameSync(tmp, to); else fs.rmSync(tmp, { force: true });
    }
  }

  const shot = () => shotFile(o.shots, `video-${Date.now()}-${crypto.randomBytes(2).toString('hex')}.jpg`);
  const right = async (S, item) => { const x = await S.read(item); if (x.P.errors.length) throw Object.assign(new Error(`video.json isn’t right yet:\n${x.P.errors.slice(0, 20).map((e) => '- ' + e).join('\n')}`), { code: 1 }); return x; };
  // Pictures of moments, on one sheet. a: { times | every, from, to, file (one of its files, instead of the video) }
  async function look(ws, item, a) {
    const S = o.bundle(ws).videos;
    let P;
    if (a.file) {
      const media = await S.mediaOf(item), f = media[a.file];
      if (!f) throw Object.assign(new Error(`${a.file} isn’t in ${item}’s media folder. It has: ${Object.keys(media).join(', ') || 'nothing yet'}.`), { code: 64 });
      if (f.error || !f.picture) throw Object.assign(new Error(`${a.file} ${f.error || 'has no picture.'}`), { code: 64 });
      const k = f.w ? Math.min(1, 1280 / Math.max(f.w, f.h)) : 1, even = (n) => Math.max(64, Math.round(n * k / 2) * 2), still = PLAN.IMAGE.test(a.file);
      P = PLAN.plan({ title: a.file, size: f.w ? [even(f.w), even(f.h)] : [1280, 720], tracks: [{ id: 'p', kind: 'picture', clips: [Object.assign({ file: a.file, from: 0, fit: 'whole' }, still ? { to: 1 } : {})] }] }, { [a.file]: f }, {});
      if (P.errors.length) throw new Error(P.errors[0]);
    } else P = (await right(S, item)).P;
    if (!P.length) throw Object.assign(new Error('Nothing is in it yet.'), { code: 64 });
    let times = a.times && a.times.length ? a.times : null;
    const from = Math.min(a.from || 0, P.length), to = Math.min(a.to || P.length, P.length);
    if (!times) {
      let step = a.every;
      if (!step && !a.file) times = [...new Set(P.tracks.filter((T) => T.kind === 'picture').flatMap((T) => T.clips.map((k) => Math.round((k.at + (k.end - k.at) / 2) * 10) / 10)))].filter((t) => t >= from && t <= to).sort((x, y) => x - y); // the middle of each clip
      if (!times || !times.length || times.length > 24) { step = step || (to - from) / 12; times = []; for (let t = from + (a.every ? 0 : step / 2); t < to; t += step) times.push(t); }
    }
    const MOST = 48;
    const more = times.length - MOST;
    times = times.slice(0, MOST);
    const f = shot();
    await work({ do: 'look', P, times, media: mediaAt(ws, item), o: { width: a.width } }, f);
    return { file: f, times, more: Math.max(0, more), length: P.length };
  }

  const making = new Map(); // ws|item → { p, signal, file }
  // a: { height; shown: as the page shows it (while the file isn't right: as it last was), v: an earlier version }
  async function make(ws, item, out, a) {
    a = a || {};
    const S = o.bundle(ws).videos, key = `${ws}|${item}`;
    if (making.has(key)) throw new Error('It’s being exported already.');
    const m = { p: 0, signal: {}, file: out };
    making.set(key, m);
    const tell = () => o.send({ item, ws, what: 'export', p: m.p });
    tell();
    try {
      const x = a.v ? await S.old(item, a.v) : a.shown ? await S.get(item) : await right(S, item);
      if (!x.P || !x.P.length) throw Object.assign(new Error('Nothing is in it yet.'), { code: 64 });
      const r = await work({ do: 'make', P: x.P, said: x.said, media: mediaAt(ws, item), o: { height: a.height } }, out, (p) => { m.p = p; tell(); }, m.signal);
      return Object.assign(r, { file: out, length: x.P.length, bytes: fs.statSync(out).size });
    } finally { making.delete(key); o.send({ item, ws, what: 'export', p: null }); }
  }
  const stop = (ws, item) => { const m = making.get(`${ws}|${item}`); if (m) { m.signal.stopped = true; if (m.signal.stop) m.signal.stop(); } return !!m; };

  // What's said in one of its files, written to words/. Asked for again while it's at it: the same run.
  const hearing = new Map();
  function hear(ws, item, name, a) {
    const S = o.bundle(ws).videos, p = S.media(item, name), key = `${p}|${(a && a.language) || ''}`;
    if (!p) return Promise.reject(Object.assign(new Error(`${name} isn’t in its media folder.`), { code: 64 }));
    if (hearing.has(key)) return hearing.get(key);
    const run = (async () => {
      const env = Object.assign({}, await o.env(), uvOwn());
      fs.mkdirSync(MODELS, { recursive: true });
      // What's done so far: stopped halfway (Pylon reopens), it goes on from there. In Pylon's data: among the video's files an agent could put a link there.
      const part = path.join(app.getPath('userData'), 'hearing', `${crypto.createHash('sha1').update(key).digest('hex')}.part`), of = S.stampOf(p);
      fs.mkdirSync(path.dirname(part), { recursive: true });
      const text = await PLACE.opened(p, (f, dir, fd) => new Promise((res, rej) => {
        const c = spawn(...ORDER.command(['uv', ['run', '--no-project', '--quiet', '--python', '3.12', ...HEAR.flatMap((x) => ['--with', x]), path.join(__dirname, 'hear.py'), f, MODELS, part, (a && a.language) || '']]), { env, cwd: MODELS, stdio: ['ignore', 'pipe', 'pipe', fd] });
        let line = '', last = '', err = '';
        c.stdout.setEncoding('utf8');
        c.stdout.on('data', (d) => {
          const l = (line + d).split('\n');
          line = l.pop();
          for (const s of l) if (s.startsWith('{')) last = s;
        });
        c.stderr.on('data', (d) => { err = (err + d).slice(-4000); });
        const none = () => Object.assign(new Error('It needs uv: pyl tools install uv, then run this again.'), { code: 3 });
        c.on('error', (e) => rej(e.code === 'ENOENT' ? none() : e));
        c.on('close', (code) => (last ? res(last) : rej(code === 127 ? none() : new Error(`Writing down what’s said in ${name} didn’t work (${code}): ${err.trim().split('\n').slice(-3).join(' ')}`))));
      }));
      const d = JSON.parse(text);
      S.saveWords(item, name, Object.assign(d, { of }));
      fs.rmSync(part, { force: true });
      return d;
    })().finally(() => { hearing.delete(key); });
    hearing.set(key, run);
    return run;
  }

  // One of its files in a format that plays (H.264), beside it: with the Mac's own converter, which agents' sandbox can't run.
  const converting = new Map();
  function convert(ws, item, name) {
    const S = o.bundle(ws).videos, p = S.media(item, name);
    if (!p) return Promise.reject(Object.assign(new Error(`${name} isn’t in its media folder.`), { code: 64 }));
    if (process.platform === 'linux') return Promise.reject(Object.assign(new Error('A server can’t convert a video by itself. Make it an H.264 .mp4 with ffmpeg (pyl tools install ffmpeg), and add that one.'), { code: 1 }));
    if (converting.has(p)) return converting.get(p);
    const base = p.slice(0, p.length - path.extname(p).length);
    let to = base + '.mp4';
    for (let i = 2; fs.existsSync(to); i++) to = `${base} ${i}.mp4`;
    fs.mkdirSync(path.join(S.full(item), 'history'), { recursive: true });
    const tmp = path.join(S.full(item), 'history', `${crypto.randomBytes(3).toString('hex')}.part.mp4`), run = PLACE.opened(p, (f, dir, fd, out = path.join(dir, 'out.mp4')) => new Promise((res, rej) => {
      const c = spawn('/usr/bin/avconvert', ['-s', f, '-o', out, '-p', 'PresetHighestQuality'], { stdio: ['ignore', 'pipe', 'pipe', fd] });
      let said = '', full = false;
      const room = setInterval(() => { if (PLACE.full(dir)) { full = true; c.kill(); } }, 2000); // (it's made on Pylon's disk, whichever the video is on)
      for (const s of [c.stdout, c.stderr]) s.on('data', (d) => { said = (said + d).slice(-2000); });
      c.on('error', (e) => { clearInterval(room); rej(e); });
      c.on('close', (code) => { clearInterval(room); if (!code && !full && fs.existsSync(out)) return res(); rej(new Error(full ? `Converting ${name} stopped: this Mac’s disk is almost full. Make room on it, then convert it again.` : `The Mac can’t convert ${name} (${said.trim().split('\n').pop() || code}).`)); });
    }).then(() => fs.promises.rename(out, tmp).catch(() => fs.promises.copyFile(out, tmp)))).then(() => { fs.renameSync(tmp, to); return path.posix.join(path.posix.dirname(name), path.basename(to)); })
      .finally(() => { converting.delete(p); fs.rmSync(tmp, { force: true }); });
    converting.set(p, run);
    return run;
  }

  // What the page shows: the video worked out, what's said, its versions. v: an earlier version of it.
  async function view(ws, item, v) {
    const S = o.bundle(ws).videos;
    if (!S.exists(item)) return null;
    const x = v ? await S.old(item, v) : await S.get(item), s = S.summary(item);
    // Cut from one long recording: how long that is.
    const pics = x.P ? [...new Set(x.P.tracks.filter((t) => t.kind === 'picture').slice(0, 1).flatMap((t) => t.clips.filter((k) => !k.still).map((k) => k.file)))] : [], whole = pics.length === 1 ? (x.media[pics[0]] || {}).length || 0 : 0;
    return Object.assign(s, { ws, P: x.P, wrong: x.wrong, said: x.said, of: x.P && whole > x.P.length * 1.2 ? whole : 0, shown: v || 0, media: mediaAt(ws, item), stamps: S.stamps(item, Object.keys(x.media)), dir: S.full(item), versions: S.log(item).slice().reverse().slice(0, 50), exporting: (making.get(`${ws}|${item}`) || { p: null }).p });
  }
  // A small picture of it for its card in the list, made again when it changes.
  const covers = new Map();
  function cover(ws, item) {
    const S = o.bundle(ws).videos, dir = S.full(item), f = path.join(dir, 'history', 'cover.jpg');
    let now = '', was = '';
    try { now = KEEP.readText(path.join(dir, 'history', 'now.json')); } catch (e) { return Promise.resolve(''); }
    const used = Object.entries(S.stamps(item)).filter(([f]) => now.includes(JSON.stringify(f)));
    const sum = crypto.createHash('sha1').update(now + JSON.stringify(used)).digest('hex').slice(0, 16);
    try { was = fs.readFileSync(f + '.of', 'utf8'); } catch (e) { /* none yet */ }
    const give = () => 'data:image/jpeg;base64,' + fs.readFileSync(f).toString('base64');
    if (was === sum && fs.existsSync(f)) return Promise.resolve(give());
    const k = `${dir}|${sum}`;
    if (!covers.has(k)) covers.set(k, (async () => {
      const { P } = await S.get(item);
      if (!P || !P.length) return '';
      await work({ do: 'look', P, times: [Math.min(P.length * 0.2, 3)], media: mediaAt(ws, item), o: { width: P.size[1] > P.size[0] ? 360 : 640, bare: true } }, f);
      fs.writeFileSync(f + '.of', sum);
      return give();
    })().catch((e) => { console.error('A video’s cover:', e.message); return ''; }).finally(() => covers.delete(k)));
    return covers.get(k);
  }
  return { respond, look, make, stop, hear, convert, view, cover, making };
}

module.exports = { setUp };

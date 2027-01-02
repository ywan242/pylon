'use strict';
// Videos: agents make them by editing one file, people play them and comment (docs/VIDEO.md). Each
// video is a folder in ~/Pylon/<workspace>/Videos:
//   video.json    what's in it: its size, tracks and clips (the format: ui/pages/video-plan.js)
//   media/        the recordings, pictures and sounds it uses, never changed by Pylon
//   words/<file>.json   what's said in one of them, each word with its time (pyl video words)
//   history/      now.json: the file as it was when last right, which the page shows while an edit is
//                 wrong; v<n>.json: each version that was checked; log.json: who, when
//   about.json    Pylon's own: who made it, in which conversation, what each media file is
const fs = require('fs');
const path = require('path');
const { EventEmitter } = require('events');
const KEEP = require('./keep');
const PLAN = require('../ui/pages/video-plan');

const folderName = (s) => String(s || '').trim().replace(/[\\/:*?"<>|#^[\]]+/g, ' ').replace(/\s+/g, ' ').trim().replace(/^[. ]+/, '').slice(0, 80).trim() || 'Untitled video';
const MEDIA = /\.(mp4|m4v|mov|webm|mkv|mp3|wav|m4a|aac|ogg|flac|png|jpe?g|webp|gif|avif)$/i;
const MOST = 200; // versions kept
let MB = null;
const lib = () => MB || (MB = require('../lib/mediabunny/mediabunny.node.cjs'));

// What a file is: its length, size, and whether it has a picture and sound this Pylon can play.
// The picture codecs Chromium plays here; anything else has to be made into one first.
const PLAYS = new Set(['avc', 'hevc', 'vp8', 'vp9', 'av1']), HEARS = /^(aac|mp3|opus|vorbis|flac|ulaw|alaw|pcm-.+)$/;
async function probe(file) {
  if (PLAN.IMAGE.test(file)) return { length: 0, picture: true, sound: false };
  const M = lib();
  const input = new M.Input({ formats: M.ALL_FORMATS, source: new M.FilePathSource(file) });
  try {
    const v = await input.getPrimaryVideoTrack(), a = await input.getPrimaryAudioTrack();
    if (!v && !a) return { error: 'has no picture and no sound.' };
    if (v && !PLAYS.has(v.codec)) return { error: `is in a format Pylon can’t play (${v.codec || 'ProRes, or another one'}). pyl video convert makes a copy it can.` };
    if (a && !HEARS.test(a.codec || '')) return { error: `has sound Pylon can’t play (${a.codec || 'its format isn’t known'}). pyl video convert makes a copy it can.` };
    const x = { length: Math.round((await input.computeDuration()) * 1000) / 1000, picture: !!v, sound: !!a };
    if (v) { x.w = v.displayWidth; x.h = v.displayHeight; x.codec = v.codec; }
    return x;
  } catch (e) { return { error: `can’t be read (${String(e.message || e).split('\n')[0].slice(0, 120)}).` }; } finally { input.dispose(); }
}

class Videos extends EventEmitter {
  constructor(dir) {
    super();
    this.dir = dir;
    this.probed = new Map(); // path|size|time → what it is
    this.soon = new Map();
    fs.mkdirSync(dir, { recursive: true });
  }
  // A video's folder, never outside Videos.
  full(item) {
    const p = path.resolve(this.dir, String(item || ''));
    if (path.dirname(p) !== this.dir || path.basename(p).startsWith('.')) throw new Error(`Not a video: ${item}`);
    return p;
  }
  file(item) { return path.join(this.full(item), 'video.json'); }
  exists(item) { try { return fs.existsSync(this.file(item)); } catch (e) { return false; } }
  about(item) { return KEEP.readJson(path.join(this.full(item), 'about.json'), {}, KEEP.isMap); }
  saveAbout(item, o) { KEEP.writeJson(path.join(this.full(item), 'about.json'), Object.assign(this.about(item), o)); }
  log(item) { return KEEP.readJson(path.join(this.full(item), 'history', 'log.json'), [], KEEP.isList); }
  // A file of its own by its name in video.json; '' when it isn't one, or leads out of the folder (also when
  // the media folder itself is a link to another).
  media(item, name) {
    const dir = this.full(item), p = path.resolve(dir, String(name || ''));
    if (!p.startsWith(path.join(dir, 'media') + path.sep) || !MEDIA.test(p)) return '';
    try { const r = fs.realpathSync.native(p); return KEEP.within(r, path.join(KEEP.real(this.dir), path.basename(dir), 'media')) && fs.statSync(r).isFile() ? r : ''; } catch (e) { return ''; }
  }
  // Every file in media/, as the plan wants them: what each is.
  async mediaOf(item) {
    const out = {};
    await Promise.all(this.mediaNames(item).map(async (n) => {
      const p = this.media(item, n);
      if (!p) return;
      const k = `${p}|${this.stampOf(p)}`;
      if (!this.probed.has(k)) this.probed.set(k, probe(p));
      out[n] = await this.probed.get(k);
    }));
    return out;
  }
  // The names in media/, also in folders in it.
  mediaNames(item) {
    const dir = path.join(this.full(item), 'media'), names = [];
    const walk = (rel) => { let l = []; try { l = fs.readdirSync(path.join(dir, rel), { withFileTypes: true }); } catch (e) { return; } for (const e of l) { if (e.name.startsWith('.')) continue; const r = rel ? `${rel}/${e.name}` : e.name; if (e.isDirectory()) walk(r); else if (MEDIA.test(e.name)) names.push('media/' + r); } };
    walk('');
    return names;
  }
  // Another one when a file is replaced under the same name.
  stampOf(p) { try { const st = fs.statSync(p); return `${st.size}-${Math.round(st.mtimeMs)}`; } catch (e) { return ''; } }
  stamps(item, names) { return Object.fromEntries((names || this.mediaNames(item)).map((n) => [n, this.stampOf(this.media(item, n))])); }
  // Whether its words were written down from another recording of that name.
  oldWords(item, name) { try { const d = JSON.parse(fs.readFileSync(this.wordsFile(item, name), 'utf8')); return !!d.of && d.of !== this.stampOf(this.media(item, name)); } catch (e) { return false; } }
  wordsFile(item, name) { return path.join(this.full(item), 'words', String(name).replace(/^media\//, '').replace(/\//g, '--') + '.json'); }
  // What's said in its files, for those written down: file → [[from, to, word], …].
  saidOf(item, names) {
    const out = {};
    for (const n of names) {
      let d = null;
      try { d = JSON.parse(fs.readFileSync(this.wordsFile(item, n), 'utf8')); } catch (e) { continue; }
      if (d && Array.isArray(d.words)) out[n] = d.words.filter((w) => Array.isArray(w) && w.length === 3 && isFinite(w[0]) && isFinite(w[1])).map(([a, b, w]) => [Number(a), Number(b), String(w)]);
    }
    return out;
  }

  // The file as it is, worked out: { text, m, P } (P.errors when it isn't right).
  async read(item) {
    const text = KEEP.readText(this.file(item)), media = await this.mediaOf(item), said = this.saidOf(item, Object.keys(media));
    let m = null, P;
    try { m = JSON.parse(text); P = PLAN.plan(m, media, said); } catch (e) { P = Object.assign(PLAN.plan({ title: '-', tracks: [] }), { errors: [`video.json isn't valid JSON (${e.message.split('\n')[0]}).`] }); }
    return { text, m, P, media, said };
  }
  // What the page plays: the file, or while it isn't right, as it was when it last was (wrong: why).
  async get(item) {
    const x = await this.read(item);
    if (!x.P.errors.length) { this.right(item, x.text); return Object.assign(x, { wrong: [] }); }
    const wrong = x.P.errors;
    try {
      const m = JSON.parse(fs.readFileSync(path.join(this.full(item), 'history', 'now.json'), 'utf8')), P = PLAN.plan(m, x.media, x.said);
      if (!P.errors.length) return Object.assign(x, { m, P, wrong });
    } catch (e) { /* never was right yet */ }
    return Object.assign(x, { P: null, wrong });
  }
  srt(P, said) { return PLAN.srt(P, said); }
  // A version as it was, with the files as they are now.
  async old(item, v) {
    const m = JSON.parse(fs.readFileSync(path.join(this.full(item), 'history', `v${Number(v)}.json`), 'utf8')), media = await this.mediaOf(item), said = this.saidOf(item, Object.keys(media)), P = PLAN.plan(m, media, said);
    return { P: P.errors.length ? null : P, wrong: P.errors, media, said };
  }
  right(item, text) {
    const f = path.join(this.full(item), 'history', 'now.json');
    try { if (fs.readFileSync(f, 'utf8') === text) return; } catch (e) { /* the first */ }
    fs.mkdirSync(path.dirname(f), { recursive: true });
    KEEP.write(f, text);
  }
  // Checks the file, and when it's right and not the last version, makes it one.
  // dry: only says; nothing is written.
  // what: what changed, in a few words, for its line in Earlier versions.
  async check(item, by, ctx, dry, what) {
    const x = await this.read(item);
    if (x.P.errors.length) return { errors: x.P.errors, notes: x.P.notes };
    for (const f of Object.keys(x.said)) if (x.text.includes(JSON.stringify(f)) && this.oldWords(item, f)) x.P.notes.push(`${f} was replaced after its words were written down, so what’s taken from them (captions, words to cut by) may be off: pyl video words writes them again.`);
    const log = this.log(item), last = log[log.length - 1], hist = path.join(this.full(item), 'history');
    let same = false;
    try { same = !!last && fs.readFileSync(path.join(hist, `v${last.v}.json`), 'utf8') === x.text; } catch (e) { /* gone */ }
    if (dry) return { P: x.P, pending: !same };
    this.right(item, x.text);
    if (!same) {
      const v = (last ? last.v : 0) + 1;
      KEEP.write(path.join(hist, `v${v}.json`), x.text);
      log.push({ v, at: Date.now(), by: by || 'You', length: x.P.length, what: String(what || '').trim().slice(0, 120) });
      for (const o of log.splice(0, Math.max(0, log.length - MOST))) fs.rmSync(path.join(hist, `v${o.v}.json`), { force: true });
      KEEP.writeJson(path.join(hist, 'log.json'), log);
      this.saveAbout(item, Object.assign({ by: by || 'You', at: Date.now() }, ctx && ctx.task ? { task: ctx.task } : {}));
    }
    this.emit('change', { item, by, what: same ? 'checked' : 'changed', task: (ctx && ctx.task) || '' });
    return { P: x.P, version: (log[log.length - 1] || {}).v || 0, changed: !same, notes: x.P.notes };
  }

  summary(item) {
    const a = this.about(item), log = this.log(item), last = log[log.length - 1] || {};
    let m = {};
    try { m = JSON.parse(fs.readFileSync(path.join(this.full(item), 'history', 'now.json'), 'utf8')); } catch (e) { try { m = JSON.parse(fs.readFileSync(this.file(item), 'utf8')); } catch (x) { /* broken */ } }
    m = KEEP.isMap(m) ? m : {};
    const size = Array.isArray(m.size) && m.size.length === 2 ? m.size.map(Number) : [1920, 1080];
    return { item, title: String(m.title || item), size, length: last.length || 0, version: last.v || 0, by: a.by || '', task: a.task || '', at: a.at || 0 };
  }
  // As a design's (homeTask in oldchanges-main.js reads these).
  meta(item) { return this.summary(item); }
  list() {
    let l = [];
    try { l = fs.readdirSync(this.dir, { withFileTypes: true }); } catch (e) { return []; }
    return l.filter((n) => n.isDirectory() && !n.name.startsWith('.') && this.exists(n.name)).map((n) => this.summary(n.name)).sort((a, b) => b.at - a.at);
  }
  // By its folder or title, as agents name them.
  resolve(name) {
    const q = String(name || '').trim(), low = q.toLowerCase();
    if (!q) return null;
    if (this.exists(q)) return q;
    const all = this.list(), hit = all.find((d) => d.title.toLowerCase() === low) || all.find((d) => d.item.toLowerCase() === low) || all.find((d) => d.title.toLowerCase().startsWith(low));
    return hit ? hit.item : null;
  }
  create(title, by, ctx, size) {
    const base = folderName(title), taken = new Set(this.list().map((d) => d.title.toLowerCase()));
    let item = base, t = String(title || '').trim() || base;
    for (let n = 2; fs.existsSync(path.join(this.dir, item)); n++) item = `${base} ${n}`;
    for (let n = 2, want = t; taken.has(t.toLowerCase()); n++) t = `${want} ${n}`;
    fs.mkdirSync(path.join(this.dir, item, 'media'), { recursive: true });
    KEEP.write(this.file(item), JSON.stringify({ title: t, size: size || [1920, 1080], fps: 30, tracks: [] }, null, 2) + '\n');
    this.saveAbout(item, { by: by || 'You', at: Date.now(), task: (ctx && ctx.task) || '' });
    this.emit('change', { item, by, what: 'created', task: (ctx && ctx.task) || '' });
    return item;
  }
  async rename(item, title, by) {
    const t = String(title || '').replace(/\s+/g, ' ').trim().slice(0, 100);
    if (!t) throw new Error('Give it a name.');
    if (this.list().some((d) => d.item !== item && d.title.toLowerCase() === t.toLowerCase())) throw new Error(`There’s already a video “${t}”.`);
    let m;
    try { m = JSON.parse(KEEP.readText(this.file(item))); } catch (e) { throw new Error('Its file is being worked on. Try again in a moment.'); }
    KEEP.write(this.file(item), JSON.stringify(Object.assign(m, { title: t }), null, 2) + '\n');
    await this.check(item, by || 'You', null, false, 'Renamed');
  }
  // A version put back: it becomes the file, and the newest version. An edit not kept as one yet is kept
  // first; one that isn't right can't be a version: history/unkept.json.
  async restore(item, v, by, ctx) {
    const f = path.join(this.full(item), 'history', `v${Number(v)}.json`);
    if (!fs.existsSync(f)) throw new Error(`There’s no version ${v}.`);
    const text = fs.readFileSync(f, 'utf8'), was = KEEP.readText(this.file(item));
    if (was !== text && (await this.check(item, this.about(item).by, null)).errors) KEEP.write(path.join(this.full(item), 'history', 'unkept.json'), was);
    KEEP.write(this.file(item), text);
    const r = await this.check(item, by, ctx, false, ((this.log(item).find((x) => x.v === v) || {}).what || `Version ${v}`) + ' again');
    if (r.errors) { KEEP.write(this.file(item), was); throw new Error(`Version ${v} can’t be put back: ${r.errors[0]}`); }
    return r;
  }
  saveWords(item, name, d) {
    const f = this.wordsFile(item, name);
    fs.mkdirSync(path.dirname(f), { recursive: true });
    KEEP.write(f, JSON.stringify({ file: name, of: d.of || '', language: d.language || '', words: d.words }).replace(/\],\[/g, '],\n['));
    this.emit('change', { item, what: 'words' });
  }
  // To Videos/.trash.
  remove(item, by) {
    const trash = path.join(this.dir, '.trash');
    fs.mkdirSync(trash, { recursive: true });
    fs.renameSync(this.full(item), path.join(trash, `${item} ${Date.now()}`));
    this.emit('change', { item, by, what: 'deleted' });
  }
  // An edit of a file shows on the page by itself.
  watch() {
    try {
      this.w = KEEP.watch(this.dir, { recursive: true, want: (f) => !f.startsWith('.') && (!f.includes('/') || /^(media|words)$/.test(f.split('/')[1])) }, (ev, f) => {
        const [item, a] = String(f || '').split(path.sep);
        if (!item || item.startsWith('.') || !['video.json', 'media', 'words'].includes(a)) return;
        clearTimeout(this.soon.get(item));
        this.soon.set(item, setTimeout(() => { this.soon.delete(item); if (this.exists(item)) this.emit('change', { item, what: 'edited' }); }, 250));
      });
    } catch (e) { console.error('Videos: not watched.', e.message); }
  }
}

module.exports = { Videos, probe };

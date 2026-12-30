'use strict';
// pyl video: what a file can't do by itself. Agents edit a video's video.json with any tool; these
// check it, show what it looks like, write down what's said, and make the finished file.
const fs = require('fs');
const path = require('path');
const { clock, secs } = require('../ui/pages/video-plan');

const USAGE = 'pyl video list | new "<title>" [--size 1080x1920] | files <video> | check <video> [--say "<what changed>"] | look <video> [<time> …] [--every <seconds>] [--from <time>] [--to <time>] [--file media/<name>] | words <video> [<file> …] [--language en] [--again] | convert <video> <file> | export <video> [--out <file>] [--height 720] | versions <video> | restore <video> <version> | open <video> | delete <video>';

const HELP = `Videos (Pylon's video editor: you edit, the user views, plays and says what to change). A video is a folder:
video.json says what's in it, media/ holds the recordings, pictures and sounds. Edit video.json with any tool, then check:
the user sees each right version at once, and while it's wrong, the last right one.

  pyl video list
  pyl video new "<title>" [--size 1080x1920]    a new one; says its folder (1920x1080 when left out)
  pyl video files <video>                       its folder, and what each media file is: length, size, sound
  pyl video check <video> [--say "Quieter music"]
                                                says what's wrong and what's likely not meant, else keeps it as a
                                                version and shows it. --say: what changed, in a few words
  pyl video look <video> [<time> …]             a picture of these moments ("4.2" or "1:04.2"); without times, the middle
             [--every 5] [--from 60] [--to 90]  of each clip. Look before you say it's ready
             [--file media/<name>]              the same of one of its recordings, to find the good parts
  pyl video words <video> [<file> …]            writes down what's said, each word with its time, to words/<file>.json, and
             [--language en] [--again]          prints it as lines with times: cut by these. About half a minute for 10 min of talk; stopped, it goes on from there
  pyl video convert <video> <file>              an H.264 copy of a recording Pylon can't play (ProRes and the like)
  pyl video export <video> [--out <file.mp4>] [--height 720]
                                                the finished file; --out <name>.srt: its captions as a file
  pyl video open <video> [--asked]              its page here, where the user plays it and comments: a dot tells them. --asked: they
                                                asked you to open it, so it comes in front. An exported file is only a player
  pyl video versions <video> | restore <video> <version> | delete <video>

media/: copy files in with cp -c (takes no space on the same disk). mp4, mov, webm, mp3, wav, m4a, png, jpg and the like;
one Pylon can't play, check says so.

video.json   Times are seconds (4.2) or "1:04.2". Leave out what you don't need.
{"title": "How to pour", "size": [1080, 1920], "fps": 30, "back": "#000000",
 "tracks": [
  {"id": "picture", "kind": "picture", "clips": [
    {"id": "pour", "file": "media/pour.mp4", "from": 3, "to": 6.5},        one after another; "at" puts one at a time
    {"file": "media/cup.mp4", "from": 0, "to": 2, "speed": 1.5, "mix": 0.4, "zoom": [1, 1.1]}]},
  {"id": "voice", "kind": "sound", "clips": [{"file": "media/voice.wav", "at": 0}]},
  {"id": "music", "kind": "sound", "level": 0.4, "under": 0.25, "clips": [{"file": "media/song.mp3", "to": 15, "fade": [0, 2]}]},
  {"id": "captions", "kind": "words", "said": "voice"},
  {"id": "titles", "kind": "words", "style": "title", "clips": [{"at": 0, "to": 2, "text": "How to pour"}]}],
 "chapters": [{"at": 0, "title": "Intro"}]}

Tracks: as many of each kind as you need. Later picture and words tracks lie over earlier ones.
  picture clip  "file" or "color"; from, to (in the file); at; speed; mix (seconds blended with the clip before); fade [in, out];
                fit "fill"|"whole"; x, y (which part stays when it's cut to fill, 0 to 1); zoom [at start, at end];
                box [x, y, width, height] as parts of the picture (one small in a corner) and round (pixels);
                level (its own sound: 1 as recorded, 0 silent). A picture or color says how long: "to": 3
  sound clip    file, from, to, at, level, fade. On its track: level; under (its level while someone talks elsewhere)
  words         style caption|title|number|chapter (a card over the whole picture); look bold|plain|label (bold in a tall
                video, plain in a wide one when left out; over a light picture, like a screen recording, use label); a title's second line (\\n) is smaller. color, accent (the word
                being said), back, align left|center|right, size (1 is the style's own), x, y (0 to 1). "said": "<track>"
                makes captions of what's heard on that track (pyl video words first), "fix": {"heard": "right"} corrects names
  zoom          {"id": "zoom", "kind": "zoom", "of": "<picture track>", "clips": [{"at": 4, "to": 8, "x": 0.8, "y": 0.2, "by": 2}]}: goes
                in on a point, as in a screen recording, and out again
"on" (words, zooms, sounds, chapters): a clip's id or a file; at and to are then times in that file, so they stay with
what they belong to when the cut changes.

A long recording: words first, read it, keep the parts that matter as clips from the same file (cut in the pauses, a tenth
of a second before the first word and after the last), look at each with --file, then chapters.`;

const ago = (t) => { const x = (Date.now() - t) / 1000; return x < 60 ? 'now' : x < 3600 ? Math.round(x / 60) + ' min ago' : x < 86400 ? Math.round(x / 3600) + ' h ago' : Math.round(x / 86400) + ' d ago'; };
const size = (n) => (n > 1e9 ? (n / 1e9).toFixed(1) + ' GB' : n > 1e6 ? (n / 1e6).toFixed(1) + ' MB' : Math.ceil(n / 1000) + ' KB');
const NO = { out: 'The user said no.', code: 2 };
const bad = (s) => Object.assign(new Error(s), { code: 64 });

// D: { store, conn, open(item), look, make, hear } (video-main.js, for this workspace). h: pylon's { allowed, outPath, seeable, valueOf }
async function run(D, h, argv, who, ctx) {
  const { store } = D, sub = argv[0] || 'list', rest = argv.slice(1), flags = new Set(['--again', '--json', '--asked']);
  const pos = rest.filter((a, i) => !a.startsWith('--') && !((rest[i - 1] || '').startsWith('--') && !flags.has(rest[i - 1]))), val = (k) => h.valueOf(rest, k);
  const find = () => { const it = store.resolve(pos[0]); if (!it) throw bad(`No video “${pos[0] || ''}”. pyl video list shows them.`); return it; };
  const read = () => h.allowed(D.conn, 'read', who, { ask: `Let ${who} look at your videos?`, what: '', yes: 'Allow', no: 'Don’t allow' }, ctx);
  const change = (what) => h.allowed(D.conn, 'change', who, { ask: `Let ${who} change your videos?`, what, yes: 'Allow', no: 'Don’t allow' }, ctx);
  const time = (v, k) => { if (v === undefined) return undefined; const t = secs(v); if (!(t >= 0)) throw bad(`${k} is a time: 4.2 or 1:04.2.`); return t; };
  const lines = (n) => (n.length ? '\n' + n.map((x) => '- ' + x).join('\n') : '');
  const parts = (P) => P.tracks.map((T) => `${T.id} ${T.clips.length}`).join(', ');
  if (rest.includes('--help') || rest.includes('-h')) return { out: HELP, code: 0 };
  try {
    if (sub === 'list' || sub === 'ls') {
      if (!(await read())) return NO;
      const l = store.list();
      return { out: l.length ? l.map((d) => `${d.title}  · ${d.version ? `v${d.version}, ${clock(d.length)}` : 'not checked yet'}, ${d.size.join(' × ')} · ${d.by || 'You'}, ${ago(d.at)}`).join('\n') : `No videos yet. Folder: ${store.dir}`, code: 0 };
    }
    if (sub === 'new' || sub === 'add') {
      if (!pos[0]) throw bad('pyl video new "<title>" [--size 1080x1920]');
      const s = val('--size'), m = s === undefined ? null : /^(\d+)\s*[x×]\s*(\d+)$/i.exec(s);
      if (s !== undefined && (!m || m.slice(1).some((n) => n % 2 || n < 64 || n > 4096))) throw bad('--size is width x height, even numbers from 64 to 4096: 1080x1920 for a phone, 1920x1080 for a wide one.');
      if (!(await change(`New video: ${pos[0]}`))) return NO;
      const it = store.create(pos[0], who, ctx, m ? [Number(m[1]), Number(m[2])] : null);
      D.open(it);
      return { out: `Added “${store.summary(it).title}”: ${store.full(it)}\nPut its files in media/ (cp -c), write video.json (pyl video help has the format), then pyl video check "${store.summary(it).title}".`, code: 0 };
    }
    if (sub === 'files') {
      const it = find();
      if (!(await read())) return NO;
      const media = await store.mediaOf(it), said = store.saidOf(it, Object.keys(media));
      const l = Object.entries(media).sort(([a], [b]) => a.localeCompare(b)).map(([n, x]) => `  ${n}  ${x.error || [x.length ? clock(x.length) : '', x.w ? `${x.w} × ${x.h}` : '', x.length && !x.sound ? 'no sound' : x.sound && !x.picture ? 'sound' : '', said[n] ? 'words written down' : ''].filter(Boolean).join(', ')}`);
      return { out: `${store.full(it)}\n  video.json\n${l.join('\n') || '  media/  (empty)'}\n\nEdit video.json with any tool, then pyl video check "${store.summary(it).title}" (pyl video help has the format).`, code: 0 };
    }
    if (sub === 'check') {
      const it = find();
      if (!(await change('Changes made to a video'))) return NO;
      const r = await store.check(it, who, ctx, false, val('--say'));
      if (r.errors) return { out: `Not right yet; fix these and run pyl video check again:${lines(r.errors.slice(0, 30))}`, code: 1 };
      D.open(it);
      return { out: `OK: ${r.changed ? `v${r.version}` : `nothing changed since v${r.version}`}, ${clock(r.P.length)} long; clips: ${parts(r.P) || 'none'}.${r.notes.length ? `\nIs this meant?${lines(r.notes.slice(0, 15))}` : ''}${r.changed && r.P.length ? '\nLook at it with pyl video look.' : ''}`, code: 0 };
    }
    if (sub === 'look' || sub === 'shot') {
      const it = find();
      if (!(await read())) return NO;
      const every = val('--every') === undefined ? undefined : Number(val('--every'));
      if (every !== undefined && !(every >= 0.03)) throw bad('--every is seconds between pictures, like 5.');
      const file = val('--file');
      const r = await D.look(it, { times: pos.slice(1).map((t) => time(t, 'A moment')), every, from: time(val('--from'), '--from'), to: time(val('--to'), '--to'), file: file && (file.startsWith('media/') ? file : 'media/' + file) });
      return { out: `${r.times.length === 1 ? 'The picture' : `${r.times.length} pictures, left to right,`} at ${r.times.map((t) => clock(t)).join(', ')}: ${h.seeable(r.file, ctx)} (read that file to see ${r.times.length === 1 ? 'it' : 'them'})${r.more ? `\n${r.more} more didn't fit: go on with --from.` : ''}`, code: 0, file: r.file };
    }
    if (sub === 'words') {
      const it = find();
      if (!(await change('Write down what’s said in a video'))) return NO;
      const media = await store.mediaOf(it), all = Object.keys(media), had = store.saidOf(it, all), lang = val('--language') || '';
      if (lang && !/^[a-z]{2,3}$/.test(lang)) throw bad('--language is its short code: en, de, zh.');
      const want = pos.slice(1).map((n) => { const f = n.startsWith('media/') ? n : 'media/' + n; if (!media[f]) throw bad(`${f} isn't there. It has: ${all.join(', ') || 'nothing yet'}.`); if (!media[f].sound) throw bad(`${f} has no sound.`); return f; });
      // Without a name: what plays with its sound on, except music (a track that goes under the talk).
      const { P } = await store.read(it), used = [...new Set(P.tracks.filter((T) => (T.kind === 'sound' && T.under === undefined) || T.kind === 'picture').flatMap((T) => T.clips.filter((k) => k.level > 0).map((k) => k.file)))];
      const files = want.length ? want : used.length ? used : all.filter((f) => media[f].sound);
      if (!files.length) return { out: 'None of its files has sound.', code: 64 };
      const out = [], { lines: asLines } = require('../ui/pages/video-plan');
      for (const f of files) {
        if (!had[f] || store.oldWords(it, f) || rest.includes('--again') || lang) await D.hear(it, f, { language: lang });
        const w = store.saidOf(it, [f])[f] || [];
        out.push(`${f}, in ${path.relative(store.full(it), store.wordsFile(it, f))}:\n${asLines(w.map(([at, end, x]) => ({ at, end, w: x }))).map((l) => `  ${clock(l.at)}–${clock(l.end)}  ${l.text}`).join('\n') || '  (nothing is said)'}`);
      }
      const text = out.join('\n\n');
      if (text.length < 24000) return { out: text, code: 0 };
      const to = h.outPath(val('--out') || `${path.basename(files[0])} words.txt`, ctx);
      fs.writeFileSync(to, text);
      return { out: `${text.split('\n').length} lines, too long to print: ${to}`, code: 0, file: to };
    }
    if (sub === 'convert') {
      const it = find(), n = pos[1] || '';
      if (!n) throw bad('pyl video convert <video> <file>');
      if (!(await change('Convert a recording in a video'))) return NO;
      const f = await D.convert(it, n.startsWith('media/') ? n : 'media/' + n);
      return { out: `Converted: ${f}. Use that one in video.json.`, code: 0 };
    }
    if (sub === 'export') {
      const it = find(), height = val('--height') === undefined ? undefined : Number(val('--height'));
      if (height !== undefined && !(height >= 64 && height <= 4096)) throw bad('--height is in pixels, like 720.');
      if (!(await read())) return NO;
      const name = store.summary(it).title.replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'Video', to = h.outPath(val('--out') || pos[1] || `${name}.mp4`, ctx), p = /\.(mp4|srt)$/i.test(to) ? to : to + '.mp4';
      if (/\.srt$/i.test(p)) {
        const x = await store.get(it), text = x.P ? require('../ui/pages/video-plan').srt(x.P, x.said) : '';
        if (!text) return { out: 'Nothing said is written down yet: pyl video words does that.', code: 64 };
        fs.writeFileSync(p, text);
        return { out: `Its captions: ${p}`, code: 0, file: p };
      }
      const r = await D.make(it, p, { height }).catch((e) => { throw e.message === 'stopped' ? new Error('The user stopped the export.') : e; });
      return { out: `Exported ${p}: ${clock(r.length)}, ${r.w} × ${r.h}, ${r.fps} pictures a second, ${size(r.bytes)}.${r.peak > 1 ? `\nIts sound goes over the top (${r.peak} where 1 is the most) and will crackle: lower a "level".` : ''}`, code: 0, file: p };
    }
    if (sub === 'versions') {
      const it = find();
      if (!(await read())) return NO;
      return { out: store.log(it).slice().reverse().map((v) => `v${v.v}  ${v.what ? v.what + ' · ' : ''}${clock(v.length)}, ${v.by}, ${ago(v.at)}`).join('\n') || 'None yet: pyl video check makes one.', code: 0 };
    }
    if (sub === 'restore') {
      const it = find(), v = Number(String(pos[1] || '').replace(/^v/, ''));
      if (!Number.isInteger(v) || v < 1) throw bad('pyl video restore <video> <version>');
      if (!(await change(`Put version ${v} back`))) return NO;
      const r = await store.restore(it, v, who, ctx);
      return { out: `Version ${v} is back, as v${r.version}.`, code: 0 };
    }
    if (sub === 'open' || sub === 'show') {
      const it = find();
      if (!(await read())) return NO;
      const asked = rest.includes('--asked') && !!ctx.task;
      if (asked && D.open(it, true)) return { out: D.inFront() ? `${store.summary(it).title} is open in front of the user, beside the conversation.` : `${store.summary(it).title} is open, but the user isn’t in this conversation now: a dot on the panel’s button shows it.`, code: 0 };
      return D.open(it) ? { out: `${store.summary(it).title} is open ${ctx.task ? 'beside the task, not in front: a dot on the panel’s button shows it (--asked when the user asked you to open it)' : 'in Pylon'}.`, code: 0 } : { out: 'It couldn’t be shown in Pylon. It’s saved; the user finds it in Videos.', code: 1 };
    }
    if (sub === 'delete') {
      const it = find(), d = store.summary(it);
      if (!(await h.allowed(D.conn, 'danger', who, { ask: `Delete the video “${d.title}”?`, what: 'It goes to Videos’ trash, with its files.', yes: 'Delete', no: 'Don’t delete' }, ctx))) return NO;
      store.remove(it, who);
      return { out: `Deleted ${d.title}. It’s in ${path.join(store.dir, '.trash')}.`, code: 0 };
    }
    return { out: USAGE, code: 64 };
  } catch (e) { return { out: e.message, code: e.code && Number.isInteger(e.code) ? e.code : 1 }; }
}
module.exports = { run, HELP, USAGE };

'use strict';
// A video's file (video.json, docs/VIDEO.md) worked out: when each thing is on, in the video's own
// time, and what's wrong with it. The one reading of the format: the check, the page, the pictures an
// agent looks at and the export all use this. Plain JavaScript, for Pylon (require) and its pages.
const VideoPlan = (() => {
  const KINDS = ['picture', 'words', 'zoom', 'sound'];
  const STYLES = ['caption', 'title', 'number', 'chapter'], LOOKS = ['bold', 'plain', 'label'], ALIGN = ['left', 'center', 'right'];
  const IMAGE = /\.(png|jpe?g|webp|gif|avif)$/i;
  const SIZE = { min: 64, max: 4096 };
  const isNum = (v) => typeof v === 'number' && isFinite(v);
  const isMap = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
  const round = (n) => Math.round(n * 1000) / 1000;
  // 75.4 → "1:15.4"; whole: "1:15".
  function clock(t, whole) {
    const ds = whole ? Math.floor(t + 1e-6) * 10 : Math.round(t * 10), s = Math.floor(ds / 10);
    const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, two = (n) => String(n).padStart(2, '0');
    return `${h ? `${h}:${two(m)}` : m}:${two(s % 60)}${whole ? '' : '.' + (ds % 10)}`;
  }
  // "1:15.4", "75.4" or 75.4 → seconds; NaN when it isn't one.
  function secs(v) {
    if (isNum(v)) return v;
    const m = /^(?:(?:(\d+):)?(\d+):)?(\d+(?:\.\d+)?)$/.exec(String(v).trim());
    return m ? Number(m[1] || 0) * 3600 + Number(m[2] || 0) * 60 + Number(m[3]) : NaN;
  }
  // Between two words: a space, but not in Chinese, Japanese or Thai, which are written without.
  const RUN = '\\p{Script=Han}\\p{Script=Hiragana}\\p{Script=Katakana}\\p{Script=Thai}\\u3000-\\u303f\\u30fc\\uff00-\\uff65', RUNS = new RegExp(`[${RUN}]$`, 'u'), RUNSON = new RegExp(`^[${RUN}]`, 'u'), WIDE = /[\u1100-\u115f\u2e80-\ua4cf\uac00-\ud7a3\uf900-\ufaff\ufe30-\ufe4f\uff00-\uff60]/g;
  const gap = (a, b) => (RUNS.test(a) && RUNSON.test(b) ? '' : ' ');
  // How much room words take, in letters: a Chinese one takes two.
  const room = (s) => s.length + (s.match(WIDE) || []).length;
  const STOP = /[.!?…。！？]["”’)」』]?$/, PAUSE = /[,;:，、；：]$/;
  const FIELDS = {
    video: ['title', 'size', 'fps', 'back', 'tracks', 'chapters', 'about'],
    picture: ['id', 'kind', 'name', 'level', 'clips'],
    sound: ['id', 'kind', 'name', 'level', 'under', 'clips'],
    words: ['id', 'kind', 'name', 'style', 'look', 'said', 'fix', 'color', 'accent', 'back', 'align', 'size', 'x', 'y', 'clips'],
    zoom: ['id', 'kind', 'name', 'of', 'clips'],
    'picture clip': ['id', 'file', 'color', 'from', 'to', 'at', 'speed', 'zoom', 'x', 'y', 'fit', 'box', 'round', 'mix', 'fade', 'level', 'about'],
    'sound clip': ['id', 'file', 'from', 'to', 'at', 'on', 'level', 'fade', 'about'],
    'words clip': ['id', 'text', 'style', 'look', 'at', 'to', 'on', 'x', 'y', 'align', 'color', 'accent', 'back', 'size', 'about'],
    'zoom clip': ['id', 'at', 'to', 'on', 'x', 'y', 'by', 'about'],
  };

  // m: the file. media: file → { length, w, h, sound, picture, error } (what each file is; one not in
  // it isn't there). said: file → [[from, to, word], …].
  // → { errors, notes, title, size, fps, back, length, tracks: [{ id, kind, name, clips }], chapters }
  // Every clip has at and end in the video's time.
  function plan(m, media, said) {
    const errors = [], notes = [], err = (s) => { errors.push(s); };
    media = media || {}; said = said || {};
    const out = { errors, notes, title: '', size: [1920, 1080], fps: 30, back: '#000000', length: 0, tracks: [], chapters: [], fix: {} };
    if (!isMap(m)) { err('video.json is one JSON object: {"title": …, "size": [1080, 1920], "fps": 30, "tracks": […]}.'); return out; }
    const extra = (o, what, label) => { for (const k of Object.keys(o)) if (!FIELDS[what].includes(k)) err(`${label}: "${k}" isn't a field of a ${what}. Its fields: ${FIELDS[what].join(', ')}.`); };
    const within = (o, k, lo, hi, label, why) => { if (o[k] === undefined) return; if (!isNum(o[k]) || o[k] < lo || o[k] > hi) err(`${label}: "${k}" is a number from ${lo} to ${hi}${why ? ` (${why})` : ''}.`); };
    const color = (o, k, label) => { if (o[k] !== undefined && !/^#[0-9a-f]{6}([0-9a-f]{2})?$/i.test(String(o[k]))) err(`${label}: "${k}" is a color like "#1F2024".`); };
    const looks = (o, label) => {
      for (const [k, l] of [['style', STYLES], ['look', LOOKS], ['align', ALIGN]]) if (o[k] !== undefined && !l.includes(o[k])) err(`${label}: "${k}" is ${l.join(', ')}.`);
      for (const k of ['color', 'accent', 'back']) color(o, k, label);
    };
    extra(m, 'video', 'The video');
    if (typeof m.title !== 'string' || !m.title.trim()) err('Give the video a "title".');
    out.title = String(m.title || '').trim();
    if (!Array.isArray(m.size) || m.size.length !== 2 || !m.size.every((n) => Number.isInteger(n) && n % 2 === 0 && n >= SIZE.min && n <= SIZE.max)) err(`"size" is [width, height] in pixels, even numbers from ${SIZE.min} to ${SIZE.max}: [1080, 1920] for a phone, [1920, 1080] for a wide one.`);
    else out.size = m.size.slice();
    if (m.fps !== undefined && !(isNum(m.fps) && m.fps >= 10 && m.fps <= 60)) err('"fps" is a number from 10 to 60 (30 when left out).');
    else if (m.fps) out.fps = m.fps;
    if (m.back !== undefined && !/^#[0-9a-f]{6}$/i.test(String(m.back))) err('The video: "back" is a color like "#1F2024", not a see-through one.'); else if (m.back) out.back = String(m.back);
    if (!Array.isArray(m.tracks)) { err('"tracks" is a list: [{"id": "picture", "kind": "picture", "clips": […]}, …].'); return out; }

    const ids = new Set(), byClip = new Map();
    const idOf = (o, label, fallback) => {
      const id = o.id === undefined ? fallback : o.id;
      if (typeof id !== 'string' || !/^[A-Za-z0-9][\w-]*$/.test(id)) { err(`${label}: "id" is letters, digits, - and _.`); return fallback; }
      if (ids.has(id)) err(`${label}: the id "${id}" is used twice.`);
      ids.add(id);
      return id;
    };
    // A file it uses: there, and of the right kind.
    const fileOf = (c, need, label) => {
      if (typeof c.file !== 'string' || !/^media\/[^/]/.test(c.file) || c.file.split('/').includes('..')) { err(`${label}: "file" is a file in the video's media folder, like "media/intro.mp4".`); return null; }
      const x = media[c.file];
      if (!x) { err(`${label}: ${c.file} isn't there.`); return null; }
      if (x.error) { err(`${label}: ${c.file} ${x.error}`); return null; }
      if (need === 'picture' && !x.picture) { err(`${label}: ${c.file} has no picture.`); return null; }
      if (need === 'sound' && !x.sound) { err(`${label}: ${c.file} has no sound.`); return null; }
      return x;
    };
    const fades = (c, label) => { if (c.fade !== undefined && !(Array.isArray(c.fade) && c.fade.length === 2 && c.fade.every((n) => isNum(n) && n >= 0 && n <= 30))) err(`${label}: "fade" is [seconds in, seconds out].`); };
    // from and to in the file, or false.
    const partOf = (c, x, label) => {
      const from = c.from === undefined ? 0 : secs(c.from), still = c.color !== undefined || IMAGE.test(c.file || '');
      const to = c.to === undefined ? (still ? NaN : x ? x.length : NaN) : secs(c.to);
      if (still && c.to === undefined) { err(`${label}: say how long it shows: "to": 3 (seconds).`); return false; }
      if (!(from >= 0) || !(to > from)) { err(`${label}: "from" and "to" are seconds in the file (or "1:02.5"), "to" after "from".`); return false; }
      if (!still && x && to > x.length + 0.05) { err(`${label}: "to" is ${round(to)}, and ${c.file} is ${round(x.length)} s long.`); return false; }
      return { from, to: still || !x ? to : Math.min(to, x.length) };
    };

    const list = [];
    m.tracks.forEach((t, i) => {
      const label = `tracks[${i}]${t && t.id ? ` (${t.id})` : ''}`;
      if (!isMap(t)) { err(`${label} is one track: {"id": …, "kind": …, "clips": […]}.`); return; }
      if (!KINDS.includes(t.kind)) { err(`${label}: "kind" is ${KINDS.join(', ')}.`); return; }
      extra(t, t.kind, label);
      const T = { id: idOf(t, label, `${t.kind}${i}`), kind: t.kind, name: String(t.name || ''), raw: t, label, clips: [] };
      within(t, 'level', 0, 4, label, '1 is as recorded, 0 is silent');
      if (t.kind === 'words') {
        looks(t, label); within(t, 'size', 0.2, 5, label, '1 is the style\'s own'); within(t, 'x', 0, 1, label, '0 is the left, 1 the right'); within(t, 'y', 0, 1, label, '0 is the top, 1 the bottom');
        T.style = STYLES.includes(t.style) ? t.style : 'caption';
        if (t.fix !== undefined && !(isMap(t.fix) && Object.values(t.fix).every((v) => typeof v === 'string'))) err(`${label}: "fix" is {"what was heard": "what to write"}.`);
      }
      if (t.clips !== undefined && !Array.isArray(t.clips)) { err(`${label}: "clips" is a list.`); return; }
      if (t.clips === undefined && t.said === undefined) { err(`${label}: it has no "clips".`); return; }
      list.push(T);
    });

    /* Pictures first: they make the video's length, and "on" goes by them. */
    for (const T of list.filter((x) => x.kind === 'picture')) {
      let next = 0;
      (T.raw.clips || []).forEach((c, i) => {
        const label = `${T.id}, clip ${i + 1}${c && c.id ? ` (${c.id})` : ''}`;
        if (!isMap(c)) { err(`${label} is one clip: {"file": "media/…", "from": 0, "to": 3}.`); return; }
        extra(c, 'picture clip', label);
        const id = idOf(c, label, `${T.id}-${i + 1}`);
        let x = null;
        if (c.color !== undefined) { color(c, 'color', label); if (c.file !== undefined) err(`${label}: it has a "file" or a "color", not both.`); }
        else if (!(x = fileOf(c, 'picture', label))) return;
        const p = partOf(c, x, label);
        if (!p) return;
        within(c, 'speed', 0.1, 20, label, '2 is twice as fast'); within(c, 'x', 0, 1, label, '0 keeps the left, 1 the right'); within(c, 'y', 0, 1, label, '0 keeps the top, 1 the bottom');
        within(c, 'level', 0, 4, label, '1 is as recorded, 0 is silent'); within(c, 'mix', 0, 10, label, 'seconds it blends with the one before'); within(c, 'round', 0, 400, label, 'pixels'); fades(c, label);
        if (c.zoom !== undefined && !(Array.isArray(c.zoom) && c.zoom.length === 2 && c.zoom.every((n) => isNum(n) && n >= 1 && n <= 10))) err(`${label}: "zoom" is [at its start, at its end], like [1, 1.1].`);
        if (c.fit !== undefined && !['fill', 'whole'].includes(c.fit)) err(`${label}: "fit" is "fill" (cut to fill the picture) or "whole" (all of it, with "back" around it).`);
        if (c.box !== undefined && !(Array.isArray(c.box) && c.box.length === 4 && c.box.every((n) => isNum(n) && n >= -1 && n <= 2) && c.box[2] > 0 && c.box[3] > 0)) err(`${label}: "box" is [x, y, width, height] as parts of the picture: [0.7, 0.7, 0.25, 0.25] is a small one at the bottom right.`);
        const speed = isNum(c.speed) && c.speed > 0 ? c.speed : 1, len = (p.to - p.from) / speed, prev = T.clips[T.clips.length - 1];
        let at = c.at === undefined ? next - (prev && isNum(c.mix) ? c.mix : 0) : secs(c.at);
        if (!(at >= 0)) { err(`${label}: "at" is seconds into the video (left out: right after the clip before).`); at = next; }
        if (c.mix && prev && c.mix > Math.min(len, prev.end - prev.at) + 1e-6) err(`${label}: "mix" is longer than the clip, or the one before it.`);
        if (prev && at < prev.end - 1e-3 && !(c.mix && at >= prev.end - c.mix - 1e-3)) err(`${label}: it starts at ${round(at)}, while the clip before runs to ${round(prev.end)}. Leave "at" out, or put it on another picture track.`);
        const level = speed !== 1 || c.color !== undefined ? 0 : (isNum(c.level) ? c.level : 1) * (isNum(T.raw.level) ? T.raw.level : 1);
        const k = { id, i, file: c.file || '', color: c.color || '', from: p.from, to: p.to, at: round(at), end: round(at + len), speed, zoom: Array.isArray(c.zoom) ? c.zoom : null, x: isNum(c.x) ? c.x : 0.5, y: isNum(c.y) ? c.y : 0.5,
          fit: c.fit || 'fill', box: Array.isArray(c.box) ? c.box : null, round: c.round || 0, mix: prev && c.mix ? c.mix : 0, fade: Array.isArray(c.fade) ? c.fade : [0, 0], still: !!c.color || IMAGE.test(c.file || ''), level: x && x.sound ? level : 0 };
        next = k.end; byClip.set(id, k); T.clips.push(k);
        out.length = Math.max(out.length, k.end);
      });
    }
    // Times said in a clip's file ("on": a clip's id, or a file), as they are in the video: a list, as a cut may
    // leave them in two places, or none.
    const onAir = (on, from, to) => {
      const src = byClip.has(on) ? [byClip.get(on)] : [...byClip.values()].filter((k) => k.file === on);
      return src.filter((k) => Math.min(to, k.to) - Math.max(from, k.from) > 0.02).map((k) => ({ at: k.at + (Math.max(from, k.from) - k.from) / k.speed, end: k.at + (Math.min(to, k.to) - k.from) / k.speed })).map((p) => ({ at: round(p.at), end: round(p.end) }));
    };
    const place = (c, label, len) => {
      if (c.on !== undefined) {
        if (!byClip.has(c.on) && ![...byClip.values()].some((k) => k.file === c.on)) { err(`${label}: "on" is the id of a picture clip, or a file one shows; "${c.on}" is neither.`); return []; }
      }
      const at = c.at === undefined ? NaN : secs(c.at);
      if (!(at >= 0)) { err(`${label}: "at" is when it comes on, in seconds${c.on === undefined ? ' into the video' : ` in ${c.on}`} (or "1:02.5").`); return []; }
      const to = len === undefined ? (c.to === undefined ? NaN : secs(c.to)) : at + len;
      if (!(to > at)) { err(`${label}: "to" is when it goes, after "at".`); return []; }
      if (c.on === undefined) return [{ at: round(at), end: round(to) }];
      const p = len === undefined ? onAir(c.on, at, to) : onAir(c.on, at, at + 0.05).slice(0, 1).map((x) => ({ at: x.at, end: round(x.at + len) }));
      if (!p.length) notes.push(`${label}: not in the video, as that part of ${c.on} is cut out.`);
      return p;
    };

    for (const T of list.filter((x) => x.kind === 'sound')) {
      let next = 0;
      within(T.raw, 'under', 0, 1, T.label, 'its level while someone talks on another track');
      (T.raw.clips || []).forEach((c, i) => {
        const label = `${T.id}, clip ${i + 1}${c && c.id ? ` (${c.id})` : ''}`;
        if (!isMap(c)) { err(`${label} is one clip: {"file": "media/…", "at": 0}.`); return; }
        extra(c, 'sound clip', label);
        const id = idOf(c, label, `${T.id}-${i + 1}`), x = fileOf(c, 'sound', label), p = x && partOf(c, x, label);
        if (!p) return;
        within(c, 'level', 0, 4, label, '1 is as recorded, 0 is silent'); fades(c, label);
        const len = p.to - p.from;
        const w = c.at === undefined && c.on === undefined ? [{ at: round(next), end: round(next + len) }] : place(c, label, len);
        for (const q of w) { T.clips.push({ id, i, file: c.file, from: p.from, to: p.to, at: q.at, end: q.end, speed: 1, level: (isNum(c.level) ? c.level : 1) * (isNum(T.raw.level) ? T.raw.level : 1), fade: Array.isArray(c.fade) ? c.fade : [0, 0] }); next = q.end; }
      });
      if (T.raw.under !== undefined && isNum(T.raw.under)) T.under = T.raw.under;
    }
    const pics = list.filter((x) => x.kind === 'picture'), sounds = list.filter((x) => x.kind === 'sound');
    // No picture: it's as long as what's heard.
    if (!out.length) out.length = Math.max(0, ...sounds.flatMap((t) => t.clips.map((k) => k.end)));
    if (!out.length && !errors.length && list.length) notes.push('Nothing is in it yet: no picture and no sound.');

    for (const T of list.filter((x) => x.kind === 'zoom')) {
      const of = T.raw.of === undefined ? (pics[0] || {}).id : T.raw.of;
      if (!pics.some((t) => t.id === of)) err(`${T.label}: "of" is the id of a picture track.`);
      T.of = of;
      (T.raw.clips || []).forEach((c, i) => {
        const label = `${T.id}, zoom ${i + 1}${c && c.id ? ` (${c.id})` : ''}`;
        if (!isMap(c)) { err(`${label} is one zoom: {"at": 2, "to": 5, "x": 0.3, "y": 0.6, "by": 2}.`); return; }
        extra(c, 'zoom clip', label);
        const id = idOf(c, label, `${T.id}-${i + 1}`);
        if (c.by === undefined || c.x === undefined || c.y === undefined) { err(`${label}: "x" and "y" say where (0 to 1, from the top left), "by" how much (2 is twice as big).`); return; }
        within(c, 'by', 1, 8, label); within(c, 'x', 0, 1, label); within(c, 'y', 0, 1, label);
        for (const q of place(c, label)) T.clips.push({ id, i, at: q.at, end: q.end, x: c.x, y: c.y, by: c.by });
      });
      T.clips.sort((a, b) => a.at - b.at);
      // One that a cut went through, the parts side by side now: one zoom.
      T.clips = T.clips.reduce((l, k) => { const p = l[l.length - 1]; if (p && p.i === k.i && k.at <= p.end + 0.05) p.end = Math.max(p.end, k.end); else l.push(k); return l; }, []);
      T.clips.forEach((k, i) => { const n = T.clips[i + 1]; if (n && n.at < k.end - 1e-3) err(`${T.id}: the zooms at ${clock(k.at)} and ${clock(n.at)} overlap.`); });
    }

    for (const T of list.filter((x) => x.kind === 'words')) {
      const r = T.raw, base = { style: T.style, look: r.look || (out.size[1] > out.size[0] ? 'bold' : 'plain'), align: r.align || '', back: r.back || '', color: r.color || '', accent: r.accent || '', size: r.size || 1, x: isNum(r.x) ? r.x : null, y: isNum(r.y) ? r.y : null };
      if (r.said !== undefined) {
        if (isMap(r.fix)) Object.assign(out.fix, r.fix);
        const src = list.find((x) => x.id === r.said && (x.kind === 'sound' || x.kind === 'picture'));
        if (!src) err(`${T.label}: "said" is the id of the sound or picture track whose words to show.`);
        else {
          const files = [...new Set(src.clips.filter((k) => k.level > 0).map((k) => k.file).filter(Boolean))], none = files.filter((f) => !said[f]);
          if (none.length) err(`${T.label}: what's said in ${none.join(', ')} isn't written down yet: pyl video words writes it.`);
          for (const c of captions(heard(src.clips, said, r.fix), out.size)) T.clips.push(Object.assign({ id: `${T.id}-${T.clips.length + 1}`, i: -1 }, base, c));
        }
      }
      (r.clips || []).forEach((c, i) => {
        const label = `${T.id}, clip ${i + 1}${c && c.id ? ` (${c.id})` : ''}`;
        if (!isMap(c)) { err(`${label} is one text: {"at": 1, "to": 3, "text": "…"}.`); return; }
        extra(c, 'words clip', label);
        const id = idOf(c, label, `${T.id}-c${i + 1}`);
        if (typeof c.text !== 'string' || !c.text.trim()) { err(`${label}: it has no "text".`); return; }
        looks(c, label); within(c, 'size', 0.2, 5, label); within(c, 'x', 0, 1, label); within(c, 'y', 0, 1, label);
        for (const q of place(c, label)) T.clips.push({ id, i, text: c.text, at: q.at, end: q.end, style: c.style || base.style, look: c.look || base.look, align: c.align || base.align, back: c.back || base.back, color: c.color || base.color, accent: c.accent || base.accent, size: c.size || base.size, x: isNum(c.x) ? c.x : base.x, y: isNum(c.y) ? c.y : base.y });
      });
      T.clips.sort((a, b) => a.at - b.at);
    }

    (Array.isArray(m.chapters) ? m.chapters : m.chapters === undefined ? [] : (err('"chapters" is a list: [{"at": 0, "title": "Intro"}, …].'), [])).forEach((c, i) => {
      const label = `chapters[${i}]`;
      if (!isMap(c) || typeof c.title !== 'string' || !c.title.trim()) { err(`${label} is {"at": 0, "title": "Intro"}; "on" a clip or file as in the tracks.`); return; }
      const p = place(Object.assign({}, c, { to: undefined }), label, 0.1)[0];
      if (p) out.chapters.push({ at: p.at, title: c.title.trim() });
    });
    out.chapters.sort((a, b) => a.at - b.at);

    // What's likely not meant, though it plays.
    const end = out.length;
    for (const T of list) for (const k of T.clips) if (end && k.at >= end - 0.02) notes.push(`${T.id}: ${k.text ? `“${k.text.slice(0, 40)}”` : k.id} starts at ${clock(k.at)}, after the end (${clock(end)}).`);
    if (pics.length) {
      const on = pics.flatMap((t) => t.clips).map((k) => [k.at, k.end]).sort((a, b) => a[0] - b[0]);
      let to = 0;
      for (const [a, b] of on) { if (a > to + 1 / out.fps) notes.push(`No picture from ${clock(to)} to ${clock(a)}: "back" shows.`); to = Math.max(to, b); }
    }
    const own = pics.flatMap((t) => t.clips).filter((k) => k.level > 0), voices = sounds.flatMap((t) => t.clips);
    if (own.length && voices.length) notes.push(`${own.length} picture clip${own.length === 1 ? ' plays its' : 's play their'} own sound too. "level": 0 on the clip, or its track, silences it.`);
    if (end && !own.length && !voices.length) notes.push('It has no sound.');
    out.tracks = list.map((T) => { const x = Object.assign({}, T); delete x.raw; delete x.label; return x; });
    return out;
  }

  // The words heard in these clips, in the video's time: [{ at, end, w }].
  function heard(clips, said, fix) {
    const out = [], change = new Map(Object.entries(fix || {}).map(([a, b]) => [a.toLowerCase(), b]));
    for (const k of clips) if (k.level > 0) for (const [a, b, w] of said[k.file] || []) {
      const mid = (a + b) / 2;
      if (mid < k.from || mid >= k.to) continue;
      const bare = w.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, ''), to = change.get(bare.toLowerCase());
      out.push({ at: round(k.at + Math.max(0, a - k.from) / k.speed), end: round(k.at + (Math.min(b, k.to) - k.from) / k.speed), w: to === undefined ? w : w.replace(bare, () => to) });
    }
    return out.sort((x, y) => x.at - y.at).filter((x) => x.w.trim());
  }
  // Words as captions: few at a time in a tall video, more in a wide one, broken where the talking is.
  function captions(words, size) {
    const most = size[1] > size[0] ? 22 : 42, out = [];
    let cur = null;
    const close = () => { if (cur) out.push(cur); cur = null; };
    for (const w of words) {
      if (cur && (w.at - cur.end > 0.6 || room(cur.text + gap(cur.text, w.w) + w.w) > most)) close();
      if (!cur) cur = { at: w.at, end: w.end, text: w.w, words: [w] };
      else { cur.text += gap(cur.text, w.w) + w.w; cur.end = w.end; cur.words.push(w); }
      if (STOP.test(w.w) || (PAUSE.test(w.w) && room(cur.text) > most * 0.55)) close();
    }
    close();
    // Each stays a moment, or until the next one.
    out.forEach((c, i) => { const n = out[i + 1]; c.end = round(n && n.at - c.end < 0.6 ? n.at : c.end + 0.35); });
    return out;
  }
  // Words as lines to read: a sentence, or what's said before a pause.
  function lines(words) {
    const out = [];
    let cur = null;
    for (const w of words) {
      if (cur && (w.at - cur.end > 1.2 || (STOP.test(cur.text) && (room(cur.text) > 24 || w.at - cur.end > 0.35)) || room(cur.text) > 160)) { out.push(cur); cur = null; }
      if (!cur) cur = { at: w.at, end: w.end, text: w.w };
      else { cur.text += gap(cur.text, w.w) + w.w; cur.end = w.end; }
    }
    if (cur) out.push(cur);
    return out;
  }
  // What's said and written, for the page's right column: [{ kind: 'chapter'|'said'|'words'|'cut', at,
  // end, text, track }]; a cut one has no at in the video: where it was in the file is from.
  function script(P, said) {
    const rows = P.chapters.map((c) => ({ kind: 'chapter', at: c.at, end: c.at, text: c.title }));
    let spoken = false;
    for (const T of P.tracks) {
      if (T.kind !== 'sound' && T.kind !== 'picture') continue;
      const clips = T.clips.filter((k) => k.level > 0 && said[k.file]);
      if (!clips.length) continue;
      const own = [];
      for (const k of clips) for (const l of lines(heard([k], said, P.fix))) { own.push({ kind: 'said', at: l.at, end: l.end, text: l.text, track: T.id, clip: k.id }); spoken = true; }
      // What was cut from between two parts of one recording, where it was.
      clips.forEach((k, i) => {
        const n = clips[i + 1];
        if (!n || n.file !== k.file || n.from - k.to < 0.3) return;
        for (const l of lines((said[k.file] || []).filter(([a, b]) => (a + b) / 2 >= k.to && (a + b) / 2 < n.from).map(([a, b, w]) => ({ at: a, end: b, w })))) own.push({ kind: 'cut', at: n.at, from: l.at, end: n.at, text: l.text, track: T.id });
      });
      rows.push(...own);
    }
    if (!spoken) for (const T of P.tracks) if (T.kind === 'words') for (const k of T.clips) rows.push({ kind: 'words', at: k.at, end: k.end, text: k.text, track: T.id, clip: k.id });
    const rank = { chapter: 0, cut: 1, words: 2, said: 3 };
    return rows.map((r, i) => [r, i]).sort(([a, i], [b, j]) => a.at - b.at || rank[a.kind] - rank[b.kind] || i - j).map(([r]) => r);
  }
  // What's said, as a file of captions (SRT), in the video's time: its captions; else those written by hand, when they
  // go with most of the talking (a label that stays on isn't one); else what's heard.
  function srt(P, said) {
    const words = P.tracks.filter((T) => T.kind === 'words').flatMap((T) => T.clips), long = (l) => l.reduce((n, k) => n + k.end - k.at, 0);
    const shown = words.filter((k) => k.words), written = words.filter((k) => k.style === 'caption' && k.end - k.at <= 8);
    const spoken = P.tracks.filter((T) => (T.kind === 'sound' && !(T.under < 1)) || T.kind === 'picture').flatMap((T) => captions(heard(T.clips, said, P.fix), [16, 9]));
    const l = shown.length ? shown : long(written) > long(spoken) / 2 ? written : spoken;
    const at = (t) => { const ms = Math.round(t * 1000), p = (n, w) => String(n).padStart(w, '0'); return `${p(Math.floor(ms / 3600000), 2)}:${p(Math.floor(ms / 60000) % 60, 2)}:${p(Math.floor(ms / 1000) % 60, 2)},${p(ms % 1000, 3)}`; };
    return l.slice().sort((a, b) => a.at - b.at).map((k, i) => `${i + 1}\n${at(k.at)} --> ${at(k.end)}\n${k.text.trim().replace(/\s*\n\s*/g, '\n')}\n`).join('\n');
  }
  return { plan, heard, captions, srt, lines, script, clock, secs, gap, KINDS, STYLES, LOOKS, IMAGE };
})();
if (typeof module !== 'undefined') module.exports = VideoPlan;

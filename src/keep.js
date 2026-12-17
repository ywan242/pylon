'use strict';
// Pylon's own files (connections, tasks, settings, the calendar…), written and read so one can't be
// lost: a write goes to a file beside it and takes its place only once whole, so a crash or a full
// disk midway leaves the old one; and a file that can't be read is set aside (<name>.damaged-<when>),
// never written over with an empty one.
const fs = require('fs');
const path = require('path');

function write(file, data, opts) {
  const tmp = path.join(path.dirname(file), `.${path.basename(file)}.tmp`);
  try {
    fs.writeFileSync(tmp, data, opts);
    fs.renameSync(tmp, file);
  } catch (e) { try { fs.unlinkSync(tmp); } catch (x) { /* none */ } throw e; }
}
const writeJson = (file, value, opts) => write(file, JSON.stringify(value, null, 2), opts);
// ok: what it has to be (a list, say); anything else counts as damaged too.
function readJson(file, fallback, ok) {
  let text;
  try { text = fs.readFileSync(file, 'utf8'); } catch (e) {
    if (e.code !== 'ENOENT') console.error(`Couldn't read ${file}:`, e.message);
    return fallback;
  }
  try {
    const v = JSON.parse(text);
    if (ok && !ok(v)) throw new Error('not what it should hold');
    return v;
  } catch (e) {
    const aside = `${file}.damaged-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}`;
    try { fs.copyFileSync(file, aside); } catch (x) { /* as it is */ }
    console.error(`${file} couldn't be read (${e.message.split('\n')[0]}): set aside as ${path.basename(aside)}.`);
    return fallback;
  }
}
const isList = Array.isArray;
const isMap = (v) => !!v && typeof v === 'object' && !Array.isArray(v);

// A folder watched for changes. A watch can fail later on (its folder gone, too many files open):
// said in the log and stopped, never an error that closes Pylon. Pages read the folder when opened.
function watch(dir, opts, fn) {
  const w = fs.watch(dir, opts, fn);
  w.on('error', (e) => { console.error('Watching stopped:', dir, e.message); try { w.close(); } catch (err) { /* closed */ } });
  return w;
}

module.exports = { watch, write, writeJson, readJson, isList, isMap };

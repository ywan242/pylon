'use strict';
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const KEEP = require('./keep');
const os = require('os');
const { file } = require('./ground');
// Handed in (main.js, give):
//   ground: THUMBS taskName
//   main: pylon workspaces conns
//   workspaces-main: sourcesShut
let THUMBS, pylon, taskName, workspaces, sourcesShut, conns;
function take(o) {
  ({ THUMBS = THUMBS, pylon = pylon, taskName = taskName, workspaces = workspaces, sourcesShut = sourcesShut, conns = conns } = o);
}

// Files the person attaches to a task's message: copied (so the originals can go anywhere) to a
// folder of Pylon's while the message is written, then moved into the task's folder, Attached/,
// where its agent can read them (Pylon's own data is closed to it). The agent gets their paths.
const ATT_DIR = file('attachments');
const ATT_MAX = 50 * 1024 * 1024;
const IMG_EXT = /\.(png|jpe?g|gif|webp|heic|bmp|tiff?)$/i;
const attachSave = async (a) => attachInfo(attachPut(a));
function attachPut(a) {
  const src = a && a.path ? String(a.path) : '';
  let name = String((a && a.name) || (src ? path.basename(src) : '') || 'file').replace(/[\\/:*?"<>|\x00-\x1f]+/g, ' ').trim() || 'file';
  if (name.length > 120) { const ext = path.extname(name).slice(0, 12); name = name.slice(0, 120 - ext.length) + ext; } // cut, but still the kind of file it is
  if (!path.extname(name) && a && /^image\/(png|jpeg|gif|webp)$/.test(a.type || '')) name += '.' + a.type.split('/')[1].replace('jpeg', 'jpg');
  let size;
  if (src) {
    const st = fs.statSync(src);
    if (!st.isFile()) throw new Error(`${name} is a folder. Attach files.`);
    size = st.size;
  } else size = a && a.data ? a.data.byteLength : 0;
  if (size > ATT_MAX) throw new Error(`${name} is over 50 MB.`);
  const dir = path.join(ATT_DIR, Date.now().toString(36) + crypto.randomBytes(3).toString('hex'));
  fs.mkdirSync(dir, { recursive: true });
  const to = path.join(dir, name);
  if (src) fs.copyFileSync(src, to); else fs.writeFileSync(to, Buffer.from(a.data));
  return to;
}
const staged = (f) => { const x = path.resolve(String(f || '')); return x.startsWith(path.resolve(ATT_DIR) + path.sep) && fs.existsSync(x) ? x : ''; };
// In a task's folder (Tasks/<id>) or an agent's (Agents/<its name>).
const ATTACHED = new RegExp(`\\${path.sep}(?:Tasks\\${path.sep}t[0-9a-f]+|Agents\\${path.sep}[^\\${path.sep}]+)\\${path.sep}Attached\\${path.sep}[^\\${path.sep}]+$`);
const inAtt = (f) => { const x = path.resolve(String(f || '')); return staged(x) || (ATTACHED.test(x) && fs.existsSync(x) ? x : ''); };
const DRAFTS = require('./drafts').open(file('drafts.json'));
async function attachInfo(f) {
  const image = IMG_EXT.test(f);
  return { path: f, name: path.basename(f), size: fs.statSync(f).size, image, thumb: image ? await attachThumb(f) : '' };
}
const attachThumb = async (f, side, keep) => ((await THUMBS.get(f, side || 240, keep)) || {}).src || '';
// Where a task's attached files go: <its folder>/Attached. Its agent can write in that folder, so a
// link put there (or in its place) must not lead Pylon to write where the agent may not: below the
// workspace's folder nothing is a link, and that folder, if the user made it one, isn't in a closed place.
function attachedDir(task) {
  const dir = pylon.taskDir(task.id), ws = path.dirname(path.dirname(dir)), root = KEEP.real(ws), to = path.join(dir, 'Attached');
  const no = () => { throw new Error(`${taskName(task)}'s folder for attached files leads somewhere else (it's a link), so nothing was put there. Remove the link: ${to.replace(os.homedir(), '~')}`); };
  const is = (p, want) => KEEP.within(KEEP.real(p), want) && KEEP.within(want, KEEP.real(p));
  if (!is(dir, path.join(root, path.relative(ws, dir)))) no();
  if (!is(ws, path.join(KEEP.real(path.dirname(ws)), path.basename(ws)))) {
    pylon.mayTouch(root, true);
    const others = workspaces.folders().filter((d) => d !== ws);
    if (sourcesShut(null).concat(others).some((d) => KEEP.within(root, KEEP.real(d)))) no();
  }
  let st = null;
  try { st = fs.lstatSync(to); } catch (e) { /* not made yet */ }
  if (st && !st.isDirectory()) no(); // a link, or a file by that name
  if (!st) fs.mkdirSync(to);
  return to;
}
// The task or agent whose attached file this is, and its name there (for the file viewer).
function attachedOf(f) {
  const dir = path.dirname(path.dirname(f)), own = path.basename(dir), base = path.dirname(path.dirname(dir));
  const t = conns.tasks.find((x) => (x.kind === 'agent' && x.dir ? x.dir : x.id) === own && workspaces.dir(x.ws) === base);
  return t ? { id: t.id, name: `Attached/${path.basename(f)}` } : null;
}
// An agent's folder moved: the files in conversations (its own, and those that sent it some) are
// where it went.
function attachedMoved(from, to) {
  const at = (f) => (typeof f === 'string' && f.startsWith(from + path.sep) ? to + f.slice(from.length) : f);
  const all = (l) => l.map((x) => (x && x.files && x.files.some((f) => at(f) !== f) ? Object.assign({}, x, { files: x.files.map(at) }) : x));
  const same = (a, b) => a.every((x, i) => x === b[i]);
  for (const t of conns.tasks.slice()) {
    const steps = all(t.steps || []), queue = all(t.queue || []), news = all(t.news || []), attached = (t.attached || []).map(at), up = {};
    if (!same(steps, t.steps || [])) up.steps = steps;
    if (!same(queue, t.queue || [])) up.queue = queue;
    if (!same(news, t.news || [])) up.news = news;
    if (!same(attached, t.attached || [])) up.attached = attached;
    if (Object.keys(up).length) conns.updateTask(t.id, up);
  }
}
// The files a message carries (only Pylon's own copies), moved into the task's folder.
function attachMove(task, x) {
  const list = (Array.isArray(x) ? x : []).map(staged).filter(Boolean).slice(0, 20);
  if (!list.length) return [];
  const dir = attachedDir(task);
  return list.map((f) => {
    const ext = path.extname(f), base = path.basename(f, ext);
    let to = path.join(dir, base + ext);
    for (let n = 2; fs.existsSync(to); n++) to = path.join(dir, `${base} ${n}${ext}`);
    fs.renameSync(f, to);
    try { fs.rmdirSync(path.dirname(f)); } catch (e) { /* not empty */ }
    return to;
  });
}
// Files sent with a message by pyl (--file): their names and contents, which pyl read as the sender.
function attachSent(task, x) {
  const list = (Array.isArray(x) ? x : []).filter((f) => f && typeof f.data === 'string').slice(0, 10);
  if (list.length) attachedDir(task); // refused before anything is kept
  return attachMove(task, list.map((f) => attachPut({ name: String(f.name || '').replace(/^\.+/, ''), data: Buffer.from(f.data, 'base64') })));
}
// by: the agent that sent them, when it wasn't the user.
function attachLines(files, by) {
  if (!files.length) return '';
  return `[${by ? `“${by}”` : 'The user'} attached ${files.length === 1 ? 'a file' : `${files.length} files`} to this message. Open ${files.length === 1 ? 'it' : 'them'} to see what ${files.length === 1 ? 'it is' : 'they are'} (images: view them with your file-reading tool):\n${files.map((f) => `- ${f}`).join('\n')}]`;
}

module.exports = { take,
  ATT_DIR, IMG_EXT, attachSave, attachPut, staged, inAtt, DRAFTS, attachInfo, attachThumb, attachedDir, attachedOf,
  attachedMoved, attachMove, attachSent, attachLines };

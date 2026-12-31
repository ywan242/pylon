'use strict';
// Where someone else's project (src/visit.js) stands in the left panel: joined, in the workspace "Shared"; then wherever the
// user moves it. Only here: its owner's Mac isn't told.
const fs = require('fs');
const path = require('path');

// The workspace "Shared", known by its id, so it may have another name. Gone or archived, the user's own of that name is
// it, or a new one is made. o: { workspaces, settings, made(w) }
const called = (n) => (w) => w.name.toLowerCase() === n.toLowerCase();
const sharedNow = ({ workspaces, settings }) => workspaces.list().find((x) => x.id === settings.get('sharedWs')) || workspaces.list().find(called('Shared'));
// Its name, also before it's made. (An archived one keeps its own.)
function sharedName(o) {
  const w = sharedNow(o), all = o.workspaces.list().concat(o.workspaces.archived);
  let n = 'Shared';
  for (let i = 2; !w && all.some(called(n)); i++) n = `Shared ${i}`;
  return w ? w.name : n;
}
// → its id
function sharedWs(o) {
  const { workspaces, settings, made } = o;
  let w = sharedNow(o);
  if (!w) { w = workspaces.add(sharedName(o)); made(w); }
  if (settings.get('sharedWs') !== w.id) settings.set('sharedWs', w.id);
  return w.id;
}

// Its conversations' folders go along, as they're in their workspace's. All of them, or none.
// o: { visits, wsDir(ws), name: the workspace's, moved(from, to): a folder has another place }. → whether it moved
function moveVisit(v, ws, { visits, wsDir, name, moved }) {
  if (!v || v.over || v.ws === ws) return false;
  const T = visits.o.tasks, done = [];
  try {
    for (const t of T.of(v)) {
      const from = T.dir(t.id), to = path.join(wsDir(ws), 'Tasks', t.id);
      if (from === to) continue;
      fs.mkdirSync(path.dirname(to), { recursive: true });
      fs.renameSync(from, to);
      done.push([from, to]);
    }
  } catch (e) {
    for (const [from, to] of done) try { fs.renameSync(to, from); } catch (e2) { console.error('Moving it back:', e2.message); }
    throw new Error(['ENOTEMPTY', 'EEXIST'].includes(e.code) ? `${v.name}’s folder is in ${name || 'that workspace'} already.` : `Couldn’t move ${v.name}: ${e.message}`);
  }
  visits.placed(v, ws, done);
  for (const t of T.of(v)) {
    const out = (t.there.out || []).map((m) => Object.assign({}, m, { files: (m.files || []).map((f) => visits.nowAt(f)) }));
    T.set(t.id, { ws, there: Object.assign({}, t.there, { out }) });
  }
  for (const [from, to] of done) moved(from, to);
  return true;
}
module.exports = { sharedWs, sharedName, moveVisit };

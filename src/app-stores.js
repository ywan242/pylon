'use strict';
// What an app's page keeps (localStorage, IndexedDB) goes by its address, which says the app and not its workspace. So of
// apps with one name in several workspaces, one has the store every page shares, where it always was, and each other one
// the store of its workspace. Nothing is moved: what was kept before stays with the one that has the shared store.
// Which one: the only one there is, else the one opened last (what's kept is what was seen there last), else the first
// workspace's. Said once (the setting appStores), never changed after.
// A workspace that can't be read (on a disk that isn't connected) may have an app of that name, with a better claim. Until
// that's known nothing is said, and nothing of it is lost: each one opened meanwhile has its workspace's store, and keeps
// it. When they were opened is kept from before, as opening one meanwhile says nothing of what was there.
const fs = require('fs');
const path = require('path');

const NONE = new Set(['ENOENT', 'ENOTDIR']);
// What's at p: true, false (surely nothing), null (can't be said).
const at = (p) => { try { fs.statSync(p); return true; } catch (e) { if (!NONE.has(e.code)) return null; } try { fs.lstatSync(p); return null; } catch (e) { return NONE.has(e.code) ? false : null; } }; // (a link that leads nowhere now)
// Whether a workspace's folder has that app: true, false, or null when it can't be said. Not there is only sure in a folder that is.
function hasApp(dir, cmd) {
  const app = path.join(dir, 'Apps', cmd, 'app.json');
  try { if (cmd && fs.lstatSync(path.dirname(app)).isSymbolicLink()) return false; } catch (e) {} // (a link there is no app: Apps.cmds() doesn't list it)
  for (let p = app; p.length >= dir.length; p = path.dirname(p)) { const is = at(p); if (is !== false) return is && p === app; }
  return null;
}
// What its apps may be, null when that can't be said.
const namesIn = (dir) => { try { return fs.readdirSync(path.join(dir, 'Apps')).filter((n) => !n.startsWith('.')); } catch (e) { return hasApp(dir, '') === null ? null : []; } };

// o: { spaces() → [{ id, names() (namesIn), has(cmd) (hasApp) }], archived ones too, in their order; missing() → true when there may be
//   a workspace that isn't among them; get() → { app: its workspace, '' (none has it), or { at, own } while it waits: when each was opened
//   before, and who has a store of its own since }, set(v); opened() → { 'workspace/app': when the user last opened it } }
function makeAppStores(o) {
  const before = Object.assign({}, o.opened()); // (as this start found it)
  let away = false; // some couldn't be read as this start began: what they have isn't new when it's back
  const open = (v) => !!v && typeof v === 'object';
  // All there is to go by now for that app: who has it, and who may.
  function look(cmd) {
    const l = o.spaces().map((w, i) => ({ id: w.id, i, has: w.has(cmd) })), unread = l.filter((w) => w.has === null);
    // One that isn't in the list: known by what was opened there, or not at all. Only the first workspace surely comes before it.
    if (o.missing()) for (const id of new Set(['', ...Object.keys(before).map((k) => k.split('/')[0])])) if (!l.some((w) => w.id === id)) unread.push({ id, i: l[0] && l[0].id === 'personal' ? 0.5 : -1 });
    return { l: l.filter((w) => w.has), unread };
  }
  // → whose it is ('' when each has its own by now), or what to wait with.
  function pick(cmd, was, { l, unread }) {
    const w = was || { at: Object.fromEntries(Object.entries(before).filter(([k]) => k.split('/')[1] === cmd).map(([k, t]) => [k.split('/')[0], t])), own: [] };
    const claim = (x) => Number(w.at[x.id]) || 0, over = (a, b) => claim(a) > claim(b) || (claim(a) === claim(b) && a.i < b.i);
    const best = l.filter((x) => !w.own.includes(x.id)).reduce((a, b) => (a && !over(b, a) ? a : b), null);
    return unread.some((x) => !w.own.includes(x.id) && (!best || over(x, best))) ? w : best ? best.id : '';
  }
  // At the start, before any page opens: opening one would make it the last.
  function settle() {
    const was = o.get() || {}, now = Object.assign({}, was), names = o.spaces().map((w) => w.names());
    away = o.missing() || names.includes(null);
    for (const cmd of new Set(names.flatMap((l) => l || []))) {
      if (Object.hasOwn(now, cmd) && !open(now[cmd])) continue;
      const all = look(cmd);
      if (all.l.length || all.unread.some((x) => names[x.i] && names[x.i].includes(cmd))) now[cmd] = pick(cmd, now[cmd], all);
    }
    if (JSON.stringify(now) !== JSON.stringify(was)) o.set(now);
  }
  // → '' when it has the shared store, else its workspace. One that's new, opened nowhere before: the first that's opened has it.
  function apart(ws, cmd) {
    const said = o.get() || {}, was = Object.hasOwn(said, cmd) ? said[cmd] : undefined;
    if (was !== undefined && !open(was)) return was === ws ? '' : ws;
    if (was && was.own.includes(ws)) return ws;
    const all = look(cmd);
    if (!all.l.some((w) => w.id === ws)) return was || all.unread.some((w) => w.id === ws) ? ws : '';
    let now = was || away || all.unread.length || Object.keys(before).some((k) => k.split('/')[1] === cmd) ? pick(cmd, was, all) : ws;
    if (open(now)) now = { at: now.at, own: now.own.concat(ws) };
    o.set(Object.assign({}, said, { [cmd]: now }));
    return now === ws ? '' : ws;
  }
  return { settle, apart };
}
module.exports = { makeAppStores, hasApp, namesIn };

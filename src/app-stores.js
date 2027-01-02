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
// Whether an Apps folder can be read whole. None in a workspace that's there: it has no apps.
function readable(dir) {
  const is = at(dir);
  if (!is) return is === false && at(path.dirname(dir)) === true;
  try { return fs.readdirSync(dir).every((n) => n.startsWith('.') || at(path.join(dir, n, 'app.json')) !== null); } catch (e) { return false; }
}

// o: { spaces() → [{ id, cmds() → its apps, null when they can't be read }], archived ones too, in their order; missing() → true when there may be
//   a workspace that isn't among them; get() → { app: its workspace, '' (none has it), or { at, own } while it waits: when each was opened
//   before, and who has a store of its own since }, set(v); opened() → { 'workspace/app': when the user last opened it } }
function makeAppStores(o) {
  const before = Object.assign({}, o.opened()); // (as this start found it)
  const open = (v) => !!v && typeof v === 'object';
  // All there is to go by now.
  function look() {
    const l = o.spaces().map((w, i) => ({ id: w.id, i, cmds: w.cmds() })), unread = l.filter((w) => !w.cmds);
    // One that isn't in the list: known by what was opened there, or not at all. Only the first workspace surely comes before it.
    if (o.missing()) for (const id of new Set(['', ...Object.keys(before).map((k) => k.split('/')[0])])) if (!l.some((w) => w.id === id)) unread.push({ id, i: l[0] && l[0].id === 'personal' ? 0.5 : -1 });
    return { l: l.filter((w) => w.cmds), unread };
  }
  // → whose it is ('' when each has its own by now), or what to wait with.
  function pick(cmd, was, { l, unread }) {
    const w = was || { at: Object.fromEntries(Object.entries(before).filter(([k]) => k.split('/')[1] === cmd).map(([k, t]) => [k.split('/')[0], t])), own: [] };
    const claim = (x) => Number(w.at[x.id]) || 0, over = (a, b) => claim(a) > claim(b) || (claim(a) === claim(b) && a.i < b.i);
    const best = l.filter((x) => x.cmds.includes(cmd) && !w.own.includes(x.id)).reduce((a, b) => (a && !over(b, a) ? a : b), null);
    return unread.some((x) => !w.own.includes(x.id) && (!best || over(x, best))) ? w : best ? best.id : '';
  }
  // At the start, before any page opens: opening one would make it the last.
  function settle() {
    const was = o.get() || {}, now = Object.assign({}, was), all = look();
    for (const cmd of new Set(all.l.flatMap((w) => w.cmds))) if (!Object.hasOwn(now, cmd) || open(now[cmd])) now[cmd] = pick(cmd, now[cmd], all);
    if (JSON.stringify(now) !== JSON.stringify(was)) o.set(now);
  }
  // → '' when it has the shared store, else its workspace. One made since the start: the first that's opened has it.
  function apart(ws, cmd) {
    const said = o.get() || {}, was = Object.hasOwn(said, cmd) ? said[cmd] : undefined;
    if (was !== undefined && !open(was)) return was === ws ? '' : ws;
    if (was && was.own.includes(ws)) return ws;
    const all = look();
    if (!all.l.some((w) => w.id === ws && w.cmds.includes(cmd))) return was ? ws : '';
    let now = was || all.unread.length ? pick(cmd, was, all) : ws;
    if (open(now)) now = { at: now.at, own: now.own.concat(ws) };
    o.set(Object.assign({}, said, { [cmd]: now }));
    return now === ws ? '' : ws;
  }
  return { settle, apart };
}
module.exports = { makeAppStores, readable };

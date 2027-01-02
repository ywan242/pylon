'use strict';
// What an app's page keeps (localStorage, IndexedDB) goes by its address, which says the app and not its workspace. So of
// apps with one name in several workspaces, one has the store every page shares, where it always was, and each other one
// the store of its workspace. Nothing is moved: what was kept before stays with the one that has the shared store.
// Which one: the only one there is, else the one opened last (what's kept is what was seen there last), else the first
// workspace's. Said once (the setting appStores), never changed after.

// o: { spaces() → [{ id, cmds() → its apps }], archived ones too, get() → { app: workspace }, set(v), opened(ws, cmd) → when the user last opened it }
function makeAppStores(o) {
  const has = (w, cmd) => w.cmds().includes(cmd);
  function pick(cmd, spaces) {
    const l = spaces.filter((w) => has(w, cmd)).map((w) => ({ id: w.id, at: Number(o.opened(w.id, cmd)) || 0 }));
    return l.length ? l.reduce((a, b) => (b.at > a.at ? b : a)).id : '';
  }
  // At the start, before any page opens: opening one would make it the last.
  function settle() {
    const was = o.get() || {}, now = Object.assign({}, was), spaces = o.spaces();
    for (const cmd of new Set(spaces.flatMap((w) => w.cmds()))) if (!Object.hasOwn(now, cmd)) now[cmd] = pick(cmd, spaces);
    if (Object.keys(now).length !== Object.keys(was).length) o.set(now);
  }
  // → '' when it has the shared store, else its workspace. One made since the start: the first that's opened has it.
  function apart(ws, cmd) {
    const all = o.get() || {};
    if (Object.hasOwn(all, cmd)) return all[cmd] === ws ? '' : ws;
    if (o.spaces().some((w) => w.id === ws && has(w, cmd))) o.set(Object.assign({}, all, { [cmd]: ws }));
    return '';
  }
  return { settle, apart };
}
module.exports = { makeAppStores };

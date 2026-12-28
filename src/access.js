'use strict';
// What an agent may use (its header › Access): connections, folders, other agents. All on, as an agent works best
// with everything at hand: only what differs from that is kept, on the agent (task.access):
//   { conns: { <id>: false (off) | true (added, from another workspace) }, agents: { the same },
//     folders: [{ path, on, can: 'edit' | 'view' }], mac: { on, can } }
// The user turns things on and off; an agent may turn its own off when they say so in words. On takes the user's
// click: a page or a mail could tell an agent to ask for it.
const fs = require('fs');
const path = require('path');
const KEEP = require('./keep');

const FULL = { on: true, can: 'edit' };
const stateOf = (x) => (!x || (x.on !== false && x.can !== 'view') ? 'edit' : x.on === false ? 'off' : 'view');
const under = (p, d) => p !== d && p.startsWith(d === '/' ? d : d + path.sep);
const folders = (a) => ((a && a.folders) || []).filter((f) => f && typeof f.path === 'string' && path.isAbsolute(f.path));
const kids = (d) => fs.readdirSync(d).map((n) => path.join(d, n));

// The user's own things: what This Mac means. Not the programs' folders (Library, the hidden ones), which every command
// needs, but iCloud Drive and the like, which are in there. disks: the external ones.
function places(home, disks) {
  let l = [];
  try { l = kids(home).filter((p) => !/^(\..*|Library|Applications|Pylon)$/.test(path.basename(p))); } catch (e) { l = ['Desktop', 'Documents', 'Downloads', 'Movies', 'Music', 'Pictures'].map((n) => path.join(home, n)); }
  return l.concat(['Mobile Documents', 'CloudStorage'].map((n) => path.join(home, 'Library', n)).filter((p) => fs.existsSync(p)), disks || []);
}

// What that closes: shut (not read, not written) and readOnly, as paths for the sandbox. A folder with a line of its own
// goes before the folder it's in, so a closed one with an open one inside is closed by what's beside that. own: what the
// agent can't do without (its folder, the connections'), open whatever is said. runs: Pylon's own program, readable always,
// as pyl runs from it (it may lie in the home folder). MOST: with more than that beside the
// open one, the closed one is closed whole (the list goes with every command; tight says which).
const MOST = 400;
function closing(a, { home, own = [], runs = [], disks = [] }) {
  const shut = [], readOnly = [], tight = [];
  const rules = new Map(folders(a).map((f) => [KEEP.real(f.path), stateOf(f)]));
  for (const p of own) rules.set(KEEP.real(p), 'edit');
  const mac = stateOf(a && a.mac), roots = mac === 'edit' ? [] : places(home, disks).map(KEEP.real);
  for (const p of runs.map(KEEP.real)) {
    const near = [...rules.keys()].filter((q) => p === q || under(p, q)).sort((x, y) => y.length - x.length)[0];
    if ((near ? rules.get(near) : roots.some((r) => p === r || under(p, r)) ? mac : '') === 'off') rules.set(p, 'view');
  }
  const inside = (d) => { const l = [...rules.keys()].filter((p) => under(p, d)); return l.filter((p) => !l.some((q) => under(p, q))); }; // the topmost ones
  const put = (d, st) => (st === 'off' ? shut : readOnly).push(d);
  const walk = (d, st) => {
    const l = inside(d);
    if (st === 'edit') { for (const p of l) walk(p, rules.get(p)); return; }
    if (!l.some((p) => rules.get(p) !== st || inside(p).length)) { put(d, st); return; }
    let all;
    try { all = kids(d); } catch (e) { put(d, st); return; }
    if (all.length > MOST) { put(d, st); tight.push(d); return; }
    for (const p of all) walk(p, rules.has(p) ? rules.get(p) : st);
  };
  for (const p of roots) walk(p, rules.has(p) ? rules.get(p) : mac);
  for (const p of [...rules.keys()].filter((x) => !roots.some((r) => x === r || under(x, r)))) if (![...rules.keys()].some((q) => under(p, q))) walk(p, rules.get(p));
  return { shut, readOnly, tight };
}

// One thing changed: a new access, or null when everything is as it was to begin with.
function change(a, what, key, to) {
  const n = { conns: Object.assign({}, a && a.conns), agents: Object.assign({}, a && a.agents), folders: folders(a).map((f) => Object.assign({}, f)), mac: Object.assign({}, FULL, a && a.mac) };
  if (what === 'conns' || what === 'agents') { if (to === null) delete n[what][key]; else n[what][key] = !!to; }
  else if (what === 'mac') Object.assign(n.mac, to);
  else if (what === 'folder') {
    const f = n.folders.find((x) => x.path === key);
    if (to === null) n.folders = n.folders.filter((x) => x !== f);
    else if (f) Object.assign(f, to); else n.folders.push(Object.assign({ path: key }, FULL, to));
  }
  return Object.keys(n.conns).length || Object.keys(n.agents).length || n.folders.length || stateOf(n.mac) !== 'edit' ? n : null;
}

// true: added, false: turned off, undefined: as it is by itself.
const said = (a, what, id) => (a && a[what] ? a[what][id] : undefined);

module.exports = { closing, change, said, stateOf, places };

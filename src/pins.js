'use strict';
// What the user pinned in the left panel, and where: each in one place, a project or its workspace. Two files in Pylon's data
// folder. pins.json has all of them by workspace, in their order, just as it was before there were places: a Pylon from then
// reads and writes it, and shows them as the workspace's. pin-places.json says which of them are in a project.
const path = require('path');
const KEEP = require('./keep');

const wsOf = (key) => String(key || '').split('|')[1] || '';
class Pins {
  constructor(file) {
    this.file = file;
    this.at = path.join(path.dirname(file), 'pin-places.json');
    this.all = KEEP.readJson(file, {}, KEEP.isMap) || {};
    this.places = KEEP.readJson(this.at, {}, KEEP.isMap) || {};
    // (One that isn't pinned any more, unpinned or renamed by a Pylon from before: it has no place either.)
    for (const key of Object.keys(this.places)) if (!this.has(key)) delete this.places[key];
  }
  save() { KEEP.writeJson(this.at, this.places); KEEP.writeJson(this.file, this.all); }
  of(ws) { const l = this.all[ws]; return Array.isArray(l) ? l : []; }
  has(key) { return this.of(wsOf(key)).includes(key); }
  // The project it's in; '': its workspace.
  place(key) { return String(this.places[key] || ''); }
  // place: where it goes, nothing: where it is. before: the pin it goes in front of; '': last.
  put(key, place, before) {
    const ws = wsOf(key), l = this.of(ws).filter((k) => k !== key), at = before ? l.indexOf(before) : -1;
    l.splice(at < 0 ? l.length : at, 0, key);
    this.all[ws] = l;
    if (place !== undefined) { if (place) this.places[key] = place; else delete this.places[key]; }
    this.save();
  }
  drop(key) {
    if (!this.has(key)) return;
    this.all[wsOf(key)] = this.of(wsOf(key)).filter((k) => k !== key);
    delete this.places[key];
    this.save();
  }
  // Renamed or moved: its pin goes with it.
  moved(from, to) {
    if (from === to || !this.has(from)) return;
    const ws = wsOf(from), place = this.places[from];
    delete this.places[from];
    if (wsOf(to) === ws) this.all[ws] = this.of(ws).filter((k) => k !== to).map((k) => (k === from ? to : k));
    else { this.all[ws] = this.of(ws).filter((k) => k !== from); this.all[wsOf(to)] = this.of(wsOf(to)).filter((k) => k !== to).concat(to); }
    if (place) this.places[to] = place;
    this.save();
  }
}
module.exports = { Pins, wsOf };

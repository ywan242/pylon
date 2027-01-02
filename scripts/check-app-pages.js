'use strict';
// npm run check: what changed in an app reaches its open pages on every screen that shows its workspace, whoever changed it and
// from whichever screen, and no page of another workspace, of another app or on a screen that isn't open (src/app-pages.js).
const assert = require('assert'), Module = require('module');
const was = Module._load, loads = [];
Module._load = function load(name, ...a) { return name === './old-page' ? { loadAgain: (wc, shown) => loads.push([wc.name, shown]) } : was.call(this, name, ...a); };
const SCR = require('../src/screens'), { makeAppPages } = require('../src/app-pages');
Module._load = was;

const got = [], take = (l) => l.splice(0).sort();
const tab = (name, url, seen = true) => ({ view: { getVisible: () => seen }, wc: { name, isDestroyed: () => false, getURL: () => url, send: (ch, m) => got.push(`${name} ${ch} ${m}`) } });
const screen = (s, ws, ...tabs) => { s.ws = ws; s.tabs = { all: () => tabs }; return s; };
const device = (id, ws, seat, ...tabs) => { const s = screen(new SCR.Screen(id, Object.assign({ on: true }, seat)), ws, ...tabs); SCR.others.set(id, s); return s; };
screen(SCR.here, 'A', tab('mac', 'app://notes/'), tab('mac-behind', 'app://notes/#x', false), tab('mac-other', 'app://other/'));
const laptop = device('d1', 'B', {}, tab('laptop', 'app://notes/'), tab('laptop-web', 'https://notes/'));
device('d2', 'B', {}, tab('second', 'app://notes/'));
device('d3', 'B', { on: false }, tab('shut', 'app://notes/'));
device('a1', 'B', { agent: true }, tab('agent', 'app://notes/'));
const P = makeAppPages({ wsNow: () => SCR.now().ws, hostIn: (u) => (/^app:/.test(u) ? new URL(u).hostname : '') });

const inB = ['laptop ev 1', 'second ev 1'];
P.send('B', 'notes', 'ev', 1); assert.deepStrictEqual(take(got), inB, 'from an agent or a file: no screen asked');
laptop.run(() => P.send('B', 'notes', 'ev', 1)); assert.deepStrictEqual(take(got), inB, 'from a device');
laptop.run(() => P.send('A', 'notes', 'ev', 1)); assert.deepStrictEqual(take(got), ['mac ev 1', 'mac-behind ev 1'], 'this Mac’s, from a device of another workspace');
P.send('C', 'notes', 'ev', 1); assert.deepStrictEqual(take(got), [], 'a workspace nobody shows');
assert.deepStrictEqual(['A', 'B', 'C'].map(P.shown), [true, true, false]);
// (A picture of it is taken here only of what's on screen here.)
P.again('A', 'notes'); assert.deepStrictEqual(take(loads), [['mac', true], ['mac-behind', false]]);
P.again('B', 'notes'); assert.deepStrictEqual(take(loads), [['laptop', false], ['second', false]]);
laptop.run(() => P.againOne(laptop.tabs.all()[0].wc)); P.againOne(SCR.here.tabs.all()[0].wc); assert.deepStrictEqual(take(loads), [['laptop', false], ['mac', true]]);
console.log('Apps’ open pages on every screen: all right.');

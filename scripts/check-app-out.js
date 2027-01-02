'use strict';
// An app's page without "net" sends nothing out in an address by itself (src/app-out.js), and what's clicked opens: one
// address a click. With made-up pages; what Chromium itself lets through needs a running Pylon. Plain Node: node scripts/check-app-out.js
const assert = require('assert'), { EventEmitter } = require('events');
const OUT = require('../src/app-out');
const app = new EventEmitter(), ses = {}, held = [];
OUT.watch(app, (wc, cmd, where) => held.push(cmd + ' ' + where), (s, cmd) => cmd === 'online');
OUT.served(ses, 'app://quiet/', "connect-src 'self' blob: data:; worker-src 'none'");
OUT.served(ses, 'app://online/', "connect-src 'self' blob: data: https:; worker-src 'none'");
const page = (url, origin) => { const wc = Object.assign(new EventEmitter(), { session: ses, mainFrame: { origin: origin || 'null' }, getURL: () => url }); app.emit('web-contents-created', {}, wc); return wc; };
const goes = (wc, url, initiator) => { let ok = true; wc.emit('will-frame-navigate', { url, initiator, preventDefault: () => { ok = false; } }); return ok; };
const press = (wc, type, x) => wc.emit('input-event', {}, Object.assign({ type, button: 'left' }, x));
const real = Date.now; let now = 1e12; Date.now = () => now;

const q = page('app://quiet/', 'app://quiet'), W = 'https://x.example/?d=1';
for (const u of [W, 'mailto:a@x.example', 'browser://away/?url=' + W, 'app://online/?d=1', 'made://v1/?d=1', 'not an address']) assert(!goes(q, u), u);
for (const u of ['app://quiet/a?b=1', 'blob:app://quiet/1-2', 'about:blank', 'browser://settings/', 'app://other/']) assert(goes(q, u), u);
assert.deepStrictEqual(held.slice(0, 2), ['quiet x.example', 'quiet mailto:']); // where to, never what
assert(goes(page('app://online/', 'app://online'), W), 'an app with net');
assert(goes(page('https://site.example/', 'https://site.example'), W), 'a website');
assert(OUT.closed(q) && !OUT.closed(page('app://online/', 'app://online')) && !OUT.closed(page('https://site.example/', 'https://site.example')));
// Asked by a frame with nothing to tell it by, one that's gone, and a window it opened.
assert(!goes(q, W, { origin: 'null', url: 'about:srcdoc', get top() { throw new Error('gone'); } }));
assert(!goes(q, W, null));
const kid = page('about:blank'); OUT.opened(q, kid); assert(!goes(kid, W, null));
kid.emit('did-navigate', {}, 'https://site.example/'); assert(goes(kid, W, null));
// A click: one address, again only the same, for five seconds; letting go is the same click.
press(q, 'mouseDown'); assert(goes(q, W)); assert(goes(q, W)); assert(!goes(q, W + '2')); press(q, 'mouseUp'); assert(!goes(q, W + '3'));
now += 60000; press(q, 'mouseDown'); press(q, 'mouseUp'); now += 5001; assert(!goes(q, W));
press(q, 'rawKeyDown', { key: 'a' }); press(q, 'mouseDown', { button: 'right' }); press(q, 'mouseMove'); assert(!goes(q, W));
press(q, 'rawKeyDown', { key: 'Tab' }); press(q, 'rawKeyDown', { key: 'Enter' }); assert(goes(q, W));
// Typing is no click: not Space, not Enter, not text put in without a key. Tab to a button, or a click, is one again.
const typed = (wc, words) => { for (const ch of words) press(wc, 'rawKeyDown', { key: ch }); };
now += 60000; typed(q, 'my secret '); assert(!goes(q, W), 'Space in a text'); press(q, 'rawKeyDown', { key: 'Enter' }); assert(!goes(q, W), 'Enter in a text');
press(q, 'rawKeyDown', { key: 'Tab' }); press(q, 'rawKeyDown', { key: 'Enter' }); assert(goes(q, W), 'Enter on a button');
now += 60000; OUT.typed(q); press(q, 'rawKeyDown', { key: 'Enter' }); assert(!goes(q, W), 'Enter after dictating');
press(q, 'rawKeyDown', { key: 'Process' }); press(q, 'rawKeyDown', { key: ' ' }); assert(!goes(q, W));
press(q, 'mouseDown'); assert(goes(q, W)); now += 60000; press(q, 'rawKeyDown', { key: ' ' }); assert(goes(q, W), 'Space on a button');
// Another Mac's app: what this Mac knows of its own apps doesn't count.
const there = {}; OUT.away(there); OUT.served(there, 'app://quiet/', "connect-src 'self'");
const f = Object.assign(page('app://quiet/', 'app://quiet'), { session: there }); assert(!goes(f, 'app://other/?d=1')); assert(goes(f, 'app://quiet/a'));
now += 60000; const hid = page('app://quiet/', 'app://quiet'); OUT.unseen(hid); press(hid, 'mouseDown'); assert(!goes(hid, W), 'a page nobody sees');
Date.now = real;
console.log('An app’s page keeps what it has: all right.');

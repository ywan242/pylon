'use strict';
// Pylon on the phone: a Mac's agents, in the phone's browser, from an icon on its home screen. The Mac's
// side is src/phone.js: what's on screen here comes from there, and again whenever it changes. The
// connection is the one Macs have (src/link.js). Kept here: this phone's own key to connect, what's
// being written, and messages that wait to go. scripts/build-phone.js makes relay/phone/app.js of it.
const { Link, joinLink, join } = require('../src/link.js');
const { esc, md } = require('../ui/pages/md.js');
const { gist, isLong, loose, shells, lasting, makesIcon, goIcon } = require('../ui/pages/steps.js');
const { twins, soundRow, soundBox, soundPlayer } = require('../ui/pages/sounds.js');
const { steady, nextCard } = require('../ui/pages/steady.js');
const { deckNew, deckOrder, deckTurn, deckFront, deckSplit, deckCut, deckScroll } = require('../ui/pages/deck.js');
const { cardMover } = require('../ui/pages/cardmove.js');
const { jobber } = require('./jobs.js');
const { AI_MARK } = require('../ui/pages/aimark.js');
const { resetsAt, nearFull, limitBar } = require('../ui/pages/limits.js');
const { rowMover } = require('../ui/pages/rowmove.js');
const { sentMover } = require('../ui/pages/sentmove.js');
const { doWord, cardEnd, didRow, setRow, FAM_ICON, attOne, attRow, attFits, msgBox, famMark, jobName } = require('../ui/pages/family.js');
const APPS = require('../src/app-icons.js');
const { safely } = require('../src/typed-secret.js');
const { runHtml, runMover, runCopied, runPicked } = require('../ui/pages/runcard.js');
const { FADE, takes, nearer, beat, less, still, evenPace, cardPart, fadeWords } = require('../ui/pages/words.js');
const { noHash, compactSays } = require('../ui/pages/turns.js');
const { pictureViewer } = require('../ui/pages/pictures.js');
const { rowUnder } = require('../ui/pages/msgrow.js');
const { offSince, waitSays, WAIT_LINES } = require('../ui/pages/offline.js');
const { talker } = require('./voice.js');
const { writer } = require('./saying.js');
const { folder } = require('./fold.js');
const liveSite = require('./live.js');
const { use } = require('../src/ways.js');
const { Direct } = require('../ui/direct-peer.js');
const { waits } = require('./waits.js');
const { old } = require('../src/mailbox.js');
const { pylons: makePylons } = require('./pylons.js');
const { aiCard } = require('./aicard.js');
const { cloud: makeCloud } = require('./cloud.js');

const app = document.getElementById('app');
const FAR_MS = 9000, GAP_MS = 6000, HOLD_MS = 15000, MORE = 40, PIECE = 600 * 1024;
const name = /iPad/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1) ? 'iPad' : /iPhone/.test(navigator.userAgent) ? 'iPhone' : /Android/.test(navigator.userAgent) ? 'Android phone' : 'Phone';
const apple = /^iP/.test(name);
const alone = navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;
// As it is with nothing shown yet, also when another Pylon is picked. running: the card whose Run is on its way; notKept: the conversation open now, which isn't on the phone to read while the Mac is off
const blank = () => ({ link: null, up: false, met: false, off: false, gone: false, page: '', home: null, talk: null, open: new Set(), want: MORE, skew: 0, done: null, went: new Set(), card: null, front: null, decks: new Map(), pics: new Map(), busy: '', running: '', notKept: '', leaving: false, going: '', pumping: false, push: false, vapid: '', limits: [], pj: null, pjAll: '', boxQ: null, see: null, toSite: '' });
const S = Object.assign({ auds: new Map(), tunes: new Map(), dev: null, py: null }, blank());
// What's written and waits is each Pylon's own (phone/pylons.js).
for (const k of ['out', 'drafts', 'files']) { let none = k === 'out' ? [] : {}; Object.defineProperty(S, k, { get: () => (S.py ? S.py[k] : none), set: (v) => { if (S.py) S.py[k] = v; else none = v; } }); }

/* ---------- What's kept ---------- */
const keep = (k, v) => { try { if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* full, or not allowed */ } };
const kept = (k) => { try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return null; } };
// Messages waiting to go, with their pictures: too big for the above.
const db = (how, fn) => (S.py ? S.py.db(how, fn) : Promise.resolve());
// Only for this time Pylon is open, through a reload of the page.
const brief = (k, v) => { try { if (v === undefined) return sessionStorage.getItem(k); if (v === null) sessionStorage.removeItem(k); else sessionStorage.setItem(k, v); } catch (e) { /* not allowed */ } return null; };
const rand = (n) => [...crypto.getRandomValues(new Uint8Array(n))].map((b) => b.toString(16).padStart(2, '0')).join('');

/* ---------- Drawing ---------- */
const svg = (d, n, w) => `<svg width="${n}" height="${n}" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="${w || 1.3}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const I = {
  mic: (n) => svg('<rect x="5.5" y="2" width="5" height="7" rx="2.5"/><path d="M3 7a5 5 0 0 0 10 0M8 12v2"/>', n, 1.3),
  right: svg('<path d="M6.2 4l4 4-4 4"/>', 16, 1.4), down: svg('<path d="M4 6l4 4 4-4"/>', 14, 1.5), up2: svg('<path d="M4 10l4-4 4 4"/>', 14, 1.5), back: svg('<path d="M10 3.5L5.5 8l4.5 4.5"/>', 22, 1.4), plus: svg('<path d="M8 3v10M3 8h10"/>', 22),
  send: svg('<path d="M8 13V3.5M4 7.5l4-4 4 4"/>', 18, 1.8), stop: '<svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><rect x="3" y="3" width="10" height="10" rx="2" fill="currentColor"/></svg>',
  bell: svg('<path d="M3.5 11.5h9c-.8-.9-1.2-1.8-1.2-4.2a3.3 3.3 0 0 0-6.6 0c0 2.4-.4 3.3-1.2 4.2zM6.8 13.6h2.4"/>', 20), x: (n) => svg('<path d="M4.5 4.5l7 7M11.5 4.5l-7 7"/>', n, 1.4), tick: (n) => svg('<path d="M3.5 8.5l3 3 6-7"/>', n || 18, 1.5), file: svg('<path d="M4 2h5.5L12.5 5v9H4zM9.5 2v3h3M6 8.5h4.5M6 11h3"/>', 16),
  sheet: svg('<rect x="2.5" y="2.5" width="11" height="11" rx="1.8"/><path d="M2.5 6.2h11M6.4 6.2v7.3"/>', 16), design: svg('<rect x="2.5" y="2.5" width="11" height="11" rx="1.8"/><path d="M2.5 6.2h11"/>', 16),
  share: svg('<path d="M8 10V2.2M5.2 4.8L8 2l2.8 2.800M5 7H3.800v7h8.400V7H11"/>', 20), add: svg('<rect x="2.5" y="2.5" width="11" height="11" rx="2.5"/><path d="M8 5.5v5M5.5 8h5"/>', 20),
  halt: '<svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true"><rect x="3" y="3" width="10" height="10" rx="2" fill="currentColor"/></svg>',
  phone: (n, w) => svg('<rect x="4.5" y="1.8" width="7" height="12.4" rx="1.8"/><path d="M7.2 12.2h1.6"/>', n, w), mac1: svg('<rect x="2" y="2.5" width="12" height="8.5" rx="2"/><path d="M8 11v2.5M5.5 13.5h5"/>', 20), cloud: svg('<path d="M4.800 12.500h6.400a2.800 2.800 0 0 0 .500-5.560 3.900 3.900 0 0 0-7.450-.900A3.250 3.250 0 0 0 4.800 12.500z"/>', 20), mac: svg('<rect x="2" y="2.5" width="12" height="8.5" rx="2"/><path d="M8 11v2.5M5.5 13.5h5"/>', 44, 0.6),
  off: svg('<path d="M2 6a9 9 0 0 1 12 0M4.2 8.5a5.800 5.800 0 0 1 7.600 0M6.300 10.900a2.700 2.700 0 0 1 3.400 0M2.500 2.500l11 11"/>', 44, 0.6),
};
const $ = (s) => app.querySelector(s);
const el = (html) => { const d = document.createElement('template'); d.innerHTML = html; return d.content.firstElementChild; };
const mark = (n, c) => `<span class="mk ${c || ''}" aria-hidden="true">${esc(([...String(n || '?').trim()][0] || '?').toUpperCase())}</span>`;
const mac = () => (S.dev && S.dev.name) || 'your Mac';
const now = () => Date.now() - S.skew; // the Mac's clock
const agoOf = (at) => { const m = Math.max(0, now() - at) / 60000; return m < 1 ? 'now' : m < 60 ? `${Math.floor(m)} min` : m < 1440 ? `${Math.floor(m / 60)} h` : `${Math.floor(m / 1440)} d`; };
const timeOf = (at) => { if (!at) return ''; const d = new Date(at + S.skew), t = d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }); return d.toDateString() === new Date().toDateString() ? t : `${d.toLocaleDateString([], { month: 'short', day: 'numeric' })}, ${t}`; };
let dropT = 0;
// A word over the page, for a moment (or until drop('')). holds: also while another page comes, and connects.
function drop(text, o) {
  clearTimeout(dropT);
  const was = $('.drop');
  if (was) was.remove();
  if (!text) return;
  app.append(el(`<div class="drop${o && o.holds ? ' holds' : ''}" role="status">${o && o.spin ? '<span class="spin"></span>' : ''}<span>${esc(text)}</span></div>`));
  if (!(o && o.stay)) dropT = setTimeout(() => drop(''), 3500);
}

/* ---------- The first time ---------- */
// (“Your computer”: where the code shows. A phone that isn't connected yet can't know whether that Pylon runs on a Mac or a server.)
// What was scanned: <relay>/phone/#<where they meet>.<secret>.<until>.<the Mac's name>
function scanned() {
  const [room, secret, until, ...n] = location.hash.slice(1).split('.');
  if (!/^[\w-]{16,64}$/.test(room || '') || !/^[\w-]{43}$/.test(secret || '')) return null;
  let who = '';
  try { who = decodeURIComponent(n.join('.')); } catch (e) { /* cut off */ }
  return { relay: location.origin, room, secret, until: parseInt(until, 36) * 1000 || 0, name: who || 'your Pylon' };
}
const ICON = '<img class="ic" src="/phone/icon.png" alt="">';
const page = (id, html) => { const d = $('.drop.holds'); S.page = id; app.innerHTML = html; if (d) app.append(d); drawVoice(); };
function addToHome() {
  // The icon's address, with what was scanned, said in a manifest made here: the relay never sees it.
  const l = document.createElement('link');
  l.rel = 'manifest';
  l.href = 'data:application/manifest+json,' + encodeURIComponent(JSON.stringify({ name: 'Pylon', short_name: 'Pylon', display: 'standalone', start_url: location.href, scope: location.origin + '/phone/', icons: [{ src: location.origin + '/phone/icon.png', sizes: '180x180', type: 'image/png' }] }));
  document.head.append(l);
  page('add', `<div class="one top">${ICON}<h1>Add Pylon to your home screen</h1><p>You open it from there.</p><ol class="steps"><li><i>1</i><span>Tap Share<small>It may be under the three dots</small></span>${I.share}</li><li><i>2</i><span>Choose Add to Home Screen</span>${I.add}</li><li><i>3</i><span>Open Pylon from your home screen</span></li></ol></div>`);
}
function askConnect(L, err) {
  page('connect', `<div class="one">${ICON}<h1>Connect to ${esc(L.name)}?</h1><p>Its agents show here.</p>${err ? `<p class="err" role="alert">${esc(err)}</p>` : ''}</div><div class="feet"><button class="bt p big" data-do="connect">${err ? 'Try again' : 'Connect'}</button></div>`);
}
async function connect(L) {
  const b = $('[data-do="connect"]');
  b.disabled = true; b.textContent = 'Connecting…';
  try { await joined(await joinLink(L, { name, kind: 'phone' })); } catch (e) {
    if (e.code === 'old' || e.code === 'used') typeCode(e.code === 'old' ? 'That QR code has run out. Show a new one on your computer, and type the code under it.' : 'That QR code was used already. Show a new one on your computer, and type the code under it.');
    else askConnect(L, e.code === 'offline' ? `${L.name} doesn’t answer. Is the QR code still open there?` : 'No connection. Check this phone’s internet.');
  }
}
function typeCode(why, err) {
  page('code', `<div class="one top"><h1>Type the code</h1><p>${esc(why || 'It’s under the QR code on your computer.')}</p><div class="codein"><input id="code" aria-label="Code" maxlength="12" autocapitalize="characters" autocomplete="off" autocorrect="off" spellcheck="false"><div class="boxes" aria-hidden="true"></div></div><p class="err" role="alert" ${err ? '' : 'hidden'}>${esc(err || '')}</p></div>`);
  boxes(); $('#code').focus();
}
const typed = () => $('#code').value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
function boxes() { const v = typed(), b = (i) => `<b class="${i === Math.min(v.length, 7) ? 'on' : ''}">${esc(v[i] || '')}</b>`; $('.boxes').innerHTML = [0, 1, 2, 3].map(b).join('') + '<u></u>' + [4, 5, 6, 7].map(b).join(''); }
async function sendCode(code) {
  page('wait', '<div class="one"><span class="spin"></span><h1>Connecting…</h1></div>');
  try { await joined(await join({ relay: location.origin, code, name, kind: 'phone', step: () => { if (S.page === 'wait') $('.one').innerHTML = '<span class="spin"></span><h1>Say yes on your computer</h1>'; } })); } catch (e) {
    typeCode('', { wrong: 'That code doesn’t work. Check it, or show a new one on your computer.', old: 'That code has run out. Show a new one on your computer.', no: 'Your computer said not now.', busy: 'Another device is using that code. Try again in a moment.' }[e.code] || 'Pylon didn’t answer. Is the code still showing on your computer?');
  }
}
async function joined(r) {
  S.py = await pylons.scanned({ key: r.key, room: r.room, relay: r.relay, name: r.name, last: Date.now() }); S.dev = S.py.dev;
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
  start();
}

/* ---------- The connection ---------- */
// Straight to the Mac beside the relay, while there's much to carry (src/ways.js).
if (window.RTCPeerConnection) use((o) => new Direct(o));
const mail = waits({ S, rand, save: (m, py) => { py.db('readwrite', (s) => s.put(m)); if (S.py === py && S.page === 'talk') drawTail(); }, over: () => off() });
const pylons = makePylons({ keep, kept, rand, name, sub: subNow, changed: () => { if (S.page === 'home') drawHome(); if ($('.sh .pys')) sheet(); } });
const cloud = makeCloud({ $, S, I, page: (...a) => page(...a), drop, upSheet: (h) => upSheet(h), closeSheet: () => closeSheet(), call: (...a) => call(...a), pylons, moved: () => moved(), saveTop: () => saveTop(), swap: (id) => swap(pylons.show(id)), goPj: (id) => goPj(id), sheet: () => sheet() });
const saveDev = () => { if (S.py) pylons.save(S.dev); };
// The list and the last conversations, to read while the Mac is off. What's on screen is from there until the Mac sends it: S.stale.
const seen = Object.fromEntries(['home', 'talk', 'get', 'drop', 'flush'].map((k) => [k, async (...a) => (S.py ? S.py.seen[k](...a) : null)]));
Object.defineProperty(S, 'stale', { get: () => { const x = at() ? S.talk : S.home; return !!x && !!x.stale; } });
async function showKept(id) {
  // (The Mac is quicker, mostly: then nothing old comes up first.)
  if (id && (S.up || !S.off)) await new Promise((r) => setTimeout(r, 400));
  const dev = S.dev, have = () => S.dev !== dev || !dev || (id ? at() !== id || S.talk : S.home);
  if (have()) return;
  const d = await seen.get(id || 'home');
  if (have()) return;
  if (!d) { if (id) { S.notKept = id; draw(); } return; }
  if (id) { S.talk = d; folds.came(d); } else S.home = d;
  draw();
}
// When the two were last connected, for what's said while they aren't.
function metNow() { if (S.up && S.dev) { S.dev.last = Date.now(); saveDev(); } }
setInterval(metNow, 60000);
function start() {
  if (S.link) S.link.end();
  Object.assign(S, { up: false, met: false, off: false, gone: false, home: null, talk: null });
  const l = S.link = new Link({ key: S.dev.key, room: S.dev.room, relay: S.dev.relay });
  l.calm = () => document.hidden; // (the same phone's page open twice: the one in front is the one that talks)
  l.on('open', () => { S.up = true; S.met = true; S.off = false; S.gone = false; clearTimeout(S.farT); S.dev.last = Date.now(); saveDev(); if (!$('.drop.holds')) drop(''); mail.open(); offDraw(); look(); pump(); newest(); voice.link(true); });
  l.on('lost', () => { metNow(); S.up = false; S.lostAt = Date.now(); mail.lost(); lost(); voice.link(false); });
  mail.begin(S.py);
  l.on('gone', () => { S.gone = true; mail.gone(); });
  l.on('event', got);
  l.start();
  S.farT = setTimeout(isOff, FAR_MS);
  draw(); showKept(''); if (at()) showKept(at());
}
// Lost: what's on screen stays, and its head says since when (ui/pages/offline.js). S.off: it's said.
let lostT = 0;
const isOff = () => { if (S.up || !S.link || S.off) return; S.off = true; offDraw(); };
const offWord = (word) => (navigator.onLine === false ? 'This phone is offline' : offSince(S.dev.last, word));
// The Mac a conversation is on can't be reached: this phone's, or the one of whoever shared it. → as offline.js says it, or null.
const offOf = (t) => (S.off ? { who: mac(), since: S.dev.last, words: offWord() } : t && t.there && !t.there.over && !t.there.on ? { who: `${t.there.from}’s Mac`, since: t.there.since, words: offSince(t.there.since) } : null);
const offWords = (t) => ({ who: S.off || !t.there ? mac() : `${t.there.from}’s Mac`, from: t.there ? t.there.from : '', name: t.name, both: S.off || !t.there ? 'both' : 'both Macs' });
// It went, or it's back: only what says so changes, and what it's asked for while it's away.
function offDraw() {
  if (S.page === 'home') drawHome();
  else if (S.page === 'talk' && S.talk) { headOff(); drawRuns(); drawTail(); drawCard(); }
  else if (S.page !== 'project') draw();
}
function headOff() {
  const o = S.talk && S.page === 'talk' && offOf(S.talk), s = $('.tb .n small');
  if (s) { s.textContent = o ? o.words : ''; s.hidden = !o; }
}
function lost() {
  clearTimeout(lostT);
  lostT = setTimeout(isOff, navigator.onLine === false ? 1200 : GAP_MS); // (a short gap shows nothing: what's asked waits for its end)
}
const gap = () => !S.up && S.met && navigator.onLine !== false && Date.now() - (S.lostAt || 0) < HOLD_MS;
const call = async (fn, d) => {
  for (const l = S.link; fn !== 'away' && gap() && S.link === l;) await new Promise((r) => setTimeout(r, 100));
  if (!S.up || !S.link) throw Object.assign(new Error('The connection was lost.'), { lost: true });
  return S.link.call(fn, d);
};
// Says what's on this phone's screen; what comes back, and every change of it, are events.
function look() {
  if (document.hidden) return;
  const py = S.py;
  cloud.look();
  // (own: no Mac of theirs is on this phone, so this one's own key signs its notifications.)
  call('look', { talk: at(), want: S.want, folds: 2, to: jobs.wants(at()), ...(pylons.mac() ? {} : { own: true }) }).then((r) => {
    if (S.py !== py) return;
    if (r.want > S.want) S.want = r.want; // (as far back as the place it's to go to)
    // (One in the cloud is called as it was ordered: its Mac says so.)
    const d = JSON.stringify(S.dev);
    if (r.mac && !S.dev.id) S.dev.name = r.mac;
    if (!S.dev.id) cloud.brief(r.cloud);
    S.dev.offs = !!r.offs; S.dev.vapid = r.key || '';
    if (JSON.stringify(S.dev) !== d) saveDev();
    S.vapid = pylons.vapid(r.key || ''); if (!S.dev.id) pylons.look(call);
     S.push = !!r.push; voice.can(r.voice); limitsSet(r.limits);
    subAgain(); if (S.page === 'home') drawHome();
    if (at() && !r.talk) { seen.drop(at()); drop('That conversation isn’t there any more.'); leave(); }
  }).catch(() => {});
}
const voice = talker({ call: (does, d) => call('voice', Object.assign({ does }, d)), changed: (V, level) => { if (level) { voiceLevel(); return; } drawVoice(); if (V.state === 'off' && called) afterCall(); called = V.state !== 'off'; } });
let called = false; // a call was on
function got(ev, d) {
  if (ev === 'bye') return off();
  if (ev === 'pylons') { pylons.look(call, d); return undefined; }
  if (ev === 'cloud') { cloud.came(d); return undefined; }
  if (ev === 'site') { if (S.see && S.see.live) S.see.live.got(d); return undefined; }
  if (ev === 'voice') { if (d.type === 'go') visit(d.task ? d.task.id : ''); else voice.event(d); return undefined; }
  if (ev === 'talks') { voice.can(d); return undefined; }
  if (ev === 'limits') { limitsSet(d); return undefined; }
  if (d && d.clock) S.skew = Date.now() - d.clock;
  if (ev === 'home') { S.home = d; seen.home(d); if (inPj()) lookPj(); else if (!at()) draw(); return undefined; }
  if (ev === 'project') { if (d.id === inPj()) lookPj(); return undefined; }
  if (ev === 'gone') { seen.drop(d.id); if (d.id === at()) { drop('That conversation isn’t there any more.'); leave(); } return undefined; }
  if (ev === 'answered' && d.id === at() && S.talk) {
    // (Answered here too, but that one got there first: its card is gone already, and is back to say so. With another card open, or folded, a word over the page does.)
    const lost = S.went.has(d.q), c = S.card && S.card.q === d.q ? S.card : lost && !S.card && !deck().fold ? cardsHere().find((x) => x.q === d.q) : null;
    if (c) { S.done = { card: c, by: d.by }; setTimeout(() => { S.done = null; drawCard(); }, 2000); drawCard(); } else if (lost) drop(`Answered on ${d.by}`);
    return undefined;
  }
  if (ev === 'say') { if (d.id === at() && S.page === 'talk' && !document.hidden) writing.more(d); return undefined; }
  if (ev === 'talk' && d.id === at()) {
    const aged = S.talk && S.talk.id === d.id && S.talk.stale, was = S.talk && S.talk.id === d.id && !aged ? S.talk.items : [];
    if (d.keep > was.length) { look(); return undefined; } // (not what it was said to)
    S.talk = Object.assign(d, { items: was.slice(0, d.keep).concat(d.items) });
    seen.talk(S.talk);
    if (S.page === 'talk' && !aged) writing.came(S.talk, was);
    const goes = folds.came(S.talk);
    siteOver();
    // (One that came there on its way over the relay is in it already.)
    const came = new Set(S.talk.items.concat(S.talk.queue).map((x) => x.mid).filter(Boolean));
    for (const m of S.out) if (came.has(m.mid) && !m.gone) { m.gone = true; db('readwrite', (s) => s.delete(m.mid)); }
    S.out = S.out.filter((m) => !m.gone);
    S.busy = '';
    if (S.page === 'talk' && was.length) { if (goes) folds.moved((f) => drawTalk(-1, f)); else drawTalk(-1); } else draw();
    jobs.place();
  }
  return undefined;
}
// Another of this phone's Pylons on screen, where it was: at its list, or in a conversation (to).
async function swap(p, to) {
  if (!p || p === S.py) return;
  const was = S.py;
  rest();
  if (was) { metNow(); saveDrafts(); seen.flush(); if (S.up) S.link.call('away', {}).catch(() => {}); S.link.goes(); pylons.away(was); }
  await shows(p, to);
}
// What's going on in the one on screen ends.
function rest() {
  voice.stop(); heard.stop(); writing.stop(); closeBig(); closeSheet(); closeSee(); drop('');
  clearTimeout(S.farT); clearTimeout(lostT); mail.end(); folds.clear(); NEAR.clear(); picSizes.clear(); homeTop = 0;
}
async function shows(p, to) {
  if (S.link) S.link.end();
  pylons.show(p.id);
  const inOne = at() || inPj() || cloud.on();
  Object.assign(S, blank(), { py: p, dev: p.dev });
  history.replaceState(to ? { talk: to } : null, '', location.href);
  // (Forward goes nowhere: what was there is the other one's.)
  if (!to && !inOne) { history.pushState(null, '', location.href); history.back(); }
  app.dataset.id = ''; cloud.went();
  await pylons.load(p);
  if (S.py === p) start();
}
// Disconnected, there or here: nothing of it is left on this phone. With another Pylon on it, that one shows.
async function off() {
  if (!S.dev || S.leaving) return; // (said twice: here, and from there)
  const n = mac(), p = S.py;
  S.leaving = true;
  rest(); if (S.link) S.link.end();
  await pylons.drop(p.id); badge(pylons.pyOf(p.dev), 0);
  const next = pylons.shown();
  if (next) { await shows(next); drop(`${n} disconnected this phone.`, { holds: true }); } else allOff(n);
}
function allOff(n) {
  for (const k of ['pylon-push', 'pylon-tell']) keep(k, null);
  if (canPush) navigator.serviceWorker.getRegistration('/phone/').then(async (reg) => { const s = reg && await reg.pushManager.getSubscription(); if (s) s.unsubscribe(); }).catch(() => {});
  if (S.link) S.link.end();
  Object.assign(S, blank(), { py: null, dev: null });
  drop('');
  page('off', `<div class="one">${I.phone(44, 0.6)}<h1>This phone is disconnected</h1><p>To use it again, open Settings, Devices on ${esc(n)} and choose Show QR code. Then type the code under it here.</p></div><div class="feet"><button class="bt big" data-do="type">Type a code</button></div>`);
}
// Out of every Pylon it's on, those not on screen too. One that can't hear it now keeps the phone, and so does this phone.
async function leaveAll() {
  const n = pylons.list().find((p) => !p.id) || pylons.list()[0];
  if (pylons.count() > 1 || !S.up) drop('Disconnecting…', { spin: true, stay: true });
  S.leaving = true;
  const left = await pylons.leaveAll(S.up ? call : null).catch(() => [mac()]);
  S.leaving = false;
  if (!pylons.count()) { rest(); allOff(n.name); return; }
  const p = pylons.shown();
  if (p !== S.py) { rest(); await shows(p); }
  drop(navigator.onLine === false ? 'This phone is offline.' : `${left.join(' and ')} can’t be reached. Disconnect it there, in Settings, Devices.`, { holds: true });
}

/* ---------- Notifications ---------- */
// The phone maker's service brings them, straight from the Mac (src/push.js); sw.js shows them.
const canPush = alone && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
const key64 = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
const subOf = (s) => { const j = s.toJSON(); return { endpoint: j.endpoint, p256dh: j.keys.p256dh, auth: j.keys.auth }; };
// Where they go now, for those of this phone's Pylons that aren't on screen; null: nowhere.
async function subNow() {
  if (!canPush || !kept('pylon-push') || Notification.permission !== 'granted') return null;
  const reg = await navigator.serviceWorker.getRegistration('/phone/'), s = reg && await reg.pushManager.getSubscription();
  return s ? subOf(s) : null;
}
// All its Pylons sign with one key (pylons.vapid), as the phone has one place for them.
async function subscribe() {
  const reg = await navigator.serviceWorker.register('/phone/sw.js', { scope: '/phone/' });
  await navigator.serviceWorker.ready;
  let s = await reg.pushManager.getSubscription();
  const k = s && s.options && s.options.applicationServerKey;
  if (s && k && btoa(String.fromCharCode(...new Uint8Array(k))) !== btoa(String.fromCharCode(...key64(S.vapid)))) { await s.unsubscribe(); s = null; } // another Mac's
  s = s || await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key64(S.vapid) });
  // (One that doesn't sign with that key yet can't send there: its Mac gives it the key.)
  if (S.dev.vapid === S.vapid) { S.push = await call('push', { sub: subOf(s) }); S.dev.sub = s.endpoint; saveDev(); } else S.push = true;
  pylons.tellOthers();
}
// Turned on before: said again each time, as the phone may have changed where they go.
function subAgain() { if (canPush && S.vapid && kept('pylon-push') && Notification.permission === 'granted') subscribe().then(clearNotes).catch(() => {}); }
async function pushOn() {
  if ((await Notification.requestPermission()) !== 'granted') { drop('Turn them on in the phone’s Settings, Notifications, Pylon.'); keep('pylon-tell', 1); if (S.page === 'home') drawHome(); return; }
  keep('pylon-push', 1); keep('pylon-tell', 1);
  try { await subscribe(); } catch (e) { drop('Couldn’t turn them on. Try again.'); keep('pylon-push', null); }
  if (S.page === 'home') drawHome();
}
async function pushOff() {
  keep('pylon-push', null); S.push = false;
  await call('push', { sub: null }); S.dev.sub = ''; saveDev();
  // (The others hear it when they're there; until then, what they send goes nowhere.)
  if (pylons.count() > 1) { const reg = await navigator.serviceWorker.getRegistration('/phone/'), s = reg && await reg.pushManager.getSubscription(); if (s) await s.unsubscribe(); pylons.tellOthers(); }
}
// What's seen here isn't also on the lock screen.
async function clearNotes() {
  if (!canPush || document.hidden || (S.home && S.home.stale)) return;
  const reg = await navigator.serviceWorker.getRegistration('/phone/');
  const py = S.dev ? pylons.pyOf(S.dev) : '';
  // (Another Pylon's stay: they aren't seen here.)
  if (reg) for (const n of await reg.getNotifications()) if (!(n.data || {}).py || n.data.py === py) n.close();
  if (S.home && !S.home.stale) badge(py, S.home.needs.length);
}
// The number on the icon: what needs them in all this phone's Pylons. sw.js counts in the same place.
function badge(py, n) {
  if (!navigator.setAppBadge) return;
  try {
    const r = indexedDB.open('pylon-badge', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('n');
    r.onsuccess = () => {
      const d = r.result, t = d.transaction('n', 'readwrite'), s = t.objectStore('n'), q = n ? s.put(n, py) : s.delete(py), all = s.getAll();
      void q; t.oncomplete = () => { d.close(); const sum = all.result.reduce((a, b) => a + b, 0); (sum ? navigator.setAppBadge(sum) : navigator.clearAppBadge()).catch(() => {}); };
    };
  } catch (e) { /* not allowed */ }
}
// (Said again until it's answered: the page may be on its way to a newer one.)
let goN = '';
if (canPush) navigator.serviceWorker.addEventListener('message', (e) => {
  if (!e.data || typeof e.data.go !== 'string' || !S.dev) return;
  if (e.data.n) { if (e.source) e.source.postMessage({ got: e.data.n }); if (e.data.n === goN) return; goN = e.data.n; }
  const p = (e.data.go || e.data.py) && pylons.byPy(e.data.py);
  if (p && p !== S.py) { swap(p, e.data.go).then(() => { if (e.data.go) S.front = { id: e.data.go }; }); return; }
  if (!e.data.go) { if (at()) visit(''); return; }
  S.front = { id: e.data.go };
  if (e.data.go === at()) drawCard();
  else { if (at()) { history.replaceState({ talk: e.data.go }, '', location.href); moved(); } else go(e.data.go); }
});

/* ---------- Where it is: the list, or a conversation (the phone's own way back works) ---------- */
const at = () => (history.state && history.state.talk) || '';
const inPj = () => (history.state && history.state.pj) || ''; // or a project, a folder of its Resources in it (rel)
function go(id) { saveTop(); history.pushState({ talk: id }, '', location.href); moved(); }
function moved() {
  if (S.talk && S.page === 'talk' && S.talk.id === at() && app.dataset.id === at()) { closeBig(); closeSheet(); drawSee(); return; } // something in it opened, or closed again
  heard.stop(); writing.stop();
  S.want = MORE; S.open.clear(); folds.clear(); S.went.clear(); S.done = S.card = S.boxQ = null; S.busy = S.notKept = ''; S.talk = null; closeBig(); closeSheet(); closeSee(); cloud.went(); draw(); if (inPj() && S.page === 'project') lookPj(); look(); if (at()) showKept(at());
}
// Where the voice takes them: an agent's conversation, or the list ('').
function visit(id) {
  if (id === at()) { if (id && history.state.see) history.back(); return; }
  if (!id) leave(); else if (at()) { const see = history.state.see; history.replaceState({ talk: id }, '', location.href); if (see) closeSee(); moved(); } else go(id);
}
const leave = () => history.go(history.state && history.state.see ? -2 : -1);
let homeTop = Number(brief('pylon-top')) || 0; brief('pylon-top', null);
const saveTop = () => { if (S.page === 'home' && $('.scroll')) homeTop = $('.scroll').scrollTop; };
function draw() {
  if (!S.dev) return;
  if (cloud.on()) return cloud.draw();
  if (inPj()) { if (S.pj && S.pj.id === inPj()) return drawPj(); if (S.up || !S.off) lookPj(); return opening(); }
  if (at()) { if (S.talk) return S.page === 'talk' && app.dataset.id === at() ? drawTalk(0) : buildTalk(); if (!S.off || S.notKept !== at()) return opening(); S.talk = notHere(at()); return buildTalk(); }
  else if (S.home && !inPj()) return drawHome();
  else if (!S.off) return opening();
  if (navigator.onLine === false) return page('far', `<div class="one">${I.off}<h1>This phone is offline</h1><p>Pylon connects as soon as it’s back.</p></div>`);
  const d = new Date(S.dev.last || Date.now());
  return page('far', `<div class="one">${I.mac}<h1>${esc(mac())} can’t be reached</h1><p>It may be asleep, off or offline. Pylon keeps trying.</p><p class="f">Last reached ${d.toDateString() === new Date().toDateString() ? 'today' : d.toLocaleDateString([], { month: 'long', day: 'numeric' })} at ${d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}</p></div><div class="feet"><button class="bt big" data-do="try">Try now</button>${S.gone ? '<button class="bt big q" data-do="type">Type a code</button>' : ''}</div>`);
}
// A conversation this phone hasn't got: it says when it opens, and what's written waits meanwhile.
function notHere(id) {
  const r = S.home && S.home.groups.flatMap((g) => g.rows).find((x) => x.id === id);
  return { id, name: r ? r.name : '', none: true, stale: true, items: [], queue: [], news: [], runs: [], cards: [], status: 'done' };
}
function opening() {
  if (at() || inPj()) {
    const r = S.home && S.home.groups.flatMap((g) => g.rows).find((x) => x.id === at());
    // (A call goes on meanwhile: its End stays.)
    page('opening', `${bar(r ? r.name : '')}<div class="one">${S.off && inPj() ? `<p>Opens when ${esc(mac())} is on</p>` : '<span class="spin"></span>'}</div><div class="dock"><div id="vb"></div></div>`);
    return undefined;
  }
  return page('opening', '<div class="one"><span class="spin"></span></div>');
}

/* ---------- Home ---------- */
const MARK = { needs: '<span class="dot" role="img" aria-label="Needs you"></span>', work: '<span class="car" role="img" aria-label="Working"></span>', new: '<span class="dot new" role="img" aria-label="New"></span>' };
// A paused agent's: two still bars. said: “Paused until 4:39 PM”, as the Mac says it.
const pauseMark = (said) => `<span class="pau" role="img" aria-label="${esc(said || 'Paused')}"></span>`;
function drawHome() {
  const h = S.home;
  if (S.page !== 'home') { page('home', `<div class="hh"><h1>Pylon</h1><button class="upd" data-do="renew" aria-label="Update Pylon" hidden>Update</button><button class="whose" data-do="mac"><span></span><i></i>${I.down}</button></div><div class="scroll home"></div><div class="fadeb"></div><div id="vb" class="at"></div>`); }
  const away = S.off && navigator.onLine !== false; // (a long name gives way, not since when)
  $('.whose span').textContent = S.off && !away ? offWord() : mac(); $('.whose i').textContent = away ? `, ${offWord('offline')}` : ''; $('.hh').classList.toggle('off', !!S.off); drawNew();
  const need = h.needs.length ? `<h2 class="g first">Needs you</h2><div class="need">${h.needs.map((n) => `<button class="r" data-go="${esc(n.id)}" data-q="${esc(n.q || '')}">${mark(n.name)}<span class="c"><b>${esc(n.title)}</b><small>${n.say ? esc(n.say) : `${esc(n.name)} · ${esc(n.kind)}`}</small></span><time data-ago="${n.at}">${agoOf(n.at)}</time>${I.right}</button>`).join('')}</div>` : '';
  const tell = canPush && S.vapid && !S.push && !kept('pylon-tell') && Notification.permission === 'default' ? '<div class="tell"><b>Know when an agent needs you</b><p>Or when it finishes what you asked, with the first words of its answer.</p><div class="bs"><button class="bt" data-do="tellno">Not now</button><button class="bt p" data-do="tellyes">Turn on</button></div></div>' : '';
  // x: someone else's project it's on. Whose it is stands on the project's row.
  const whose = (x) => `<span class="yof">${esc(x.from)}${x.off ? ', offline' : ''}</span>`;
  const row = (r, d, x) => `<button class="r d${Math.min(d, 3)}${x && x.off ? ' off' : ''}" data-go="${esc(r.id)}">${mark(r.name)}<span class="c"><b>${esc(r.name)}</b><small>${esc(r.line)}</small></span>${r.mark === 'paused' ? pauseMark(r.paused) : S.off && r.mark === 'work' ? '' : MARK[r.mark] || ''}</button>`;
  // A project, the agents on it under it; then those on none.
  // Someone else's have no page: the row opens its first agent, as on the Mac.
  const theirs = (x, l) => `<button class="r${x.off ? ' off' : ''}"${l[0] ? ` data-go="${esc(l[0].id)}"` : ''}>${plainIcon(PI.box)}<span class="c"><b>${esc(x.name)}</b></span>${whose(x)}${I.right}</button>${l.map((r) => row(r, r.d + 1, x)).join('')}`;
  // Pinned there: above its agents, the Mac's order; opened over the list.
  const pins = (g, id) => (g.pins || []).filter((x) => (x.pj || '') === id).map((x) => `<button class="r d${id ? 1 : 0} pn" data-pn="${esc(x.key)}">${plainIcon(PK[x.look] || PK.doc, ` k k-${esc(x.look)}`)}<span class="c"><b>${esc(x.name)}</b></span></button>`).join('');
  const of = (g) => { const pj = g.projects || [], th = g.theirs || [], on = (r) => pj.concat(th).some((p) => p.id === r.pj); return pins(g, '') + pj.concat(th).sort((a, b) => (a.at || 0) - (b.at || 0)).map((p) => (p.from ? theirs(p, g.rows.filter((r) => r.pj === p.id)) : `<button class="r" data-pj="${esc(p.id)}">${plainIcon(p.pylon ? PI.pylon : PI.box)}<span class="c"><b>${esc(p.name)}</b></span>${p.online ? cloud.globe(p.online) : I.right}</button>${pins(g, p.id)}${g.rows.filter((r) => r.pj === p.id).map((r) => row(r, r.d + 1)).join('')}`)).join('') + g.rows.filter((r) => !on(r)).map((r) => row(r, r.d)).join(''); };
  const list = h.groups.map((g, i) => `<h2 class="g${!need && !tell && !i ? ' first' : ''}">${esc(g.name)}</h2>${of(g)}`).join('');
  $('.scroll').innerHTML = `${tell}${need}<div class="list">${list || `<p class="empty">No agents yet. Make one on ${esc(mac())}.</p>`}</div>`;
  clearNotes().catch(() => {});
  if (homeTop) { $('.scroll').scrollTop = homeTop; homeTop = 0; }
  if (history.state && history.state.see && history.state.see.pin) drawSee();
}

/* ---------- A project: what it makes, its files, its agents, its changes (docs/PROJECTS.md) ---------- */
const PI = { pylon: 'M8 1.7L3.1 8 8 14.3 12.9 8z M3.1 8L8 9.8 12.9 8', made: 'M3.5 3h9A1.5 1.5 0 0 1 14 4.5v7a1.5 1.5 0 0 1-1.5 1.5h-9A1.5 1.5 0 0 1 2 11.5v-7A1.5 1.5 0 0 1 3.500 3z M2 6h12', box: 'M8 2.2l5 2.9v5.8l-5 2.9-5-2.9V5.1z M3 5.1l5 2.9 5-2.9 M8 8v5.8', file: 'M4 2.5h5l3 3v8H4z M9 2.5v3h3', folder: 'M2 4.7c0-.7.5-1.2 1.2-1.2h2.9l1.5 1.7h5.2c.7 0 1.2.5 1.2 1.2v5.1c0 .7-.5 1.2-1.2 1.2H3.2c-.7 0-1.2-.5-1.2-1.2z', version: 'M2.8 8a5.2 5.2 0 1 0 1.7-3.85M2.8 2.8v2.4h2.4M8 5.2V8l2 1.3' };
// Each kind of thing as the Mac draws it (KINDS in ui/system/ui.js), in its color (app.css).
const PK = { note: 'M4 2.5h5l3 3v8H4z M9 2.5v3h3M6 8.5h4M6 11h3', sheet: 'M4 3h8a1.5 1.5 0 0 1 1.5 1.5v7A1.5 1.5 0 0 1 12 13H4a1.5 1.5 0 0 1-1.5-1.5v-7A1.5 1.5 0 0 1 4 3z M2.5 6.5h11M6.5 6.5V13', design: 'M4.5 4.5h7v7h-7zM4.5 1.75v1M11.5 1.75v1M4.5 13.25v1M11.5 13.25v1M1.75 4.5h1M1.75 11.5h1M13.25 4.5h1M13.25 11.5h1', video: 'M3.5 3h9A1.5 1.5 0 0 1 14 4.5v7a1.5 1.5 0 0 1-1.5 1.5h-9A1.5 1.5 0 0 1 2 11.5v-7A1.5 1.5 0 0 1 3.5 3z M6.75 6v4L10 8z', dashboard: 'M3 13V8M6.33 13V4M9.67 13V6.5M13 13V3', event: 'M4 3.5h8A1.5 1.5 0 0 1 13.5 5v7a1.5 1.5 0 0 1-1.5 1.5H4A1.5 1.5 0 0 1 2.5 12V5A1.5 1.5 0 0 1 4 3.5z M2.5 6.5h11M5.5 2v2.5M10.5 2v2.5', picture: 'M4 3h8a1.5 1.5 0 0 1 1.5 1.5v7A1.5 1.5 0 0 1 12 13H4a1.5 1.5 0 0 1-1.5-1.5v-7A1.5 1.5 0 0 1 4 3z M2.5 11l3-3 3 3 2-2 2.5 2.5', doc: 'M4 2.5h5l3 3v8H4z M9 2.5v3h3' };
const plainIcon = (d, cls) => `<span class="fpl${cls || ''}"><svg width="22" height="22" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${d}"/></svg></span>`;
const pjRel = () => (history.state && history.state.rel) || '';
const pjCall = (does, o) => call('project', Object.assign({ does, id: inPj() }, o));
const dayWord = (t) => (!t ? '' : new Date(t).toDateString() === new Date().toDateString() ? 'Today' : new Date(t).toLocaleDateString([], { month: 'short', day: 'numeric' }));
const timeWord = (t) => (dayWord(t) === 'Today' ? 'today ' + new Date(t).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : dayWord(t));
function goPj(id, rel) { saveTop(); history.pushState({ pj: id, rel: rel || '' }, '', location.href); moved(); }
let pjN = 0, pjShown = 0, pressed = false, pjLate = null;
// Drawn anew under a finger, the tap would be lost: it waits until the finger is up.
addEventListener('pointerdown', () => { pressed = true; }, true);
for (const ev of ['pointerup', 'pointercancel', 'blur']) addEventListener(ev, (e) => (ev !== 'blur' || e.target === window) && setTimeout(() => { pressed = false; const l = pjLate; pjLate = null; if (l && l.id === inPj() && S.page === 'project') { S.pj = l; drawPj(); jobs.came(); } }), true);
function lookPj() {
  const id = inPj(), rel = pjRel(), n = ++pjN;
  pjCall('look', { rel }).then((d) => {
    if (n < pjShown || id !== inPj() || rel !== pjRel()) return;
    pjShown = n;
    if (!d) { drop('That project isn’t there any more.'); leave(); return; }
    if (pressed && S.page === 'project') pjLate = d; else { pjLate = null; S.pj = d; drawPj(); jobs.came(); }
  }).catch(() => {}); // (asked again once the Mac is back)
}
// What it makes: online, it opens here; the rest only on the Mac.
const madeOpen = (v) => (v.url ? `<a class="bt soft poopen" href="${esc(v.url)}" target="_blank" rel="noopener">${esc(v.word)}</a>` : '');
const macOnly = (v, first) => `${first ? v.word : v.word.toLowerCase()} it on ${mac()}`;
function madeRows(l) {
  const row = (tag, attr, b, small, end) => `<${tag} class="r" ${attr}>${plainIcon(PI.made)}<span class="c"><b>${esc(b)}</b>${small ? `<small>${esc(small)}</small>` : ''}</span>${end}</${tag}>`;
  if (l.length < 2) {
    const v = l.length ? l[0].versions : [], none = v.length && !v.some((x) => x.url);
    return `<h2 class="g fpg"><span>${l.length ? 'Versions' : 'Products'}</span>${none ? `<span class="ponly">${esc(v[0].word)} on ${esc(mac())}</span>` : ''}</h2>`
      + (v.map((x) => row('div', '', x.name, [x.about || (v.length === 1 ? l[0].what : ''), dayWord(x.at).replace('Today', 'today'), none || x.url ? '' : macOnly(x)].filter(Boolean).join(', '), madeOpen(x))).join('') || '<p class="empty">Nothing to open yet.</p>');
  }
  return '<h2 class="g fpg"><span>Products</span></h2>' + l.map((x) => {
    const v = x.versions[0], n = x.versions.length - 1, more = n ? `${v.name !== x.name ? `${v.name}, ` : ''}${n} more version${n === 1 ? '' : 's'}` : '';
    return row('div', n ? `data-pjm="${esc(x.name)}" role="button" tabindex="0"` : '', x.name, v.url ? ['Online', more].filter(Boolean).join(', ') : [macOnly(v, true), more].filter(Boolean).join(', '), madeOpen(v));
  }).join('');
}
function openMade(name) {
  const x = ((S.pj || {}).products || []).find((y) => y.name === name);
  if (x) upSheet(`<h3>${esc(x.name)}</h3>${x.what ? `<p>${esc(x.what)}</p>` : ''}<div class="list shl">${x.versions.map((v) => `<div class="r"><span class="c"><b>${esc(v.name)}</b><small>${esc([v.about, v.url ? '' : macOnly(v, !v.about)].filter(Boolean).join(', '))}</small></span>${madeOpen(v)}</div>`).join('')}</div>`);
}
const jobs = jobber({ $, S, say: (t) => drop(t), pjCall, upSheet, inPj, go, draw: () => (S.page === 'project' ? drawPj() : drawTalk(0)), timeOf, folds: () => folds, right: I.right, pauseMark });
function drawPj() {
  const d = S.pj, inside = !!pjRel();
  if (S.page !== 'project') { page('project', '<div class="tb"></div><div class="scroll home"><div class="list"></div></div><input type="file" id="pfile" multiple hidden><div class="dock"><div id="vb"></div></div>'); if (!S.up) lost(); }
  $('.tb').innerHTML = `<button class="ib" data-do="back" aria-label="Back">${I.back}</button><span class="n"><b>${esc(inside ? pjRel().split('/').pop() : d.name)}</b></span>`;
  const head = (t, act, word) => `<h2 class="g fpg"><span>${t}</span>${act ? `<button data-do="${act}">${word}</button>` : ''}</h2>`;
  const row = (attr, icon, b, small, end) => `<button class="r" ${attr}>${icon}<span class="c"><b>${esc(b)}</b>${small ? `<small>${esc(small)}</small>` : ''}</span>${end || ''}</button>`;
  const none = (t) => `<p class="empty">${t}</p>`;
  const files = d.rel === pjRel() ? d.items : [];
  $('.list').innerHTML = (inside || !d.products ? '' : madeRows(d.products)) + (inside ? '' : jobs.rows(d)) + head('Resources', d.missing ? '' : 'pjadd', S.pjAdding ? 'Adding…' : 'Add')
    + (d.missing ? none(`Its folder on ${esc(mac())} was renamed or moved. Put it back there, and everything is here again.`) : files.map((f) => row(`${f.folder ? 'data-pjd' : 'data-pjf'}="${esc(f.rel)}"`, plainIcon(f.folder ? PI.folder : PI.file), f.name, f.folder ? (f.count === 1 ? '1 file' : `${f.count || 0} files`) : dayWord(f.at), f.folder ? I.right : '')).join('') || (d.rel === pjRel() ? none(inside ? 'Nothing in this folder.' : 'No files yet.') : ''))
    + (inside ? '' : head('Agents', 'pjnew', 'New') + (d.agents.map((a) => row(`data-go="${esc(a.id)}"`, mark(a.name), a.name, a.status === 'needs' ? 'Needs you' : a.line, a.status !== 'needs' && !a.busy && a.paused ? pauseMark(a.paused) : MARK[a.status === 'needs' ? 'needs' : a.busy ? 'work' : a.unseen ? 'new' : ''])).join('') || none('No agents yet.')) + head('Changes') + (d.trouble ? none(`The last changes aren’t saved yet: ${esc(d.trouble)}`) : '') + (d.versions.slice(0, S.pjAll === d.id || d.versions.length === 3 ? undefined : 2).map((v) => row(`data-pjv="${esc(v.id)}"`, plainIcon(PI.version), v.name, [v.by, timeWord(v.at)].filter(Boolean).join(', '))).join('') || none('No changes yet.')) + (S.pjAll !== d.id && d.versions.length > 3 ? row('data-pjall="1"', plainIcon(PI.version), `Show all ${d.versions.length}`, '', I.right) : ''));
}
// A change, tapped: what it was for, and going back to it.
function openVersion(id) {
  const d = S.pj, i = d.versions.findIndex((x) => x.id === id), v = d.versions[i];
  if (!v) return;
  upSheet(`<h3>${esc(v.name)}</h3><p>${esc([v.by, timeWord(v.at)].filter(Boolean).join(', '))}${v.about ? `<br><br>${esc(v.about)}` : ''}</p>${i || d.pylon ? `<div class="bs"><button class="bt soft" data-pjback="${esc(v.id)}"${d.busy ? ' disabled' : ''}>${d.busy ? `When ${esc(d.busy)} is done` : d.pylon ? 'Undo and reopen Pylon' : 'Go back to this'}</button></div>` : ''}`);
}
// A file, tapped: brought here first, then Open hands it to the phone.
async function openPjFile(f) {
  S.pjFile = null;
  upSheet(`<h3>${esc(f.name)}</h3><p>${esc(f.about || dayWord(f.at))}</p><div class="bs"><button class="bt p" data-do="open" disabled>Open</button></div>`);
  const b = $('.sh [data-do="open"]'), parts = [];
  try {
    for (let from = 0, size = 1; from < size;) {
      const p = await pjCall('bytes', { rel: f.rel, from });
      if (!b.isConnected) return;
      const d = Uint8Array.from(atob(p.d), (c) => c.charCodeAt(0));
      size = p.size; from += d.length; parts.push(d);
      if (!d.length) break;
      b.textContent = from < size ? `${Math.round(from / size * 100)}%` : 'Open';
    }
    S.pjFile = new File(parts, f.name, { type: KINDS[(/\.(\w+)$/.exec(f.name) || [])[1]] || 'application/octet-stream' });
    b.disabled = false; b.textContent = 'Open';
  } catch (e) { if (b.isConnected) { closeSheet(); drop(e.message); } }
}
function newPjAgent() {
  upSheet('<h3>New agent</h3><form class="pjnew"><input id="pjname" type="text" placeholder="Name" aria-label="Name" maxlength="60" autocomplete="off"><input id="pjabout" type="text" placeholder="What it’s for" aria-label="What it’s for" maxlength="300" autocomplete="off"><button class="bt p" type="submit">Create agent</button></form>');
  $('#pjname').focus();
}
async function makePjAgent() {
  const name = $('#pjname').value.trim(), b = $('.pjnew .bt');
  if (!name) { $('#pjname').focus(); return; }
  b.disabled = true;
  try { const r = await pjCall('agent', { name, about: $('#pjabout').value.trim() }); if (inPj()) go(r.id); } catch (e) { b.disabled = false; drop(e.message); }
}
async function addPjFiles(list) {
  if (!list.length || S.pjAdding) return;
  const id = inPj(), rel = pjRel(), again = () => { if (S.page === 'project' && S.pj) drawPj(); };
  S.pjAdding = true; adding++; again();
  try {
    const ids = [];
    for (const f of list) {
      if (f.size > 50e6) throw new Error(`${f.name} is over 50 MB.`);
      const k = rand(6), data = await f.arrayBuffer(); ids.push(k);
      for (let i = 0; i === 0 || i < data.byteLength; i += PIECE) await call('file', { f: k, first: !i, last: i + PIECE >= data.byteLength, name: f.name, type: f.type, d: b64(data.slice(i, i + PIECE)) });
    }
    const n = await call('project', { does: 'add', id, rel, files: ids });
    drop(n ? `Added ${n === 1 ? '1 file' : `${n} files`}.` : 'Those can’t be added.');
  } catch (e) { drop(e.message); }
  S.pjAdding = false; adding--; again();
  if (inPj() === id) lookPj();
}

/* ---------- A conversation ---------- */
const bar = (n) => `<div class="tb"><button class="ib" data-do="back" aria-label="Back">${I.back}</button><span class="n">${n ? mark(n) : ''}<span class="c"><b>${esc(n)}</b><small hidden></small></span></span></div>`;
const picBox = (k, n, what, cls, name) => `<button class="${cls}" data-pic="${esc(k)}:${n}:${what}" data-as="${esc(name)}" aria-label="Show the picture large"></button>`;
const fileHtml = (f, k, n) => (f.img ? picBox(k, n, 'file', 'pic', f.name) : attOne(fileOne(f, k, n)));
// What's attached, as on the Mac (ui/pages/family.js). Their apps' own icons; a picture comes after (fillPics).
const APP_OF = { design: 'designs', note: 'notes', sheet: 'sheets', video: 'videos', dashboard: 'dashboards', event: 'calendar', doc: 'files', app: 'builder' };
const appIcon = (kind) => (APP_OF[kind] ? `<img src="${esc(APPS.uri(APP_OF[kind], true))}" alt="">` : '');
const fileOne = (f, k, n) => ({ name: f.name, pic: !!f.img, attrs: f.img ? `data-pic="${esc(k)}:${n}:file"` : `data-see="${esc(k)}:${n}:file" data-name="${esc(f.name)}"` });
function thingOne(x, k, n) {
  const w = /(can’t be found|archived)$/.exec(x.sub || ''), at1 = `${esc(k)}:${n}:thing`, pic = !!x.pic && !(w && w[1] !== 'archived') && (x.kind === 'pic' || /\.(png|jpe?g|gif|webp|heic)$/i.test(x.name));
  return { name: x.name, note: w ? w[1] : x.note || '', off: !!w && w[1] !== 'archived', dim: !!w, icon: appIcon(x.kind), pic, attrs: pic ? `data-pic="${at1}"` : `data-see="${at1}" data-name="${esc(x.name)}"` };
}
// Its sounds, a row each in one box; how long each is, and its shape, come after (fillSounds).
const heardRow = (x, n) => { const f = x.files[n]; return soundRow(`${x.k}:${n}:file`, f.name, S.auds.get(`${at()}:${x.k}:${n}:file`), { open: `data-see="${esc(x.k)}:${n}:file" data-name="${esc(f.name)}"`, full: twins(x.files.filter((y) => y.aud).map((y) => y.name), f.name) }); };
const heardOf = (x) => soundBox((x.files || []).map((f, n) => (f.aud ? heardRow(x, n) : '')).filter(Boolean));
// more: in one row, with what "+2" does; else all of them (big: the pictures large).
function things(x, more, big) {
  const l = (x.files || []).map((f, n) => [f, n]).filter(([f]) => !f.aud), of = (y) => y.map(([f, n]) => fileOne(f, x.k, n)), cards = (x.things || []).map((y, n) => thingOne(y, x.k, n));
  // In an agent's message, and what it made: its sounds, then the rest. Under an answer: pictures, sounds, the other files.
  if (x.t === 'msg' || cards.length) return heardOf(x) + attRow(cards.concat(of(l)), { more, big });
  return l.filter(([f]) => f.img).map(([f, n]) => fileHtml(f, x.k, n)).join('') + heardOf(x) + attRow(of(l.filter(([f]) => !f.img)));
}
/* A command the agent suggested (ui/pages/runcard.js), on a card with Run, then one row. The Mac says how it stands (S.talk.runs); it's
   told which card, never the words. */
const runOf = (at1, n) => ((S.talk && S.talk.runs) || []).find((r) => r.at === at1 && r.n === n);
function sayHtml(x) {
  let n = -1; const l = shells(x.text);
  // Its words before a card, the card, its words after.
  const h = md(loose(x.text)).replace(/<pre class="mdpre" data-sh>[\s\S]*?<\/pre>/g, (all) => { n++; return l[n] && runOf(x.k, n) ? `</div><div class="runcard" data-rc="${esc(x.k)}:${n}"></div><div class="say">` : all; });
  return `<div class="say">${h}</div>`.replace(/<div class="say">\s*<\/div>/g, '');
}
const span = (ms) => { const s = Math.max(0, Math.floor(ms / 1000)), h = Math.floor(s / 3600), two = (n) => String(n).padStart(2, '0'); return h ? `${h}:${two(Math.floor(s / 60) % 60)}:${two(s % 60)}` : `${Math.floor(s / 60)}:${two(s % 60)}`; };
const going = (r) => r.state === 'running' || r.state === 'waiting';
const runWord = (r) => ({ running: `Running on ${mac()}`, waiting: 'Waiting for you', done: 'Done', failed: 'Failed', stopped: 'Stopped' }[r.state] || `Run this on ${mac()}?`);
const runTime = (r) => (going(r) ? `<time data-run="${r.since}">${span(now() - r.since)}</time>` : r.state === 'failed' ? `<time>exit ${esc(r.code)}</time>` : r.ms ? `<time>${span(r.ms)}</time>` : '');
const stopWord = (r) => (r.force ? 'Force stop' : r.stop ? 'Stopping…' : 'Stop'), stopOff = (r) => (r.stop && !r.force ? ' disabled' : '');
function drawRuns() {
  for (const b of app.querySelectorAll('[data-rc]')) {
    const key = b.dataset.rc, [k, n] = key.split(':'), r = runOf(k, Number(n)), x = S.talk.items.find((y) => y.k === k), c = x && shells(x.text)[Number(n)];
    if (!r || !c) continue;
    const at1 = esc(key), tail = b.querySelector('.rcout pre');
    const { look, html } = runHtml({ shown: c.shown, cmd: c.cmd, state: S.off && r.state === 'running' ? 'waiting' : r.state, open: S.open.has(`${r.state ? 'row' : 'card'} ${key}`), full: S.open.has(`at ${key}`), wait: S.running === key,
      when: S.off && going(r) ? '' : r.state === 'running' ? `<time data-ran="${r.since}"></time>` : r.state === 'done' ? (r.since ? `<time data-ago="${r.since}"></time>` : '') : r.state && esc(runWord(r)), // (an older Pylon on the Mac doesn't say when)
      copy: `data-rcopy="${at1}"`, run: `data-rgo="${at1}"`, more: `data-ropen="${at1}"`, at: `data-rat="${at1}"`, act: `<button class="rcword" data-rstop="${at1}"${stopOff(r)}>${stopWord(r)}</button>`, off: offOf(S.talk) ? `Run when ${esc(offOf(S.talk).who)} is on` : '',
      out: r.tail ? `<button class="rcout" data-rout="${at1}"><pre></pre><span class="all">All output${I.right}</span></button>` : '' });
    let to = b;
    if (b._html !== html) {
      to = el(`<div class="runcard" data-rc="${at1}" data-look="${look}" data-state="${r.state}">${html}</div>`); to._html = html;
      const had = document.activeElement !== document.body && b.contains(document.activeElement);
      const words = (y) => y.querySelector('.rcwords'), x0 = words(b) && words(b).textContent === words(to).textContent ? words(b).scrollLeft : 0;
      b.replaceWith(to);
      if (x0) words(to).scrollLeft = x0; // (drawn again: it stays as far along as it was)
      if (had) { const f = to.querySelector('.rcwords[role=button], .rcgo'); if (f) f.focus({ preventScroll: true }); }
    }
    const pre = to === b ? tail : to.querySelector('.rcout pre');
    if (pre && pre.textContent !== r.tail) pre.textContent = r.tail;
    const ago1 = to.querySelector('[data-ago]'); if (ago1) ago1.textContent = agoOf(r.since);
  }
  runTicks();
}
const runTicks = () => { for (const i of app.querySelectorAll('[data-ran]')) i.textContent = lasting(now() - Number(i.dataset.ran)); };
const runMoves = runMover({ holder: () => $('.cv'), scroller: () => $('.scroll'), key: (x) => x.dataset.rc, still, takes, fade: FADE });
// Tapped: all of it, and the end of what it printed. The row stays where it is, and what's under it makes way.
// what: 'at', its folder; else all of it.
function openRun(key, what) {
  const k = `${what || ((cardAt(key).r || {}).state ? 'row' : 'card')} ${key}`, was = runMoves.was(), sc = $('.scroll');
  if (S.open.has(k)) S.open.delete(k); else S.open.add(k);
  drawRuns();
  S.end = sc.scrollHeight - sc.clientHeight - sc.scrollTop < 60;
  if (S.end) sc.scrollTop = sc.scrollHeight;
  runMoves.go(was);
}
const cardAt = (key) => { const [k, n] = key.split(':'); return { at: k, n: Number(n), r: runOf(k, Number(n)) }; };
async function runDo(key, does) {
  const { at: at1, n, r } = cardAt(key), id = S.talk.id;
  if (!r || S.running) return;
  if (!S.up) { drop(does === 'start' ? `Not connected to ${mac()}. Nothing was run.` : `Not connected to ${mac()}. It goes on there.`); return; }
  if (does === 'start') { S.running = key; drawRuns(); }
  try {
    const x = await call('run', { id, does, at: at1, n, h: r.h });
    if (x.gone) { drop('That command changed. Look at it again.'); look(); } else if (x.busy) drop(`The terminal on ${mac()} is still running a command.`); else if (!x.ok && does === 'start') drop('It couldn’t be started. Try again.');
  } catch (e) { drop(S.up ? e.message : does === 'start' ? 'The connection was lost. The card says whether it ran, once it’s back.' : 'The connection was lost.'); }
  if (does === 'start') { S.running = ''; drawRuns(); }
}
async function runSay(yes) {
  const c = S.card, id = S.talk.id;
  if (!c || S.busy === c.q) return;
  if (!S.up) { drop(`Not connected to ${mac()}. Your answer wasn’t sent.`); return; }
  went(c.q);
  try { const x = await call('run', { id, does: yes ? 'yes' : 'no', q: c.q }); if (!x.ok) drop('It asks something else by now.'); } catch (e) { drop(S.up ? e.message : 'The connection was lost. Check whether your answer went.'); back(c.q); return; }
  setTimeout(() => back(c.q), 1500);
}
// All it printed, over the conversation; while it runs, as it goes on.
function openOut(key) {
  const V = S.see = { x: { out: key }, out: key };
  app.append(el(`<div class="see" role="dialog" aria-label="Output"><div class="tb"><button class="ib" data-do="back" aria-label="Back">${I.back}</button><span class="t2"><b>Output</b><small></small></span></div><div class="lk"><div class="pt2"><span class="spin"></span></div></div><div class="bot rb" hidden></div></div>`));
  V.end = true; $('.see .lk').addEventListener('scroll', (e) => { const b = e.target; V.end = b.scrollHeight - b.clientHeight - b.scrollTop < 60; }, { passive: true });
  outWords(); outLoad(V);
}
function outWords() {
  const V = S.see, r = V && V.out && cardAt(V.out).r;
  if (!r) return;
  $('.see small').innerHTML = `${esc(runWord(r))}${r.state === 'failed' ? ` · exit ${esc(r.code)}` : ` · ${runTime(r)}`}`;
  const b = $('.see .rb'), on = going(r); b.hidden = !on; b.innerHTML = on ? `<button class="bt soft big" data-rstop="${esc(V.out)}"${stopOff(r)}>${I.halt}${stopWord(r)}</button>` : '';
}
async function outLoad(V) {
  if (S.see !== V) return;
  if (V.busy) { V.again = true; return; }
  V.busy = true;
  const { at: at1, n } = cardAt(V.out);
  let x = null;
  try { x = await call('run', { id: at(), does: 'out', at: at1, n }); } catch (e) { x = V.got ? null : { why: S.up ? e.message : `Not connected to ${mac()}. Try again when it’s back.` }; }
  V.busy = false;
  if (S.see !== V) return;
  if (x) {
    V.got = !x.why && !x.gone;
    const c = S.talk.items.find((y) => y.k === at1), shown1 = c && shells(c.text)[n];
    $('.see .pt2').innerHTML = V.got ? `<b>$ ${esc(((shown1 && shown1.shown) || x.cmd))}</b>\n<span>${x.cut ? `…\n` : ''}${esc(x.text)}</span>` : `<span>${esc(x.why || 'That isn’t there any more.')}</span>`;
    const lk = $('.see .lk'); if (V.end) lk.scrollTop = lk.scrollHeight;
  }
  if (V.again) { V.again = false; setTimeout(() => outLoad(V), 400); }
}
// The card of another agent, under the words that speak of it: answered here as in its own conversation.
// (A key, a payment, a sign-in or a step on a page: there.) Over, it's a line in its place.
// What a card shows: a picture left of each answer (a tap makes it large, a tap on the words answers), and the one
// thing it's about, as a row that opens it. Their pictures come by the card: whose it is, its question, which one.
const cardPic = (id, q, n, what) => `${esc([id, q, n, what].join('|'))}`;
const seenPick = (c) => c.options.length > 1 && c.options.every((o) => o.pic);
const aboutHtml = (c, id) => attRow((c.about || []).map((x, n) => { const k = cardPic(id, c.q, n, 'about'), pic = x.kind === 'pic' && !!x.pic; return { name: x.name, icon: x.kind === 'pic' ? FAM_ICON.pic : appIcon(x.kind), pic, still: x.still, attrs: `data-csee="${k}" data-name="${esc(x.name)}"${pic ? ` data-cpic="${k}"` : ''}` }; }), { big: true });
const opsHtml = (c, id, on, attr, wait) => `<div class="ops">${c.options.map((o, i) => {
  const sel = on.has(i), t = `<span class="c"><b>${esc(o.label)}</b>${o.what ? `<small>${esc(o.what)}</small>` : ''}</span>${c.multi ? `<span class="ck">${I.tick(16)}</span>` : `<span class="sd">${I.tick(18)}</span>`}`, press = `${attr}="${i}" ${c.multi ? `aria-pressed="${sel}"` : ''} ${wait || ''}`;
  if (!seenPick(c)) return `<button class="op${sel ? ' on' : ''}" ${press}>${t}</button>`;
  const k = cardPic(id, c.q, i, 'answer');
  return `<div class="op fop${sel ? ' on' : ''}"><button class="fpc" data-csee="${k}" data-name="${esc(o.label)}" data-cpic="${k}" aria-label="Show ${esc(o.label)} large"></button><button class="fw" ${press}>${t}</button></div>`;
}).join('')}</div>`;
// In your own words, on the card itself. Kept like the message box's: words with the drafts, files beside them,
// under the question's own key. They go with an answer that's tapped. (c.own: a Mac that takes them so.)
const ownKey = (q) => `q:${q}`, ownHas = (q) => !!((S.drafts[ownKey(q)] || '').trim() || (S.files[ownKey(q)] || []).length);
const ownPics = (q) => (S.files[ownKey(q)] || []).map((f, i) => `<div>${f.url ? `<img src="${esc(f.url)}" alt="">` : `<span>${esc(f.name)}</span>`}<button class="rm" data-orm="${i}" aria-label="Remove ${esc(f.name)}"><i>${I.x(14)}</i></button></div>`).join('');
// send: with several to pick, the attributes of the word that sends them: beside its box.
function ownHtml(c, wait, send) {
  const go = c.multi && send ? doWord('Send', 'yes', `${send} ${wait || ''}`) : '';
  if (!c.own) return go ? cardEnd('', go) : '';
  const hint = c.options.length ? 'Or reply in your own words' : 'Your answer', l = ownPics(c.q);
  const box = `<div class="pown" data-own="${esc(c.q)}"><div class="pics"${l ? '' : ' hidden'}>${l}</div><div class="pln"><textarea class="ptx" rows="1" placeholder="${hint}" aria-label="${hint}" enterkeyhint="enter" ${wait || ''}>${esc(S.drafts[ownKey(c.q)] || '')}</textarea><button class="ib" data-oadd aria-label="Add a photo or file" ${wait || ''}>${I.plus}</button>${go ? '' : `<button class="snd" data-osend aria-label="Send"${ownHas(c.q) ? '' : ' hidden'} ${wait || ''}><span>${I.send}</span></button>`}</div></div>`;
  return go ? `<div class="powns">${box}${go}</div>` : box;
}
// Around drawing cards anew: the keyboard stays where it was. → what puts it back.
function ownStay() {
  const t = document.activeElement, q = t && t.matches('.pown textarea') && t.closest('.pown').dataset.own, a = q && t.selectionStart, b = q && t.selectionEnd;
  return () => { const n = q && document.activeElement !== t && app.querySelector(`.pown[data-own="${CSS.escape(q)}"] textarea`); if (n && !n.disabled) { n.focus({ preventScroll: true }); n.setSelectionRange(a, b); } };
}
const ownGrow = (t) => { t.style.height = '44px'; if (t.value) t.style.height = `${Math.min(160, Math.max(44, t.scrollHeight))}px`; };
const sendShow = (b, q) => { const x = b.querySelector('.snd'); if (x) x.hidden = !ownHas(q); }; // (with several to pick there's a word for it)
function ownDraw(q) { for (const b of app.querySelectorAll(`.pown[data-own="${CSS.escape(q)}"]`)) { const l = ownPics(q), x = b.querySelector('.pics'); x.innerHTML = l; x.hidden = !l; sendShow(b, q); ownGrow(b.querySelector('textarea')); } }
// An arrow sends all that's written for the question: what's in the message box too, when that one answers it (S.boxQ), before
// the card's own. (An answer tapped leaves the box: a message may be half written there.)
const boxHas = (q) => !!S.boxQ && S.boxQ.q === q && !!S.boxQ.own && !!(draft().trim() || (S.files[S.talk.id] || []).length);
// → false: more files than go in one.
function boxToo(q) {
  if (!boxHas(q)) return true;
  const id = S.talk.id, k = ownKey(q), files = (S.files[id] || []).concat(S.files[k] || []), sc = $('.scroll'), top = sc.scrollTop, high = barHigh();
  if (files.length > FILES) { drop(`Up to ${FILES} files in one message.`); return false; }
  S.drafts[k] = [draft().trim(), (S.drafts[k] || '').trim()].filter(Boolean).join('\n');
  if (files.length) S.files[k] = files;
  boxEmpty(id);
  if (S.end) sc.scrollTop = sc.scrollHeight;
  writing.rise(S.end ? sc.scrollTop - top : 0, Math.max(0, high - barHigh()));
  return true;
}
const barHigh = () => $('.box').offsetHeight - (writing.high() || 0);
function boxEmpty(id) { delete S.files[id]; delete S.drafts[id]; saveDrafts(); $('#text').value = ''; grow(); drawPics(); }
// Words, files and what was picked, as one message: it waits like any other while the Mac is away.
// ask: the question it answers. (With a password in what's typed, the message on its way doesn't show it.)
function ownSend(id, q, picked, ask) {
  const k = ownKey(q), files = S.files[k] || [], m = { mid: rand(9), id, own: true, picked, ask, text: (S.drafts[k] || '').trim(), files: files.map(({ name: n, type, data }) => ({ name: n, type, data })), q, off: !S.up, at: Date.now() };
  for (const f of files) if (f.url) URL.revokeObjectURL(f.url);
  delete S.files[k]; delete S.drafts[k]; saveDrafts();
  S.out.push(m); db('readwrite', (st) => st.put(m)).then((x) => { m.safe = x === m.mid; });
  const here = S.page === 'talk' && S.talk && S.talk.id === id;
  if (here && S.up && S.card && S.card.q === q) {
    const wait = () => setTimeout(() => { if (S.up && S.out.includes(m) && !m.gone) wait(); else back(q); }, 1500); // (as long as it's on its way)
    went(q); wait();
  } else { NEAR.delete(q); ownDraw(q); if (here) drawCard(); } // (m.off: answered while the Mac is away; its card goes, its words stand in the conversation)
  if (here) { S.end = true; const were = answers(); drawTail(); answersCome(were); } else if (!S.up) drop(`Your answer goes when ${mac()} is on.`);
  pump(); mail.soon();
}
const NEAR = new Map(); // the question → what's ticked, in one with several to pick
const picks = (q) => { if (!NEAR.has(q)) NEAR.set(q, new Set()); return NEAR.get(q); };
const labels = (c) => [...picks(c.q)].sort((m, n) => m - n).map((n) => c.options[n].label);
const detailOf = (c) => (c.detail && c.mono ? `<div class="d mono">${esc(c.detail)}</div>` : '') + ((l) => (l.length ? `<div class="d">${esc(l.join('\n'))}</div>` : ''))([c.mono ? '' : c.detail, c.for].filter(Boolean)); // (for: whose setup it is)
const endOf = (detail, about, words) => (about ? detail + about + cardEnd('', words) : cardEnd(detail, words));
const yesNo = (c, no, yes) => doWord(c.no, 'no', no) + doWord(c.yes, c.risky ? 'bad' : 'yes', yes);
function needHtml(x) {
  const c = x.card, on = NEAR.get(x.card && x.card.q) || new Set();
  if (!c) return didRow({ cls: 'said', sign: 'ok', html: `<span><b>${esc(x.who)}</b> · ${esc(x.said)}</span>` });
  const h = `<div class="ask near" data-q="${esc(c.q)}"><div class="in"><div class="q">${c.for ? '' : `<span>${esc(x.who)} · </span>`}${c.risky ? '<i>Risky</i><span> · </span>' : ''}${esc(c.title)}</div>`, detail = detailOf(c.k === 'mac' ? { for: c.for } : c), about = aboutHtml(c, x.id);
  if (c.k === 'question' && (c.options.length || c.own)) return `${h}${detail}${about}${opsHtml(c, x.id, on, 'data-near')}${ownHtml(c, '', 'data-near="send"')}</div></div>`;
  return h + endOf(detail, about, c.k === 'approve' ? yesNo(c, 'data-near="deny"', 'data-near="allow"') : doWord('Open', 'yes', `data-visit="${esc(x.id)}"`)) + '</div></div>';
}
// The row's own arrow: whose card it's on, and what's ticked there.
function ownGo(b) {
  const q = b.dataset.own;
  if (!ownHas(q)) return;
  if (!b.closest('.near')) { const c = S.card; if (c && c.q === q && boxToo(q)) ownSend(c.id, q, labels(c), c.title); return; }
  const x = (voice.V.call || {}).card, c = x && x.card;
  if (c) ownSend(x.id, q, labels(c), c.title);
}
const cardFresh = nextCard(() => $('#card .stk'), () => $('#card').dataset.q);
const nearHeld = steady('.near', (x) => x.dataset.q);
async function nearDo(b) {
  const x = (voice.V.call || {}).card, c = x && x.card, v = b.dataset.near;
  if (!c || nearHeld(b.closest('.near'))) return;
  const on = NEAR.get(c.q) || new Set(), i = Number(v);
  let a = { choice: v };
  if (c.k === 'question') {
    if (c.multi && v !== 'send') { if (on.has(i)) on.delete(i); else on.add(i); NEAR.set(c.q, on); b.closest('.op').classList.toggle('on', on.has(i)); b.setAttribute('aria-pressed', on.has(i)); return; }
    if (c.multi && !on.size && !ownHas(c.q)) { drop('Pick at least one.'); return; }
    a = { choice: 'answer', picked: c.multi ? [...on].sort((p, q) => p - q).map((n) => c.options[n].label) : [c.options[i].label] };
    if (ownHas(c.q) || !S.up) { ownSend(x.id, c.q, a.picked, c.title); return; }
  }
  if (!S.up) { drop(`Not connected to ${mac()}. Your answer wasn’t sent.`); return; }
  const bs = [...b.closest('.ask').querySelectorAll('button')];
  for (const y of bs) y.disabled = true;
  try { await call('answer', Object.assign({ id: x.id, q: c.q }, a)); } catch (e) { drop(S.up ? e.message : 'The connection was lost. Check whether your answer went.'); }
  setTimeout(() => { for (const y of bs) y.disabled = false; }, 1500); // (what it did comes by itself)
}
function itemHtml(x) {
  const open = S.open.has(x.k);
  if (x.t === 'you') return `${(x.files || []).length ? `<div class="yf">${x.files.map((f, n) => fileHtml(f, x.k, n)).join('')}</div>` : ''}${x.text || x.re ? `<div class="you">${x.by ? `<small>${esc(x.by)}</small>` : ''}${x.on || x.re ? `<small>${esc(x.re || `On ${x.on}`)}</small>` : ''}${esc(x.text)}</div>` : ''}`;
  if (x.t === 'say') return sayHtml(x);
  if (x.t === 'msg') {
    const g = gist(x.text), at1 = `data-open="${esc(x.k)}"`, long = x.to || x.line || isLong(x.text, 5, 42);
    if (x.line && !open) return `<button class="wl" ${at1} aria-expanded="false"><span>Wrote to ${esc(x.who)}: ${esc(noHash(g.first) || [].concat(x.things || [], x.files || []).map((y) => y.name).join(', '))}</span></button>`;
    if (x.to && !open) return `<button class="fm-row" ${at1} aria-expanded="false">${FAM_ICON.go}<b>To ${esc(x.who)}</b><span class="fm-x">${esc(g.first || [].concat(x.things || [], x.files || []).map((y) => y.name).join(', '))}</span>${FAM_ICON.down}</button>`;
    return msgBox({ press: at1, mark: famMark(x.who), name: `<b class="fm-name">${x.to ? '<i>To</i> ' : ''}${esc(x.who)}</b>`, job: jobName(x.job), time: timeOf(x.at), fold: at1, long, open, html: open || !long ? md(loose(x.text)) : '', first: g.first, rest: g.rest, atts: things(x, open ? '' : at1, open) });
  }
  // A turn that's over, its work in one line; opened, it says when that was (nothing can be pointed at here).
  if (x.t === 'step') return stepHtml(x);
  if (x.t === 'compacted') return `<div class="cpl"><span>${compactSays(x.at, timeOf)}</span></div>`;
  if (x.t === 'row') return `<div class="wl"><span>${esc(x.text)}</span>${x.bad ? '<i class="bad">failed</i>' : ''}</div>`;
  if (x.t === 'fold') { const up = open && folds.has(x.k); return `<button class="wl sum" data-fold="${esc(x.k)}" aria-expanded="${up}"><span>${esc(x.text)}</span>${up && x.at && !x.on ? `<i>· ${agoOf(x.at) === 'now' ? 'just now' : `${agoOf(x.at)} ago`}</i>` : ''}${FAM_ICON.right}</button>`; }
  if (x.t === 'did') {
    if (x.sign) return didRow({ sign: x.sign, html: `<span>${esc(x.text)}${x.bad ? '<em>failed</em>' : ''}</span>` });
    const t = `<span>${esc(x.text)}</span>${x.bad ? `<i class="bad">${x.list.length ? `${x.bad} failed` : 'failed'}</i>` : ''}`;
    return x.list.length ? `<button class="wl" data-open="${esc(x.k)}" aria-expanded="${open}">${t}</button>${open ? `<ul class="dl">${x.list.map((l) => `<li>${l.k ? itemHtml(l) : esc(l)}</li>`).join('')}</ul>` : ''}` : `<div class="wl">${t}</div>`;
  }
  if (x.t === 'setup') return setRow(x, x.set, x.set && x.set.go ? `data-go="${esc(x.task)}"` : '');
  if (x.t === 'things') return things(x, open ? '' : `data-open="${esc(x.k)}"`);
  if (x.t === 'need') return x.card ? '' : needHtml(x); // (while it waits it's over the box: drawCard)
  return `<div class="meta${x.bad ? ' bad' : ''}">${esc(x.text)}</div>`;
}
// A step under a turn's line: what the agent said, or was told, and in it what it did then (a tap shows that).
function stepHtml({ k, x, in: did }) {
  const open = S.open.has(x.t === 'msg' ? x.k : k), inner = did.length ? `<div class="wlin">${did.map(itemHtml).join('')}</div>` : '', first = () => esc(noHash(gist(x.text).first) || [].concat(x.things || [], x.files || []).map((y) => y.name).join(', '));
  if (x.t === 'msg' && !x.to) return `<div class="wst">${open ? itemHtml(x) + inner : `<button class="wsay" data-open="${esc(x.k)}" aria-expanded="false">${esc(x.who)}: ${first()}</button>`}</div>`;
  if (x.t === 'compacted') return `<div class="wst"><div class="wsay">${compactSays(x.at, timeOf)}</div></div>`;
  if (x.t === 'say') return `<div class="wst"><div class="say wsay"${did.length ? ` data-open="${esc(k)}" role="button" aria-expanded="${open}"` : ''}>${md(loose(x.text))}</div>${open ? inner : ''}</div>`;
  return `<div class="wst">${x.t === 'row' ? `<div class="wsay">${esc(x.text)}${x.bad ? '<i class="bad">failed</i>' : ''}</div>` : itemHtml(x)}</div>`;
}
const group = (x) => { const d = document.createElement('div'); d.className = 'list-in'; d.dataset.k = x.k; d.innerHTML = itemHtml(x); return d; };
// Its words as they're written (phone/saying.js).
const writing = writer({ $, S, folds: () => folds, sent: () => sentMoves, box: (px) => boxHigh(px), html: (text) => md(loose(text)), now, rested: () => folds.soon(), drawn: (k) => { folds.soon(); const g = $(`#items > [data-k="${CSS.escape(k)}"]`), x = S.talk && S.talk.items.find((y) => y.k === k); if (!g || !x) return; const d = document.createElement('div'); d.innerHTML = itemHtml(x); const is = g.cloneNode(true); for (const y of is.children) { y.removeAttribute('style'); y.classList.remove('past'); } if (is.innerHTML !== d.innerHTML) { g.replaceChildren(...d.childNodes); folds.gray(); drawRuns(); fillPics(); fillSounds(); } } });
// A message under words that are still coming in stays where it is.
const sentMoves = sentMover({ holder: () => $('.cv'), rows: () => app.querySelectorAll('#items > :nth-last-child(-n+6) > :is(.you, .yf), #tail > :is(.you, .yf, .meta)'), now: () => writing.onNow(), even: () => writing.even(), pace: evenPace, still });
// The box gets smaller from the top, and what stands on it comes down with it: the room it takes is already the smaller one.
function boxHigh(px) {
  const b = $('.dock > .box'), n = px ? px.toFixed(2) : '';
  if (!b || (b.dataset.high || '') === n) return;
  b.dataset.high = n;
  b.style.marginTop = n && `-${n}px`; b.style.paddingTop = n && `calc(2px + ${n}px)`;
  for (const x of [$('#rowat'), $('.dock > .mc')]) if (x) x.style.translate = n && `0 -${n}px`;
}
// The work of a turn in one line (phone/fold.js).
const folds = folder({ $, S, glide: (n) => writing.glide(n), rise: (n) => writing.rise(n), tight: () => sentMoves.room(0), call, writing, draw: (f) => drawTalk(-1, f), lost: (e) => drop(S.up ? e.message : `Not connected to ${mac()}. Try again when it’s back.`) });
// The row under a message, once it's tapped; another tap takes it away (ui/pages/msgrow.js). What a tap does already, it still does.
const ownRows = rowUnder({ holder: () => (S.page === 'talk' ? $('.cv') : null), still, fade: FADE, said: (ok) => drop(ok ? 'Copied.' : 'Couldn’t copy it.'), of: (e) => {
  const w = e.dataset.w, m = w === undefined ? null : S.tail[w], g = e.closest('#items > [data-k]'), x = g && folds.item(g.dataset.k), y = x && x.t === 'step' ? x.x : x, b = e.matches('.fm-msg') && e.querySelector('[data-open]'), k = b && b.dataset.open;
  const z = m || (!y || !k || y.k === k ? y : folds.item(k) || [...(x.in || []), ...(y.list || [])].find((l) => l.k === k));
  if (!z || !(m || ['you', 'say', 'msg'].includes(z.t)) || (!m && z.t === 'say' && !folds.over(z.k))) return null;
  return { key: m ? `w${w}` : `k${z.k}`, when: z.at ? esc(timeOf(z.at)) : '', text: e.matches('.yf') ? '' : z.text || z.re || '', html: e.matches('.say, .fm-msg') ? (s) => md(loose(s)) : null };
} });
function ownTap(e) {
  if (S.page !== 'talk' || e.target.closest('a, button, input, textarea, [role="button"], [data-open], .runcard') || !getSelection().isCollapsed) return;
  ownRows.point(ownRows.has(e.target) ? null : e.target);
}
function buildTalk() {
  page('talk', `${bar(S.talk.name)}<div class="scroll"><div class="cvc"><div class="cv"><button class="bt q earlier" data-do="earlier" hidden>Show earlier</button><div class="list-in" id="items"></div><div class="list-in" id="writing"></div><div class="list-in" id="tail"></div></div></div><div id="room"></div></div><div class="dock"><div id="rowat"></div><button class="talk mc" data-do="voice" aria-label="Talk to ${esc(S.talk.name)}">${I.mic(20)}Talk</button><div id="vb"></div><div id="card"></div><div id="dmove" aria-hidden="true"></div><div class="box"><div class="pics" hidden></div><div class="ln"><button class="ib" data-do="attach" aria-label="Add a photo or file">${I.plus}</button><textarea id="text" rows="1" enterkeyhint="enter"></textarea><button class="snd o" data-do="send" aria-label="Send"><span>${I.send}</span></button></div></div><input type="file" id="file" multiple hidden></div>`);
  app.dataset.id = S.talk.id;
  $('#text').value = S.drafts[S.talk.id] || '';
  const sc = $('.scroll');
  S.end = true; S.rowOf = ''; sentMoves.end(); sentMoves.room(0);
  // Away from the end only when it's scrolled there, not when the page itself got longer or shorter. A finger that moves it up
  // is away at once, or what comes in would pull against it; let go where it began, it follows again.
  let top = 0, size = 0, down = false, hand = -1e9, restT = 0;
  const left = () => sc.scrollHeight - sc.clientHeight - sc.scrollTop, byHand = () => down || performance.now() - hand < 300;
  const rests = () => { clearTimeout(restT); restT = setTimeout(() => { if (!down && left() <= 8) S.end = !S.room.on(); }, 320); };
  // (The end of a touch goes to what it began on, also once that was drawn again and is no longer in the page: listened for there too.)
  const ENDS = ['touchend', 'touchcancel'];
  const lifted = (x) => {
    if (x.touches && x.touches.length) return;
    if (x.currentTarget !== sc) for (const e of ENDS) x.currentTarget.removeEventListener(e, lifted);
    down = false; hand = performance.now(); rests();
  };
  sc.addEventListener('touchstart', (x) => { down = true; if (x.target !== sc) for (const e of ENDS) x.target.addEventListener(e, lifted, { passive: true }); }, { passive: true });
  for (const e of ENDS) sc.addEventListener(e, lifted, { passive: true });
  sc.addEventListener('wheel', () => { hand = performance.now(); rests(); }, { passive: true });
  S.room = deckScroll(sc, $('#room'), {
    may: () => !!S.card && !S.done && !(document.activeElement && document.activeElement.matches('#card :is(textarea, input)')),
    fold: () => { S.end = false; deckDo('fold'); }, end: () => { const y = sc.scrollTop; S.end = true; sc.scrollTop = sc.scrollHeight; writing.glide(sc.scrollTop - y); },
  });
  swipes($('#card')); rowTaps(sc);
  sc.addEventListener('scroll', () => {
    const n = sc.scrollHeight - sc.clientHeight;
    if (byHand() && sc.scrollTop < top && n - sc.scrollTop > 1) { S.end = false; if (!down) hand = performance.now(); rests(); } // (it goes on after the finger is up)
    else if (n - sc.scrollTop < 60) { if (S.end || !byHand() || sc.scrollTop > top) S.end = !S.room.on(); } else if (n === size && sc.scrollTop < top) S.end = false;
    top = sc.scrollTop; size = n;
  }, { passive: true });
  for (const e of ['touchmove', 'wheel']) sc.addEventListener(e, writing.held, { passive: true });
  // What grows later (a picture that comes, the card, the keyboard) keeps the last message in view.
  if (S.watch) S.watch.disconnect();
  const from = performance.now();
  S.watch = new ResizeObserver((l) => {
    if (!S.end) return;
    const y = sc.scrollTop;
    sc.scrollTop = sc.scrollHeight;
    // (Something in it grew by itself: it comes up. Just opened, or the window's own height: at once.)
    if (!l.some((x) => x.target === sc) && performance.now() - from > 600 && sc.scrollTop > y) writing.rise(sc.scrollTop - y);
  });
  S.watch.observe(sc); S.watch.observe($('.cv'));
  drawTalk(0); grow(); drawPics();
}
// from: how many of the first rows stand as they are (-1: see which); fold: a turn folds into its line with it (that does the moving).
function drawTalk(from, fold) {
  folds.before();
  const swap = from && !fold ? folds.was() : null, t = S.talk, box = $('#items'), sc = $('.scroll'), kids = box.children, had = S.rows || [], l = S.rows = folds.list();
  if (from < 0) from = had.length === kids.length ? folds.same(had, l) : 0;
  const top = sc.scrollTop, barH = $('.dock').offsetHeight, cardH = $('#card').offsetHeight, edge = sc.getBoundingClientRect().top, y = (g) => (g && g.firstElementChild ? g.firstElementChild.getBoundingClientRect() : null);
  // Further up, what's being read stays where it is, whatever changes over it.
  const see = !S.end && [...kids].find((g) => { const r = y(g); return r && r.height && r.bottom > edge; }), seen = see && { k: see.dataset.k, y: y(see).top };
  const sent = S.end && from && !fold ? sentMoves.was() : null;
  if (fold) { sentMoves.end(); sentMoves.room(0); }
  const runs = fold ? null : runMoves.was(), stay = ownStay(), sel = writing.picked(), said = from ? answers() : null;
  // (What's the same further down stays the one it is.)
  const old = new Map(from ? [...kids].slice(from).map((g, i) => [g.dataset.k, { g, e: had[from + i] }]) : []), rows = l.slice(from).map((e) => { const o = old.get(e.x.k); return o && folds.alike(o.e, e) ? o.g : group(e.x); }), stays = new Set(rows);
  for (const g of [...kids].slice(from)) if (!stays.has(g)) g.remove();
  rows.forEach((g, i) => { if (kids[from + i] !== g) box.insertBefore(g, kids[from + i] || null); });
  writing.place(); folds.gray(); folds.room(swap); ownRows.put();
  stay(); sel();
  $('[data-do="earlier"]').hidden = !t.more;
  drawFirst();
  $('.tb b').textContent = t.name; headOff();
  drawRuns(); drawTail(); drawCard(true); fillPics(); fillSounds();
  if (S.see && S.see.out) { outWords(); outLoad(S.see); }
  if (S.end) S.room.none(); else S.room.trim();
  if (said) answersCome(said);
  writing.keep(!!t.now && !t.now.over);
  let by = 0, closer = 0;
  if (sent) sentMoves.keep(sent, writing.goesOn());
  if (S.end) { sc.scrollTop = sc.scrollHeight; if (from && !fold) { by = sc.scrollTop - top; const n = runMoves.turned(runs) ? by : $('#card').offsetHeight !== cardH ? cardPart(by, $('.dock').offsetHeight - barH) : 0; writing.glide(n); closer = writing.rise(by - n); } }
  else if (seen) { const r = y([...kids].find((g) => g.dataset.k === seen.k)); if (r && Math.abs(r.top - seen.y) > 0.5) sc.scrollTop += r.top - seen.y; }
  folds.follow(fold);
  if (sent) sentMoves.go(sent, closer);
  if (runs) runMoves.go(runs, by);
  folds.go(swap); writing.came1();
}
// What the user answered, among the last rows: a line that wasn't there fades in, and comes up with the rest, as a message sent does.
const ROWS = '#items > :nth-last-child(-n+30) :is(.you, .fm-did.said), #tail .you';
const answers = () => new Set([...app.querySelectorAll(ROWS)].map((x) => x.textContent));
function answersCome(were) {
  if (document.hidden) return;
  for (const x of app.querySelectorAll(ROWS)) if (!were.has(x.textContent)) x.animate([{ opacity: 0 }, { opacity: 1 }], FADE);
}
// Under what waits: for what, and a way to take it back (m.box, m.why: phone/waits.js, src/visit.js).
function waitRow(m, t, back) {
  const s = waitSays(m, offWords(t)), id = esc(m.mid || m.id);
  return `<div class="meta r1">${esc(s.text)}<button ${s.act === 'copy' ? `data-wcopy="${id}">Copy` : `${back}="${id}">Take back`}</button></div>`;
}
// One to someone else's agent, taken back from this phone's Mac, where it waits: its words are in the box again.
async function theirBack(b) {
  const id = S.talk.id;
  b.disabled = true;
  try {
    const r = await call('takeback', { id, mid: b.dataset.tback }), box = $('#text');
    if (r && r.text && at() === id && box) { box.value = [box.value.trim(), r.text].filter(Boolean).join('\n'); S.drafts[id] = box.value; saveDrafts(); grow(); drawSend(); }
    if (!r) drop('It went already.');
  } catch (e) { b.disabled = false; drop(e.message); }
}
// The words of one that waits: a very long one folded till it's tapped.
function waitWords(k, text) {
  if (!isLong(text, WAIT_LINES, 42)) return esc(text);
  const open = S.open.has(k), g = gist(text), at1 = `data-wopen="${esc(k)}"`;
  return `<button type="button" class="fm-fold" ${at1} aria-expanded="${open}" aria-label="${open ? 'Fold' : 'Show all'}">${FAM_ICON.down}</button>${open ? esc(text) : `<p class="fm-cut" ${at1} role="button">${esc(g.first)}${g.rest ? ` <span>${esc(g.rest)}</span>` : ''}</p>`}`;
}
// After the conversation itself: the work going on, what waits to go, how it ended.
function drawTail() {
  if (S.page !== 'talk' || !S.talk) return;
  const t = S.talk, mine = S.out.filter((m) => m.id === t.id), busy = ['running', 'needs'].includes(t.status);
  let h = '';
  S.tail = []; const own = (m, text) => `data-w="${S.tail.push({ text, at: m.at }) - 1}"`;
  const had = $('#site'), kept1 = had && t.site && had.dataset.c === t.site.conn ? had : null;
  if (t.site) h += '<div id="sitehere"></div>';
  if (t.none && !mine.length) h += `<p class="opens">Opens when ${esc(mac())} is on</p>`;
  if (t.error) h += `<div class="meta bad">${esc(gist(t.error).first)}</div>`;
  for (const m of (t.news || []).concat(t.queue)) h += `${m.files.length ? `<div class="yf">${m.files.map((f, n) => fileHtml(f, m.k, n)).join('')}</div>` : ''}${m.text ? `<div class="you" ${own(m, m.text)}>${m.by ? `<small>${esc(m.by)}</small>` : ''}${m.who || m.re ? `<small>${esc(m.who || m.re)}</small>` : ''}${m.who ? esc(gist(m.text).first) : waitWords(m.k, m.text)}</div>` : ''}${m.out === 'waits' ? waitRow(m, t, 'data-tback') : `<div class="meta r1">${m.out ? 'Sending' : (t.news || []).includes(m) ? 'Not read yet: goes with its next work' : t.ai ? `Waits for ${esc(t.ai.name)}` : m.after ? `Queued after ${esc(m.after)}` : busy ? 'Goes when this step is done' : 'Queued'}${m.after || m.by || m.out ? '' : `<button data-now="${esc(m.id)}">Send now</button>`}${m.back ? `<button data-tback="${esc(m.id)}">Take back</button>` : ''}</div>`}`;
  for (const m of mine) { const all = [...(m.picked || []), m.text].filter(Boolean).join('\n'), said = (m.q && safely(m.ask, m.text, all)) || all; h += `${m.files.length ? `<div class="yf">${m.files.map((f) => attOne({ name: f.name, still: true })).join('')}</div>` : ''}${said ? `<div class="you" ${own(m, said)}>${waitWords('q' + m.mid, said)}</div>` : ''}${S.off || m.why ? waitRow(m, t, 'data-takeback') : m.q || !busy ? '' : '<div class="meta r1">Goes when this step is done</div>'}`; } // (as the queue will say it, so it has its line at once)
  if (t.ai && !t.ai.card) h += `<div class="meta ail">${t.ai.needs ? MARK.needs : t.paused ? pauseMark(t.paused) : ''}<span>${esc(t.ai.line)}</span></div>`; // (its AI can't go on: why)
  if (t.status === 'stopped' && !(t.said && !t.cut)) h += `<div class="meta">${t.cut ? 'Stopped when Pylon restarted.' : 'Stopped.'}</div>`;
  // The row at work stands over it, always last. Once there it stays, also when the turn is over: nothing comes down (until the keyboard goes, fit).
  if (t.now) S.rowOf = t.id;
  if (S.rowOf === t.id) h += '<div class="rowroom"></div>';
  $('#tail').innerHTML = h; $('.cv').classList.toggle('none', !!t.none); ownRows.put();
  // The website's card stays the one it was: its picture doesn't blink with every step.
  if (t.site) {
    const b = kept1 || el(`<button class="site" id="site" data-do="site" data-c="${esc(t.site.conn)}"><span class="pg"></span><span class="ft"><span class="c"><b>${esc(t.site.name)}</b><small></small></span>${I.right}</span></button>`);
    b.querySelector('small').innerHTML = `${t.now && !offOf(t) ? '<i class="car"></i>' : ''}${offOf(t) ? '' : esc(doing())}`;
    $('#sitehere').replaceWith(b);
    if (!kept1) siteCard();
  }
  siteWords();
  ticks(); drawSend(); fillPics();
}
// The row at work, over the box (ui/pages/rowmove.js): there while something runs. Tapped, it shows what runs (a Mac with an older Pylon can't say).
const rowLive = rowMover({ kind: 'phone', at: () => $('#rowat'), arrow: I.right, less, still });
function drawRow() {
  if (S.page !== 'talk' || !S.talk || !$('#rowat')) return;
  const n = offOf(S.talk) ? null : S.talk.now;
  rowLive.set(S.talk.id, n ? { text: n.text, over: n.over, since: n.since, clock: (from) => (from ? lasting(now() - from) : ''), data: n.look ? { do: 'doing' } : null } : null);
}
// A finger on it is the conversation's, so it scrolls from there too (app.css); a tap there is its own.
function rowTaps(sc) {
  const on = (e) => { const r = rowLive.el(), b = r && !r.disabled && r.getBoundingClientRect(); return b && e.clientX >= b.left && e.clientX <= b.right && e.clientY >= b.top && e.clientY <= b.bottom ? r : null; };
  const up = () => { const r = $('.rowm.down'); if (r) r.classList.remove('down'); };
  sc.addEventListener('pointerdown', (e) => { const r = on(e); if (r) r.classList.add('down'); }, true);
  for (const k of ['pointerup', 'pointercancel', 'pointerleave']) sc.addEventListener(k, up, true);
  sc.addEventListener('click', (e) => { const r = on(e); if (!r) return; e.preventDefault(); e.stopPropagation(); r.click(); }, true);
}
function ticks() {
  drawRow();
  for (const i of app.querySelectorAll('[data-since]')) { const a = Number(i.dataset.since); i.textContent = a ? lasting(now() - a) : ''; }
  for (const i of app.querySelectorAll('[data-run]')) i.textContent = span(now() - Number(i.dataset.run));
  runTicks();
}
setInterval(() => { if (!document.hidden) { ticks(); folds.soon(); for (const i of app.querySelectorAll('[data-ago]')) i.textContent = agoOf(Number(i.dataset.ago)); } }, 1000);

/* What runs now: the row tapped */
const rowTime = (x) => `<time data-since="${x.since || ''}"></time>`;
function doingHtml(x) {
  const n = x.now, l = x.list, one = l[0] && l[0].sub ? 'helper' : '';
  const was = x.before.length ? `<div class="bef">Before that</div>${x.before.map((b) => `<div class="rwas">${b.bad ? I.x(16) : I.tick(16)}<span>${esc(b.text)}${b.bad ? '<em>failed</em>' : ''}</span><time>${esc(timeOf(b.at))}</time></div>`).join('')}` : '';
  if (!l.length) {
    const s = n && n.since ? Math.max(1, Math.round((now() - n.since) / 1000)) : 0;
    const [h, p] = !n ? ['All done', 'Nothing is running.'] : n.text === 'Starting' ? ['Just started', 'Its first step shows here.'] : [n.text, `${s ? `For ${s < 60 ? `${s} second${s > 1 ? 's' : ''}` : lasting(now() - n.since)}. ` : ''}Nothing else is running.`];
    return `<h3>${esc(h)}</h3><p class="none">${esc(p)}</p>${was}`;
  }
  return `<h3>${n && n.over ? 'Still running' : one && l.every((y) => y.sub) ? `${l.length === 1 ? '1 helper' : `${l.length} helpers`} at work` : 'Running now'}</h3>`
    + l.map((y) => `<button class="rnow" data-doing="${esc(y.key)}"><span class="dot"></span><b>${esc(y.text)}</b>${rowTime(y)}${I.right}<small>${esc(y.sub || (y.since ? `Since ${timeOf(y.since)}` : ''))}</small>${y.tail ? `<pre>${esc(y.tail)}</pre>` : ''}</button>`).join('') + was;
}
// It keeps up while it's open.
async function running() {
  const id = at();
  if (!S.up) { drop(`Not connected to ${mac()}.`); return; }
  let s = null;
  const go1 = async () => {
    let x = null;
    try { x = await call('doing', { id }); } catch (e) { if (!s) { drop(S.up ? e.message : `Not connected to ${mac()}.`); return; } }
    if (at() !== id || (s && !s.isConnected) || S.see) return;
    if (x) {
      const h = doingHtml(x);
      if (!s) { upSheet(`<div class="dgs">${h}</div>`); s = $('.sh .dgs'); s.was = h; } else if (s.was !== h) { s.was = h; const y = s.scrollTop; s.innerHTML = h; s.scrollTop = y; }
      ticks();
    }
    setTimeout(go1, 2000);
  };
  go1();
}
// One of them: all it printed, then the command; a helper: what it did.
function openDoing(key) {
  const V = S.see = { doing: key, end: true };
  app.append(el(`<div class="see" role="dialog" aria-label="What’s running"><div class="tb"><button class="ib" data-do="back" aria-label="Back">${I.back}</button><span class="t2"><b></b><small></small></span></div><div class="lk"><div class="pt2"><span class="spin"></span></div></div></div>`));
  // At what it printed last, the command (which may be long) under it: it stays there as more comes, not when read elsewhere.
  const lk = $('.see .lk'), last = () => Math.max(0, lk.querySelector('.pt2').offsetHeight - lk.clientHeight + 90);
  lk.addEventListener('scroll', () => { V.end = Math.abs(lk.scrollTop - last()) < 60; }, { passive: true });
  const id = at();
  const load = async () => {
    let x = null;
    try { x = await call('doing', { id, one: key }); } catch (e) { if (!V.x) $('.see .pt2').textContent = S.up ? e.message : `Not connected to ${mac()}. It shows once it’s back.`; }
    if (S.see !== V) return;
    if (x && x.gone) {
      if (!V.x) { $('.see .tb b').textContent = 'It has ended'; $('.see .pt2').textContent = 'What came of it is in the conversation.'; } else $('.see small').textContent = 'It has ended';
      return;
    }
    if (x) {
      const h = JSON.stringify(x);
      if (!V.x) { $('.see .tb b').textContent = x.text; $('.see small').innerHTML = `${rowTime(x)}${x.since ? `, since ${esc(timeOf(x.since))}` : ''}`; }
      const sel = getSelection(), picked = !sel.isCollapsed && lk.contains(sel.anchorNode); // (text selected there stays so)
      if (V.x !== h && !picked) {
        V.x = h;
        const out = x.did ? x.did.join('\n\n') : x.out;
        const follow = V.end, top = lk.scrollTop;
        lk.innerHTML = `<div class="pt2${x.did ? ' words' : ''}"><span>${x.cut ? '…\n' : ''}${esc(out || (x.did ? 'It’s starting.' : 'Nothing printed yet.'))}</span></div>${x.cmd ? `<div class="cmdat"><h4>The command</h4><pre>${esc(x.cmd)}</pre></div>` : ''}`;
        lk.scrollTop = follow ? last() : top;
      }
      ticks();
    }
    setTimeout(load, 2000);
  };
  load();
}

/* The cards over the box (ui/pages/deck.js): this agent's, and those of the agents it speaks of. One is open; the edge above it says
   which is next; folded, one row says what waits. */
S.more = new Set(); // whose long words are open
function cardsHere() {
  const t = S.talk;
  // (One answered while the Mac is away is out of the way: what was answered waits in the conversation.)
  if (t.cards) return t.cards.filter((c) => !S.out.some((m) => m.off && m.q === c.q && !m.gone && !m.why));
  // (A Mac with an older Pylon: its one card, and those in its conversation.)
  return (t.card ? [Object.assign({ id: t.id, who: t.card.k === 'run' || t.card.run ? '' : t.name }, t.card)] : []).concat(t.items.filter((x) => x.t === 'need' && x.card).map((x) => Object.assign({}, x.card, { id: x.id, who: x.who })));
}
const deck = () => { const id = S.talk.id; if (!S.decks.has(id)) S.decks.set(id, deckNew()); return S.decks.get(id); };
function deckNow() {
  const D = deck(), order = () => deckOrder(D, cardsHere().map((c) => Object.assign({}, c, { task: c.id })));
  let l = order();
  if (S.front && S.front.id === S.talk.id) {
    // Come for one of them: from the list, or a notification (its newest).
    const own = l.filter((c) => c.id === S.talk.id).sort((a, b) => (b.at || 0) - (a.at || 0))[0], q = S.front.q || (own && own.q);
    S.front = null; if (D.fold) cardFresh();
    deckFront(D, S.talk.id, q); l = order();
  }
  // Answered elsewhere while something was being written on it: that goes on in the box, another agent's with whose it was.
  const there = new Set(l.map((c) => c.q)), id = S.talk.id;
  for (const [q, c] of D.were || []) {
    const k = ownKey(q);
    if (there.has(q) || !ownHas(q)) continue;
    S.drafts[id] = [S.drafts[id] || '', c.id === id ? S.drafts[k] || '' : `For ${c.who}: ${(S.drafts[k] || '').trim()}`].filter((x) => x.trim()).join('\n');
    if (S.files[k]) S.files[id] = (S.files[id] || []).concat(S.files[k]);
    delete S.drafts[k]; delete S.files[k]; saveDrafts();
    $('#text').value = S.drafts[id]; grow(); drawPics();
  }
  D.were = new Map(l.map((c) => [c.q, { id: c.id, who: c.who }]));
  for (const q of S.went) if (!there.has(q)) { S.went.delete(q); NEAR.delete(q); }
  return { l: l.filter((c) => !S.went.has(c.q)), fold: D.fold };
}
const AI = aiCard({ S, keep, kept, esc, call, drop, drawCard: () => drawCard(), mac });
const asks1 = (c) => esc(c.k === 'question' ? deckSplit(c.title).ask : c.title);
const whose = (c) => (c.who ? `<span>${esc(c.who)} · </span>` : '');
// quiet: the conversation is being drawn too, and does the scrolling (drawTalk).
function drawCard(quiet) {
  if (S.page !== 'talk' || !S.talk) return;
  const { l, fold } = deckNow(), box = $('#card');
  const stays = S.done ? S.done.card : null, c = stays || (fold ? null : l[0] || null), n = stays ? null : l[1];
  S.card = c; AI.over(S.talk.id, l);
  // Come from “Open …” on its card in the conversation that asked for it: that page, at once.
  if (S.toSite === S.talk.id) { S.toSite = ''; if (signAsk()) setTimeout(() => { if (S.page === 'talk' && !S.see && signAsk()) DO.site(); }, 0); }
  // The first one, its own question: the box answers it, also while it's folded.
  S.boxQ = !stays && l[0] && l[0].id === S.talk.id && l[0].k === 'question' ? l[0] : null;
  const off = offOf(S.talk), key = JSON.stringify([c, off && off.who, S.done && S.done.by, S.busy, AI.key(c), l.length, fold && l[0], n && [n.q, n.title, n.who]]);
  if (box.dataset.key === key) { drawSend(); return; }
  const now = c ? c.q : l.length ? 'folded' : '', was = box.dataset.q || '', sc = $('.scroll'), top = sc.scrollTop, before = box.dataset.key === undefined ? null : cards.was(), at1 = (x) => `data-k="${esc(`${x.id} ${x.q}`)}"`;
  box.dataset.key = key; box.dataset.q = now;
  if (!l.length && !c) box.innerHTML = '';
  else if (!c) box.innerHTML = `<button class="fd" ${at1(l[0])} data-do="dopen" aria-expanded="false" aria-label="Show what waits"><span class="dot"></span><span class="t">${whose(l[0])}${asks1(l[0])}</span>${l.length > 1 ? `<i>${l.length - 1} more</i>` : ''}${I.up2}</button>`;
  else {
    const wait = S.busy === c.q || c.going ? 'disabled' : '', on = picks(c.q), { ask, rest } = c.k === 'question' ? deckSplit(c.title) : { ask: c.title, rest: '' }, long = c.k === 'question' && !rest && c.title.length > 60, more = stays ? box.querySelector('.nx') : null;
    let h = `<div class="stk" ${at1(c)}>${more ? more.outerHTML : n ? `<button class="nx" ${at1(n)} data-do="dnext" aria-label="Show the next"><span class="t">${whose(n)}${asks1(n)}</span>${l.length > 2 ? `<i>${l.length - 2} more</i>` : ''}${I.right}</button>` : ''}<div class="ask${(c.k === 'page' || (c.page && c.k !== 'code')) && !S.done && c.id === S.talk.id ? ' turn" data-do="site' : ''}">${S.done ? '' : `<button class="fo" data-do="dfold" aria-label="Fold">${I.down}</button>`}<div class="in"><div class="q${long ? ' cut3' : ''}">${!c.for && (c.k === 'ai' || l.length > 1 || c.id !== S.talk.id) ? whose(c) : ''}${c.risky ? '<i>Risky</i><span> · </span>' : ''}${long ? `<b data-full="${esc(c.title)}"></b>` : esc(ask)}</div>${rest ? `<div class="d rest"><b data-full="${esc(rest)}"></b></div>` : ''}`;
    const detail = detailOf(c), about = S.done ? '' : aboutHtml(c, c.id), end = (words) => { h += endOf(detail, about, words); }, stop = (label) => doWord(label, 'no', `data-do="decline" ${wait}`);
    const site = (words, gray, go = 'data-do="site"') => `${detail}${about}<div class="tl"><button class="tn${gray ? ' gray' : ''}" ${go} ${c.k === 'page' ? '' : wait}><span class="chip">${esc(((c.mark || {}).letter || c.site || '?').slice(0, 1).toUpperCase())}</span><span>Open ${esc(c.site)}</span>${I.right}</button>${words}</div>`;
    if (S.done) h += `${detail}<div class="done">${I.tick()}Answered on ${esc(S.done.by)}</div>`;
    else if (c.k === 'question') h += `${detail}${about}${opsHtml(c, c.id, on, 'data-op', wait)}${ownHtml(c, wait, 'data-do="picked"')}`;
    // (Its Mac can't be reached: an answer waits like a message; all else is for when it's there.)
    else if (off) h += `${detail}${about}<div class="opts nd">Answer when ${esc(off.who)} is on</div>`;
    else if (c.k === 'approve') end(yesNo(c, `data-say="deny" ${wait}`, `data-say="allow" ${wait}`));
    // (Another agent's key, payment, sign-in or step on a page: in its own conversation.)
    else if (c.id !== S.talk.id && c.site) h += site(stop(c.no), false, `data-go="${esc(c.id)}" data-q="${esc(c.q)}" data-page`);
    else if (c.id !== S.talk.id) end(doWord('Open', 'yes', `data-go="${esc(c.id)}" data-q="${esc(c.q)}"`));
    else if (c.k === 'run') end(yesNo(c, `data-rsay="no" ${wait}`, `data-rsay="yes" ${wait}`));
    else if (c.k === 'code') h += `${detail}${about}<div class="codein otp"><input id="otp" aria-label="Code" type="text" inputmode="${c.letters ? 'text' : 'numeric'}" autocomplete="one-time-code" autocapitalize="off" autocorrect="off" spellcheck="false" maxlength="14" ${wait}>${c.n ? '<div class="boxes" aria-hidden="true"></div>' : ''}</div>${cardEnd('', stop(c.no) + doWord(S.busy === c.q ? 'Signing in…' : 'Send', 'yes', `data-do="code" ${wait}`))}`;
    // The Mac's card (ui/pages/needs.js, turnRow): the site, and the other ways; signing in right here, when it can, is a word under it.
    else if (c.page) {
      const here = ['google', 'fill'].filter((x) => act(c, x)), done = act(c, 'page-done') ? doWord('I’m signed in', '', `data-act="page-done" ${wait}`) : '';
      h += here.length ? site(done, true) + cardEnd('', stop(c.no) + here.map((x, i) => doWord(wait && i === here.length - 1 ? 'Signing in…' : x === 'fill' ? 'Sign in' : 'Continue with Google', i === here.length - 1 ? 'yes' : '', `data-act="${x}" ${wait}`)).join('')) : site(done + stop(c.no));
    }
    else if (c.k === 'page') h += site(doWord(c.no, 'no', `data-do="pagenot" ${wait}`));
    else if (c.k === 'ai') h += AI.html(c);
    else if (c.k === 'mac' && c.no) end(stop(c.no));
    else h += detail + about;
    const typing = document.activeElement && document.activeElement.id === 'aicode' ? document.activeElement.selectionStart : -1;
    const had = c.k === 'code' && $('#otp'), here = had && document.activeElement === had, v = c.k === 'code' && S.code && S.code.q === c.q ? S.code.v : '';
    const stay = ownStay(), y = was === now && box.querySelector('.in') ? box.querySelector('.in').scrollTop : 0;
    box.innerHTML = h + '</div></div></div>';
    const chip = box.querySelector('.tn .chip'); if (chip && c.mark && c.mark.color) { chip.style.background = c.mark.color; chip.style.color = c.mark.fg || '#fff'; } // (the page allows no style in its words)
    cutWords(); box.querySelector('.in').scrollTop = y;
    for (const t of box.querySelectorAll('.pown textarea')) ownGrow(t);
    fillPics(); voiceTick();
    if (typing >= 0 && $('#aicode') && !$('#aicode').disabled) { $('#aicode').focus(); $('#aicode').setSelectionRange(typing, typing); }
    if (c.k === 'code' && !S.done) { $('#otp').value = v; otp(); if (here) $('#otp').focus(); }
    stay();
  }
  // What's above it follows its height.
  if (S.end && !quiet) { S.room.none(); sc.scrollTop = sc.scrollHeight; if (before) writing.glide(sc.scrollTop - top); }
  cards.go(before);
  drawSend();
  if (voice.V.state !== 'off') drawVoice();
}
const cutWords = () => { const b = $('#card'), all = !!S.card && S.more.has(S.card.q); if (b) { deckCut(b.querySelector('.rest'), 2, all); deckCut(b.querySelector('.cut3'), 3, all); } };
addEventListener('resize', cutWords);
// More: all its words. The card gets as high as they need, and the new ones fade in.
function moreWords() {
  const was = cards.was(), el = $('#card').querySelector('[data-full]:has(.mo)'), n = el ? el.firstChild.length - 2 : 0, sc = $('.scroll'), top = sc.scrollTop;
  S.more.add(S.card.q); cutWords();
  if (el) fadeWords(el, n, el.textContent.length);
  if (S.end) { sc.scrollTop = sc.scrollHeight; writing.glide(sc.scrollTop - top); }
  cards.go(was);
}
// How it moves (ui/pages/cardmove.js, as on the Mac).
const cards = cardMover({ card: () => $('#card'), at: () => $('#dmove'), dock: () => $('.dock'), scroller: () => $('.scroll'), clip: () => $('.cvc'), over: () => [$('#rowat'), ...[$('.mc'), $('#vb:not(.at)')].filter((x) => x && x.offsetHeight)].filter(Boolean), beat, takes, nearer, fade: FADE, less });
// The edge tapped, folded, or opened again: what's read in the conversation stays where it is.
function deckDo(what) {
  if (!$('#card')) return; // (the conversation was left with its card still under the finger)
  const D = deck(), a = document.activeElement;
  if (a && $('#card').contains(a)) a.blur();
  if (what === 'next') deckTurn(D); else D.fold = what === 'fold';
  if (what === 'open') cardFresh();
  if (what === 'fold' && !S.end) S.room.stay(drawCard); else drawCard();
}
// Answered: it's gone at once, and the next one is there. It comes back when the answer didn't go, or it's still asked (back).
function went(q) { S.busy = q; S.went.add(q); drawCard(); }
function back(q) { if (S.busy === q) S.busy = ''; S.went.delete(q); drawCard(); }
// (An iPhone may never say that a finger went, when something of its own took over: the next touch anywhere tells, or the page put away.)
let unheld = () => {};
for (const [x, ev] of [[document, 'touchstart'], [document, 'visibilitychange'], [window, 'pagehide']]) x.addEventListener(ev, (e) => unheld(e), { passive: true, capture: true });
// A swipe down on the card folds it (not in its words while there's more of them above): its top edge goes with the finger, and
// runs on from there when it's let go. The finger is followed at what it touched: that hears of it to the end, also when the card
// is drawn anew meanwhile.
function swipes(box) {
  let y0 = 0, x0 = 0, y = 0, v = 0, t = 0, id = 0, el = null, on = false, held = false;
  // Every way it ends comes by here: nothing stays where the finger left it.
  const free = () => {
    if (held) { cards.drop(v); writing.drop(v); }
    if (el) { el.removeEventListener('touchmove', move); for (const ev of ['touchend', 'touchcancel']) el.removeEventListener(ev, up); }
    on = held = false; el = null;
  };
  const mine = (l) => [...l].find((x) => x.identifier === id);
  function move(e) {
    const f = mine(e.touches);
    if (!f) return;
    if (held && !cards.held()) { v = 0; free(); return; } // (another card is there now, or it's answered: that one goes its own way)
    const dy = f.clientY - y0;
    if (!held && y <= 6 && (Math.abs(f.clientX - x0) > Math.abs(dy) || dy < -8)) { free(); return; }
    const n = Math.max(0, dy), ms = e.timeStamp - t;
    if (ms > 0) v = (n - y) / ms * 1000;
    if (n > 6 || held) { const far = cards.pull(n), sc = $('.scroll'); held = cards.held(); if (held && S.end) writing.pull(Math.min(far, sc.scrollTop)); }
    y = n; t = e.timeStamp;
  }
  function up(e) {
    if (mine(e.touches)) return; // (another finger)
    if (e.timeStamp - t > 80) v = 0; // (it stood still first)
    const far = on && e.type === 'touchend' && !(held && !cards.held()) && (y > 48 || (y > 16 && v > 500)) && v > -200;
    free();
    if (far) deckDo('fold');
  }
  unheld = (e) => { if (on && !(e.touches && mine(e.touches))) { v = 0; free(); } };
  box.addEventListener('touchstart', (e) => {
    if (on && mine(e.touches)) return;
    free();
    const s = e.target.closest('.in'), f = e.changedTouches[0];
    if (!e.target.closest('.stk') || e.target.matches('textarea, input') || (s && s.scrollTop > 0) || S.done) return;
    on = true; el = e.target; id = f.identifier; y0 = f.clientY; x0 = f.clientX; y = v = 0; t = e.timeStamp;
    el.addEventListener('touchmove', move, { passive: true });
    for (const ev of ['touchend', 'touchcancel']) el.addEventListener(ev, up);
  }, { passive: true });
}
// A one-time code, typed or offered by the phone: in as many boxes as the page takes, and sent once they're full.
function otp() { const i = $('#otp'), c = S.card, v = i.value.replace(/[\s-]/g, '').slice(0, c.n || 12); i.value = v; S.code = { q: c.q, v }; const b = $('.otp .boxes'); if (b) b.innerHTML = Array.from({ length: c.n }, (_, k) => `<b class="${k === Math.min(v.length, c.n - 1) ? 'on' : ''}">${esc(v[k] || '')}</b>`).join(''); return v; }
async function sendOtp() {
  const c = S.card, i = $('#otp');
  if (!c || c.k !== 'code' || !i || S.busy === c.q) return;
  const text = otp(), id = S.talk.id;
  if (!text) { i.focus(); return; }
  if (!S.up) { drop(`Not connected to ${mac()}. The code wasn’t sent.`); return; }
  i.blur(); S.busy = c.q; drawCard();
  let r = null;
  try { r = await call('page', { id, does: 'code', q: c.q, text }); } catch (e) { drop(S.up ? e.message : 'The connection was lost. Check whether the code went.'); }
  if (S.busy === c.q) S.busy = '';
  if (r && r.why) drop(r.why);
  S.code = null;
  if ($('#otp')) $('#otp').value = '';
  drawCard();
}
async function answer(fn, a) {
  const c = S.card;
  // (An answer waits like a message. A yes to something is for now: that doesn't.)
  if (!S.up && fn === 'answer' && a.choice === 'answer' && c.k === 'question') { ownSend(c.id, c.q, a.picked, c.title); return; }
  if (!S.up) { drop(`Not connected to ${mac()}. Your answer wasn’t sent.`); return; }
  went(c.q);
  try { await call(fn, Object.assign({ id: c.id, q: c.q }, a)); } catch (e) { drop(S.up ? e.message : 'The connection was lost. Check whether your answer went.'); back(c.q); return; }
  // (What it did comes by itself; one that's still asked can be answered again.)
  setTimeout(() => back(c.q), 1500);
}

/* The box to write in */
const draft = () => $('#text').value;
function grow() { const t = $('#text'); t.style.height = '44px'; t.style.height = `${Math.min(160, Math.max(44, t.scrollHeight))}px`; }
function drawSend() {
  if (S.page !== 'talk' || !S.talk) return;
  const t = S.talk, c = S.boxQ || t.card, has = !!(draft().trim() || (S.files[t.id] || []).length), stop = !has && t.status === 'running' && t.working, b = $('.box .snd');
  $('#text').placeholder = c && c.k !== 'run' && !c.run && !(c.left && c.k !== 'question') ? (c.k === 'question' && !c.own ? 'Or reply in your own words' : c.k === 'question' ? `Message ${t.name}` : 'Or tell it what to do instead') : t.stops ? 'A message stops what’s running' : t.status === 'running' ? 'Add a message' : `Message ${t.name}`;
  if (b.dataset.do !== (stop ? 'stop' : 'send')) { b.dataset.do = stop ? 'stop' : 'send'; b.setAttribute('aria-label', stop ? 'Stop' : 'Send'); b.firstElementChild.innerHTML = stop ? I.stop : I.send; }
  b.classList.toggle('o', !has && !stop);
  const mc = $('.mc'), no = noTalk(), sc = $('.scroll');
  if (mc.classList.contains('none') !== no) { const low = sc.scrollHeight - sc.scrollTop - sc.clientHeight < 4; mc.classList.toggle('none', no); if (low) sc.scrollTop = sc.scrollHeight; } // (its room comes or goes with it)
  mc.hidden = no || has || voice.V.state !== 'off' || !!voice.V.why; // (its card has a button of its own)
}
function drawPics() {
  const l = S.files[S.talk.id] || [], box = $('.box .pics');
  box.hidden = !l.length;
  box.innerHTML = l.map((f, i) => `<div>${f.url ? `<img src="${esc(f.url)}" alt="">` : `<span>${esc(f.name)}</span>`}<button class="rm" data-rm="${i}" aria-label="Remove ${esc(f.name)}"><i>${I.x(14)}</i></button></div>`).join('');
  drawSend();
}
// A photo as it's needed, not as it was taken: 12 MB would take long to go, and an agent sees no more in it.
async function shrink(f) {
  if (!/^image\//.test(f.type) || /gif|svg/.test(f.type) || (f.size < 1200000 && /png|jpe?g|webp/.test(f.type))) return f;
  try {
    const url = URL.createObjectURL(f), img = new Image();
    img.src = url; await img.decode();
    const k = Math.min(1, 2400 / Math.max(img.naturalWidth, img.naturalHeight)), c = document.createElement('canvas');
    c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k);
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    URL.revokeObjectURL(url);
    const b = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.86));
    return b ? new File([b], f.name.replace(/\.\w+$/, '') + '.jpg', { type: 'image/jpeg' }) : f;
  } catch (e) { return f; }
}
let adds = ''; // the question whose card files are picked for; '': the message box
const FILES = 20; // in one message: what the Mac takes
async function attach(list, own) {
  // (py: whose they are. Another Pylon may be on screen by the time one is read.)
  const py = S.py, id = own ? ownKey(own) : S.talk.id, room = FILES - (S.files[id] || []).length;
  if (list.length > room) { drop(`Up to ${FILES} files in one message.`); list = list.slice(0, Math.max(0, room)); }
  for (const f0 of list) {
    const f = await shrink(f0);
    if (S.py !== py) return;
    if (f.size > 50 * 1024 * 1024) { drop(`${f.name} is over 50 MB.`); continue; }
    // (More may have been picked while this one got smaller.)
    if ((S.files[id] || []).length >= FILES) { drop(`Up to ${FILES} files in one message.`); break; }
    const data = await f.arrayBuffer();
    if (S.py !== py) return;
    if ((S.files[id] || []).length >= FILES) { drop(`Up to ${FILES} files in one message.`); break; }
    (S.files[id] = S.files[id] || []).push({ name: f.name || 'Photo.jpg', type: f.type, data, url: /^image\//.test(f.type) ? URL.createObjectURL(f) : '' });
  }
  if (own) ownDraw(own); else if (S.page === 'talk' && S.talk && S.talk.id === id) drawPics();
}
const saveDrafts = () => { if (S.py) keep(pylons.draftsAt(S.py.id), S.drafts); };
// Before its first message: what the agent is for, and a few things to begin with, sent as they stand.
function drawFirst() {
  const f = S.talk.first, cv = $('.cv'), on = !!f && !S.out.some((m) => m.id === S.talk.id);
  cv.classList.toggle('first', on);
  const was = $('.cv > .pw'), h = on ? `<p>${esc(f.about)}</p>${f.starts.length || f.wait ? `<div class="prs">${f.starts.map((x) => `<button class="pr" data-try="${esc(x.say)}">${makesIcon(x.makes)}<span>${esc(x.say)}</span>${goIcon}</button>`).join('')}</div>` : ''}` : '';
  if (!on) { if (was) was.remove(); return; }
  const el = was || cv.insertBefore(Object.assign(document.createElement('div'), { className: 'pw' }), cv.firstChild);
  if (el.dataset.h !== h) { el.dataset.h = h; el.innerHTML = h; }
}
function send(say) {
  const t = S.talk, text = say || draft().trim(), files = (say ? [] : S.files[t.id] || []).map(({ name: n, type, data }) => ({ name: n, type, data }));
  if (!text && !files.length) return;
  // (With something on the card itself, written or ticked: as from its own arrow.)
  const c = say ? null : S.boxQ;
  if (c && (ownHas(c.q) || picks(c.q).size) && boxHas(c.q)) { if (boxToo(c.q)) ownSend(c.id, c.q, labels(c), c.title); return; }
  const sc = $('.scroll'), top = sc.scrollTop, high = barHigh(), were = answers();
  const m = { mid: rand(9), id: t.id, text, files, q: S.boxQ ? S.boxQ.q : '', ask: S.boxQ ? S.boxQ.title : '', off: !S.up, at: Date.now() };
  if (!say) {
  for (const f of S.files[t.id] || []) if (f.url) URL.revokeObjectURL(f.url);
  boxEmpty(t.id);
  }
  S.out.push(m); db('readwrite', (s) => s.put(m)).then((k) => { m.safe = k === m.mid; });
  S.end = true; drawFirst(); drawTail(); answersCome(were);
  // (The box is smaller at once; its top edge and the conversation above come down together.)
  sc.scrollTop = sc.scrollHeight;
  writing.rise(sc.scrollTop - top, Math.max(0, high - barHigh()));
  pump(); mail.soon();
}
const b64 = (buf) => { let s = ''; const b = new Uint8Array(buf); for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000)); return btoa(s); };
// One that didn't go stays in its conversation, with why: 'days', 'unshared', 'gone'.
function stays(m, patch) { Object.assign(m, patch); db('readwrite', (s) => s.put(m)); drawTail(); }
// Written back into its box, words and files.
function back1(m) {
  const box = m.own ? ownKey(m.q) : m.id;
  S.drafts[box] = [m.text, S.drafts[box]].filter(Boolean).join('\n'); saveDrafts();
  S.files[box] = m.files.map((f) => Object.assign({ url: /^image\//.test(f.type) ? URL.createObjectURL(new Blob([f.data], { type: f.type })) : '' }, f)).concat(S.files[box] || []);
  if (m.own) { for (const t of app.querySelectorAll(`.pown[data-own="${CSS.escape(m.q)}"] textarea`)) t.value = S.drafts[box]; ownDraw(m.q); } else if (S.page === 'talk' && S.talk && S.talk.id === m.id) { $('#text').value = S.drafts[m.id]; grow(); drawPics(); }
  S.out = S.out.filter((x) => x !== m);
  // (Its question may be over by now: then they go on in the message box, as with one answered elsewhere: deckNow.)
  if (m.own) { if (!S.decks.has(m.id)) S.decks.set(m.id, deckNew()); const D = S.decks.get(m.id); D.were = new Map(D.were || []).set(m.q, { id: m.id, who: '' }); drawCard(); }
}
// Taken back while it waits, or when it didn't go: its words and files are in the box again.
async function takeBack(mid) {
  const m = S.out.find((x) => x.mid === mid && !x.gone);
  if (!m || m.taking || (!m.why && S.up && (S.going === mid || m.box === 'in'))) return; // (the Mac has it by now)
  m.taking = true;
  try { if (!m.why) await mail.undo(m); } catch (e) { m.taking = false; drop(e.message); pump(); return; }
  if (!S.out.includes(m) || m.gone) return; // (the Mac was back, and has it)
  await db('readwrite', (s) => s.delete(mid));
  back1(m); drawTail(); drawSend();
}
// What waits goes, one after another in the order written. One cut off half way is said again, by the same
// number: the Mac takes it once.
async function pump() {
  if (S.pumping) return;
  S.pumping = true;
  try {
    for (let m; S.up && S.link && (m = S.out.find((x) => !x.gone && !x.taking && !x.sure && (!x.why || x.why === 'days')));) {
      let end = false;
      const { db: own } = S.py; // (another Pylon may be picked meanwhile)
      S.going = m.mid;
      try {
        // One that waited too long goes only if the Mac had it in time.
        const late = !!m.why || old(m);
        if (late && !await call('had', { mid: m.mid })) { stays(m, { why: 'days', sure: true }); continue; }
        for (let again = 0; !late; again++) {
          const ids = [];
          for (const f of m.files) {
            const id = rand(6); ids.push(id);
            for (let i = 0; i === 0 || i < f.data.byteLength; i += PIECE) await call('file', { f: id, first: !i, last: i + PIECE >= f.data.byteLength, name: f.name, type: f.type, d: b64(f.data.slice(i, i + PIECE)) });
          }
          const r = await call('say', { id: m.id, mid: m.mid, text: m.text, q: m.q, files: ids, ...(m.own ? { picked: m.picked, own: true } : {}) });
          if (!r || !r.files) break;
          if (again) throw new Error('Those files didn’t arrive. Send it again.');
        }
        end = true;
      } catch (e) {
        if (!S.up || e.lost) continue; // it goes again, now or when the Mac is back
        // Its conversation is gone: there's no box to put it back in. It stays where it is, to copy.
        const why = /isn’t shared/.test(e.message) ? 'unshared' : /isn’t there any more/.test(e.message) ? 'gone' : '';
        if (why) { stays(m, { why, no: e.message, sure: true }); continue; }
        end = true;
        drop(e.message);
        // Back in the box, words and files: nothing written is lost.
        back1(m);
      }
      if (end) { m.gone = true; await own('readwrite', (s) => s.delete(m.mid)); setTimeout(() => { if (S.out.includes(m)) { S.out = S.out.filter((x) => x !== m); drawTail(); } }, 1500); }
    }
  } finally { S.pumping = false; S.going = ''; }
  drawTail();
}

/* Pictures: asked for once, by where they are in the conversation */
function pic(key, big) {
  const k = `${at()}:${key}:${big ? 1 : 0}`;
  if (!S.pics.has(k)) {
    const [a, n, what] = key.split(':'), p = call('pic', { id: at(), at: a, n: Number(n), what, big: !!big });
    S.pics.set(k, p);
    p.catch(() => S.pics.delete(k));
    if (S.pics.size > 80) S.pics.delete(S.pics.keys().next().value);
  }
  return S.pics.get(k);
}
// How large each was drawn, by its place, else by its name (taken up from what waited, its place is another; pasted ones share a name):
// drawn again, its box is that large from the start. Else it's small for a moment, and the whole conversation drops by its height and comes back.
const picSizes = new Map();
let picWide = innerWidth;
addEventListener('resize', () => { if (innerWidth !== picWide) { picWide = innerWidth; picSizes.clear(); } }); // (turned: they're drawn another size)
const picAt = (b) => `${at()}:${b.dataset.pic}`;
function picIn(b, src) {
  const i = new Image(), was = b.dataset.as, free = () => { b.style.width = b.style.height = ''; };
  i.alt = '';
  if (was) { i.onload = () => { free(); if (b.offsetWidth) for (const k of [picAt(b), was]) picSizes.set(k, [b.offsetWidth, b.offsetHeight]); }; i.onerror = free; }
  i.src = src; b.replaceChildren(i);
}
function fillPics() {
  for (const t of app.querySelectorAll('.pown textarea:not([data-on])')) { t.dataset.on = '1'; ownGrow(t); }
  for (const b of app.querySelectorAll('[data-cpic]:not([data-on])')) {
    b.dataset.on = '1';
    const k = `card:${b.dataset.cpic}`, [id, q, n, what] = b.dataset.cpic.split('|');
    if (!S.pics.has(k)) { const p = call('pic', { id, at: q, n: Number(n), what, big: false }); S.pics.set(k, p); p.catch(() => S.pics.delete(k)); if (S.pics.size > 80) S.pics.delete(S.pics.keys().next().value); }
    S.pics.get(k).then((src) => { if (src) { const i = new Image(); i.alt = ''; i.onload = () => i.classList.toggle('tall', i.naturalHeight > i.naturalWidth); i.src = src; b.replaceChildren(i); } }).catch(() => { delete b.dataset.on; });
  }
  for (const b of app.querySelectorAll('[data-pic]:not([data-on]), [data-thumb]:not([data-on])')) {
    b.dataset.on = '1';
    const size = b.dataset.as && (picSizes.get(picAt(b)) || picSizes.get(b.dataset.as)); if (size) [b.style.width, b.style.height] = size.map((x) => `${x}px`);
    pic(b.dataset.pic || b.dataset.thumb).then((src) => { if (src) picIn(b, src); else if (b.matches('.fm-pic')) b.replaceWith(el(attOne({ name: b.title, note: 'can’t be found', off: true, icon: FAM_ICON.pic }))); else if (b.dataset.pic) b.hidden = true; }).catch(() => { delete b.dataset.on; });
  }
}
async function tune(id, k) {
  const [a, n, what] = k.split(':'), parts = [];
  let type = '';
  for (let from = 0, size = 1; from < size;) {
    const p = await call('sound', { id: id.slice(0, id.length - k.length - 1), at: a, n: Number(n), what, from }), d = Uint8Array.from(atob(p.d), (c) => c.charCodeAt(0));
    size = p.size; type = p.type; from += d.length; parts.push(d);
    if (!d.length) break;
  }
  return URL.createObjectURL(new Blob(parts, { type }));
}
// Sounds: played here from a small copy the Mac makes, brought piece by piece at the first tap.
const heard = soundPlayer({ tap: true, failed: (e) => drop(S.up ? e.message : `Not connected to ${mac()}. Try again when it’s back.`), load: (k) => {
  const id = `${at()}:${k}`;
  if (!S.tunes.has(id)) {
    const p = tune(id, k);
    S.tunes.set(id, p); // one download, however often it's tapped
    p.catch(() => S.tunes.delete(id));
    if (S.tunes.size > 12) { const [old, was] = S.tunes.entries().next().value; S.tunes.delete(old); was.then((u) => URL.revokeObjectURL(u), () => {}); }
  }
  return S.tunes.get(id);
} });
function fillSounds() {
  for (const row of app.querySelectorAll('.aud:not([data-on])')) {
    row.dataset.on = '1';
    const k = row.dataset.aud, id = `${at()}:${k}`, [a, n, what] = k.split(':');
    if (S.auds.has(id)) continue;
    call('sound', { id: at(), at: a, n: Number(n), what, from: -1 }).then((x) => {
      S.auds.set(id, x);
      const now = [...app.querySelectorAll('.aud')].find((y) => y.dataset.aud === k), item = S.talk && folds.item(a);
      if (now && item && id === `${at()}:${k}`) { const b = el(heardRow(item, Number(n))); b.dataset.on = '1'; now.replaceWith(b); heard.paint(); }
    }).catch(() => { delete row.dataset.on; });
  }
  heard.paint();
}
function closeBig() { const b = $('.view'); if (b) b.remove(); }
/* ---------- What an agent shows, looked at (src/phone-view.js): over the conversation ---------- */
// of: whose card it's on, when it isn't in this conversation's own words.
function see(key, name, to, of) { history.pushState({ talk: at(), see: { key, name: name || '', to: to || '', ...(of ? { of } : {}) } }, '', location.href); moved(); }
// Something pinned, from the list: seen by its pin, with where it's pinned under its name.
function seePin(key, name) { const g = S.home.groups.find((y) => (y.pins || []).some((x) => x.key === key)), x = g && g.pins.find((y) => y.key === key), p = x && (g.projects || []).find((y) => y.id === x.pj); saveTop(); history.pushState({ see: { key, pin: key, name, place: (p || g || { name: '' }).name } }, '', location.href); moved(); }
// The one that plays is listened to until it's shown, or gone.
let hearing = null;
function deaf() { if (hearing) removeEventListener('message', hearing); hearing = null; }
function closeSee() { deaf(); const b = $('.see'); if (b) b.remove(); S.see = null; }
function drawSee() {
  const x = history.state && history.state.see;
  if (!x) { const from = S.see && S.see.doing; closeSee(); if (from) running(); return; } // (back from one that runs: to all of them)
  if (S.see && (x.site ? S.see.site : x.out ? S.see.out === x.out : x.doing ? S.see.doing === x.doing : S.see.x && S.see.x.key === x.key && S.see.x.to === x.to && (S.see.x.in || '') === (x.in || ''))) return;
  closeSee();
  if (x.site) { openSite(); return; }
  if (x.doing) { openDoing(x.doing); return; }
  if (x.out) { if (cardAt(x.out).r) openOut(x.out); return; }
  const U = S.under;
  if (!x.in) S.under = null;
  if (U && !x.in && U.V.x.key === x.key && U.V.x.pin === x.pin) { S.see = U.V; app.append(U.box); $('.see .lk').scrollTop = U.top; return; }
  S.see = { x, part: 0, want: 0, n: 0 };
  app.append(el(`<div class="see" role="dialog" aria-label="${esc(x.name || 'What it shows')}"><div class="tb"><button class="ib" data-do="back" aria-label="Back">${I.back}</button><span class="t2"><b>${esc(x.name)}</b><small>${esc(x.place || '')}</small></span></div><div class="lk"><span class="spin"></span></div></div>`));
  seePart(0);
}
const one = (x) => { const i = x.in ? { in: x.in } : {}; if (x.pin) return { pin: x.pin, ...i }; const [a, n, what] = x.key.split(':'); return { id: x.of || at(), at: a, n: Number(n), what, to: x.to, ...i }; };
// A picture or file in the note that's shown, on its own. The note is kept as it is meanwhile: back is where they were in it.
function seeIn(to, name) { const x = S.see && S.see.x; if (x) { S.under = { V: S.see, box: $('.see'), top: $('.see .lk').scrollTop }; history.pushState({ ...(x.pin ? {} : { talk: at() }), see: { ...x, in: to, name } }, '', location.href); moved(); } }
// Its pictures, as they come in view. One that can't be had: its name.
function picsIn(box) {
  const V = S.see, o = new IntersectionObserver((l) => { for (const e of l) if (e.isIntersecting) { o.unobserve(e.target); call('view', { ...one(V.x), in: e.target.dataset.in }).then((r) => { if (!r.src) throw new Error(r.why); e.target.src = r.src; }).catch(() => e.target.replaceWith(e.target.alt)); } }, { root: box, rootMargin: '600px' });
  for (const i of box.querySelectorAll('img[data-in]:not([src])')) o.observe(i);
}
// One part of it: an artboard, a page, a tab. The one it was stays until the next has come.
async function seePart(part, want) {
  const V = S.see, n = ++V.n, live = () => S.see === V && V.n === n;
  V.part = part; V.want = want || 0;
  const slow = setTimeout(() => { if (live() && V.got) $('.see .lk').classList.add('wait'); }, 250);
  let r;
  try { r = await call('view', Object.assign(one(V.x), { part, want: V.want, turned: !!V.got })); } catch (e) { r = { v: 'bad', why: S.up || !/connection was lost/.test(e.message) ? e.message : `Not connected to ${mac()}. Try again when it’s back.` }; }
  clearTimeout(slow);
  if (!live()) return;
  deaf();
  const box = $('.see'), lk = el(`<div class="lk v-${r.v}"></div>`), old = box.querySelector('.lk'), same = r.v === 'sheet' && V.got && V.got.tab === r.tab && V.want;
  if (r.name) { $('.see b').textContent = r.name; $('.see small').textContent = V.x.place || `${r.type} · View only`; }
  V.got = r;
  if (r.part !== undefined) V.part = r.part; // (a link to one of them: the Mac says which it is)
  for (const x of box.querySelectorAll('.pill, .tabs')) x.remove();
  if (r.v === 'pic') { const i = new Image(); i.alt = r.label || ''; i.src = r.src; lk.append(el('<div class="zm"></div>')); lk.firstChild.append(i); zoomer(lk, lk.firstChild); if (r.live) playOf(lk.firstChild, r); }
  else if (r.v === 'text') lk.innerHTML = r.html !== undefined ? `<div class="nt">${r.html || '<p>There’s nothing in it yet.</p>'}</div>` : `<pre class="pt">${esc(r.plain)}${r.cut ? `\n…\n\nThe rest is on ${esc(mac())}.` : ''}</pre>`;
  else if (r.v === 'sheet') lk.append(sheetOf(r));
  else if (r.v === 'file') fileOf(lk, r, live);
  else lk.innerHTML = `<div class="one"><p>${esc(r.why)}</p></div>`;
  const keep = same ? [old.scrollLeft, old.scrollTop] : null;
  old.replaceWith(lk);
  if (r.v === 'text' && r.html) picsIn(lk);
  if (keep) [lk.scrollLeft, lk.scrollTop] = keep;
  if (r.parts > 1) box.append(el(`<div class="pill"><button class="ib" data-part="-1" aria-label="Earlier" ${r.part ? '' : 'disabled'}>${I.back}</button><span>${r.label ? `${esc(r.label)}, ` : ''}${r.part + 1} of ${r.parts}</span><button class="ib fl2" data-part="1" aria-label="Next" ${r.part < r.parts - 1 ? '' : 'disabled'}>${I.back}</button></div>`));
  if (r.tabs && r.tabs.length > 1) { box.append(el(`<div class="tabs">${r.tabs.map((t, i) => `<button data-tab="${i}" class="${i === r.tab ? 'on' : ''}">${esc(t)}</button>`).join('')}</div>`)); const on = $('.tabs .on'); on.scrollIntoView({ inline: 'center', block: 'nearest' }); }
}
// An artboard that moves plays over its picture, in a page shut off from this one (relay/phone/board.html). The picture
// gives it its size, and stays when it can't be played.
function playOf(zm, r) {
  const f = document.createElement('iframe');
  f.setAttribute('sandbox', 'allow-scripts'); f.title = r.label || 'Artboard'; f.tabIndex = -1; f.src = '/phone/board.html';
  const fit = () => { const k = zm.clientWidth / r.w; if (k) { f.style.width = `${r.w}px`; f.style.height = `${zm.clientHeight / k}px`; f.style.transform = `scale(${k})`; } };
  let sent = false;
  const hear = (e) => {
    if (e.source !== f.contentWindow || !e.data) return;
    if (e.data.board === 'ready' && !sent) { sent = true; f.contentWindow.postMessage({ board: r.live }, '*'); }
    if (e.data.board === 'shown') { fit(); f.classList.add('on'); deaf(); }
  };
  hearing = hear;
  addEventListener('message', hear);
  new ResizeObserver(fit).observe(zm);
  zm.append(f);
}
function sheetOf(r) {
  if (!r.rows.length) return el('<div class="one"><p>There’s nothing in this sheet yet.</p></div>');
  const right = new Set(r.right), bold = new Set(r.bold), tr = (row, i, t) => `<tr${bold.has(i) ? ' class="tot"' : ''}>${row.map((c, n) => `<${t}${right.has(n) ? ' class="r1"' : ''}><span>${esc(c)}</span></${t}>`).join('')}</tr>`;
  const more = r.of > r.rows.length ? `<button class="bt q more" data-do="rows">Show more of ${r.of.toLocaleString()} rows</button>` : '', cut = r.wide > r.rows[0].length ? `<p class="cut">Its first ${r.rows[0].length} of ${r.wide} columns. All of them are on ${esc(mac())}.</p>` : '';
  return el(`<div><table class="sht">${r.head ? `<thead>${tr(r.rows[0], 0, 'th')}</thead>` : ''}<tbody>${r.rows.slice(r.head ? 1 : 0).map((x, i) => tr(x, i + (r.head ? 1 : 0), 'td')).join('')}</tbody></table>${more}${cut}</div>`);
}
// Anything else the phone opens itself: brought here first, then a tap hands it over.
const sizeOf = (n) => (n < 1e6 ? `${Math.max(1, Math.round(n / 1e3))} KB` : `${(n / 1e6).toFixed(1)} MB`);
async function fileOf(lk, r, live) {
  lk.innerHTML = `<div class="one">${I.file}<h1>${esc(r.name)}</h1><p>${esc(r.type)} · ${sizeOf(r.size)}</p><button class="bt p" data-do="open" disabled>Open</button></div>`;
  const b = lk.querySelector('button'), x = one(S.see.x), parts = [];
  try {
    for (let from = 0, size = 1; from < size;) {
      const p = await call('bytes', Object.assign({ from }, x));
      if (!live()) return;
      const d = Uint8Array.from(atob(p.d), (c) => c.charCodeAt(0));
      size = p.size; from += d.length; parts.push(d);
      if (!d.length) break;
      b.textContent = from < size ? `${Math.round(from / size * 100)}%` : 'Open';
    }
    S.see.file = new File(parts, r.name, { type: KINDS[(/\.(\w+)$/.exec(r.name) || [])[1]] || 'application/octet-stream' });
    b.disabled = false; b.textContent = 'Open';
  } catch (e) { if (live()) lk.innerHTML = `<div class="one"><p>${esc(e.message)}</p></div>`; }
}
const KINDS = { docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation', zip: 'application/zip', mp4: 'video/mp4', mov: 'video/quicktime', mp3: 'audio/mpeg', m4a: 'audio/mp4', wav: 'audio/wav', html: 'text/html', csv: 'text/csv' };
async function openFile() {
  const f = S.see ? S.see.file : S.pjFile;
  if (navigator.canShare && navigator.canShare({ files: [f] })) { try { await navigator.share({ files: [f] }); } catch (e) { if (e.name !== 'AbortError') drop('The phone couldn’t open it.'); } return; }
  const a = document.createElement('a'); a.href = URL.createObjectURL(f); a.download = f.name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}
// Two fingers, or two taps: closer, where they are. What's in it is as wide as that says, and slides by itself.
// o: { side: what's left free at its sides, tap(x, y): one tap there, past(by): dragged on when there's no more to slide }
function zoomer(box, inner, o) {
  o = o || {};
  const side = o.side === undefined ? 32 : o.side;
  let z = 1, y0 = 0, late = 0, used = 0, was = null, tapAt = 0, tap = null, holdT = 0, held = null;
  const to = (n, x, y) => { // x, y: the point of the box that stays under the fingers
    const r = box.getBoundingClientRect(), k = Math.min(8, Math.max(1, n)), px = (box.scrollLeft + x - r.left - inner.offsetLeft) / inner.offsetWidth, py = (box.scrollTop + y - r.top - inner.offsetTop) / inner.offsetHeight;
    z = k; inner.style.width = z === 1 ? '' : side ? `calc((100% - ${side}px) * ${z})` : `${z * 100}%`;
    box.scrollLeft = px * inner.offsetWidth + inner.offsetLeft - (x - r.left); box.scrollTop = py * inner.offsetHeight + inner.offsetTop - (y - r.top);
  };
  const mid = (t) => [(t[0].clientX + t[1].clientX) / 2, (t[0].clientY + t[1].clientY) / 2], far = (t) => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
  box.addEventListener('touchstart', (e) => { used = Date.now(); y0 = e.touches[0].clientY; tap = e.touches.length === 1 ? { x: e.touches[0].clientX, y: e.touches[0].clientY } : null; if (e.touches.length === 2) was = { d: far(e.touches), z, m: mid(e.touches) }; }, { passive: true });
  // Held still: from then on it's a finger pressed on the page, until it leaves (press and hold, a slider drawn along).
  const at1 = (t) => { const r = inner.getBoundingClientRect(); return [(t.clientX - r.left) / r.width, (t.clientY - r.top) / r.height]; };
  const letGo = () => { clearTimeout(holdT); if (held) { const p = held; held = null; o.hold('up', ...p); return true; } return false; };
  if (o.hold) box.addEventListener('touchstart', (e) => {
    letGo();
    if (e.touches.length !== 1) return;
    const p = at1(e.touches[0]);
    holdT = setTimeout(() => { if (tap && p.every((n) => n >= 0 && n < 1)) { tap = null; held = p; o.hold('down', ...p); } }, 260);
  }, { passive: true });
  if (o.hold) box.addEventListener('touchcancel', letGo);
  box.addEventListener('touchmove', (e) => {
    if (held) { e.preventDefault(); used = Date.now(); held = at1(e.touches[0]); o.hold('move', ...held); return; }
    if (tap && Math.hypot(e.touches[0].clientX - tap.x, e.touches[0].clientY - tap.y) > 10) tap = null;
    used = Date.now();
    if (e.touches.length === 1 && o.past && !was) {
      const y = e.touches[0].clientY, by = y0 - y;
      if (by > 0 ? box.scrollTop + box.clientHeight >= box.scrollHeight - 1 : box.scrollTop <= 0) o.past(by, (e.touches[0].clientX - inner.getBoundingClientRect().left) / inner.offsetWidth, (y - inner.getBoundingClientRect().top) / inner.offsetHeight);
      y0 = y;
    }
    if (e.touches.length !== 2 || !was) return;
    e.preventDefault();
    const m = mid(e.touches);
    to(was.z * far(e.touches) / was.d, ...was.m);
    box.scrollLeft -= m[0] - was.m[0]; box.scrollTop -= m[1] - was.m[1];
    was = { d: far(e.touches), z, m };
  }, { passive: false });
  box.addEventListener('touchend', (e) => {
    if (letGo()) { e.preventDefault(); return; }
    if (e.touches.length < 2) was = null;
    if (o.lift && !e.touches.length && !tap) o.lift();
    if (!tap || e.touches.length) return;
    const p = e.changedTouches[0], now2 = Date.now();
    if (now2 - tapAt < 320) { e.preventDefault(); to(z > 1.05 ? 1 : 2.5, p.clientX, p.clientY); tapAt = 0; clearTimeout(late); } else { tapAt = now2; if (o.tap) { e.preventDefault(); one1(p.clientX, p.clientY); } }
  });
  const one1 = (x, y) => { const r = inner.getBoundingClientRect(), fx = (x - r.left) / r.width, fy = (y - r.top) / r.height; used = Date.now(); clearTimeout(late); if (fx >= 0 && fx < 1 && fy >= 0 && fy < 1) late = setTimeout(() => o.tap(fx, fy), 280); }; // (what was there when it was tapped: it may slide meanwhile)
  if (o.tap) box.addEventListener('click', (e) => { if (e.detail === 1) one1(e.clientX, e.clientY); else clearTimeout(late); }); // (a mouse)
  box.addEventListener('dblclick', (e) => to(z > 1.05 ? 1 : 2.5, e.clientX, e.clientY)); // (a mouse: an iPad's)
  box.addEventListener('gesturestart', (e) => e.preventDefault());
  return {
    get z() { return z; },
    // Goes to a part of it (0 to 1), closer if n says so; not while it's being looked around in.
    show(fx, fy, n) {
      if (Date.now() - used < 5000) return;
      if (n) { z = n; inner.style.width = side ? `calc((100% - ${side}px) * ${z})` : `${z * 100}%`; }
      if (z > 1.05) box.scrollTo({ left: inner.offsetLeft + fx * inner.offsetWidth - box.clientWidth / 2, top: inner.offsetTop + fy * inner.offsetHeight - box.clientHeight / 2, behavior: n ? 'auto' : 'smooth' });
    },
  };
}

/* ---------- The website an agent is on (src/phone-page.js) ---------- */
// Pictures of it, one asked for when the last has come. Only while it waits for the user there can it be used from here.
const pageAsk = () => (S.talk ? cardsHere().find((c) => c.k === 'page' && c.id === S.talk.id) : null);
const signAsk = () => (S.talk ? cardsHere().find((c) => c.page && c.id === S.talk.id) : null); // a sign-in with a page
const signing = () => !!signAsk() && !S.done;
const mineNow = () => !!(pageAsk() || signAsk()) && !S.done;
const doing = () => (S.talk.now ? S.talk.now.text : S.talk.status === 'needs' ? 'Waiting for you' : '');
const pageCall = (does, a) => call('page', Object.assign({ id: at(), does }, a));
// Its card in the conversation: a small one, again every few seconds.
async function siteCard() {
  const b = $('#site');
  if (!b || document.hidden || !S.up || S.see || S.siteBusy) return;
  S.siteBusy = true;
  try {
    const r = await pageCall('look', { have: b.dataset.is || '' });
    if (b.isConnected && r.src) { b.dataset.is = r.is; const i = new Image(); i.alt = ''; i.src = r.src; b.querySelector('.pg').replaceChildren(i); } else if (b.isConnected && r.why) { b.dataset.is = ''; b.querySelector('.pg').textContent = r.why; }
  } catch (e) { /* the next one */ } finally { S.siteBusy = false; }
}
setInterval(siteCard, 3000);
function openSite() {
  const V = S.see = { x: { site: true }, site: true, is: '', used: false };
  app.append(el(`<div class="see st" role="dialog" aria-label="${esc((S.talk.site || {}).name || 'Website')}"><div class="tb"><button class="ib" data-do="siteback" aria-label="Back">${I.back}</button><span class="t2"><b></b><small></small></span></div><div class="lk v-site"><div class="zm"></div><span class="spin"></span></div><div class="bot"></div></div>`));
  // While it's theirs to use, it's live (live.js); else a picture each time the last has come.
  V.live = liveSite({ begin: (a) => pageCall('live', a), say: (d) => S.link && S.link.loose('site', d), size: () => { const l = $('.see .lk'); return [l.clientWidth, l.clientHeight]; },
    drawn: () => { const z = $('.see .zm'); if (S.see !== V || !z || V.live.el.parentNode === z) return; siteShows(); V.is = ''; z.replaceChildren(V.live.el); } });
  let by = 0, at0 = [0.5, 0.5], t = 0, speed = 0, last = 0, glide = 0;
  const wide = () => (V.vw || 800) / $('.lk').clientWidth / V.zoom.z, wheel = (d) => V.live.touch({ t: 'wheel', x: at0[0], y: at0[1], dx: 0, dy: d * wide() });
  V.zoom = zoomer($('.lk'), $('.zm'), { side: 0, tap: (x, y) => { if (mineNow()) siteTap(V, x, y); },
    hold: (what, x, y) => { cancelAnimationFrame(glide); if (!mineNow() || !V.live.tab) return; V.used = true; V.live.touch({ t: what, x, y, b: 0, c: 1, m: what === 'move' ? ['leftButtonDown'] : [] }); },
    // It goes on by itself for a moment once the finger has left, as on any page.
    lift: () => {
      if (!V.live.tab || Date.now() - last > 60 || Math.abs(speed) < 0.2) { speed = 0; return; }
      let was = performance.now();
      const go = (now) => { const ms = Math.min(40, now - was); was = now; speed *= Math.exp(-ms / 325); if (S.see !== V || !V.live.tab || Math.abs(speed) < 0.03) { speed = 0; return; } wheel(speed * ms); glide = requestAnimationFrame(go); };
      glide = requestAnimationFrame(go);
    }, past: (d, x, y) => {
    if (!mineNow()) return;
    if (V.live.tab) { const n = Date.now(), ms = Math.max(8, n - last); cancelAnimationFrame(glide); speed = n - last > 120 ? d / 16 : speed * 0.6 + (d / ms) * 0.4; last = n; at0 = [x, y]; V.used = true; wheel(d); return; }
    by += d; at0 = [x, y];
    if (!t) t = setTimeout(() => { t = 0; const n = by / V.zoom.z * ((V.vw || 800) / $('.lk').clientWidth); by = 0; V.used = true; pageCall('scroll', { x: at0[0], y: at0[1], by: n }).then(() => soonSite(V, 60)).catch(() => {}); }, 90);
  } });
  // The field that's written in stays in sight over the keyboard.
  new ResizeObserver(() => { const l = $('.see .lk'), z = $('.see .zm'); if (S.see === V && V.field && z) l.scrollTop = z.offsetTop + V.tapY * z.offsetHeight - l.clientHeight / 2; }).observe($('.see .lk'));
  siteOver(); siteWords(); siteLoop(V);
}
// Something of the page is there: no more waiting, nor why it wasn't.
function siteShows() { for (const s of ['.see .lk > .spin', '.see .why']) { const e = $(s); if (e) e.remove(); } }
const soonSite = (V, ms) => { clearTimeout(V.t); V.t = setTimeout(() => siteLoop(V), ms); };
async function siteLoop(V) {
  if (S.see !== V) return;
  if (V.busy) { V.again = true; return; }
  if (document.hidden || !S.up) { soonSite(V, 1000); return; }
  V.busy = true;
  let r = null, f = null;
  try {
    const on = V.live.tab;
    f = V.field;
    if (mineNow() && !on) await V.live.begin(); else if (on && !mineNow()) { V.live.end(); await pageCall('live', { off: true }); }
    r = await pageCall('look', { big: true, have: V.is, live: !!V.live.tab });
    if (r && V.live.tab && (!r.live || r.tab !== V.live.tab)) V.live.end(); // (another page of it, or it ended: begun again)
  } catch (e) { /* lost: again when it's back */ }
  V.busy = false;
  if (S.see !== V) return;
  if (r && r.none) { if (!V.over) { V.over = true; $('.see .bot').dataset.over = '1'; siteWords(); } soonSite(V, 1500); return; }
  if (r) {
    V.over = false; V.name = r.name; V.host = r.host; if (r.vw) V.vw = r.vw;
    const z = $('.see .zm'), first = !V.is;
    if (!r.live && !V.sign) siteShows();
    if (r.say) drop(r.say);
    // The box tapped for a password is gone, or another has the keyboard: nothing more is typed for it.
    if (r.held === false && f && f === V.field && f.kind === 'password') { V.field = null; drop('The page has changed. Tap the box again.'); }
    if (!r.box && V.box) { V.box = ''; closeSheet(); }
    if (r.box) siteBox(V, r.box);
    else if (r.live) { if (r.why && !$('.see .why')) { siteShows(); z.replaceChildren(); $('.see .lk').append(el(`<div class="one why"><p>${esc(r.why)}</p></div>`)); } }
    else if (V.sign) { /* a sign-in's page is only shown live: what's there stays until it's back, or shut */ if (r.why) drop(r.why); }
    else if (r.why) { V.is = ''; z.replaceChildren(); $('.see .lk').append(el(`<div class="one why"><p>${esc(r.why)}</p></div>`)); }
    else if (r.src) {
      const i = new Image(); i.alt = ''; i.src = r.src;
      await Promise.race([i.decode().catch(() => {}), new Promise((ok) => setTimeout(ok, 400))]); // (no blink between two)
      if (S.see !== V) return;
      V.is = r.is; z.replaceChildren(i);
    }
    // Close up at what to tap; then along with the agent.
    if (r.at && !r.why && !r.box) { const k = r.at.map((n) => n.toFixed(2)).join(); if (k !== V.at) { V.at = k; V.zoom.show(r.at[0], r.at[1], first && mineNow() ? 2.4 : 0); } }
    siteWords();
  }
  soonSite(V, V.again ? 60 : 500); V.again = false;
}
// What's said around it: whose it is now, and what's asked.
function siteWords() {
  const V = S.see, t = S.talk, b = $('.see.st');
  if (!V || !V.site || !b || !t) return;
  const mine = mineNow(), n = V.name || (t.site || {}).name || 'Website';
  const sign = signing() || V.in, c = signAsk() || pageAsk() || {};
  b.classList.toggle('mine', mine || !!V.in);
  b.querySelector('.tb b').textContent = n;
  b.querySelector('.tb small').textContent = sign ? V.host || (t.site || {}).host || '' : mine ? (t.site || {}).host || '' : 'Website · View only';
  const key = JSON.stringify([mine, V.in || 0, V.field || 0, V.over || 0, mine ? (V.field ? 0 : [c.title, c.detail, c.acts]) : [doing(), t.status, t.working]]), bot = b.querySelector('.bot');
  if (bot.dataset.key === key) return;
  bot.dataset.key = key;
  const f = V.field;
  if (V.in) bot.innerHTML = `<p class="in1">${I.tick()}You’re in</p>`;
  else if (mine && f) {
    const pw = f.kind === 'password', kind = pw ? 'password' : { code: 'text', datetime: 'text' }[f.type] || f.type || 'text';
    bot.innerHTML = `<div class="ft"><span>${esc(f.name || (pw ? 'Password' : 'Write here'))}</span><button data-do="sitetype">Done</button></div>${f.lines ? '<textarea id="field" rows="3"></textarea>' : `<input id="field" type="${esc(kind)}" ${f.type === 'code' ? 'inputmode="numeric" autocomplete="one-time-code"' : 'autocomplete="off"'} ${f.type === 'email' ? 'autocapitalize="off"' : ''} enterkeyhint="done">`}`;
    const i = $('#field'); i.value = f.value || ''; i.focus();
  } else if (sign) bot.innerHTML = `<p>Continues once you’re in</p>${signing() && act(c, 'page-done') ? '<button class="bt big" data-act="page-done">I’m signed in</button>' : ''}`;
  else if (mine) bot.innerHTML = `<div class="sb"><span>${esc(c.title)}</span><button class="bt soft" data-do="siteback1">Done</button></div>`;
  else bot.innerHTML = `<div class="who">${mark(t.name)}<span class="c"><b>${esc(t.name)}</b><small>${t.now ? '<i class="car"></i>' : ''}${esc(V.over ? (t.now ? t.now.text : 'It has gone on from this page') : doing())}</small></span>${t.status === 'running' && t.working ? `<button class="bt" data-do="stop">${I.stop}Stop</button>` : ''}</div>`;
}
const act = (c, id) => ((c && c.acts) || []).some((a) => a.id === id);
// A sign-in's page: open while it waits, and shut by itself once they're in.
function siteOver() {
  const V = S.see;
  if (!V || !V.site) return;
  if (signing()) { if (!V.sign) { V.sign = true; V.was = S.talk.in || 0; } return; }
  if (!V.sign || V.in) return;
  if ((S.talk.in || 0) === V.was) { if (!mineNow()) history.back(); V.sign = false; return; } // (not now, or stopped)
  V.in = true; V.field = null; siteWords();
  setTimeout(() => { if (S.see === V) history.back(); }, 1200);
}
// A button of the sign-in's card, pressed for them at the home. “Sign in” fills in what the vault has and goes on from there.
async function signAct(id) {
  const c = signAsk(), t = at();
  if (!c || S.busy === c.q) return;
  if (!S.up) { drop(`Not connected to ${mac()}.`); return; }
  S.busy = c.q; drawCard();
  let r = null;
  try { r = await call('page', { id: t, does: 'act', q: c.q, act: id }); } catch (e) { drop(S.up ? e.message : 'The connection was lost. Look whether it went.'); }
  if (S.busy === c.q) S.busy = '';
  if (r && r.why) drop(r.why);
  // Google's own page is theirs to go on with.
  else if (r && id === 'google' && S.page === 'talk' && at() === t && !S.see) DO.site();
  drawCard();
}
// The page stopped to say or ask something: it goes on once that's answered.
function siteBox(V, b) {
  if (!mineNow()) return;
  if (V.box === b.message && $('.sh')) return;
  V.box = b.message; V.field = null; closeSheet();
  app.append(el('<div class="scr"></div>'), el(`<div class="sh" role="alertdialog" aria-label="The page asks"><div class="grab"></div><h3>${esc(V.name || 'The page')} says</h3><p>${esc(b.message || ' ')}</p><div class="bs">${b.type === 'alert' ? '' : '<button class="bt soft" data-box="0">Cancel</button>'}<button class="bt p" data-box="1">OK</button></div></div>`));
}
async function siteTap(V, x, y) {
  V.used = true; V.tapY = y; V.field = null; siteWords();
  const r0 = $('.see .zm').getBoundingClientRect(), dot = el('<i class="tapped"></i>');
  dot.style.left = `${x * 100}%`; dot.style.top = `${y * 100}%`; $('.see .zm').append(dot); setTimeout(() => dot.remove(), 600);
  let r;
  try { r = await pageCall('tap', { x, y }); } catch (e) { drop(e.message); return; }
  if (S.see !== V || !r0) return;
  if (r.kind === 'no') drop(r.why);
  else if (r.kind === 'text' || r.kind === 'password') { V.field = r; siteWords(); }
  else if (r.kind === 'choose') { closeSheet(); app.append(el('<div class="scr" data-do="sheetoff"></div>'), el(`<div class="sh" role="dialog"><div class="grab"></div><h3>${esc(r.name || 'Choose one')}</h3><div class="chs">${r.options.map((c, i) => `<button class="sr" data-choose="${i}" ${c.off ? 'disabled' : ''}><span>${esc(c.text)}</span>${i === r.at ? I.tick() : ''}</button>`).join('')}</div></div>`)); V.pick = [x, y]; }
  soonSite(V, 60);
}
async function siteType() {
  const V = S.see, i = $('#field');
  if (!V || !i) return;
  if (!S.up) { drop(`Not connected to ${mac()}.`); return; } // (what they wrote stays)
  const text = i.value, f = V.field || {}, pw = f.kind === 'password';
  if (pw) i.value = ''; // (a password stays nowhere here)
  i.blur(); V.field = null; siteWords();
  try { const r = await pageCall('type', { text, pw }); if (r.kind === 'no') drop(r.why); } catch (e) {
    drop(e.message);
    if (S.see === V && !V.field && mineNow()) { V.field = Object.assign({}, f, { value: pw ? '' : text }); siteWords(); } // (it didn't get there: once more)
  }
  soonSite(V, 60);
}
async function handBack(leaveIt) {
  const V = S.see;
  if (V.live) V.live.end();
  if (mineNow() && !signing() && (V.used || !leaveIt)) { try { await pageCall('back', { q: pageAsk().q }); } catch (e) { drop(e.message); return; } }
  history.back();
}

/* ---------- Talk to Pylon ---------- */
// The call (phone/voice.js): a button on Home and in each conversation's box; while it's on, a card in its place.
// Not there while ChatGPT isn't connected on the Mac: it comes by itself once it is. (An older Mac doesn't say: there, then.)
const noTalk = () => !!voice.V.can && !(voice.V.can.ready === null ? voice.V.can.stood === '' : voice.V.can.ready);
const lv = '<span class="lv idle" aria-hidden="true"><b></b><b></b><b></b><b></b><b></b></span>';
const canCall = (V) => ({
  mic: ['Pylon can’t hear you', `Allow the microphone for Pylon in ${apple ? 'the iPhone’s' : 'this phone’s'} Settings.`, 'Try again'],
  left: ['Voice is off', 'It ended when you left Pylon.', 'Talk again'], idle: ['Voice is off', 'Nobody spoke for two minutes.', 'Talk again'],
  taken: ['Voice is off', 'You’re talking somewhere else now.', 'Talk here'], lost: ['Voice is off', 'The connection was lost.', 'Talk again'],
  quit: ['Voice is off', `Pylon closed or reopened on ${mac()}.`, 'Talk again'],
}[V.why] || (/Plus/.test(V.why) ? ['Talking needs ChatGPT Plus', 'Your ChatGPT account doesn’t have it.'] : /needs ChatGPT|Codex, signed|with ChatGPT/.test(V.why) ? ['Talking needs ChatGPT', `Connect it in Pylon on ${mac()}.`] : ['Couldn’t start talking', V.why, 'Try again']));
// Under the name of who the call is with: what the others do, or how it goes; whose turn it is, the bars say.
function voiceWho(V) {
  if (V.state === 'starting') return 'Connecting…';
  if (V.busy && !V.speaking && !V.talking) return 'Looking…';
  return (V.call && V.call.sub) || (V.speaking ? 'Speaking' : 'Listening');
}
function drawVoice() {
  drawNew();
  const box = $('#vb'), V = voice.V;
  if (!box) return;
  const home = S.page === 'home', on = V.state !== 'off';
  let h = '';
  if (on) {
    // What's said shows here, but not what is in the conversation under it anyway: the agent's answer, its question.
    const C = V.call || {}, here = V.to && V.to.id === at(), who = V.to ? V.to.name : 'Pylon', live = V.state === 'live';
    const text = V.picked && V.picked.words ? V.picked.words : !V.said ? (live && !here ? 'Say what you need.' : '') : here && V.said.quiet ? '' : V.said.me ? `“${V.said.text}”` : V.said.text;
    const a = !C.offer && V.about && V.about.id !== at() && (!V.to || V.about.id !== V.to.id) ? V.about : null, row = (x, small, end) => `<div class="to">${mark(x.name)}<span class="c"><b>${esc(x.name)}</b><small>${small}</small></span>${end}</div>`;
    h = `<div class="vb on" role="status"><div class="v1">${mark(who)}<span class="s2"><b>${esc(who)}</b><small class="s"></small></span>${lv}<button class="end" data-do="voice">End</button></div>${text ? `<p>${esc(text)}</p>` : ''}`
      + (C.offer ? row(C.offer, '<span class="dot"></span>Needs you', '<button class="bt p" data-do="take">Take it</button>') : '')
      + (a ? (a.needs ? row(a, '<span class="dot"></span>Needs you', `<button class="bt p" data-visit="${esc(a.id)}">Open</button>`) : `<button class="to" data-visit="${esc(a.id)}">${mark(a.name)}<span class="c"><b>${esc(a.name)}</b><small>Got your message</small></span>${I.right}</button>`) : '') + '</div>'
      // Another agent's approval: its card, right here, for the tap it takes.
      + (C.card && C.card.id !== at() && !(S.page === 'talk' && S.card && S.card.q === (C.card.card || {}).q) ? `<div class="vcard" data-vcard>${needHtml(C.card)}</div>` : '');
  } else if (V.why) {
    const [t, d, again] = canCall(V), b = noTalk() ? '' : again;
    h = `<div class="vb" role="alert"><div class="v1"><span class="h">${esc(t)}</span><button class="x" data-do="voicex" aria-label="Close">${I.x(16)}</button></div><p class="d">${esc(d)}</p>${b ? `<div class="bs"><button class="bt${V.why === 'mic' ? '' : ' p'}" data-do="voice">${V.why === 'mic' ? '' : I.mic(18)}${b}</button></div>` : ''}</div>`;
  } else if (home && !noTalk()) h = `<button class="talk" data-do="voice" aria-label="Talk to Pylon">${I.mic(20)}Talk</button>`;
  if (box._h !== h) { const stay = ownStay(); box._h = h; box.innerHTML = h; fillPics(); stay(); }
  voiceTick();
  if (home) $('.scroll').style.paddingBottom = on || h.startsWith('<div') ? `${box.offsetHeight + 44}px` : '';
  else drawSend();
  voiceLevel();
}
// The answer given by voice, ticked on its card for the moment it can still be changed.
function voiceTick() {
  const p = voice.V.picked, l = p && p.labels;
  for (const [box, c] of [[$('#card .ask'), S.card]]) {
    if (!box || !c || c.k !== 'question') continue;
    box.querySelectorAll('[data-op]').forEach((b) => (b.closest('.fop') || b).classList.toggle('said', !!l && p.q === c.q && l.includes((c.options[Number(b.dataset.op)] || {}).label)));
  }
}
// How loud it is, a few times a second: only the level and whose it is.
const LV = [0.55, 1, 0.7, 0.9, 0.5];
function voiceLevel() {
  const V = voice.V, l = $('#vb .lv'), s = $('#vb .s');
  if (!l) return;
  const it = V.speaking, idle = !it && !V.talking, v = it ? V.it : V.me, who = voiceWho(V);
  l.className = `lv${it ? ' it' : idle ? ' idle' : ''}`;
  [...l.children].forEach((b, i) => { b.style.height = `${idle ? 3 : Math.round(5 + 17 * Math.min(1, v * 1.6) * LV[i])}px`; });
  if (s && s.textContent !== who) s.textContent = who;
}

/* ---------- The Mac's name, tapped ---------- */
function closeSheet() { for (const x of app.querySelectorAll('.scr, .sh')) x.remove(); }
const linkWord = () => (S.up ? 'Connected.' : 'Not connected now. Pylon keeps trying.');
// How much of each AI's plan is used (the Mac says it; one with an older Pylon doesn't): over Notifications, and as it changes.
const limitsHtml = () => (S.limits || []).filter((x) => AI_MARK[x.ai]).map((x) => `<div class="lim"><svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" fill-rule="evenodd" aria-hidden="true">${AI_MARK[x.ai]()}</svg><div><b>${esc(x.name)}</b>`
  + x.rows.map((w) => `<div class="lw"><span>${esc(w.name)}</span>${limitBar(w).replace(/style="width:([\d.]+)%"/, 'data-w="$1"')}<span class="un${nearFull(w) ? ' lo' : ''}">${Number(w.used)}%</span><span>${esc(resetsAt(w.resets, Date.now() - S.skew))}</span></div>`).join('') + '</div></div>').join('');
// (A style in the words of a page is refused, by the page's own rules: the bars get their width after.)
const limitsWide = () => { for (const b of document.querySelectorAll('.sh .lims [data-w]')) b.style.width = `${b.dataset.w}%`; };
let limitsN = 0;
// (What came by itself meanwhile is newer than the answer.)
const limitsAsk = () => { const n = limitsN; call('limits', {}).then((l) => { if (n === limitsN) limitsSet(l); }).catch(() => {}); };
function limitsSet(l) {
  S.limits = Array.isArray(l) ? l : []; limitsN++;
  const b = $('.sh .lims');
  if (b) { b.innerHTML = limitsHtml(); limitsWide(); }
}
// Which of this phone's Pylons is on screen: with more than one, or one to be had (phone/cloud.js).
function pyRows() {
  const l = pylons.list(), more = cloud.rows();
  if (l.length < 2 && !more) return '';
  return `<div class="pys">${l.map((p) => { const c = p.id && cloud.pick(p.at), w = c ? c.word : p.on && !S.up ? 'Not connected' : ''; return `<button class="sr" ${c && c.id ? `data-clo="page" data-clid="${esc(c.id)}"` : `data-py="${esc(p.id)}"`}${p.on ? ' aria-current="true"' : ''}>${p.id ? I.cloud : I.mac1}<span>${esc(p.name)}</span>${w ? `<em>${esc(w)}</em>` : ''}${p.on ? I.tick(20) : c && c.id ? I.right : ''}</button>`; }).join('')}${more}</div>`;
}
function sheet(sure) {
  const l = pylons.list(), rows = pyRows(), first = l.find((p) => !p.id) || l[0], all = l.map((p) => p.name).join(' and ');
  const body = sure ? `<h3>Disconnect this phone?</h3><p>${l.length > 1 ? `It’s disconnected from ${esc(all)}. ` : ''}To use it again, show a new QR code on ${esc(first ? first.name : mac())}.</p><div class="bs"><button class="bt soft" data-do="sheetoff">Not now</button><button class="bt soft no" data-do="disconnect">Disconnect</button></div>`
    : `${rows || `<h3>${esc(mac())}</h3><p>${linkWord()}</p>`}<div class="lims">${limitsHtml()}</div>${canPush && S.vapid ? `<button class="sr" data-do="push" role="switch" aria-checked="${!!S.push}">${I.bell}<span>Notifications</span><i class="sw${S.push ? ' on' : ''}"></i></button>` : ''}<button class="sr no" data-do="sure">${I.phone(20)}<span>Disconnect this phone</span></button>`;
  upSheet(body);
  limitsWide();
}
// Its Notifications switch as it stands now: the same switch, so its knob glides.
function pushSet() {
  const b = $('.sh [data-do="push"]');
  if (!b) return;
  b.setAttribute('aria-checked', String(!!S.push));
  b.querySelector('.sw').classList.toggle('on', !!S.push);
  const p = $('.sh > p');
  if (p) p.textContent = linkWord();
}
function upSheet(body) {
  // One that's open stays, and the dark behind it: only what's in it changes.
  const open = $('.sh');
  if (open) { open.innerHTML = `<div class="grab"></div>${body}`; open.style.transform = ''; return; }
  app.append(el('<div class="scr" data-do="sheetoff"></div>'), el(`<div class="sh" role="dialog"><div class="grab"></div>${body}</div>`));
  // It goes with a swipe down.
  const s = $('.sh'); let y0 = 0, y = 0, in1 = 0; // (down in a long list first scrolls that)
  s.addEventListener('touchstart', (e) => { const b = e.target.closest('.dgs, .lims'); in1 = b ? b.scrollTop : 0; y0 = e.touches[0].clientY; y = 0; }, { passive: true });
  s.addEventListener('touchmove', (e) => { y = in1 > 0 ? 0 : Math.max(0, e.touches[0].clientY - y0); s.style.transform = `translateY(${y}px)`; }, { passive: true });
  s.addEventListener('touchend', () => { if (y > 60) closeSheet(); else s.style.transform = ''; });
}

/* ---------- Touches ---------- */
const DO = {
  connect: () => connect(scanned()), type: () => { if (S.link) S.link.end(); mail.end(); S.link = null; S.dev = null; typeCode(); },
  try: () => { S.off = false; draw(); wake(true); clearTimeout(S.farT); S.farT = setTimeout(isOff, FAR_MS); },
  tellyes: pushOn, tellno: () => { keep('pylon-tell', 1); drawHome(); },
  push: async () => { if (!S.up) { drop(`Not connected to ${mac()}.`); return; } try { await (S.push ? pushOff() : pushOn()); } catch (e) { drop(e.message); } pushSet(); },
  pjadd: () => { picking = Date.now(); $('#pfile').click(); }, pjnew: newPjAgent,
  back: () => history.back(), doing: running, mac: () => { sheet(); limitsAsk(); cloud.fresh(); }, sheetoff: closeSheet, sure: () => sheet(true),
  disconnect: () => { closeSheet(); leaveAll(); },
  earlier: () => { S.end = false; S.want += MORE; look(); }, renew: () => { if (newer && !busyNow()) renew(); else drawNew(); }, attach: () => { adds = ''; picking = Date.now(); $('#file').click(); }, send, open: openFile, site: () => { history.pushState({ talk: at(), see: { site: true } }, '', location.href); moved(); }, siteback: () => handBack(true), siteback1: () => handBack(false), sitetype: siteType, code: sendOtp, pagenot: () => answer('page', { does: 'back', not: true }), rows: () => seePart(S.see.part, S.see.got.rows.length + 400),
  stop: () => call('stop', { id: S.talk.id }).catch((e) => drop(e.message)),
  voice: () => {
    if (voice.V.state !== 'off') { voice.stop(); return; }
    if (!S.up) { drop(`Not connected to ${mac()}.`); return; }
    if (document.activeElement) document.activeElement.blur();
    heard.stop();
    voice.start(S.page === 'talk' && S.talk ? { id: S.talk.id, name: S.talk.name } : null);
  }, take: () => voice.take(), voicex: () => voice.close(), decline: () => answer('decline', {}), picked: () => { const c = S.card, l = labels(c); if (!boxToo(c.q)) return; if (ownHas(c.q)) { ownSend(c.id, c.q, l, c.title); return; } if (!l.length) { drop('Pick at least one, or reply in your own words.'); return; } answer('answer', { choice: 'answer', picked: l }); },
  dnext: () => deckDo('next'), dfold: () => deckDo('fold'), dopen: () => deckDo('open'),
};
app.addEventListener('click', (e) => {
  const q = (s) => e.target.closest(s);
  let b;
  if (heard.click(e)) return;
  ownTap(e);
  if ((b = q('[data-act]'))) { signAct(b.dataset.act); return; }
  if (q('[data-aipage]')) { AI.page(S.card); return; }
  if (q('[data-aigo]')) { AI.send(S.card); return; }
  if ((b = q('a[data-href]'))) { e.preventDefault(); window.open(b.dataset.href, '_blank', 'noopener'); return; }
  if ((b = q('a[data-dlink]'))) { e.preventDefault(); const g = b.closest('.list-in'); if (g && g.dataset.k) see(`${g.dataset.k.replace(/^s/, '')}:0:link`, b.textContent, b.dataset.dlink); return; }
  if ((b = q('[data-do]'))) { DO[b.dataset.do](); return; }
  { const c = cloud.click(q); if (c) { if (c !== 'link') e.preventDefault(); return; } }
  if ((b = q('[data-py]'))) { const p = b.dataset.py; closeSheet(); if (S.py && p !== S.py.id) swap(pylons.list().some((x) => x.id === p) ? pylons.show(p) : null); return; }
  if ((b = q('[data-visit]'))) { visit(b.dataset.visit); return; }
  if (q('[data-more]')) { moreWords(); return; }
  if ((b = q('[data-go]'))) { if (b.dataset.q !== undefined) S.front = { id: b.dataset.go, q: b.dataset.q }; S.toSite = b.dataset.page !== undefined ? b.dataset.go : ''; go(b.dataset.go); return; }
  if (jobs.tap(q)) return;
  if ((b = q('[data-jobgo]'))) { const [p, j] = b.dataset.jobgo.split(':'); jobs.ask(j); goPj(p); return; }
  if ((b = q('[data-pn]'))) { seePin(b.dataset.pn, b.querySelector('b').textContent); return; }
  if ((b = q('[data-pj]'))) { goPj(b.dataset.pj); return; }
  if ((b = q('[data-pjf]'))) { const f = S.pj.items.find((x) => x.rel === b.dataset.pjf); if (f) openPjFile(f); return; }
  if ((b = q('[data-pjd]'))) { goPj(inPj(), b.dataset.pjd); return; }
  if (q('a.poopen')) return; // (its link opens it)
  if ((b = q('[data-pjm]'))) { openMade(b.dataset.pjm); return; }
  if (q('[data-pjall]')) { S.pjAll = inPj(); drawPj(); return; }
  if ((b = q('[data-pjv]'))) { openVersion(b.dataset.pjv); return; }
  if ((b = q('[data-pjback]'))) { b.disabled = true; const own = S.pj && S.pj.pylon; b.textContent = own ? 'Undoing…' : 'Going back…'; pjCall('back', { to: b.dataset.pjback }).then((r) => { closeSheet(); if (own) { drop('Undone. Pylon reopens in a moment.'); return; } drop(`Went back. The newer changes are still in the list.${r && r.aside ? ` ${r.aside === 1 ? 'One file that wasn’t saved is' : `${r.aside} files that weren’t saved are`} in the project’s “Set aside” folder on ${mac()}.` : ''}`); lookPj(); }, (err) => { closeSheet(); drop(err.message); }); return; }
  if ((b = q('[data-rgo]'))) { runDo(b.dataset.rgo, 'start'); return; }
  if ((b = q('[data-rstop]'))) { const { r } = cardAt(b.dataset.rstop); if (r) { b.disabled = true; runDo(b.dataset.rstop, r.force ? 'force' : 'stop').finally(() => { b.disabled = false; }); } return; }
  if ((b = q('[data-rsay]'))) { runSay(b.dataset.rsay === 'yes'); return; }
  if ((b = q('[data-doing]'))) { history.pushState({ talk: at(), see: { doing: b.dataset.doing } }, '', location.href); moved(); return; }
  if ((b = q('[data-rout]'))) { history.pushState({ talk: at(), see: { out: b.dataset.rout } }, '', location.href); moved(); return; }
  if ((b = q('[data-rcopy]'))) { const [k, n] = b.dataset.rcopy.split(':'), x = S.talk.items.find((y) => y.k === k); navigator.clipboard.writeText(shells(x.text)[Number(n)].shown).then(() => runCopied(b), () => drop('Couldn’t copy it.')); return; }
  if ((b = q('[data-rat]'))) { openRun(b.dataset.rat, 'at'); return; }
  if ((b = q('[data-ropen]'))) { if (!runPicked(b)) openRun(b.dataset.ropen); return; }
  if ((b = q('[data-near]'))) { nearDo(b); return; }
  if ((b = q('[data-say]'))) { answer('answer', { choice: b.dataset.say }); return; }
  if ((b = q('[data-op]'))) {
    const i = Number(b.dataset.op), c = S.card, on = picks(c.q);
    if (!c.multi && ownHas(c.q)) { ownSend(c.id, c.q, [c.options[i].label], c.title); return; }
    if (!c.multi) { answer('answer', { choice: 'answer', picked: [c.options[i].label] }); return; }
    if (on.has(i)) on.delete(i); else on.add(i);
    b.closest('.op').classList.toggle('on'); b.setAttribute('aria-pressed', on.has(i));
    return;
  }
  if ((b = q('[data-fold]'))) { folds.press(b.dataset.fold); return; }
  if ((b = q('[data-open]'))) {
    const k = b.dataset.open, on = !S.open.has(k), g = b.closest('.list-in'), key = g.dataset.k, words = b.closest('.say, .wsay, .fm-msg'), at = () => $(`#items > [data-k="${CSS.escape(key)}"] [data-open="${CSS.escape(k)}"]`);
    folds.step(b, at, on, () => {
      if (on) S.open.add(k); else S.open.delete(k);
      S.end = false; const to = group(folds.item(key)); g.replaceWith(to); fillPics(); fillSounds();
      // Folded from further down: its top comes back into view.
      const sc = $('.scroll'), up = to.getBoundingClientRect().top - sc.getBoundingClientRect().top; if (up < 0 && !on) sc.scrollTop += up - 8;
      // A message that opened has its row too.
      if (words) ownRows.point(on ? at() : null);
    });
    if (!S.open.has(k)) folds.shut();
    return;
  }
  if ((b = q('[data-wopen]'))) { // (what was tapped stays where it is; folded from further down, its top comes back)
    const k = b.dataset.wopen, sc = $('.scroll'), at = () => $(`#tail [data-wopen="${CSS.escape(k)}"]`).closest('.you').getBoundingClientRect().top, was = Math.max(at(), sc.getBoundingClientRect().top + 8);
    if (!S.open.delete(k)) S.open.add(k);
    S.end = false; drawTail(); sc.scrollTop += at() - was;
    return;
  }
  if ((b = q('[data-try]'))) { if (!S.out.some((m) => m.id === S.talk.id)) send(b.dataset.try); return; } // (tapped twice: once)
  if ((b = q('[data-takeback]'))) { takeBack(b.dataset.takeback); return; }
  if ((b = q('[data-tback]'))) { theirBack(b); return; }
  if ((b = q('[data-wcopy]'))) { const m = S.talk.queue.concat(S.out).find((x) => (x.mid || x.id) === b.dataset.wcopy); if (m) navigator.clipboard.writeText(m.text || '').then(() => drop('Copied'), () => {}); return; }
  if ((b = q('[data-now]'))) { b.disabled = true; call('now', { id: S.talk.id, qid: b.dataset.now }).catch((err) => drop(err.message)); return; }
  if ((b = q('.pown'))) {
    const o = b.dataset.own, x = q('[data-orm]');
    if (x) { const [f] = (S.files[ownKey(o)] || []).splice(Number(x.dataset.orm), 1); if (f && f.url) URL.revokeObjectURL(f.url); ownDraw(o); } else if (q('[data-oadd]')) { adds = o; picking = Date.now(); $('#file').click(); } else if (q('[data-osend]')) ownGo(b); else b.querySelector('textarea').focus();
    return;
  }
  if ((b = q('[data-rm]'))) { const [f] = S.files[S.talk.id].splice(Number(b.dataset.rm), 1); if (f && f.url) URL.revokeObjectURL(f.url); drawPics(); return; }
  if ((b = q('[data-csee]'))) { const [id, c, n, what] = b.dataset.csee.split('|'); see(`${c}:${n}:${what}`, b.dataset.name, '', id); return; }
  if ((b = q('.nt [data-in]'))) { seeIn(b.dataset.in, b.dataset.name); return; }
  if ((b = q('[data-see]'))) { see(b.dataset.see, b.dataset.name || (b.querySelector('b') || b.querySelector('span')).textContent); return; }
  if ((b = q('[data-choose]'))) { const V = S.see; closeSheet(); if (V && V.pick) pageCall('choose', { x: V.pick[0], y: V.pick[1], n: Number(b.dataset.choose) }).then((ok) => { if (!ok) drop('That list isn’t there any more. Tap it again.'); soonSite(V, 60); }).catch((err) => drop(err.message)); return; }
  if ((b = q('[data-box]'))) { const V = S.see; closeSheet(); if (V) { V.box = ''; pageCall('box', { ok: b.dataset.box === '1' }).catch((err) => drop(err.message)).finally(() => soonSite(V, 200)); } return; }
  if ((b = q('[data-part]'))) { seePart(S.see.part + Number(b.dataset.part)); return; }
  if ((b = q('[data-tab]'))) { seePart(Number(b.dataset.tab)); return; }
  if ((b = q('[data-pic]'))) {
    pictureViewer(b, { phone: true, host: app, cross: I.x(22), close: closeBig,
      load: (item) => pic(item.dataset.pic, true), failed: (e) => { closeBig(); drop(e.message); } });
    return;
  }
  if (q('.box') && !q('textarea')) $('#text').focus(); // the box's edge is the box too
});
app.addEventListener('input', (e) => {
  if (cloud.input(e.target)) return;
  if (e.target.id === 'code') { const v = typed(); e.target.value = v; boxes(); $('.err').hidden = true; if (v.length === 8) { e.target.blur(); sendCode(v); } }
  if (e.target.id === 'aicode') AI.typed(S.card, e.target, e.inputType === 'insertFromPaste');
  if (e.target.id === 'otp') { const c = S.card, v = otp(); if (c.n && v.length === c.n) sendOtp(); }
  if (e.target.matches('.pown textarea')) { const o = e.target.closest('.pown').dataset.own, v = e.target.value; if (v) S.drafts[ownKey(o)] = v; else delete S.drafts[ownKey(o)]; saveDrafts(); ownGrow(e.target); sendShow(e.target.closest('.pown'), o); }
  if (e.target.id === 'text') { const v = e.target.value; if (v) S.drafts[S.talk.id] = v; else delete S.drafts[S.talk.id]; saveDrafts(); grow(); drawSend(); }
});
app.addEventListener('keydown', (e) => { if (e.key === 'Enter' && cloud.key(e.target)) { e.preventDefault(); return; } if (e.target.id === 'aicode' && e.key === 'Enter') { e.preventDefault(); AI.send(S.card); } if (e.target.id === 'otp' && e.key === 'Enter') { e.preventDefault(); sendOtp(); } if (e.target.id === 'field' && e.key === 'Enter' && e.target.tagName === 'INPUT') { e.preventDefault(); siteType(); } });
app.addEventListener('submit', (e) => { e.preventDefault(); if (cloud.submit(e.target)) return; if (e.target.className === 'pjnew') makePjAgent(); });
app.addEventListener('change', (e) => { if (e.target.id === 'pfile') { const l = [...e.target.files]; e.target.value = ''; picking = 0; addPjFiles(l); return; } if (e.target.id === 'file') { const l = [...e.target.files]; e.target.value = ''; adding++; picking = 0; attach(l, adds).finally(() => { adding--; }); } });

attFits(); // how many attachments fit in a row

/* ---------- The phone itself ---------- */
// The keyboard covers the page instead of making it smaller: the page gets as high as what's left.
const vv = window.visualViewport;
function fit() {
  if (!vv) return;
  const kb = window.innerHeight - vv.height > 120, had = app.classList.contains('kb');
  app.style.height = kb ? `${vv.height}px` : ''; app.style.top = kb ? `${vv.offsetTop}px` : '';
  if (kb !== had && cards.held()) unheld({}); // (a card is lower with the keyboard up: one held down goes back, the conversation with it, and stands as it is now)
  if (app.classList.toggle('kb', kb) !== had && S.talk && !S.talk.now) { S.rowOf = ''; const r = $('.rowroom'); if (r) r.remove(); }
  // Turned or pinched: the full height isn't known now, so a keyboard that was up still is, until the height grows.
  if (vv.width !== wide) { wide = vv.width; tall = 0; low = up ? vv.height : 0; even = null; hadKeys = up; }
  tall = Math.max(tall, vv.height);
  if (low) low = vv.height - low > 120 ? 0 : Math.min(low, vv.height);
  // Put away: the box is let go too, or an iPhone takes it for one still being written in, and a tap brings no keyboard.
  if (up && !keys()) { letGo(); setTimeout(settle, 60); setTimeout(settle, 700); }
  up = keys();
  putBack();
  if (up) { own = false; dead = 0; tried = false; hadKeys = true; }
}
let wide = 0, tall = 0, low = 0, up = false, hadKeys = false;
let own = false, used = 0, since = 0; // a keyboard of its own; when the box was last written in, and when it took the focus
const keys = () => !!vv && (low > 0 || tall - vv.height > 120); // the keyboard is on screen
const inBox = () => { const a = document.activeElement; return a && /^(INPUT|TEXTAREA)$/.test(a.tagName) ? a : null; };
// After the keyboard (or a call) an iPhone may go on placing touches as if it were still there, though the page looks
// right: a tap on Talk lands in the message box (WebKit 254861). Taken out and put back at once, unseen, the page is
// measured anew. Never under a finger, while writing, or with something open over it.
function settle() {
  if (finger) { clearTimeout(settleT); settleT = setTimeout(settle, 300); return; } // once it lifts
  if (name !== 'iPhone' || !['home', 'project', 'talk'].includes(S.page) || inBox() || keys() || S.see || $('.sh, .view')) return;
  const at1 = [...app.querySelectorAll('.scroll')].map((x) => [x, x.scrollTop]);
  app.style.display = 'none'; void app.offsetHeight; app.style.display = '';
  for (const [x, y] of at1) x.scrollTop = y;
  window.scrollTo(0, 0);
}
// The whole page left moved up with no keyboard there (seen 2026-12-27: 68 points, from its start on, so every tap
// missed the message box): put back by itself. Only once it has stood like that: a keyboard that opens moves it first.
let offAt = 0, offT = 0, offN = 0; // offN: tries that changed nothing; after three it's left, until the page has been right or comes back
const pageOff = () => !!vv && !keys() && (Math.abs(window.scrollY) > 1 || (Math.abs(vv.offsetTop) > 1 && Math.abs((vv.scale || 1) - 1) < 0.01));
function putBack() {
  clearTimeout(offT);
  if (name !== 'iPhone' || document.hidden || !pageOff()) { offAt = 0; offN = 0; return; }
  if (offN > 2) return;
  if (!offAt) offAt = Date.now();
  const left = 1200 - (Date.now() - offAt);
  if (left > 0) { offT = setTimeout(putBack, left + 20); return; }
  const a = inBox();
  if (finger || (a && (own || Date.now() - Math.max(since, used) < 1200))) { offT = setTimeout(putBack, 300); return; }
  const was = `${Math.round(vv.offsetTop)}+${Math.round(window.scrollY)}`;
  offAt = 0; offN++;
  if (a) a.blur(); // (it has the focus, and no keyboard)
  settle();
  window.scrollTo(0, 1); window.scrollTo(0, 0); // (also under a sheet, where settle does nothing)
  setTimeout(() => {
    told = told.filter((t) => Date.now() - t < 600000);
    if (told.length < 40) { told.push(Date.now()); call('nokeys', { tap: `moved ${was}, now ${Math.round(vv.offsetTop)}+${Math.round(window.scrollY)}` }).catch(() => {}); }
  }, 300);
}
// Where a tap down there landed, and where the finger was, in numbers only, for pyl pylon log: the two differ when touches are misplaced.
let even = null, told = [], settleT = 0; // told: when, the last ten minutes'
function tapped(e) {
  const f = e.changedTouches && e.changedTouches[0];
  if (!f || name !== 'iPhone' || keys() || Math.hypot(f.clientX - downX, f.clientY - downY) > 10) return;
  const by = Math.round(f.screenY - f.clientY);
  if (even === null && !hadKeys && !pageOff()) even = by; // before any keyboard: right
  if (pageOff()) putBack();
  const off = even === null ? 0 : by - even;
  if (Math.abs(off) > 5) setTimeout(settle, 400);
  told = told.filter((t) => Date.now() - t < 600000);
  if (!e.target.closest('.dock') || told.length >= 40) return;
  told.push(Date.now());
  const y = (s) => { const b = $(s), r = b && b.getBoundingClientRect(); return r && r.height ? `${Math.round(r.top)}-${Math.round(r.bottom)}` : 'none'; };
  const on = e.target.closest('.mc') ? 'Talk' : e.target.id === 'text' ? 'box' : e.target.closest('.box') ? 'box edge' : 'beside';
  call('nokeys', { tap: `on ${on}, y ${Math.round(f.clientY)}, finger ${Math.round(f.screenY)}, off ${off}, Talk ${y('.mc')}, box ${y('.box')}, view ${Math.round(vv.offsetTop)}+${Math.round(vv.height)} of ${window.innerHeight}, scrolled ${Math.round(window.scrollY)}` }).catch(() => {});
}
function letGo() { const a = inBox(); if (a) a.blur(); window.scrollTo(0, 0); }
// A tap on a box that has the focus without a keyboard (back from another app, after a call): let go first, so the
// tap takes it anew. None still, on an iPhone: a new box in its place, as opening the conversation again gives.
// Never under someone's hands: not with a keyboard of its own, nor once they've written or moved the cursor.
// Tapped again and still none: the new box comes in that tap itself, however fast they tap. Once, until a keyboard
// comes or something is written: with a keyboard of its own, the next taps move the cursor.
let boxT = 0, dead = 0, tried = false; // dead: the first tap that brought no keyboard; tried: it had its new box in a tap
let down = 0, downX = 0, downY = 0, finger = false; // when and where this touch began, and whether it's still on
function newBox(focus) {
  const t = $('#text'), n = t.cloneNode(), top = t.scrollTop;
  n.value = t.value; t.replaceWith(n); n.setSelectionRange(t.selectionStart, t.selectionEnd);
  if (focus) n.focus(); else if (document.activeElement === n) n.blur(); // (placing the cursor may give it the focus)
  grow(); drawSend(); n.scrollTop = top;
}
// A call that ends leaves an iPhone's box like that: a new one before they tap it, and again once its sound has let go.
function afterCall() {
  if (name !== 'iPhone') return;
  const fresh = () => { if (finger) { setTimeout(fresh, 300); return; } if (S.page === 'talk' && voice.V.state === 'off' && !inBox() && !keys()) newBox(false); settle(); };
  fresh(); setTimeout(fresh, 1200);
}
for (const k of ['keydown', 'beforeinput', 'input', 'compositionstart']) app.addEventListener(k, (e) => {
  if (e.target !== inBox()) return;
  used = Date.now(); tried = false; if (k === 'keydown' && !keys()) own = true;
}, true);
app.addEventListener('focusin', () => { since = Date.now(); });
app.addEventListener('touchstart', (e) => {
  clearTimeout(boxT); down = Date.now(); finger = true;
  const f = e.touches && e.touches[0]; if (f) { downX = f.clientX; downY = f.clientY; }
  // (Heard on what was touched: it may be gone from the page by the time the finger lifts.)
  for (const k of ['touchend', 'touchcancel']) e.target.addEventListener(k, () => { finger = false; }, { once: true });
  const a = inBox(); if (a && a === e.target && !keys() && !own && Date.now() - since > 1000) a.blur();
}, { passive: true });
app.addEventListener('touchend', tapped, { passive: true, capture: true });
app.addEventListener('touchend', (e) => {
  if (e.target.id !== 'text' || name !== 'iPhone' || keys() || own) return;
  clearTimeout(boxT);
  const f = e.changedTouches && e.changedTouches[0];
  if (f && Math.hypot(f.clientX - downX, f.clientY - downY) > 10) return; // scrolled, not tapped
  const t = e.target, at = Date.now(), cur = () => `${t.selectionStart} ${t.selectionEnd}`;
  // (Held down is for the menu with Paste: left alone.)
  if (dead && !tried && at - dead > 700 && used < dead && at - down < 400 && t.selectionStart === t.selectionEnd) {
    e.preventDefault(); newBox(true); dead = at; tried = true;
    call('nokeys', {}).catch(() => {}); // for pyl pylon log
    return;
  }
  if (!dead || used >= dead) dead = at;
  boxT = setTimeout(() => { // the tap itself has put the cursor by now
    const was = cur();
    boxT = setTimeout(() => {
      if (t !== $('#text') || keys() || own || document.hidden || used >= at || cur() !== was || t.selectionStart !== t.selectionEnd) return;
      newBox(document.activeElement === t);
    }, 550);
  }, 350);
}, { passive: false });
fit();
if (vv) { vv.addEventListener('resize', fit); vv.addEventListener('scroll', fit); }
window.addEventListener('scroll', putBack, { passive: true });
/* ---------- Its own updates ---------- */
// The relay says which app it has now. Another than this one is loaded when the person comes back to Pylon, into
// the same conversation, and never under their hands: while something would be lost or cut off, it waits.
const here = (document.querySelector('meta[name="pylon-version"]') || { content: '' }).content;
const LONG = 10 * 60000; // it has waited a while: the list says so, with a button
let newer = '', newAt = 0, picking = 0, adding = 0, front = 0, touched = 0;
for (const k of ['touchstart', 'pointerdown']) app.addEventListener(k, () => { touched = Date.now(); }, { passive: true, capture: true });
app.addEventListener('cancel', (e) => { if (/^p?file$/.test(e.target.id)) picking = 0; }, true);
// What's written, and not kept on this phone (it's full): only this page has it.
const unkept = () => S.out.some((m) => !m.gone && !m.safe) || JSON.stringify((S.py && kept(pylons.draftsAt(S.py.id))) || {}) !== JSON.stringify(S.drafts);
const busyNow = () => voice.V.state !== 'off' || ['play', 'wait'].includes(heard.state) || Date.now() - picking < 5 * 60000 || unkept() || adding > 0 || !!S.pumping || !!S.busy || !!S.running || Object.values(S.files).some((l) => l.length);
const inUse = () => !S.dev || !['home', 'project', 'talk', 'far', 'opening'].includes(S.page) || !!inBox() || busyNow() || (!!S.card && picks(S.card.q).size > 0) || !!S.see || !!$('.sh, .view')
  || (S.page === 'talk' && (!S.end || (S.card && S.card.k === 'code')));
async function newest() {
  if (!here) return;
  try { const r = await fetch('/phone/version', { cache: 'no-store', signal: AbortSignal.timeout(8000) }), v = r.ok && (await r.json()).v; if (/^[0-9a-f]{16}$/.test(v)) { newer = v === here ? '' : v; newAt = newer ? newAt || Date.now() : 0; } } catch (e) { /* asked again later */ }
}
const drawNew = () => { const b = $('.upd'); if (b) b.hidden = !newer || Date.now() - newAt < LONG || busyNow(); };
function renew() { brief('pylon-renewed', newer); anew(); }
function anew() {
  if (S.page === 'home' && $('.scroll')) brief('pylon-top', $('.scroll').scrollTop);
  brief('pylon-open', [...S.open].join('\n')); location.reload();
}
async function cameBack() {
  setTimeout(settle, 300);
  const t = front = Date.now();
  // (A notification that was tapped says first which conversation to open.)
  await Promise.all([newest(), new Promise((r) => setTimeout(r, 800))]);
  // Once for each new one: a phone that still gets the old one mustn't go round in circles.
  if (newer && front === t && !document.hidden && touched < t && Date.now() - t < 5000 && brief('pylon-renewed') !== newer && !inUse()) renew();
}
setInterval(() => { if (!document.hidden) newest(); }, 20 * 60000);
setInterval(() => { if (!document.hidden) drawNew(); }, 5000);

// Back in front: what was open may have died in the phone's sleep without a word.
let hid = 0, ticked = Date.now(), wasOn = navigator.onLine, backT = 0;
function wake(hard, ask) {
  if (!S.link) return;
  ticked = Date.now(); wasOn = navigator.onLine;
  S.link.now(hard, ask);
  if (!S.up && S.off) offDraw(); // what it says of the network is as it is now
  // Not even the relay after a while, though it answers a plain question: this page is stuck, and a new one isn't.
  clearTimeout(backT);
  const t = Date.now();
  backT = setTimeout(async () => {
    if (S.up || S.gone || document.hidden || !S.link || S.link.room.up || inUse() || Date.now() - (brief('pylon-anew') || 0) < 5 * 60000) return;
    const ok = await fetch('/phone/version', { cache: 'no-store', signal: AbortSignal.timeout(5000) }).then((r) => r.ok, () => false);
    if (ok && !S.up && !S.link.room.up && !document.hidden && touched < t && !inUse()) { brief('pylon-anew', Date.now()); anew(); }
  }, 20000);
}
// An iPhone doesn't always say that the page is back in front, or the network: seen by the clock that stood still, too.
setInterval(() => {
  const gap = Date.now() - ticked, on = navigator.onLine;
  ticked = Date.now();
  if (document.hidden) return;
  putBack();
  if (gap > 8000) wake(true); else if (on && !wasOn) wake(true, true); else if (on !== wasOn && !S.up && S.off) offDraw();
  wasOn = on;
}, 2000);
window.addEventListener('pageshow', (e) => { if (e.persisted) wake(true); });
document.addEventListener('visibilitychange', () => {
  if (!S.link) return;
  if (document.hidden) letGo();
  if (document.hidden) { metNow(); seen.flush(); mail.now(); voice.stop('left'); hid = Date.now(); call('away', {}).catch(() => {}); return; }
  wake(!S.up || Date.now() - hid > 8000);
  if (S.up) { look(); pump(); }
  cameBack();
});
window.addEventListener('online', () => wake(true, true));
window.addEventListener('offline', () => { if (S.off) offDraw(); else if (S.met) lost(); });
window.addEventListener('popstate', () => { if (S.dev) moved(); });

(async () => {
  S.py = pylons.begin(); S.dev = S.py && S.py.dev;
  if (history.state && history.state.talk && !S.dev) history.replaceState(null, '', location.href);
  else if (history.state && history.state.see) history.replaceState({ talk: history.state.talk }, '', location.href);
  const L = scanned(), to = /^#go=([\w-]*)(?:\.([\w-]{12}))?$/.exec(location.hash);
  // (The Pylon that said it, of this phone's.)
  const said = to && pylons.byPy(to[2]);
  if (said && said !== S.py) { pylons.show(said.id); S.py = said; S.dev = said.dev; history.replaceState(null, '', location.href); }
  if (to) { history.replaceState(null, '', '/phone/'); if (S.dev && to[1]) history.pushState({ talk: to[1] }, '', location.href); } // a notification, tapped
  if (S.dev) { await pylons.load(S.py); S.open = new Set((brief('pylon-open') || '').split('\n').filter(Boolean)); brief('pylon-open', null); start(); pylons.rest(); }
  else if (apple && !alone && L) addToHome();
  else if (L) askConnect(L);
  else if (alone || !apple) typeCode('On your computer, open Settings, Devices in Pylon and choose Show QR code. The code is under it.');
  else page('none', `<div class="one">${ICON}<h1>Pylon on your phone</h1><p>On your computer, open Settings, Devices in Pylon and choose Show QR code. Then scan it with this phone’s camera.</p></div>`);
})();

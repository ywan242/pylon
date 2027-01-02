'use strict';
// The user's Pylon account and its cloud in this Pylon (docs/ACCOUNT.md): account.js, cloud.js, cloud-open.js, cloud-cmd.js
// cloud-events.js and cloud-mine.js put together, with Electron's parts. Until Identity's address is in the setting `services` nothing of the
// account shows; until all three are, on() is false and nothing of the cloud does: no command, no help, no line for agents.
const path = require('path');
const { app, net, shell } = require('electron');
const { Account } = require('./account');
const { Cloud } = require('./cloud');
const { Opener } = require('./cloud-open');
const { commands } = require('./cloud-cmd');
const { makeCards } = require('./account-card');
const { makeAsks } = require('./cloud-asks');
const { Events } = require('./cloud-events');
const { Pylons } = require('./cloud-pylon');
const { Mine } = require('./cloud-mine');
const { Online, vaultFor } = require('./cloud-project');
const { makePage } = require('./cloud-project-page');
const MK = require('./made-keys');
const { Kept, Keys } = require('./cloud-keys');
const { CloudPage } = require('./cloud-page');
const { deviceName } = require('./link');

// A test copy never opens the user's browser: the page's address is kept for the test, which goes there itself.
const test = !!(process.env.PYLON_TEST_COPY === '1' && process.env.PYLON_DATA_DIR);
const opened = [];
let it = null, toast = () => {}, fault = () => {}, open = async () => {};

// o: { settings, safe, reach(file, writing, ctx), tell(), mine(): what Settings shows of the cloud changed, log(how), toast, wake(task, { text, full }): tells an agent, hears(task): cloud-events.js's, devices, card: what account-card.js takes,
//   signed(): a promise of the AIs signed in here, copy(text), side(): what the left panel shows of the cloud changed, move: moving-main.js's movePage,
//   vault, conns, projects: projects-main.js, wsOf(task), sendPages, reply(task, text), open(task), busy(task), ofPylon(project), newAgent(project) }
function setUp(o) {
  const file = (n) => path.join(app.getPath('userData'), n), ask = (...a) => net.fetch(...a);
  open = async (url) => { if (test) opened.push(url); else await shell.openExternal(url); };
  const cards = makeCards(o.card);
  let events = null, pylons = null, page = null, mine = null, online = null, onPage = null;
  const told = () => { if (page && on()) page.changed(); else { o.tell(); o.side(); } };
  const account = new Account({ file: file('account.sealed'), safe: o.safe, fetch: ask, open, icon: require('./own-icon'), name: deviceName, where: () => o.settings.get('services'), tell: () => { told(); cards.look(); if (pylons) pylons.changed(); if (mine) mine.changed(); if (events) events.look(); }, log: o.log });
  const cloud = new Cloud({ account, file: file('cloud-orders.json'), fetch: ask });
  const servers = { file: file('cloud-servers.json'), alarm: (name, why) => o.toast(why ? `Pylon’s list of your servers’ keys was damaged: the key of ${name} counts as new` : `${name} has another key than before, so Pylon sent it nothing. Somebody may stand in between.`) };
  const opener = new Opener({ account, cloud, fetch: ask, reach: o.reach, ...servers });
  toast = o.toast;
  fault = (title, detail) => o.card.prompt({ type: 'ack', tone: 'needs', from: '', state: '', title, detail, buttons: [{ id: 'ok', label: 'OK', primary: true }] }, () => {}); // (whole, and without a tick)
  const asks = makeAsks({ account, cloud, open, cards });
  events = new Events({ account, cloud, asks, file: file('cloud-events.json'), tell: o.wake, hears: o.hears, look: cards.look, also: () => pylons.also() || online.also(), heard: (e) => { mine.heard(e); return [pylons.heard(e), online.heard(e)].includes(true); } });
  mine = new Mine({ account, cloud, asks, file: file('cloud-mine.json'), tell: o.mine, title, opens, back: (r) => (r.kind === 'pylon' ? 'cloud-pylon-back' : ''), order: 'cloud-pylon-order', mac: deviceName });
  const D = o.devices, kept = new Kept({ file: file('cloud-pylons.sealed'), safe: o.safe });
  const keys = new Keys({ kept, tell: o.tell, has: (id) => !!D.homeOf(id), ask: async (...a) => (await D.ask(...a)).got });
  pylons = new Pylons({ account, cloud, asks, kept, keys, tell: told, toast: o.toast, listen: () => events.look(),
    devices: { read: (text) => (D.linkOpened(text) || {}).L || null, join: (L, id, name) => D.cloudJoin(L, id, name), has: (id) => !!D.homeOf(id), by: (id) => (id && (D.data.homes.find((h) => h.cloud === id) || {}).id) || '', show: (id) => D.show(id), needs: (id) => D.needs(id),
      aside: (id) => D.aside(id), hidden: (id) => D.data.away.some((h) => h.id === id), back: (id) => D.back(id), drop: (id) => D.forget(id), mark: (id, cloud, name) => D.mark(id, cloud, name) } });
  page = new CloudPage({ pylons, account, asks, open, copy: o.copy, tell: o.tell, side: o.side, main: () => o.settings.get('agent'), mine: o.signed, ask: async (...a) => (await D.ask(...a)).got, move: o.move });
  const vault = vaultFor(o.vault, MK, o.wsOf), edits = (id) => o.projects.projects().versions(id), work = (task) => { const p = o.projects.projectOf(o.conns.task(task)); return p && { id: p.id, name: p.name }; }, known = (id) => !!o.projects.projects().get(id);
  online = new Online({ account, cloud, asks, file: file('cloud-projects.json'), servers, vault, work, edits, tell: (id) => { o.sendPages('project', id); o.mine(); },
    line: (task, s) => { const t = o.conns.task(task); if (t) { o.conns.updateTask(task, { steps: t.steps.concat([{ kind: 'online', ...s, at: Date.now() }]) }); o.sendPages('tasks', null); } } });
  onPage = makePage({ account, cloud, asks, online, projects: o.projects, conns: o.conns, reply: o.reply, open: o.open, busy: o.busy, ofPylon: o.ofPylon, newAgent: o.newAgent });
  D.on('reached', (h) => keys.reached(h));
  D.on('needs', (id) => { if ((D.homeOf(id) || {}).cloud) told(); });
  it = { account, cloud, opener, events, pylons, page, mine, online, onPage, cmd: commands({ pylons, online, vault, edits, work, known, account, cloud, opener, asks, open, reach: o.reach, ordered: (id, task) => events.ordered(id, task) }) };
  setTimeout(() => { events.look(); pylons.changed(); mine.changed(); keys.start(); if (on()) page.offered(); }, 10000).unref(); // (once Pylon is up: the conversations with a card are there then)
  o.settings.on('change', (k) => { if (String(k).startsWith('services')) { account.moved(); page.offers = null; page.offersAt = 0; told(); pylons.changed(); mine.changed(); events.look(); if (on()) page.offered(); } });
}
const at = () => it && it.account.where(); // the account's
const on = () => { const w = at(); return !!w && !!w.payment && !!w.cloud; }; // the cloud's
const cmd = (...a) => it.cmd(...a);
const account = () => it && it.account;
const who = () => (at() ? it.account.who() : null);
// For an app of the user's (app-run.js, ctx.seller).
function seller(service, path, agent) { if (!at()) throw Object.assign(new Error('No Pylon account is set up here.'), { word: 'off' }); return it.account.seller(service, path, agent); }
// A link macOS brought to Pylon → true: it was the sign-in email's.
function took(url) {
  const how = it ? it.account.took(url) : '';
  if (how === 'other') fault('That sign-in link isn’t for this Pylon now', 'Open it where you asked for it, or type the code from the email.');
  if (how === 'in') toast('You’re already signed in here.');
  return !!how;
}

// For the page: Account's state() (docs/ACCOUNT.md says what's in it). there: seen on another Mac's screen, where the browser
// that would open is this one's: only an address and its code work there.
const view = (there) => (it ? Object.assign(it.account.state(), { browser: !there }) : { on: false, signedIn: false, step: '' });
// more, remove: its ways in and its Macs (Account's more()). What its other buttons do → the view after it. out's has `listed: true` when Identity didn't answer, so this Pylon is on its list still.
async function act(what, value, there) {
  const a = it && it.account;
  if (!at()) return view(there);
  if (what === 'more') return a.more();
  if (what === 'remove') return a.remove(value);
  let more = {};
  if (what === 'browser') { if (!there) await a.begin(); } else if (what === 'google') { if (!there) await a.begin({ way: 'google' }); }
  else if (what === 'ask') await a.ask(value); else if (what === 'again') await a.again(); else if (what === 'code') await a.code(value); else if (what === 'new') await a.makeNew();
  else if (what === 'cancel') a.cancel(); else if (what === 'out') more = { listed: (await a.out()).listed };
  else if ((what === 'ways' || what === 'close') && !there) await open(`${a.where().identity}/${what === 'ways' ? 'account' : 'close'}`);
  else throw new Error(`No account-${what}`);
  return Object.assign(view(there), more);
}

// The user's Pylons in the cloud (cloud-pylon.js, view and act).
const pylons = () => (on() ? it.pylons.view() : { on: false, down: '', at: 0, list: [] });
const pylonsDo = (a) => (on() ? it.pylons.act(a) : { fault: { word: 'off', say: 'Pylon’s cloud isn’t set up here.', needs: null } });

// The user's projects online (cloud-project.js). projectOf: of Cloud's id, for others here → { id, name }, or null. Left panel: onlineMark.
const online = () => (on() ? it.online : null);
const projectOf = (id) => { const n = online(); return n ? n.projectOf(id) : null; };
// Its page (cloud-project-page.js, view and act). The event project: look again.
const onlinePage = (id) => (on() ? it.onPage.view(id) : null);
const onlineDo = (a) => (on() ? it.onPage.act(a) : { fault: { word: 'off', say: 'Pylon’s cloud isn’t set up here.', needs: null } });
const onlineMark = (project) => { const n = online(); return n ? n.mark(project) : ''; };

// What its screens show, and their buttons (cloud-page.js): the page, and the device menu with the row at the panel's foot.
// play: what a test copy shows instead (test-main.js).
let played = null;
const play = (v) => { played = test ? v : null; };
const OFF = { on: false, list: [] };
const cloudPage = () => (played ? played.page : on() ? it.page.view() : OFF);
const cloudPageDo = (a) => (played ? {} : on() ? it.page.act(a) : pylonsDo(a));
const cloudAiPage = (home, ai) => (played ? played.ai || null : on() ? it.page.aiPage(home, ai) : null); // (for a phone: cloud-page.js)
const cloudSide = () => (played ? played.side : on() ? it.page.side() : { offer: false, list: [] });

// All they have there, for Settings (cloud-mine.js, view and act). A project is called as it is here, a Pylon “Pylon Cloud”.
const title = (r) => (r.kind === 'pylon' ? r.name.split('-').map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(' ') : r.kind === 'project' ? (projectOf(r.id) || {}).name || '' : '');
const opens = (r) => (r.kind === 'pylon' ? 'cloud-pylon-open' : r.kind === 'project' && projectOf(r.id) ? 'project-online-open' : '');
const mine = (there) => (played ? played.mine || { on: false } : on() ? it.mine.view(there) : { on: false });
const mineDo = (a, there) => (played ? (played.bills && a.do === 'bill' ? { bill: played.bills[a.number] } : {}) : on() ? it.mine.act(a, there) : { fault: 'Pylon’s cloud isn’t set up here.' });
const mineNeeds = () => (on() ? it.mine.needs() : 0);

const pay = (body) => (test && on() ? it.cloud.change('payment', 'test/play', body) : null); // a test copy, with the trial's pretend money
module.exports = { cloudAiPage, pay, online, projectOf, onlineMark, onlinePage, onlineDo, cloudPage, cloudPageDo, cloudSide, play, mine, mineDo, mineNeeds, pylons, pylonsDo, setUp, on, cmd, account, who, seller, took, view, act, opened };

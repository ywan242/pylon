'use strict';
// The user's Pylon account and its cloud in this Pylon (docs/ACCOUNT.md): account.js, cloud.js, cloud-open.js, cloud-cmd.js
// and cloud-events.js put together, with Electron's parts. Until Identity's address is in the setting `services` nothing of the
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
const { Online, vaultFor } = require('./cloud-project');
const { makePage } = require('./cloud-project-page');
const MK = require('./made-keys');
const { Kept, Keys } = require('./cloud-keys');
const { deviceName } = require('./link');

// A test copy never opens the user's browser: the page's address is kept for the test, which goes there itself.
const test = !!(process.env.PYLON_TEST_COPY === '1' && process.env.PYLON_DATA_DIR);
const opened = [];
let it = null, toast = () => {}, open = async () => {};

// o: { settings, safe, reach(file, writing, ctx), tell(), log(how), toast, wake(task, { text, full }): tells an agent, hears(task): cloud-events.js's, devices, card: what account-card.js takes,
//   vault, conns, projects: projects-main.js, wsOf(task), sendPages, pushState, reply(task, text), open(task), busy(task), ofPylon(project), newAgent(project) }
function setUp(o) {
  const file = (n) => path.join(app.getPath('userData'), n), ask = (...a) => net.fetch(...a);
  open = async (url) => { if (test) opened.push(url); else await shell.openExternal(url); };
  const cards = makeCards(o.card);
  let events = null, pylons = null, online = null, page = null;
  const account = new Account({ file: file('account.sealed'), safe: o.safe, fetch: ask, open, name: deviceName, where: () => o.settings.get('services'), tell: () => { o.tell(); cards.look(); if (pylons) pylons.changed(); if (events) events.look(); }, log: o.log });
  const cloud = new Cloud({ account, file: file('cloud-orders.json'), fetch: ask });
  const servers = { file: file('cloud-servers.json'), alarm: (name) => o.toast(`${name} has another key than before, so Pylon sent it nothing. Somebody may stand in between.`) };
  const opener = new Opener({ account, cloud, fetch: ask, reach: o.reach, ...servers });
  toast = o.toast;
  const asks = makeAsks({ account, cloud, open, cards });
  events = new Events({ account, cloud, asks, file: file('cloud-events.json'), tell: o.wake, hears: o.hears, look: cards.look, also: () => pylons.also() || online.also(), heard: (e) => [pylons.heard(e), online.heard(e)].includes(true) });
  const D = o.devices, kept = new Kept({ file: file('cloud-pylons.sealed'), safe: o.safe });
  const keys = new Keys({ kept, tell: o.tell, has: (id) => !!D.homeOf(id), ask: async (...a) => (await D.ask(...a)).got });
  pylons = new Pylons({ account, cloud, asks, kept, keys, tell: o.tell, toast: o.toast, listen: () => events.look(),
    devices: { read: (text) => (D.linkOpened(text) || {}).L || null, join: (L, id, name) => D.cloudJoin(L, id, name), has: (id) => !!D.homeOf(id), by: (id) => (id && (D.data.homes.find((h) => h.cloud === id) || {}).id) || '', show: (id) => D.show(id),
      aside: (id) => D.aside(id), hidden: (id) => D.data.away.some((h) => h.id === id), back: (id) => D.back(id), drop: (id) => D.forget(id), mark: (id, cloud) => D.mark(id, cloud) } });
  const vault = vaultFor(o.vault, MK, o.wsOf), edits = (id) => o.projects.projects().versions(id), work = (task) => { const p = o.projects.projectOf(o.conns.task(task)); return p && { id: p.id, name: p.name }; }, known = (id) => !!o.projects.projects().get(id);
  online = new Online({ account, cloud, asks, file: file('cloud-projects.json'), servers, vault, work, edits, tell: (id) => { o.sendPages('project', id); o.pushState(); },
    line: (task, s) => { const t = o.conns.task(task); if (t) { o.conns.updateTask(task, { steps: t.steps.concat([{ kind: 'online', ...s, at: Date.now() }]) }); o.sendPages('tasks', null); } } });
  page = makePage({ account, cloud, asks, online, projects: o.projects, conns: o.conns, reply: o.reply, open: o.open, busy: o.busy, ofPylon: o.ofPylon, newAgent: o.newAgent });
  D.on('reached', (h) => keys.reached(h));
  it = { account, cloud, opener, events, pylons, online, page, cmd: commands({ pylons, online, vault, edits, work, known, account, cloud, opener, asks, open, reach: o.reach, ordered: (id, task) => events.ordered(id, task) }) };
  setTimeout(() => { events.look(); pylons.changed(); keys.start(); }, 10000).unref(); // (once Pylon is up: the conversations with a card are there then)
  o.settings.on('change', (k) => { if (String(k).startsWith('services')) { account.moved(); o.tell(); pylons.changed(); events.look(); } });
}
const at = () => it && it.account.where(); // the account's
const on = () => { const w = at(); return !!w && !!w.payment && !!w.cloud; }; // the cloud's
const cmd = (...a) => it.cmd(...a);
const account = () => it && it.account;
const who = () => (at() ? it.account.who() : null);
// A link macOS brought to Pylon → true: it was the sign-in email's.
function took(url) {
  const how = it ? it.account.took(url) : '';
  if (how === 'other') toast('That sign-in link isn’t for this Pylon now. Open it where you asked for it, or type the code from the email.');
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
const onlinePage = (id) => (on() ? it.page.view(id) : null);
const onlineDo = (a) => (on() ? it.page.act(a) : { fault: { word: 'off', say: 'Pylon’s cloud isn’t set up here.', needs: null } });
const onlineMark = (project) => { const n = online(); return n ? n.mark(project) : ''; };

const played = (body) => (test && on() ? it.cloud.change('payment', 'test/play', body) : null); // a test copy, with the trial's pretend money
module.exports = { played, online, projectOf, onlineMark, onlinePage, onlineDo, pylons, pylonsDo, setUp, on, cmd, account, who, took, view, act, opened };

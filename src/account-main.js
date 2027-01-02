'use strict';
// The user's Pylon account and its cloud in this Pylon (docs/ACCOUNT.md): account.js, cloud.js, cloud-open.js and cloud-cmd.js
// put together, with Electron's parts. Until Identity's address is in the setting `services` nothing of the
// account shows; until all three are, on() is false and nothing of the cloud does: no command, no help, no line for agents.
const path = require('path');
const { app, net, shell } = require('electron');
const { Account } = require('./account');
const { Cloud } = require('./cloud');
const { Opener } = require('./cloud-open');
const { commands } = require('./cloud-cmd');
const { makeCards } = require('./account-card');
const { deviceName } = require('./link');

// A test copy never opens the user's browser: the page's address is kept for the test, which goes there itself.
const test = !!(process.env.PYLON_TEST_COPY === '1' && process.env.PYLON_DATA_DIR);
const opened = [];
let it = null, toast = () => {}, open = async () => {};

// o: { settings, safe, reach(file, writing, ctx), tell(), log(how), toast, card: what account-card.js takes }
function setUp(o) {
  const file = (n) => path.join(app.getPath('userData'), n), ask = (...a) => net.fetch(...a);
  open = async (url) => { if (test) opened.push(url); else await shell.openExternal(url); };
  const cards = makeCards(o.card);
  const account = new Account({ file: file('account.sealed'), safe: o.safe, fetch: ask, open, name: deviceName, where: () => o.settings.get('services'), tell: () => { o.tell(); cards.look(); }, log: o.log });
  const cloud = new Cloud({ account, file: file('cloud-orders.json'), fetch: ask });
  const opener = new Opener({ account, cloud, fetch: ask, reach: o.reach });
  toast = o.toast;
  o.settings.on('change', (k) => { if (String(k).startsWith('services')) o.tell(); });
  it = { account, cloud, opener, cmd: commands({ account, cloud, opener, open, reach: o.reach, cards }) };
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

module.exports = { setUp, on, cmd, account, who, took, view, act, opened };

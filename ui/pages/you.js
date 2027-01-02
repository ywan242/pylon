'use strict';
// “You”: the user's Google account and their name, in Settings and on the first page (settings.js draws both pages). It's the
// one place for Google: “Continue with Google” gives Pylon a name and an address (src/google-id.js), and agents may use the
// same account's inbox once the user signed in to that, on a card in a conversation (src/email.js). Sign out ends both
// (mail-main.js, googleView and googleDo).
const GSI = '<button class="ui-button" data-act="you-do" data-what="begin"><span class="gsg"></span>Continue with Google</button>';
const YOU_USE = 'Only your name and email. Agents use them to sign up for services and accept their terms.';

// What the row says of it. The inbox is another account's when they signed in to that one on the card; agents don't
// use it at all where the user turned that off (emailMail: nothing on screen does any more, and off stays off).
function youSays(G) {
  if (!G.inbox || !S.s.emailMail) return 'Google account. Agents sign up for services with it.';
  return G.inbox === G.address ? 'Google account. Agents sign up with it and use its inbox.' : `Google account. Agents sign up with it and use the inbox of ${G.inbox}.`;
}
// Google's row, in every state it has; '' where it can't be signed in to (another Mac's screen, a Pylon without a client of Google's).
function youRow(first) {
  const G = S.google, does = (label, what) => btn(label, 'you-do', { what }, 'small quiet');
  if (!G) return row('Google account', '', '');
  if (G.step === 'waiting') return row('Finish in your browser', 'Pick your Google account there.', does('Open again', 'begin') + does('Cancel', 'cancel'));
  if (G.step) return row('Google account', '', '<span class="st">Checking…</span>' + does('Cancel', 'cancel'));
  // (Connections of their own keep Google itself signed in: what ends is what Pylon does with it.)
  if (G.on) return `<div class="row"><span class="gsg"></span><div class="l"><div class="t">${esc(G.address)}</div>${first && !G.name ? '' : `<div class="d">${esc(first ? G.name : youSays(G))}</div>`}</div><div class="r">${does(G.inbox && G.others.length ? 'Stop using it' : 'Sign out', 'out')}</div></div>`;
  return G.ready ? row('Google account', G.fault ? esc(G.fault) : first ? '' : YOU_USE, GSI) : '';
}
// On the first page: optional, Start never waits for it.
function youFirst() {
  if (A.v.on) return head('You') + `<div class="group">${acctRows(true)}</div>` + acctNote();
  const r = youRow(true);
  return r && head('You') + `<div class="group">${r}</div>` + (S.google && S.google.on ? '' : note('Optional. ' + YOU_USE));
}

function renderYou() {
  if (!S.s) return;
  if (WELCOME) return renderWelcome();
  const on = A.v.on; // a Pylon account (account.js), in place of Google's own row
  $('you').innerHTML = head('You') + `<div class="group">${on ? acctRows() + acctOlder() : youRow()}`
    + row('Your name', 'Shown to people you share with.', `<input class="ui-field" data-set-text="yourName" value="${esc(S.s.yourName)}" placeholder="${window.ui.server ? '' : 'As on this Mac'}" spellcheck="false" aria-label="Your name">`) + (on ? acctWaysRow() + '</div>' + acctNote() + acctMacs() : '</div>');
  acctDrawn();
}
async function loadYou() { S.google = await call('google-state'); renderYou(); }
async function youDo(what) { S.google = await (what === 'begin' ? call('google-begin') : what === 'cancel' ? call('google-cancel') : call('google-out')); renderYou(); }

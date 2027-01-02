'use strict';
// “You” with a Pylon account: signing in with Google or an email address, its Macs, its ways in (docs/ACCOUNT.md has the calls;
// you.js puts it on the first page and in Settings). Shown once the account's address is set (on); until then you.js draws
// Google's own sign-in. The code from the email stays in its field: no state, log or HTML of this page has it.
const A = { v: { on: false }, more: null, typed: '', code: '', was: '', told: '', sent: 0, wrong: false, about: '', resent: false, mine: false, ask: '', busy: false };
const ACCT_USE = 'Signing in is optional. Agents then use your name and email to sign up for services and accept their terms.';
const aico = (d, s, w) => `<svg class="ico" width="${s}" height="${s}" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const MAIL = aico('<rect x="2" y="3.5" width="12" height="9" rx="1.5"/><path d="M2.5 4.5L8 9l5.5-4.5"/>', 18, 1.3); // (a Mac's is settings.js's LAPTOP)
const SENT = '<span class="st"><span class="ok"><svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3.5 8.5l3 3 6-7"/></svg></span>Sent</span>';
const DONE = aico('<path d="M3.5 8.5l3 3 6-7"/>', 18, 1.5).replace('"ico"', '"ico okm"');
// Below “Signed in as …”: on the day itself that it's done, and how (just, docs/ACCOUNT.md).
const JUST = { new: 'Your new account is ready. Nothing more to do.', again: 'Nothing more to do.', added: 'The code in the email works from now on too. Nothing more to do.' };
const aRow = (mark, t, d, r, cls) => `<div class="row ${cls || ''}">${mark}<div class="l"><div class="t">${t}</div>${d ? `<div class="d">${d}</div>` : ''}</div><div class="r">${r || ''}</div></div>`;
const aBtn = (label, what, data, cls) => btn(label, 'acct-do', { what, ...data }, cls === undefined ? 'small quiet' : cls);
const aBad = (t) => (t ? `<span class="bad">${esc(t)}</span>` : '');
const IN = '<span class="in"></span>';

// The two ways in.
function acctWays() {
  const v = A.v, wait = v.step === 'checking', mail = !!v.address, bad = v.fault || v.say, own = v.word === 'offline' ? 'No internet connection.' : bad;
  const g = v.browser ? aRow('', 'Google account', mail ? '' : aBad(v.fault), `<button class="ui-button" data-act="acct-do" data-what="google"${wait ? ' disabled' : ''}><span class="gsg"></span>Continue with Google</button>`) : '';
  return g + aRow('', g ? 'Or an email address' : 'Email address', wait ? '' : aBad(mail || !g ? own : ''),
    `<input class="ui-field" id="acctMail" type="email" autocomplete="email" placeholder="name@example.com" spellcheck="false" aria-label="Email address"${wait ? ' readonly' : ''}>${!A.typed ? '' : wait ? '<span class="st">Checking…</span>' : aBtn('Continue', 'ask')}`, A.typed ? 'mailrow has' : 'mailrow');
}
function acctCode() {
  const v = A.v, at = v.step === 'checking' ? A.was : v.step, held = at === 'new', wait = v.step === 'checking' && A.about !== 'again'; // (held: the address is theirs, only an answer didn't come: Continue goes on from there)
  // (What's wrong stands by what it's about: “Send again”, or the code. A code that never got there can be sent again as it is.)
  const mail = A.wrong && (v.word === 'too_soon' || A.about === 'again') && v.word !== 'link_only' && !v.link && !held, wrong = (A.wrong || held) && !wait && !mail, stuck = held || (wrong && (v.link ? !A.code : whole(A.code)) && ['offline', 'too_many'].includes(v.word));
  const own = { offline: 'No internet connection.', too_soon: 'Just sent. Wait a moment.', wrong_code: 'Wrong code. Check the newest email.' }[v.word] || v.say || v.fault;
  const say = wait ? 'Checking…' : wrong ? aBad(own || 'That didn’t work. Try again.') : v.word === 'code_over' ? 'That code was too old. We sent a new one.' : 'Either one signs you in.';
  // (More than that it was sent: while accounts aren't open to everyone, an address that may not sign in gets no email.)
  return aRow(MAIL, esc(v.address), mail ? aBad(own) : esc(shortly(A.told) || 'We sent you an email.'), wait ? '' : (held ? '' : A.sent > Date.now() ? SENT : aBtn('Send again', 'again')) + aBtn('Change', 'change'))
    + aRow(IN, 'Open its link or type its code', say, v.word === 'link_only' ? '' : `<input class="ui-field code${wrong && v.word === 'wrong_code' ? ' error' : ''}" id="acctCode" inputmode="numeric" autocomplete="one-time-code" placeholder="Code" spellcheck="false" aria-label="Code"${v.step === 'code' ? '' : ' readonly'}>${stuck && !wait ? aBtn('Continue', held ? 'new' : 'code') : ''}`);
}
// Identity's sentence when it mailed a code, without what the row says already. While accounts aren't open to everyone it's a long one.
const shortly = (t) => { const most = /^If \S+ may sign in, we sent it a code\..* (\d+) codes an hour/.exec(t); return most ? (A.resent ? `Sent again. At most ${most[1]} an hour.` : 'Sent, if it may sign in.') : /^We sent a code to \S+\.$/.test(t) ? '' : t; };
// The address is theirs, and an account they open with Google has it: that one, or a second one?
function acctKnown() {
  const v = A.v, wait = v.step === 'checking', bad = aBad(v.word === 'offline' ? 'No internet connection.' : v.word && v.say);
  return aRow(MAIL, 'You signed in with Google before', esc(v.address), v.browser ? `<button class="ui-button" data-act="acct-do" data-what="google"${wait ? ' disabled' : ''}><span class="gsg"></span>Continue with Google</button>` : '')
    + aRow(IN, 'Or go on without Google', bad || 'This makes a second account, apart from the first.', wait ? '<span class="st">Checking…</span>' : aBtn('Go on', 'new'));
}
// Its rows, in every state.
function acctRows() {
  const v = A.v, at = v.step === 'checking' ? A.was : v.step;
  if (v.signedIn) {
    return aRow(DONE, `Signed in as ${esc((v.who || {}).address)}`, JUST[v.just] || 'Agents sign up for services with it.', `<button class="ui-button sm quiet" data-act="acct-do" data-what="out"${A.busy ? ' disabled' : ''}>Sign out</button>`);
  }
  if (at === 'browser') return v.step === 'checking' ? aRow('', 'Google account', '', '<span class="st">Checking…</span>' + aBtn('Cancel', 'cancel'))
    : aRow('', 'Finish in your browser', v.google ? 'Pick your Google account there.' : 'Sign in there.' /* (an agent's card opened it: any way) */, aBtn('Open again', 'google') + aBtn('Cancel', 'cancel'));
  if (at === 'new' && v.knownBy.length) return acctKnown();
  if (at === 'code' || at === 'new') return acctCode();
  return acctWays();
}
// What's left of Google's own sign-in from before the account (google-id.js) or from a card (email.js), in Settings: each can be ended.
function acctOlder() {
  const G = S.google;
  return !G || !G.on ? '' : !A.v.signedIn ? youRow() : G.inbox ? aRow('<span class="gsg"></span>', esc(G.inbox), 'Agents use its inbox.', btn('Stop using it', 'you-do', { what: 'out' }, 'small quiet')) : '';
}
const acctNote = () => (A.v.signedIn ? '' : note(ACCT_USE));

// In Settings, signed in: how to sign in, and the Macs.
function acctWaysRow() {
  const l = A.more && A.more.ways;
  return !A.v.signedIn ? '' : aRow('', 'Ways to sign in', l ? esc(l.map((w) => (w.kind === 'google' ? 'Google' : w.address)).join(' and ')) : '', A.v.browser ? aBtn('Change in your browser', 'ways', {}, 'small') : '');
}
function aLast(t) {
  const d = t ? new Date(t) : null, now = new Date();
  if (!d || isNaN(d)) return '';
  return 'Last used ' + (d.toDateString() === now.toDateString() ? 'today' : d.toLocaleDateString('en-US', { month: 'long', day: 'numeric', ...(now - d < 300 * 864e5 ? {} : { year: 'numeric' }) }));
}
function acctMacs() {
  if (!A.v.signedIn) return '';
  const m = A.more, l = (m && m.macs) || [{ id: '', name: '', this: true }]; // (not known yet, or no answer)
  const one = (x) => (x.this ? aRow(LAPTOP, esc(x.name || 'This Mac'), x.name ? 'This Mac' : '')
    : A.ask === x.id ? aRow(LAPTOP, `Remove ${esc(x.name)}?`, 'It’s signed out until someone signs in there again.', aBtn('Cancel', 'keep') + `<button class="ui-button sm danger" data-act="acct-do" data-what="remove" data-id="${esc(x.id)}"${A.busy ? ' disabled' : ''}>Remove</button>`)
      : aRow(LAPTOP, esc(x.name), aLast(x.last), aBtn('Remove', 'sure', { id: x.id })));
  return head('Macs with this account') + `<div class="group">${[...l].sort((a, b) => !!b.this - !!a.this).map(one).join('')}</div>` + (m && m.fault ? note(esc(m.fault)) : '');
}

/* ---------- What's typed ---------- */
const spaced = (c) => c.replace(/(\d{3})(?=\d)/g, '$1 ');
// A code has 6 digits, or 12 once its email had many wrong ones in a day. No one says which, so 6 typed wait for a seventh.
const whole = (c) => c.length === 6 || c.length === 12;
let codeT = null;
const sendCode = () => { clearTimeout(codeT); acctDo('code').catch(() => {}); };
// After each drawing (renderYou, renderWelcome): what's typed is put in the fields, not in the page's HTML.
function acctDrawn() {
  const m = $('acctMail'), c = $('acctCode');
  if (m && m.value !== A.typed) m.value = A.typed;
  if (c && c.value !== spaced(A.code)) c.value = spaced(A.code);
}
function acctPut() { acctDrawn(); renderYou(); } // (before too: a field in use keeps what's in it, ui.keeping)
document.addEventListener('input', (e) => {
  const f = e.target;
  if (f.id === 'acctMail') { const had = !!A.typed; A.typed = f.value; if (!!A.typed !== had && !e.isComposing) acctPut(); }
  if (f.id !== 'acctCode') return;
  const digits = (s) => s.replace(/\D/g, ''), at = digits(f.value.slice(0, f.selectionStart)).length, was = A.code;
  A.code = digits(f.value).slice(0, 12);
  f.value = spaced(A.code);
  const to = spaced(A.code.slice(0, at)).length; f.setSelectionRange(to, to);
  if (A.wrong && A.code !== was) { A.wrong = false; acctPut(); }
  clearTimeout(codeT);
  if (!whole(A.code) || (A.code === was && A.v.word !== 'offline')) return; // (offline: the same one pasted again is another try)
  const code = A.code, typed = !/paste|drop|replace/i.test(e.inputType || '') && Math.abs(code.length - was.length) < 2;
  if (code.length === 12 || !typed) sendCode(); else codeT = setTimeout(() => { if (A.code === code && A.v.step === 'code') sendCode(); }, 1500);
});
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Enter' || e.isComposing) return;
  if (e.target.id === 'acctMail' && A.typed.trim()) acctDo('ask').catch(() => {});
  if (e.target.id === 'acctCode' && whole(A.code) && A.v.step === 'code') sendCode();
});

/* ---------- As it goes ---------- */
function acctTook(v) {
  const was = A.v, at = A.was;
  A.v = v;
  if (v.step !== 'checking') {
    A.was = v.step;
    if (!(v.step === 'code' && at === 'code' && v.word !== 'code_over') && !(v.step === 'new' && !v.knownBy.length)) A.code = '';
    A.wrong = v.step === 'code' && v.word !== 'code_over' && !!(v.word || v.fault);
    if (!v.step && v.address) A.typed = v.address;
    if (v.step === 'code' && at !== 'code') { A.sent = 0; A.resent = false; }
    if (v.step !== 'code') A.told = ''; else if (!v.word && v.say) A.told = v.say;
  }
  if (v.signedIn) Object.assign(A, { typed: '', code: '' }); else Object.assign(A, { more: null, ask: '' });
  acctPut();
  const c = $('acctCode');
  if (c && v.step === 'code' && A.mine) { if (at !== 'code') c.focus(); else if (A.wrong && document.activeElement === c) c.select(); }
  if (v.signedIn && !was.signedIn && !WELCOME) acctMore().catch(() => {});
}
async function loadAcct() { acctTook(await call('account-state')); }
async function acctMore() { const m = await call('account-more'); if (A.v.signedIn) { A.more = m; acctPut(); } }
let sentT = null;
async function acctDo(what, d) {
  A.mine = true;
  if (what === 'sure' || what === 'keep') { A.ask = what === 'sure' ? d.id : ''; acctPut(); return; }
  if (what === 'remove') {
    if (A.busy) return;
    A.busy = true; acctPut();
    try { const m = await call('account-remove', { value: d.id }); if (m.fault) toast(m.fault); if (m.macs) A.more = m; A.ask = ''; } finally { A.busy = false; acctPut(); }
    return;
  }
  const address = A.v.address;
  A.about = what;
  if (what === 'out') { if (A.busy) return; A.busy = true; acctPut(); } // (one click, and it's seen at once: the service can take a moment)
  let v; try { v = await (what === 'google' ? call('account-google') : what === 'ask' ? call('account-ask', { value: A.typed.trim() }) : what === 'again' ? call('account-again') : what === 'code' ? call('account-code', { value: A.code })
    : what === 'new' ? call('account-new') : what === 'out' ? call('account-out') : what === 'ways' ? call('account-ways') : call('account-cancel')); } finally { if (what === 'out') A.busy = false; }
  if (what === 'again' && v.step === 'code' && !v.word && !v.fault) {
    A.code = ''; A.resent = true; A.sent = Math.max(v.resendAt || 0, Date.now() + 3000);
    clearTimeout(sentT); sentT = setTimeout(acctPut, A.sent - Date.now() + 50);
  }
  if (what === 'out' && S.google && S.google.on && !S.google.inbox) await youDo('out'); // (not shown beside the account: it ends with it)
  if (what === 'change') A.typed = address;
  acctTook(v);
  if (what === 'change' && $('acctMail')) { $('acctMail').focus(); $('acctMail').select(); }
  if (v.listed) toast(`Signed out here. The account still lists this ${window.ui.server ? 'server' : 'Mac'}, as its service didn’t answer.`);
}

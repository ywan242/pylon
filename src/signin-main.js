'use strict';
const { makeAccounts } = require('./accounts');
const CHROME = require('./chrome');
const { app } = require('electron');
const SCR = require('./screens');
const { hostOf, sameSite } = require('./vault');
const SV = require('./services');
const CHROMECARD = require('./chromecard');
const { signInUrl } = require('./pylon');
const PP = require('./phone-page');
const NEEDS = require('./needs');
// Handed in (main.js, give):
//   ai-main: agentName
//   asks-main: answer prompt signWaits closed
//   ground: wsOfTask trace inFront sleep TEST_COPY sendPages prompts
//   layout-main: showTab signHeld
//   mail-main: mailNow REFUSES
//   main: conns vault settings devices pylon
//   notify-main: macIdle allAway tellAway
//   phone-main: drawnHere
//   serve-main: designCss
//   sites-main: googleButton pressGoogle fillAndSend
//   tabs-main: openTask
//   taskview-main: taskUses
//   window-main: usedThere bringUp toast
let conns, vault, mailNow, settings, wsOfTask, taskUses, devices, macIdle, usedThere, trace, allAway, tellAway, agentName,
  openTask, showTab, answer, inFront, designCss, bringUp, REFUSES, sleep, pylon, TEST_COPY, googleButton, sendPages, prompt,
  signWaits, signHeld, pressGoogle, fillAndSend, drawnHere, toast, prompts, closed;
function take(o) {
  ({ conns = conns, vault = vault, mailNow = mailNow, settings = settings, wsOfTask = wsOfTask, taskUses = taskUses,
    devices = devices, macIdle = macIdle, usedThere = usedThere, trace = trace, allAway = allAway, tellAway = tellAway,
    agentName = agentName, openTask = openTask, showTab = showTab, answer = answer, inFront = inFront, designCss = designCss,
    bringUp = bringUp, REFUSES = REFUSES, sleep = sleep, pylon = pylon, TEST_COPY = TEST_COPY, googleButton = googleButton,
    sendPages = sendPages, prompt = prompt, signWaits = signWaits, signHeld = signHeld, pressGoogle = pressGoogle,
    fillAndSend = fillAndSend, drawnHere = drawnHere, toast = toast, prompts = prompts, closed = closed } = o);
}

// Several of one site (src/accounts.js).
const accountsOf = () => makeAccounts({ conns, vault, email: () => (mailNow() && mailNow().me() ? { conn: settings.get('emailConn'), address: mailNow().me().address } : null),
  uses: (ws) => { const n = new Map(); for (const t of conns.tasks) if (wsOfTask(t) === ws) for (const id of taskUses(t)) n.set(id, (n.get(id) || 0) + 1); return n; } });
const signedInAt = new Map(); // task id → when its last sign-in came through
const signCards = new Map(); // tab id → its open sign-in card's { chrome(), browser() }
// with: the browser the user signs in with (signInWith), or null: on the page in Pylon, as it is unless they set or choose it otherwise.
// (An agent's command comes from no screen: the device touched last says where the user is.)
const lastUsedThere = () => { const l = devices ? devices.home.using().sort((a, b) => b.used - a.used)[0] : null; return !!l && Date.now() - l.used < macIdle(); };
const userThere = () => !!usedThere() || lastUsedThere();
async function signInWith() { return userThere() || settings.get('signInWith') !== 'chrome' ? null : CHROME.pick().catch(() => null); }
// ask: ({ n, title, url, known }), and ask.there(), whether there is one to ask: the agent it's for says whether that page of the sign-in window is behind the sign-in (pylon.js).
// rests: no command waits for it, a watch does (src/watch-wait.js); still: told of it before Pylon restarted.
function signInCard({ conn, who, task, taskId, terminal, tab, want, with: given, ask, rests, still }) {
  const T = (...a) => trace('sign-in ' + conn.id, ...a);
  T('card', { task: taskId || '', tab: tab ? tab.id : '', url: tab && !tab.wc.isDestroyed() ? tab.wc.getURL().split('?')[0] : '', want: want ? String(want).split('?')[0] : '', mode: settings.get('signInWith'), terminal: !!terminal });
  let open = true;
  // Not looking at Pylon: a notification that opens the page, and a bounce in the Dock.
  let notice = null;
  if (allAway() && !still) {
    try {
      notice = tellAway(`Sign in to ${conn.name}`, `${task ? `The task “${task}”` : agentName(who)} is waiting. ${terminal ? 'Sign in in its terminal.' : 'Click to sign in.'}`,
        () => { if (tab && !tab.wc.isDestroyed()) { if ((usedThere() || inChrome()) && taskId) openTask(taskId); if (!inChrome() || !taskId) showTab(tab, taskId); } });
    } catch (e) { /* no notifications */ }
    if (app.dock) app.dock.bounce('informational');
  }
  // A sign-in the vault has for this page: one click fills it in (the card stays, for a code next).
  const saved = () => {
    if (terminal || !tab || !SCR.here.tabs.get(tab.id)) return null; // (also when it's a device that clicks: the page is this Mac's)
    try { return accountsOf().loginFor(conns.get(conn.id) || conn, hostOf(tab.url)); } catch (e) { return null; }
  };
  let id = '';
  // Signing in, or up, is done on the page here, beside the conversation. Chrome is the other way, a button on the
  // card: for what only Chrome has (a saved password, a passkey), and the first one when the site turned Pylon away.
  // There (src/chrome.js) Pylon copies that site's sign-in over after. Not from another Mac: Chrome opens on this one.
  // chrome: null, or { state: 'waiting' | 'failed', message }.
  let other = null, refused = '', passkey = false, unsure = false, said = false, notYet = false; // other: the browser that button opens
  let browser = given || null, chrome = null, onPage = false; // onPage: a password was filled in on the page in Pylon, which shows from then on
  // The card over Chrome (src/chromecard.js), while Pylon isn't in front: there the conversation shows the
  // same. Not for a sign-in used from another Mac: Chrome opens on this one's screen.
  let over = null, clicked = false, elsewhere = false; // elsewhere: in, but they had gone on to some other app
  const called = /\./.test(conn.name) ? SV.defaultName(SV.siteOf('https://' + conn.name) || conn.name) : conn.name;
  const again = () => { const old = id; show(); answer(old, 'refresh'); };
  const front = () => { if (over) over.hide(inFront()); };
  const float = () => {
    if (!chrome || !open || usedThere() || !['waiting', 'checking'].includes(chrome.state)) { if (over) over.hide(true); return; }
    if (!over) {
      over = CHROMECARD.card({ css: designCss, on: (c) => { if (c === 'stop') { bringUp(); if (taskId) openTask(taskId); } answer(id, c); } });
      win.on('focus', front); win.on('blur', front);
    }
    over.hidden = inFront();
    const busy = chrome.state === 'checking', b = browser.name;
    over.show(busy ? { title: 'Checking your sign-in…', sub: browser.fresh ? `The ${b} window closes by itself.` : '', busy }
      : { title: chrome.notYet ? `Not signed in to ${called} yet` : `Sign in to ${called} in ${b}`, sub: chrome.notYet ? (browser.fresh ? 'The page is open again. Finish there first.' : 'Finish there first.') : browser.fresh ? 'Pylon goes on by itself once you’re in.' : 'Pylon goes on by itself, up to half a minute after you’re in.', buttons: [{ id: 'stop', label: 'Stop' }, { id: 'chrome-done', label: 'I’m signed in', primary: true }] }).catch(() => {});
  };
  const floatEnd = () => { if (!over) return; over.close(); over = null; if (win && !win.isDestroyed()) { win.removeListener('focus', front); win.removeListener('blur', front); } };
  const back = () => { if (usedThere()) return; bringUp(); if (taskId) openTask(taskId); else if (tab && !tab.wc.isDestroyed()) showTab(tab, ''); };
  const site = () => CHROME.siteOf(hostOf(tab && !tab.wc.isDestroyed() && !REFUSES.test(tab.url) ? tab.url : conn.url || conn.home || ''));
  // Its own too, when the page went on to another's to sign in (Auth0, Microsoft): what lets them in is there.
  const sites = () => [...new Set([site(), CHROME.siteOf(hostOf(conn.url || ''))].filter(Boolean))];
  const marks = async () => { const out = []; for (const s of sites()) out.push(await CHROME.mark(browser, s)); return out.filter(Boolean).join('\n'); };
  // Where they begin: the page here, unless it's another site's: a sign-in half way there goes on only in the browser it began in.
  const startUrl = () => (tab && !tab.wc.isDestroyed() && /^https?:/.test(tab.url) && !REFUSES.test(tab.url) && (!conn.url || sameSite(hostOf(tab.url), hostOf(conn.url))) ? tab.url : conn.home || conn.url || 'https://' + site());
  // Copies what Chrome has for the site into this tab's session, and loads the site again.
  // Then the page the agent asked for, not the sign-in page it was sent to (a sign-in address is
  // often good once: reloaded, it shows the sign-in again).
  const after = () => (want && /^https?:/.test(want) ? want : tab && !tab.wc.isDestroyed() && !signInUrl(tab.wc.getURL()) && !REFUSES.test(tab.wc.getURL()) ? tab.wc.getURL() : conn.home || conn.url || startUrl());
  const bringOver = async (why) => {
    T('bring over', why || '', { from: browser.name, sites: sites() });
    let n = 0;
    for (const s of sites()) {
      let st;
      try { st = await CHROME.copy(browser, s, tab.wc.session, () => open); } catch (e) { T('bring over failed', e.message); throw e; }
      T('copied', st);
      n += st.copied;
    }
    if (n && open && !tab.wc.isDestroyed()) {
      const go = after();
      T('load', go.split('?')[0]);
      await tab.wc.loadURL(go).catch((e) => T('load failed', e.message));
      T('landed', tab.wc.isDestroyed() ? 'closed' : tab.wc.getURL().split('?')[0]);
    }
    return n;
  };
  // In as the wait sees it (pylon.js): twice, and not at a page that asks for a one-time code.
  const isIn = async () => {
    for (let k = 0, yes = 0; k < 4 && open && !tab.wc.isDestroyed(); k++) {
      if (k) await sleep(700);
      if (await PP.asksCode(tab).catch(() => null)) return { code: true };
      yes = await pylon.signedIn(tab) ? yes + 1 : 0;
      if (yes >= 2) return { ok: true };
      if (!yes && k >= 1) break;
    }
    return {};
  };
  // While they sign in there: Pylon sees by the page they come to that they're in (a window of its own), and
  // brings the sign-in over whenever what the browser has for the site changes. Closing its window counts as
  // "I'm signed in": many people will do just that.
  // Known to be behind the sign-in: the page that was asked for, and where the site landed before, signed in.
  const behind = (url) => [want, conn.home, conn.lastOk, conn.url].some((x) => x && CHROME.samePage(x, url));
  const asked = new Map(); // a page, as the agent is told of it → { n: its number, by which the answer is about that one, url, title }
  const wrong = new Set(); // addresses where the agent said yes and they weren't in: not asked about again, whatever the title (Chrome puts its own on a page it can't show again)
  let page = { url: '', since: 0 };
  const pageKey = (p) => CHROME.told.url(p.url) + ' ' + CHROME.told.title(p.title);
  const judged = (p) => /^https?:/.test(p.url) && !signInUrl(p.url) && sites().includes(CHROME.siteOf(hostOf(p.url)));
  const askAbout = (p, quiet) => {
    const was = asked.get(pageKey(p)), a = Object.assign(was || { n: asked.size + 1 }, { url: p.url, title: p.title });
    asked.set(pageKey(p), a);
    const x = { n: a.n, title: CHROME.told.title(p.title), url: CHROME.told.url(p.url), known: behind(p.url) };
    T('asks the agent', x.url);
    if (!quiet) ask(x);
    return x;
  };
  // The agent says they're in, at page n: only while they're still there. An agent takes some seconds, and the page they
  // went on to may be one to enter a code at. → 'in', { page } the one they're at now, 'on' at a step of signing in,
  // 'no' when a yes at that page was wrong before, or ''.
  const agentSaysIn = async (n) => {
    if (!open || !chrome || chrome.state !== 'waiting' || !browser || !browser.fresh) return '';
    const mine = chrome;
    await sleep(3000); // Chrome writes down where they went up to three seconds later
    const p = (await CHROME.trail(browser)).pop();
    if (!open || chrome !== mine) return '';
    if (p && !judged(p)) return 'on';
    // (its title may have come since)
    const a = [...asked.values()].find((x) => x.n === n), same = p && a && a.url === p.url && (a.title === p.title || !a.title);
    if (p && wrong.has(p.url)) return 'no';
    if (p && !same) return { page: askAbout(p, true) };
    if (p) wrong.add(p.url); // (in, this is over; else a second yes there would close their window again)
    saidIn('agent');
    return 'in';
  };
  let guessed = false; // once: a page taken wrongly for "in" would be closed again and again
  const watch = async (last) => {
    const mine = chrome;
    let had = false, none = 0;
    const came = async () => {
      const at = guessed && !ask ? [] : await CHROME.trail(browser);
      // An agent waits for it: it judges, by the page's title and address, at each page once. (Not asked about: the one they
      // begin at, those whose address says signing in, and other sites': their mail, where they look for a code.)
      if (ask && ask.there() && browser.fresh) {
        const p = at[at.length - 1];
        if (!open || chrome !== mine || at.length < 2 || !judged(p) || wrong.has(p.url) || asked.has(pageKey(p))) return false;
        if (page.url !== p.url) page = { url: p.url, since: Date.now() };
        // Its title says the most, and comes up to ten seconds after it; a page they were signed in at before needs none.
        if (p.title || behind(p.url) || Date.now() - page.since > 9000) askAbout(p);
        return false;
      }
      if (!open || chrome !== mine || !CHROME.landed(at, behind, signInUrl)) return false;
      guessed = true;
      T('came to', CHROME.told.url(at[at.length - 1].url));
      saidIn('landed');
      return true;
    };
    while (open && chrome === mine) {
      await sleep(1000);
      if (await came()) break;
      await sleep(1000);
      if (await came() || !open || chrome !== mine) break;
      const pid = CHROME.pidOf(browser);
      if (pid) { const s = await CHROMECARD.look(pid); if (s.windows) { had = true; none = 0; } else if (had && s.seen) none++; } else if (had) none = 2;
      if (!open || chrome !== mine) break;
      if (none >= 2) { T('window closed'); saidIn('closed'); break; }
      const now = await marks();
      if (!open || chrome !== mine) break;
      if (now !== last) { T('chrome changed', { cookies: now ? now.split('\n').length : 0 }); last = now; await sleep(1500); if (open && chrome === mine) await bringOver('chrome changed'); }
    }
  };
  // macOS may leave a new window behind the others: the one to use comes in front.
  const inFrontSoon = async () => {
    for (let i = 0; i < 20 && open && chrome && chrome.state === 'waiting'; i++) {
      await sleep(400);
      const pid = CHROME.pidOf(browser), s = pid ? await CHROMECARD.look(pid) : {};
      if (s.windows) { if (s.front !== pid) CHROMECARD.toFront(pid); return; }
    }
  };
  const withChrome = async (reopen) => {
    if (!browser || !open) return;
    try {
      chrome = { state: 'waiting' }; show();
      // macOS keeps Pylon out of the browser's own sign-ins: a window of its own to sign in in.
      // Two accounts of the site: their own browser may be signed in to the other one, so a window of its own too.
      let before = '';
      if (!browser.fresh && accountsOf().several(conn)) { browser = CHROME.fresh(browser); const old = id; show(); answer(old, 'refresh'); }
      try { before = await marks(); } catch (e) { if (!e.blocked) throw e; if (!open) return; browser = CHROME.fresh(browser); const old = id; show(); answer(old, 'refresh'); }
      T('with chrome', { browser: browser.name, site: site(), cookiesBefore: before ? before.split('\n').length : 0, reopen: !!reopen });
      // Signed in there already: that may be all it takes.
      if (before && !reopen && await bringOver('already signed in there?') && (await isIn()).ok) { for (let i = 0; open && i < 20; i++) await sleep(500); } // (the wait sees it too, and ends this)
      if (!open) return;
      await CHROME.open(browser, startUrl());
      if (browser.fresh && !TEST_COPY) inFrontSoon();
      await watch(before);
    } catch (e) { T('with chrome failed', e.message); if (open) { chrome = { state: 'failed', message: e.message }; again(); back(); } }
  };
  // In, as they say or as the page they came to tells (how: 'landed'), or as the agent judged by it ('agent'): what they have there now, not what the
  // browser has got round to saving. Not in after all: their window again as it was, and the card says so if
  // they had said it (their window closed: Pylon says so, and opens none).
  const saidIn = async (how) => {
    if (!chrome || chrome.state !== 'waiting') { if (open) again(); return; }
    const mine = chrome = { state: 'checking' }; again();
    try {
      const pid = CHROME.pidOf(browser), was = pid ? await CHROMECARD.look(pid) : { front: 0, windows: 0 };
      const auto = how === 'landed' || how === 'agent';
      if (auto && !pid) how = 'closed'; // they quit it that very moment
      clicked = !auto || was.front === pid; elsewhere = !clicked;
      const elsewhereWas = elsewhere;
      const closed = await CHROME.settle(browser);
      let ok = false, code = false;
      // A browser of the user's own can't be closed: it may take half a minute to save the sign-in.
      for (let i = 0; !ok && open && chrome === mine && i < (browser.fresh ? 1 : 12); i++) {
        if (i) await sleep(2500);
        await bringOver(how === 'landed' || how === 'agent' ? 'the page they came to' : 'the user said signed in');
        ({ ok = false, code = false } = await isIn());
        if (code) break;
      }
      T('said in', { how: how || 'click', closed, ok, code });
      // The page that wants the code came over too: finished in Pylon, where it's open.
      if (code && open) { chrome = { state: 'code' }; again(); back(); showTab(tab, taskId); return; }
      // The wait sees it too, and ends this. If it doesn't (in for a moment only), they aren't in.
      for (let i = 0; ok && open && chrome === mine && i < 20; i++) await sleep(500);
      if (!open || chrome !== mine) return;
      clicked = elsewhere = false;
      if (how === 'closed') { chrome = { state: 'closed' }; again(); back(); return; }
      const had = await marks();
      if (closed) await (was.windows || !was.seen ? CHROME.reopen(browser, elsewhereWas) : CHROME.open(browser, startUrl()));
      if (!open) return;
      chrome = { state: 'waiting', notYet: how !== 'landed' }; again();
      await watch(had);
    } catch (e) { T('said in failed', e.message); if (open) { clicked = elsewhere = false; chrome = { state: 'failed', message: e.message }; again(); back(); } }
  };
  // The page in Pylon isn't the one to use then: it isn't shown beside the conversation (taskPages).
  function inChrome() { return !!browser && !onPage && !(chrome && chrome.state === 'code'); }
  // It wants a passkey Pylon hasn't got: said on this card, not on one more.
  if (tab) signCards.set(tab.id, { inChrome, passkey: () => { if (open && !passkey) { passkey = true; if (!browser) again(); } } });
  if (!terminal && !browser && tab) CHROME.pick().then((b) => { other = b; if (b && open && !browser && !userThere()) again(); }).catch(() => {});
  // A "Continue with Google" button on the page: the card offers it. Looked for again as the page
  // loads (sign-in buttons often come a moment after the page).
  let google = false;
  const look4google = async () => {
    for (const ms of [0, 1500, 4000]) {
      if (!open || terminal || browser) return;
      if (ms) await sleep(ms);
      const found = !!(await googleButton(tab));
      if (found !== google && open) { google = found; const old = id; show(); answer(old, 'refresh'); }
      if (found) return;
    }
  };
  const mine = { tab, conn: conn.id, name: conn.name, code: null, went: 0, at: Date.now(), term: terminal ? conn.id : '' }; // this card, however often it's shown afresh; code: what the page's box for a one-time code takes (phone-page.js), went: when one from a phone went in
  const codeLook = setInterval(async () => {
    if (!open) { clearInterval(codeLook); return; }
    if (terminal || !taskId || !tab || tab.wc.isDestroyed() || chrome || mine.looking || !devices || !devices.phones.all.size) return;
    if (mine.went && Date.now() - mine.went > 10000) { mine.went = 0; sendPages('tasks', null); } // not in after all
    mine.looking = true;
    try { const c = await PP.asksCode(tab); if (open && JSON.stringify(c) !== JSON.stringify(mine.code)) { mine.code = c; sendPages('tasks', null); } } catch (e) { /* looked again soon */ } finally { mine.looking = false; }
  }, 1500);
  const show = () => {
    const item = saved();
    let card;
    const viaChrome = !!browser, byChrome = refused && other && !userThere();
    // What to do is the card's first line, whole; under it where (link: a click anywhere on the card, else its page in
    // Pylon), then the other ways, plain, and last the one most likely (docs/DESIGN-SYSTEM.md).
    // Chrome didn't do it: the page in Pylon is the other way, so nobody is stuck.
    const here = { id: 'here', label: 'Sign in here instead' }, stop = { id: 'stop', label: 'Not now' };
    if (viaChrome && chrome) {
      const s = chrome.state, b = browser.name;
      id = prompt(card = { task: taskId || '', tab: !taskId && tab && tabs.get(tab.id) ? tab.id : '',
        type: 'signin', noPage: inChrome(), tone: 'needs', from: task ? (task.length > 40 ? task.slice(0, 39) + '…' : task) : agentName(who), state: '', detail: '',
        title: s === 'failed' ? `Couldn’t bring the sign-in over from ${b}. ${chrome.message}` : s === 'checking' ? `Checking your sign-in…${browser.fresh ? ` The ${b} window closes by itself.` : ''}` : s === 'code' ? `Enter the code on the page to sign in to ${called}` : s === 'closed' ? `Not signed in to ${called} yet. The ${b} window was closed.`
          : `${chrome.notYet ? `Not signed in to ${called} yet. Finish in ${b}.` : `Sign in to ${called} in ${b}`}${browser.fresh || chrome.notYet ? '' : `. If macOS asks about ${b}’s sign-ins, choose Always Allow.`}`,
        watching: '',
        why: 'Pylon copies only this site’s sign-in. Agents never see it.',
        ...(s === 'waiting' ? { link: { id: 'chrome-open', label: `Show ${b}` } } : {}),
        buttons: s === 'failed' ? [here, stop, { id: 'chrome', label: 'Try again', primary: true }] : s === 'checking' ? [] : s === 'code' ? [stop] : s === 'closed' ? [stop, { id: 'chrome', label: `Open ${b} again`, primary: true }]
          : (chrome.notYet ? [here] : []).concat(stop, { id: 'chrome-done', label: 'Done' }),
      }, onChoice);
      float();
      if (taskId) { signWaits.set(taskId, { id, card, key: mine, left: !!rests, rests }); sendPages('tasks', null); }
      return;
    }
    id = prompt(card = { task: taskId || '', tab: !taskId && !terminal && tab && tabs.get(tab.id) ? tab.id : '',
      type: 'signin', still, noPage: inChrome(), tone: 'needs', from: task ? (task.length > 40 ? task.slice(0, 39) + '…' : task) : agentName(who), state: '', detail: '',
      title: terminal ? `Sign in to ${conn.name} in the terminal`
        : viaChrome ? `Sign in to ${called} in ${browser.name}${conn.home ? '' : '. No account yet? Sign up there.'}`
          : refused ? (byChrome ? `Sign in to ${called} in ${other.name}. ${refused} doesn’t allow it here.` : `${refused} didn’t let you sign in here. Try another way to sign in on the page.`)
            : passkey ? `Sign in to ${conn.name} another way: your passkey isn’t in Pylon.`
              : notYet ? `Not signed in to ${called} yet. Finish on the page.` : `Sign in to ${conn.name}${item && item.fields.username ? ` as ${item.fields.username}` : ''}`,
      watching: refused && !viaChrome ? '' : 'Continues once you’re in',
      why: 'Agents never see your password or codes.',
      buttons: viaChrome ? (item ? [{ id: 'fill', label: 'Sign in here' }] : []).concat(stop, { id: 'chrome', label: `Sign in with ${browser.name}`, primary: true })
        : (unsure ? [{ id: 'page-done', label: 'I’m signed in' }] : [])
          .concat(byChrome ? [stop, { id: 'chrome', label: `Sign in with ${other.name}`, primary: true }]
            : [...(other && !userThere() ? [{ id: 'chrome', label: `Use ${other.name}` }] : []), ...(google && item ? [{ id: 'google', label: 'Continue with Google' }] : []), stop,
              ...(item ? [{ id: 'fill', label: 'Sign in', primary: true }] : google ? [{ id: 'google', label: 'Continue with Google', primary: true }] : [])]),
    }, onChoice);
    // The task's page shows the same card: its words and buttons.
    if (taskId) { signWaits.set(taskId, { id, card, key: mine, left: !!rests, rests }); sendPages('tasks', null); }
  };
  function onChoice(choice) {
      if (choice === 'refresh') return; // replaced by a newer card
      const item = saved();
      // On another Mac since the card came: Chrome would open where they aren't.
      if (choice === 'chrome' && open && userThere()) choice = 'here';
      if (choice === 'chrome' && open) {
        onPage = false;
        if (!browser) { T('to chrome', refused || (passkey ? 'passkey' : 'chosen')); browser = other; if (tab) for (const x of SCR.here.tabs.all().filter((y) => y.opener === tab)) SCR.here.tabs.close(x.id); } // (its Google window goes)
        withChrome(); return;
      }
      if (choice === 'page-done' && open) { said = true; show(); return; }
      if (choice === 'chrome-open' && open) { const pid = CHROME.pidOf(browser); (pid ? CHROMECARD.toFront(pid) : Promise.resolve(false)).then((ok) => ok || CHROME.open(browser, startUrl())).catch(() => {}); show(); return; }
      if (choice !== 'refresh') T('choice', choice);
      if (choice === 'chrome-done' && open) { saidIn('click'); return; }
      if (choice === 'here' && open) { floatEnd(); CHROME.done(browser); browser = null; chrome = null; refused = ''; if (conn.manual) tab.setManual(true); show(); if (tab && !tab.wc.isDestroyed()) showTab(tab, taskId); look4google(); return; }
      if (taskId && open && (choice === 'google' || (choice === 'fill' && item))) signHeld.set(taskId, { card: {}, key: mine }); // (the page stays the one that needs them)
      if (taskId) signWaits.drop(taskId, mine);
      if (choice === 'google' && open) {
        // The page beside the task, or its tab, so the Google window that opens is in view.
        if (tab && SCR.here.tabs.get(tab.id) && tabs.active !== tab) showTab(tab, taskId);
        pressGoogle(tab).catch(() => false).then((ok) => { signHeld.delete(taskId); if (open) { if (!ok) google = false; show(); } });
        return;
      }
      if (choice === 'fill' && item && open) {
        // Filled in and sent, where they see it: a code, or a password that's wrong, is on that page.
        if (inChrome()) onPage = true;
        showTab(tab, taskId);
        fillAndSend(tab, item)
          .catch(() => {}).finally(() => { signHeld.delete(taskId); if (open) show(); });
        return;
      }
      T('closed', choice || 'no answer');
      open = false;
      floatEnd();
      CHROME.done(browser);
  }
  // What the page asks while a press from the phone goes on isn't for this Mac's screen: what it only says (a wrong
  // password) goes in said and it goes on; a question is the phone's to answer, on the page: null.
  const asksNow = () => !!(tab.dialog && !tab.dialog.done);
  const fromPhone = async (said, job) => {
    let on = true;
    const watch = (async () => {
      while (on && !tab.wc.isDestroyed()) {
        tab.phoneAt = Date.now();
        if (asksNow()) { const d = tab.dialog; if (d.type !== 'alert') return null; said.push(d.message); d.answer(true); }
        await sleep(100);
      }
      return new Promise(() => {});
    })();
    return Promise.race([job, watch]).finally(() => { on = false; });
  };
  // “Sign in” and “Continue with Google” on the phone: as onChoice does, but nothing moves on this Mac's screen, and the phone
  // hears what came of it. → why not, in words, or ''.
  mine.signIn = async () => {
    const item = saved(), no = 'The page has no boxes for it now. Open the page.';
    if (!item) return 'Nothing saved fits this page.';
    const ask = 'The page asks something. Open the page to answer.';
    if (asksNow()) return ask;
    await drawnHere(tab);
    const said = [], went = await fromPhone(said, fillAndSend(tab, item).catch(() => false));
    if (went === null) return ask;
    if (!open || tab.wc.isDestroyed()) return '';
    if (!went) return no;
    // Still asked for a password once the page has had its time: the page says why.
    const still = await fromPhone(said, (async () => {
      for (let i = 0, end = 16, heard = false; i < end; i++) {
        if (said.length && !heard) { heard = true; end = i + 4; } // (it said something: a moment to go on by itself)
        await sleep(500);
        if (!open || tab.wc.isDestroyed()) return false;
        if (!tab.wc.isLoading() && !(await PP.asksPassword(tab))) return false;
      }
      return true;
    })());
    if (still === null) return ask;
    if (!still || !open) return '';
    notYet = true; show();
    if (said.length) return `${conn.name} says: “${said[0].slice(0, 200)}”`;
    return `${conn.name} still asks for the password. Open the page to see why.`;
  };
  mine.google = async () => {
    if (asksNow()) return 'The page asks something. Open the page to answer.';
    await drawnHere(tab);
    if (await fromPhone([], pressGoogle(tab).catch(() => false)) !== false) return '';
    if (open) { google = false; show(); }
    return 'The page has no Google button now. Open the page.';
  };
  show();
  look4google();
  return {
    open: () => open,
    agentSaysIn,
    onPage: () => !!tab && !inChrome(),
    notYet: () => { notYet = true; unsure = false; if (open) again(); },
    saidIn: () => { const s = said; said = false; return s; },
    // What the wait saw on the page: a site that turned Pylon away stays so on the card; unsure: it can't tell whether they're in.
    sees: (x) => { const r = refused || x.refused; if (!open || browser || (r === refused && x.unsure === unsure)) return; if (r !== refused) T('refused by', r); refused = r; unsure = x.unsure; again(); },
    close: (ok) => {
      if (tab) signCards.delete(tab.id);
      floatEnd();
      // In: back to Pylon, where the agent goes on. Noticed while they were in some other app, that Chrome
      // still open behind it: only told.
      if (ok && chrome && open) {
        const told = `Signed in to ${called}`, pid = CHROME.pidOf(browser);
        const come = () => { back(); toast(told); };
        if (clicked || inFront()) { come(); CHROME.done(browser); }
        else CHROMECARD.look(pid || 0).then((s) => { if ((pid && s.front === pid) || (!elsewhere && (!pid || (s.seen && !s.windows)))) come(); else tellAway(told, 'The agent goes on.', () => { if (taskId) openTask(taskId); }); }).catch(() => {}).finally(() => CHROME.done(browser));
      }
      else CHROME.done(browser);
      if (ok && chrome) chrome = null;
      if (notice) { try { notice.close(); } catch (e) { /* gone */ } notice = null; }
      if (open) { open = false; if (taskId && ok && !prompts.has(id)) closed(taskId, id, 'signin', NEEDS.wordsOf({ type: 'signin' }, 'done')); answer(id, ok ? 'done' : 'stop'); } // (filled in by Pylon: its card had gone)
      if (ok && taskId) signedInAt.set(taskId, Date.now()); // (the phone, with the page open, says so)
      if (taskId) signWaits.drop(taskId, mine);
      // No "Signed in" card: the page shows you're in, and the task carries on where you see it.
    },
  };
}

module.exports = { take,
  accountsOf, signedInAt, signCards, signInWith, signInCard };

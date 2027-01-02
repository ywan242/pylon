'use strict';
// The user's email: signed in to once, on the card that an agent raises when it first needs the mail. Pylon opens the
// emails that confirm a sign-up, and agents work with the mail itself through its Gmail connection. Who the user is
// can be known before (o.who, src/google-id.js: “Continue with Google”): the sign-in begins with that account. The user signs in on Google's page in Pylon
// (o.page); in Chrome, from which it's brought over (src/chrome.js), when Google turns Pylon away.
const C = require('./chrome');
const { refusedBy } = require('./signing');

const GOOGLE = { account: 'https://myaccount.google.com', signin: 'https://accounts.google.com', mail: 'https://mail.google.com' };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const hostOf = (u) => { try { return new URL(u).hostname.toLowerCase(); } catch (e) { return ''; } };

/* ---------- Reading what Google shows (no Electron: tried by themselves) ---------- */
// "Google Account: Mira Holt  \n(mira.holt@gmail.com)" → { name, address }, in any language.
function accountOf(label) {
  const m = /([^\s()（）<>:：]+@[^\s()（）<>]+\.[^\s()（）<>]+)/.exec(String(label || ''));
  if (!m) return null;
  const name = label.slice(0, m.index).replace(/[(（<]\s*$/, '').replace(/^[^:：]*[:：]/, '').replace(/\s+/g, ' ').trim();
  return { name: name.includes('@') ? '' : name.slice(0, 80), address: m[1].toLowerCase() };
}
const plain = (s) => String(s || '').replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').replace(/<[^>]+>/g, ' ')
  .replace(/&#(\d+);/g, (_, n) => { try { return String.fromCodePoint(+n); } catch (e) { return ' '; } }).replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
// Gmail's own feed of unread mail in the inbox: who, what about, when. Opening nothing.
function feedOf(xml) {
  return [...String(xml || '').matchAll(/<entry>([\s\S]*?)<\/entry>/g)].map(([, e]) => {
    const of = (t, s) => { const m = new RegExp(`<${t}(?:\\s[^>]*)?>([\\s\\S]*?)</${t}>`).exec(s || e); return m ? plain(m[1]) : ''; };
    const link = plain((/<link[^>]*href="([^"]+)"/.exec(e) || [])[1]);
    const by = (/<author>([\s\S]*?)<\/author>/.exec(e) || [])[1] || '';
    return { id: (/[?&]message_id=([0-9a-f]+)/i.exec(link) || [])[1] || '', at: Date.parse(of('issued')) || 0, title: of('title'), summary: of('summary'), name: by ? of('name', by) : '', from: by ? of('email', by).toLowerCase() : '' };
  }).filter((x) => x.id);
}
// Companies that send mail for others: sign-in services and mail services. A name alone proves nothing
// (a lookalike of a site would get the real one's code), so a message from any other site is 'other'.
const SENDERS = new Set(('auth0.com clerk.dev clerk.com clerk.accounts.dev okta.com workos.com stytch.com descope.com frontegg.com kinde.com supabase.io supabase.co supabase.com firebaseapp.com cognito.com amazoncognito.com '
  + 'verificationemail.com amazonses.com sendgrid.net sendgrid.com mailgun.org mailgun.net mandrillapp.com mailchimp.com mailchimpapp.net postmarkapp.com mtasv.net mailjet.com sparkpostmail.com resend.dev resend.com sendinblue.com brevo.com customeriomail.com intercom-mail.com hubspotemail.net').split(' ').map((d) => C.siteOf(d)));
// Where a mail service counts clicks: a button's link goes there first, then on to the service.
const TRACKERS = new Set(['sendgrid.net', 'awstrack.me', 'mandrillapp.com', 'list-manage.com', 'mailgun.org', 'mailgun.net', 'pstmrk.it', 'mjt.lu', 'sparkpostmail.com', 'sendibm1.com', 'sendibt2.com', 'customeriomail.com', 'intercom-clicks.com', 'hubspotlinks.com', 'resend-clicks.com', 'exct.net']);
// Is it the service's? 'site': sent from its own site. 'name': under its name by a company that sends
// for others. 'other': under its name, from anywhere else (not opened). '': not the service's.
const wordsOf = (s) => String(s || '').toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
function isFrom(msg, service) {
  const site = C.siteOf(msg.from.split('@')[1] || '');
  if (site && service.sites.includes(site)) return 'site';
  const said = ` ${wordsOf(msg.name)} `;
  return !service.names.some((n) => said.includes(` ${n} `)) ? '' : SENDERS.has(site) ? 'name' : 'other';
}
// The service a connection is for: its sites, and what it calls itself (parcelane.com: "parcelane").
function serviceOf(conn) {
  const sites = [...new Set([conn.url, conn.home].map((u) => C.siteOf(hostOf(u || ''))).filter(Boolean))];
  const names = [...new Set([...sites.map((s) => s.split('.')[0]), /[./]/.test(conn.name || '') ? '' : conn.name].map(wordsOf).filter((n) => n.length > 2 && !/^(app|mail|google|gmail|www|the|team|support|account|accounts)$/.test(n)))];
  return { sites, names };
}
const YES = /\b(confirm|verif|activat|validat|complete|finish|sign ?in|log ?in|get started|set ?up|continue|accept|magic|yes)/i;
const NO = /unsubscribe|privacy|terms|help|support|preferences|settings|twitter|facebook|linkedin|instagram|view (it )?in (your )?browser|wasn.t (you|me)|not (you|me)|didn.t|delete|cancel|deactivat|reset|remove|revoke|report|change (your )?password|secure (your|my) account/i;
const UNDO = /unsubscribe|delete|cancel|deactivat|reset|remove|revoke/i; // the same, in a link's path
// What confirms the sign-up in a message: { code } and { link }, whichever it has.
function confirmOf(msg, service) {
  const text = `${msg.title || ''}\n${msg.text || ''}`, out = {};
  // The code: beside the word for one, else alone on its line. Not a year, a price or a phone number.
  const CODE = String.raw`(\d{3}[ -]\d{3}|\d{4,8}|(?=[A-Z0-9-]*\d)[A-Z0-9]{3,5}-?[A-Z0-9]{3,5})`;
  // ("G-482913": the letters in front are the sender's, the box wants the digits.)
  const AT = String.raw`(?:[A-Z]{1,2}-)?${CODE}`, body = text.replace(/\bCODE\b/g, 'code').replace(/\bCode\b/g, 'code');
  // A shop's code ("SAVE20 for 20% off") isn't one: said in its sentence, or near one with letters.
  const DEAL = /promo|coupon|discount|voucher|referral|gift|% ?off|\$ ?\d+ off|checkout|first order/i;
  const deal = (m) => {
    const a = m.index, z = a + m[0].length, near = /[A-Z]/.test(m[1]) ? body.slice(Math.max(0, a - 120), z + 120)
      : body.slice(0, a).split(/[.!?]\s|\n/).pop() + m[0] + body.slice(z).split(/[.!?](?:\s|$)|\n/)[0];
    return DEAL.test(near);
  };
  for (const re of [new RegExp(String.raw`\b(?:code|pin|otp|passcode)\b[^\n\dA-Z]{0,40}\n{0,3}\s*${AT}(?![\w-]|\.\w)`, 'g'), new RegExp(String.raw`(?<![\w$€£#.+-])${AT}\s+(?:is|as)\b[^\n]{0,40}\b(?:code|pin|otp|passcode)`, 'gi'), /\bcode\b/i.test(text) ? new RegExp(String.raw`^\s*${AT}\s*$`, 'gm') : null]) {
    const m = re && [...body.matchAll(re)].find((x) => !deal(x));
    if (m) { out.code = m[1].replace(/[\s-]/g, ''); break; }
  }
  const from = C.siteOf((msg.from || '').split('@')[1] || '');
  // To the service, to who sent it for the service, or there by way of a mail service's click counter.
  const ours = (u) => { const s = C.siteOf(hostOf(u)); return !!s && (service.sites.includes(s) || (msg.is === 'site' && s === from) || TRACKERS.has(s) || (msg.is === 'name' && SENDERS.has(s))); };
  const path = (u) => { try { return new URL(u).pathname; } catch (e) { return ''; } };
  const l = (msg.is === 'site' || msg.is === 'name' ? msg.links || [] : []).filter((x) => /^https?:/i.test(x.href) && !NO.test(x.text) && !UNDO.test(path(x.href)) && ours(x.href));
  const at = l.find((x) => YES.test(x.text)) || l.find((x) => /verif|confirm|activat|validat|magic|token=/i.test(x.href));
  if (at) { out.link = at.href; out.sure = /\b(confirm|verif|activat|validat)/i.test(`${at.text} ${path(at.href)}`); }
  return out.code || out.link ? out : null;
}

/* ---------- The sign-in, the switches and the mail ---------- */
// o: { settings, conns, who, session, aside (a store of its own, where Google's cookies wait), window, page, remove, wsIds, changed, open, google, trace }
// page(url, task): Google's sign-in where the user sees it → { url(), loading(), show(), close() }, or null once it's closed.
function makeEmail(o) {
  const G = Object.assign({}, GOOGLE, o.google || {});
  const { settings, conns } = o, CHROME = o.chrome || C;
  const T = o.trace || (() => {}); // each step, for pyl pylon log: hosts and counts, never who
  let state = null; // the sign-in under way: { at: 'looking' | 'waiting' | 'pick' | 'failed', … }
  let turn = 0, another = false, browser = null, paper = null; // paper: Google's page the user signs in on
  /* Google's sign-in here, as cookies: brought over only for the time of asking, until an account is
     chosen. Stopped before that, what there was goes back. One change at a time, in order. */
  const isGoogle = (d) => { const s = C.siteOf(String(d || '').replace(/^\./, '')); return /^(google|youtube|gmail|googleusercontent|blogger)\.com$/.test(s) || /^google\.[a-z.]+$/.test(s); };
  let line = Promise.resolve(), before = null; // before: Google's cookies as they were
  const alone = (fn) => { const p = line.then(fn); line = p.catch(() => {}); return p; };
  const cookies = async () => (await o.session().cookies.get({})).filter((c) => isGoogle(c.domain));
  const addr = (c) => `http${c.secure ? 's' : ''}://${c.domain.replace(/^\./, '')}${c.path || '/'}`;
  async function clear() { for (const c of await cookies()) await o.session().cookies.remove(addr(c), c.name).catch(() => {}); }
  const fill = async (ses, list) => { for (const c of list) await ses.cookies.set(Object.assign({ url: addr(c), name: c.name, value: c.value, path: c.path, secure: c.secure, httpOnly: c.httpOnly, sameSite: c.sameSite }, c.hostOnly ? {} : { domain: c.domain }, c.expirationDate ? { expirationDate: c.expirationDate } : {})).catch(() => {}); };
  // Until one is chosen or it's put back. Pylon may quit in between: what was there is kept on disk too, in a cookie store of its own.
  const hold = async () => {
    if (!before) before = await cookies();
    if (settings.get('emailHalf')) return;
    await o.aside().clearStorageData({ storages: ['cookies'] });
    await fill(o.aside(), before.map((c) => (c.expirationDate ? c : Object.assign({}, c, { expirationDate: Date.now() / 1000 + 86400 })))); // (one without an end would go as Pylon quits)
    await o.aside().cookies.flushStore();
    settings.set('emailHalf', true);
  };
  // (Written to disk first: Pylon ending right after would lose what only the store set aside still had.)
  const settled = async () => { before = null; await o.session().cookies.flushStore().catch(() => {}); settings.set('emailHalf', false); await o.aside().clearStorageData({ storages: ['cookies'] }).catch(() => {}); };
  // The user's own Google connections in the store all pages share: their sign-in there isn't only the email's.
  const inGoogle = (c) => c.kind === 'web' && !c.partition && (isGoogle(hostOf(c.url)) || isMail(c.url));
  const others = () => conns.list().filter((c) => inGoogle(c) && c.id !== settings.get('emailConn'));
  const bring = (b, on) => alone(async () => {
    if (!on()) return { copied: 0 };
    await hold();
    const st = await CHROME.copy(b, 'google.com', o.session(), on);
    T('copied', { fresh: !!b.fresh, rows: st.rows, asked: st.asked, copied: st.copied, badDecrypt: st.badDecrypt, refused: (st.refused || []).length, ms: st.keyMs });
    return st;
  });
  const restore = async () => { await clear(); await fill(o.session(), before); if (!before.length) settings.set('emailShut', []); await settled(); }; // (no one was in: Google is signed out)
  const putBack = () => { for (const w of pages) if (!w.isDestroyed()) w.destroy(); return alone(async () => {
    if (!before) return;
    await restore();
  }); };
  // Pylon quit while an account was being chosen: what was there before comes back. Else nothing may be left set aside.
  if (!settings.get('emailHalf')) alone(() => o.aside().clearStorageData({ storages: ['cookies'] }).catch(() => {}));
  else alone(async () => { before = (await o.aside().cookies.get({})).filter((c) => isGoogle(c.domain)); await restore(); });
  const pages = new Set(); // Google's pages open out of sight
  const me = () => settings.get('email') || null;
  const who = () => me() || (o.who && o.who()) || null; // { name, address }
  const want = () => (me() ? '' : ((o.atGoogle || who)() || {}).address || ''); // the account it begins with
  const put = (s) => { state = s; T('state', s ? s.at : 'none', (s && s.message) || ''); o.changed(); };
  // others: the names of those the sign-in is shared with; once the email is signed out, those it was kept for (not one
  // the user has signed out since, on its own page).
  const shared = () => (me() ? others() : settings.get('emailKept') ? others().filter((c) => c.state !== 'needs') : []).map((c) => c.name);
  const view = () => ({ me: me(), want: want(), others: shared(), state, browser: browser ? browser.name : '', fresh: !!(browser && browser.fresh), here: !!paper, confirm: settings.get('emailConfirm'), mail: settings.get('emailMail') });

  // A page of Google's, opened out of sight in the user's sign-ins; what `js` finds on it, or null.
  async function onPage(url, js, ms, stop) {
    const w = o.window(), where = () => { try { const u = new URL(w.webContents.getURL()); return u.host + u.pathname.replace(/\/u\/(?!\d+(\/|$))[^/]*/, '/u/…'); } catch (e) { return 'nowhere yet'; } };
    let off = 0; // since when it has been standing on a page that ends the wait
    pages.add(w);
    try {
      let failed = false; // offline, say (one page leading on to another isn't: ERR_ABORTED)
      w.webContents.loadURL(url).catch((e) => { T('load', e.code || e.message); failed = e.code !== 'ERR_ABORTED'; });
      for (const until = Date.now() + ms; Date.now() < until && !w.isDestroyed();) {
        await sleep(400);
        if (w.isDestroyed() || failed) return null;
        const r = await Promise.race([w.webContents.executeJavaScriptInIsolatedWorld(1717, [{ code: js }]).catch(() => null), sleep(4000).then(() => null)]);
        if (r) return r;
        // Google passes through its sign-in address on the way to a page, also for one who is signed in:
        // it only counts once the page stays there.
        if (!stop || w.webContents.isLoading() || !stop(w.webContents.getURL())) off = 0;
        else if (!off) off = Date.now();
        else if (Date.now() - off > 2500) { T('stopped at', where()); return null; }
      }
      T('nothing found at', w.isDestroyed() ? 'a closed page' : where());
      return null;
    } finally { pages.delete(w); if (!w.isDestroyed()) w.destroy(); }
  }
  // Who is signed in to Google here: every account, the first first.
  async function accounts() {
    const out = [];
    for (let n = 0; n < 6; n++) {
      const label = await onPage(`${G.account}/u/${n}/`, `(() => { if (location.origin !== ${JSON.stringify(G.account)}) return ''; const e = [...document.querySelectorAll('a[aria-label*="@"], button[aria-label*="@"], [role=button][aria-label*="@"]')][0]; return e ? e.getAttribute('aria-label') : ''; })()`, 15000,
        (u) => hostOf(u) !== hostOf(G.account) || !u.startsWith(G.account));
      const a = accountOf(label);
      if (!a || out.some((x) => x.address === a.address)) break;
      out.push(a);
    }
    T('accounts here', out.length);
    return out;
  }
  // The page or window Pylon opened for this sign-in, if it did, closes with it.
  const shutWindow = () => { if (paper) { const p = paper; paper = null; p.close(); } if (browser && browser.fresh) { CHROME.done(browser); browser = null; } };
  function finish(a) {
    turn++;
    shutWindow();
    settings.set('emailHalf', false); // chosen: this sign-in stays, also should Pylon quit now
    alone(settled);
    // (Signed in anew: both on. Nothing on screen turns them on or off any more; who had one off keeps it so until then.)
    if (!me()) { settings.set('emailConfirm', true); settings.set('emailMail', true); }
    settings.set('email', { name: a.name, address: a.address, at: Date.now() });
    settings.set('emailWas', '');
    if (closed().includes(a.address)) settings.set('emailShut', closed().filter((x) => x !== a.address));
    mail();
    put(null);
  }
  // One account: that's the one. Several, or the one just signed out of (unless they signed in to it just now): the user says which.
  // were: who was in before Google's page opened. One of those didn't sign in just now.
  function found(list, now, were = []) {
    if (!list.length) return false;
    const same = me() && list.find((x) => x.address === me().address); // signed in again
    if (same) { finish(same); return true; }
    // Known who they are: that account. Another one only if they signed in to it just now, on Google's page here; else they're asked.
    if (want()) {
      const it = list.find((x) => x.address === want());
      if (!it && !now) return false;
      if (it || (list.length === 1 && now !== 'ask' && !were.some((x) => x.address === list[0].address))) { finish(it || list[0]); return true; }
    } else if (list.length === 1 && (now === true || list[0].address !== settings.get('emailWas'))) { finish(list[0]); return true; }
    shutWindow(); put({ at: 'pick', accounts: list });
    return true;
  }
  // On Google's own page in Pylon: they're in once it goes on to their account.
  async function onPaper(other, task, on, were) {
    await alone(async () => { if (on()) await hold(); });
    if (!on()) return;
    const p = paper = o.page(signinAt(other), task);
    put({ at: 'waiting' });
    let looked = 0;
    for (const until = Date.now() + 30 * 60000; on() && Date.now() < until;) {
      await sleep(700);
      if (!on()) return;
      const url = p.url();
      if (url === null) { paper = null; break; } // they closed it
      if (refusedBy(url)) {
        T('refused');
        shutWindow();
        await putBack();
        if (!on()) return;
        const b = await CHROME.pick(true).catch(() => null);
        return put({ at: 'refused', browser: b ? b.name : '' });
      }
      if (p.loading() || !url.startsWith(G.account) || Date.now() - looked < 5000) continue;
      looked = Date.now();
      const l = await accounts();
      if (on() && found(l, true, were)) return;
    }
    if (on()) { turn++; shutWindow(); putBack(); put(null); }
  }
  // how: { chrome: in the user's browser instead, task: the conversation it's beside }
  async function start(other, how = {}) {
    const mine = ++turn, on = () => mine === turn;
    another = !!other;
    let were = (state && state.accounts) || [];
    shutWindow();
    put({ at: 'looking' });
    try {
      // Signed in to Google in Pylon already (a Gmail connection): no more to do.
      if (!other && (await cookies()).some((c) => c.name === 'SID') && found(were = await accounts().then((l) => (on() ? l : [])))) return;
      if (!on()) return;
      if (!how.chrome) return await onPaper(other, how.task, on, were);
      browser = await CHROME.pick(true);
      if (!browser) return put({ at: 'failed', message: 'Pylon signs in to Google with Chrome, Arc, Brave or Edge. Install one of them, then try again.' });
      const over = async (now) => { const st = await bring(browser, on); if (!st.copied || !on()) return false; const l = await accounts(); return on() && found(l, now); };
      // macOS keeps Pylon out of the browser's own sign-ins: a window of its own to sign in in.
      let last = '';
      try { last = await CHROME.mark(browser, 'google.com'); } catch (e) { if (!e.blocked) throw e; if (!on()) return; browser = CHROME.fresh(browser); }
      T('with', browser.name, { fresh: !!browser.fresh, cookies: last ? last.split('\n').length : 0, other: !!other });
      if (!other && last && await over()) return;
      if (!on()) return;
      put({ at: 'waiting' });
      await openIn(other);
      const until = Date.now() + 30 * 60000;
      let looked = Date.now(), guessed = false;
      while (on() && Date.now() < until) {
        await sleep(2500);
        if (!on()) return;
        // At their account's page: they're in. The window closes, so that all of the sign-in is written down;
        // if they aren't after all, it's back as it was. Once: a wrong guess would close it again and again.
        if (!guessed && browser.fresh && CHROME.trail && CHROME.landed(await CHROME.trail(browser), (u) => hostOf(u) === hostOf(G.account), (u) => hostOf(u) !== hostOf(G.account))) {
          guessed = true;
          T('landed');
          if (!on()) return;
          const closed = await CHROME.settle(browser);
          if (on() && await over('ask')) return;
          if (!on()) return;
          if (closed) await CHROME.reopen(browser);
        }
        const now = await CHROME.mark(browser, 'google.com');
        if (now === last) {
          // Nothing new in the browser: what came over before may be good all the same (a slow page of
          // Google's), so who is signed in here is looked at again now and then.
          if (other || Date.now() - looked < 20000) continue;
          const l = await accounts();
          looked = Date.now();
          if (on() && found(l)) return;
          continue;
        }
        last = now;
        T('browser changed');
        await sleep(1500);
        if (on() && await over('ask')) return;
      }
      if (on()) { shutWindow(); putBack(); put(null); }
    } catch (e) { if (on()) { shutWindow(); putBack(); put({ at: 'failed', message: e.message }); } }
  }
  const signinAt = (other) => `${G.signin}/${other || want() ? 'AddSession' : 'ServiceLogin'}?continue=${encodeURIComponent(G.account + '/')}${!other && want() ? '&Email=' + encodeURIComponent(want()) : ''}`;
  const openIn = (other) => CHROME.open(browser, signinAt(other));
  // Google ended the sign-in here: brought over again from the browser, with nothing for the user to do. → worked or not.
  let renewing = null;
  const renew = () => renewing || (renewing = bringAgain().finally(() => { renewing = null; }));
  async function bringAgain() {
    const mine = turn, on = () => mine === turn && !!me();
    let here = [];
    const has = async () => on() && (here = await accounts()).some((x) => me() && x.address === me().address) && on();
    try {
      if (await has()) return true;
      if (here.length && others().length) return false; // the user's own connections are in with another account: the browser's would take its place
      const b = await CHROME.pick(true); // its own: a sign-in the user starts meanwhile has `browser`
      if (!b || !on() || !(await bring(b, on)).copied) return false;
      if (await has()) { await alone(async () => { if (on()) await settled(); }); return true; }
    } catch (e) { /* as not signed in */ }
    if (on()) await putBack();
    return false;
  }
  function choose(address) { const a = state && state.at === 'pick' && state.accounts.find((x) => x.address === address); if (a) finish(a); }
  function cancel() { turn++; shutWindow(); putBack(); if (state) put(null); }
  // Signed out: Pylon forgets who it was, and Google's sign-in here goes (the browser's own stays). Not while the user's
  // own Google connections are in it, as when one of those is removed: then only the email goes, and its mail stays closed.
  async function signOut() {
    turn++;
    shutWindow();
    const was = me();
    if (was) settings.set('emailWas', was.address);
    unmail(was);
    settings.set('email', null);
    put(null);
    for (const w of pages) if (!w.isDestroyed()) w.destroy();
    const keep = others().length > 0;
    settings.set('emailKept', keep);
    if (!keep || !keeping()) { settings.set('emailOwn', Object.fromEntries((keep ? own() : []).map((c) => [c.id, '']))); settings.set('emailThen', 'unknown'); }
    settings.set('emailShut', keep ? [...new Set(closed().concat(was ? was.address : []))] : []);
    if (keep) {
      await putBack();
      if (settings.get('emailThen') === 'unknown') settings.set('emailThen', mark(await keyNow()));
      look().catch(() => {});
      return;
    }
    await alone(async () => { await clear(); await settled(); });
  }
  // Every website is being signed out of (wipe empties the cookie stores): a sign-in under way ends, and what was set
  // aside for it goes. Once more in turn: what was already putting cookies in (brought over, put back) is done by then.
  // Only then is the list emptied. (That can wait for macOS asking about the browser's sign-ins: not longer than 5 seconds.)
  async function everyOut(wipe) {
    turn++;
    shutWindow();
    for (const w of pages) if (!w.isDestroyed()) w.destroy();
    settings.set('emailHalf', false); // nothing comes back, also should Pylon quit now
    if (state) put(null);
    await wipe();
    const rest = alone(async () => {
      before = null;
      await clear();
      await settled();
      settings.set('emailShut', []);
      settings.set('emailKept', false);
      o.changed();
    });
    await Promise.race([rest, sleep(5000)]);
  }
  // A connection was removed: with the last one in Google's sign-in here, and no email chosen, nothing in Pylon shows that
  // sign-in any more, so it goes. While the user is choosing an email it stays, and goes if they stop. → signed out or not.
  const left = (c) => (!inGoogle(c) ? Promise.resolve(false) : alone(async () => {
    if (me() || others().length) return false;
    const choosing = !!state && ['looking', 'waiting', 'pick'].includes(state.at);
    if (choosing) { settings.set('emailHalf', false); before = []; await hold(); } else { await clear(); settings.set('emailShut', []); }
    settings.set('emailKept', false);
    return !choosing;
  }));

  // Agents can work with the mail: its Gmail connection, in every workspace. Off, it goes from
  // Connections; what was learned about it (its memo) is kept for when it's on again.
  // It's the one Pylon made (emailConn); a Gmail connection of the user's own is never touched, and a
  // workspace that has one of those, in the same sign-ins, gets no second.
  const isMail = (u) => { const h = hostOf(u); return (!!h && new URL(u).host === new URL(G.mail).host) || /^(www\.)?gmail\.com$|^(inbox|mail)\.google\.com$/.test(h); };
  const gmail = () => conns.get(settings.get('emailConn')) || null;
  const own = () => conns.list().filter((c) => c.kind === 'web' && !c.partition && c.id !== settings.get('emailConn') && isMail(c.url));
  // ws: only that workspace, a new one. (One the user took it out of stays without.)
  function mail(ws) {
    const a = me();
    if (!a) return;
    if (!settings.get('emailMail')) return unmail(a);
    const has = new Set(own().flatMap((x) => (x.ws && x.ws.length ? x.ws : ['personal']))), free = o.wsIds().filter((w) => !has.has(w));
    let c = gmail();
    if (!c && !free.length) return;
    const url = `${G.mail}/mail/u/${encodeURIComponent(a.address)}/`;
    if (!c) {
      const had = settings.get('emailHad'), same = had && had.address === a.address && !conns.get(had.id);
      if (same) conns.unearth(had.id);
      c = conns.add({ kind: 'web', shared: true, id: same ? had.id : 'gmail', name: same ? had.name : 'Gmail', url, usedFor: same && had.usedFor ? had.usedFor : `The user's mail (${a.address})` });
      settings.set('emailConn', c.id);
      if (o.icon) o.icon(c);
      c.ws = free;
    } else if (ws && free.includes(ws) && !(c.ws || []).includes(ws)) c.ws = (c.ws || []).concat(ws);
    if (c.url !== url) conns.update(c.id, { url, home: '', usedFor: `The user's mail (${a.address})` }); // another account chosen
    conns.setState(c.id, { state: 'ok', note: 'Signed in' });
    conns.save();
  }
  // Agents kept out of the mail here: the switch is off, or no account is chosen yet. A Gmail
  // connection of the user's own stays theirs to use.
  const barred = () => !settings.get('emailMail') || !!paper || (!!state && state.at === 'pick') || !!settings.get('emailHalf') || (!me() && (!!state || !!settings.get('emailKept')));
  const theirOwn = (conn) => !!conn && conn.id !== settings.get('emailConn') && isMail(conn.url);
  function shut(conn, url) {
    if (!isMail(url) || (conn && conn.partition)) return false;
    return (!theirOwn(conn) && barred()) || (keeping() && !opens(conn, url));
  }
  /* Signed out of, with Google still signed in for the user's own connections: the mail of those addresses (emailShut)
     is closed to every connection, also while another email is in use, until the address is chosen again or Google is
     signed out. Not to a Gmail connection of their own that was for that address already (emailOwn). A Gmail address says
     whose mail it is by number (/u/1), so who is which is looked up (look), and again when Google's sign-in changes. Not
     known: closed. */
  const closed = () => settings.get('emailShut') || [];
  const keeping = () => closed().length > 0;
  // (Signed out of before emailShut was there.)
  if (!keeping() && settings.get('emailKept') && settings.get('emailWas') && !me()) settings.set('emailShut', [settings.get('emailWas')]);
  let known = null, looking = null, gaveUp = 0; // known: { list: the addresses in Google's order, key, until }
  const MARKS = /^(SID|LSID|HSID|SSID|APISID|SAPISID|__Secure-[13]PSID|ACCOUNT_CHOOSER)$/; // which accounts are in: these change with them
  async function keyNow() { // '' when no one is signed in
    const g = await o.session().cookies.get({ domain: 'google.com' }), pretend = G.account === GOOGLE.account ? [] : await o.session().cookies.get({ url: G.account });
    const l = g.filter((c) => MARKS.test(c.name)).concat(pretend);
    return !l.some((c) => /SID$/.test(c.name)) ? '' : l.map((c) => `${c.domain} ${c.name} ${c.value}`).sort().join('\n');
  }
  // Before an agent's call to the mail: who is signed in here is known (nothing to do most of the time). Google slow or
  // out of reach: it waits 10 seconds at most, and the lookup goes on by itself.
  async function look() {
    for (const end = Date.now() + 10000; keeping() && Date.now() < end;) {
      const key = await keyNow();
      if (!key) known = { list: [], key, until: Infinity };
      if (known && (known.key !== key || (!known.list.length && Date.now() > known.until))) known = null;
      if (known && Date.now() > known.until && !looking) lookUp(key).catch(() => {}); // once more, now and then
      if (known) return whose();
      const p = looking || lookUp(key);
      if (Date.now() - gaveUp < 5000) { p.catch(() => {}); return; }
      if (!(await Promise.race([p.then(() => true), sleep(end - Date.now()).then(() => false)]))) { gaveUp = Date.now(); return; }
      // (it changed meanwhile: again)
    }
  }
  // Whose mail each Gmail connection of their own is for: said once, so it holds when the numbers change. One that was
  // there at the sign-out ('' until it's known) only while Google's sign-in is as it was then: later it may be another's.
  const mark = (key) => require('crypto').createHash('sha256').update(key).digest('hex');
  function whose() {
    const box = Object.assign({}, settings.get('emailOwn')), was = JSON.stringify(box), then = settings.get('emailThen');
    for (const c of own()) if (!box[c.id] && (box[c.id] === undefined || !then || then === mark(known.key))) { const a = boxes(c.url); if (a && a[0]) box[c.id] = a[0]; }
    if (JSON.stringify(box) !== was) settings.set('emailOwn', box);
  }
  const lookUp = (key) => (looking = (async () => {
    const mine = turn;
    let list = [];
    for (let n = 0; n < 3 && !list.length && mine === turn; n++) { if (n) await sleep(1500); list = (await accounts()).map((a) => a.address); } // (none: offline, say)
    if (mine !== turn || !keeping() || key !== await keyNow()) return;
    known = { list, key, until: Date.now() + (list.length ? 10 * 60000 : 5000) };
    whose();
  })().finally(() => { looking = null; }));
  if (keeping()) alone(() => {}).then(look).catch(() => {});
  const plain1 = (s) => { try { return decodeURIComponent(s); } catch (e) { return null; } };
  // The accounts an address names, by number or address; null for one that can't be read.
  function named(url) {
    const u = new URL(url), p = plain1(u.pathname);
    if (p === null || /\/\.\.?(\/|$)|\\/.test(p)) return null;
    return [...p.matchAll(/\/u\/([^/]*)/gi)].map((m) => m[1]).concat([...u.searchParams].filter(([k]) => /^authuser$/i.test(k)).map(([, v]) => v));
  }
  // Whose mail an address shows: every account it names, else the first. '' for one that isn't known, null for a mailbox
  // shared by someone, or a form of address that isn't one of these.
  function boxes(url) {
    const said = named(url);
    if (!said || /\/(a|b|d|mu)\/[^/]/i.test(plain1(new URL(url).pathname))) return null;
    const l = known ? known.list : [];
    return (said.length ? said : ['0']).map((s) => (/^\d+$/.test(s) ? l[+s] || '' : l.find((a) => a === s.toLowerCase()) || ''));
  }
  function opens(conn, url) {
    if ((known && !known.key) || (named(url) && /^\/_\/scs\//.test(new URL(url).pathname))) return true; // no one is signed in; Gmail's own scripts and styles
    const mine = conn && (settings.get('emailOwn') || {})[conn.id], a = boxes(url);
    return !!a && a.every((x) => x && (!closed().includes(x) || mine === x));
  }
  // Closed only because Pylon can't tell whose mail it is: 'later' when who is signed in couldn't be looked up, 'never' for the address itself.
  function unsure(conn, url) {
    if (!shut(conn, url) || (!theirOwn(conn) && barred())) return '';
    const a = boxes(url);
    return a && a.some((x) => closed().includes(x)) ? '' : known && known.list.length ? 'never' : 'later';
  }
  // Their own Gmail connection, kept as an address that names no one (/mail) or a number: once Google counts the accounts
  // another way, it's someone else's. Then the same page, by the address it was for.
  function place(conn, url) {
    if (!theirOwn(conn) || conn.partition || !keeping() || !shut(conn, url)) return url;
    const mine = (settings.get('emailOwn') || {})[conn.id], said = named(url), u = new URL(url);
    if (!mine || !said || (said.length && url !== conn.url && url !== conn.home)) return url;
    const m = /^(.*?\/mail)(?:\/u\/[^/]*)?(\/.*)?$/.exec(u.pathname);
    if (m) u.pathname = `${m[1]}/u/${encodeURIComponent(mine)}${m[2] || '/'}`;
    else if (u.pathname !== '/') return url;
    for (const k of [...u.searchParams.keys()]) if (/^authuser$/i.test(k)) u.searchParams.delete(k);
    const to = m ? u.toString() : `${G.mail}/mail/u/${encodeURIComponent(mine)}/`;
    return shut(conn, to) ? url : to;
  }
  function unmail(a) {
    const c = gmail();
    if (!c) return;
    settings.set('emailHad', { id: c.id, name: c.name, usedFor: c.usedFor || '', address: a ? a.address : '' });
    taking = true;
    try { o.remove(c.id); } finally { taking = false; }
    settings.set('emailConn', '');
  }
  let taking = false;
  // The user removed it in Connections: the same as switching it off.
  function gone(c) { const box = settings.get('emailOwn') || {}, g = gmail(); if (c.id in box) settings.set('emailOwn', Object.fromEntries(Object.entries(box).filter(([k]) => k !== c.id))); if (!taking && me() && g && c && g.id === c.id) { settings.set('emailHad', { id: c.id, name: c.name, usedFor: c.usedFor || '', address: me().address }); settings.set('emailConn', ''); settings.set('emailMail', false); } }

  /* Confirming a sign-up: only the service's own new message is opened. */
  // A sign-up is remembered on disk (Pylon may reopen before its email comes), two days: connection → { at: when it began (0
  // once it's over), as: the address it was given, other: one the user or the job named, pw: its password's place in the
  // vault, used: messages already used }
  const ups = () => settings.get('signUps') || {}, up = (id) => ups()[id] || null;
  const setUp = (id, x) => settings.set('signUps', Object.fromEntries(Object.entries(Object.assign({}, ups(), { [id]: Object.assign({ over: Date.now() }, up(id), x) })).filter(([, u]) => Date.now() - (u.at || u.over || 0) < 2 * 86400000)));
  function begin(conn, as) {
    const was = up(conn.id), a = as || who().address;
    // (Asked for again on the way: still the one that began, or its message would be too old.)
    if (was && was.at && was.as === a && Date.now() - was.at < 60 * 60000) return false;
    setUp(conn.id, { at: Date.now(), as: a, other: !!as, pw: '', over: 0, used: [] });
    return true;
  }
  const mailAt = () => `${G.mail}/mail/u/${encodeURIComponent(me().address)}/`;
  async function feed() {
    const r = await o.session().fetch(mailAt() + 'feed/atom', { credentials: 'include' });
    const xml = r.ok ? await r.text() : '';
    if (!/<feed/.test(xml)) throw Object.assign(new Error('signed out'), { out: true });
    return feedOf(xml);
  }
  async function openMessage(id) {
    const r = await onPage(`${mailAt()}#all/${id}`, `(() => { const b = [...document.querySelectorAll('.a3s')].filter((x) => x.innerText.trim()).pop(); return b ? { text: b.innerText.slice(0, 20000), links: [...b.querySelectorAll('a[href]')].slice(0, 200).map((a) => ({ href: a.href, text: (a.innerText || (a.querySelector('img') || {}).alt || '').trim().slice(0, 200) })) } : null; })()`, 30000);
    return r;
  }
  // "You already have an account": what a service writes when its page doesn't say so. Not "Already have one? Sign in".
  const TAKEN = /(?<!\bif )\b(?:you|there(?:['’]s| is)|we) already (?:have |an? |got )*(?:registered|(?:\w+ )?account)\b(?![^.!?\n]*\?)|\baccount already exists\b|\balready (?:registered|in use)\b/i;
  // The newest message from the service since its sign-up began, and what's in it to confirm with.
  // box: where it arrives when that isn't the user's own mail (src/mail-box.js): { key, feed(since), open(id) }
  async function find(conn, ms, box) {
    const it = up(conn.id), since = ((it && it.at) || Date.now() - 10 * 60000) - 60000, service = serviceOf(conn);
    const key = (x) => (box ? box.key : '') + x.id, used = () => (up(conn.id) || {}).used || [];
    let odd = '', other = ''; // a message with nothing to confirm with; one under its name from another site
    for (const until = Date.now() + ms; ;) {
      const all = (await (box ? box.feed(since) : feed())).map((x) => Object.assign(x, { is: isFrom(x, service) })).filter((x) => x.is && x.at >= since && !used().includes(key(x))).sort((a, b) => b.at - a.at);
      const l = all.filter((x) => x.is !== 'other'), o1 = all.find((x) => x.is === 'other');
      if (o1) other = C.siteOf(o1.from.split('@')[1] || '');
      for (const x of l) {
        const m = Object.assign({}, x, await (box ? box.open(x.id) : openMessage(x.id)) || { text: x.summary }), taken = TAKEN.test(`${x.title}\n${m.text || ''}`), c = confirmOf(m, service);
        setUp(conn.id, { used: used().concat(key(x)).slice(-50) });
        // (sure: a mail that confirms may speak of accounts as well, “already registered? Ignore this”.)
        if (taken && !(c && (c.code || c.sure))) return { taken: x.title };
        if (c) return Object.assign(c, { id: key(x) });
        odd = x.title;
      }
      if (Date.now() >= until) return odd ? { odd } : other ? { other } : null;
      await sleep(4000);
    }
  }
  const theirs = (conn, url) => { const s = C.siteOf(hostOf(url)); return !s || serviceOf(conn).sites.includes(s); };
  return { shut, look, unsure, place, isMail, theirs, own, mailUrl: G.mail, view, me, who, start, renew, choose, cancel, signOut, everyOut, isGoogle, forget: () => alone(clear), mail, gone, left, begin, signedAs: (id, other) => { const u = up(id); return (u && (!other || u.other) && u.as) || ''; }, signingUp: (id) => { const u = up(id); return u && u.at ? u : null; }, madePw: (id, pw) => { if (up(id)) setUp(id, { pw }); }, end: (id) => { if (up(id)) setUp(id, { at: 0, over: Date.now() }); }, find, unuse: (id, m) => { const u = up(id); if (u) setUp(id, { used: (u.used || []).filter((x) => x !== m) }); }, again: () => (paper ? paper.show() : browser && openIn(another || (!want() && !!settings.get('emailWas')))), gmail };
}

module.exports = { makeEmail, accountOf, feedOf, isFrom, serviceOf, confirmOf };

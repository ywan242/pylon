'use strict';
// The user's email: signed in to once, in Settings (or on the first page). Agents sign up for
// services with its name and address, Pylon opens the emails that confirm a sign-up, and agents work
// with the mail itself through its Gmail connection. Google refuses sign-ins inside an app, so the
// user signs in in their own browser and that sign-in is brought over (src/chrome.js).
const C = require('./chrome');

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
// Is it the service's? Sent from its own site; or, sent for it by another (a sign-in service), under
// its name. Such a message's code may be used, but a link only when it goes to the service itself.
const wordsOf = (s) => String(s || '').toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
function isFrom(msg, service) {
  const site = C.siteOf(msg.from.split('@')[1] || '');
  if (site && service.sites.includes(site)) return 'site';
  const said = ` ${wordsOf(msg.name)} `;
  return service.names.some((n) => said.includes(` ${n} `)) ? 'name' : '';
}
// The service a connection is for: its sites, and what it calls itself (parcelane.com: "parcelane").
function serviceOf(conn) {
  const sites = [...new Set([conn.url, conn.home].map((u) => C.siteOf(hostOf(u || ''))).filter(Boolean))];
  const names = [...new Set([...sites.map((s) => s.split('.')[0]), /[./]/.test(conn.name || '') ? '' : conn.name].map(wordsOf).filter((n) => n.length > 2 && !/^(app|mail|google|gmail|www|the|team|support|account|accounts)$/.test(n)))];
  return { sites, names };
}
const YES = /\b(confirm|verif|activat|validat|complete|finish|sign ?in|log ?in|get started|set ?up|continue|accept|magic|yes)/i;
const NO = /unsubscribe|privacy|terms|help|support|preferences|settings|twitter|facebook|linkedin|instagram|view (it )?in (your )?browser|wasn.t (you|me)|not (you|me)|didn.t/i;
// What confirms the sign-up in a message: { code } and { link }, whichever it has.
function confirmOf(msg, service) {
  const text = `${msg.title || ''}\n${msg.text || ''}`, out = {};
  // The code: beside the word for one, else alone on its line. Not a year, a price or a phone number.
  const CODE = String.raw`(\d{3}[ -]\d{3}|\d{4,8}|(?=[A-Z0-9-]*\d)[A-Z0-9]{3,5}-?[A-Z0-9]{3,5})`;
  for (const re of [new RegExp(String.raw`\b(?:code|pin|otp|passcode)\b[^\n\dA-Z]{0,40}\n{0,3}\s*${CODE}(?![\w-]|\.\w)`), new RegExp(String.raw`(?<![\w$€£#.+-])${CODE}\s+(?:is|as)\b[^\n]{0,40}\b(?:code|pin|otp|passcode)`, 'i'), /\bcode\b/i.test(text) ? new RegExp(String.raw`^\s*${CODE}\s*$`, 'm') : null]) {
    const m = re && re.exec(text.replace(/\bCODE\b/g, 'code').replace(/\bCode\b/g, 'code'));
    if (m) { out.code = m[1].replace(/[\s-]/g, ''); break; }
  }
  const from = C.siteOf((msg.from || '').split('@')[1] || '');
  const ours = (u) => { const s = C.siteOf(hostOf(u)); return !!s && (service.sites.includes(s) || (msg.is === 'site' && s === from)); };
  const l = (msg.links || []).filter((x) => /^https?:/i.test(x.href) && !NO.test(x.text) && ours(x.href));
  const at = l.find((x) => YES.test(x.text)) || l.find((x) => /verif|confirm|activat|validat|magic|token=/i.test(x.href));
  if (at) out.link = at.href;
  return out.code || out.link ? out : null;
}

/* ---------- The sign-in, the switches and the mail ---------- */
// o: { settings, conns, session, window, remove, wsIds, changed, open, google }
function makeEmail(o) {
  const G = Object.assign({}, GOOGLE, o.google || {});
  const { settings, conns } = o, CHROME = o.chrome || C;
  let state = null; // the sign-in under way: { at: 'looking' | 'waiting' | 'pick' | 'failed' | 'blocked', … }
  let turn = 0, browser = null;
  const me = () => settings.get('email') || null;
  const put = (s) => { state = s; o.changed(); };
  const view = () => ({ me: me(), state, browser: browser ? browser.name : '', confirm: settings.get('emailConfirm'), mail: settings.get('emailMail') });

  // A page of Google's, opened out of sight in the user's sign-ins; what `js` finds on it, or null.
  async function onPage(url, js, ms, stop) {
    const w = o.window();
    try {
      w.webContents.loadURL(url).catch(() => {});
      for (const until = Date.now() + ms; Date.now() < until && !w.isDestroyed();) {
        await sleep(400);
        const r = await Promise.race([w.webContents.executeJavaScriptInIsolatedWorld(1717, [{ code: js }]).catch(() => null), sleep(4000).then(() => null)]);
        if (r) return r;
        if (stop && !w.webContents.isLoading() && stop(w.webContents.getURL())) return null;
      }
      return null;
    } finally { if (!w.isDestroyed()) w.destroy(); }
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
    return out;
  }
  function finish(a) {
    turn++;
    settings.set('email', { name: a.name, address: a.address, at: Date.now() });
    settings.set('emailWas', '');
    mail();
    put(null);
  }
  // One account: that's the one. Several, or the one just signed out of: the user says which.
  function found(list) {
    if (!list.length) return false;
    const same = me() && list.find((x) => x.address === me().address); // signed in again
    if (same) { finish(same); return true; }
    if (list.length === 1 && list[0].address !== settings.get('emailWas')) finish(list[0]);
    else put({ at: 'pick', accounts: list });
    return true;
  }
  async function start(other) {
    const mine = ++turn, on = () => mine === turn;
    put({ at: 'looking' });
    try {
      // Signed in to Google in Pylon already (a Gmail connection), or in the user's browser: no more to do.
      if (!other && found(await accounts().then((l) => (on() ? l : [])))) return;
      if (!on()) return;
      browser = await CHROME.pick(true);
      if (!browser) return put({ at: 'failed', message: 'Pylon signs in to Google with Chrome, Arc, Brave or Edge. Install one of them, then try again.' });
      const over = async () => { const st = await CHROME.copy(browser, 'google.com', o.session()); if (!st.copied || !on()) return false; const l = await accounts(); return on() && found(l); };
      let last = await CHROME.mark(browser, 'google.com');
      if (!other && last && await over()) return;
      if (!on()) return;
      put({ at: 'waiting' });
      await openIn(other);
      const until = Date.now() + 30 * 60000;
      while (on() && Date.now() < until) {
        await sleep(2500);
        if (!on()) return;
        const now = await CHROME.mark(browser, 'google.com');
        if (now === last) continue;
        last = now;
        await sleep(1500);
        if (on() && await over()) return;
      }
      if (on()) put(null);
    } catch (e) { if (on()) put(e.blocked ? { at: 'blocked' } : { at: 'failed', message: e.message }); }
  }
  const openIn = (other) => CHROME.open(browser, `${G.signin}/${other ? 'AddSession' : 'ServiceLogin'}?continue=${encodeURIComponent(G.account + '/')}`);
  // Google ended the sign-in here: brought over again from the browser, with nothing for the user to do. → worked or not.
  async function renew() {
    const has = async () => !!me() && (await accounts()).some((x) => x.address === me().address);
    try {
      if (await has()) return true;
      const b = await CHROME.pick(true);
      return !!b && !!(await CHROME.copy(b, 'google.com', o.session())).copied && await has();
    } catch (e) { return false; }
  }
  function choose(address) { const a = state && state.at === 'pick' && state.accounts.find((x) => x.address === address); if (a) finish(a); }
  function cancel() { turn++; if (state) put(null); }
  // Signed out: Pylon forgets who it was, and Google's sign-in here goes (the browser's own stays).
  async function signOut() {
    turn++;
    const was = me();
    if (was) settings.set('emailWas', was.address);
    unmail(was);
    settings.set('email', null);
    put(null);
    const ses = o.session();
    for (const c of await ses.cookies.get({})) {
      const d = c.domain.replace(/^\./, '');
      if (CHROME.siteOf(d) !== 'google.com') continue;
      await ses.cookies.remove(`http${c.secure ? 's' : ''}://${d}${c.path || '/'}`, c.name).catch(() => {});
    }
  }

  // Agents can work with the mail: its Gmail connection, in every workspace. Off, it goes from
  // Connections; what was learned about it (its memo) is kept for when it's on again.
  const gmail = () => conns.list().find((c) => c.kind === 'web' && !c.partition && (c.hosts || []).includes(hostOf(G.mail)));
  // ws: only that workspace, a new one.
  function mail(ws) {
    const a = me();
    if (!a) return;
    if (!settings.get('emailMail')) return unmail(a);
    let c = gmail();
    if (ws) { if (c && !(c.ws || []).includes(ws)) { c.ws = (c.ws || []).concat(ws); conns.save(); } return; }
    if (!c) {
      const had = settings.get('emailHad'), same = had && had.address === a.address && !conns.get(had.id);
      if (same) conns.unearth(had.id);
      c = conns.add({ kind: 'web', id: same ? had.id : 'gmail', name: same ? had.name : 'Gmail', url: `${G.mail}/mail/u/${encodeURIComponent(a.address)}/`, usedFor: same && had.usedFor ? had.usedFor : `The user's mail (${a.address})` });
      if (o.icon) o.icon(c);
    }
    c.ws = o.wsIds();
    conns.setState(c.id, { state: 'ok', note: 'Signed in' });
    conns.save();
  }
  function unmail(a) {
    const c = gmail();
    if (!c) return;
    settings.set('emailHad', { id: c.id, name: c.name, usedFor: c.usedFor || '', address: a ? a.address : '' });
    taking = true;
    try { o.remove(c.id); } finally { taking = false; }
  }
  let taking = false;
  // The user removed it in Connections: the same as switching it off.
  function gone(c) { const g = gmail(); if (!taking && me() && g && c && g.id === c.id) { settings.set('emailHad', { id: c.id, name: c.name, usedFor: c.usedFor || '', address: me().address }); settings.set('emailMail', false); } }

  /* Confirming a sign-up: only the service's own new message is opened. */
  const began = new Map(), used = new Set(); // connection id → when its sign-up began; messages already used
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
  function begin(conn) { began.set(conn.id, Date.now()); }
  // While it signs up, a password box on the page is the form's own, not a sign-in to ask the user for.
  const signingUp = (id) => Date.now() - (began.get(id) || 0) < 60 * 60000;
  // The newest message from the service since its sign-up began, and what's in it to confirm with.
  async function find(conn, ms) {
    const since = (began.get(conn.id) || Date.now() - 10 * 60000) - 60000, service = serviceOf(conn);
    let odd = ''; // a message that had nothing to confirm with
    for (const until = Date.now() + ms; ;) {
      const l = (await feed()).map((x) => Object.assign(x, { is: isFrom(x, service) })).filter((x) => x.is && x.at >= since && !used.has(x.id)).sort((a, b) => b.at - a.at);
      for (const x of l) {
        const c = confirmOf(Object.assign({}, x, await openMessage(x.id) || { text: x.summary }), service);
        used.add(x.id);
        if (c) return Object.assign(c, { id: x.id });
        odd = x.title;
      }
      if (Date.now() >= until) return odd ? { odd } : null;
      await sleep(4000);
    }
  }
  return { view, me, start, renew, choose, cancel, signOut, mail, gone, begin, signingUp, end: (id) => began.delete(id), find, unuse: (id) => used.delete(id), again: () => browser && openIn(!!settings.get('emailWas')), gmail };
}

module.exports = { makeEmail, accountOf, feedOf, isFrom, serviceOf, confirmOf };

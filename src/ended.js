'use strict';
// Has a website's sign-in ended while an agent works? (sessionGone, src/pylon.js, asks, and shows the sign-in.)
// One refusal says little: a 401 or 403 is also what a page this account may not see answers. So what worked before
// is asked again: refused now too, the sign-in is over. Only Pylon looks; an agent gets none of it.

// A page or a box over it that says so in words, with no box for a password: “Your session has expired. Sign in again”.
const WORDS = String.raw`your (\w+ )?(session|sign-?in|log-?in) (has |have |is |was )?(now )?(expired|timed out|ended)|session (has )?(expired|timed out)|(signed|logged) you out|you(.ve| have| were|.re)? (been )?(automatically )?(signed|logged) out|(sign|log) (back )?in again`;
const SAYS = `(() => {
  const W = new RegExp(${JSON.stringify(WORDS)}, 'i');
  const shown = (e) => { const r = e.getBoundingClientRect(), s = getComputedStyle(e); return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none'; };
  const label = (e) => String(e.innerText || e.value || e.getAttribute('aria-label') || '').replace(/\\s+/g, ' ').trim();
  const press = (o) => [...o.querySelectorAll('a, button, input[type=submit], [role=button]')];
  const door = (o) => press(o).some((e) => shown(e) && !e.closest('nav, header') && /^(sign|log) ?(back )?in( again| (to|with) .{2,30})?$/i.test(label(e)));
  // Said to who reads it, not about it: a help page has “If you see ‘Your session has expired’ …”.
  const tells = (t) => t.split(/\\n|[.!?](?=\\s)/).some((s) => { const m = W.exec(s); return m && s.length < 200 && !/\\b(if|when|whenever|why|how|what|says?|see|seeing|message|error)\\b|["“‘«]\\s*$/i.test(s.slice(0, m.index)); });
  const says = (o) => { const t = String(o.innerText || '').trim(); return t.length < 1500 && tells(t) && door(o); };
  if ([...document.querySelectorAll('dialog[open], [role=dialog], [role=alertdialog], [aria-modal=true]')].some((e) => shown(e) && says(e))) return true;
  return !!document.body && !press(document).some((e) => /^(sign|log) ?(out|off)$/i.test(label(e))) && says(document.body);
})()`;
// A page that asks who you are, without a password yet (a company's own sign-in, on another site).
const ASKS_WHO = `(() => {
  const shown = (e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
  const label = (e) => String(e.innerText || e.value || '').replace(/\\s+/g, ' ').trim();
  return String((document.body && document.body.innerText) || '').trim().length < 1500
    && [...document.querySelectorAll('input')].some((e) => shown(e) && (e.type === 'email' || /username|email/.test(e.autocomplete) || /^(e-?mail|user(name)?|identifier|login(fmt)?)$/i.test(e.name)))
    && [...document.querySelectorAll('button, input[type=submit], [role=button]')].some((e) => shown(e) && /^(next|continue|(sign|log) ?in)$/i.test(label(e)));
})()`;

// o: signInUrl(url), sameSite(a, b)
function makeEnded(o) {
  const good = new Map(); // connection id → [{ url, headers }], calls that only read and were answered, the latest first
  const fine = new Map(); // connection id → { a refused call: when it turned out to be about that call alone }
  const said = new RegExp(WORDS, 'i'), signIn = /session|expired|unauthenticated|not authenticated|(sign|log)(ged|ed)?[ -]?in\b/i;
  const READS = /^(GET|HEAD|OPTIONS)$/i;
  // An address made for one call: asked again it's refused, signed in or not.
  const ONCE = /[?&](ticket|token|t|nonce|sig|signature|code|key|expires|once|x-amz-[a-z-]+)=/i;
  const OWN = /^(cookie|host|content-length|connection|origin|referer|user-agent|accept-encoding|sec-|:|range|if-)/i; // (the browser's to say)
  const pathOf = (url) => { try { const u = new URL(url); return u.origin + u.pathname; } catch (e) { return String(url); } };

  // What an answer says about the sign-in. 'out': it was turned away for want of one. 'maybe': it may have been.
  // '': nothing. r: { status, url: where it ended up, type, text: its beginning, error }
  // Sent on to the sign-in, a call that changes something may have been done first (“sign out everywhere”, a new
  // password): only a refusal in its own answer says it wasn't.
  function judge(asked, r, method) {
    const v = verdict(asked, r);
    return v === 'out' && !READS.test(method || 'GET') && r.url && pathOf(r.url) !== pathOf(asked) ? 'maybe' : v;
  }
  function verdict(asked, r) {
    if (o.signInUrl(asked)) return ''; // (the sign-in page itself was asked for)
    if (r.error || !r.status) return 'maybe'; // sent on to another site's sign-in, a call can't follow: the page only hears that it failed
    if (r.status === 401) return 'out';
    const text = String(r.text || '').slice(0, 4000);
    if (r.status === 403) return signIn.test(text) ? 'out' : '';
    if (r.url && r.url !== asked && o.signInUrl(r.url)) return 'out';
    if (/html/.test(r.type || '') && r.url && pathOf(r.url) !== pathOf(asked) && (/<input[^>]+type=["']?password/i.test(text) || said.test(text.replace(/<[^>]+>/g, ' ')))) return 'out';
    return '';
  }
  // headers: those it went with; kept by Pylon only, as the page's own are.
  function worked(id, url, headers) {
    if (ONCE.test(url)) return;
    const l = (good.get(id) || []).filter((x) => pathOf(x.url) !== pathOf(url));
    l.unshift({ url, headers: headers || {} });
    good.set(id, l.slice(0, 20));
  }
  // The page's own calls since: what worked is kept, and → those that were refused (their status says so).
  // sure: it wasn't done (as judge).
  function fromPage(conn, tab, since) {
    const out = [];
    // (answered, by its status: one whose text the page never reads isn't “done” for a long time)
    for (const x of tab.reqs.values()) {
      if (x.kept || !(x.done || x.status) || x.time < since || !/^(fetch|xhr)$/i.test(x.type || '') || !o.sameSite(x.from || x.url, conn.url)) continue;
      const sent = x.from && x.from !== x.url; // sent on to another address
      if (x.failed ? !/ABORTED/.test(x.failed) : [401, 403].includes(x.status) || (sent && (o.signInUrl(x.url) || /html/.test(x.mime)))) out.push({ method: x.how || x.method, url: x.from || x.url, sure: READS.test(x.how || x.method) || (!sent && [401, 403].includes(x.status)) });
      else if (x.method === 'GET' && x.status === 200 && !sent && /json/.test(x.mime)) worked(conn.id, x.url, Object.fromEntries(Object.entries(x.headers || {}).filter(([k]) => !OWN.test(k))));
    }
    return out;
  }
  // Turned out before to be about that call alone: not looked into again for a while (a page may make it all day).
  const known = (id, call) => Date.now() - ((fine.get(id) || {})[`${call.method} ${pathOf(call.url)}`] || 0) < 10 * 60000;
  const alone = (id, call) => fine.set(id, Object.assign(fine.get(id) || {}, { [`${call.method} ${pathOf(call.url)}`]: Date.now() }));

  // Is it over? ask(url, headers, own) makes a call from the signed-in page → { status, url, type, text, error }, or null (it
  // didn't get through); own: with those headers and no others.
  // → 'out': the page it's all behind says so. 'in'. 'maybe': something refused that worked before, which a call may have
  // reasons of its own for; or nothing is known yet that worked. 'refused': several, however they're asked, and none that works.
  async function look(conn, home, ask) {
    const r = home ? await ask(home, {}) : null, v = r ? judge(home, r) : '';
    if (v === 'out') return 'out';
    let bad = 0, fine = 0;
    for (const g of (good.get(conn.id) || []).slice(0, 3)) {
      const a = await ask(g.url, g.headers, true);
      if (!a) continue;
      if (!judge(g.url, a)) { fine++; continue; }
      const b = await ask(g.url, {}); // (its token may have been changed for a new one since)
      if (b && !judge(g.url, b)) fine++; else bad++;
    }
    return bad > 1 && !fine ? 'refused' : bad || v || !fine ? 'maybe' : 'in';
  }
  const before = (id, url) => (good.get(id) || []).some((x) => pathOf(x.url) === pathOf(url));
  return { judge, worked, fromPage, known, alone, before, look, forget: (id) => { good.delete(id); fine.delete(id); } };
}
module.exports = { makeEnded, SAYS, ASKS_WHO };

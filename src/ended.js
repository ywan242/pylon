'use strict';
// Has a website's sign-in ended while an agent works? (sessionGone, src/pylon.js, asks, and shows the sign-in.)
// One refusal says little: a 401 or 403 is also what a page this account may not see answers. So what worked before
// is asked again: refused now too, the sign-in is over. Only Pylon looks; an agent gets none of it.

// o: sameSite(a, b)
function makeEnded(o) {
  const good = new Map(); // connection id → [{ url, headers }], calls that only read and were answered, the latest first
  const fine = new Map(); // connection id → { a refused call: when it turned out to be about that call alone }
  const shut = new Map(); // connection id → those of good that were refused at the last look
  const signIn = /session|expired|unauthenticated|not authenticated|(sign|log)(ged|ed)?[ -]?in\b/i;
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
    if (r.error || !r.status) return 'maybe'; // sent on to another site's sign-in, a call can't follow: the page only hears that it failed
    if (r.status === 401) return 'out';
    const text = String(r.text || '').slice(0, 4000);
    if (r.status === 403) return signIn.test(text) ? 'out' : '';
    if (/html/.test(r.type || '') && r.url && pathOf(r.url) !== pathOf(asked) && /<input[^>]+type=["']?password/i.test(text)) return 'out';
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
      if (x.failed ? !/ABORTED/.test(x.failed) : [401, 403].includes(x.status) || (sent && /html/.test(x.mime))) out.push({ no: [401, 403].includes(x.status), method: x.how || x.method, url: x.from || x.url, sure: READS.test(x.how || x.method) || (!sent && [401, 403].includes(x.status)) });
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
    const bad = [];
    let fine = 0;
    for (const g of (good.get(conn.id) || []).slice(0, 3)) {
      const a = await answered(g, ask);
      if (a) fine++; else if (a === false) bad.push(g);
    }
    shut.set(conn.id, bad);
    if (v === 'out') return 'out';
    return bad.length > 1 && !fine ? 'refused' : bad.length || v || !fine ? 'maybe' : 'in';
  }
  // A call that worked before: does it now? null: it didn't get through.
  async function answered(g, ask) {
    const a = await ask(g.url, g.headers, true);
    if (!a || !judge(g.url, a)) return a && true;
    const b = await ask(g.url, {}); // (its token may have been changed for a new one since)
    return !!b && !judge(g.url, b);
  }
  // Is one that was refused at the last look answered now? They're in again.
  async function back(conn, ask) {
    for (const g of shut.get(conn.id) || []) if (await answered(g, ask)) return true;
    return false;
  }
  return { judge, worked, fromPage, known, alone, look, back, forget: (id) => { good.delete(id); shut.delete(id); fine.delete(id); } };
}
module.exports = { makeEnded };

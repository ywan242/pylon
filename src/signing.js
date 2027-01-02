'use strict';
// Addresses while the user signs in on a page in Pylon: the same page, the same site, and a site's own “no”. Whether a page is one to
// sign in at isn't told by these (src/signed-out.js).
const siteOf = (url) => { try { return require('./chrome').siteOf(new URL(url).hostname); } catch (e) { return ''; } };
const way = (u) => u.host + u.pathname.replace(/\/+$/, '') + (/^#!?\//.test(u.hash) ? u.hash.replace(/\?.*|\/+$/g, '') : ''); // (an app's own addresses can come after the #)
const samePage = (a, b) => { try { return way(new URL(a)) === way(new URL(b)); } catch (e) { return false; } };
// At the page asked for, with all that was asked after its “?” (/item?id=7 isn't /item?id=5).
const isAt = (now, asked) => samePage(now, asked) && [...new URL(asked).searchParams].every(([k, v]) => new URL(now).searchParams.getAll(k).includes(v));
// Where a front page's “Log in” leads: a link, shown. '' when it has none, or a way to sign out.
const DOOR = String.raw`(() => {
  const shown = (e) => { const r = e.getBoundingClientRect(), s = getComputedStyle(e); return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none'; };
  const label = (e) => String(e.innerText || e.getAttribute('aria-label') || '').replace(/\s+/g, ' ').trim();
  if ([...document.querySelectorAll('a, button, [role=button], [role=menuitem]')].some((e) => /^(sign|log) ?(out|off)$/i.test(label(e) || e.textContent.trim()))) return '';
  const a = [...document.querySelectorAll('a[href^="http"], a[href^="/"]')].find((e) => shown(e) && /^(sign|log) ?in$/i.test(label(e)));
  return a ? a.href : '';
})()`;
const doorOf = (tab) => Promise.race([tab.evalIsolated(DOOR, 'pylon-signin').catch(() => ''), new Promise((r) => setTimeout(r, 4000, ''))]);
// Google's page that says no to a browser → 'Google', or ''. (/signin/rejected; an app's sign-in: disallowed_useragent.)
function refusedBy(url) {
  let u;
  try { u = new URL(url); } catch (e) { return ''; }
  if (u.hostname !== 'accounts.google.com') return '';
  if (/\/signin\/(rejected|deniedsigninrejected)\b/.test(u.pathname)) return 'Google';
  if (!/\/oauth\/error/.test(u.pathname)) return '';
  let why = u.searchParams.get('authError') || '';
  try { why += Buffer.from(why, 'base64').toString('latin1'); } catch (e) { /* as it is */ }
  return /disallowed_useragent/.test(why) ? 'Google' : '';
}
module.exports = { samePage, isAt, doorOf, refusedBy, siteOf };

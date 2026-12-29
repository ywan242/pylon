'use strict';
// While the user signs in on a page in Pylon (waitForSignIn, src/pylon.js): is this page still a step of it, and
// has the site turned Pylon away? Only Pylon looks, never an agent.
const siteOf = (url) => { try { return require('./chrome').siteOf(new URL(url).hostname); } catch (e) { return ''; } };

// An address that is a step between: a code, a consent, an account to choose, a sign-up.
const STEP = /[/._-](mfa|2fa|two-?factor|two-?step|otp|totp|verify|verification|challenge|checkpoint|confirm-?(?:email|identity|login)|check-?(?:email|inbox)|magic-?link|oauth2?|authorize|consent|saml2?|sign-?up|register|registration|create-?account|forgot-?password|reset-?password|select-?account)([/._?#-]|$)/i;
const stepUrl = (url) => { try { const u = new URL(url); return STEP.test(u.pathname) || STEP.test(u.hash); } catch (e) { return false; } };

// What the page shows. 'in': a way to sign out. 'step': something of signing in, or nothing much yet. '': can't tell.
const LOOK = String.raw`(() => {
  const shown = (e) => { const r = e.getBoundingClientRect(), s = getComputedStyle(e); return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none'; };
  const label = (e) => String(e.innerText || e.textContent || e.value || e.getAttribute('aria-label') || e.title || '').replace(/\s+/g, ' ').trim();
  const pressed = [...document.querySelectorAll('a, button, input[type=submit], [role=button], [role=menuitem]')], text = String((document.body && document.body.innerText) || '').trim();
  const WORDS = /two-(factor|step)|2-step|verification code|authenticator app|(verify|confirm) (that )?(it.?s|your identity|your e-?mail)|check your (e-?mail|inbox|phone)|we.{0,8} sent (you )?(an? )?(e-?mail|code|link|text)|(choose|pick|select) an account|(trust|remember) this (device|browser)|stay signed in|is requesting (access|permission)|wants (access|to access)|just a moment|verify(ing)? you are human/i;
  const out = pressed.some((e) => /^(sign|log) ?(out|off)$/i.test(label(e)));
  if (text.length < 3000 && WORDS.test(text)) return 'step'; // (also with a way to sign out: “Check your phone”)
  if ([...document.querySelectorAll('input')].some((e) => shown(e) && /one-time-code/.test(e.autocomplete))) return 'step';
  if (out) return 'in';
  if (text.length < 40) return 'step';
  if ([...document.querySelectorAll('input')].some((e) => shown(e) && (e.type === 'password' || /username|webauthn/.test(e.autocomplete)))) return 'step';
  if (pressed.some((e) => shown(e) && /^((sign|log) ?(in|up)|create (an |your )?account|(continue|sign ?in|log ?in|sign ?up) (with|using) .{2,20})$/i.test(label(e)))) return 'step';
  return '';
})()`;
const way = (u) => u.host + u.pathname.replace(/\/+$/, '') + (/^#!?\//.test(u.hash) ? u.hash.replace(/\?.*|\/+$/g, '') : ''); // (an app's own addresses can come after the #)
const samePage = (a, b) => { try { return way(new URL(a)) === way(new URL(b)); } catch (e) { return false; } };
// Whether an address is at this one's site. A customer's own (acme.zendesk.com): only at that very one.
const hostOf = (u) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch (e) { return ''; } };
const isAt = (url, base) => (require('./key-site').isOwn(base) ? hostOf(url) === hostOf(base) : siteOf(url) === siteOf(base));
// A service other sites sign in through: its pages say nothing of whether they're in at the site.
const SERVICE = /(^|\.)((accounts|myaccount)\.google|accounts\.youtube|(login|account)\.(live|microsoft)|(appleid|account|idmsa)\.apple|microsoftonline|b2clogin|ciamlogin|okta|oktapreview|okta-emea|auth0|onelogin|pingidentity|pingone|duosecurity|amazoncognito|jumpcloud|workos|stytch|descope|frontegg|kinde|clerk)\.com$|\.(accounts\.dev|authkit\.app|microsoftonline\.us|pingone\.eu)$/;
const isService = (url) => SERVICE.test(hostOf(url));
// led: { sites, front }, where the site's own addresses lead by themselves on another domain (twitter.com → x.com), as
// src/really-in.js saw it in this wait; front: where its front page does. That domain counts as the site's too, but not its front page, which opens for anyone.
function ledTo(led, url) {
  if (!led || !led.sites.some((x) => isAt(url, x)) || samePage(url, led.front)) return false;
  const u = new URL(url);
  return !/^\/([a-z]{2}(-[a-z]{2})?\/?)?$/i.test(u.pathname) || /^#!?\/./.test(u.hash);
}
// → 'step', 'in' or '' (can't tell). home: the connection's own address. asked: the page an agent
// asked for, back: they've been away from it. One whose address reads as a step (/signup/app) is none once they're back
// at it, or with a way to sign out; before, it can be a sign-up's own next step.
async function at(tab, home, asked, back, led) {
  const own = asked && samePage(tab.wc.getURL(), asked);
  const wc = tab.wc, url = wc.getURL();
  if ((wc.isLoadingMainFrame() && !tab.domReady) || !/^https?:/.test(url) || (stepUrl(url) && !own)) return 'step';
  const other = !!home && siteOf(home) !== siteOf(url);
  if (other && isService(url)) return 'step'; // (it can have a way to sign out: of the service. A firm's apps there: src/really-in.js tells)
  if (tab.mgr.all().some((x) => x.opener === tab && !x.wc.isDestroyed() && x.born >= (tab.signingAt || 0))) return 'step'; // a window it opened meanwhile (“Continue with Google”)
  let timer;
  const says = await Promise.race([tab.evalIsolated(LOOK, 'pylon-signin').catch(() => 'step'), new Promise((r) => { timer = setTimeout(r, 4000, 'step'); })]);
  clearTimeout(timer);
  if (stepUrl(url) && !back && says !== 'in') return 'step';
  return says || (other && !ledTo(led, url) ? 'step' : ''); // (another site's page: where they sign in for this one)
}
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
module.exports = { at, samePage, isAt, isService, doorOf, refusedBy, stepUrl, siteOf, LOOK };

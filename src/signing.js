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
// → 'step', 'in' or '' (can't tell). home: the connection's own address.
async function at(tab, home) {
  const wc = tab.wc, url = wc.getURL();
  if ((wc.isLoadingMainFrame() && !tab.domReady) || !/^https?:/.test(url) || stepUrl(url)) return 'step';
  if (tab.mgr.all().some((x) => x.opener === tab && !x.wc.isDestroyed() && x.born >= (tab.signingAt || 0))) return 'step'; // a window it opened meanwhile (“Continue with Google”)
  let timer;
  const says = await Promise.race([tab.evalIsolated(LOOK, 'pylon-signin').catch(() => 'step'), new Promise((r) => { timer = setTimeout(r, 4000, 'step'); })]);
  clearTimeout(timer);
  return says || (home && siteOf(home) !== siteOf(url) ? 'step' : ''); // (another site's page: where they sign in for this one)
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
module.exports = { at, doorOf, refusedBy, stepUrl, siteOf, LOOK };

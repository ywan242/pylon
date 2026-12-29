'use strict';
// An API added without its key: the website where that key is made, told from the API's address, so that its
// sign-in page is there for the user in seconds. (The agent found the same site in 15 to 20 s.) What can't be
// told surely is left to the agent, which looks further.
const SV = require('./services');

const LINK = /<a\b[^>]*?\bhref\s*=\s*["']([^"']+)["'][^>]*>([\s\S]{0,600}?)<\/a>/gi;
// Where a front page's “Log in” leads, or ''.
function doorIn(html, url) {
  for (const m of String(html).matchAll(LINK)) {
    if (!/^(sign|log) ?in$/i.test(m[2].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim())) continue;
    try { const to = new URL(m[1].replace(/&amp;/g, '&'), url); return /^https?:$/.test(to.protocol) ? to.href : ''; } catch (e) { return ''; }
  }
  return '';
}
// Labels before the domain that say “an API”, maybe where or which: api., api-eu., eu.api., api.sandbox.
const API = /^(api|apis|rest|graphql)\d*(-[a-z0-9-]+)?$/, WHERE = /^(www|v\d+|(eu|us|uk|au|ca|ap|sa|me|in|jp|de)(-[a-z]+)*-?\d*|global|sandbox|test|live|prod|production)$/;
// api.acme.com → https://acme.com/. acme.zendesk.com → itself: a customer's own, and zendesk.com would ask for that address again. '' when the address doesn't say whose it is (a number), or is on a domain only
// for APIs (amazonaws.com: amazon.com's sign-in is the shop's).
function frontOf(baseUrl) {
  let u;
  try { u = new URL(baseUrl); } catch (e) { return ''; }
  const site = SV.siteOf(baseUrl);
  if (!site || (u.hostname !== site && !u.hostname.endsWith('.' + site))) return '';
  const rest = u.hostname.slice(0, -site.length - 1).split('.').filter(Boolean);
  const shared = rest.every((l) => API.test(l) || WHERE.test(l)) && (rest.some((l) => API.test(l)) || rest.join() === 'www' || !rest.length);
  return `${u.protocol}//${shared ? site : u.hostname}${u.port ? ':' + u.port : ''}/`;
}
// Whether that is a customer's own address, on a domain others have theirs on too.
const isOwn = (front) => !!front && new URL(front).hostname !== SV.siteOf(front);
// Its front page, when that is the service's own and offers to log in → its address, or ''.
async function find(baseUrl, { fetch, agent }) {
  const front = frontOf(baseUrl);
  if (!front) return '';
  try {
    const r = await fetch(front, { headers: { accept: 'text/html', ...(agent ? { 'user-agent': agent } : {}) }, signal: AbortSignal.timeout(6000) });
    if (!r.ok || !/html/i.test(r.headers.get('content-type') || '') || SV.siteOf(r.url) !== SV.siteOf(baseUrl)) return ''; // (sent on to another company's)
    const door = doorIn(await r.text(), r.url);
    const host = (x) => new URL(x).hostname;
    if (isOwn(front) && (host(r.url) !== host(front) || (door && host(door) !== host(front)))) return ''; // (sent on to the company's page for everyone)
    return door && SV.siteOf(door) === SV.siteOf(baseUrl) ? front : '';
  } catch (e) { return ''; }
}
// Whether a key's title is about this service (“github.com token”, “GitHub, for deploys”): a key keeps no address.
const names = (title, site) => String(title || '').toLowerCase().split(/[^a-z0-9.-]+/).some((w) => w === site || w.endsWith('.' + site) || w === site.split('.')[0]);
module.exports = { isOwn, names, find, frontOf, doorIn };

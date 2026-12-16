'use strict';
// A service: a website and its APIs, kept together. The sidebar groups them under one row, and
// pyl list puts the API first, so an agent uses it and the website only for what it can't do.
// Members share a site: api.github.com and github.com are both github.com. Some companies keep
// their APIs on a domain of their own (amazonaws.com is amazon.com's).
const API_SITES = { 'amazonaws.com': 'amazon.com', 'googleapis.com': 'google.com', 'azure.com': 'microsoft.com', 'windows.net': 'microsoft.com',
  'supabase.co': 'supabase.com', 'myshopify.com': 'shopify.com', 'atlassian.net': 'atlassian.com', 'force.com': 'salesforce.com' };
const NAMES = { 'amazon.com': 'AWS', 'github.com': 'GitHub', 'gitlab.com': 'GitLab', 'google.com': 'Google', 'microsoft.com': 'Microsoft', 'runpod.io': 'RunPod',
  'openai.com': 'OpenAI', 'paypal.com': 'PayPal', 'hubspot.com': 'HubSpot', 'linkedin.com': 'LinkedIn', 'youtube.com': 'YouTube', 'digitalocean.com': 'DigitalOcean' };

const hostOf = (u) => { try { return new URL(u).hostname.toLowerCase(); } catch (e) { return ''; } };
// A web address's site: api.github.com → github.com, s3.us-east-1.amazonaws.com → amazon.com.
// '' for an address by number or a bare name (localhost).
function siteOf(url) {
  const h = hostOf(url);
  if (!h || /^[\d.]+$|^\[|^[^.]+$/.test(h)) return '';
  const p = h.split('.');
  const site = p.slice(p.length > 2 && /^(co|com|org|net|gov|ac)$/.test(p[p.length - 2]) ? -3 : -2).join('.');
  return API_SITES[site] || site;
}
// An API added for a website (its setup, or --of) is that website's, whatever its address.
function serviceOf(c, all) {
  const w = c.kind === 'api' && c.of && all ? all.find((x) => x.id === c.of && x.kind === 'web') : null;
  return w ? siteOf(w.url) : c.kind === 'api' ? siteOf(c.baseUrl) : c.kind === 'web' ? siteOf(c.url) : '';
}
const defaultName = (site) => NAMES[site] || site.charAt(0).toUpperCase() + site.split('.')[0].slice(1);

// The services among these connections: site → { site, name, members }, APIs first. Only a site
// with an API and at least one more connection is one; the rest stay as they are.
function services(list, names) {
  const by = new Map();
  for (const c of list) { const s = serviceOf(c, list); if (s) { if (!by.has(s)) by.set(s, []); by.get(s).push(c); } }
  const out = new Map();
  for (const [site, m] of by) {
    if (m.length < 2 || !m.some((c) => c.kind === 'api')) continue;
    out.set(site, { site, name: (names && names[site]) || defaultName(site), members: m.filter((c) => c.kind === 'api').concat(m.filter((c) => c.kind !== 'api')) });
  }
  return out;
}

module.exports = { siteOf, serviceOf, services, defaultName };

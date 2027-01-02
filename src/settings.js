'use strict';
// The browser's settings, and the sites you visit most (for the start page). Plain JSON files in
// the browser's data folder.
const EventEmitter = require('events');
const KEEP = require('./keep');
const { linkBare } = require('./link');
const { place } = require('./account');
const path = require('path');

const DEFAULTS = {
  theme: 'light',         // system | light | dark
  uiText: 'default',      // small | default | large
  pageZoom: 100,          // default zoom for web pages, in percent
  pylonProject: '',       // the project whose agents change Pylon itself: here, where no agent writes
  sharedWs: '',           // the workspace others' projects go into (src/visit-place.js), by its id
  assistantMade: false,   // Assistant, the agent Pylon comes with, was made (once: the user may archive it)
  welcomed: false,        // Welcome was done (an AI connected, Start pressed): it never shows again
  tabsAt: 'top',          // top (a tab strip) | left (the tab column)
  tabs: 'names',          // names | icons: the tab column
  newTab: 'start',        // start | blank
  search: 'google',
  restoreTabs: true,
  agent: 'claude',        // which agent answers your requests: claude | codex | antigravity
  models: { claude: '', codex: '', antigravity: '' },
  efforts: { claude: '', codex: '', antigravity: '' }, // empty: the agent's own default
  // The helpers' model. Settings › AI sets both at once; two that differed before stay so until one is picked there.
  crewModel: '',          // crew members (pyl crew): empty: Sonnet; 'task': the task's own
  subagentModel: '',      // a Claude Code task's subagents: the same
  // How long an agent waits for you (minutes, 0 = no limit).
  gate: { wait: 30 },
  vaultOffer: true,       // offer to save what you type into forms
  sheetsAdded: false,     // Sheets was added once (it's how spreadsheets open)
  vaultNever: [],         // sites never to offer on
  memoryAgents: true,     // agents may add to memory
  suggest: 'google',
  searchSince1118: true,  // marks settings that already have Google as the default
  awakeSince1220: true,   // marks settings that already have Keep awake on by default
  loginAsked: false,      // Pylon added itself to what opens at login (once: from then on it's as macOS has it)
  closedOnce: false,      // the window was closed before: Pylon said that it goes on
  keepAwake: true,        // this Mac stays awake while plugged in, so agents keep working (the screen still sleeps)
  email: null,             // the user's email, signed in to once (src/email.js): { name, address, at }
  emailConfirm: true,      // Pylon opens the emails that confirm a sign-up
  emailMail: true,         // agents work with the mail (its Gmail connection)
  emailWas: '',            // the one last signed out of: signing in again asks which
  emailConn: '',           // the Gmail connection Pylon made for it (its id)
  emailHalf: false,        // Google's sign-in is here, and no account chosen yet
  signUps: {},             // the sign-ups agents began: connection → { at, as, other, pw, used, done } (src/email.js)
  emailShut: [],           // the addresses signed out of while Google stays signed in: closed to agents until chosen again
  emailOwn: {},            // then: connection id → the address each Gmail connection of their own is for
  emailThen: '',           // Google's sign-in as it was at that sign-out, as a fingerprint
  emailKept: false,        // signed out of, with Google still signed in for the user's own connections: their mail stays closed to agents
  emailHad: null,          // its Gmail connection while the switch is off: { id, name, usedFor, address }
  yourName: '',           // what people you share with see; empty: your Mac's user name
  panelHidden: false,      // the side panel hidden (its button at the top, or ⌘\)
  appsOpened: {},          // when you last opened each app made or got: { '<workspace>/<app>': time }; 0: got, not opened yet
  appStores: {},           // which workspace's app of a name keeps what its page saves in the store all pages share: { '<app>': '<workspace>' }, or what's known of it while a workspace can't be read (src/app-stores.js)
  svcOpen: {},             // the sidebar's services (a website and its APIs) open: { 'github.com': true }
  svcNames: {},            // services the user renamed: { 'amazon.com': 'AWS' }
  services: { identity: '', payment: '', cloud: '' }, // the Pylon account's three services, by address (src/account.js): without identity nothing of it shows, without all three no cloud; pyl pylon service sets them
  shareRelay: '',         // another relay than Pylon's own (relay/server.js); empty: Pylon's
  signInWith: 'auto',      // auto and pylon: on the page in Pylon; chrome: in Chrome, when it's there
  chromeSites: [],         // not used any more
  imageWith: 'auto',       // what makes pictures (src/images.js): auto | openai (through Codex) | nanobanana (through Antigravity)
};

// suggest: an OpenSearch suggestions address, answering ["query", ["suggestion", …]].
const SEARCH = {
  duckduckgo: { name: 'DuckDuckGo', url: 'https://duckduckgo.com/?q=%s', suggest: 'https://duckduckgo.com/ac/?type=list&q=%s' },
  google: { name: 'Google', url: 'https://www.google.com/search?q=%s', suggest: 'https://suggestqueries.google.com/complete/search?client=firefox&q=%s' },
  bing: { name: 'Bing', url: 'https://www.bing.com/search?q=%s', suggest: 'https://api.bing.com/osjson.aspx?query=%s' },
  brave: { name: 'Brave', url: 'https://search.brave.com/search?q=%s', suggest: 'https://search.brave.com/api/suggest?q=%s' },
  kagi: { name: 'Kagi', url: 'https://kagi.com/search?q=%s', suggest: '' },
};

// What each setting may be set to, so a page can't write anything else.
const ALLOWED = {
  theme: ['system', 'light', 'dark'], uiText: ['small', 'default', 'large'], tabs: ['names', 'icons'],
  newTab: ['start', 'blank'], search: Object.keys(SEARCH), agent: ['claude', 'codex', 'antigravity'], suggest: ['google', 'engine', 'off'], tabsAt: ['top', 'left'],
  signInWith: ['auto', 'chrome', 'pylon'], imageWith: ['auto', 'openai', 'nanobanana'],
};

class Settings extends EventEmitter {
  constructor(dir) {
    super();
    this.file = path.join(dir, 'settings.json');
    this.visitsFile = path.join(dir, 'visits.json');
    this.pagesFile = path.join(dir, 'history.json');
    const saved = KEEP.readJson(this.file, {}, KEEP.isMap);
    this.v = Object.assign({}, DEFAULTS, saved);
    this.v.models = Object.assign({}, DEFAULTS.models, saved.models || {});
    this.v.efforts = Object.assign({}, DEFAULTS.efforts, saved.efforts || {});
    this.v.gate = { wait: saved.gate && saved.gate.wait !== undefined ? saved.gate.wait : DEFAULTS.gate.wait };
    delete this.v.allow; delete this.v.mode; // what agents ask before: gone (the user, 20 Dec 2026)
    // Google became the default search engine on 18 Nov; settings saved before then move to it.
    if (!saved.searchSince1118) { if (this.v.search === 'duckduckgo') this.v.search = 'google'; this.v.searchSince1118 = true; }
    if (!saved.awakeSince1220) { this.v.keepAwake = true; this.v.awakeSince1220 = true; } // on by default now (20 Dec 2026)
    if (typeof this.v.suggest === 'boolean') this.v.suggest = this.v.suggest ? 'google' : 'off'; // was on or off
    this.visits = KEEP.readJson(this.visitsFile, [], KEEP.isList);
    // Pages, for suggestions as you type an address: one row per address, most recent kept.
    this.pages = KEEP.readJson(this.pagesFile, [], KEEP.isList);
    this.visitTimer = null;
    this.bare = (s) => s; // (what mustn't be kept, out of an address or a title: main.js, a key Pylon made)
  }

  get all() { return JSON.parse(JSON.stringify(this.v)); }
  get(k) { return this.v[k]; }

  // One change at a time, by key; nested keys as "gate.wait" or "models.codex".
  set(key, value) {
    const [a, b] = String(key).split('.');
    if (!(a in DEFAULTS)) throw new Error('No setting ' + key);
    if (b) {
      if (typeof DEFAULTS[a] !== 'object' || Array.isArray(DEFAULTS[a])) throw new Error('No setting ' + key);
      if (a === 'gate' && b !== 'wait') throw new Error('No setting ' + key);
      if (a === 'gate' && b === 'wait') value = Math.max(0, Math.min(1440, Number(value) || 0));
      if (a === 'services') { if (!(b in DEFAULTS.services)) throw new Error('No setting ' + key); const at = place(value); if (value && !at) throw new Error('A service is an https address, or one on this Mac.'); value = at; }
      if (a === 'models') value = String(value || '').trim().slice(0, 80);
      if (a === 'efforts' && !['', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max', 'ultra'].includes(value)) throw new Error('No effort ' + value);
      this.v[a] = Object.assign({}, this.v[a], { [b]: value });
    } else {
      if (ALLOWED[a] && !ALLOWED[a].includes(value)) throw new Error(`${key} can't be ${value}`);
      if (typeof DEFAULTS[a] === 'boolean') value = !!value;
      if (a === 'pageZoom') value = Math.max(50, Math.min(200, Math.round(Number(value) || 100)));
      if (a === 'crewModel' || a === 'subagentModel') value = String(value || '').trim().slice(0, 80);
      if (a === 'yourName') value = String(value || '').replace(/\s+/g, ' ').trim().slice(0, 40);
      if (a === 'shareRelay') { value = String(value || '').trim().replace(/\/+$/, ''); if (value && !/^https?:\/\/[^\s/]+$/.test(value)) throw new Error('A relay is an address like https://relay.example.com'); }
      if (a === 'vaultNever' || a === 'chromeSites') value = Array.from(new Set((value || []).map(String))).slice(0, 500);
      this.v[a] = value;
    }
    KEEP.writeJson(this.file, this.v, { mode: 0o600 });
    this.emit('change', a, this.v[a]);
    return this.all;
  }

  searchUrl(q) { return (SEARCH[this.v.search] || SEARCH.duckduckgo).url.replace('%s', encodeURIComponent(q)); }

  // A visit to a site: one row per host, with the last page seen there.
  visit(url, title) {
    url = this.bare(linkBare(url)); // (a link that connects a Mac: its secret isn't kept)
    if (title) title = this.bare(String(title));
    let u;
    try { u = new URL(url); } catch (e) { return; }
    if (!/^https?:$/.test(u.protocol)) return;
    const host = u.hostname.replace(/^www\./, '');
    let row = this.visits.find((r) => r.host === host);
    if (!row) { row = { host, url, title: '', count: 0, last: 0 }; this.visits.push(row); }
    if (title === undefined) { row.count += 1; row.last = Date.now(); row.url = url; }
    else if (title) row.title = String(title).slice(0, 200);
    if (this.visits.length > 400) { this.visits.sort((x, y) => y.last - x.last); this.visits.length = 300; }
    const key = url.replace(/#.*$/, '');
    let page = this.pages.find((r) => r.url === key);
    if (title === undefined) {
      if (!page) { page = { url: key, title: '', count: 0, last: 0 }; this.pages.push(page); }
      page.count += 1; page.last = Date.now();
    } else if (page && title) page.title = String(title).slice(0, 200);
    if (this.pages.length > 4000) { this.pages.sort((x, y) => y.last - x.last); this.pages.length = 3000; }
    clearTimeout(this.visitTimer);
    this.visitTimer = setTimeout(() => {
      try {
        KEEP.write(this.visitsFile, JSON.stringify(this.visits), { mode: 0o600 });
        KEEP.write(this.pagesFile, JSON.stringify(this.pages), { mode: 0o600 });
      } catch (e) { /* ignore */ }
    }, 1000);
  }

  // A page's icon, kept with it (and its site) so suggestions can show it, as Chrome does.
  favicon(url, fav) {
    if (!/^https?:/.test(String(fav || '')) || String(fav).length > 2000) return;
    const key = String(url || '').replace(/#.*$/, '');
    const page = this.pages.find((r) => r.url === key);
    if (page) page.favicon = fav;
    let host = '';
    try { host = new URL(url).hostname.replace(/^www\./, ''); } catch (e) { return; }
    const row = this.visits.find((r) => r.host === host);
    if (row) row.favicon = fav;
  }
  faviconFor(url) {
    let host = '';
    try { host = new URL(/^[a-z]+:\/\//i.test(url) ? url : 'https://' + url).hostname.replace(/^www\./, ''); } catch (e) { return ''; }
    const row = this.visits.find((r) => r.host === host);
    return (row && row.favicon) || '';
  }

  // Pages you've been to that match what's typed, best first, and the address to complete the
  // field to, if the best one starts with what's typed.
  matchPages(q, n) {
    const low = String(q || '').trim().toLowerCase();
    if (!low) return { pages: [], complete: '' };
    const bare = (u) => u.replace(/^https?:\/\//, '').replace(/^www\./, '');
    const now = Date.now();
    const words = low.split(/\s+/).filter(Boolean);
    const scored = [];
    // Results pages of a search are left out: the search itself is suggested instead.
    const isSearch = (u) => /^https?:\/\/(www\.)?(duckduckgo\.com\/\?|google\.[a-z.]+\/search|bing\.com\/search|search\.brave\.com\/search|kagi\.com\/search)/i.test(u);
    for (const p of this.pages) {
      if (isSearch(p.url)) continue;
      const b = bare(p.url).toLowerCase();
      const host = b.split('/')[0];
      const title = (p.title || '').toLowerCase();
      let score = 0;
      if (host.startsWith(low)) score = 100;
      else if (b.startsWith(low)) score = 90;
      else if (host.split('.').some((part) => part.startsWith(low))) score = 70;
      else if (words.every((w) => title.includes(w) || b.includes(w))) score = title.split(/[^\p{L}\p{M}\p{N}]+/u).some((t) => t.startsWith(words[0])) ? 45 : 25;
      if (!score) continue;
      score += Math.min(30, Math.log2(1 + p.count) * 6) + 20 / (1 + (now - p.last) / 864e5);
      // The front page of a site over its deeper pages, when the site is what's typed.
      if (score >= 100 && /^[^/]+\/?$/.test(b)) score += 15;
      scored.push({ p, score, host, b });
    }
    scored.sort((a, b) => b.score - a.score);
    const pages = scored.slice(0, n || 6).map((x) => ({ url: x.p.url, title: x.p.title, count: x.p.count, last: x.p.last, favicon: x.p.favicon || this.faviconFor(x.p.url) }));
    let complete = '';
    if (!/\s/.test(low)) {
      // Complete to a site you've been to (its host), or to an address that starts with what's typed.
      const site = scored.find((x) => x.host.startsWith(low));
      if (site) complete = site.host;
      else { const page = scored.find((x) => x.b.toLowerCase().startsWith(low)); if (page) complete = page.b.replace(/\/$/, ''); }
    }
    return { pages, complete };
  }
}

module.exports = { Settings, DEFAULTS, SEARCH };

// Several accounts of one site: what's the user's for one connection isn't offered for the other. Each account has a
// cookie store (conns.partitionOf); here, which saved password and which browser window go with it, and, for Google,
// whose apps are many addresses with one sign-in, which account a new connection is in.
'use strict';
const { hostOf, sameSite } = require('./vault');
const { siteOf } = require('./chrome');

// uses(workspace) → connection id → in how many conversations there it was used; email() → { conn, address }: the
// connection of the email in Settings, and its address.
function makeAccounts({ conns, vault, uses = () => new Map(), email = () => null }) {
  const web = () => conns.list().filter((x) => x.kind === 'web');
  const store = (c) => c.partition || '';
  const site = (c) => siteOf(hostOf(c.url));
  const others = (c) => web().filter((x) => x.id !== c.id && site(x) === site(c) && store(x) !== store(c));
  const logins = (host) => vault.load().filter((i) => i.kind === 'login' && i.fields.password && sameSite(host, i.site));

  const isGoogle = (url) => ['google.com', 'gmail.com'].includes(siteOf(hostOf(full(url))));
  // One address of an app, however it's written: gmail.com is mail.google.com.
  const appOf = (url) => { const h = hostOf(full(url)).replace(/^www\./, ''); return /^(gmail\.com|inbox\.google\.com)$/.test(h) ? 'mail.google.com' : h; };
  const full = (url) => (/^[a-z]+:\/\//i.test(url || '') ? url : 'https://' + String(url || '').trim());
  // The Google accounts connected, the first first: a store each, with the connections in it.
  function google() {
    const out = new Map();
    for (const c of web()) if (isGoogle(c.url)) { if (!out.has(store(c))) out.set(store(c), []); out.get(store(c)).push(c); }
    return [...out].map(([at, list]) => ({ store: at, list }));
  }
  const nameOf = (list) => { const e = email(); return list.map((c) => c.name + (e && e.address && e.conn === c.id ? ` (${e.address})` : '')).join(', '); };
  // Those a new connection at this address can be in: not one where that app is connected already. An agent's (may:
  // whether it may use a connection) are those it gets into by one it may use, and never the store of the user's email for their mail (Settings › Email has its switch).
  function open(url, ws, may) {
    const n = uses(ws);
    return google().filter((a) => !a.list.some((c) => appOf(c.url) === appOf(url)) && !(may && !a.store && appOf(url) === 'mail.google.com'))
      .map((a) => { const list = may ? a.list.filter(may) : a.list; return { store: a.store, list, id: (list[0] || {}).id, name: nameOf(list), uses: list.reduce((sum, c) => sum + (n.get(c.id) || 0), 0) }; })
      .filter((a) => a.list.length);
  }
  const most = (l) => l.reduce((a, b) => (b.uses > a.uses ? b : a), l[0]);

  return {
    // The user has another account of this site here.
    several: (c) => c.kind === 'web' && !!c.url && others(c).length > 0,
    // The saved sign-in for a connection at this page. With another account of the site here: only one it, or another
    // connection in its account, was signed in with; whose any other is isn't known.
    loginFor(c, host) {
      const fit = logins(host), its = web().filter((x) => site(x) === site(c) && store(x) === store(c)).map((x) => x.login);
      return fit.find((i) => i.id === c.login) || fit.find((i) => its.includes(i.id)) || (others(c).length ? null : fit[0]) || null;
    },
    // A sign-in on its page worked, with this name: the saved one with that name is its own from now on.
    signedInWith(c, host, username) {
      if (!c || c.kind !== 'web' || !username || siteOf(host) !== site(c)) return; // (accounts.google.com is Gmail's)
      const i = logins(host).find((x) => x.fields.username === username);
      if (i && i.id !== c.login) conns.update(c.id, { login: i.id });
    },
    // For “+”: the accounts to choose from and the one filled in, or null when there's nothing to choose ('' : another account).
    choices(url, ws) {
      if (!isGoogle(url) || google().length < 2) return null;
      const l = open(url, ws);
      return l.length ? { list: l.map((a) => ({ id: a.id, name: a.name })), pick: most(l).id } : null;
    },
    // Where a new connection signs in → { store, name, picked, names }, or null: as for any other site.
    // said: a connection in the account, its address, or “another”; without it, the one used most in this workspace, else the first.
    choose(url, { ws, said, may }) {
      const ask = String(said || '').trim();
      if (!isGoogle(url)) { if (ask && may) throw new Error('--account is for Google’s addresses. Another account of any other site: add it with a --name of its own.'); return null; }
      const l = open(url, ws, may), names = l.map((a) => a.name);
      if (ask) {
        const c = conns.find(ask), e = email();
        const a = l.find((x) => x.name === ask || x.list.some((y) => (c && y.id === c.id) || (e && e.address && e.conn === y.id && e.address.toLowerCase() === ask.toLowerCase())));
        if (a) return { store: a.store, name: a.name, names };
        if (/^(another|new)( account)?$/i.test(ask)) return { store: 'new', name: '', names };
        throw new Error(`No Google account “${ask}” to add this to. ${names.length ? `There ${names.length > 1 ? 'are' : 'is'}: ${names.join('; ')}. Or ` : 'Only '}another: it signs in afresh.`);
      }
      if (google().length < 2) return null;
      if (!l.length) return { store: 'new', name: '', names, picked: true };
      const a = most(l);
      return { store: a.store, name: a.name, names, picked: true };
    },
  };
}
module.exports = { makeAccounts };

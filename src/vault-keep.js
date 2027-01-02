'use strict';
// Putting secrets into the vault for agents, and tying them to connections, without the agent
// ever seeing one: a key or an AWS key file a site offers to download, a secret a page shows once,
// a key file on disk. Every save and every tie asks the user first, with a card. What comes back
// to the agent is names, ids and fingerprints only.
const fs = require('fs');
const MK = require('./made-keys');
const path = require('path');
const SSHKEYS = require('./ssh-keys');
const { siteOf } = require('./services');
const { wsOf } = require('./connections');

// What a downloaded (or given) file holds: an SSH private key, an AWS access key file (the .csv
// the console offers when an access key is made), or something else.
function classify(name, buf) {
  const text = buf.length < 200000 ? buf.toString('utf8') : '';
  if (SSHKEYS.looksLikeKey(text)) return { kind: 'sshkey', text };
  const lines = text.replace(/^﻿/, '').split(/\r?\n/).filter((l) => l.trim());
  if (lines.length >= 2 && /access key id/i.test(lines[0]) && /secret access key/i.test(lines[0])) {
    const head = lines[0].split(',').map((h) => h.trim().toLowerCase());
    const row = lines[1].split(',').map((v) => v.trim());
    const id = row[head.findIndex((h) => /access key id/.test(h))];
    const secret = row[head.findIndex((h) => /secret access key/.test(h))];
    if (id && secret) return { kind: 'awskey', id, secret };
  }
  return { kind: 'file' };
}

function makeKeeper({ vault, conns, approve, sshDir, downloadsDir, checkSsh, onVault }) {
  const KIND_NAME = { sshkey: 'SSH key', login: 'sign-in', token: 'token' };
  // A no, or no answer at all (the card ran out of time): the agent is told which.
  const refused = (r, what) => (r === 'deny'
    ? { out: `The user said no to ${what}.`, code: 2 }
    : { out: `The user didn't answer about ${what} (the card ran out of time). That isn't a no: tell them, and ask whether to try again.`, code: 6 });

  // Which vault kinds a connection can use, and the field of the connection that names it.
  function slotFor(item, c) {
    if (!c) return null;
    if (c.kind === 'ssh') return item.kind === 'sshkey' ? 'keyId' : item.kind === 'login' ? 'passwordId' : null;
    if (c.kind === 'api') {
      const t = (c.auth || {}).type;
      if (item.kind === 'token' && (t === 'bearer' || t === 'header' || (t === 'basic' && !c.secretId))) return 'secretId'; // (basic: see tie)
      if (item.kind === 'login' && (t === 'basic' || t === 'aws' || t === 'client')) return 'secretId';
    }
    return null;
  }
  function cantUse(item, c) {
    if (c.kind === 'web') return `${c.name} is a website: Pylon keeps its session; a sign-in in the vault is filled by the browser when needed, not tied to it.`;
    if (c.kind === 'ssh') return `${c.name} (SSH) uses an SSH key or a username and password, not ${/^[aeiou]/i.test(KIND_NAME[item.kind] || item.kind) ? 'an' : 'a'} ${KIND_NAME[item.kind] || item.kind}.`;
    const t = (c.auth || {}).type;
    return `${c.name} signs in with ${t === 'aws' ? 'an AWS access key (a sign-in: key ID and secret)' : t === 'client' ? 'a client ID and secret (save it --as password --user <client ID>)' : t === 'basic' ? 'a username and password' : t === 'none' ? 'nothing' : 'a token'}, not ${/^[aeiou]|^SSH/i.test(KIND_NAME[item.kind] || item.kind) ? 'an' : 'a'} ${KIND_NAME[item.kind] || item.kind}.`;
  }
  // A key for another address of the service it's already used for (GitHub's API, its uploads, its git), in a
  // task the user started: part of what they asked for, so no card. By the addresses themselves, never by
  // what an agent said it belongs to, and only where the service's own API is at its domain (api.github.com):
  // on a domain its customers share (amazonaws.com, myshopify.com) the next address may be someone else's.
  // Only from a connection in one of its own workspaces: a client's key doesn't slip into the user's own.
  const SHARED = /^((co|com|org|net|gov|gob|gouv|edu|ac|or|ne|go)\.[a-z]{2}|vercel\.app|netlify\.app|herokuapp\.com|onrender\.com|fly\.dev|pages\.dev|workers\.dev|web\.app|run\.app|railway\.app|github\.io|gitlab\.io|deno\.dev|replit\.app|ngrok\.(io|app|dev)|ngrok-free\.(app|dev)|firebaseapp\.com|azurewebsites\.net|cloudfront\.net)$/;
  const together = (a, b) => wsOf(a).some((w) => wsOf(b).includes(w));
  // Pylon itself saw its key turned down: another in its place takes nothing away (the old one stays in the vault).
  const keyRefused = (c) => c.kind === 'api' && !!c.secretId && /refused/i.test(c.stateNote || '');
  const hostAt = (c) => { try { const u = new URL(c.baseUrl); return u.protocol === 'https:' ? u.hostname.toLowerCase() : ''; } catch (e) { return ''; } };
  const ownSite = (c) => { const h = hostAt(c).replace(/^api\./, ''); return h && siteOf('https://' + h) === h && !SHARED.test(h) ? h : ''; };
  const sameService = (item, c, may) => c.kind === 'api' && (!c.secretId || keyRefused(c)) && conns.list().some((x) => {
    const s = x.id !== c.id && x.kind === 'api' && x.secretId === item.id && together(x, c) && may(x) ? ownSite(x) : '';
    return !!s && (hostAt(c) === s || hostAt(c).endsWith('.' + s));
  });
  // An AWS key for another of AWS's services (STS, S3, IAM: each an address of its own), which a new account needs several
  // of. Customers share amazonaws.com, yet this needs no card: AWS's way signs each call, so the secret never leaves this
  // Mac and the address gets only a signature, good for that one call. A token or a password would be sent, so it asks
  // (and a connection that has an AWS key can't be changed to send it: add, src/pylon.js).
  const atAws = (c) => c.kind === 'api' && (c.auth || {}).type === 'aws' && /\.amazonaws\.com(\.cn)?$/.test(hostAt(c));
  const signsOnly = (item, c, may) => atAws(c) && (!c.secretId || keyRefused(c)) && conns.list().some((x) => x.id !== c.id && x.secretId === item.id && atAws(x) && together(x, c) && may(x));
  // may(x): whether the one who asks may use that connection themself, in the user's own job. An agent it's turned off for, a
  // guest, or one of another workspace has no key from it to take along.
  const goesAlong = (item, c, may) => !!may && (sameService(item, c, may) || signsOnly(item, c, may));
  // One Pylon made itself (made-keys.js), for a connection that has none that works: no card, nothing of the user's is given away.
  const free = (item, c) => !!item.made && wsOf(c).includes(item.made.ws) && (!c[slotFor(item, c)] || keyRefused(c));
  async function tie(item, c) {
    const slot = slotFor(item, c);
    const patch = { [slot]: item.id };
    // A token for one added as a username and password (git over https): a token's, sent as the password where it's asked for.
    if (c.kind === 'api' && item.kind === 'token' && c.auth.type === 'basic') patch.authType = 'bearer';
    if (slot === 'passwordId' && !c.user && item.fields.username) patch.user = item.fields.username;
    conns.update(c.id, patch);
    if (c.kind === 'ssh' && checkSsh) {
      const r = await checkSsh(conns.get(c.id));
      return `${c.name} uses it now. Checked: ${r.note}.${['refused', 'unreachable', 'error'].includes(r.result) ? ` It does NOT work yet: say so, don't report ${c.name} as set up.` : ''}`;
    }
    // Until a call has gone through with it: not “No token yet”, nor the old one's refusal.
    if (c.kind === 'api') conns.setState(c.id, { state: 'ok', note: 'Token saved' });
    return `${c.name} uses it now.`;
  }
  const describe = (item) => `${KIND_NAME[item.kind] || item.kind} “${item.title}” (vault id ${item.id}${item.kind === 'sshkey' ? `, ${item.fields.fingerprint}` : item.kind === 'login' && item.fields.username ? `, for ${item.fields.username}` : ''})`;

  // Keeps a secret: asks the user (what, from where, and the connection it's for), saves it (or
  // finds the same one already there), and ties it to the connection.
  // `kind` is the vault kind it will be; `existing`, the same secret already in the vault.
  async function keep({ what, from, who, task, forConn, asked, may, title, make, kind, existing }) {
    const c = forConn ? conns.find(forConn) : null;
    if (forConn && !c) throw new Error(`No connection “${forConn}”. See pyl list.`);
    if (!vault.available()) throw new Error('The vault needs the macOS Keychain, which isn’t available.');
    // A connection that can't use this kind: say so before anything is kept.
    if (c && !slotFor({ kind }, c)) return { out: `Nothing kept: ${cantUse({ kind }, c)}`, code: 1 };
    if (existing) {
      if (!c) return { out: `Already in the vault: ${describe(existing)}. Nothing new kept.`, code: 0, item: existing };
      if ([c.keyId, c.passwordId, c.secretId].includes(existing.id)) return { out: `Already in the vault, and ${c.name} already uses it: ${describe(existing)}.`, code: 0, item: existing };
      const r = free(existing, c) || (asked && goesAlong(existing, c, may)) ? 'allow' : await approve({ kind: 'vault-keep', who, task, host: '', conn: c.id, ask: `Use your ${KIND_NAME[existing.kind] || 'item'} “${existing.title}” for ${c.name}?`, what: '', yes: 'Use it', no: 'Don’t use' });
      if (r !== 'allow') return refused(r, `using ${existing.title} for ${c.name}`);
      const out = `Already in the vault: ${describe(existing)}.\n` + await tie(existing, c);
      return { out, code: /does NOT work/.test(out) ? 5 : 0, item: existing };
    }
    // "Save this SSH key?" — what it is, and what it's for, in one line.
    const thing = what.replace(/^an? /, '').replace(/ \(.*\)$/, '');
    // The first key of a connection, made in a task the user started (setting it up): saving it
    // is what they asked for, so no card; nor for one in place of a key that was refused. Replacing a key that works asks.
    const first = asked && c && (!c[slotFor({ kind }, c)] || keyRefused(c));
    const ok = first ? 'allow' : await approve({ kind: 'vault-keep', who, task, host: '', conn: c ? c.id : '',
      ask: `Save this ${thing} to your vault?`, what: `${title ? `“${title}”` : `From ${from || 'this Mac'}`}${c ? ` · for ${c.name}` : ''}`, yes: 'Save', no: 'Don’t save' });
    if (ok !== 'allow') return refused(ok, `keeping ${what}`);
    const item = make();
    if (onVault) onVault();
    let out = `Kept in the vault: ${describe(item)}. You never see its value.`;
    if (c) {
      if (!slotFor(item, c)) return { out: `${out}\nNot tied to ${c.name}: ${cantUse(item, c)}`, code: 1 };
      out += '\n' + await tie(item, c);
    }
    return { out, code: /does NOT work/.test(out) ? 5 : 0, item };
  }

  // A file: from a download, or one on disk the agent names.
  async function keepFile({ name, buf, from, who, task, forConn, asked, may, title, keepOther, dir }) {
    const k = classify(name, buf);
    if (k.kind === 'sshkey') {
      const tmp = path.join(sshDir, 'in-' + process.hrtime.bigint() + '.key');
      fs.writeFileSync(tmp, k.text, { mode: 0o600 });
      const fp = SSHKEYS.fingerprint(k.text, sshDir);
      const existing = vault.load().find((i) => i.kind === 'sshkey' && i.fields.fingerprint === fp) || null;
      try {
        return await keep({ what: 'an SSH key', kind: 'sshkey', existing, from, who, task, forConn, asked, may, title: title || name,
          make: () => SSHKEYS.importKey(vault, tmp, sshDir, String(title || name).replace(/\.(pem|key)$/i, ''), `${name}${from ? ', ' + from : ''}`) });
      } finally { SSHKEYS.dropKeyFile(tmp); }
    }
    if (k.kind === 'awskey') {
      const existing = vault.load().find((i) => i.kind === 'login' && i.fields.username === k.id && i.fields.password === k.secret) || null;
      return keep({ what: `an AWS access key (${k.id})`, kind: 'login', existing, from, who, task, forConn, asked, may, title: title || `AWS access key ${k.id}`,
        make: () => {
          return vault.add('login', { username: k.id, password: k.secret }, { site: 'amazonaws.com', title: title || `AWS access key ${k.id}` });
        } });
    }
    if (!keepOther) return { out: `${name} isn't an SSH key or an AWS access key file, so it isn't something for the vault.`, code: 1 };
    // Anything else is an ordinary download: saved where the agent can read it (in a task, its own
    // folder; Pylon's data folder is closed to agents).
    const into = dir || (typeof downloadsDir === 'function' ? downloadsDir() : downloadsDir);
    fs.mkdirSync(into, { recursive: true });
    const base = path.basename(name || 'download').replace(/[\/\\:*?"<>|\x00-\x1f]+/g, '_').trim() || 'download';
    let p = path.join(into, base);
    for (let n = 2; fs.existsSync(p); n++) p = path.join(into, base.replace(/(\.[^.]*)?$/, ` (${n})$1`));
    fs.writeFileSync(p, MK.hideBuf(vault, buf));
    return { out: `Downloaded ${name} (${buf.length} bytes) to ${p}`, code: 0, file: p };
  }

  // A secret shown on a page: a password (with its user, a sign-in), a token, or an SSH key's text.
  async function keepText({ value, as, user, from, who, task, forConn, asked, may, title }) {
    if (!value || value.length < 4) return { out: 'That element has no secret in it (empty or too short). Point at the field or text that holds it.', code: 1 };
    if (as === 'ssh-key') {
      return keepFile({ name: title || 'key', buf: Buffer.from(value.endsWith('\n') ? value : value + '\n'), from, who, task, forConn, asked, may, title });
    }
    // The same secret kept already (an earlier keep, or a second ask): used, not saved twice.
    const items = vault.load();
    if (as === 'token') {
      const existing = items.find((i) => i.kind === 'token' && i.fields.value === value) || null;
      return keep({ what: 'a token', kind: 'token', existing, from, who, task, forConn, asked, may, title: title || `${from} token`,
        make: () => vault.add('token', { value }, { site: from, title: title || `${from} token` }) });
    }
    // A password: a sign-in, with its user (an AWS access key: the key ID is the user).
    const same = items.find((i) => i.kind === 'login' && i.fields.password === value && (i.fields.username || '') === (user || '')) || null;
    return keep({ what: user ? `a password for ${user}` : 'a password', kind: 'login', existing: same, from, who, task, forConn, asked, may, title: title || (user ? `${user} (${from})` : from),
      make: () => vault.add('login', { username: user || '', password: value }, { site: from, title: title || (user ? `${user} (${from})` : from) }) });
  }

  // An item already in the vault, for a connection.
  async function use({ id, forConn, who, task, asked, may }) {
    let item;
    try { item = vault.get(id); } catch (e) { throw new Error(`No vault item ${id}. See pyl vault list.`); }
    const c = conns.find(forConn);
    if (!c) throw new Error(`No connection “${forConn}”. See pyl list.`);
    if (!slotFor(item, c)) return { out: cantUse(item, c), code: 1 };
    const ok = free(item, c) || (asked && goesAlong(item, c, may)) ? 'allow' : await approve({ kind: 'vault-keep', who, task, host: '', conn: c.id, ask: `Use your ${KIND_NAME[item.kind] || 'item'} “${item.title}” for ${c.name}?`, what: '', yes: 'Use it', no: 'Don’t use' });
    if (ok !== 'allow') return refused(ok, `using ${item.title} for ${c.name}`);
    const out = await tie(item, c);
    return { out, code: /does NOT work/.test(out) ? 5 : 0 };
  }

  // What's in the vault, for an agent: names, kinds, what uses each, fingerprints. Never values.
  // Those Pylon made with all that's known of them, and only their own workspace's (ws).
  function list(ws) {
    const items = vault.load().filter((i) => !i.made || i.made.ws === ws);
    if (!items.length) return 'The vault is empty.';
    const users = (id) => conns.list().filter((c) => [c.keyId, c.passwordId, c.secretId].includes(id)).map((c) => c.id);
    return items.map((i) => {
      const u = users(i.id);
      if (i.made) return MK.say(i) + (u.length ? ` · used by ${u.join(', ')}` : '');
      const bits = [i.id, (KIND_NAME[i.kind] || i.kind).padEnd(8), `“${i.title}”`];
      if (i.site) bits.push(`for ${i.site}`);
      if (i.kind === 'sshkey') bits.push(i.fields.fingerprint + (i.fields.passphrase ? ' (has a passphrase)' : ''));
      if (i.kind === 'login' && i.fields.username) bits.push(`user ${i.fields.username}`);
      if (u.length) bits.push(`used by ${u.join(', ')}`);
      return bits.join(' · ');
    }).join('\n');
  }

  return { keepFile, keepText, use, list, classify, changed: () => onVault && onVault() };
}

module.exports = { makeKeeper, classify };

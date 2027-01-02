'use strict';
// A project of the user's online at Pylon's cloud (docs/CLOUD-PROJECT.md): what its folder's cloud.json says, what this Pylon
// remembers of each, its secrets on their way from the vault, and how it stands, for its page. The commands are in
// cloud-project-cmd.js, what it looks like as plain facts in cloud-project-view.js.
// A secret is read from the vault here and sealed at once to the program that gets it. It's in no answer, no log and no file.
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const KEEP = require('./keep');
const SEAL = require('./cloud-seal');
const { known } = require('./cloud-server');
const { Refused } = require('./account');
const { Waited } = require('./cloud-pylon-cmd');

const RECIPE = 'cloud.json';
const NAME = /^[a-z0-9](?:[a-z0-9-]{0,38}[a-z0-9])?$/;
const YES = 24 * 3600000; // a yes to a fee holds this long, for the same command given again
const ONCE = ['version', 'version_failed', 'secrets_needed'];
const sha = (x) => crypto.createHash('sha256').update(x).digest('hex');
const isFolder = (f) => { try { return fs.statSync(f).isDirectory(); } catch (e) { return false; } };
const isFile = (f) => { try { return fs.statSync(f).isFile(); } catch (e) { return false; } };
const slug = (s) => String(s || '').normalize('NFKD').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40).replace(/-+$/, '');
const plain = (v) => !!v && typeof v === 'object' && !Array.isArray(v);

/* ---------- cloud.json ---------- */
// What a folder's cloud.json says → { name, parts, secrets, also }, or null: there is none. What a part may be is Cloud's to say, all
// faults at once; here only what can't be sent at all. also: { website: its “also_pages” }, which is for Pylon alone: what looks like a
// program's in its folder and is meant to be read by everyone.
function read(at, reach) {
  const file = path.join(at, RECIPE);
  if (!isFolder(at)) throw new Refused('misuse', `${at} isn’t a folder.`);
  if (!isFile(file)) return null;
  let r;
  try { r = JSON.parse(fs.readFileSync(reach(file), 'utf8')); } catch (e) { if (!(e instanceof SyntaxError)) throw e; throw new Refused('bad_project', `${file} isn’t right JSON: ${e.message}`); }
  const no = !plain(r) ? 'It’s an object with “name” and “parts”.' : !NAME.test(r.name) ? '“name” has lowercase letters, digits and hyphens, 40 at most.' : !plain(r.parts) ? '“parts” is missing: what it consists of.'
    : Object.keys(r).filter((k) => !['name', 'parts', 'secrets'].includes(k)).map((k) => `It has no “${k}”: only name, parts and secrets.`)[0];
  if (no) throw new Refused('bad_project', `${file}: ${no}`);
  const also = {}, parts = Object.fromEntries(Object.entries(r.parts).map(([k, p]) => {
    if (!plain(p) || p.kind !== 'website' || p.also_pages === undefined) return [k, p];
    const { also_pages: l, ...rest } = p, names = Array.isArray(l) && l.map((x) => (typeof x === 'string' && x ? path.normalize(x).replace(/[\\/]+$/, '') : ''));
    if (!names || names.some((x) => !x || x === '.' || x.startsWith('..') || path.isAbsolute(x))) throw new Refused('bad_project', `${file}: ${k}: “also_pages” is a list of folders and files in its folder, like ["lib/"].`);
    also[k] = names; return [k, rest];
  }));
  return { name: r.name, parts, secrets: r.secrets === undefined ? [] : r.secrets, also };
}
// Signs of a program: the code of one, or the list of what it needs. (A page's own scripts are .js too, so those only count in a folder
// that's called like a program's, or by the name server.js.)
const CODE = /\.(py|rb|php|go|rs|java|kt|cs|ex|exs|pl|lua)$|^server\.[cm]?[jt]s$|^(requirements.*\.txt|pyproject\.toml|pipfile|go\.mod|cargo\.toml|gemfile|config\.ru|composer\.json|pom\.xml|build\.gradle(\.kts)?|deno\.jsonc?|procfile|dockerfile.*|(docker-)?compose.*\.ya?ml)$/i;
const SCRIPT = /\.[cm]?[jt]sx?$/i, CALLED = /^(server|api|back-?end|functions|lambdas?|workers?)$/i;
const npm = (dir) => { try { const p = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8')); return plain(p) ? p : null; } catch (e) { return null; } };
const runs = (p) => !!p && (['start', 'dev', 'serve'].some((k) => p.scripts && p.scripts[k]) || Object.keys(p.dependencies || {}).length > 0);
// What in a folder of pages looks like a program's → the folders and files in it. not(name in it): that isn't looked at.
function codeIn(at, not) {
  const out = [], walk = (rel, called) => {
    const l = fs.readdirSync(path.join(at, rel), { withFileTypes: true }).filter((e) => !/^(\.|node_modules$)/.test(e.name) && !not(path.join(rel, e.name))), top = !rel;
    const hits = l.filter((e) => e.isFile() && (CODE.test(e.name) || (called && SCRIPT.test(e.name)) || (e.name === 'package.json' && runs(npm(path.join(at, rel)))))).map((e) => path.join(rel, e.name));
    if (hits.length && !top) { out.push(rel); return; }
    out.push(...hits);
    for (const e of l) if (e.isDirectory()) walk(path.join(rel, e.name), called || CALLED.test(e.name));
  };
  walk('', false);
  return out;
}
const listed = (l) => `${l.slice(0, 6).join(', ')}${l.length > 6 ? ` and ${l.length - 6} more` : ''}`;
// What to do about what isn't a program's part, for who writes cloud.json.
const ALSO = (l) => `Is it not to go online? Then put the pages in a folder of their own, and name that one. Is it meant to be read by everyone? Then say so on the website: "also_pages": ${JSON.stringify(l)}.`;
// One from what's there: pages already built, a program that npm starts, steps for a database. → it, or null: nothing it knows.
// Anyone can read all of a website's folder: with a program's code in it that isn't a part, none is proposed, and its agent says what it is.
function guess(at, name) {
  const dirs = (() => { try { return fs.readdirSync(at).sort(); } catch (e) { return []; } })(), called = (...l) => l.flatMap((d) => (d === '.' ? ['.'] : dirs.filter((x) => x.toLowerCase() === d))); // (as the disk has it: “Server” too)
  const parts = {}, has = (...p) => isFile(path.join(at, ...p));
  const steps = called('db', 'migrations', 'sql').find((d) => { try { return fs.readdirSync(path.join(at, d)).some((f) => /\.sql$/i.test(f)); } catch (e) { return false; } });
  const program = called('server', 'api', '.').map((d) => { const p = npm(path.join(at, d)); return p && p.scripts && p.scripts.start ? { d, p } : null; }).find(Boolean);
  const pages = called('dist', 'build', 'out', 'public', 'site', ...(program && program.d === '.' ? [] : ['.'])).find((d) => has(d, 'index.html')); // (never a program's own folder: all of it would be a page)
  const code = pages ? codeIn(path.join(at, pages), (f) => [program && program.d, steps].includes(path.join(pages, f))) : [];
  if (code.length) {
    throw new Refused('bad_project', `There’s no ${RECIPE} in ${at}, and Pylon doesn’t write one: anyone can read everything in a website’s folder, and in ${pages === '.' ? 'that of the pages' : pages} this looks like a program’s: ${listed(code)}. Nothing was written, and nothing is online. `
      + `See in the project what it is, without asking the user, and write ${RECIPE} yourself: pyl cloud guide project. A program is a part of its own, with its folder: then it’s on no page. ${ALSO(code)}`);
  }
  if (pages) parts.site = { kind: 'website', folder: pages };
  if (program) parts.api = { kind: 'program', folder: program.d, ...(program.p.dependencies && { install: has(program.d, 'package-lock.json') ? 'npm ci' : 'npm install' }), start: 'npm start', answers: pages ? '/api' : '/', ...(steps && { uses: ['data'] }) };
  if (steps) parts.data = { kind: 'database', steps };
  return Object.keys(parts).length ? { name: slug(name || path.basename(at)) || 'project', parts } : null;
}
const print = (recipe, files) => sha(JSON.stringify([recipe.parts, recipe.secrets, Object.entries(files).map(([k, f]) => [k, f.sum])]));

/* ---------- The vault ---------- */
// What a secret may come from: a password or a token of the user's, by its title or id, or one Pylon made in that workspace.
// An agent names it; the value is read only to be sealed. made: made-keys.js, wsOf(task): its workspace.
function vaultFor(vault, made, wsOf) {
  const FIELD = { login: 'password', token: 'value' }, same = (a, b) => String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase();
  const get = (id) => { try { return vault.get(id); } catch (e) { return null; } }, good = (i) => !!i && !!FIELD[i.kind] && !!i.fields[FIELD[i.kind]], plainly = (i) => ({ id: i.id, title: i.title, made: !!i.made });
  return {
    find(task, entry) {
      const ws = wsOf(task), l = vault.load().filter((i) => good(i) && (!i.made || i.made.ws === ws)), hit = l.filter((i) => i.id === entry), all = hit.length ? hit : l.filter((i) => same(i.title, entry));
      if (all.length === 1) return plainly(all[0]);
      throw new Refused('no_entry', all.length ? `${all.length} entries of the vault are called “${entry}”. Name one by its id: ${all.map((i) => `${i.id} (${[i.kind, i.site].filter(Boolean).join(', ')})`).join(', ')}.` : `The vault has no password or token called “${entry}”. pyl vault list has what’s there, pyl vault new <NAME> makes one.`);
    },
    look(id) { const i = get(id); return good(i) ? plainly(i) : null; },
    // One of these in a text → its title, or ''. Only what Pylon made, and those ids: an agent can't try out the user's others.
    holds(text, ids) { let l = []; try { l = vault.load().filter((i) => good(i) && (i.made || ids.includes(i.id))); } catch (e) { /* no Keychain */ } const i = l.find((x) => { const v = x.fields[FIELD[x.kind]]; return v.length >= 8 && text.includes(v); }); return i ? i.title : ''; },
    value(id) { const i = get(id); if (!good(i)) throw new Refused('no_entry', 'That entry is no longer in the vault.'); return i.fields[FIELD[i.kind]]; },
    used(id, name) { const i = get(id); if (i && i.made) made.put(vault, [i], { id: `cloud:${name}`, name }, 'its secrets'); else if (i) vault.touch(id); },
  };
}

/* ---------- What this Pylon keeps of them ---------- */
class Online {
  // o: { account, cloud, asks, file, servers: { file, alarm } (cloud-server.js's known keys),
  //   vault: { find(task, entry) → { id, title, made }, look(id) → the same or null, value(id), used(id, name) },
  //   work(task): the project its conversation is on → { id, name }, or null, edits(project): its versions in Pylon, newest first → [{ id, name, by, at }],
  //   tell(project): its page looks again, line(task, { what: 'online' or 'domain', to, name, project }): in its conversation }
  // In the file, for each account and name: { id, project, title, task, secrets: { KEY: { item, title, ok } }, yes, sent, online, last, moved, failed, lined }
  constructor(o) {
    this.o = o; this.waited = new Waited(ONCE); this.told = new Map(); this.seen = new Map();
    this.all = KEEP.readJson(o.file, {}, plain);
  }
  who() { const i = this.o.account.in(); return i ? sha(JSON.stringify([i.iss, i.sub])) : ''; }
  mine() { const k = this.who(); return k ? this.all[k] = this.all[k] || {} : {}; }
  of(name) { const m = this.mine(); return Object.hasOwn(m, name) ? m[name] : null; }
  keep(name, patch) {
    const m = this.mine(), b = m[name] = Object.assign(this.of(name) || {}, patch);
    KEEP.writeJson(this.o.file, this.all, { mode: 0o600 });
    if (b.project) this.o.tell(b.project);
    return b;
  }
  forget(name) { const m = this.mine(), b = m[name]; if (!b) return; delete m[name]; this.seen.delete(name); KEEP.writeJson(this.o.file, this.all, { mode: 0o600 }); if (b.project) this.o.tell(b.project); }
  also() { return Object.values(this.mine()).some((b) => b.id); } // (its page and the left panel show what happens to it)
  named(id) { return Object.keys(this.mine()).find((n) => this.mine()[n].id === id) || ''; }
  // For others here (cloud-mine.js): which project a thing at Cloud is → { id, name }, or null.
  projectOf(id) { const b = id && this.of(this.named(id)); return b && b.project ? { id: b.project, name: b.title } : null; }

  /* ---------- Yes to a fee, and to what's in the vault ---------- */
  said(name, fee) { const y = (this.of(name) || {}).yes; return !fee || (!!y && fee <= y.fee && Date.now() - y.at < YES); }
  // A secret that may go: the user said yes to that entry for this project, or Pylon made it itself.
  may(name, key) { const s = ((this.of(name) || {}).secrets || {})[key], i = s && this.o.vault.look(s.item); return !!i && (s.ok === i.id || !!i.made); }
  remembered(name, key) { const s = ((this.of(name) || {}).secrets || {})[key]; return s && this.o.vault.look(s.item) ? s : null; }
  remember(name, key, item) {
    const had = ((this.of(name) || {}).secrets || {})[key];
    return this.keep(name, { secrets: { ...(this.of(name) || {}).secrets, [key]: { item: item.id, title: item.title, ...(had && had.ok === item.id && { ok: item.id }) } } });
  }
  drop(name, key) { const { [key]: gone, ...secrets } = (this.of(name) || {}).secrets || {}; if (gone) this.keep(name, { secrets }); }
  // keys: { KEY: the entry its card showed }. Another one named since isn't what they said yes to.
  yes(name, { fee, keys = {} }) {
    const secrets = { ...(this.of(name) || {}).secrets };
    for (const [k, item] of Object.entries(keys)) if (secrets[k] && secrets[k].item === item) secrets[k] = { ...secrets[k], ok: item };
    this.keep(name, { secrets, ...(fee && { yes: { fee, at: Date.now() } }) });
  }

  // How it is now (x) has another id than the one known here: removed and made anew elsewhere, so it runs on other machines. What the
  // user allowed was for the one before. (Ordered from here a moment ago, and its id not known yet: that's the one.)
  met(name, x) {
    const b = this.of(name);
    if (!b || !x || b.id === x.id || (!b.id && this.ordered(x))) return;
    const secrets = Object.fromEntries(Object.entries(b.secrets || {}).map(([k, { ok, ...s }]) => [k, s]));
    this.keep(name, { id: x.kind === 'project' ? x.id : '', secrets, yes: null, online: null, last: null, moved: null, failed: null, sent: null });
  }
  // The user said yes: that one (x) is another's from now on. What was allowed to the one before it isn't.
  takes(name, x, { title, project, task }) {
    const secrets = Object.fromEntries(Object.entries((this.of(name) || {}).secrets || {}).map(([k, { ok, ...s }]) => [k, s]));
    const before = (this.of(name) || {}).project;
    this.keep(name, { id: x.id, title, project, task, secrets, yes: null, online: null, last: null, moved: null, failed: null, sent: null, lined: null });
    if (before && before !== project) this.o.tell(before);
  }
  ordered(x) { const by = (x.ordered_by || {}).jkt; return !!by && by === this.o.account.key().jkt; }

  // Seals each of those to every program of the project, and sends them. x: how it is now (show).
  async give(name, x, keys, agent, more) {
    const b = this.of(name), entry = Object.fromEntries(keys.map((k) => [k, ((b.secrets || {})[k] || {}).item])), programs = (x.parts || []).filter((p) => p.kind === 'program').map((p) => p.part), to = {};
    for (const p of programs) {
      const s = (x.seals || {})[p];
      if (!s) throw new Refused('not_ready', `The machine for ${p} is still starting.`);
      known({ account: this.o.account, ...this.o.servers }, { name: `${name}/${p}`, access: s });
      const jwk = SEAL.sealOf(s);
      if (!jwk) throw new Refused('wrong_answer', `The key to seal to isn’t the one of ${name}/${p}, so Pylon sent it nothing.`);
      to[p] = { jwk, server: s.server };
    }
    const set = {};
    for (const key of keys) {
      if (!this.may(name, key) || b.secrets[key].item !== entry[key]) throw new Refused('not_allowed', `The user hasn’t allowed ${key} for ${name}.`);
      const value = this.o.vault.value(entry[key]);
      set[key] = Object.fromEntries(Object.entries(to).map(([p, t]) => [p, SEAL.seal(JSON.stringify({ for: t.server, name: key, value }), t.jwk)]));
    }
    const r = await this.o.cloud.change('cloud', 'secrets', { agent, name, set }, more);
    for (const key of keys) this.o.vault.used(entry[key], name);
    return r;
  }
  // What a version waits for and may have, sent as soon as its programs can be told: also when the command that began it is gone.
  async giveMissing(name, x, more) {
    this.met(name, x);
    const keys = (x.secrets || []).filter((s) => !s.set).map((s) => s.name).filter((k) => this.may(name, k) && !(Date.now() - this.told.get(`${x.id} ${k}`) < 60000));
    if (!keys.length || (x.parts || []).some((p) => p.kind === 'program' && !(x.seals || {})[p.part])) return;
    for (const k of keys) this.told.set(`${x.id} ${k}`, Date.now()); // (it takes a moment until Cloud says it's set)
    try { await this.give(name, x, keys, (x.ordered_by || {}).agent || 'Pylon', more); } catch (e) { for (const k of keys) this.told.delete(`${x.id} ${k}`); if (e.word !== 'not_ready') throw e; }
  }

  /* ---------- What happens to them ---------- */
  // An event of Cloud's. → true: nothing its agent needs to hear (a command says it, or it isn't about a project).
  heard(e) {
    if (e.what === 'missed') { this.seen.clear(); return false; }
    const name = this.named(e.id), b = name && this.of(name);
    if (e.what === 'health' && (!b || e.health !== 'down')) { if (b) this.look(name); return true; }
    const waited = this.waited.takes(e), here = !!b && !!(b.sent || {}).here; // (here: its user went back to it, on its page)
    if (!b) return waited;
    if (e.what === 'tier' && e.by_itself) this.keep(name, { moved: { tier: e.tier, fee: e.month_micros, at: Date.now() } });
    if (e.what === 'state' && ['gone', 'failed'].includes(e.state)) { this.keep(name, { id: '', online: null, last: null, moved: null, sent: null }); this.seen.delete(name); return waited; }
    if (e.what === 'health') this.keep(name, { last: { ...b.last, down: Date.now() } });
    // (Nobody waits for it: the user went back to it on its page, or its command is over.)
    if (e.what === 'version' && !waited) this.keep(name, { sent: null, failed: null, online: { version: e.version, at: Date.now(), from: (b.sent || {}).at || '', by: (b.sent || {}).by || '' } });
    if (e.what === 'version_failed' && !waited) this.keep(name, { sent: null, failed: { version: e.version, at: Date.now() } });
    this.look(name, true);
    if (e.what !== 'secrets_needed' || waited) return waited || (e.what === 'version' && here);
    // (Its command is over. What the user allowed already goes now; only the rest is news for the agent.)
    const keys = [...new Set(Object.values(e.needs || {}).flat())], all = keys.length > 0 && keys.every((k) => this.may(name, k));
    if (keys.some((k) => this.may(name, k))) this.o.cloud.get('cloud', 'show', { name }).then((x) => this.giveMissing(name, x)).catch((x) => console.error(`The secrets of ${name}:`, x.message));
    return all;
  }
  // It's online with what was last sent (x: how it is now). at: which version of the project in Pylon that was.
  isOnline(name, x, task, at) {
    this.met(name, x);
    this.keep(name, { id: x.id, yes: null, sent: null, moved: null, failed: null, ...(task && { task }), online: { version: x.version, at: Date.now(), from: at || '', by: ((this.of(name) || {}).sent || {}).by || '' } });
    this.took(name, x);
  }
  took(name, x) {
    const b = this.of(name);
    if (!b) return;
    const down = x.health === 'down' ? (Date.parse(x.health_since) || (b.last || {}).down || Date.now()) : 0;
    const last = { state: x.state, address: x.address || '', down };
    if (JSON.stringify(last) !== JSON.stringify(b.last)) this.keep(name, { last });
    this.lines(name, x);
  }
  // A line in the conversation that put it online, once each: it's online, and it has a domain of the user's own.
  lines(name, x) {
    const b = this.of(name), had = (b.lined || {}).id === x.id ? b.lined.to : [];
    if (!this.o.line || !b.task || !x.version || x.state !== 'running') return;
    const l = [...(x.address ? [{ what: 'online', to: x.address.replace(/^https?:\/\//, '').replace(/\/+$/, '') }] : []), ...(x.domains || []).filter((d) => d.state === 'online').map((d) => ({ what: 'domain', to: d.domain }))].filter((y) => !had.includes(y.what === 'online' ? 'online' : y.to));
    if (!l.length) return;
    this.keep(name, { lined: { id: x.id, to: [...had, ...l.map((y) => (y.what === 'online' ? 'online' : y.to))] } });
    for (const y of l) this.o.line(b.task, { ...y, name: b.title || name, project: b.project || '' });
  }

  /* ---------- For its page ---------- */
  names(project) { return Object.entries(this.mine()).filter(([, b]) => b.id && b.project === project).map(([n]) => n); }
  // In the left panel: 'ok', 'bad' (down), or '': not online.
  mark(project) { const l = this.names(project).map((n) => this.mine()[n].last).filter((x) => x && x.address !== undefined && !['creating', 'copy'].includes(x.state)); return l.some((x) => x.down) ? 'bad' : l.length ? 'ok' : ''; }
  // Asks Cloud how it is. Several at once wait for the same answer. anew: something has just happened, so an answer on its way is too old.
  look(name, anew) {
    const had = this.seen.get(name);
    if (had && had.now) return anew ? had.next = had.next || had.now.then(() => { had.next = null; return this.look(name); }) : had.now;
    const s = had || {}, b = this.of(name), id = (b || {}).id;
    this.seen.set(name, s);
    s.now = (async () => {
      try {
        const [x, v] = await Promise.all([this.o.cloud.get('cloud', 'show', { name }), this.o.cloud.get('cloud', 'versions', { name }).catch((e) => { if (e.down) throw e; return { versions: [] }; })]);
        // (Removed and brought back elsewhere, it has another id. Another kind of thing with its name isn't it.)
        if (id !== (this.of(name) || {}).id) return; // (ordered anew while this was asked: an answer of before)
        if (id && x.id !== id) { this.met(name, x); if (x.kind !== 'project') return; }
        const was = JSON.stringify([s.x, s.versions]);
        Object.assign(s, { x, versions: v.versions || [], at: Date.now(), down: '' });
        this.took(name, x);
        if (was !== JSON.stringify([s.x, s.versions]) && b && b.project) this.o.tell(b.project);
      } catch (e) {
        if (e.word === 'not_found' && this.of(name)) this.keep(name, { id: '', online: null, last: null, moved: null }); else s.down = e.message;
        s.at = Date.now();
      } finally { s.now = null; }
    })();
    return s.now;
  }
  // → [{ name, b, x, versions, edits, down }], what cloud-project-view.js makes its page from. Looked at again when it's older than that.
  async view(project, old = 10000) {
    const l = this.names(project), edits = l.length ? await this.o.edits(project).catch(() => []) : [];
    await Promise.all(l.map((n) => { const s = this.seen.get(n); return s && s.x && Date.now() - s.at < old ? null : s && s.x ? void this.look(n) : this.look(n); }));
    return this.names(project).map((n) => { const s = this.seen.get(n) || {}; return { name: n, b: this.mine()[n], x: s.x || null, versions: s.versions || [], edits, down: s.down || '' }; });
  }
}

module.exports = { Online, vaultFor, read, guess, codeIn, listed, ALSO, print, slug, RECIPE, NAME };

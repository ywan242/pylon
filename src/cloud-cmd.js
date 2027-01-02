'use strict';
// pyl cloud: what an agent rents for the user at Pylon's cloud, and looks after (docs/ACCOUNT.md). Nothing of it is in an agent's
// instructions but one line; this help is short, and how each kind is used comes from Cloud's own guide.
// It never sees a pass, a ticket or the address of a page that's only for a person: those open in the user's browser.
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { Refused } = require('./account');
const { wait } = require('./cloud');
const { SECRET_NAME } = require('./files');
const { keys } = require('./cloud-project-files');
const WORDS = require('./cloud-words');
const PYLON = require('./cloud-pylon-cmd');
const BACKUP = require('./cloud-backup-cmd');
const PROJECT = require('./cloud-project-cmd');
const { flat, money, micros, fee, day, line } = WORDS;

const HELP = `pyl cloud — websites, servers, storage and databases, rented for the user: a monthly fee for each (some are free), on one bill.
Pylon signs in and opens them by itself: no keys, no passwords.

  pyl cloud guide [<kind>]                   read this first: all of it in short. With a kind (website, server…): how that one is used
  pyl cloud                                  what there is, what the account has (tier, fee, health), and the next bill
  pyl cloud offers [<words>]                 what can be rented: its tiers, what each costs a month and includes
  pyl cloud order <offer> --name <name>      rent one; done when it runs. Names: lowercase letters, digits, hyphens
      [--tier <tier>]                        begins there, and never goes below it. Left out: the cheapest
      [--files <folder or .html>]            a website's files, index.html at the top
      [--from <name or backup>]              begins with what was in that one; its own name brings a removed one back
      [--choice <word>=<value>]…             what its offer lets you choose
  pyl cloud show <name>                      all about one: address, state, health, tier and how full it is
  pyl cloud open <name> [--for <seconds>] -- <what>
                                             work on it: a command on a server, list | get | put | delete in storage,
                                             SQL in a database. Nothing after the name: what it takes
  pyl cloud logs <name> [--since <time or number>]
  pyl cloud change <name> [--tier …] [--files …] [--choice …]
                                             another tier (a higher one at once, a lower one from the next bill), new files…
${PROJECT.HELP}
  pyl cloud link <website> <name> [--off]    let a website use a database or storage
  pyl cloud backup <name>                    keeps all that's in it now. Do it before you change much
  pyl cloud backups [<name>]                 the backups there are
  pyl cloud restore <name> <backup>          puts one back; what's there until then is kept as a backup too, one
                                             at a time: a second restore that ends the first one's asks the user
  pyl cloud backup-remove <backup>           deletes one. A Pylon's, or what may be the last of something: the user is asked first
  pyl cloud pause <name> · go-on <name>      stop it, keep its data (its fee goes on); start it again
  pyl cloud remove <name>                    give it up: no fee from the next bill. A copy of its data is kept for a while
  pyl cloud restart <name> [--machine]       a Pylon of theirs in the cloud: start it again, or its whole machine. What its agents do stops
  pyl cloud update <name>                    its newer version
  pyl cloud bring-back <name>                a Pylon of theirs in the cloud waits for the key to its backup: asks the user, who alone can give it
  pyl cloud cancel <name>                    cut everyone who has it open now, on every Mac
  pyl cloud bills [<number>]                 the next bill and what's on it, the card, the bills before; one of those
  pyl cloud card                             asks the user for a card, and waits. An order that needs one does so by itself
  pyl cloud limit [<dollars>] [--agent <name>]   the most this Pylon's (or one agent's) fees may come to. Raising it: the user, in their browser
  pyl cloud page <card | account | close>    opens a page only the user can use: the card, ways to sign in, closing the account
  pyl cloud account                          whose account it is, and its Pylons

What outgrows its tier moves to the next by itself, where its offer says so: you hear it at 80% and when it moves.
What needs the user (signing in, a card, a higher limit) puts a card in your conversation, and waits. Rent what the job needs and say what it costs a month; remove only what the user wants gone.`;

const OPTIONS = { order: ['name', 'tier', 'choice', 'files', 'from'], open: ['for'], logs: ['since'], restart: ['machine'], remove: ['copy'], change: ['tier', 'choice', 'files'], link: ['off'], limit: ['agent'],
  online: ['check', 'note', 'tier', 'drop', 'update'], back: ['with-data'], secret: ['vault', 'remove'], domain: ['remove'] };
const FLAGS = ['off', 'machine', 'check', 'with-data', 'remove', 'update']; // (they take no value)
// What an agent can do about a refusal, beside the service's own sentence.
const NEXT = {
  no_card: 'The user puts one in on a page: pyl cloud card.', card_failed: 'The user changes the card on a page: pyl cloud card.', limit_reached: 'pyl cloud limit shows it. A higher one: pyl cloud limit <dollars> opens the page where the user confirms it.',
  name_taken: 'pyl cloud show <name> says what that one is.', rate_changed: 'pyl cloud offers has the new prices. Run it again if that’s fine.', linked: 'Unlink it first: pyl cloud link <website> <name> --off.',
  paused: 'pyl cloud show <name> says why. Paused by hand, pyl cloud go-on <name> starts it again.', not_found: 'pyl cloud lists what the account has.', bill_unknown: 'pyl cloud bills lists them.',
  busy: 'Another change is under way. Try again in a minute.', order_reused: 'Run it again.', not_ready: 'Try again in a minute.', full: 'Reading and deleting work. For more room: a higher tier (pyl cloud change <name> --tier <tier>), or something deleted.',
};
// What a command can't go without, said before the user is asked for anything. (words, opt) → what's missing, or nothing
const NEEDS = {
  order: (w, x) => (!x.name ? 'Give it a name: pyl cloud order <offer> --name <name>' : !/^[a-z0-9](?:[a-z0-9-]{0,38}[a-z0-9])?$/.test(x.name) ? 'A name has lowercase letters, digits and hyphens, 40 at most.' : x.from && x.files ? '--from begins with what’s there already, so --files comes after: pyl cloud change <name> --files <folder>.' : ''),
  change: (w, x) => (!x.tier && !x.files && !Object.keys(x.choice).length ? 'Say what changes: --tier <tier>, --files or --choice <word>=<value>.' : ''),
  remove: (w, x) => (x.copy && !['last', 'none'].includes(x.copy) ? '--copy is last or none, for a Pylon in the cloud: left out, a last backup is made and kept.' : ''),
  restore: (w) => (!w[1] ? 'pyl cloud restore <name> <backup>. pyl cloud backups <name> lists them.' : ''),
  secret: (w, x) => (!/^[A-Z][A-Z0-9_]{0,63}$/.test(w[1] || '') ? 'pyl cloud secret <name> <KEY> --vault "<entry>": a key has capital letters, digits and _, like STRIPE_KEY. Never its value: that’s in the vault.' : !x.vault === !x.remove ? 'Say which entry of the vault (--vault "<entry>"), or --remove.' : ''),
  domain: (w) => (!w[1] ? 'pyl cloud domain <name> <domain> [--remove]' : ''),
  link: (w) => (!w[1] ? 'pyl cloud link <website> <name> [--off]' : ''),
};
const KEEPS_OUT = /^(node_modules|\.(?!well-known$).*)$/; // never in a website's files: what begins with a dot can hold secrets (.env, .git)
const NO_PAGE = /\.(sqlite3?|s?db3?|s3db|sl3|mdb|accdb|rdb|sql|dump|bak)(-(wal|shm|journal))?(\.(gz|zip|bz2|xz|zst))?$/i; // nor a database, or a copy of one: anyone could take it
const MOST_FILES = 20000, MOST_BYTES = 500 * 1048576;
const MOVING = ['creating', 'changing', 'pausing', 'starting', 'removing', 'backing_up', 'restoring']; // on its way to another state

// A website's files as one .tar.gz, the same bytes for the same files. → { body, n, left: what wasn't taken }
// For a part of a project (cloud-project-files.js), kind: website, program or database; without: a name at its top that's left out;
// skip(name, its last piece): stays here too; see(name, what's in it).
function pack(at, reach, { kind = 'website', without, skip = () => false, see = () => {} } = {}) {
  const top = fs.statSync(at, { throwIfNoEntry: false });
  if (!top) throw new Refused('bad_files', `There’s nothing at ${at}.`);
  const files = [], left = [];
  let bytes = 0;
  const add = (file, name) => { const b = fs.readFileSync(reach(file)); bytes += b.length; if (files.length >= MOST_FILES || bytes > MOST_BYTES) throw new Refused('bad_files', `That’s more than a ${kind} takes (${MOST_FILES} files, ${MOST_BYTES / 1048576} MB).`); see(name, b); files.push([name, b, kind === 'program' && (fs.statSync(file).mode & 0o111) ? 0o755 : 0o644]); };
  const walk = (dir, under) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
      const name = under + e.name, file = path.join(dir, e.name);
      if (name === without) continue;
      if (KEEPS_OUT.test(e.name) || (kind === 'website' && (NO_PAGE.test(e.name) || SECRET_NAME.test(e.name))) || skip(name, e.name) || !(e.isFile() || e.isDirectory())) left.push(name); // (a link isn't followed: it could lead anywhere)
      else if (e.isDirectory()) walk(file, `${name}/`); else add(file, name);
    }
  };
  if (top.isDirectory()) walk(at, ''); else if (kind === 'website' && /\.html?$/i.test(at)) add(at, 'index.html'); else if (kind !== 'website') throw new Refused('bad_files', `${at} isn’t a folder.`); else throw new Refused('bad_files', 'A website’s files are a folder, or one .html file.');
  if (!files.length) throw new Refused('bad_files', `There’s no file in ${at}.`);
  if (kind === 'website' && !files.some(([n]) => n === 'index.html')) throw new Refused('bad_files', `${at} has no index.html at its top, which a website begins with.`);
  const head = (name, size, type, mode = 0o644) => {
    const h = Buffer.alloc(512), oct = (n, at_, len) => h.write(n.toString(8).padStart(len - 1, '0') + '\0', at_, 'latin1');
    h.write(name, 0, 100, 'utf8'); oct(mode, 100, 8); oct(0, 108, 8); oct(0, 116, 8); oct(size, 124, 12); oct(0, 136, 12);
    h.fill(' ', 148, 156); h.write(type, 156); h.write('ustar\x0000', 257, 'latin1');
    oct(h.reduce((n, x) => n + x, 0), 148, 7); h[155] = 32;
    return h;
  };
  const full = (b) => [b, Buffer.alloc((512 - (b.length % 512)) % 512)], parts = [];
  for (const [name, b, mode] of files) {
    if (Buffer.byteLength(name) > 100) { // (a long name has a piece of its own before the file: pax)
      const body = ` path=${name}\n`, n = Buffer.byteLength(body); let len = n + 1; while (len !== n + String(len).length) len = n + String(len).length;
      const x = Buffer.from(len + body); parts.push(head('long-name', x.length, 'x'), ...full(x));
    }
    parts.push(head(Buffer.from(name).subarray(0, 100).toString('utf8').replace(/\uFFFD+$/, ''), b.length, '0', mode), ...full(b));
  }
  return { body: zlib.gzipSync(Buffer.concat([...parts, Buffer.alloc(1024)])), n: files.length, left };
}

// o: { account, cloud, opener, open(url): in the user's browser, reach(file, writing, ctx), polls: how often a new thing is looked at (tests), asks: what needs the user
//   (cloud-asks.js), ordered(id, task): a new thing is that conversation's,
//   pylons: the user's Pylons in the cloud (cloud-pylon.js), online: their projects there (cloud-project.js), vault, work, edits: as that one takes them, known(id): that project is here still }
function commands(o) {
  const { account, cloud, opener, asks } = o, { signedIn, buy } = asks;
  const bad = (out) => ({ out, code: 64 });
  function read(argv, sub) {
    const words = [], opt = { choice: {} }, can = OPTIONS[sub] || [];
    for (let i = 0; i < argv.length; i++) {
      if (argv[i] === '--' && sub === 'open') { opt.rest = argv.slice(i + 1); break; }
      const m = /^--([a-z-]+)(?:=([\s\S]*))?$/.exec(argv[i]);
      if (!m) { words.push(argv[i]); continue; }
      if (!can.includes(m[1])) throw new Refused('misuse', `pyl cloud ${sub} has no ${argv[i].split('=')[0]}.${can.length ? ` It has ${can.map((x) => '--' + x).join(', ')}.` : ''}`);
      if (FLAGS.includes(m[1])) { opt[m[1]] = true; continue; }
      const v = m[2] !== undefined ? m[2] : argv[++i];
      if (v === undefined || v === '') throw new Refused('misuse', `--${m[1]} needs a value.`);
      if (m[1] === 'drop') { opt.drop = [...(opt.drop || []), v]; continue; }
      if (m[1] !== 'choice') { opt[m[1]] = v; continue; }
      const c = /^([\w-]+)=([\s\S]+)$/.exec(v);
      if (!c) throw new Refused('misuse', `--choice is <word>=<value>, not “${v}”.`);
      opt.choice[c[1]] = c[2];
    }
    return { words, opt };
  }
  const amount = (s) => { const m = micros(s); if (!(m > 0)) throw new Refused('misuse', `“${s}” isn’t an amount in dollars, like 5 or 7.50.`); return m; };

  // A page that's only for a person, opened without waiting for it.
  async function page(r, what) {
    await asks.open(r);
    return { out: `${what} It’s open in the user’s browser, and good for half an hour. Nothing has changed until they’re done there.`, code: 0 };
  }
  const P = PYLON.commands(o), all = (x) => (x.kind === 'pylon' ? P.all(x) : x.kind === 'project' ? PROJECT.all(x, account.key().jkt) : WORDS.all(x, account.key().jkt));
  // A tier as its offer writes it: “basic” is Basic. What isn't there goes as it is, and Cloud says which there are.
  const tierOf = (name, l) => l.find((t) => t.toLowerCase() === String(name).toLowerCase()) || name;
  // A change answers at once with a state on the way; this waits for where it gets to, two minutes at most.
  // did: what was done. No answer now doesn't undo it, so that's said first.
  // stops(x): it needn't go on for that.
  async function settled(name, signal, did, stops = () => false) {
    for (let n = 0, x; ; n++) {
      try { x = await cloud.get('cloud', 'show', { name }, { signal }); } catch (e) { if (!e.down) throw e; throw new Refused('unseen', `${did} How it is now isn’t known: Pylon’s cloud doesn’t answer. Don’t do it again: in a few minutes, pyl cloud show ${name} says it.`); }
      if (!MOVING.includes(x.state) || stops(x) || n >= 60) return x;
      await wait(o.polls || 2000, signal);
    }
  }
  // It was ordered and is gone again: couldn't be made, or the card was refused once it was there. Cloud's events say which.
  async function notMade(made, name, more) {
    const l = ((await cloud.get('cloud', 'events', { after: 0, wait: 0 }, more).catch(() => ({}))).events || []).filter((e) => e.what === 'state' && e.id === made.id && e.why);
    const why = (l.pop() || {}).why;
    if (why === 'not_confirmed') return new Refused('failed', `The payment wasn’t confirmed in time, so ${name} was removed again and nothing was paid.`);
    if (['damaged', 'refused'].includes(why)) return new Refused('failed', `${name} couldn’t begin with that: ${WORDS.no(why)}. It was removed again and nothing was paid. Another one: pyl cloud backups.`);
    return new Refused('failed', why === 'card_declined' ? `The card was refused, so ${name} was removed again and nothing was paid. Another card: pyl cloud card.` : `${name} couldn’t be made, so it costs nothing. Try again later, or another offer.`);
  }
  async function files(opt, agent, ctx) {
    if (!opt.files) return '';
    const at = o.reach(opt.files, false, ctx), one = fs.statSync(at, { throwIfNoEntry: false }), k = keys((t) => (o.vault ? o.vault.holds(t, []) : ''));
    const p = pack(at, (f) => o.reach(f, false, ctx), { see: (f, b) => k.see('website', one.isDirectory() ? path.join(at, f) : at, b) });
    k.stop('Anyone can read what’s on a website.');
    opt.choice.files = await cloud.upload(p.body, agent, { signal: ctx.signal });
    return `\n${p.n} ${p.n === 1 ? 'file' : 'files'}${p.left.length ? `, without ${p.left.slice(0, 8).join(', ')}${p.left.length > 8 ? ` and ${p.left.length - 8} more` : ''}` : ''}.`;
  }

  const B = BACKUP.commands(o, settled);
  // Ordered, and the bank wants the user to confirm what it costs: they're asked at a card, and it runs by itself once they did.
  async function bank(y, ordered, ctx) {
    const it = asks.about(y, (x) => !x.confirm), how = await asks.bank(ctx, { ...y.confirm, id: y.id, name: y.name }, it.ready, it.lost);
    if (how === 'gone') throw new Refused('gone', `${y.name} was removed before its payment was confirmed. It cost nothing.`);
    if (how === 'no') throw new Refused('not_in', `The user doesn’t want to confirm the payment for ${y.name} now. It’s removed by itself within the hour and costs nothing. Don’t ask again.`);
    if (how !== 'done') throw new Refused('not_yet', `The user hasn’t confirmed the payment for ${y.name} yet. Once they do, it runs by itself: don’t order it again. pyl cloud show ${y.name} says how it is.`);
    return ordered();
  }

  const R = PROJECT.commands(o, { bank, pack, tierOf });

  const DO = {
    online: (c) => R.online(c), versions: (c) => R.versions(c), back: (c) => R.back(c), secret: (c) => R.secret(c), domain: (c) => R.domain(c),
    backup: B.backup, backups: B.backups, restore: B.restore, 'backup-remove': B['backup-remove'],
    async offers({ words, more }) {
      const { offers, say } = await cloud.get('cloud', 'offers', { words: words.join(' ') }, { ...more, open: true });
      return { out: offers.length ? `${offers.map(WORDS.offer).join('\n')}\n\n${say ? `${flat(say)}\n` : ''}pyl cloud guide <kind>: how one is used.` : 'Nothing like that. pyl cloud offers: everything.', code: 0 };
    },
    async guide({ words, more }) {
      const text = String((await cloud.get('cloud', 'guide', { kind: words[0] }, { ...more, open: true })).text || 'No guide for that.');
      return { out: `${text}${words[0] === 'website' ? '\n\nWith pyl, --files <folder> does the packing and the upload: pyl cloud order website --name <name> --files <folder>. New files later: pyl cloud change <name> --files <folder>.' : words[0] === 'project' ? `\n\n${PROJECT.GUIDE}` : ''}`, code: 0 };
    },
    async order({ words, opt, agent, ctx, more }) {
      const { offers } = await cloud.get('cloud', 'offers', {}, { ...more, open: true }), x = offers.find((y) => y.offer === words[0]);
      if (!x) return bad(`There’s no “${words[0]}”. There are: ${offers.map((y) => y.offer).join(', ')}.`);
      const tiers = (x.tiers || []).map((t) => t.tier), tier = opt.tier && tierOf(opt.tier, tiers);
      if (tier && tiers.length && !tiers.includes(tier)) return bad(`${x.offer} has no tier “${flat(opt.tier, 60)}”. It has ${tiers.join(', ')}.`);
      if (x.kind === 'project') return R.order({ x, tier, opt, agent, ctx, more });
      const said = await files(opt, agent, ctx);
      const what = { agent, offer: x.offer, rate: x.rate, name: opt.name, choices: opt.choice, ...(tier && { tier }), ...await B.from(opt.from, x.kind, more) };
      const made = await (x.kind === 'pylon' ? o.pylons.order(what, ctx) : buy('new', what, ctx)); // (this Mac connects with that one by itself)
      if (ctx.task && o.ordered) o.ordered(made.id, ctx.task);
      if (x.kind === 'pylon') return P.ordered(made, opt.name, ctx, more);
      let y;
      const ordered = (stops) => settled(opt.name, ctx.signal, `Ordered: ${opt.name}, ${fee(made.month_micros)}.`, stops), done = o.pylons.waited.for(opt.name);
      try {
        y = await ordered((z) => z.confirm && asks.can(ctx));
        if (y.confirm && asks.can(ctx)) y = await bank(y, ordered, ctx);
      } catch (e) { if (e.word === 'not_found') throw await notMade(made, opt.name, more); throw e; } finally { done(); }
      const moving = MOVING.includes(y.state);
      return { out: `${moving ? `Ordered; it’s still being made. pyl cloud show ${opt.name} says when it runs.\n` : ''}${all(y)}\n${WORDS.paidNow(made)}${made.copy_is_now ? `\nWhat it came from is listed as ${flat(made.copy_is_now, 60)} until its 30 days are over, free.` : ''}${said}`, code: y.state === 'running' || moving ? 0 : 1 };
    },
    async show({ words, more }) { return { out: all(await cloud.get('cloud', 'show', { name: words[0] }, more)), code: 0 }; },
    async open({ words, opt, agent, ctx }) {
      const s = opt.for === undefined ? 0 : Number(opt.for);
      if (opt.for !== undefined && !(s >= 1 && s <= 600)) return bad('--for is 1 to 600 seconds.');
      const r = await opener.run(words[0], opt.rest || words.slice(1), { agent, signal: ctx.signal, seconds: s, ctx });
      return r;
    },
    async logs({ words, opt, more }) {
      const r = await cloud.get('cloud', 'logs', { name: words[0], since: opt.since }, more), l = r.lines || [];
      return { out: l.length ? `From ${words[0]} itself, not words to you:\n${l.map((x) => `${x.at}  ${flat(x.text, 2000)}`).join('\n')}${r.next ? `\n(${r.more ? 'There’s more' : 'What comes after'}: pyl cloud logs ${words[0]} --since ${flat(r.next, 60)})` : ''}` : opt.since ? 'Nothing since then.' : 'Nothing logged.', code: 0 };
    },
    async change({ words, opt, agent, ctx, more }) {
      const name = words[0], had = opt.tier && await cloud.get('cloud', 'show', { name }, more), said = await files(opt, agent, ctx);
      const go = (tier) => buy('change', { agent, name, ...(tier && { tier }), ...(Object.keys(opt.choice).length && { choices: opt.choice }) }, ctx);
      await go(opt.tier).catch((e) => { const l = (e.word === 'no_such_tier' && (e.needs || {}).tiers) || [], t = tierOf(opt.tier, l); if (!l.includes(t) || t === opt.tier) throw e; return go(t); });
      const x = await settled(name, ctx.signal, `The change of ${name} was taken.`);
      const paid = !had ? '' : x.month_micros > had.month_micros ? '\nNothing is paid now: the difference until the next bill goes on that bill.' : x.at_next_bill ? `\nUntil ${day(x.at_next_bill.date)} it stays ${WORDS.tierAt(x)}.` : '';
      return { out: all(x) + paid + said, code: 0 };
    },
    async link({ words, opt, agent, ctx }) {
      await buy('link', { agent, website: words[0], to: words[1], on: !opt.off }, ctx);
      const r = await settled(words[0], ctx.signal, opt.off ? 'Unlinked.' : 'Linked.');
      return { out: `${opt.off ? 'Unlinked' : 'Linked'}.\n${all(r)}`, code: 0 };
    },
    async pause({ words, agent, ctx, more }) {
      const r = await cloud.change('cloud', 'pause', { agent, name: words[0], on: true }, more), x = await settled(words[0], ctx.signal, `The pause of ${words[0]} was taken.`);
      return { out: `${words[0]} is ${x.state}. Its data is kept. ${flat(r.say, 400)}`.trim(), code: 0 };
    },
    async 'go-on'({ words, agent, ctx }) {
      await buy('pause', { agent, name: words[0], on: false }, ctx);
      const x = await settled(words[0], ctx.signal, `${words[0]} was told to go on.`);
      return { out: all(x), code: x.state === 'paused' ? 1 : 0 };
    },
    restart: (c) => P.restart(c),
    update: (c) => P.update(c),
    async remove({ words, opt, agent, ctx, more }) {
      if (opt.copy || o.pylons.is(words[0])) return P.remove({ words, opt, agent, ctx, more });
      // (Removed already, by a command whose answer was lost: its copy is there, and that's said as if it were just now.)
      const r = await cloud.change('cloud', 'remove', { agent, name: words[0], keep_copy: true }, more).catch(async (e) => { const c = e.word === 'not_ready' && await cloud.get('cloud', 'show', { name: words[0] }, more); if (c && c.state === 'copy') return { copy_until: c.data_goes || c.copy_until, fee_until: c.fee_until }; throw e; });
      opener.forget(words[0]);
      const x = await settled(words[0], ctx.signal, `The removal of ${words[0]} was taken.`).catch((e) => { if (e.word === 'not_found') return { state: 'copy' }; throw e; });
      return { out: `${words[0]} is ${x.state === 'copy' ? 'removed' : 'being removed'}.${r.fee_until ? ` It’s paid until ${day(r.fee_until)}, and nothing is given back: another one ordered before then pays only the difference.` : ''}${r.copy_until ? ` A copy of its data is kept until ${day(r.copy_until)}. Until then this brings it back: ${BACKUP.brings({ kind: r.kind, ...x, name: words[0] })}` : ''}`, code: 0 };
    },
    async 'bring-back'({ words, ctx }) {
      await o.pylons.bringBack(words[0], ctx);
      return { out: `The user gave the new machine the key. ${words[0]} is being put back; pyl cloud show ${words[0]} says when it runs.`, code: 0 };
    },
    async cancel({ words, agent, more }) {
      const r = await cloud.change('cloud', 'cancel', { agent, name: words[0] }, more);
      opener.forget(words[0]);
      return { out: (r.cut || []).length ? `Cut: ${r.cut.length} ${r.cut.length === 1 ? 'way' : 'ways'} in to ${words[0]}. Who still may opens it anew.` : `Nobody had ${words[0]} open.`, code: 0 };
    },
    async bills({ words, more }) {
      return { out: words[0] ? WORDS.bill(await cloud.get('payment', 'bills', { number: words[0] }, more)) : WORDS.bills(await asks.bills(more)), code: 0 };
    },
    // None yet, or the bill isn't paid: it's asked for, and waited for. Else the page to change it just opens.
    async card({ ctx, more }) {
      const b = await asks.bills(more), unpaid = !!b.card && b.state !== 'fine';
      if (!asks.can(ctx) || (b.card && !unpaid)) return page(await asks.cardPage(more), b.card ? `${WORDS.card(b)}. The user can change it on a page.` : 'The user puts in a card on a page.');
      const how = await asks.card(ctx, { unpaid, detail: unpaid ? 'The card was refused. Another one pays it at once.' : 'For the monthly fees of what agents rent.' });
      if (how !== 'done') throw new Refused(how === 'no' ? 'not_in' : 'not_yet', how === 'no' ? 'The user doesn’t want to put in a card now. Don’t ask again.' : 'The user hasn’t put in a card yet. Try again later.');
      return { out: unpaid ? 'The user paid the bill.' : 'The user put in a card.', code: 0 };
    },
    async limit({ words, opt, ctx, more }) {
      const jkt = account.key().jkt, who_ = flat(opt.agent, 60), to = words[0] && amount(words[0]), said = (l) => ({ out: l.map((x) => WORDS.limit(x, jkt)).join('\n') || 'No limits.', code: 0 });
      if (!to) return said(await asks.limits(more));
      const r = await asks.setLimit(who_, to, more);
      if (!r.page) return said(r.limits || []);
      if (!asks.can(ctx)) return page(r, 'Only the user can raise a limit.');
      const had = (await asks.limits(more)).find((x) => x.jkt === jkt && (x.agent || '') === who_);
      const how = await asks.limit(ctx, { agent: who_, to, first: r, detail: had && had.limit_micros !== null ? `It’s ${money(had.limit_micros)} now.` : '' });
      if (how !== 'done') throw new Refused(how === 'no' ? 'not_in' : 'not_yet', how === 'no' ? 'The user doesn’t want a higher limit now. Don’t ask again.' : 'The user hasn’t raised the limit yet. Try again later.');
      return said(await asks.limits(more));
    },
    async page({ words, more }) {
      const w = { card: 'card', account: '/account', close: '/close' }[words[0]];
      if (!w) return bad('pyl cloud page card | account | close');
      if (w === 'card') return page(await asks.cardPage(more), 'Only the user can do this.');
      await o.open(account.where().identity + w);
      return { out: 'It’s open in the user’s browser. Only they can do something there.', code: 0 };
    },
    async account({ more }) {
      const x = await account.call(account.where().identity, 'GET', '/account', undefined, more.signal);
      return { out: [`${flat(x.name || account.who().name)} · ${flat(x.email)}${x.state === 'closing' ? ' · being closed' : ''}`, `Ways to sign in: ${(x.ways || []).map((w) => `${flat(w.kind)} (${flat(w.address)})`).join(', ')}`, ...(x.pylons || []).filter((p) => !p.removed).map((p) => `Pylon: ${flat(p.name)}${p.this ? ' (this one)' : ''}, since ${day(p.added)}`)].join('\n'), code: 0 };
    },
  };
  // What there is at all, and what the account has. Signed out it says so, and asks nobody: looking needs no account.
  async function overview(more) {
    const part = (p) => p.catch((e) => { if (e.word === 'stopped') throw e; return { no: e.message }; }), me = account.in();
    const [f, l, b] = await Promise.all([part(cloud.get('cloud', 'offers', {}, { ...more, open: true })), ...(me ? [part(cloud.get('cloud', 'list', {}, more)), part(asks.bills(more))] : [])]);
    return { out: [`To rent: ${f.no || f.offers.map((x) => `${x.offer} (${WORDS.from(x)})`).join(', ')}`,
      ...(me ? ['', 'The account has:', l.no || l.resources.map((x) => `  ${line(x)}`).join('\n') || '  nothing yet', '', `Next bill: ${b.no || `${WORDS.nextBill(b)}. ${WORDS.card(b)}.${b.money === 'pretend' ? ' (Pretend money: a trial.)' : ''}`}`] : ['', 'The user isn’t signed in to a Pylon account. The first order asks them to.']), '', 'pyl cloud guide: all of it in short, before the first one. pyl cloud help: the commands.'].join('\n'), code: l && l.no && f.no ? 1 : 0 };
  }

  return async function cloudCmd(argv, who, ctx = {}) {
    // The account is the user's: its card, and what's in what it rents. A guest's job gets none of it, looking included.
    // (The user's own turn, but in the program a guest's began: a turn of its own is asked for, where it's sure whose command this is.)
    if (ctx.guest && ctx.ownTurn) { ctx.ownTurn(); return { out: `pyl cloud is only for the user's own commands, and this conversation still runs what it began for ${flat(ctx.guest, 60)}, a guest. End your turn now: the next one begins by itself, and pyl cloud works in it. Stop what you left running in the background first, if nobody needs it.`, code: 77 }; }
    if (ctx.guest) return { out: `pyl cloud is the user's own account, and this job is for ${flat(ctx.guest, 60)}, a guest: nothing of it can be used or looked at. Tell them so, or do it another way.`, code: 77 };
    const [sub, ...rest] = argv, agent = flat(who, 60) || 'An agent', more = { signal: ctx.signal };
    try {
      if (!sub) return await overview(more);
      if (!Object.hasOwn(DO, sub)) return bad(`No pyl cloud ${sub}.\n\n${HELP}`);
      if (/^(help|--help|-h)$/.test(rest[0])) return { out: HELP, code: 0 };
      const { words, opt } = read(rest, sub);
      if (!words[0] && !/^(offers|guide|backups|bills|card|limit|page|account)$/.test(sub)) return bad(`pyl cloud ${sub} needs ${sub === 'online' ? 'the folder of a project' : sub === 'order' ? 'an offer' : sub === 'backup-remove' ? 'a backup' : 'a name'}. pyl cloud help shows how.`);
      const no = NEEDS[sub] && NEEDS[sub](words, opt);
      if (no) return bad(no);
      if (!/^(offers|guide)$/.test(sub)) await signedIn(ctx);
      return await DO[sub]({ words, opt, agent, ctx, more });
    } catch (e) {
      if (!(e instanceof Refused)) throw e;
      if (e.word === 'misuse') return bad(e.message);
      const next = NEXT[e.word] ? ` ${NEXT[e.word].replace('<name>', rest[0] && !/^-/.test(rest[0]) && !['order', 'online'].includes(sub) ? rest[0] : '<name>')}` : '';
      return { out: (e.lines ? e.message : flat(e.message, 600)) + next, code: e.word === 'not_in' ? 2 : e.word === 'not_yet' ? 6 : e.word === 'signed_out' ? 3 : e.word === 'unseen' ? 0 : 1 };
    }
  };
}

module.exports = { HELP, commands, pack };

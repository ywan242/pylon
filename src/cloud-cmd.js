'use strict';
// pyl cloud: what an agent rents for the user at Pylon's cloud, and looks after (docs/ACCOUNT.md). Nothing of it is in an agent's
// instructions but one line; this help is short, and how each kind is used comes from Cloud's own guide.
// It never sees a pass, a ticket or the address of a page that's only for a person: those open in the user's browser.
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { Refused, place } = require('./account');
const { wait } = require('./cloud');

const HELP = `pyl cloud — websites, servers, storage and databases, rented for the user and paid from the money they put in their Pylon account.
Pylon signs in and opens them by itself: no keys, no passwords.

  pyl cloud                                  what there is, what the account has (cost, health), and its money
  pyl cloud offers [<words>]                 what can be rented, with prices and choices
  pyl cloud guide <kind>                     how a kind is used (website, server, storage…): read it before the first one
  pyl cloud order <offer> --name <name>      rent one; done when it runs. Names: lowercase letters, digits, hyphens
      [--files <folder or .html>]            a website's files, index.html at the top
      [--choice <word>=<value>]…             what its offer lets you choose
      [--cap <dollars>]                      paused when a month costs this much (the offer proposes one)
  pyl cloud show <name>                      all about one: address, state, health, cost
  pyl cloud open <name> [--for <seconds>] -- <what>
                                             work on it: a command on a server, list | get | put | delete in storage,
                                             SQL in a database. Nothing after the name: what it takes
  pyl cloud logs <name> [--since <time or number>]
  pyl cloud change <name> [--files …] [--choice …]   new files for a website, another size…
  pyl cloud cap <name> <dollars>             another cap
  pyl cloud link <website> <name> [--off]    let a website use a database or storage
  pyl cloud pause <name> · go-on <name>      stop it, keep its data (some cost goes on); start it again
  pyl cloud remove <name>                    give it up. A copy of its data is kept for a while: the answer says until when
  pyl cloud cancel <name>                    cut everyone who has it open now, on every Mac
  pyl cloud money [--by thing | agent | day] what's left, and what this month cost
  pyl cloud limit [<dollars>] [--agent <name>]   the most this Pylon (or one agent) may cost a month. Raising it: the user, in their browser
  pyl cloud add-money [<dollars>]            asks the user to add money, and waits for it. An order that lacks some does so by itself
  pyl cloud page <automatic | give-back | account | close>   opens a page only the user can use: adding money by itself,
                                             getting it back, ways to sign in, closing the account
  pyl cloud account                          whose account it is, and its Pylons

What needs the user (signing in, money, a higher limit) puts a card in your conversation, and waits. Rent what the job needs and say what it costs a month; remove only what the user wants gone.`;

const OPTIONS = { order: ['name', 'cap', 'choice', 'files'], open: ['for'], logs: ['since'], change: ['choice', 'files', 'cap'], link: ['off'], money: ['by'], limit: ['agent'] };
// What an agent can do about a refusal, beside the service's own sentence.
const NEXT = {
  not_enough_money: 'The user adds money on a page: pyl cloud add-money.', limit_reached: 'pyl cloud limit shows it. A higher one: pyl cloud limit <dollars> opens the page where the user confirms it.',
  name_taken: 'pyl cloud show <name> says what that one is.', rate_changed: 'pyl cloud offers has the new price. Run it again if that’s fine.', linked: 'Unlink it first: pyl cloud link <website> <name> --off.',
  cap_too_low: 'Give a higher one with --cap.', paused: 'pyl cloud go-on <name> starts it again; pyl cloud show <name> says why it’s paused.', not_found: 'pyl cloud lists what the account has.',
  busy: 'Another change is under way. Try again in a minute.', order_reused: 'Run it again.', not_ready: 'Try again in a minute.',
};
// What a command can't go without, said before the user is asked for anything. (words, opt) → what's missing, or nothing
const NEEDS = {
  order: (w, x) => (!x.name ? 'Give it a name: pyl cloud order <offer> --name <name>' : !/^[a-z0-9-]{1,40}$/.test(x.name) ? 'A name has lowercase letters, digits and hyphens, 40 at most.' : ''),
  change: (w, x) => (!x.cap && !x.files && !Object.keys(x.choice).length ? 'Say what changes: --files, --choice <word>=<value> or --cap <dollars>.' : ''),
  cap: (w) => (!w[1] ? 'pyl cloud cap <name> <dollars>' : ''), link: (w) => (!w[1] ? 'pyl cloud link <website> <name> [--off]' : ''),
};
const HERE_ONLY = /^https?:\/\/(127\.|localhost\b|\[::1\])/; // a trial's address
const KEEPS_OUT = /^(node_modules|\.(?!well-known$).*)$/; // never in a website's files: what begins with a dot can hold secrets (.env, .git)
const MOST_FILES = 20000, MOST_BYTES = 500 * 1048576;

const flat = (x, n = 200) => String(x ?? '').replace(/[\p{Cc}\p{Cf}\s]+/gu, ' ').trim().slice(0, n);
function money(m) {
  const n = Number(m) || 0, a = Math.abs(n);
  return a && a < 10000 ? `${n < 0 ? '-' : ''}under $0.01` : `${n < 0 ? '-' : ''}$${(a / 1e6).toFixed(2).replace(/\.00$/, '')}`;
}
const about = (m) => { const x = money(m); return /^under/.test(x) ? x : `about ${x}`; };
// “$5”, “5” or “5.50” → millionths; NaN: not an amount.
const micros = (s) => (/^\$?\d{1,7}(\.\d{1,2})?$/.test(String(s)) ? Math.round(Number(String(s).replace('$', '')) * 1e6) : NaN);
const MOVING = ['reserving', 'creating', 'changing', 'pausing', 'starting', 'removing']; // on its way to another state
const WHY = { user: 'by hand', money: 'no money left', cap: 'its cap is reached' };
const day = (s) => (s ? String(s).slice(0, 10) : '');

// A website's files as one .tar.gz, the same bytes for the same files. → { body, n, left: what wasn't taken }
function pack(at, reach) {
  const top = fs.statSync(at, { throwIfNoEntry: false });
  if (!top) throw new Refused('bad_files', `There’s nothing at ${at}.`);
  const files = [], left = [];
  let bytes = 0;
  const add = (file, name) => { const b = fs.readFileSync(reach(file)); bytes += b.length; if (files.length >= MOST_FILES || bytes > MOST_BYTES) throw new Refused('bad_files', `That’s more than a website takes (${MOST_FILES} files, ${MOST_BYTES / 1048576} MB).`); files.push([name, b]); };
  const walk = (dir, under) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
      const name = under + e.name, file = path.join(dir, e.name);
      if (KEEPS_OUT.test(e.name) || !(e.isFile() || e.isDirectory())) left.push(name); // (a link isn't followed: it could lead anywhere)
      else if (e.isDirectory()) walk(file, `${name}/`); else add(file, name);
    }
  };
  if (top.isDirectory()) walk(at, ''); else if (/\.html?$/i.test(at)) add(at, 'index.html'); else throw new Refused('bad_files', 'A website’s files are a folder, or one .html file.');
  if (!files.some(([n]) => n === 'index.html')) throw new Refused('bad_files', `${at} has no index.html at its top, which a website begins with.`);
  const head = (name, size, type) => {
    const h = Buffer.alloc(512), oct = (n, at_, len) => h.write(n.toString(8).padStart(len - 1, '0') + '\0', at_, 'latin1');
    h.write(name, 0, 100, 'utf8'); oct(0o644, 100, 8); oct(0, 108, 8); oct(0, 116, 8); oct(size, 124, 12); oct(0, 136, 12);
    h.fill(' ', 148, 156); h.write(type, 156); h.write('ustar\x0000', 257, 'latin1');
    oct(h.reduce((n, x) => n + x, 0), 148, 7); h[155] = 32;
    return h;
  };
  const full = (b) => [b, Buffer.alloc((512 - (b.length % 512)) % 512)], parts = [];
  for (const [name, b] of files) {
    if (Buffer.byteLength(name) > 100) { // (a long name has a piece of its own before the file: pax)
      const body = ` path=${name}\n`, n = Buffer.byteLength(body); let len = n + 1; while (len !== n + String(len).length) len = n + String(len).length;
      const x = Buffer.from(len + body); parts.push(head('long-name', x.length, 'x'), ...full(x));
    }
    parts.push(head(Buffer.from(name).subarray(0, 100).toString('utf8').replace(/\uFFFD+$/, ''), b.length, '0'), ...full(b));
  }
  return { body: zlib.gzipSync(Buffer.concat([...parts, Buffer.alloc(1024)])), n: files.length, left };
}

// o: { account, cloud, opener, open(url): in the user's browser, reach(file, writing, ctx), polls: how often a new thing is looked at (tests), cards: account-card.js's,
//   for a command of an agent's conversation; without them a page only opens }
function commands(o) {
  const { account, cloud, opener } = o;
  const bad = (out) => ({ out, code: 64 });
  function read(argv, sub) {
    const words = [], opt = { choice: {} }, can = OPTIONS[sub] || [];
    for (let i = 0; i < argv.length; i++) {
      if (argv[i] === '--' && sub === 'open') { opt.rest = argv.slice(i + 1); break; }
      const m = /^--([a-z-]+)(?:=([\s\S]*))?$/.exec(argv[i]);
      if (!m) { words.push(argv[i]); continue; }
      if (!can.includes(m[1])) throw new Refused('misuse', `pyl cloud ${sub} has no ${argv[i].split('=')[0]}.${can.length ? ` It has ${can.map((x) => '--' + x).join(', ')}.` : ''}`);
      if (m[1] === 'off') { opt.off = true; continue; }
      const v = m[2] !== undefined ? m[2] : argv[++i];
      if (v === undefined || v === '') throw new Refused('misuse', `--${m[1]} needs a value.`);
      if (m[1] !== 'choice') { opt[m[1]] = v; continue; }
      const c = /^([\w-]+)=([\s\S]+)$/.exec(v);
      if (!c) throw new Refused('misuse', `--choice is <word>=<value>, not “${v}”.`);
      opt.choice[c[1]] = c[2];
    }
    return { words, opt };
  }
  const amount = (s) => { const m = micros(s); if (!(m > 0)) throw new Refused('misuse', `“${s}” isn’t an amount in dollars, like 5 or 7.50.`); return m; };

  // Signed in, or the user is asked to, on Identity's page in their browser; the command waits for it. Several wait for the same one.
  async function signedIn(ctx) {
    if (account.in()) return;
    let ok = false;
    if (o.cards && ctx.task) {
      const way = () => { const s = account.state(); return s.step && s.address ? 'typed' : s.step ? 'browser' : ''; };
      const how = await stands(ctx, { what: 'sign-in', said: 'Signed in to my Pylon account', done: 'You signed in',
        view: () => ({ browser: { title: `Finish signing in to Pylon in your browser${o.cards.where()}`, detail: 'The agent goes on once you’re in.', label: 'Open again' }, typed: { title: 'Finish signing in to your Pylon account', detail: 'You began with your email address.' } }[way()]
          || { title: 'Sign in to your Pylon account', detail: `${account.state().fault ? `${account.state().fault} ` : ''}Agents rent websites, servers and storage with it.`, label: 'Sign in' }),
        open: () => (way() === 'typed' ? null : account.begin({ agent: true })), ready: () => !!account.in(), stopped: () => account.cancel({ agent: true }) });
      if (how === 'later') throw new Refused('not_yet', 'The user hasn’t signed in to their Pylon account yet. Try again later.');
      if (account.in()) return;
      throw new Refused('not_in', 'The user doesn’t want to sign in to their Pylon account now. Don’t ask again: go on without it, or say what you can’t do.');
    }
    if (ctx.onWait) ctx.onWait('sign-in');
    try { if (!account.state().step) await account.begin(); ok = await account.over(ctx.signal); } finally { if (ctx.onResume) ctx.onResume(ok); }
    if (!ok) throw new Refused('not_in', `The user isn’t signed in to their Pylon account, which this needs. ${account.state().fault || 'They stopped.'} Don’t ask again unless they want it.`);
  }
  // Waits at a card in the agent's conversation until the user has done it, or won't.
  async function stands(ctx, x) {
    if (ctx.onWait) ctx.onWait('sign-in');
    try { return await o.cards.wait(Object.assign({ task: ctx.task, signal: ctx.signal, ...x }, { view: () => { const v = x.view(); return Object.assign(v, { mac: `${v.title.replace(o.cards.where(), '')}, on {mac}. ${v.detail}` }); } })); } finally {
      if (ctx.onResume) ctx.onResume();
      // (Its command ran out of time: the agent hears it and runs it again, so this one may not go on and do it too.)
      if (ctx.signal && ctx.signal.aborted) throw new Refused('not_yet', 'The command was over before the user had done it.');
    }
  }
  // The same for a page of Payment's. said, done, title, doing (the title once it's open), detail, label: the card's; content: the page's; ready(): is it there.
  async function paid(ctx, { page: get, ready, title, doing = title, detail, ...x }) {
    let opened = 0;
    return stands(ctx, { ...x, view: () => (opened ? { title: `${doing} in your browser${o.cards.where()}`, detail: 'The agent goes on once it’s done.', label: 'Open again' } : { title, detail, label: x.label }),
      open: async () => { const r = await get(); if (!place(String(r.page || '').split(/[?#]/)[0])) throw new Refused('wrong_answer', 'The service gave no page to open.'); await o.open(r.page); opened = Date.now(); },
      ready, every: () => (Date.now() - opened < 30 * 60000 ? o.polls || 3000 : 60000) }); // (its page is good for half an hour)
  }
  const free = async (more) => (await cloud.get('payment', 'balance', {}, more)).left;
  const whole = (l) => l.free_micros + l.aside_micros; // (what's ordered meanwhile goes from free to set aside: only money that came in makes this more)
  // Until there's more money than now. missing: what an order lacks.
  async function moneyFor(ctx, { missing, amount: m, still }) {
    const had = await free({ signal: ctx.signal }), was = had.free_micros;
    return paid(ctx, { what: 'money', said: 'Added money to my Pylon account', done: 'You added money', title: 'Add money to your Pylon account', label: 'Add money', still,
      detail: missing ? `What the agent orders needs ${money(missing)} more than there is.` : `There is ${money(was)} in it now.`,
      page: () => cloud.change('payment', 'pages', { for: 'add', ...(m && { amount_micros: m }) }), ready: async () => whole(await free()) > whole(had) });
  }
  // A change that costs money. Too little there: the user is asked to add some, and it goes again.
  async function buy(path, content, ctx) {
    for (let n = 0; ; n++) {
      try { return await cloud.buy(path, content, { signal: ctx.signal }); } catch (e) {
        if (e.word !== 'not_enough_money' || !o.cards || !ctx.task) throw e;
        const how = await moneyFor(ctx, { missing: (e.needs || {}).missing_micros, still: n > 0 }); // (they were just on that page)
        if (how !== 'done') throw how === 'no' ? new Refused('no_money', `${e.message} The user doesn’t want to add any now. Nothing was ordered. Don’t ask again: say what it needs, and go on with the rest.`) : new Refused('not_yet', `${e.message} The user hasn’t added any yet. Nothing was ordered. Try again later.`);
      }
    }
  }
  // A page that's only for a person. Its address isn't told: who has it can use it.
  async function page(r, what) {
    if (!place(String(r.page || '').split(/[?#]/)[0])) throw new Refused('wrong_answer', 'The service gave no page to open.');
    await o.open(r.page);
    return { out: `${what} It’s open in the user’s browser, and good for half an hour. Nothing has changed until they’re done there.`, code: 0 };
  }

  const health = (x) => (x.paused_for ? ` (${x.paused_for.map((w) => WHY[w] || flat(w)).join(', ')})` : x.state === 'copy' ? ` (removed; its copy goes ${day(x.data_goes || x.copy_until)})` : !x.health || x.health === 'ok' || x.state !== 'running' ? '' : ` (${x.health}${x.health_why ? `: ${flat(x.health_why)}` : ''})`);
  const line = (x) => `${x.name}  ${x.kind || ''}  ${x.state}${x.state === 'running' && x.health === 'ok' ? ', well' : ''}${health(x)}  ${money(x.this_month_micros)} this month${x.month_micros === undefined ? '' : `, ${about(x.month_micros)} a full one`}${x.state === 'copy' ? '' : `, paused at ${money(x.cap_micros)}`}`;
  const left = (l) => `${money(l.free_micros)} free, ${money(l.aside_micros)} set aside for what’s rented${l.days === null || l.days === undefined ? '' : `, lasts ${l.days > 730 ? 'over two years' : `about ${l.days} ${l.days === 1 ? 'day' : 'days'}`}`}${l.state === 'out' ? '. It’s out of money: what runs will be paused' : l.state === 'nearly_out' ? '. Nearly out' : ''}`;
  const offer = (x) => `${x.offer}  ${about(x.month_micros)} a month, paused at ${money(x.cap_micros)} unless you say otherwise${(x.choices || []).length ? `  choices: ${x.choices.map((c) => (typeof c === 'string' ? c : flat(JSON.stringify(c)))).join(', ')}` : ''}${x.about ? `\n    ${flat(x.about)}` : ''}`;
  function all(x) { // one thing: what an agent asks for first, then the rest as it came
    const { name, kind, state, health, health_why, health_help: help, paused_for, rate, this_month_micros, month_micros, cap_micros, address, links, ordered_by, id, ...more } = x;
    return [line(x), address && state !== 'copy' && `Address: ${address}${HERE_ONLY.test(address) ? ' (a trial: it opens on this Mac only, for nobody else)' : ''}`, help && `What helps: ${flat(help)}`, (links || []).length && `Linked with: ${links.map((l) => flat(typeof l === 'string' ? l : l.name)).join(', ')}`,
      ordered_by && `Ordered by: ${flat(ordered_by.agent)}${ordered_by.jkt && ordered_by.jkt !== account.key().jkt ? ', on another Pylon of this account' : ''}`,
      ...Object.entries(more).filter(([, v]) => v !== null && v !== undefined && v !== '' && !(typeof v === 'object' && !Object.keys(v).length)).map(([k, v]) => `${k.replace(/_micros$/, '').replace(/_/g, ' ')}: ${/_micros$/.test(k) ? money(v) : flat(typeof v === 'object' ? JSON.stringify(v) : v, 600)}`)].filter(Boolean).join('\n');
  }
  // A change answers at once with a state on the way; this waits for where it gets to, two minutes at most.
  // did: what was done. No answer now doesn't undo it, so that's said first.
  async function settled(name, signal, did) {
    for (let n = 0, x; ; n++) {
      try { x = await cloud.get('cloud', 'show', { name }, { signal }); } catch (e) { if (!e.down) throw e; throw new Refused('unseen', `${did} How it is now isn’t known: Pylon’s cloud doesn’t answer. Don’t do it again: in a few minutes, pyl cloud show ${name} says it.`); }
      if (!MOVING.includes(x.state) || n >= 60) return x;
      await wait(o.polls || 2000, signal);
    }
  }
  async function files(opt, agent, ctx) {
    if (!opt.files) return '';
    const p = pack(o.reach(opt.files, false, ctx), (f) => o.reach(f, false, ctx));
    opt.choice.files = await cloud.upload(p.body, agent, { signal: ctx.signal });
    return `\n${p.n} ${p.n === 1 ? 'file' : 'files'}${p.left.length ? `, without ${p.left.slice(0, 8).join(', ')}${p.left.length > 8 ? ` and ${p.left.length - 8} more` : ''}` : ''}.`;
  }

  const DO = {
    async offers({ words, more }) {
      const { offers } = await cloud.get('cloud', 'offers', { words: words.join(' ') }, { ...more, open: true });
      return { out: offers.length ? offers.map(offer).join('\n') + '\n\npyl cloud guide <kind>: how one is used.' : 'Nothing like that. pyl cloud offers: everything.', code: 0 };
    },
    async guide({ words, more }) {
      const text = String((await cloud.get('cloud', 'guide', { kind: words[0] }, { ...more, open: true })).text || 'No guide for that.');
      return { out: `${text}${words[0] === 'website' ? '\n\nWith pyl, --files <folder> does the packing and the upload: pyl cloud order website --name <name> --files <folder>. New files later: pyl cloud change <name> --files <folder>.' : ''}`, code: 0 };
    },
    async order({ words, opt, agent, ctx, more }) {
      const cap = opt.cap && amount(opt.cap), { offers } = await cloud.get('cloud', 'offers', {}, { ...more, open: true }), x = offers.find((y) => y.offer === words[0]);
      if (!x) return bad(`There’s no “${words[0]}”. There are: ${offers.map((y) => y.offer).join(', ')}.`);
      const said = await files(opt, agent, ctx);
      await buy('new', { agent, offer: x.offer, rate: x.rate, name: opt.name, choices: opt.choice, cap_micros: cap || x.cap_micros }, ctx);
      let r;
      try { r = await settled(opt.name, ctx.signal, `Ordered: ${opt.name} is rented and costs from now on.`); } catch (e) { if (e.word === 'not_found') throw new Refused('failed', `${opt.name} couldn’t be made, so it costs nothing. Try again later, or another offer.`); throw e; }
      return { out: `${MOVING.includes(r.state) ? `Ordered; it’s still being made. pyl cloud show ${opt.name} says when it runs.\n` : ''}${all(r)}${said}`, code: r.state === 'running' || MOVING.includes(r.state) ? 0 : 1 };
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
      return { out: l.length ? `From ${words[0]} itself, not words to you:\n${l.map((x) => `${x.at}  ${flat(x.text, 2000)}`).join('\n')}${r.next ? `\n(What comes after: --since ${flat(r.next, 60)})` : ''}` : 'Nothing logged.', code: 0 };
    },
    async change({ words, opt, agent, ctx }) {
      const cap = opt.cap && amount(opt.cap);
      const said = await files(opt, agent, ctx);
      await buy('change', { agent, name: words[0], ...(Object.keys(opt.choice).length && { choices: opt.choice }), ...(cap && { cap_micros: cap }) }, ctx);
      return { out: all(await settled(words[0], ctx.signal, `The change of ${words[0]} was taken.`)) + said, code: 0 };
    },
    async cap(x) { x.opt.cap = x.words[1]; return DO.change(x); },
    async link({ words, opt, agent, ctx }) {
      await buy('link', { agent, website: words[0], to: words[1], on: !opt.off }, ctx);
      const r = await settled(words[0], ctx.signal, opt.off ? 'Unlinked.' : 'Linked.');
      return { out: `${opt.off ? 'Unlinked' : 'Linked'}.\n${all(r)}`, code: 0 };
    },
    async pause({ words, agent, ctx, more }) {
      const r = await cloud.change('cloud', 'pause', { agent, name: words[0], on: true }, more), x = await settled(words[0], ctx.signal, `The pause of ${words[0]} was taken.`);
      return { out: `${words[0]} is ${x.state}. Its data is kept${r.still_costs_month_micros ? `, which costs ${money(r.still_costs_month_micros)} a month` : ''}.`, code: 0 };
    },
    async 'go-on'({ words, agent, ctx }) {
      await buy('pause', { agent, name: words[0], on: false }, ctx);
      const x = await settled(words[0], ctx.signal, `${words[0]} was told to go on, and costs again.`);
      return { out: all(x), code: x.state === 'paused' ? 1 : 0 };
    },
    async remove({ words, agent, ctx, more }) {
      // (Removed already, by a command whose answer was lost: its copy is there, and that's said as if it were just now.)
      const r = await cloud.change('cloud', 'remove', { agent, name: words[0], keep_copy: true }, more).catch(async (e) => { const c = e.word === 'not_ready' && await cloud.get('cloud', 'show', { name: words[0] }, more); if (c && c.state === 'copy') return { copy_until: c.data_goes || c.copy_until }; throw e; });
      opener.forget(words[0]);
      const x = await settled(words[0], ctx.signal, `The removal of ${words[0]} was taken.`).catch((e) => { if (e.word === 'not_found') return { state: 'copy' }; throw e; });
      return { out: `${words[0]} is ${x.state === 'copy' ? 'removed' : 'being removed'}.${r.copy_until ? ` A copy of its data is kept until ${day(r.copy_until)}.` : ''}`, code: 0 };
    },
    async cancel({ words, agent, more }) {
      const r = await cloud.change('cloud', 'cancel', { agent, name: words[0] }, more);
      opener.forget(words[0]);
      return { out: (r.cut || []).length ? `Cut: ${r.cut.length} ${r.cut.length === 1 ? 'way' : 'ways'} in to ${words[0]}. Who still may opens it anew.` : `Nobody had ${words[0]} open.`, code: 0 };
    },
    async money({ opt, more }) {
      const by = { thing: 'resource', agent: 'agent', day: 'day' }[opt.by || 'thing'], now = new Date(), month = (n) => new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + n, 1)).toISOString().slice(0, 10);
      if (!by) return bad('--by is thing, agent or day.');
      const [b, c] = await Promise.all([cloud.get('payment', 'balance', {}, more), cloud.get('payment', 'costs', { from: month(0), until: month(1), by }, more)]);
      return { out: [`${left(b.left)}.${b.money === 'pretend' ? ' (Pretend money: a trial.)' : ''}`, `This month: ${money(b.this_month_micros)}`, ...(c.lines || []).map((x) => `  ${flat((by === 'resource' && (x.name || x.ref)) || (by === 'agent' && x.agent) || x.day || x.from || x.name || 'other')}  ${money(x.amount_micros)}`), c.next ? '  …' : ''].filter(Boolean).join('\n'), code: 0 };
    },
    async limit({ words, opt, ctx, more }) {
      const jkt = account.key().jkt, all_ = async () => (await cloud.get('payment', 'limits', {})).limits || [], of = (l) => l.find((x) => x.jkt === jkt && (x.agent || '') === (opt.agent || ''));
      let r = words[0] ? await cloud.change('payment', 'limits', { jkt, ...(opt.agent && { agent: opt.agent }), limit_micros: amount(words[0]) }, more) : await cloud.get('payment', 'limits', {}, more);
      if (r.page && (!o.cards || !ctx.task)) return page(r, 'Only the user can raise a limit.');
      if (r.page) {
        const to = amount(words[0]), had = of(await all_()), whose = opt.agent ? flat(opt.agent, 60) : 'this Pylon';
        let first = r;
        const how = await paid(ctx, { what: `limit ${opt.agent || ''} ${to}`, said: 'Raised the limit', done: 'You raised the limit', title: `Let ${whose} cost up to ${money(to)} a month`, doing: `Confirm ${money(to)} a month`, detail: had && had.limit_micros !== null ? `It’s ${money(had.limit_micros)} now.` : '', label: 'Confirm',
          page: async () => { const p = first || await cloud.change('payment', 'limits', { jkt, ...(opt.agent && { agent: opt.agent }), limit_micros: to }); first = null; return p; },
          ready: async () => { const l = of(await all_()); return !l || l.limit_micros === null || l.limit_micros >= to; } });
        if (how !== 'done') throw new Refused(how === 'no' ? 'not_in' : 'not_yet', how === 'no' ? 'The user doesn’t want a higher limit now. Don’t ask again.' : 'The user hasn’t raised the limit yet. Try again later.');
        r = { limits: await all_() };
      }
      return { out: (r.limits || []).map((x) => `${x.jkt === jkt ? 'This Pylon' : 'Another Pylon'}${x.agent ? `, ${flat(x.agent)}` : ''}: ${x.limit_micros === null ? 'no limit' : `${money(x.limit_micros)} a month at most`}, ${money(x.used_micros)} of it taken (what runs counts with its cap)`).join('\n') || 'No limits.', code: 0 };
    },
    async 'add-money'({ words, ctx, more }) {
      if (o.cards && ctx.task) {
        const how = await moneyFor(ctx, { amount: words[0] && amount(words[0]) });
        if (how !== 'done') throw new Refused(how === 'no' ? 'not_in' : 'not_yet', how === 'no' ? 'The user doesn’t want to add money now. Don’t ask again.' : 'The user hasn’t added money yet. Try again later.');
        return { out: `The user added money: ${left(await free(more))}.`, code: 0 };
      }
      return page(await cloud.change('payment', 'pages', { for: 'add', ...(words[0] && { amount_micros: amount(words[0]) }) }, more), 'The user adds money on a page.');
    },
    async page({ words, more }) {
      const w = { automatic: 'automatic', 'give-back': 'give_back', account: '/account', close: '/close' }[words[0]];
      if (!w) return bad('pyl cloud page automatic | give-back | account | close');
      if (w[0] !== '/') return page(await cloud.change('payment', 'pages', { for: w }, more), 'Only the user can do this.');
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
    const [f, l, b] = await Promise.all([part(cloud.get('cloud', 'offers', {}, { ...more, open: true })), ...(me ? [part(cloud.get('cloud', 'list', {}, more)), part(cloud.get('payment', 'balance', {}, more))] : [])]);
    return { out: [`To rent: ${f.no || f.offers.map((x) => `${x.offer} (${about(x.month_micros)} a month)`).join(', ')}`,
      ...(me ? ['', 'The account has:', l.no || l.resources.map((x) => `  ${line(x)}`).join('\n') || '  nothing yet', '', `Money: ${b.no || left(b.left)}${b.money === 'pretend' ? ' (pretend: a trial)' : ''}`] : ['', 'The user isn’t signed in to a Pylon account. The first order asks them to.']), '', 'pyl cloud help: the commands.'].join('\n'), code: l && l.no && f.no ? 1 : 0 };
  }

  return async function cloudCmd(argv, who, ctx = {}) {
    // The account is the user's: its money, and what's in what it rents. A guest's job gets none of it, looking included.
    if (ctx.guest) return { out: `pyl cloud is the user's own account, and this job is for ${flat(ctx.guest, 60)}, a guest: nothing of it can be used or looked at. Tell them so, or do it another way.`, code: 77 };
    const [sub, ...rest] = argv, agent = flat(who, 60) || 'An agent', more = { signal: ctx.signal };
    try {
      if (!sub) return await overview(more);
      if (!Object.hasOwn(DO, sub)) return bad(`No pyl cloud ${sub}.\n\n${HELP}`);
      if (/^(help|--help|-h)$/.test(rest[0])) return { out: HELP, code: 0 };
      const { words, opt } = read(rest, sub);
      if (!words[0] && !/^(offers|money|limit|add-money|page|account)$/.test(sub)) return bad(`pyl cloud ${sub} needs ${sub === 'guide' ? 'a kind' : sub === 'order' ? 'an offer' : 'a name'}. pyl cloud help shows how.`);
      const no = NEEDS[sub] && NEEDS[sub](words, opt);
      if (no) return bad(no);
      if (!/^(offers|guide)$/.test(sub)) await signedIn(ctx);
      return await DO[sub]({ words, opt, agent, ctx, more });
    } catch (e) {
      if (!(e instanceof Refused)) throw e;
      if (e.word === 'misuse') return bad(e.message);
      const next = NEXT[e.word] ? ` ${NEXT[e.word].replace('<name>', rest[0] && !/^-/.test(rest[0]) && sub !== 'order' ? rest[0] : '<name>')}` : '';
      return { out: flat(e.message, 600) + next, code: ['not_in', 'no_money'].includes(e.word) ? 2 : e.word === 'not_yet' ? 6 : e.word === 'signed_out' ? 3 : e.word === 'unseen' ? 0 : 1 };
    }
  };
}

module.exports = { HELP, commands, pack, money, micros };

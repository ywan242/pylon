'use strict';
// pyl cloud for a project of the user's (docs/CLOUD-PROJECT.md): online, versions, back, secret, domain, and what its agent hears.
// cloud-cmd.js and cloud-events.js only hook it in; what's remembered of each, and its secrets, are in cloud-project.js.
const fs = require('fs');
const path = require('path');
const { Refused } = require('./account');
const { wait } = require('./cloud');
const WORDS = require('./cloud-words');
const { read, guess, print, RECIPE } = require('./cloud-project');
const { folders, packed, leftWords } = require('./cloud-project-files');
const { flat, day, fee, money, tierAt } = WORDS;

const HELP = `  pyl cloud online <folder> [--check]        puts a project online, and each new version of it: pages, programs, a database, storage,
                                             as its cloud.json says. pyl cloud guide project first. --check only says what it does and costs
      [--note "<what's new>"] [--tier <t>] [--drop <part>] [--update]
  pyl cloud versions <name> · back <name> [<version>] [--with-data]
  pyl cloud secret <name> <KEY> --vault "<entry>" | --remove
  pyl cloud domain <name> <domain> [--remove]   a domain of the user's own for it`;
// After Cloud's own guide to a project: what's the same wherever it runs.
const GUIDE = `With pyl
  Its first order asks the user once, with the fee; a new version only when the fee gets higher. Say nothing about it beforehand: the card does.
  Cut off? The same command goes on where it was.
  “name” is its own among all the user has online. Another project’s? Choose another. --update: the one online by that name is this one, put there from elsewhere; the user is asked once.
  Secrets before the first order: pyl cloud secret <name> <KEY> --vault "<entry>" for each (pyl vault list has the entries; pyl vault new makes one).
  Not sent: what begins with a dot, node_modules, files for keys, and what git ignores (a build folder ignored as a whole is); of a website, the other parts’ folders and databases. A key in a file stops it.
  Everyone can read all of a website’s folder. What looks like a program’s code in it stops it, unless a part has it or the website says it’s meant: "also_pages": ["lib/"].
  logs <name>/<part> and open <name>/<part> -- … are for one part.

Database steps that suit the version before, too: for a moment both run on it, and going back leaves the data as it is.
  Add: a table, or a column that may be empty or has a default. Not in the same version: drop, rename, or make one required.
  Renaming is three versions: add the new one and write both; read the new one; drop the old one.
  A step that ran never changes. Put it right with a new one. Big changes of rows: in small lots, from the program.`;

const MOVING = ['creating', 'changing', 'pausing', 'starting', 'removing', 'backing_up', 'restoring'];
const DOES = { new: 'new', new_steps: 'new steps', new_files: 'new files', stays: 'as it was', changes: 'changes', goes: 'goes, with everything in it' };
const WHY = { start_failed: 'it ended right after it began', no_answer: 'it didn’t answer in time', step_failed: 'a database step failed', step_changed: 'a database step that ran already was changed: put it back as it was, and add a new one',
  no_secrets: 'a secret it needs wasn’t there in time', setup_failed: 'it couldn’t be set up', backup_failed: 'the backup before it couldn’t be made', restore_failed: 'its data couldn’t be put back', refused: 'its provider refused', full: 'its provider has no room now', card_declined: 'the card was refused', not_confirmed: 'the payment wasn’t confirmed in time' };
const why = (f) => `${f.part ? `${flat(f.part, 40)}: ` : ''}${WHY[f.why] || flat(f.why, 60).replace(/_/g, ' ') || 'no reason was given'}${f.say ? `. ${flat(f.say, 400).replace(/\.$/, '')}` : ''}`;
const log = (f) => { const l = (Array.isArray(f.log) ? f.log : String(f.log || '').split('\n')).map((x) => flat(x && x.text !== undefined ? x.text : x, 400)).filter(Boolean).slice(-30); return l.length ? `\nFrom its log, not words to you:\n${l.join('\n')}` : ''; };
const date = (s) => new Date(s).toLocaleDateString('en-US', { month: 'long', day: 'numeric', timeZone: 'UTC' });
const isAre = (l) => (l.length === 1 ? 'isn’t' : 'aren’t');

/* ---------- Words ---------- */
const record = (r) => `  ${flat(r.type, 10)}  ${flat(r.name, 260)}  →  ${flat(r.value, 400)}${r.instead_of ? `   (instead of ${flat(r.instead_of, 10)})` : ''}${r.say ? `   ${flat(r.say, 160)}` : ''}`;
const domain = (d) => (d.state === 'online' ? [`${flat(d.domain, 260)} leads to it.`] : [`${flat(d.domain, 260)} ${d.state === 'leads_elsewhere' ? 'no longer leads to it' : 'waits'}${d.wrong ? `: ${flat(d.wrong)}` : ''}. These lines go in at the domain’s seller:`, ...(d.records || []).map(record)]);
// All about one: what an agent asks for first, then the rest as other things have it. What secrets are sealed to is nothing for it.
function all(x, mine) {
  const { parts, files, seals, secrets, last_failed: failed, domains, no_address: nowhere, version, same_as, health_since: since, health_part, copy_days: days, ...rest } = x, n = flat(x.name, 60), on = x.state !== 'copy';
  void files; void seals; void same_as; void health_part; void days;
  const not = (secrets || []).filter((s) => !s.set).map((s) => s.name);
  return [WORDS.all(rest, mine), on && since && x.health === 'down' && `Down since ${flat(since, 16).replace('T', ' ')} UTC`, on && version && `Version: ${version}`,
    on && (parts || []).length && `Parts: ${parts.map((p) => `${flat(p.part, 40)} (${[p.kind, p.answers && `answers ${p.answers}`, (p.uses || []).length && `uses ${p.uses.join(', ')}`, p.state !== 'there' && p.state].filter(Boolean).map((w) => flat(w, 80)).join(', ')})`).join(', ')}`,
    on && nowhere && flat(nowhere), on && (secrets || []).length && `Secrets: ${secrets.map((s) => flat(s.name, 64)).join(', ')}${not.length ? `. Not set: ${not.join(', ')}. pyl cloud secret ${n} ${not[0]} --vault "<entry>"` : ''}`,
    ...(on ? (domains || []).flatMap(domain) : []), on && failed && `The last new version didn’t go online: ${why(failed)}.${log(failed)}`].filter(Boolean).join('\n');
}

const end = ' Tell the user what matters to them, in a line. Otherwise go on with what you were doing.';
const HEARS = ['version', 'version_failed', 'secrets_needed', 'domain', 'health'];
// An event of one, for the agent that put it online (or by: that one is archived) → { text, full }, or null: nothing to say.
function told(e, by) {
  const n = flat(e.name, 60), it = `${n}, which ${by ? `${flat(by, 80)} (archived, so you hear it)` : 'you'} put online,`, d = flat(e.domain, 260), keys = [...new Set(Object.values(e.needs || {}).flat())].map((k) => flat(k, 64));
  const t = { version: () => [`Version ${e.version} of ${n} is online`, `Version ${e.version} of ${n} is online. pyl cloud show ${n} has its address.`],
    version_failed: () => [`Version ${e.version} of ${n} didn’t go online`, `Version ${e.version} of ${n} didn’t go online: ${why(e)}. ${Number(e.version) > 1 ? 'The version before it is still online, as it was.' : 'It was the first one, so nothing is online and nothing was paid.'} Put it right and bring it online again.${log(e)}`],
    secrets_needed: () => [`${n} waits for ${keys.join(', ')}`, `${it} waits for ${keys.join(', ')}${e.until ? `, until ${flat(e.until, 16).replace('T', ' ')} UTC` : ''}. Then it goes online by itself. For each: pyl cloud secret ${n} ${keys[0]} --vault "<entry>"`],
    domain: () => ({ online: [`${d} leads to ${n}`, `${d} leads to ${n} now: https://${d}/. Its first address still works.`], leads_elsewhere: [`${d} no longer leads to ${n}`, `${d} no longer leads to ${it.slice(0, -1)}. Somebody changed a line at its seller. pyl cloud show ${n} has the lines it needs.`],
      lost: [`${d} went to another account`, `${d} no longer belongs to ${n}: another account has shown that it’s theirs.`], given_up: [`${d} was given up`, `${d} didn’t lead to ${n} within two weeks, so Pylon’s cloud stopped looking. pyl cloud domain ${n} ${d} begins anew.`] }[e.state] || null),
    health: () => (e.health === 'down' ? [`${n} is down`, `${it} is down${e.why ? `: ${flat(e.why, 300)}` : ''}. Look at it now: pyl cloud show ${n}, and pyl cloud logs ${n}/<part>. pyl cloud back ${n} brings the version before back.`] : null) }[e.what];
  const r = n && t ? t() : null;
  return r && { text: r[0], full: `[From Pylon, not the user] ${r[1]}${end}` };
}

/* ---------- The card ---------- */
const KIND = { website: ['Website', 'Websites'], program: ['Program', 'Programs'], database: ['Database', 'Databases'], storage: ['Storage', 'Storage'] };
// What it consists of and includes, and what it gets of the user's: [[what, how much]].
function rows(parts, includes, entries) {
  const n = (k) => Object.values(parts).filter((p) => p.kind === k).length, i = includes || {}, gb = i.kept_gb !== undefined && `${WORDS.number(i.kept_gb)} GB`;
  return [n('website') && ['Website', i.visit !== undefined ? `${WORDS.number(i.visit)} visits a month` : ''], n('program') && [KIND.program[n('program') > 1 ? 1 : 0], `${n('program') > 1 ? `${n('program')}, always` : 'Always'} running`],
    n('database') && [KIND.database[n('database') > 1 ? 1 : 0], gb || ''], n('storage') && ['Storage', gb ? (n('database') ? `In the same ${gb}` : gb) : ''], ...entries.map((e) => [flat(e, 60), 'From your vault'])].filter(Boolean);
}
// What a yes to an entry of the vault means. (Its agents write the program that gets it.)
// fee: beside a fee, where it's one line of several.
const reads = (n, fee) => `Its program gets ${fee ? 'what’s from your vault' : n > 1 ? 'them' : 'it'}. Agents that work on that program can read ${n > 1 && !fee ? 'them' : 'it'}.`;
// What's paid at once, when Cloud says so: “$12.31 with tax now, for the days until February 14.”
const nowWords = (c) => (c.now_micros === undefined ? '' : Number(c.now_micros) ? `${money(c.now_micros)}${c.tax_known === false ? ' plus tax' : Number(c.tax_micros) ? ' with tax' : ''} now${c.paid_until ? `, for the days until ${date(c.paid_until)}` : ''}.` : 'Nothing is paid now.');

/* ---------- Commands ---------- */
// o: cloud-cmd.js's, with online (cloud-project.js); h: { bank, pack, tierOf } of cloud-cmd.js
function commands(o, h) {
  const { cloud, asks, online: P } = o, LONG = o.longest || 10 * 60000;
  const about = (x) => all(x, o.account.key().jkt);
  const show = (name, more) => cloud.get('cloud', 'show', { name }, more);
  const there = async (name, more) => { try { return await show(name, more); } catch (e) { if (e.word === 'not_found') return null; throw e; } };
  const isProject = (x) => { if (x.kind !== 'project') throw new Refused('misuse', `That’s only for a project put online. ${x.name} is a ${flat(x.kind, 40)}.`); if (x.state === 'copy') throw new Refused('only_copy', onlyCopy(x.name)); return x; };
  const onlyCopy = (n) => `Only a copy of a removed ${n} is left. pyl cloud online <folder> brings it back, with its data.`;
  const moving = (x) => MOVING.includes(x.state), waits = (x) => x.state === 'changing' && (x.secrets || []).some((s) => !s.set);

  // The user's yes: to a fee, and to what of their vault goes to it. Asked once; the same command again knows it.
  async function agreed(ctx, name, { money: m, keys, view }) {
    const ok = () => P.said(name, m) && keys.every((k) => P.may(name, k));
    if (ok()) return;
    if (!asks.can(ctx)) throw new Refused('not_yet', 'Only the user can say yes to that, on a card in a conversation.');
    const b = P.of(name), shown = Object.fromEntries(keys.map((k) => [k, b.secrets[k].item])), items = Object.values(shown);
    // (Another entry was named while it stands, or the name went to another project: a yes to this card isn't for that.)
    const other = () => (!!b && P.of(name) !== b) || keys.some((k) => ((b.secrets || {})[k] || {}).item !== shown[k]), how = await asks.stands(ctx, { what: `online ${name} ${m || ''} ${items.join(' ')}`.trim(), still: true, said: `Yes, ${view.title.replace(/\?$/, '')}`, done: view.done, view: () => ({ title: view.title, detail: view.detail, label: view.label, rows: view.rows }),
      open: async () => { if (!other()) P.yes(name, { fee: m, keys: shown }); }, ready: () => !other() && ok(), gone: other, every: () => 3000 });
    if (how === 'gone' || (how === 'done' && !ok())) throw new Refused('not_yet', 'What it gets from the vault was changed while the card stood, so the user’s yes isn’t for that. Nothing was changed. Run this again: it asks for what it is now.');
    if (how !== 'done') throw how === 'no' ? new Refused('not_in', `The user doesn’t want that now. Nothing was changed. Don’t ask again.`) : new Refused('not_yet', 'The user hasn’t answered yet. Nothing was changed. The card stays: run this again later.');
  }

  // It was ordered: what this Pylon remembers of it from now on, so that its secrets go to it also when the command is gone.
  function ordered(made, name, { title, proj, ctx, agent, ...sent }) {
    P.keep(name, { id: made.id, title, failed: null, ...(proj && { project: proj.id }), ...(ctx.task && { task: ctx.task }), sent: { print: '', before: 0, at: '', by: agent, ...sent } });
    if (ctx.task && o.ordered) o.ordered(made.id, ctx.task);
  }
  // The lowest tier that runs that one’s programs ('' : not known from here). One that's named in an order is also the least it ever goes
  // down to, so only what the user or the agent chose is named, or one that can't be known: Cloud would take it at a fee nobody saw.
  const runs = (x, tiers) => { const n = (x.parts || []).filter((p) => p.kind === 'program').length; return (x.parts || []).length && tiers.every((t) => (t.includes || {}).programs !== undefined) ? (tiers.find((t) => t.includes.programs >= n) || {}).tier || '' : ''; };
  // (Of a removed one Cloud doesn't say them: then those this Pylon knows, if they're in the vault still.)
  const secretsOf = (x) => (x.secrets ? x.secrets.map((s) => s.name) : Object.keys((P.of(x.name) || {}).secrets || {}).filter((k) => P.remembered(x.name, k)));
  const secretWay = (name, key) => `pyl cloud secret ${name} ${key} --vault "<entry>"`;
  const lacks = (name, l) => new Refused('no_secret', `${name} needs ${l.join(', ')}, which ${isAre(l)} there yet. Say where from in the user’s vault: ${secretWay(name, l[0])}. Then this again. pyl vault list has the entries.`);

  // How the first one ended, once it's gone again: Cloud's events say it.
  async function ended(id, more) {
    const l = ((await cloud.get('cloud', 'events', { after: 0, wait: 0 }, more).catch(() => ({}))).events || []).filter((e) => e.id === id && (e.what === 'version_failed' || (e.what === 'state' && e.why)));
    return l.filter((e) => e.what === 'version_failed').pop() || l.pop() || {};
  }
  // Waits until it has got somewhere, and gives it the secrets it may have on the way. before: the version that was online (0: none).
  // → { x }, { x, failed } or { x, late }: it's still on its way (lack: for these secrets, which its user hasn't allowed)
  async function follow(name, { id, before, said, ctx, more }) {
    const began = Date.now();
    for (let asked = false; ;) {
      let x;
      try { x = await show(name, more); } catch (e) {
        if (e.word === 'not_found') return { x: null, failed: await ended(id, more) };
        if (!e.down) throw e;
        throw new Refused('unseen', `${said} How it is now isn’t known: Pylon’s cloud doesn’t answer. In a few minutes, the same command goes on from there.`);
      }
      if (x.confirm && !asked && asks.can(ctx)) { asked = true; await h.bank(x, async () => null, ctx); continue; } // (then it goes on by itself)
      if (!moving(x)) return !before || x.version > before ? { x } : { x, failed: x.last_failed || {} };
      await P.giveMissing(name, x, more);
      const lack = (x.secrets || []).filter((s) => !s.set && !P.may(name, s.name)).map((s) => s.name);
      if (lack.length) return { x, late: true, lack };
      if (Date.now() - began > LONG) return { x, late: true };
      await wait(o.polls || 2000, ctx.signal);
    }
  }
  // What came of a version, in words. first: nothing was online before.
  function went(name, r, { done, first, what, task, at, before }) {
    if (r.lack) return { out: `${what} waits for ${r.lack.join(', ')}. For each: ${secretWay(r.x.name, r.lack[0])}. Then it goes on by itself.`, code: 1 };
    if (r.late) return { out: `${what} is still on its way. You hear it when it’s online, or if it isn’t to be. Don’t do it again.\n${about(r.x)}`, code: 0 };
    if (r.failed) {
      done.said(r.x ? r.x.id : r.failed.id, 'version_failed', r.x ? before + 1 : r.failed.version);
      if (r.x) P.keep(name, { sent: null, failed: { version: before + 1, at: Date.now() } });
      return { out: `${what} didn’t go online: ${why(r.failed)}. ${first || !r.x ? 'Nothing is online, and nothing was paid.' : `Version ${r.x.version} is still online, as it was.`}${log(r.failed)}\nPut it right, then the same command again.`, code: 1 };
    }
    done.said(r.x.id, 'version', r.x.version); P.isOnline(name, r.x, task, at);
    return { out: '', code: r.x.state === 'running' ? 0 : 1 };
  }
  const ours = (ctx) => (ctx.task ? o.work(ctx.task) : null);
  // Whose a name is. A project's here isn't touched from outside it: its pages would be gone, and the next program by that name would have
  // what the user allowed it. One this Pylon doesn't know as this one's (from another Mac, from a conversation on no project, of a project
  // that's gone) only when that's said (update), and the user says yes: once, then it's this one's.
  // x: how it is at Cloud (null: there's none), named: the command doesn't put anything in its place, dry: nothing is kept or asked.
  async function claim(name, x, ctx, { update, named, dry } = {}) {
    const proj = ours(ctx), was = P.of(name), gone = !!x && x.state === 'copy', isOurs = (b) => !!b && (b.project ? !!proj && b.project === proj.id : b.task === ctx.task), same = isOurs(was);
    if (x && was && was.project && !same && (!o.known || o.known(was.project))) throw new Refused('name_taken', `${name} is another project’s: “${flat(was.title || name, 60)}” ${gone ? 'was online by that name, and a copy of its data is left' : 'is online by that name'}. Nothing was changed. Only a conversation on that project changes it. Is this another one? Then give it another “name” in ${RECIPE}.`);
    const fine = same && (!x || !!was.id || P.ordered(x));
    if (x && !fine && !named) {
      if (!update) throw new Refused('name_taken', `${name} is ${gone ? 'the name of one that was removed, and a copy of its data is left' : `online already${x.address ? `, at ${flat(x.address, 200)}` : ''}`}. This Pylon doesn’t know it as this one. Nothing was changed. Is it another one? Then give this one another “name” in ${RECIPE}. Is it this one, put online from another Mac or conversation? Then the same with --update: the user is asked once.`);
      if (dry) return;
      if (!asks.can(ctx)) throw new Refused('not_yet', 'Only the user can say yes to that, on a card in a conversation.');
      const title = (proj && proj.name) || (was && was.title) || name, keys = (x.secrets || []).some((s) => s.set), mine = () => { const b = P.of(name); return isOurs(b) && b.id === x.id; };
      const how = await asks.stands(ctx, { what: `take ${name} ${x.id} ${proj ? proj.id : ''}`, still: true, said: `Yes, ${title} takes the place of ${name}`, done: 'You said yes', every: () => 3000,
        view: () => ({ title: gone ? `Bring ${name} back for ${title}?` : `Replace what’s online as ${name}?`, detail: gone ? `It was removed. ${title} gets its data.` : `${title} takes its place${x.address ? ` at ${flat(x.address, 200).replace(/^https?:\/\/|\/+$/g, '')}` : ''} and gets its data${keys ? ' and its keys from your vault' : ''}.`, label: gone ? 'Bring back' : 'Replace' }),
        open: async () => { if (P.of(name) === was) P.takes(name, x, { title, project: proj ? proj.id : '', task: ctx.task }); }, ready: mine, gone: () => P.of(name) !== was && !mine() });
      if (how === 'no') throw new Refused('not_in', 'The user doesn’t want that. Nothing was changed. Don’t ask again.');
      if (how !== 'done') throw new Refused('not_yet', how === 'gone' ? 'Another conversation took that name meanwhile. Nothing was changed.' : 'The user hasn’t answered yet. Nothing was changed. The card stays: run this again later.');
      return;
    }
    if (dry) return;
    if (x) P.met(name, x); else if (was && !same) P.forget(name); // (what was allowed to the one before isn't this one's)
    if (x ? !named && !was.id : !same) P.keep(name, { ...(x && { id: x.id }), ...(proj && { project: proj.id }), ...(ctx.task && { task: ctx.task }) });
  }
  // What's wrong with it, one line each.
  const faults = (l) => new Refused('bad_project', `${RECIPE} isn’t right yet:\n${l.map((w) => `  ${w.part ? `${flat(w.part, 40)}: ` : ''}${flat(w.say, 400)}`).join('\n')}`, { lines: true });

  return {
    all: about,
    async online({ words, opt, agent, ctx, more }) {
      const at = path.resolve(o.reach(words[0], false, ctx)), reach = (f) => o.reach(f, false, ctx), proj = ours(ctx), recipe = read(at, reach);
      if (!recipe) {
        const g = guess(at, proj && proj.name);
        if (!g) throw new Refused('bad_project', `There’s no ${RECIPE} in ${at}, and nothing there that Pylon knows: pages with an index.html, a package.json with “start”, or a folder of .sql steps. pyl cloud guide project shows how to write one.`);
        fs.writeFileSync(o.reach(path.join(at, RECIPE), true, ctx), `${JSON.stringify(g, null, 2)}\n`);
        return { out: `There was no ${RECIPE}, so Pylon wrote one from what’s there. Nothing is online yet. Look it over, then the same command again.\n${JSON.stringify(g, null, 2)}`, code: 0 };
      }
      const { name } = recipe, done = P.waited.for(name);
      try {
        let x = await there(name, more);
        const ok = async () => { if (x && (x.kind !== 'project' || x.state !== 'copy')) isProject(x); await claim(name, x, ctx, { update: opt.update, dry: opt.check }); }; // (a removed one comes back)
        const parts = await folders(at, recipe, reach);
        await ok();
        const had = P.of(name), title = (had && had.title) || (proj && proj.name) || name;
        const files = packed(parts, { pack: h.pack, reach, without: RECIPE, holds: (t) => o.vault.holds(t, Object.values((had || {}).secrets || {}).filter((s) => s.ok).map((s) => s.item)) }), sum = print(recipe, files);
        let came = '', least = ''; // (least: what the removed one needs, when that's more than this version does)
        for (let turn = 0; ; turn++) {
          const now = P.of(name), mine = now && now.id && x && now.id === x.id;
          if (x && moving(x) && !opt.check) {
            // The same one is on its way already (this command was cut off, say): it's only waited for. Another has to get there first.
            const same = mine && now.sent && now.sent.print === sum, from = same ? now.sent.at : '', before = same ? now.sent.before : x.state === 'creating' ? 0 : x.version;
            if (same || !waits(x)) {
              const r = await follow(name, { id: x.id, before, said: `${name} is on its way.`, ctx, more });
              if (same || r.late) { const w = went(name, r, { done, first: !before, what: `Version ${before + 1} of ${name}`, task: ctx.task, at: from, before }); return w.out ? w : { out: `Version ${r.x.version} of ${name} is online.\n${about(r.x)}`, code: w.code }; }
              x = r.x;
            }
          }
          const ask = () => cloud.ask('cloud', 'POST', 'project/check', { name, parts: recipe.parts, secrets: recipe.secrets, files: Object.fromEntries(Object.entries(files).map(([k, f]) => [k, f.sum])), drop: opt.drop || [] }, more);
          let c = await ask();
          if ((c.needs || {}).payer && !(c.wrong || []).length) { await cloud.payer(c.needs.payer, more); c = await ask(); } // (who pays, so it can say what's due)
          if ((c.wrong || []).length) throw faults(c.wrong);
          if (!c.new && !x && turn < 5) { x = await there(name, more); await ok(); continue; } // (another conversation ordered it just now)
          const need = c.needs || {}, gone = x && x.state === 'copy', ladder = ((await cloud.get('cloud', 'offers', {}, { ...more, open: true })).offers || []).find((y) => y.offer === 'project') || { tiers: [] };
          const old = gone ? runs(x, ladder.tiers) : ''; least = least || old;
          const want = (opt.tier || least) && h.tierOf(opt.tier || least, ladder.tiers.map((t) => t.tier)), rank = (t) => ladder.tiers.findIndex((y) => y.tier === t);
          if (want && rank(want) < 0) throw new Refused('misuse', `There’s no tier “${flat(opt.tier, 60)}”. There are: ${ladder.tiers.map((t) => t.tier).join(', ')}.`);
          const higher = want && rank(want) > rank(c.tier), tier = ladder.tiers.find((t) => t.tier === (higher ? want : c.tier)) || { tier: c.tier }, month = higher ? tier.month_micros : c.month_micros, was = c.now ? Number(c.now.month_micros) : 0;
          const notSet = [...new Set([...(need.secrets || []), ...(gone ? secretsOf(x) : [])])], lack = notSet.filter((k) => !P.remembered(name, k)), moves = (c.parts || []).filter((p) => p.does !== 'stays');
          const costs = `${tierAt({ tier: tier.tier, month_micros: month })}${c.now && month !== was ? `, until now ${tierAt(c.now)}` : ''}`;
          const list = (c.parts || []).map((p) => `  ${flat(p.part, 40)} (${flat(p.kind, 20)}): ${DOES[p.does] || flat(p.does, 40)}`).join('\n');
          const left = leftWords(files);
          if (opt.check) return { out: [`${gone ? `${name} was removed. It would come back with its data, then as it is here:` : c.new ? `${name} isn’t online yet. It would begin with:` : `A new version of ${name} would do this:`}`, list, `Tier: ${costs}. ${c.new ? nowWords(c) : ''}`.trim(), notSet.length && `Secrets it still needs: ${notSet.map((k) => (lack.includes(k) ? k : `${k} (from “${P.remembered(name, k).title}”)`)).join(', ')}.${lack.length ? ` ${secretWay(name, lack[0])}` : ''}`,
            (need.drop || []).length && `It would remove ${need.drop.join(', ')}, with everything in it. Only with --drop ${need.drop[0]}.`, left && `Not sent: ${left}.`, 'Nothing was changed.'].filter(Boolean).join('\n'), code: 0 };
          if ((need.drop || []).length) throw new Refused('drops_data', `This version no longer has ${need.drop.join(', ')}, which ${need.drop.length === 1 ? 'goes' : 'go'} with everything in it. If the user wants that: the same with ${need.drop.map((d) => `--drop ${d}`).join(' ')}. A backup is made first. Else put it back in ${RECIPE}.`);
          if (lack.length) throw lacks(name, lack);
          if (x && !c.new && !moves.length && !notSet.length && !moving(x) && !higher && (x.secrets || []).map((s) => s.name).sort().join() === [...new Set(recipe.secrets)].sort().join()) {
            if (mine && now.sent) done.said(x.id, 'version', x.version); // (it got there just now: its news may still be on its way)
            if (mine && (now.sent || !now.online)) P.isOnline(name, x, ctx.task, (now.sent || {}).at);
            return { out: `${came ? `${name} is online again, with its data.` : `Version ${x.version} of ${name} is online already, and nothing has changed since.`}\n${about(x)}${came}`, code: 0 };
          }
          // What needs the user's yes: a fee that's new or higher, and what's theirs in the vault.
          const more$ = month > was ? month : 0, keys = notSet.filter((k) => !P.may(name, k)), entries = keys.map((k) => P.remembered(name, k).title), next = x ? x.version + 1 : 1;
          const first = `${flat(tier.tier, 60)}. ${nowWords(c) || 'The days until the bill are paid once it’s online.'}`, gets = entries.length ? ` ${reads(entries.length, true)}` : '';
          await agreed(ctx, name, { money: more$, keys, view: more$ ? { title: c.new ? `Put ${title} online for ${fee(month)}` : `Put version ${next} of ${title} online for ${fee(month)}`, detail: `${gone ? `${first} Its data comes back.` : c.new ? first : `It’s ${fee(was)} now. This version needs ${flat(tier.tier, 60)}.`}${gets}`, label: 'Put online', rows: rows(recipe.parts, tier.includes, entries), done: 'You said yes' }
            : { title: `Let ${title} use ${entries.length === 1 ? `your “${flat(entries[0], 60)}”` : 'these from your vault'}?`, detail: reads(entries.length), label: 'Allow', rows: entries.length > 1 ? rows({}, null, entries) : undefined, done: 'You allowed it' } });
          // A removed one: as it was first, with its data. Then what's new since goes on it, as on any other.
          if (gone) {
            let made;
            try { made = await asks.buy('new', { agent, name, offer: 'project', rate: c.rate, from: name, choices: {}, ...((opt.tier || least !== old || !old) && { tier: higher ? want : c.tier }) }, ctx); } catch (e) {
              if (turn >= 2 || !(e.word === 'rate_changed' || (e.word === 'needs_tier' && (e.needs || {}).tier))) throw e;
              least = (e.needs || {}).tier || least; continue;
            }
            ordered(made, name, { title, proj, ctx, agent });
            const r = await follow(name, { id: made.id, before: 0, said: `${name} comes back.`, ctx, more }), w = went(name, r, { done, first: true, what: name, task: ctx.task, before: 0 });
            if (w.out) return w;
            x = r.x; came = `\n${WORDS.paidNow(made)}`; continue;
          }
          // Its files, then the order. Between the two looks something may have changed: looked at again then.
          try {
            const sent = Object.fromEntries(await Promise.all(Object.entries(files).map(async ([k, f]) => [k, (c.upload || []).includes(k) ? await cloud.upload(f.body, agent, { signal: ctx.signal }) : f.sum])));
            const choices = { parts: recipe.parts, secrets: recipe.secrets, files: sent, ...(opt.note && { note: flat(opt.note, 200) }), ...((opt.drop || []).length && { drop: opt.drop }) };
            const go = { agent, name, choices, ...((higher || need.tier || (c.new && want)) && { tier: higher ? want : c.new && want ? want : c.tier }) };
            const edits = proj ? await o.edits(proj.id).catch(() => []) : [], before = c.new ? 0 : x.version, from = (edits[0] || {}).id || '';
            const made = c.new ? await asks.buy('new', { ...go, offer: 'project', rate: c.rate }, ctx) : await asks.buy('change', go, ctx);
            ordered(made, name, { title, proj, ctx, agent, print: sum, before, at: from });
            const r = await follow(name, { id: made.id, before, said: `Version ${before + 1} of ${name} was sent.`, ctx, more }), w = went(name, r, { done, first: c.new, what: `Version ${before + 1} of ${name}`, task: ctx.task, at: from, before });
            if (w.out) return w;
            const paid = c.new ? WORDS.paidNow(made) : month > was ? 'Nothing is paid now: the difference until the next bill goes on that bill.' : '';
            return { out: [`Version ${r.x.version} of ${name} is online${r.x.address ? `: ${r.x.address}` : '.'}`, about(r.x), paid || came.trim(), left && `Not sent: ${left}.`].filter(Boolean).join('\n'), code: w.code };
          } catch (e) { if (!['rate_changed', 'needs_tier', 'bad_files', 'name_taken'].includes(e.word) || turn >= 2) throw e; x = await there(name, more); await ok(); }
        }
      } finally { done(); }
    },

    // pyl cloud order project --from: another one that begins as one is, or as a backup of it was.
    async order({ x: offer, tier, opt, agent, ctx, more }) {
      const { name, from } = opt, proj = ours(ctx), done = P.waited.for(name);
      try {
        if (!from) throw new Refused('misuse', 'A project goes online with pyl cloud online <folder>. pyl cloud guide project says how.');
        const was = /^bk_/.test(from) ? null : await show(from, more), secrets = was ? secretsOf(was) : [], lack = secrets.filter((k) => !P.remembered(name, k));
        if (was && was.kind !== 'project') isProject(was);
        const x = from === name ? was : await there(name, more);
        if (x && x.state !== 'copy') throw new Refused('name_taken', `${name} is there already, and an order never takes the place of one. Nothing was changed. Give this one another --name. A new version of ${name}: pyl cloud online <folder>.`);
        await claim(name, x, ctx, { update: true }); // (named outright)
        if (lack.length) throw lacks(name, lack);
        const title = (P.of(name) || {}).title || name, keys = secrets.filter((k) => !P.may(name, k)), entries = keys.map((k) => P.remembered(name, k).title);
        const least = was ? runs(was, offer.tiers) : '';
        let made;
        for (let t = offer.tiers.find((y) => y.tier === (tier || least)) || offer.tiers[0], n = 0; !made; n++) {
          const parts = Object.fromEntries(((was || {}).parts || []).map((p) => [p.part, p]));
          await agreed(ctx, name, { money: Number(t.month_micros), keys, view: { title: `Put ${title} online for ${fee(t.month_micros)}`, detail: `${flat(t.tier, 60)}. ${was && from === name ? 'Its data comes back.' : `It begins as ${was ? flat(from, 60) : 'that backup'} is, with its data.`}${entries.length ? ` ${reads(entries.length, true)}` : ''}`, label: 'Put online', rows: rows(parts, t.includes, entries), done: 'You said yes' } });
          try { made = await asks.buy('new', { agent, name, offer: offer.offer, rate: offer.rate, from, choices: {}, ...((tier || n || !least) && { tier: t.tier }) }, ctx); } catch (e) {
            const up = e.word === 'needs_tier' && offer.tiers.find((y) => y.tier === (e.needs || {}).tier);
            if (!up || n) throw e;
            t = up;
          }
        }
        ordered(made, name, { title, proj, ctx, agent });
        const r = await follow(name, { id: made.id, before: 0, said: `${name} was ordered.`, ctx, more }), w = went(name, r, { done, first: true, what: name, task: ctx.task, before: 0 });
        return w.out ? w : { out: `${name} is online, as ${was ? from : 'that backup'} was.\n${about(r.x)}\n${WORDS.paidNow(made)}${made.copy_is_now ? `\nWhat it came from is listed as ${flat(made.copy_is_now, 60)} until its time is over, free.` : ''}`, code: w.code };
      } finally { done(); }
    },

    async versions({ words: [name], more }) {
      const l = (await cloud.get('cloud', 'versions', { name }, more)).versions || [];
      return { out: l.length ? `${l.map((v) => [`${v.version}`, flat(v.at, 16).replace('T', ' ') + ' UTC', flat(v.agent, 60), v.now && 'online', v.same_as && `the same as ${v.same_as}`, flat(v.note), v.backup_before && `data before it: ${flat(v.backup_before, 60)}`].filter(Boolean).join('  ')).join('\n')}${l.length > 1 ? `\npyl cloud back ${name} [<version>]: that one again, as a new version. The data stays as it is.` : ''}` : 'No version is online yet.', code: 0 };
    },
    async back({ words: [name, version], opt, agent, ctx, more }) {
      const x = isProject(await show(name, more)), had = P.of(name), title = (had && had.title) || name, done = P.waited.for(name);
      if (version !== undefined && !/^\d{1,9}$/.test(version)) throw new Refused('misuse', `A version is a number: pyl cloud versions ${name} lists them.`);
      const go = (tier) => asks.buy('back', { agent, name, ...(version !== undefined && { version: Number(version) }), with_data: !!opt['with-data'], ...(tier && { tier }) }, ctx);
      P.met(name, x);
      try {
        const made = await go().catch(async (e) => {
          const t = e.word === 'needs_tier' && e.needs;
          if (!t) throw e;
          await agreed(ctx, name, { money: t.month_micros, keys: [], view: { title: `Go back with ${title}, for ${fee(t.month_micros)}`, detail: `It’s ${fee(x.month_micros)} now. That version needs ${flat(t.tier, 60)}.`, label: 'Go back', done: 'You said yes' } });
          return go(t.tier);
        });
        P.keep(name, { id: made.id || x.id, title, failed: null, sent: { print: '', before: x.version, at: '' } });
        const r = await follow(name, { id: x.id, before: x.version, said: `${name} goes back.`, ctx, more }), w = went(name, r, { done, what: `Version ${x.version + 1} of ${name}`, before: x.version });
        if (w.out) return w;
        return { out: `${name} is as it was in ${version ? `version ${version}` : 'the version before'}: that’s version ${r.x.version} now. ${opt['with-data'] ? 'Its data is as it was then too; what came since is in a backup (pyl cloud backups ' + name + ').' : 'Its data stayed as it is.'}\n${about(r.x)}`, code: w.code };
      } finally { done(); }
    },

    // From the vault, by its name there. Before the first order it's only remembered: the card of that one asks for all at once.
    async secret({ words: [name, key], opt, agent, ctx, more }) {
      const x = await there(name, more), live = x && x.state !== 'copy' ? isProject(x) : null;
      await claim(name, x, ctx, { named: true });
      if (opt.remove) {
        P.drop(name, key);
        if (live) await cloud.change('cloud', 'secrets', { agent, name, set: {}, drop: [key] }, more);
        return { out: `${name} no longer has ${key}.${live && live.state === 'running' ? ' Its programs start again without it.' : ''} Take it out of ${RECIPE} too.`, code: 0 };
      }
      const item = o.vault.find(ctx.task, opt.vault), title = (P.of(name) || {}).title || (ours(ctx) || {}).name || name;
      P.remember(name, key, item);
      if (!live) return { out: `${key} comes from “${flat(item.title, 80)}”, once ${name} goes online: pyl cloud online <folder>.`, code: 0 };
      await agreed(ctx, name, { money: 0, keys: P.may(name, key) ? [] : [key], view: { title: `Let ${title} use your “${flat(item.title, 60)}”?`, detail: reads(1), label: 'Allow', done: 'You allowed it' } });
      const listed = (live.secrets || []).some((s) => s.name === key) ? '' : ` ${RECIPE} doesn’t list it yet: put it in “secrets”.`;
      for (let n = 0; ; n++) { // (a machine that has only just begun can't be told yet)
        try { await P.give(name, n ? await show(name, more) : live, [key], agent, more); break; } catch (e) { if (e.word !== 'not_ready' || !moving(live)) throw e; if (n >= 60) return { out: `${key} goes to ${name} as soon as its machine has started.`, code: 0 }; await wait(o.polls || 2000, ctx.signal); }
      }
      return { out: `${name} has ${key}, from “${flat(item.title, 80)}”.${live.state === 'running' ? ' Its programs start again with it.' : ''}${listed}`, code: 0 };
    },

    async domain({ words: [name, one], opt, agent, more }) {
      if (opt.remove) { await cloud.change('cloud', 'domain', { agent, name, domain: one, on: false }, more); if (P.of(name)) P.look(name); return { out: `${flat(one, 260)} no longer leads to ${name}. Its lines at the seller can go.`, code: 0 }; }
      const d = await cloud.change('cloud', 'domain', { agent, name, domain: one }, more);
      if (P.of(name)) P.look(name);
      return { out: [...domain(d), d.say && flat(d.say, 400), d.state !== 'online' && `If there’s a connection to that seller, put them in there. Else the user does; they’re on its page too. Pylon’s cloud looks by itself, and you hear it when it works: don’t wait for it.`].filter(Boolean).join('\n'), code: 0 };
    },
  };
}

module.exports = { commands, told, all, rows, why, HEARS, HELP, GUIDE };

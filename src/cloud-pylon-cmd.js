'use strict';
// What pyl cloud says and does for the user's own Pylons in the cloud (docs/CLOUD-PYLON.md): ordering one, restart, update, show,
// removing one, and what the agent that ordered it hears. cloud-cmd.js and cloud-events.js only hook it in.
const { Refused } = require('./account');
const { wait } = require('./cloud');
const WORDS = require('./cloud-words');
const { flat, day, fee } = WORDS;

const SETUP = { system: 'its system is being set up', pylon: 'Pylon is being installed', starting: 'Pylon starts there', restoring: 'its backup is being put back' };
const ON_ITS_WAY = ['creating', 'starting', 'changing', 'pausing', 'backing_up', 'restoring', 'removing'];
const part = (n) => `${Math.round(Number(n) * 100)}%`;
const size = (n) => (n < 1e6 ? 'under 1 MB' : n < 1e9 ? `${Math.round(n / 1e6)} MB` : `${(n / 1e9).toFixed(1)} GB`);
const WAITS_KEY = (n) => `It waits for the key to its backup, which only the user has. pyl cloud bring-back ${n} asks them.`;

/* ---------- Words ---------- */
// All about one. What's sealed for the user's devices is nothing for an agent, and isn't shown. here: this Mac is connected with it
function all(x, mine, here) {
  const { setup, link, needs_key: needs, key_for: keyFor, machine, ...rest } = x, m = machine || {}, u = m.update || {}, b = m.backup || {}, n = flat(x.name, 60);
  void keyFor;
  const coming = ['creating', 'starting'].includes(x.state), on = x.state !== 'copy';
  return [WORDS.all(rest, mine),
    needs ? WAITS_KEY(n) : link && coming ? 'It’s ready. This Mac connects with it by itself.' : coming && SETUP[setup] && `On its way: ${SETUP[setup]}.`,
    here && on && 'This Mac is connected with it.',
    on && m.version && `Pylon ${flat(m.version, 20)} runs there${[m.disk !== undefined && m.disk !== null && `disk ${part(m.disk)} full`, m.memory !== undefined && m.memory !== null && `memory ${part(m.memory)} used`].filter(Boolean).map((w) => `, ${w}`).join('')}.`,
    on && u.ready && `Pylon ${flat(u.ready, 20)} is ready for it: pyl cloud update ${n}.`, on && u.error && `Its last update failed: ${flat(u.error)}`,
    on && machine && (b.last ? `Last backup: ${day(b.last)}${b.bytes ? `, ${size(b.bytes)}` : ''}.` : 'No backup yet.'), on && b.error && `The last try at a backup failed: ${flat(b.error)}`,
    on && b.only_you_can_open === false && !needs && 'None of the user’s devices has a key to its backups yet, so nobody could open one.'].filter(Boolean).join('\n');
}

const end = ' Tell the user what matters to them, in a line. Otherwise go on with what you were doing.';
const notRemoved = (e) => `wasn’t removed: its last backup couldn’t be made${e.why ? ` (${flat(e.why)})` : ''}. It goes on, and so does its fee.${e.last_backup ? ` The last good backup is of ${day(e.last_backup)}.` : ''} Ask the user before you remove it without a new one: pyl cloud remove ${flat(e.name, 60)} --copy last keeps the last good backup.`;
const HEARS = ['ready', 'needs_key', 'machine', 'remove_failed', 'start_failed'];
// An event of one, for the agent that ordered it (or by: that one is archived) → { text, full }, or null: nothing to say.
function told(e, by) {
  const n = flat(e.name, 60), it = `${n}, the Pylon in the cloud ${by ? `${flat(by, 80)} (archived, so you hear it)` : 'you'} ordered,`, why = e.why ? ` (${flat(e.why)})` : '';
  const t = { ready: () => [`${n} is ready`, `${it} is ready. The user’s Mac connects with it by itself; nothing is left to do.`],
    needs_key: () => [`${n} waits for the key to its backup`, `${it} has a new machine. ${WAITS_KEY(n)}`],
    // (What it was told by a command is in that command's answer.)
    machine: () => (e.by_itself && e.result === 'no_help' ? [`${n} doesn’t answer`, `${it} stopped answering, and restarting it didn’t help. pyl cloud show ${n} says more.`]
      : e.by_itself ? [`${n} was restarted`, `${it} had stopped answering, so Pylon’s cloud restarted it${e.result === 'done' ? '' : `: ${flat(e.result, 40)}`}.`]
        : e.do === 'key' && e.result === 'wrong_key' ? [`The key didn’t open the backup of ${n}`, `${it} couldn’t be put back: the key the user gave doesn’t open its backup. Another device of theirs may have the right one, or the paper they wrote it on.`]
          : e.do === 'key' && e.result !== 'done' ? [`${n} couldn’t be put back`, `${it} couldn’t be put back (${flat(e.result, 40)}${e.why ? `, ${flat(e.why)}` : ''}). It still waits for the key.`] : null),
    remove_failed: () => [`${n} wasn’t removed`, `${it} ${notRemoved(e)}`],
    start_failed: () => [`${n} couldn’t be started`, `${it} couldn’t be started${why}. Its backup is safe, and Pylon’s cloud tries again within the hour.`] }[e.what];
  const r = n && t ? t() : null;
  return r && { text: r[0], full: `[From Pylon, not the user] ${r[1]}${end}` };
}

/* ---------- Told once ---------- */
// What a command waits for is in its answer, so its agent isn't told it as an event too, whichever of the two comes first.
const ONCE = ['ready', 'needs_key', 'remove_failed', 'backup_failed', 'restore_failed', 'confirm'], SOON = 2 * 60000; // (the event comes that much later, at most)
const nth = (what, version) => (version === undefined ? what : `${what} ${version}`);
class Waited {
  constructor(once = ONCE) { this.once = once; this.on = new Set(); this.said = new Map(); }
  // → done(): it waits no longer. said(id, what, version): that's in its answer (version: of a project's, whose news may come after the next one's).
  for(name) {
    const w = { name, had: new Set() };
    this.on.add(w);
    return Object.assign(() => this.on.delete(w), { said: (id, what, version) => { const k = nth(what, version); if (!w.had.has(k)) this.said.set(`${id} ${k}`, Date.now() + SOON); } });
  }
  // An event: does a command answer it?
  takes(e) {
    if (!this.once.includes(e.what)) return false;
    const what = nth(e.what, e.version), k = `${e.id} ${what}`, until = this.said.get(k), l = [...this.on].filter((w) => w.name === e.name);
    this.said.delete(k); for (const w of l) w.had.add(what);
    return l.length > 0 || until > Date.now();
  }
}

/* ---------- Commands ---------- */
// o: cloud-cmd.js's: { cloud, asks, pylons, account, polls }
function commands(o) {
  const { cloud, pylons, asks } = o;
  const show = (name, more) => cloud.get('cloud', 'show', { name }, more);
  const about = (x) => all(x, o.account.key().jkt, pylons.connectedTo(x.id));
  const moment = (signal) => wait(o.polls || 2000, signal);

  // The number of Cloud's last event by now: what comes after it is of what's asked next.
  async function last(more) {
    for (let n = 0; ;) {
      let l;
      try { l = (await cloud.get('cloud', 'events', { after: n, wait: 0 }, more)).events || []; } catch (e) { if (e.word !== 'too_old' || n) throw e; n = (e.needs || {}).last || 0; if (!n) return 0; continue; }
      if (!l.length) return n;
      n = l[l.length - 1].n;
    }
  }
  // Tells its machine something and waits for how it went, two minutes at most. → the event, or null: no word of it yet
  async function tell(name, what, { agent, ctx, more }) {
    const from = await last(more), r = await cloud.change('cloud', 'machine', { agent, name, ...what }, more);
    for (let n = from, i = 0; i < 60; i++) {
      const l = (await cloud.get('cloud', 'events', { after: n, wait: 0 }, more)).events || [], e = l.find((x) => x.what === 'machine' && x.id === r.id && x.do === what.do && !x.by_itself);
      if (e) return e;
      if (l.length) n = l[l.length - 1].n;
      await moment(ctx.signal);
    }
    return null;
  }
  function went(e, name, done) {
    if (!e) return { out: `${name} was told, and hasn’t said yet how it went. Don’t do it again: pyl cloud show ${name} says how it is.`, code: 0 };
    return e.result === 'done' ? { out: done, code: 0 } : { out: `${name} didn’t do it: ${e.result === 'no_answer' ? 'it doesn’t answer' : flat(e.result, 40)}${e.why ? ` (${flat(e.why)})` : ''}. pyl cloud show ${name} says how it is.`, code: 1 };
  }

  return {
    all: about,
    // made: Cloud's answer to the order. It runs, and is paid, once the user's Mac is connected, which that does by itself: so this ends when it's ready.
    async ordered(made, name, ctx, more) {
      const t = { ...more }, done = pylons.waited.for(name);
      try {
        for (let n = 0; ; n++) {
          let x;
          try { x = await show(name, t); } catch (e) {
            if (e.word === 'not_found') throw new Refused('failed', `${name} couldn’t be set up, so it was removed again and nothing was paid. Try again later.`);
            if (!e.down) throw e;
            throw new Refused('unseen', `Ordered: ${name}, ${fee(made.month_micros)}. How it is now isn’t known: Pylon’s cloud doesn’t answer. Don’t order it again: in a few minutes, pyl cloud show ${name} says it.`);
          }
          const over = x.link || x.needs_key || !['creating', 'starting'].includes(x.state);
          if (over || n >= 60) {
            if (over) done.said(x.id, x.needs_key ? 'needs_key' : 'ready');
            return { out: `${over ? '' : 'Ordered; it’s still being set up, which can take a quarter of an hour. You hear it when it’s ready.\n'}${about(x)}\n${x.state === 'running' ? WORDS.paidNow(made) : 'Its first fee is paid once the user’s Mac is connected with it.'}`, code: 0 };
          }
          await moment(ctx.signal);
        }
      } finally { done(); }
    },
    async restart({ words, opt, ...c }) {
      const e = await tell(words[0], { do: 'restart', what: opt.machine ? 'machine' : 'pylon' }, c);
      return went(e, words[0], `${words[0]} ${opt.machine ? 'and its machine were' : 'was'} restarted.`);
    },
    async update({ words, ...c }) {
      const x = await show(words[0], c.more), to = (((x.machine || {}).update || {}).ready) || '';
      return went(await tell(words[0], { do: 'update' }, c), words[0], `${words[0]} ${to ? `updates to Pylon ${flat(to, 20)}` : 'looked for a newer Pylon and takes it if there is one'}. pyl cloud show ${words[0]} says which one runs.`);
    },
    // Removed with a last backup. Without a new one (copy: last, none) only on the user's own click: what's lost then doesn't come back.
    async remove({ words, opt, agent, ctx, more }) {
      const name = words[0], keep = { last: 'last', none: false }[opt.copy] ?? true, x = await show(name, more);
      if (x.kind !== 'pylon') throw new Refused('misuse', `--copy is only for a Pylon in the cloud. ${name} is a ${flat(x.kind, 40)}.`);
      const from = await last(more), go = (m) => cloud.change('cloud', 'remove', { agent: keep === true ? agent : 'You', name, keep_copy: keep }, m);
      let r;
      if (keep === true) {
        r = await go(more).catch((e) => { if (e.word !== 'no_key') throw e; throw new Refused('no_copy', `${name} wasn’t removed: none of the user’s devices has a key to its backups, so nobody could open a copy. Their Mac gets one once it’s connected with it. Or ask the user; then pyl cloud remove ${name} --copy none removes it with nothing kept.`); });
      } else {
        if (!asks.can(ctx)) throw new Refused('not_yet', 'Only the user can say that nothing new is kept, on a card in a conversation.');
        let gone = false;
        const b = ((x.machine || {}).backup || {}).last, how = await asks.stands(ctx, { what: `remove ${x.id} ${opt.copy}`, still: true, here: true, said: `Removed ${name}`, done: `You removed ${name}`,
          view: () => ({ title: keep ? `Remove ${name} without a new backup?` : `Remove ${name} and keep nothing?`, detail: keep ? `What changed since the last backup${b ? ` (${day(b)})` : ''} is lost.` : 'Everything in it goes, its backups too. It can’t be brought back.', label: 'Remove it' }),
          // (By its name: another may have it, when the card was open long.)
          open: async () => { const now = await show(name).catch((e) => { if (e.word === 'not_found') return {}; throw e; }); gone = now.id !== x.id || now.state === 'copy'; if (gone) throw new Refused('not_found', `${name} is gone already.`); r = await go(); }, ready: () => !!r, gone: () => gone });
        if (how === 'gone') throw new Refused('not_found', `That ${name} is gone already. Nothing was removed.`);
        if (how !== 'done') throw how === 'no' ? new Refused('not_in', `The user doesn’t want ${name} removed like that. Don’t ask again.`) : new Refused('not_yet', `The user hasn’t answered yet. ${name} goes on.`);
      }
      r = r || {}; // (the card was there from an earlier command, which did it)
      const done = pylons.waited.for(name);
      try {
        for (let n = 0; n < 60; n++) {
          const now = await show(name, more).catch((e) => { if (e.word === 'not_found') return { state: 'copy' }; throw e; });
          if (now.state === 'copy' || now.id !== x.id) return { out: `${name} is removed.${r.fee_until || now.fee_until ? ` It’s paid until ${day(r.fee_until || now.fee_until)}, and nothing is given back.` : ''}${keep === false ? ' Nothing of it is kept.' : r.copy_until || now.copy_until ? ` Its backup is kept until ${day(r.copy_until || now.copy_until)}; only the user can open it.` : ''}`, code: 0 };
          if (!ON_ITS_WAY.includes(now.state)) {
            const e = ((await cloud.get('cloud', 'events', { after: from, wait: 0 }, more)).events || []).find((y) => y.what === 'remove_failed' && y.id === x.id);
            if (e) done.said(x.id, 'remove_failed');
            if (e) return { out: `${name} ${notRemoved(e)}`, code: 1 };
          }
          await moment(ctx.signal);
        }
        return { out: `${name} is being removed: its last backup is made first. You hear it if that doesn’t work.`, code: 0 };
      } finally { done(); }
    },
  };
}

module.exports = { commands, told, all, HEARS, Waited };

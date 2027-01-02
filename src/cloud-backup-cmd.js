'use strict';
// pyl cloud's backups (docs/ACCOUNT.md): making one, what there is, putting one back, and beginning a new thing with one.
// cloud-cmd.js only hooks it in.
const { Refused } = require('./account');
const { wait } = require('./cloud');
const { flat, day, size, no } = require('./cloud-words');

const WHY = { asked: 'asked for', daily: 'made by itself', before_restore: 'what was there before a restore', copied: 'made for a copy of it', last: 'the last one' };
const brings = (x) => (x.kind === 'project' ? 'pyl cloud online <folder>' : `pyl cloud order ${flat(x.offer || x.kind, 60) || '<offer>'} --name ${x.name} --from ${x.name}`);
const line = (b) => `${flat(b.backup, 60)}  ${flat(b.of, 60)}${b.kind ? ` (${flat(b.kind, 40)})` : ''}  ${flat(b.at, 16).replace('T', ' ')} UTC  ${size(Number(b.bytes) || 0)}  ${WHY[b.why] || flat(b.why, 40)}${b.until ? `, kept until ${day(b.until)}` : ''}`;
const FAILED = ['backup_failed', 'restore_failed'];

// o: cloud-cmd.js's; settled(name, signal, did): waits until it's no longer on its way
function commands(o, settled) {
  const { cloud, asks } = o;
  const list = async (name, more) => (await cloud.get('cloud', 'backups', { name }, more)).backups || [];
  // Only a copy is left of it: said how it comes back, as Cloud's own sentence speaks of its calls.
  async function change(what, content, more) {
    try { return await cloud.change('cloud', what, content, more); } catch (e) {
      const x = (e.word === 'not_ready' || what === 'restore') && await cloud.get('cloud', 'show', { name: content.name }, more).catch(() => null);
      if (x && x.state === 'copy') throw new Refused('only_copy', `Only a copy of ${x.name} is left. This brings it back: ${brings(x)}`);
      if (x && x.kind === 'pylon' && what === 'restore') throw new Refused('own_key', `A Pylon’s backup is opened with the user’s own key, so it isn’t put back in place. Remove ${x.name} (its last backup is kept), then begin a new one with it: ${brings(x)}`);
      throw e;
    }
  }
  // Does it and waits for how it went. which(e): the event that says it → { x: how the thing is now, e }; e is undefined as long as nothing is known
  async function did(what, content, { ctx, more }, said, which, act = () => change(what, content, more)) {
    const name = content.name, done = o.pylons.waited.for(name);
    try {
      const r = await act(), x = await settled(name, ctx.signal, said(r));
      const e = ['backing_up', 'restoring'].includes(x.state) ? undefined : ((await cloud.get('cloud', 'events', { after: 0, wait: 0 }, more)).events || []).filter((y) => y.id === r.id && which(y, r)).pop();
      if (e && FAILED.includes(e.what)) done.said(r.id, e.what); // (it's in this answer)
      return { r, e };
    } finally { done(); }
  }

  // Putting one back. Cloud keeps one backup of what was there before a restore. Another restore ends that one, and what was in it may be
  // nowhere else: so each is sent only after a look at how things are once nothing is under way, one at a time for a thing, and never twice
  // by itself. may: the one that may end, as the user said so; another would: 'ends', with it. sent: what's known of the tries before this one.
  const going = new Map(), last = new Map(); // a thing → the restore of it that's being sent; the last one that was taken
  async function put(id, content, sent, may, more) {
    for (let g; (g = going.get(id));) {
      if (g.backup === content.backup) try { return await g.p; } catch (e) { if (e.word !== 'stopped') throw e; } // (the same one, asked for twice)
      else await g.p.catch(() => {});
    }
    const p = (async () => { try { return await send(id, content, sent, may, more); } finally { going.delete(id); } })();
    going.set(id, { backup: content.backup, p });
    return p;
  }
  async function send(id, content, sent, may, more = {}) {
    const { name, backup } = content;
    for (let n = 0; ; n++) {
      const now = await cloud.get('cloud', 'show', { name }, more), r0 = last.get(id);
      if (now.id === id && now.state === 'restoring' && r0 && r0.backup === backup) return r0; // (given again while it runs)
      const x = await settled(name, more.signal, 'Nothing was done.');
      if (x.id !== id) throw new Refused('not_found', `${name} is another one now. Nothing was put back.`);
      if (['backing_up', 'restoring'].includes(x.state)) throw new Refused('not_yet', `${name} is still ${x.state === 'restoring' ? 'being put back' : 'being backed up'}, so nothing was done. Once pyl cloud show ${name} says it runs, do it again.`);
      const all = await list('', more), goes = all.find((b) => b.res === id && b.why === 'before_restore' && b.backup !== backup), had = (goes || {}).backup || '';
      if (sent.lost && had && had !== sent.had) { // did it get there after all?
        const e = ((await cloud.get('cloud', 'events', { after: 0, wait: 0 }, more)).events || []).find((y) => y.id === id && y.what === 'restored' && y.backup === backup && y.before === had);
        if (e) return { id, name, backup, before: had };
      }
      if (had && had !== may && x.state !== 'copy' && all.some((b) => b.backup === backup)) throw Object.assign(new Refused('ends', 'That ends what was kept before the last restore.'), { goes });
      sent.had = had; sent.order = sent.order || cloud.number();
      try { const r = await change('restore', content, { ...more, once: true, order: sent.order }); last.set(id, r); return r; } catch (e) {
        if (e.down) sent.lost = true; else sent.order = '';
        if (n >= cloud.pauses.length || !cloud.again(e)) throw e;
        await wait(cloud.pauses[n], more.signal);
      }
    }
  }

  return {
    async backup({ words: [name], agent, ...c }) {
      const { r, e } = await did('backup', { agent, name }, c, () => `The backup of ${name} was begun.`, (y, q) => y.backup === q.backup && ['backup', 'backup_failed'].includes(y.what));
      if (e && e.what === 'backup_failed') return { out: `${name} couldn’t be backed up: ${no(e.why)}. It runs on as it was.`, code: 1 };
      const went = (r.goes || []).length ? ` Its tier keeps no more, so the oldest ${r.goes.length === 1 ? 'goes' : 'go'} for it: ${r.goes.map((g) => flat(g, 60)).join(', ')}.` : '';
      if (!e) return { out: `${r.backup} is being made.${went} pyl cloud backups ${name} lists it once it’s there; you hear it if it fails.`, code: 0 };
      const b = (await list(name, c.more).catch(() => [])).find((y) => y.backup === r.backup);
      return { out: `Backed up: ${b ? line(b) : r.backup}.${went}\nPut it back: pyl cloud restore ${name} ${r.backup}`, code: 0 };
    },
    async backups({ words: [name], more }) {
      const l = await list(name, more);
      if (l.length) return { out: l.map(line).join('\n'), code: 0 };
      if (name) await cloud.get('cloud', 'show', { name }, more); // (no such thing: that's said instead)
      return { out: name ? `No backup of ${name}. One now: pyl cloud backup ${name}` : 'No backups.', code: 0 };
    },
    async restore({ words: [name, backup], agent, ...c }) {
      const { ctx, more } = c, { id } = await cloud.get('cloud', 'show', { name }, more), sent = {};
      let goes = null;
      const act = async () => {
        try { return await put(id, { agent, name, backup }, sent, '', more); } catch (e) {
          if (e.down) e.message += ` ${name} may have been put back all the same: then pyl cloud backups ${name} has a new one from before a restore.`;
          if (e.word !== 'ends') throw e;
          goes = e.goes;
        }
        const y = await asks.sure(ctx, { what: `restore ${id} ${backup}`, title: `Put an older ${name} back again?`, detail: () => `What was in it before the last time (${flat(goes.at, 16).replace('T', ' ')} UTC) is then gone for good.`, label: 'Put it back', said: `Put ${name} back`, done: `You put ${name} back`,
          next: `${name} is being put back, so don’t do it again. pyl cloud show ${name} says when it runs.`,
          no: () => (sent.lost ? `They had clicked, and the cloud’s answer was lost, so it may have been put back: pyl cloud backups ${name} then has a new one from before a restore.` : `${name} is as it was: putting ${backup} back would end ${goes.backup}, what was there before the last restore.`),
          act: () => put(id, { agent: 'You', name, backup }, sent, goes.backup).catch((e) => { if (e.word === 'ends') { goes = e.goes; e.message = 'It was put back once more meanwhile.'; } throw e; }) });
        return y || { id, backup };
      };
      const { r, e } = await did('restore', { agent, name, backup }, c, () => `${name} is being put back.`, (y, q) => (y.what === 'restored' && y.before === q.before) || (y.what === 'restore_failed' && y.backup === q.backup), act);
      const undo = r.before ? ` What was there until now: pyl cloud restore ${name} ${flat(r.before, 60)} brings it back.` : '';
      if (!e) return { out: `${name} is being put back. pyl cloud show ${name} says when it runs; you hear it if it fails.${undo}`, code: 0 };
      return e.what === 'restored' ? { out: `${name} is as it was in ${backup}.${undo}`, code: 0 } : { out: `${name} couldn’t be put back: ${no(e.why)}. It’s as it was before. Another one: pyl cloud backups ${name}`, code: 1 };
    },
    // A Pylon's, and what's left from before a restore or a removal, may be all there is of something: gone only on the user's click.
    async 'backup-remove'({ words: [backup], agent, ctx, more }) {
      const all = await list('', more), b = all.find((y) => y.backup === backup), go = (who) => cloud.change('cloud', 'backup/remove', { agent: who, backup }, who === 'You' ? undefined : more);
      if (!b || (b.kind !== 'pylon' && !['before_restore', 'last'].includes(b.why))) await go(agent);
      else {
        await asks.sure(ctx, { what: `backup-remove ${backup}`, title: `Delete the backup of ${flat(b.of, 60)}?`, detail: `It’s of ${day(b.at)}${all.some((y) => y.res === b.res && y !== b) ? '' : ', and the only one'}. It can’t be brought back.`, label: 'Delete it', said: `Deleted the backup of ${flat(b.of, 60)}`, done: 'You deleted the backup',
          next: `${backup} is gone, so don’t delete it again.`, no: `${backup} is still there.`, act: () => go('You') });
      }
      return { out: `${backup} is deleted.`, code: 0 };
    },
    // What an order begins with, as it's sent. A Pylon's key pairs go by what the old one was at Cloud (was).
    async from(from, kind, more) {
      if (!from) return {};
      if (kind !== 'pylon') return { from };
      const was = /^bk_/.test(from) ? ((await list('', more)).find((b) => b.backup === from) || {}).res : (await cloud.get('cloud', 'show', { name: from }, more)).id;
      return { from, ...(was && { was }) };
    },
  };
}

module.exports = { commands, brings };

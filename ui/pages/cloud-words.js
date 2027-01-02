'use strict';
// What the page of a Pylon in the cloud says (src/cloud-page.js gives what's known), on the Mac and the phone alike: words, and
// which row comes when. Nothing is drawn or asked here. Drawn in the design "Pylon Cloud", 1.2 to 1.12.
// A row: { icon, t, d (what's under it, a line each), bad (d in red), st: { cls: ok, warn, bad, off, need or '', text, work (on its way), tick },
//   bar (0 to 1), num, acts: [button], box: true or false (a checkbox), field: { name, ph }, act (the row itself) }
// A button: { label, cls: '', quiet, primary or danger, x: what src/cloud-page.js's act takes, or ui: [what the page does itself, …] }
const cpMonths = (t, utc) => new Date(t).toLocaleDateString('en-US', { month: 'long', day: 'numeric', ...(utc && { timeZone: 'UTC' }) });
const cpIs = (t) => !!t && !isNaN(new Date(t));
const cpClock = (t) => new Date(t).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
const cpDay = (t) => (cpIs(t) ? cpMonths(t, true) : ''); // (a day as the services count it)
// “today, 4:00 AM”, “yesterday, 4:00 AM”, “January 18, 4:00 AM”
function cpWhen(t, now = Date.now()) {
  if (!cpIs(t)) return '';
  const d = new Date(t).toDateString(), y = new Date(now); y.setDate(y.getDate() - 1);
  return `${d === new Date(now).toDateString() ? 'today' : d === y.toDateString() ? 'yesterday' : cpMonths(t)}, ${cpClock(t)}`;
}
const cpUp = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const cpStop = (s) => { const t = String(s || '').trim(); return !t || /[.!?…]$/.test(t) ? t : `${t}.`; };
const cpList = (l) => (l.length < 2 ? l.join('') : `${l.slice(0, -1).join(', ')} and ${l[l.length - 1]}`);
const cpN = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
const cpNum = (n) => Number(n).toLocaleString('en-US', { maximumFractionDigits: 1 });
// “8 GB of memory, 4 processors, 80 GB of disk”
const cpSize = (i) => { const x = i || {}; return [x.memory_gb && `${cpNum(x.memory_gb)} GB of memory`, x.processors && cpN(x.processors, 'processor'), x.disk_gb && `${cpNum(x.disk_gb)} GB of disk`].filter(Boolean).join(', '); };
const CP_AI = { claude: 'Claude', codex: 'ChatGPT' };
const CP_STEP = { system: 'Starting the machine', pylon: 'Putting Pylon on it', starting: 'Starting Pylon', connecting: 'Connecting' };
const cpWork = (text) => ({ cls: '', text, work: true });
const cpDone = (text) => ({ cls: '', text, tick: true });
const cpOff = (v) => (!v.down ? '' : v.at && v.list.length ? `Pylon’s cloud doesn’t answer now. This is from ${cpClock(v.at)}.` : 'Pylon’s cloud doesn’t answer now.');

// How it is, at the right of its title.
function cpLive(r) {
  const on = { pausing: 'Pausing', backing_up: 'Backing up', changing: 'Changing', removing: 'Being removed', restoring: 'Coming back', starting: 'Starting', setting_up: 'Being set up' }[r.state];
  if (on) return cpWork(on);
  if (r.state === 'paused') return { cls: 'off', text: 'Paused' };
  if (r.state !== 'running') return null;
  return { ok: { cls: 'ok', text: 'Running well' }, care: { cls: 'warn', text: 'Needs a look' }, down: { cls: 'bad', text: 'Down' } }[r.health] || { cls: 'ok', text: 'Running' };
}

/* ---------- Ordering ---------- */
// What's chosen: the smallest until they say otherwise.
function cpPick(v, ui) { const all = (v.offers || []).flatMap((o) => o.tiers.map((t) => ({ ...t, offer: o.offer, rate: o.rate }))); return all.find((t) => `${t.offer} ${t.tier}` === ui.tier) || all[0] || null; }
const cpGoes = (w, ui) => (w.ws in ui.move ? ui.move[w.ws] : !w.stays);
function cpBegin(v, ui) {
  const p = cpPick(v, ui), tiers = (v.offers || []).flatMap((o) => o.tiers.map((t) => ({ ...t, offer: o.offer }))), page = { title: 'Run Pylon in the cloud', live: null, sections: [], fine: [] };
  if (!p) return { ...page, fine: [v.offersFault || (v.offers ? 'It isn’t offered now.' : '')].filter(Boolean) };
  page.sections.push({ h: 'What you get', rows: [{ icon: 'clock', t: 'Always on', r: 'Agents work on with this Mac closed' }, { icon: 'chip', t: 'A machine of its own', r: cpSize(p.includes) },
    { icon: 'claude', t: 'Your own AI', r: 'Your Claude or ChatGPT plan works there too' }, { icon: 'shield', t: 'Backed up every day', r: 'And kept up to date' }] });
  if (tiers.length > 1) page.sections.push({ h: 'Size', rows: tiers.map((t) => ({ radio: `${t.offer} ${t.tier}` === `${p.offer} ${p.tier}`, t: t.tier, d: cpSize(t.includes), r: t.fee, act: ['tier', `${t.offer} ${t.tier}`] })) });
  const ws = v.movable.filter((w) => w.agents.length || w.projects.length || w.archived);
  if (ws.length) page.sections.push({ h: 'What moves there', rows: ws.map((w) => ({ box: cpGoes(w, ui), t: w.name, d: cpHas(w), r: w.stays, act: ['move', w.ws] })) });
  page.pay = { t: `${p.fee} a month`, d: 'Plus tax. Remove it any time.', bad: v.said, act: { label: 'Run in the cloud', cls: 'primary', busy: !!v.order, x: { do: 'order', offer: p.offer, rate: p.rate, tier: p.tier, move: ws.filter((w) => cpGoes(w, ui)).map((w) => w.ws) } } };
  page.fine = ['We run the machine, so we could look inside it while it’s on.', 'Some websites turn away machines in the cloud.'];
  return page;
}
// “Bookkeeping, Newsletter, the project Shop and 2 archived agents”; of many, the first few.
const cpPut = (n) => cpN(n, 'archived agent');
function cpHas(w) {
  const a = w.agents.slice(0, 3), p = w.projects.slice(0, 2), more = w.agents.length + w.projects.length - a.length - p.length;
  return cpList([...a, ...p.map((n, i) => (i ? n : `the project${p.length > 1 ? 's' : ''} ${n}`)), ...(more > 0 ? [`${more} more`] : []), ...(w.archived ? [cpPut(w.archived)] : [])]);
}
// What stands in the way of an order, done in the browser.
function cpOrdering(v) {
  const o = v.order, w = o.waits, again = { label: o.opened ? 'Open again' : 'Open', x: { do: 'open-again' } }, off = { label: 'Cancel', cls: 'quiet', x: { do: 'cancel' } };
  const row = w === 'account' ? { icon: 'key', t: 'Sign in to your Pylon account in your browser', d: 'It goes on by itself after that.' }
    : w === 'card' ? { icon: 'card', t: 'Put in your card in your browser', d: 'It goes on by itself after that.' }
      : w === 'bill' ? { icon: 'card', t: 'Pay your last bill in your browser', d: 'It goes on by itself after that.' }
        : w === 'limit' ? { icon: 'card', t: 'Finish in your browser', d: `Confirm ${o.to} a month there.` } : null;
  return { title: o.title, live: null, sections: [{ h: o.from ? 'It’s coming back' : 'It’s being set up', rows: [row ? { ...row, acts: [off, again] } : { icon: 'chip', t: 'The machine', st: cpWork('Ordering it') }] }], fine: [v.said].filter(Boolean) };
}

/* ---------- The AIs there, and what moves ---------- */
function cpAi(r, id, ui, needed) {
  const t = CP_AI[id], x = (r.ais || {})[id], a = (what, more) => ({ do: 'ai', id: r.id, ai: id, what, ...more }), row = { icon: id, t };
  if (!r.home) return { ...row, d: needed ? 'It asks for a sign-in on each new machine.' : '', r: 'Once the machine is ready' };
  if (!r.ais) return { ...row, st: cpWork('Looking') };
  if (r.ais.old || r.ais.off || !x) return { ...row, r: r.ais.old ? 'Needs a newer Pylon there' : 'Doesn’t answer now' };
  if (x.signedIn) return { ...row, st: cpDone('Connected') };
  if (x.checking) return { ...row, st: cpWork('Checking') };
  if (x.going || x.here) {
    const acts = [{ label: 'Cancel', cls: 'quiet', x: a('cancel') }];
    if (!x.page) return { ...row, st: cpWork(x.installed ? 'Getting ready' : 'Putting it there'), acts };
    acts.push({ label: 'Open again', x: a('again') });
    return x.way === 'type' ? { ...row, d: 'Paste the code in your browser. It’s copied.', acts } : { ...row, d: 'Finish in your browser, then paste the code here.', acts, field: { name: `code ${id}`, ph: 'The code', go: { label: 'Connect', x: a('code'), as: 'code' } } };
  }
  if (x.said) return { ...row, d: cpStop(x.said), bad: true, acts: [{ label: 'Try again', x: a('start') }] };
  return { ...row, d: needed ? 'It asks for a sign-in on each new machine.' : '', need: !!needed, acts: [{ label: needed ? 'Sign in' : 'Connect', x: a('start') }] };
}
const CP_KEYS = /^There may be keys or passwords in files that were saved earlier: ([\s\S]*?)\. Look at them first/gm;
// “Earlier versions of Shop may hold keys: .env”, a line for each folder.
const cpKeys = (err) => [...String(err || '').matchAll(CP_KEYS)].flatMap((m) => m[1].split('; ')).map((x) => { const p = /^(.*) \(in (.*)\)$/.exec(x); return p ? `Earlier versions of ${p[2]} may hold keys: ${p[1]}` : `Earlier versions may hold keys: ${x}`; });
const cpFew = (l) => (l.length > 6 ? `${l.slice(0, 5).join(', ')} and ${l.length - 5} more` : l.join(', '));
function cpMove(r, m) {
  const row = { icon: 'box', t: m.name }, back = m.dir === 'back', again = (more) => ({ do: 'move', id: r.id, ws: m.ws, name: m.name, dir: m.dir, ...more }), n = `${m.done} of ${m.total}`, keys = cpKeys(m.err);
  // (On its way back there's nothing to keep here: what stays there is asked about by the removing.)
  if (keys.length) return { ...row, d: `Waits. ${keys.join('\n')}`, need: true, acts: [...(back ? [] : [{ label: m.done ? 'Keep the rest on this Mac' : 'Keep it on this Mac', cls: 'quiet', x: { do: 'keep-here', id: r.id, ws: m.ws } }]), { label: 'Move it all', x: again({ keysSeen: true }) }] };
  if (m.state === 'off' && m.err === 'Stopped.') return { ...row, d: m.done || back ? m.err : 'It stays on this Mac.', acts: [{ label: m.done || back ? 'Go on' : 'Move it', x: again() }] };
  if (m.state === 'off') return { ...row, d: cpStop(m.err), bad: true, acts: [{ label: 'Try again', x: again() }] };
  if (m.state === 'done') {
    const at = back ? 'here' : 'there', l = [m.archived && `With ${cpPut(m.archived)}`, m.missing.length && `Not connected ${at}: ${m.missing.map((x) => x.name).join(', ')}`, m.left.length && `Left ${back ? 'there' : 'here'}, may hold keys: ${cpFew(m.left)}`, (m.hooks || []).length && `Paused ${at}: ${m.hooks.map((h) => h.replace(': ', ', ')).join('; ')}`, (m.beside || []).length && `Changed in both places, so there twice: ${m.beside.join(', ')}`, (m.stays || []).length && `Stays ${back ? 'there' : 'here'}: ${m.stays.map((s) => (s === 'Downloads' ? s : s[0].toLowerCase() + s.slice(1))).join('; ')}`].filter(Boolean);
    return { ...row, d: l.join('\n'), st: cpDone('Moved') };
  }
  if (m.things) return { ...row, st: cpWork(m.total && m.done === m.total ? 'Finishing' : 'Notes and files') };
  const wait = m.waits.length ? `${cpList(m.waits)} ${m.waits.length === 1 ? 'moves when it’s' : 'move when they’re'} done.` : '';
  if (m.err) return { ...row, d: cpStop(m.err), bad: true, r: n };
  // (The archived ones go last, and aren't counted.)
  if (m.now.length && m.done >= m.total) return { ...row, st: cpWork('What’s archived') };
  if (!m.total) return { ...row, st: cpWork('Getting ready') };
  return wait && !m.now.length ? { ...row, d: wait, st: cpWork(n) } : { ...row, d: wait, bar: m.done / m.total, num: n };
}
const cpWaits = (r, w) => ({ icon: 'box', t: w.name, ab: cpList([w.agents.length && cpN(w.agents.length, 'agent'), w.projects.length && cpN(w.projects.length, 'project'), w.archived && cpPut(w.archived)].filter(Boolean)), d: `Moves once ${(w.needs || []).length ? cpList(w.needs.map((id) => CP_AI[id])) : 'Claude or ChatGPT'} ${(w.needs || []).length > 1 ? 'are' : 'is'} connected`, acts: r.state === 'running' ? [{ label: 'Keep it on this Mac', cls: 'quiet', x: { do: 'keep-here', id: r.id, ws: w.ws } }] : [] });

/* ---------- Being set up ---------- */
const cpTo = (r) => r.moves.filter((m) => m.dir === 'to');
const cpSetting = (r) => ['setting_up', 'starting'].includes(r.state) || (r.state === 'running' && !r.leaving && (r.chosen.length > 0 || cpTo(r).some((m) => m.state === 'on')));
// (Once it runs it can be paused or removed like any: nobody has to sign in there first.)
function cpSetup(v, r, ui, now) {
  const ready = r.state === 'running', machine = { icon: 'chip', t: 'The machine', st: ready ? cpDone('Ready') : cpWork(CP_STEP[r.step] || 'Starting') }, main = v.main, other = main === 'claude' ? 'codex' : 'claude';
  // (Marked as needed: what a workspace waits for. When either will do, the one agents here use, until the other is there.)
  const free = r.chosen.some((w) => !(w.needs || []).length) && !((r.ais || {})[other] || {}).signedIn, need = (id) => r.chosen.some((w) => (w.needs || []).includes(id)) || (id === main && free);
  if (r.confirm) Object.assign(machine, { icon: 'card', t: 'Your bank asks you to confirm a payment', d: 'It goes on by itself after that.', st: null, acts: [{ label: 'Confirm', x: { do: 'card', id: r.id } }] });
  else if (!r.home && r.fault === 'has_device') Object.assign(machine, { d: 'Another of your devices connected with it first. Connect this Mac from there.', bad: true, st: null });
  else if (!r.home && r.fault && r.fault !== 'used') Object.assign(machine, { d: 'This Mac can’t connect with it yet. It tries again by itself.', acts: [{ label: 'Try now', x: { do: 'connect', id: r.id } }] });
  const begun = cpTo(r).filter((m) => !r.chosen.some((w) => w.ws === m.ws));
  return { title: r.title, live: null, sections: [{ h: 'It’s being set up', rows: [machine, cpAi(r, main, ui, need(main)), cpAi(r, other, ui, need(other)), ...r.chosen.map((w) => cpWaits(r, w)), ...begun.map((m) => cpMove(r, m))] }, ...(ready ? [cpMachine(r, ui, now)] : [])], fine: ready ? [] : ['You can close this page. Pylon tells you when it’s ready.'] };
}

/* ---------- Its page ---------- */
const cpPart = (x) => typeof x === 'number' && x >= 0;
function cpHealth(r, now) {
  const rows = [], i = r.includes || {}, of = (x, gb) => (gb ? `${cpNum(x * gb)} of ${cpNum(gb)} GB` : `${Math.round(x * 100)}%`), cls = (x) => (x >= 0.95 ? 'bad' : x >= 0.85 ? 'wa' : '');
  const since = cpWhen(r.healthSince, now).replace(/^today, /, ''), down = [since && `Down since ${since}.`, /restarts it by itself/.test(r.help) ? 'It’s being restarted.' : cpStop(r.help)].filter(Boolean).join(' ');
  if (r.health === 'care' || r.health === 'down') rows.push({ icon: 'look', t: cpUp(cpStop(r.why).replace(/\.$/, '') || (r.health === 'down' ? 'It doesn’t answer' : 'Something needs a look')), d: r.health === 'down' ? down : cpStop(r.help), acts: r.health === 'down' ? [{ label: 'Restart', x: { do: 'restart', id: r.id, what: 'machine' } }] : [] });
  if (cpPart(r.processor)) rows.push({ icon: 'chip', t: 'Processor', bar: r.processor, num: `${Math.round(r.processor * 100)}%` });
  if (cpPart(r.memory)) rows.push({ icon: 'memory', t: 'Memory', bar: r.memory, barCls: cls(r.memory), num: of(r.memory, i.memory_gb) });
  if (cpPart(r.disk)) rows.push({ icon: 'disk', t: 'Disk', bar: r.disk, barCls: cls(r.disk), num: of(r.disk, i.disk_gb) });
  return rows;
}
const cpBackup = (r, now) => (r.backup.failed ? 'The last one didn’t work. It’s made again by itself.' : r.backup.last ? `Every day, the last one ${cpWhen(r.backup.last, now).replace(/, /, ' at ')}` : 'Every day, the first one comes soon');
// What's done with it: a payment to confirm, its backups and key, pausing and removing.
function cpMachine(r, ui, now) {
  const x = (o) => ({ id: r.id, ...o }), running = r.state === 'running', on = running || r.state === 'backing_up' || r.state === 'changing', paused = r.state === 'paused';
  const rows = [], failed = r.said && r.said.result && r.said.result !== 'done' ? r.said.do : '';
  if (r.confirm) rows.push({ icon: 'card', t: 'Your bank asks you to confirm a payment', acts: [{ label: 'Confirm', x: x({ do: 'card' }) }] });
  if (r.updateFailed) rows.push({ icon: 'again', t: 'Update', d: 'The last one didn’t work. It runs on as it was.', bad: true, acts: [{ label: 'Try again', x: x({ do: 'update' }) }] });
  rows.push({ icon: 'again', t: 'Backups', d: cpBackup(r, now), bad: !!r.backup.failed });
  if (r.home) rows.push({ icon: 'key', t: 'Paper key', d: r.paperAt ? `On paper since ${cpMonths(r.paperAt)}` : 'Not on paper yet', acts: [{ label: 'Show', ui: ['paper'] }] });
  if (on) rows.push({ icon: 'clock', t: 'Pause', d: failed === 'pause' ? 'That didn’t work.' : 'Its agents stop. The fee goes on.', bad: failed === 'pause', acts: [{ label: 'Pause', off: !running, x: x({ do: 'pause' }) }] });
  if (!r.leaving && !ui.sure && r.state !== 'removing') rows.push({ icon: 'mac', t: 'Remove', d: [running ? 'What’s there moves to this Mac first.' : paused ? cpKeeps(r, 'what’s there') : '', r.nextBill && !r.feeUntil ? `No fee from ${cpDay(r.nextBill)}.` : ''].filter(Boolean).join(' '), acts: [{ label: 'Remove…', off: !(running || paused), ui: ['sure', 'yes'] }] });
  return { h: 'The machine', right: `${r.fee} a month`, rows };
}
function cpOwn(v, r, ui, now) {
  const sections = [], x = (o) => ({ id: r.id, ...o }), running = r.state === 'running', on = running || r.state === 'backing_up' || r.state === 'changing', paused = r.state === 'paused';
  if (paused || r.state === 'pausing') {
    const bill = r.pausedFor.includes('card');
    sections.push({ rows: [{ icon: 'cloud', t: r.title, d: bill ? 'Its bill isn’t paid. Its agents wait.' : r.pausedFor.includes('user') || !r.pausedFor.length ? 'Its agents wait. The fee goes on.' : 'Its agents wait.', st: paused ? { cls: 'off', text: 'Paused' } : cpWork('Pausing'), acts: !paused ? [] : [bill ? { label: 'Change card', x: x({ do: 'card' }) } : { label: 'Go on', x: x({ do: 'go-on' }) }] }] });
  }
  if (r.leaving || r.wrong || ui.sure) sections.push({ rows: cpLeaving(r, ui, x, now) });
  const moved = cpTo(r).filter((m) => !r.leaving && (m.state === 'off' || m.missing.length || m.left.length || (m.hooks || []).length));
  if (moved.length && on) sections.push({ h: 'What moved there', rows: moved.map((m) => cpMove(r, m)) });
  const h = on ? cpHealth(r, now) : [];
  if (on && !r.home) h.unshift({ icon: 'mac', t: 'This Mac isn’t connected with it', d: 'Connect it from a device that is.' });
  if (h.length) sections.push({ h: 'Health', rows: h, acts: on && r.home ? [{ label: 'Open', x: x({ do: 'open' }) }] : [] });
  if (running && r.home) sections.push({ h: 'AI there', rows: ['claude', 'codex'].map((id) => cpAi(r, id, ui)) });
  sections.push(cpMachine(r, ui, now));
  return { title: r.title, back: true, live: cpLive(r), sections, fine: [] };
}
// How long its last backup keeps it, as Cloud says; nothing where none would be kept.
const cpKeeps = (r, what) => (r.keepDays ? `Its last backup keeps ${what} for ${cpN(r.keepDays, 'day')}.` : '');
// lost: [{ ws, what: [in words] }], what no move takes along.
const cpOnly = (r, a, p, files, lost) => [a + p > 0 && `${cpList([a && cpN(a, 'agent'), p && cpN(p, 'project')].filter(Boolean))} ${a + p === 1 ? 'is' : 'are'} only there and can’t move.`, files.length > 0 && `Left there, may hold keys: ${files.join(', ')}`, ...lost.map((x) => `Left there from ${x.ws}: ${x.what.join(', ')}`), cpKeeps(r, a + p + files.length + lost.reduce((n, x) => n + x.what.length, 0) === 1 ? 'it' : 'them')].filter(Boolean).join('\n');
// Being removed: the question, its agents on their way back, and what can go wrong with it.
function cpLeaving(r, ui, x, now) {
  const t = `Remove ${r.title}?`, no = { label: 'Cancel', cls: 'quiet', x: x({ do: 'stay' }) }, go = (label, more) => ({ label, cls: 'danger', x: x({ do: 'remove', keep: true, ...more }) }), l = r.leaving;
  if (l && (l.left || l.projects || (l.files || []).length || (l.lost || []).length)) return [{ icon: 'cloud', t, d: cpOnly(r, l.left, l.projects || 0, l.files || [], l.lost || []), acts: [no, go('Remove', { now: true })] }];
  if (l && l.off) return [{ icon: 'cloud', t, d: ['It doesn’t answer, so nothing can move from it.', cpKeeps(r, 'what’s there')].filter(Boolean).join(' '), acts: [no, go('Remove anyway', { now: true })] }];
  if (l) { const m = r.moves.filter((y) => y.dir === 'back' && y.state === 'on').map((y) => cpMove(r, y)); return [...m, { icon: 'cloud', t: r.title, d: 'It’s removed once everything is back.', st: m.length ? null : cpWork('Looking'), acts: [{ label: 'Stop', x: x({ do: 'stay' }) }] }]; }
  if (ui.sure === 'nokey' || ui.sure === 'failed') return [{ icon: 'cloud', t, d: r.backup.last ? `No new backup can be made. The last one is from ${cpWhen(r.backup.last, now)}.` : 'There is no backup of it.', bad: true, acts: [{ ...no, x: null, ui: ['sure', ''] }, ...(r.backup.last ? [{ ...go('Remove, keep that one', { keep: 'last', now: true }), cls: '' }] : []), { label: 'Remove without a backup', cls: 'danger', ui: ['none'] }] }];
  if (ui.sure) return [{ icon: 'cloud', t, d: r.state === 'paused' ? cpKeeps(r, 'what’s there') : r.there ? `Its ${r.there === 1 ? 'agent and all it made' : `${r.there} agents and all they made`} move to this Mac first.` : 'What’s there moves to this Mac first.', acts: [{ ...no, x: null, ui: ['sure', ''] }, go('Remove', r.state === 'paused' ? { now: true } : {})] }];
  return [...r.moves.filter((y) => y.dir === 'back' && y.state === 'off').map((y) => cpMove(r, y)), { icon: 'cloud', t: r.title, d: cpStop(r.wrong), bad: true, acts: [go('Try again')] }];
}

/* ---------- Bringing it back ---------- */
function cpBack(v, r, ui, now) {
  const page = { title: r.title, back: true, live: null, sections: [], fine: [] }, last = r.backup.last ? cpUp(cpWhen(r.backup.last, now)) : '', at = r.backup.last ? cpWhen(r.backup.last, now) : '';
  if (r.state === 'copy') {
    const all = (v.offers || []).flatMap((o) => o.tiers.map((t) => ({ ...t, offer: o.offer, rate: o.rate }))), p = all.find((t) => t.tier === r.tier) || all[0];
    page.sections.push({ rows: [{ icon: 'cloud', t: `${r.title} was removed`, d: r.keptUntil ? `Its last backup is kept until ${cpDay(r.keptUntil)}.` : '' }] });
    if (p) page.pay = { t: `${p.fee} a month`, d: `A new machine, with ${cpSize(p.includes)}. Plus tax.`, bad: v.said, act: { label: 'Bring it back', cls: 'primary', x: { do: 'order', was: r.id, offer: p.offer, rate: p.rate, tier: p.tier } } };
    return page;
  }
  if (r.state === 'restoring') { page.sections.push({ h: 'It’s coming back', rows: [{ icon: 'cloud', t: r.title, d: at ? `From the backup of ${at}` : '', st: cpWork('Putting the backup on it') }] }); page.fine = ['You can close this page. Pylon tells you when it’s ready.']; return page; }
  const wrong = r.said && r.said.do === 'key' && r.said.result && r.said.result !== 'done', paper = !r.keys || ui.paperBack;
  page.sections.push({ h: 'It can come back', rows: [{ icon: 'chip', t: 'A new machine', st: cpDone('Ready') },
    ...(ui.which || []).length ? [] : [{ icon: 'again', t: 'The last backup', d: paper ? '' : 'This Mac has the key to it.', r: last }]] });
  if ((ui.which || []).length) page.sections.push({ h: 'Which one was it?', rows: ui.which.map((k) => ({ icon: 'key', t: k.name, d: 'This Mac has its key.', acts: [{ label: 'Bring it back', x: { do: 'key', id: r.id, key: k.id } }] })) });
  else if (paper) page.sections.push({ rows: [{ icon: 'key', t: 'Your paper key', d: ui.keyBad || (wrong ? 'These letters don’t open it.' : `It opens the backup${at ? ` of ${at}` : ''}.`), bad: !!(ui.keyBad || wrong), field: { name: 'paper', ph: '28 letters', go: { label: 'Bring it back', x: { do: 'key', id: r.id }, as: 'paper' } } }] });
  else page.pay = { t: 'Back in a few minutes', d: r.backup.last ? `As it was ${cpWhen(r.backup.last, now).replace(/, /, ' at ')}. What came after is lost.` : 'As it was in its last backup. What came after is lost.', bad: wrong ? 'The key didn’t open it.' : '', act: { label: 'Bring it back', cls: 'primary', x: { do: 'key', id: r.id } } };
  if (!paper || (ui.which || []).length) page.fine = []; if (r.keys && !ui.paperBack && (wrong || (ui.which || []).length)) page.more = { label: 'Use the paper key', ui: ['paperBack'] };
  return page;
}

// The page of it: v is what src/cloud-page.js's view() gives; id: the one it's about ('': where it begins); ui: what's pressed on the
// page and only known there { move: {}, tier, sure, which, paperBack, keyBad }.
function cpPage(v, id, ui, now) {
  const r = id && v.list.find((x) => x.id === id);
  if (!id || (v.order && r && v.order.title === r.title)) return v.order && (v.order.waits || v.order.from) ? cpOrdering(v) : cpBegin(v, ui);
  if (!r || r.state === 'gone') return { title: 'Pylon Cloud', back: true, live: null, sections: [], fine: [v.at ? 'It isn’t there any more.' : ''].filter(Boolean) };
  if (r.state === 'failed') return { title: r.title, back: true, live: null, sections: [{ rows: [{ icon: 'cloud', t: r.title, d: 'It couldn’t be set up. You paid nothing.', bad: true, acts: [{ label: 'Try again', ui: ['begin'] }] }] }], fine: [] };
  if (['copy', 'needs_key', 'restoring'].includes(r.state)) return cpBack(v, r, ui, now);
  return cpSetting(r) && !ui.sure ? cpSetup(v, r, ui, now) : cpOwn(v, r, ui, now);
}
// For when every device is lost: the words around the key.
const cpPaper = (title) => ({ h: 'For when every device is lost', lead: `Your Mac keeps the key to ${title}’s backups. If you lose your Mac, these 28 letters open them.`, fine: 'Keep it somewhere safe. Whoever has it can open the backups.' });
// 28 letters, in groups of four.
const cpGroups = (k) => String(k || '').replace(/[^A-Za-z0-9]/g, '').match(/.{1,4}/g) || [];

if (typeof module !== 'undefined') module.exports = { cpPage, cpPaper, cpGroups, cpOff, cpLive, cpWhen, cpDay, cpSize, cpList };

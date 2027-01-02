'use strict';
// How a project online stands, as plain facts for its page (docs/CLOUD-PROJECT.md): what Cloud says of it and what this Pylon
// remembers, in words. Nothing is asked of anyone here. Names, tiers, fees and amounts are all Cloud's.
const { flat, fee, number } = require('./cloud-words');

const DAY = 24 * 3600000;
const KIND = { website: 'Website', program: 'Program', database: 'Database', storage: 'Storage' };
const ON_ITS_WAY = { starting: 'Starting', pausing: 'Pausing', removing: 'Going offline', backing_up: 'Making a backup', restoring: 'Putting a backup back' };
const OPENS = ['running', 'changing', 'backing_up', 'restoring']; // somebody who goes to it now finds it
const PAUSED = { card: 'Its bill isn’t paid.', move: 'It needs a higher tier.', full: 'Its top tier is full.' };
const host = (u) => String(u || '').replace(/^https?:\/\//, '').replace(/\/+$/, '');
const web = (u) => (/^https?:\/\//.test(u || '') ? u : '');
const date = (s) => new Date(s).toLocaleDateString('en-US', { month: 'long', day: 'numeric', timeZone: 'UTC' });
const clock = (t, now) => { const d = new Date(t), same = d.toDateString() === new Date(now).toDateString(); return same ? d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }) : d.toLocaleDateString('en-US', { month: 'long', day: 'numeric' }); };
const low = (s) => s[0].toLowerCase() + s.slice(1);

// What was changed in Pylon since the version that's online was sent. Who put it online has its work saved once it's done: the
// oldest one after it that's theirs is what went online, so it doesn't count.
function changes(b, edits) {
  const on = b.online;
  if (!on || !edits.length) return [];
  const i = on.from ? edits.findIndex((e) => e.id === on.from) : -1, l = i >= 0 ? edits.slice(0, i) : edits.filter((e) => e.at > on.at), last = l[l.length - 1];
  return last && on.by && last.by === on.by ? l.slice(0, -1) : l;
}
// The one word beside its address: look is the dot's (ok, bad, warn, need, off) or going, with a moving mark.
function stands(x, now) {
  const down = x.health === 'down', lack = (x.secrets || []).filter((s) => !s.set);
  if (x.confirm) return { look: 'need', word: 'Waits for your bank' };
  if (x.state === 'creating') return { look: 'going', word: 'Going online' };
  if (x.state === 'changing') return lack.length ? { look: 'need', word: `Waits for ${flat(lack[0].name, 64)}` } : { look: 'going', word: `Version ${(x.version || 0) + 1}` };
  if (ON_ITS_WAY[x.state]) return { look: 'going', word: ON_ITS_WAY[x.state] };
  if (x.state === 'paused') return { look: 'off', word: 'Paused' };
  if (x.state === 'copy') return { look: 'off', word: 'Removed' };
  if (down) return { look: 'bad', word: x.health_since ? `Down since ${clock(x.health_since, now)}` : 'Down' };
  if (x.health && x.health !== 'ok') return { look: 'warn', word: 'Needs a look' };
  return x.state === 'running' ? { look: 'ok', word: 'Running well' } : { look: 'off', word: flat(x.state, 40).replace(/_/g, ' ') };
}
// The line under its address: the newest thing to know. bad: its first words, in red.
function note(b, x, versions, now) {
  const top = versions[0] || {};
  if (x.state === 'copy') return x.copy_until || x.data_goes ? { say: `A copy of its data is kept until ${date(x.copy_until || x.data_goes)}.` } : null;
  if (x.state === 'paused') { const w = (x.paused_for || []).filter((y) => PAUSED[y]); return { say: w.length ? w.map((y) => PAUSED[y]).join(' ') : 'Its data stays. The fee goes on.' }; }
  if (x.move_stopped) return { say: `It needs ${flat(x.move_stopped.tier, 60)}, ${fee(x.move_stopped.month_micros)}, and can’t have it yet.` };
  if (x.state !== 'running') return null;
  if (x.health === 'care' && x.health_why) return { say: sentence(x.health_why) };
  if (x.last_failed && b.failed && now - b.failed.at < DAY) return { bad: `Version ${b.failed.version} didn’t ${/^(start_failed|no_answer)$/.test(x.last_failed.why) ? 'start' : 'go online'}.`, say: x.version ? `Version ${x.version} is still online.` : '' };
  if (top.same_as && now - Date.parse(top.at) < DAY) return { say: `Version ${top.version}, the same as version ${top.same_as}.${top.with_data ? '' : ' Its data stayed.'}` };
  if (b.moved && now - b.moved.at < 3 * DAY) return { say: `Moved to ${flat(b.moved.tier, 60)} by itself. ${sentence(fee(b.moved.fee))}` };
  return null;
}
const sentence = (s) => { const t = flat(s, 300).replace(/\.$/, ''); return t ? `${t[0].toUpperCase()}${t.slice(1)}.` : ''; };
// What it consists of. A part's bar is its share of what the tier has for all of them; without a figure there's none.
function inside(x) {
  const inc = x.includes || {}, use = x.use || {}, of = (n, m) => (m > 0 ? Math.min(100, Math.round(n / m * 100)) : null), sites = (x.parts || []).filter((p) => p.kind === 'website').length, twice = (k) => x.parts.filter((p) => p.kind === k).length > 1;
  const order = Object.keys(KIND), nth = (p) => (order.indexOf(p.kind) + 1 || 9);
  return [...(x.parts || [])].sort((p, q) => nth(p) - nth(q)).map((p) => {
    const gb = (p.use || {}).kept_gb, down = x.health === 'down' && x.health_part === p.part, r = { part: flat(p.part, 40), kind: p.kind, name: `${KIND[p.kind] || flat(p.kind, 40)}${twice(p.kind) ? `, ${flat(p.part, 40)}` : ''}`, bar: null, num: '', down };
    if (p.kind === 'website' && sites === 1 && use.visit !== undefined) return { ...r, bar: of(use.visit, inc.visit), num: `${number(use.visit)} ${Number(use.visit) === 1 ? 'visit' : 'visits'}` };
    if (p.kind === 'program') return { ...r, num: down || x.state !== 'running' ? '' : 'Always running' };
    return gb === undefined || gb === null ? r : { ...r, bar: of(gb, inc.kept_gb), num: `${number(gb)}${inc.kept_gb ? ` of ${number(inc.kept_gb)}` : ''} GB` };
  });
}

// l: what Online.view gives. agent(id) → { id, name, busy }, or null: it's gone. → a page's facts for each
function facts(l, { agent, now = Date.now() }) {
  return l.map(({ name, b, x, versions, edits, down }) => {
    const who = agent(b.task), title = flat(b.title || name, 80), base = { id: b.id, name, title, unseen: down ? 'Pylon’s cloud doesn’t answer now. What’s online stays online.' : '' };
    if (!x) return { ...base, address: host((b.last || {}).address), url: '', also: [], state: { look: 'off', word: down ? 'Not known now' : 'Looking' }, note: null, trouble: null, changes: null, parts: [], tier: '', versions: [], domains: [], can: {} };
    const mine = (x.domains || []).filter((d) => d.state === 'online'), first = host(x.address), still = x.state === 'running', address = mine.length ? flat(mine[0].domain, 260) : x.state === 'copy' ? '' : first, bad = still && x.health === 'down';
    const part = bad && (x.parts || []).find((p) => p.part === x.health_part), new_ = still && !down ? changes(b, edits) : [], busy = who && who.busy;
    return { ...base, address, url: !OPENS.includes(x.state) ? '' : mine.length ? `https://${address}/` : web(x.address), also: mine.length ? [...mine.slice(1).map((d) => flat(d.domain, 260)), first].filter(Boolean) : [], state: down ? { look: 'off', word: 'Not known now' } : stands(x, now), note: note(b, x, versions, now),
      // (Who put it online hears that it's down, and looks.)
      trouble: bad && !down ? { title: part ? `The ${low(KIND[part.kind] || 'part')} doesn’t answer` : 'It doesn’t answer', say: [x.health_why && sentence(x.health_why), busy && `${flat(who.name, 60)} is on it.`].filter(Boolean).join(' '), agent: who && { id: who.id, name: flat(who.name, 60) }, busy: !!busy } : null,
      changes: new_.length ? { n: new_.length, names: new_.slice(0, 4).map((e) => flat(e.name, 120)) } : null,
      parts: x.state === 'copy' ? [] : inside(x), tier: x.state === 'copy' || !x.tier ? '' : `${flat(x.tier, 60)}${Number(x.month_micros) ? `, ${fee(x.month_micros)}` : ''}`,
      versions: x.state === 'copy' ? [] : versions.map((v) => ({ version: v.version, note: v.same_as ? `The same as version ${v.same_as}` : flat(v.note, 200) || (v.version === 1 ? 'The first one online' : ''), at: Date.parse(v.at) || 0, now: !!v.now, down: !!v.now && bad })),
      domains: x.state === 'copy' ? [] : (x.domains || []).filter((d) => ['waiting', 'leads_elsewhere'].includes(d.state)).map((d) => ({ domain: flat(d.domain, 260), away: d.state === 'leads_elsewhere', say: d.wrong && !/^neither line/i.test(d.wrong) ? sentence(d.wrong) : '', records: (d.records || []).filter((r) => !r.instead_of).map((r) => ({ type: flat(r.type, 10), name: flat(r.name, 260), value: flat(r.value, 400) })) })),
      // The fee ends with the bill that's next. (A free one has none.)
      until: Number(x.month_micros) && x.next_bill ? date(x.next_bill) : '',
      copyDays: Number(x.copy_days) || 0,
      can: down ? {} : { pause: still, on: x.state === 'paused' && !(x.paused_for || []).some((w) => w !== 'user'), back: still, remove: ['running', 'paused'].includes(x.state), put: still || x.state === 'copy' } };
  });
}

module.exports = { facts, changes };

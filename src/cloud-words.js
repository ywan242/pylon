'use strict';
// The words of pyl cloud (docs/ACCOUNT.md): fees, tiers, what's in them, how a thing is doing, bills, and what its agent hears
// of it. Nothing is asked of anyone here. “Tier”, never “plan”.
const flat = (x, n = 200) => String(x ?? '').replace(/[\p{Cc}\p{Cf}\s]+/gu, ' ').trim().slice(0, n);
const money = (m) => { const n = Number(m) || 0; return `${n < 0 ? '-' : ''}$${(Math.abs(n) / 1e6).toFixed(2).replace(/\.00$/, '')}`; };
// “$5”, “5” or “5.50” → millionths; NaN: not an amount.
const micros = (s) => (/^\$?\d{1,7}(\.\d{1,2})?$/.test(String(s)) ? Math.round(Number(String(s).replace('$', '')) * 1e6) : NaN);
const fee = (m) => (Number(m) ? `${money(m)} a month` : 'free');
const size = (n) => (n < 1000 ? `${n} B` : n < 1e6 ? `${(n / 1e3).toFixed(1)} kB` : `${(n / 1e6).toFixed(1)} MB`);
// How a Pylon is called on a screen, from its name at Cloud: pylon-cloud → “Pylon Cloud”. The calls and the matching go by the name.
const shownName = (s) => flat(s, 60).split(/[-\s]+/).filter(Boolean).map((w) => w[0].toUpperCase() + w.slice(1)).join(' ');
const day = (s) => (s ? String(s).slice(0, 10) : '');
const number = (n) => (n > 0 && n < 0.1 ? 'under 0.1' : Number(n).toLocaleString('en-US', { maximumFractionDigits: 1 }));

// What a tier includes, or what's used: { visit: 10000, memory_gb: 2 } → “10,000 visits, 2 GB memory”
const amounts = (o) => Object.entries(o || {}).map(([k, n]) => {
  const gb = /^(\w+)_gb$/.exec(k), w = flat(k, 40).replace(/_/g, ' ');
  return gb ? `${number(n)} GB ${gb[1].replace(/_/g, ' ')}` : `${number(n)} ${Number(n) === 1 ? w.replace(/s$/, '') : /s$/.test(w) ? w : `${w}s`}`;
}).join(', ');
// When even the top tier is full.
const FULL = { slower: 'it gets slower', nothing_new: 'nothing new can be stored (reading and deleting go on)', paused: 'it pauses' };
const full = (w) => FULL[w] || flat(w);
const HELD = { slower: 'slower than usual', nothing_new: 'nothing new can be stored' };
const PAUSED = { user: 'by hand', card: 'its bill isn’t paid', move: 'it needs a higher tier, which it may not have yet', full: 'its top tier is full' };
// Why it can't have the tier it needs.
const WHY = { limit_reached: 'the monthly limit is too low for it', no_card: 'there’s no card on the account', card_failed: 'the last bill isn’t paid' };
const why = (w) => WHY[w] || (w ? flat(w).replace(/_/g, ' ') : 'it wasn’t allowed');
// Why a backup couldn't be made or put back.
const NO = { damaged: 'the backup is damaged', refused: 'its provider refused' };
const no = (w) => NO[w] || flat(w, 80) || 'no reason was given';
const same = (t) => !Number(t.month_micros) && /^free$/i.test(t.tier || ''); // (the tier Free is free)
const tierAt = (t) => `${flat(t.tier, 60)}${same(t) ? '' : ` (${fee(t.month_micros)})`}`;

/* ---------- Offers ---------- */
const from = (x) => { const t = (x.tiers || [])[0]; return !t ? '' : Number(t.month_micros) ? `from ${fee(t.month_micros)}` : 'from free'; };
const offer = (x) => [`${x.offer}  ${from(x)}${x.about ? `. ${flat(x.about)}` : ''}`,
  ...(x.tiers || []).map((t) => `    ${flat(t.tier, 60)}: ${fee(t.month_micros)}${t.includes ? `, ${amounts(t.includes)}` : ''}`),
  `    ${x.by_itself ? `Use moves it to the next tier by itself${x.when_full ? `; past the last one ${full(x.when_full)}` : ''}.` : 'Its tier changes only when you order it.'}`,
  (x.choices || []).length && `    choices: ${x.choices.map((c) => (typeof c === 'string' ? c : flat(JSON.stringify(c)))).join(', ')}`].filter(Boolean).join('\n');

/* ---------- One thing ---------- */
const state = (x) => `${x.state}${x.state === 'running' && x.health === 'ok' ? ', well' : ''}${(x.paused_for || []).length ? ` (${x.paused_for.map((w) => PAUSED[w] || flat(w)).join('; ')})`
  : x.state === 'copy' ? ` (removed${x.data_goes || x.copy_until ? `; its copy goes ${day(x.data_goes || x.copy_until)}` : ''})`
    : x.state === 'running' && x.health && x.health !== 'ok' ? ` (${x.health}${x.health_why ? `: ${flat(x.health_why)}` : ''})` : ''}`;
// What's coming, or keeps it from what it needs: each a piece of its line.
const ahead = (x) => [x.at_next_bill && `${tierAt(x.at_next_bill)} from ${day(x.at_next_bill.date)}`,
  x.move_stopped && `needs ${tierAt(x.move_stopped)}, but ${why(x.move_stopped.why)}${x.move_stopped.date ? `: goes on as it is until ${day(x.move_stopped.date)}` : ''}`,
  x.held && (HELD[x.held] || flat(x.held)), x.fee_until && `paid until ${day(x.fee_until)}`, x.data_goes && x.state !== 'copy' && `its data goes ${day(x.data_goes)}`].filter(Boolean);
const line = (x) => [`${x.name}  ${x.kind || ''}  ${state(x)}`, x.state === 'copy' || x.fee_until ? '' : [x.tier && flat(x.tier, 60), x.month_micros !== undefined && !same(x) && fee(x.month_micros), x.used_percent !== undefined && x.used_percent !== null && `${number(x.used_percent)}% used`].filter(Boolean).join(', '), ...ahead(x)].filter(Boolean).join('  · ');

const HERE_ONLY = /^https?:\/\/(127\.|localhost\b|\[::1\])/; // a trial's address
const empty = (v) => v === null || v === undefined || v === '' || (typeof v === 'object' && !Object.keys(v).length);
// All about it: what an agent asks for first, then what this Pylon has no words for, as it came. mine: this Pylon's jkt.
function all(x, mine) {
  const { name, kind, state: st, health, health_why, health_help: help, paused_for, tier, month_micros, used_percent, at_next_bill, move_stopped, held, fee_until, copy_until, data_goes, // (in its line)
    use, includes, least_tier: least, when_full: top, next_bill: bill, next_tier: next, confirm, rate, address, links, ordered_by: by, id, ...more } = x;
  const on = st !== 'copy';
  return [line(x), on && confirm && `It waits for the user: ${flat(confirm.say)} Until ${flat(confirm.until, 16).replace('T', ' ')} UTC; without it, it’s removed and costs nothing.`, on && address && `Address: ${address}${HERE_ONLY.test(address) ? ' (a trial: it opens on this Mac only, for nobody else)' : ''}`, help && `What helps: ${flat(help)}`, (links || []).length && `Linked with: ${links.map((l) => flat(typeof l === 'string' ? l : l.name)).join(', ')}`,
    on && includes && `Its tier: ${amounts(includes)}${use && Object.keys(use).length ? `. Used: ${amounts(use)}` : ''}`,
    on && (next || top) && (next ? `Next tier: ${tierAt(next)}${next.includes ? `, ${amounts(next.includes)}` : ''}` : `No higher tier. Past this one ${full(top)}`),
    on && least && used_percent !== undefined && `Never goes below: ${flat(least, 60)}`, on && bill && `Next bill: ${day(bill)}`,
    by && `Ordered by: ${flat(by.agent)}${by.jkt && by.jkt !== mine ? ', on another Pylon of this account' : ''}`,
    ...Object.entries(more).filter(([, v]) => !empty(v)).map(([k, v]) => `${k.replace(/_micros$/, '').replace(/_/g, ' ')}: ${/_micros$/.test(k) ? money(v) : flat(typeof v === 'object' ? JSON.stringify(v) : v, 600)}`)].filter(Boolean).join('\n');
}
// What an order costs at once. r: Cloud's answer to it.
function paidNow(r) {
  const n = Number(r.now_micros) || 0, p = r.now || {};
  if (!n) return 'Nothing is paid now.';
  const parts = [[p.days_micros, 'for the days until the bill'], [p.next_month_micros, 'for the month after it, as the bill is close'], [p.tax_micros, 'tax']].filter(([m]) => Number(m)).map(([m, w]) => `${money(m)} ${w}`);
  return `Paid now with the card: ${money(n)}${parts.length ? ` (${parts.join(', ')})` : ''}.`;
}

/* ---------- Bills and limits ---------- */
const BILL = { open: '', fixed: 'it can only get lower now', paid: 'paid', failed: 'not paid: the card was refused', disputed: 'disputed', void: 'nothing was charged' };
const billLine = (l) => `  ${flat(l.name, 60) || flat(l.ref, 60)}${l.kind ? ` (${flat(l.kind, 40)})` : ''}: ${l.type === 'move_up' ? `up from ${flat(l.from_tier, 60)} to ${flat(l.tier, 60)}` : flat(l.tier, 60) || flat(l.type, 40)}, ${day(l.from)} to ${day(l.to)}  ${money(l.amount_micros)}${l.agent ? `  ordered by ${flat(l.agent, 60)}` : ''}`;
const lines = (b) => [...(b.lines || []).map(billLine), Number(b.tax_micros) ? `  tax  ${money(b.tax_micros)}` : ''].filter(Boolean);
const bill = (b) => [`Bill ${flat(b.number, 40)}, ${day(b.charge_date)}: ${money(b.total_micros)}${BILL[b.state] ? `, ${BILL[b.state]}` : b.state in BILL ? '' : `, ${flat(b.state, 40)}`}`, ...lines(b)].join('\n');
const card = (b) => (b.card ? `The card ends in ${flat(b.card.last4, 8)}` : 'No card yet') + (b.state === 'card_failed' ? `. The last bill isn’t paid: what has a fee pauses on ${day(b.pause_at)}` : b.state === 'stopped' ? '. The last bill isn’t paid, so what has a fee is paused' : '');
// The next one in a line, for the overview.
const nextBill = (b) => (b.next ? `${money(b.next.total_micros)} on ${day(b.next.charge_date)}` : 'nothing on it');
const bills = (b) => [`Next bill: ${nextBill(b)}${b.next && BILL[b.next.state] ? ` (${BILL[b.next.state]})` : ''}`, ...(b.next ? lines(b.next) : []), ...((b.later || []).length ? ['On the one after it already:', ...b.later.map(billLine)] : []),
  `${card(b)}.${b.money === 'pretend' ? ' (Pretend money: a trial.)' : ''}`, ...((b.past || []).length ? ['Before:', ...b.past.map((p) => `  ${flat(p.number, 40)}  ${day(p.charge_date)}  ${money(p.total_micros)}  ${flat(p.state, 40)}`), 'pyl cloud bills <number>: what was on one.'] : [])].join('\n');
const limit = (x, mine) => `${x.jkt === mine ? 'This Pylon' : 'Another Pylon'}${x.agent ? `, ${flat(x.agent)}` : ''}: ${money(x.used_micros)} a month in fees, ${x.limit_micros === null ? 'no limit' : `of ${money(x.limit_micros)} at most`}${x.shared ? ' (shared by the Pylons without a limit of their own)' : ''}`;

/* ---------- What its agent hears ---------- */
// An event of Cloud's → { text: a line in the conversation, full: what the agent reads }, or null when it's nothing for an agent.
// asked: the user has a card for it. by: the agent that ordered it, archived since; this one hears it instead.
const end = ' Tell the user what matters to them, in a line. Otherwise go on with what you were doing.';
function told(e, asked, by) {
  const n = flat(e.name, 60), it = `${n}, which ${by ? `${flat(by, 80)} (archived, so you hear it)` : 'you'} ordered at Pylon’s cloud,`, next = e.next_tier;
  const t = { near_tier: () => [`${n} has used ${number(e.used_percent)}% of its tier`, `${it} has used ${number(e.used_percent)}% of its tier ${flat(e.tier, 60)}. ${next ? `Full, it moves to ${tierAt(next)} by itself.` : `There’s no higher one: once it’s full, ${full(e.when_full)}.`} If that isn’t wanted, see what uses it up.`],
    tier: () => (e.by_itself ? [`${n} moved to ${flat(e.tier, 60)}, ${fee(e.month_micros)}`, `${it} moved by itself from ${flat(e.from, 60)} to ${tierAt(e)}, as its use needed it. The difference until the next bill goes on that bill. At a bill it goes down again by itself, once a whole month fits a lower tier.`] : null),
    move_stopped: () => [`${n} needs ${flat(next && next.tier, 60)} and can’t have it yet`, `${it} has outgrown its tier ${flat(e.tier, 60)} and needs ${next ? tierAt(next) : 'a higher one'}, but ${why(e.why)}. Until ${day(e.until)} it goes on as it is; then ${full(e.then)}. ${asked ? 'The user has a card for it in this conversation, which asks them: ask them nothing about it yourself, with pyl ask neither. Once they’ve done it, it' : 'Once that’s settled it'} moves by itself. Needing less helps too.`],
    confirm: () => [`${n} waits for the bank`, `${it} is there, but the bank wants the user to confirm the payment${asked ? ', and they have a card for it in this conversation: ask them nothing about it yourself' : ': pyl cloud card opens the page'}. Once they’ve done it, it runs by itself. Otherwise it’s removed after ${flat(e.until, 16).replace('T', ' ')} UTC and costs nothing.`],
    backup_failed: () => [`${n} couldn’t be backed up`, `${it} couldn’t be backed up: ${no(e.why)}. It runs on as it was. The backups it has: pyl cloud backups ${n}.`],
    restore_failed: () => [`The backup of ${n} couldn’t be put back`, `${it} is as it was before: a backup couldn’t be put back (${no(e.why)}). Another one: pyl cloud backups ${n}.`],
    tier_full: () => [`${n} is at the end of its top tier`, `${it} has filled its top tier${e.tier ? ` ${flat(e.tier, 60)}` : ''}: ${full(e.when_full)}. Less use helps, or what’s stored there deleted.`],
    held: () => (e.held ? [`${n}: ${HELD[e.held] || flat(e.held)}`, `${it} is held back: ${HELD[e.held] || flat(e.held)}. pyl cloud show ${n} says why.`] : [`${n} works in full again`, `${it} is no longer held back.`]),
    data_goes_soon: () => [`The data of ${n} goes on ${day(e.date)}`, `${it} has been paused for weeks as its bill isn’t paid. On ${day(e.date)} its data goes for good. Tell the user now. pyl cloud card asks them for a card; pyl cloud open ${n} can’t read it while it’s paused.`] }[e.what];
  const r = n && t ? t() : null;
  return r && { text: r[0], full: `[From Pylon, not the user] ${r[1]}${end}` };
}

module.exports = { number, flat, size, no, money, micros, fee, day, shownName, amounts, tierAt, why, full, from, offer, line, all, paidNow, bill, bills, card, nextBill, limit, told };

'use strict';
// What's said of the user's things at Pylon's cloud, their bills, card and limit (src/cloud-mine.js gives what's known), on the Mac
// and the phone alike: words and which row comes when, no page. Drawn in the design "Pylon Cloud", 3.1 to 3.4. “Tier”, never “plan”.
const cloudMoney = (m) => { const n = Number(m) || 0; return `${n < 0 ? '−' : ''}$${(Math.abs(n) / 1e6).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).replace(/\.00$/, '')}`; };
const cloudFee = (m) => (Number(m) ? `${cloudMoney(m)} a month` : 'Free');
// A day as the services count it (UTC), with its year when it isn't this one: “February 14”.
function cloudDay(s, now = Date.now()) {
  const d = new Date(/^\d{4}-\d\d-\d\d$/.test(s) ? `${s}T00:00:00Z` : s);
  return isNaN(d) ? '' : d.toLocaleDateString('en-US', { month: 'long', day: 'numeric', timeZone: 'UTC', ...(d.getUTCFullYear() !== new Date(now).getUTCFullYear() && { year: 'numeric' }) });
}
// Since when, here: “2:14 PM” today, else the day.
function cloudSince(s, now = Date.now()) {
  const d = new Date(s), n = new Date(now);
  return d.toDateString() === n.toDateString() ? d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }) : d.toLocaleDateString('en-US', { month: 'long', day: 'numeric', ...(d.getFullYear() !== n.getFullYear() && { year: 'numeric' }) });
}
const cloudStop = (s) => { const t = String(s || '').trim(), u = t.charAt(0).toUpperCase() + t.slice(1); return !t || /[.!?…]$/.test(t) ? u : `${u}.`; }; // (the service's reasons begin small)
const CLOUD_KIND = { server: 'Server', database: 'Database', storage: 'Storage', website: 'Website', project: 'Project' };
const CLOUD_STATE = { creating: 'Setting up', starting: 'Starting', changing: 'Changing', pausing: 'Pausing', removing: 'Removing', backing_up: 'Backing up', restoring: 'Bringing back' }; // (on its way: with the working mark)
const CLOUD_FULL = { slower: 'Nearly full. Past that it gets slower.', nothing_new: 'Nearly full. Past that nothing new can be stored.', paused: 'Nearly full. Past that it pauses.' };
const CLOUD_HELD = { slower: 'Its tier is full, so it’s slower.', nothing_new: 'It’s full: nothing new can be stored.' };

// The state at the right of a thing: { cls: ok, warn, bad, off or '' (on its way), text }
function cloudState(x) {
  if (x.state === 'paused') return { cls: 'off', text: 'Paused' };
  if (CLOUD_STATE[x.state]) return { cls: '', text: CLOUD_STATE[x.state] };
  return { ok: { cls: 'ok', text: 'Running well' }, care: { cls: 'warn', text: 'Needs a look' }, down: { cls: 'bad', text: 'Down' } }[x.health] || { cls: 'ok', text: 'Running' };
}
const cloudAddress = (a) => a.replace(/^https?:\/\//, '').replace(/\/$/, '');
// Its second line: the most telling of what's known.
function cloudLine(x, now) {
  const s = x.stopped, by = x.pausedFor;
  if (x.state === 'paused') {
    if (x.dataGoes) return `Until the bill is paid. Its data goes on ${cloudDay(x.dataGoes, now)}.`;
    if (by.includes('card')) return 'Until the bill is paid.';
    if (s) return `It needs ${s.tier}, ${cloudFee(s.month)}.`;
    if (by.includes('full')) return 'Its top tier is full.';
    return `${x.kind === 'pylon' ? 'Its agents wait.' : 'Its data stays.'}${x.month ? ' The fee goes on.' : ''}`;
  }
  // Of a Pylon, what's being done about it; of the rest, why (what helps there is said for an agent).
  if (x.state === 'running' && x.health === 'down' && x.since) return [`Down since ${cloudSince(x.since, now)}.`, cloudStop(x.kind === 'pylon' ? x.help : x.why)].filter(Boolean).join(' ');
  if (x.state === 'running' && (x.health === 'care' || x.health === 'down') && (x.why || x.help)) return [x.why, x.help].filter(Boolean).map(cloudStop).join(' ');
  if (s) return `It needs ${s.tier}, ${cloudFee(s.month)}.${s.date ? ` It goes on as it is until ${cloudDay(s.date, now)}.` : ''}`;
  if (x.held) return CLOUD_HELD[x.held] || cloudStop(x.held);
  if (x.used >= 80) return x.next ? `Full, it moves to ${x.next.tier}: ${cloudFee(x.next.month)}.` : CLOUD_FULL[x.whenFull] || 'Nearly full.';
  if (x.atBill) return `${x.atBill.tier}, ${cloudFee(x.atBill.month)}, from ${cloudDay(x.atBill.date, now)}`;
  return x.kind === 'pylon' ? 'Agents run there with this Mac closed' : x.address ? cloudAddress(x.address) : CLOUD_KIND[x.kind] || '';
}
// One thing → { id, kind, t, d, state, fee, used (0 to 100: a bar in the state's place), back: it can be brought back }
function cloudThing(x, now) {
  if (x.state === 'copy') return { id: x.id, kind: x.kind, t: `${x.name} was removed`, d: x.keptUntil ? `Its last backup is kept until ${cloudDay(x.keptUntil, now)}.` : '', state: null, fee: '', used: null, back: !!x.back };
  const full = x.state === 'running' && x.health !== 'care' && x.health !== 'down' && !x.stopped && !x.held && x.used >= 80;
  return { id: x.id, kind: x.kind, t: x.name, d: cloudLine(x, now), state: full ? null : cloudState(x), fee: cloudFee(x.month), used: full ? Math.min(100, Math.round(x.used)) : null, back: false };
}

// What only the user can settle, on top: each { icon, t, d, act, label, id }. act: what account-cloud-do takes. Seen from elsewhere
// (v.mac: the Mac whose browser it goes on in), d says where instead of a button.
const CLOUD_THERE = { 'Change card': 'Change it', 'Add card': 'Add one', Confirm: 'Confirm it', 'Open again': 'It goes on' };
function cloudAsks(v, now) {
  const l = cloudAsked(v, now);
  return v.browser || !v.mac ? l : l.map((a) => ({ ...a, ...(a.cancel && { t: 'Finish in the browser' }), d: `${a.d ? `${a.d} ` : ''}${CLOUD_THERE[a.label] || a.label} on ${v.mac}.` }));
}
function cloudAsked(v, now) {
  const p = v.pay, l = [];
  if (p && p.state !== 'fine') {
    const on = p.unpaid ? cloudDay(p.unpaid.date, now) : '', stopped = p.state === 'stopped', back = p.unpaid && p.unpaid.disputed;
    const why = back ? 'Your bank took a payment back' : 'Your card was refused';
    l.push(stopped ? { icon: 'card', t: 'Everything in the cloud is paused', d: `${why}${on && !back ? ` on ${on}` : ''}.`, act: 'card', label: 'Change card' }
      : { icon: 'card', t: why, d: p.pauseAt ? `Everything in the cloud pauses on ${cloudDay(p.pauseAt, now)}.` : '', act: 'card', label: 'Change card' });
  }
  if (p && p.confirm) l.push({ icon: 'card', t: 'Your bank asks you to confirm a payment', d: '', act: 'card', label: 'Confirm' });
  for (const x of v.things) {
    const s = x.stopped, o = s && s.over;
    if (!s) continue;
    if (o && v.waits && v.waits.id === x.id) l.push({ icon: 'limit', id: x.id, t: 'Finish in your browser', d: `Confirm ${cloudMoney(v.waits.to)} a month there.`, act: 'again', label: 'Open again', cancel: true });
    else if (o) l.push({ icon: 'limit', id: x.id, t: `${x.name} needs ${cloudMoney(o.more)} more`, d: `The limit of ${cloudMoney(o.limit)} leaves ${cloudMoney(o.left)}.`, act: 'raise', label: `Raise to ${cloudMoney(o.to)}` });
    else if (s.why === 'no_card') l.push({ icon: 'card', id: x.id, t: `${x.name} needs a card`, d: `It moves to ${s.tier}: ${cloudFee(s.month)}.`, act: 'card', label: 'Add card' });
  }
  return l;
}

/* ---------- The bill, the card, the limit ---------- */
const cloudCard = (c) => (c ? `${c.brand || 'Card'} ending ${c.last4}` : 'No card yet');
// { t, d, total }, or null: nothing is on it, or one before it isn't paid (that one is what counts then).
function cloudNext(v, now) {
  const b = v.pay && v.pay.state === 'fine' && v.pay.next;
  return b && { t: `Next bill, ${cloudDay(b.charge_date, now)}`, d: `${cloudMoney(b.total_micros - (b.tax_micros || 0))} in fees${b.tax_micros ? ` and ${cloudMoney(b.tax_micros)} tax` : ''}`, total: cloudMoney(b.total_micros) };
}
// Of the one that isn't paid: { d, total }, or null.
function cloudUnpaid(v, now) {
  const u = v.pay && v.pay.state !== 'fine' && v.pay.unpaid;
  return u ? { d: `${u.disputed ? 'Taken back' : 'Refused'} on ${cloudDay(u.date, now)}`, total: cloudMoney(u.total) } : null;
}
// { text, part (0 to 100, or null: no limit) }, or null.
function cloudLimit(v) {
  const l = v.limit;
  return l && (l.limit === null ? { text: `${cloudMoney(l.used)}, no limit`, part: null } : { text: `${cloudMoney(l.used)} of ${cloudMoney(l.limit)}`, part: l.limit > 0 ? Math.max(0, Math.min(100, Math.round(l.used / l.limit * 100))) : l.used > 0 ? 100 : 0 });
}
// A bill, opened → { title, total, lines: [{ t, tier, amount }] }. names: what a thing is called here, by its number at Cloud.
function cloudBill(b, next, names = {}, now) {
  const lines = (b.lines || []).map((l) => ({ t: names[l.ref] || l.name, tier: l.type === 'move_up' && l.from_tier ? `${l.from_tier} to ${l.tier}` : l.tier || '', amount: cloudMoney(l.amount_micros) }));
  if (b.tax_micros) lines.push({ t: 'Tax', tier: '', amount: cloudMoney(b.tax_micros) });
  if (b.refunded_micros) lines.push({ t: 'Given back', tier: '', amount: cloudMoney(-b.refunded_micros) });
  return { title: `${next ? 'Next bill,' : 'Bill of'} ${cloudDay(b.charge_date, now)}`, total: cloudMoney(b.total_micros), lines };
}
// What an earlier one was for: “Shop, until the next bill”. It was a new order's first days when it has no whole month.
function cloudFor(b, names = {}) {
  const l = b.lines || [], n = [...new Set(l.map((x) => names[x.ref] || x.name))], days = (x) => (Date.parse(x.to) - Date.parse(x.from)) / 86400000 + 1;
  if (!n.length) return '';
  const said = n.length > 2 ? `${n[0]} and ${n.length - 1} more` : n.join(' and ');
  return l.every((x) => x.type === 'fee' && days(x) < 28) ? `${said}, until the next bill` : said;
}
const CLOUD_PAST = { failed: 'Not paid', disputed: 'Taken back', paid: '' };
// The cloud can't be asked now.
function cloudOff(v) {
  return !v.down ? '' : v.known ? `Pylon’s cloud doesn’t answer now. This is from ${new Date(v.at).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}.` : 'Pylon’s cloud doesn’t answer now.';
}
// “150”, “$150” or “1,500.50” → millionths, or NaN.
const cloudTyped = (s) => { const t = String(s).trim().replace(/^\$\s*/, '').replace(/,(?=\d{3}(\D|$))/g, ''); return /^\d{1,7}(\.\d{1,2})?$/.test(t) ? Math.round(Number(t) * 1e6) : NaN; };
if (typeof module !== 'undefined') module.exports = { CLOUD_STATE, cloudMoney, cloudFee, cloudDay, cloudState, cloudThing, cloudAsks, cloudCard, cloudNext, cloudUnpaid, cloudLimit, cloudBill, cloudFor, CLOUD_PAST, cloudOff, cloudTyped };

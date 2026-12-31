'use strict';
// "The work in one line" on the conversation's page: what's drawn of a turn (turns.js). At work that's "Working, with Design" and the
// agent's newest words, each next ones in the place of those before (place.js); over, "Worked 4 minutes, with Design" and its answer
// there. The line opens the list of its steps, at work too.
// open: the turns whose line is opened; kept: those opened while they were at work: they fold once they're over (foldReady);
// now: one folds in this drawing; ends: the last words of each answer, by their step, with all that are part of it (endOf).
const Fold = { open: new Set(), kept: new Set(), now: false, turns: [], ends: new Map() };
const turnGoes = (t) => t.status === 'running' || (t.status === 'needs' && !!(t.working || t.there));
const lineOfTurn = (k) => document.querySelector(`#convo > [data-turn="${k}"]`);
const place = placer({
  line: lineOfTurn, words: (k) => document.querySelector(sayOn(k) ? '#convo > [data-saying]' : `#convo > .say[data-i="${k}"]`),
  clip: () => $('convo').parentElement, again: () => { if (T.task && !T.member && !FLOAT) renderTask(); }, grows: (k) => sayOn(k) && !Say.whole, less, still, takes,
});

// A line opened near the end: its list comes into view (openview.js).
const inView = openView({
  view: () => $('scroller'), holder: () => $('convo'), atEnd: () => T.atEnd, glide: (n) => glide(n), rise: (n) => rise(n), tight: () => sentMoves.room(0), line: lineOfTurn, last: listEnd, on: (k) => Fold.turns.some((x) => x.key === k && x.on),
});
// How far down that is: at work the list and the newest words under it, over the answer's first line.
function listEnd(k, end) {
  const line = lineOfTurn(k), l = line && line.nextElementSibling;
  if (!l || !l.matches('.wlist')) return null;
  let x = l.nextElementSibling;
  while (x && !x.matches('.say, .you, .by, .queued, .sum, .rowroom')) x = x.nextElementSibling;
  return end(l, x && x.matches('.say') && x.offsetHeight ? x : null);
}

// The turns from the step the page begins with.
function foldTurns(t) {
  const on = turnGoes(t), n = t.steps.length, o = { on, stopped: t.status === 'stopped' && !t.interrupted, ahead: aheadOf(t.steps, T.from, T.had, T.ahead) };
  let l = turnsOf(t, T.from, o), x = l[l.length - 1];
  place.turn(x ? x.key : null);
  if (x && on) {
    // Words that are being written stand there from their first piece on. Too soon after the ones before: those, a moment longer.
    const say = sayOn(n) && Say.n > 0;
    if (say && (T.still || place.may(n))) { l = turnsOf(t, T.from, { ...o, say: true }); x = l[l.length - 1]; place.put(n); }
    else if (x.now >= 0 && !T.still && !place.may(x.now)) { const k = place.k(); if (t.steps[k] && k >= x.from) { x.fold.add(x.now); x.fold.delete(k); x.now = k; } } else if (x.now >= 0) place.put(x.now);
    // Opened, they're a step of the list like the others once something was done after them.
    if (Fold.open.has(x.key) && x.did && x.now >= 0 && !x.keeps) x.fold.add(x.now);
  } else if (x && (place.k() === null || x.fold.has(place.k()))) { // (its answer comes where they were)
    let i = x.to - 1;
    while (i >= x.from && (t.steps[i].kind !== 'text' || t.steps[i].sub || x.fold.has(i))) i--;
    place.put(i >= x.from ? i : null);
  }
  const keys = new Set(l.map((y) => y.key)), ready = [];
  for (const k of Fold.kept) if (!keys.has(k) || !Fold.open.has(k)) Fold.kept.delete(k);
  for (const y of l) if (Fold.open.has(y.key)) { if (y.on) Fold.kept.add(y.key); else if (Fold.kept.has(y.key)) ready.push(y); }
  Fold.now = ready.length > 0 && foldReady(ready);
  if (Fold.now) for (const y of ready) { Fold.kept.delete(y.key); Fold.open.delete(y.key); }
  Fold.ends = new Map(l.map((y) => endOf(t, y)).filter((e) => e.length).map((e) => [e[e.length - 1], e]));
  return Fold.turns = l;
}
// Not while its answer is still coming in, while the user reads further up, or has something open or selected in it.
function foldReady(l) {
  if (Say.at >= 0 || T.still || !(T.atEnd || T.stick)) return false;
  const within = (n) => l.some((x) => n >= x.from && n < x.to), open = [...T.groups, ...T.expanded, ...T.msgs].some((k) => within(Number(String(k).replace(/^\D+/, '') || NaN)));
  const s = getSelection();
  return !open && !(s && !s.isCollapsed && $('convo').contains(s.anchorNode));
}
// One waits to fold, and may now (back at the end, a step closed).
function foldSoon() {
  if (!T.task || T.member || FLOAT || !T.drawnOnce) return;
  const l = Fold.turns.filter((x) => !x.on && Fold.kept.has(x.key));
  if (l.length && foldReady(l)) renderTask();
}
// Once it's drawn: words on the way are gray, till the turn is over (or they say as much as an answer does).
function foldPast() {
  const x = Fold.turns[Fold.turns.length - 1], k = x && x.on ? place.k() : null, i = k !== null && sayOn(k) ? null : k;
  for (const el of document.querySelectorAll('#convo > .say:not(.err)')) {
    const mine = k !== null && (i === null ? el.dataset.saying !== undefined : el.dataset.i === String(i));
    el.classList.toggle('past', mine && !x.keeps && !isFull(i === null ? Say.text : (T.task.steps[i] || {}).text || ''));
  }
}

/* ---------- Drawing ---------- */
const fromAgent = (it) => !!it.s && it.s.kind === 'you' && !!it.s.from && !it.s.comments;
const isFolded = (x) => !!x.line && !x.on;
function turnHtml(t, x, items) {
  if (!x.line) return flowHtml(t, items);
  const open = Fold.open.has(x.key), head = items.filter((it) => it.i < x.from + x.head), rest = items.slice(head.length), last = x === Fold.turns[Fold.turns.length - 1];
  const tip = x.at && !x.on ? ` title="${esc(`${x.stopped ? 'Stopped' : 'Ended'} ${new Date(x.at).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}${last && t.agentName ? ` · ${t.agentName}` : ''}`)}"` : '';
  let h = flowHtml(t, head) + `<button class="wl sum" data-turn="${x.key}" aria-expanded="${open}"${tip}><span>${esc(x.line)}</span>${CHEV}</button>`;
  if (open) { const l = rest.filter((it) => it.card === undefined && x.fold.has(it.i)); if (l.length) h += `<div class="wlist">${listOf(l, (it) => fromAgent(it) || (!!it.s && it.s.kind === 'text'), (it) => !!it.s && it.s.kind === 'compacted').map((e) => wstepHtml(t, e)).join('')}</div>`; }
  // (What the user did about a sign-in or a card under those words stays: it's theirs.)
  const kept = rest.flatMap((it) => (it.card === undefined && x.fold.has(it.i) ? (it.s && it.s.kind === 'text' && (t.needsIn || {})[it.i] ? [{ i: it.i, card: needsUnder(t.needsIn[it.i]) }] : []) : [it]));
  return h + flowHtml(t, kept);
}
function flowHtml(t, items) {
  let h = '';
  for (const it of items) {
    if (T.placing !== undefined && it.i <= T.placing) h += `<i hidden data-at="${it.i}"></i>`; // (goPlace, task.js)
    h += it.card !== undefined ? it.card : it.cmd ? rowHtml(t, it) : it.crew ? crewHtml(it, t) : it.s.kind === 'agent' ? agentHtml(it.s, it.i, t) : it.s.kind === 'plan' ? (planPinned(t) ? '' : planHtml(t, false)) : stepHtml(it.s, it.i, t, 1);
  }
  return h;
}
// A step: what the agent said, or was told, and in it what it did then (a click shows that).
function wstepHtml(t, { x: it, in: did }) {
  const s = it.s, i = it.i, box = (h) => `<div class="wst" data-wst="${i}">${h}</div>`, inner = () => (did.length ? `<div class="wlin">${did.map((y) => rowHtml(t, y)).join('')}</div>` : '');
  if (fromAgent(it)) {
    const key = 'm' + i, who = s.from;
    if (T.msgs.has(key)) return box(msgHtml(s, who, key) + inner());
    return box(`<button class="wsay" data-msg="${key}" data-mkey="${key}" aria-expanded="false" title="${esc(clockAt(s.at))}">${esc(who.hook ? hookWho(who) : who.name)}: ${esc(firstOf(s))}</button>`);
  }
  if (s.kind === 'compacted') return box(`<div class="say wsay">${compactSays(s.at, clockAt)}</div>`);
  if (it.cmd || s.kind !== 'text') return box(rowHtml(t, it, true));
  const key = 's' + i, open = did.length > 0 && T.groups.has(key);
  return box(`<div class="say wsay"${did.length ? ` data-step="${i}" role="button" tabindex="0" aria-expanded="${open}"` : ''}>${sayHtml(s.text, t, s.at)}</div>${open ? inner() : ''}`);
}
const firstOf = (s) => noHash(gist(s.text).first) || (s.files || []).map((p) => p.split('/').pop()).join(', ');
// One thing it did. step: it's a step by itself, as nothing was said before it.
function rowHtml(t, it, step) {
  const s = it.s, i = it.i, cls = step ? 'wsay' : 'wl';
  if (it.crew) return crewHtml(it, t);
  if (s.kind === 'agent') return agentHtml(s, i, t);
  if (s.kind === 'plan') return planPinned(t) ? '' : planHtml(t, false);
  if (s.kind === 'sent') {
    const key = 'm' + i;
    return T.msgs.has(key) ? msgHtml(s, s.to, key, { to: true }) : `<button class="${cls}" data-msg="${key}" data-mkey="${key}" aria-expanded="false" title="${esc(clockAt(s.at))}"><span>Wrote to ${esc(s.to.name)}: ${esc(firstOf(s))}</span></button>`;
  }
  if (!it.cmd) return stepHtml(s, i, t, 1);
  const open = T.expanded.has(i), why = failedOf(s), chips = open && useChips(t, [i]), ws = inWs(t, it);
  return `<button class="${cls}${open ? ' up' : ''}" data-exp="${i}" aria-expanded="${open}" title="${open ? 'Hide' : 'Show'} details"><span${it.d.mono ? ' class="mono"' : ''}>${esc(it.d.text)}</span>${why ? `<i class="sbad">${esc(why)}</i>` : ''}${ws}</button>${open ? `<div class="wlin">${detHtml(s, i, (chips ? `<div class="wuse">${chips}</div>` : '') + shotHtml(t, s))}</div>` : ''}`;
}
// Assistant works in several workspaces: which this one was in.
function inWs(t, it) {
  if (!t.assist) return '';
  const l = it.s.places || [];
  return l.length ? `<i class="inws">${l.length > 1 ? `${l.length} workspaces` : esc(t.assist.places[l[0]] || '')}</i>` : '';
}

/* ---------- A line opened or closed ---------- */
async function foldTurn(b) {
  const key = Number(b.dataset.turn), on = !Fold.open.has(key), x = Fold.turns.find((y) => y.key === key);
  if (on && x && key < x.from) { // (it began before what's drawn)
    b.disabled = true; await stepsFrom(key); b = document.querySelector(`#convo [data-turn="${key}"]`);
    if (!b) return;
    b.disabled = false;
    if (T.had <= key) T.from = key;
  }
  if (on) Fold.open.add(key); else Fold.open.delete(key);
  Fold.kept.delete(key);
  foldStep(b, `[data-turn="${key}"]`, on);
}

'use strict';
// "The work in one line" on the conversation's page: what's drawn of a turn (turns.js), and when it folds. At work all of it shows,
// one line of what it did under each sentence; over, that's one line, "Worked 4 minutes, with Design", and its answer.
// open: the turns whose line is opened; flat: those that show all of it because they were at work while shown, until they fold
// (foldReady); now: some fold in this drawing; past: which of its words stand gray, in the order they're drawn.
const Fold = { open: new Set(), flat: new Set(), now: false, past: [], turns: [], said: false };
const turnGoes = (t) => t.status === 'running' || (t.status === 'needs' && !!(t.working || t.there));

// The turns from the step the page begins with. drawn: it was drawn before (else what's over is folded at once).
function foldTurns(t) {
  const l = turnsOf(t, T.from, { on: turnGoes(t), stopped: t.status === 'stopped' && !t.interrupted, ahead: aheadOf(t.steps, T.from, T.had, T.ahead) });
  const keys = new Set(l.map((x) => x.key)), ready = [];
  for (const k of Fold.flat) if (!keys.has(k)) Fold.flat.delete(k);
  for (const x of l) if (x.on) Fold.flat.add(x.key); else if (Fold.flat.has(x.key)) { if (x.line) ready.push(x); else Fold.flat.delete(x.key); }
  Fold.now = ready.length > 0 && foldReady(ready);
  if (Fold.now) for (const x of ready) Fold.flat.delete(x.key);
  Fold.turns = l; Fold.past = [];
  return l;
}
// Not while its answer is still coming in, while the user reads further up, or has something open or selected in it.
function foldReady(l) {
  if (Say.at >= 0 || T.still || !(T.atEnd || T.stick)) return false;
  const within = (n) => l.some((x) => n >= x.from && n < x.to), open = [...T.groups, ...T.expanded, ...T.msgs].some((k) => within(Number(String(k).replace(/^\D+/, '') || NaN)));
  const s = getSelection();
  return !open && !(s && !s.isCollapsed && $('convo').contains(s.anchorNode));
}
// One waits to fold, and may now (back at the end, a line closed).
function foldSoon() {
  if (!T.task || T.member || FLOAT || !T.drawnOnce) return;
  const l = Fold.turns.filter((x) => !x.on && x.line && Fold.flat.has(x.key));
  if (l.length && foldReady(l)) renderTask();
}

/* ---------- Drawing ---------- */
// What a row of what it did stands for: a command, a message sent or come.
const isRow = (it) => it.cmd || (it.s && ((it.s.kind === 'sent' && !((T.task.assist && T.task.assist.jobs) || {})[it.i]) || (it.s.kind === 'you' && it.s.from && !it.s.comments)));
const msgOf = (s) => (s.kind === 'sent' ? s.to : s.from);
const isFolded = (x) => !!x.line && !x.on && !Fold.flat.has(x.key);
function turnHtml(t, x, items) {
  if (!isFolded(x)) return flowHtml(t, items, (it) => x.on || x.fold.has(it.i));
  const open = Fold.open.has(x.key), head = items.filter((it) => it.i < x.from + x.head), rest = items.slice(head.length), last = x === Fold.turns[Fold.turns.length - 1];
  const tip = x.at ? ` title="${esc(`${x.stopped ? 'Stopped' : 'Ended'} ${new Date(x.at).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}${last && t.agentName ? ` · ${t.agentName}` : ''}`)}"` : '';
  let h = flowHtml(t, head) + `<button class="wl sum" data-turn="${x.key}" aria-expanded="${open}"${tip}><span>${esc(x.line)}</span>${CHEV}</button>`;
  if (open) h += flowHtml(t, rest.filter((it) => x.fold.has(it.i)), () => true, true);
  // (What the user did about a sign-in or a card under those words stays: it's theirs.)
  const kept = rest.flatMap((it) => (x.fold.has(it.i) ? (it.s && it.s.kind === 'text' && (t.needsIn || {})[it.i] ? [{ i: it.i, card: needsUnder(t.needsIn[it.i]) }] : []) : [it]));
  return h + flowHtml(t, kept);
}
// dim: whether those words stand gray once something was done after them. bare: without what's under them.
function flowHtml(t, items, dim, bare) {
  let h = '';
  for (let j = 0; j < items.length;) {
    const it = items[j];
    if (T.placing !== undefined && it.i <= T.placing) h += `<i hidden data-at="${it.i}"></i>`; // (goPlace, task.js)
    if (isRow(it)) {
      const run = [];
      while (j < items.length && isRow(items[j])) run.push(items[j++]);
      h += rowsHtml(t, run);
      continue;
    }
    j++;
    if (it.card !== undefined) { h += it.card; continue; }
    const s = it.s;
    if (s.kind === 'text') Fold.past.push(!!dim && dim(it) && (!!bare || items.slice(j).some((y) => y.card === undefined && (isRow(y) || (y.s && y.s.kind !== 'you' && !sayOn(y.i))))));
    h += it.crew ? crewHtml(it, t) : s.kind === 'agent' ? agentHtml(s, it.i, t) : s.kind === 'plan' ? (planPinned(t) ? '' : planHtml(t, false)) : s.kind === 'text' && bare ? `<div class="say">${sayHtml(s.text, t, s.at)}</div>` : stepHtml(s, it.i, t, 1);
  }
  return h;
}
// What it did in a row, in one line: "Read 3 files, wrote to Review". A click shows each; one alone is itself.
function rowsHtml(t, run) {
  if (run.length === 1) { const h = rowHtml(t, run[0]); return run[0].cmd ? `<div class="wg">${h}</div>` : h; }
  const gid = run[0].i, open = T.groups.has(gid);
  const words = sumText(run.map((it) => (it.cmd ? it : { msg: it.s.kind === 'sent' ? 'to' : 'from', who: it.s.kind !== 'sent' && it.s.from.hook ? hookWho(it.s.from) : msgOf(it.s).name })), 4);
  return `<div class="wg"><button class="wl${open ? ' up' : ''}" data-grp="${gid}" aria-expanded="${open}" title="${open ? 'Hide' : 'Show'} steps"><span>${esc(words)}</span>${inWs(t, run)}</button>${open ? `<div class="wlin">${run.map((it) => rowHtml(t, it)).join('')}</div>` : ''}</div>`;
}
function rowHtml(t, it) {
  const s = it.s, i = it.i;
  if (!it.cmd) {
    const key = 'm' + i, to = s.kind === 'sent', who = msgOf(s);
    if (T.msgs.has(key)) return msgHtml(s, who, key, { to });
    const first = gist(s.text).first || (s.files || []).map((p) => p.split('/').pop()).join(', ');
    return `<button class="wl" data-msg="${key}" data-mkey="${key}" aria-expanded="false" title="${esc(clockAt(s.at))}"><b>${to ? 'Wrote to' : who.hook ? 'Hook:' : 'Heard from'} ${esc(who.hook ? hookWho(who) : who.name)}</b><span>${esc(first)}</span></button>`;
  }
  const open = T.expanded.has(i), why = failedOf(s), chips = open && useChips(t, [i]);
  return `<button class="wl${open ? ' up' : ''}" data-exp="${i}" aria-expanded="${open}" title="${open ? 'Hide' : 'Show'} details"><span${it.d.mono ? ' class="mono"' : ''}>${esc(it.d.text)}${it.n > 1 ? ` ×${it.n}` : ''}</span>${why ? `<i class="sbad">${esc(why)}</i>` : ''}</button>${open ? `<div class="wlin">${detHtml(s, i, (chips ? `<div class="wuse">${chips}</div>` : '') + shotHtml(t, s))}</div>` : ''}`;
}
// Assistant works in several workspaces: which these steps were in.
function inWs(t, run) {
  if (!t.assist) return '';
  const l = [...new Set(run.flatMap((it) => it.s.places || []))];
  return l.length ? `<i class="inws">${l.length > 1 ? `${l.length} workspaces` : esc(t.assist.places[l[0]] || '')}</i>` : '';
}
// Gray, once it's drawn: on what stands there, so it turns so and what's selected in it stays.
function foldPast() {
  const l = document.querySelectorAll('#convo > .say:not(.err)');
  l.forEach((el, k) => el.classList.toggle('past', !!Fold.past[k]));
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
  foldStep(b, `[data-turn="${key}"]`, on);
}

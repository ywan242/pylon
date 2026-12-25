'use strict';
// What waits for the user, in one place (main.js, needsList): the page "Needs you", the left panel's
// row and the card inside another agent's message all show the same cards, made here.

const line = (s) => String(s || '').replace(/\s+/g, ' ').trim();
const cut = (s, n) => { s = line(s); return s.length > n ? s.slice(0, n - 1).replace(/[\ud800-\udbff]$/, '') + '…' : s; };

// An approval's buttons, in their order.
function optsOf(q) {
  const yes = { v: 'allow', label: q.yes || 'Yes' }, always = q.always ? [{ v: 'always', label: q.always }] : [];
  return (q.alwaysFirst ? always.concat(yes) : [yes].concat(always)).concat({ v: 'deny', label: q.no || 'No' });
}
// The cards of one agent. w: what waits there: { asks, signs, keys, pays: each a line (Waits), guide, runAsk,
// page: in words, when none of those says }. → [{ q, k, title, … at }], the one its own page shows first.
// Ones only its page can settle (steps marked on a site, a command in its terminal) are k 'open'.
function cardsOf(w) {
  const out = [];
  for (const s of w.signs) out.push({ q: s.id, k: 'signin', title: s.card.title || 'Sign in', watching: s.card.watching || '', detail: s.card.detail || '', buttons: s.card.buttons.map((b) => ({ id: b.id, label: b.label, primary: !!b.primary })), at: s.at });
  for (const a of w.asks) out.push(a.type === 'question'
    ? { q: a.id, k: 'question', title: a.ask, options: (a.options || []).map((o) => ({ label: o.label, desc: o.desc || '' })), multi: !!a.multi, ...(a.auto ? { auto: a.auto } : {}), at: a.at }
    : { q: a.id, k: 'approve', title: a.ask || a.title, detail: a.detail || '', mono: !!a.mono, risky: !!a.risky, why: a.why || '', opts: optsOf(a), at: a.at });
  for (const k of w.keys) out.push({ q: k.id, k: 'key', title: k.title, detail: k.detail || '', fields: k.fields, create: !!k.create, at: k.at });
  for (const p of w.pays) out.push({ q: p.id, k: 'pay', title: p.title, detail: p.detail || '', note: p.note || '', fields: p.fields, at: p.at });
  if (w.guide) { const g = w.guide, l = g.steps.filter((x, i) => !g.done[i]); out.push({ q: g.id, k: 'open', title: g.title || `Your turn on ${g.name}`, detail: l.join('\n'), go: 'Show the page' }); }
  if (w.runAsk) out.push({ q: w.runAsk.id, k: 'open', title: w.runAsk.kind === 'password' ? 'A command asks for your password' : 'A command asks you something', detail: w.runAsk.kind === 'password' ? '' : w.runAsk.lines || '', mono: true, go: 'Open' });
  if (!out.length && w.page) out.push({ q: 'needs', k: 'open', title: w.page, detail: '', go: 'Open' });
  return out;
}

// What the user did with a card, as the line that stays in its place. p: the prompt it was; '' when
// nobody answered it (taken back, out of time).
function wordsOf(p, choice, values) {
  const v = values || {};
  if (p.type === 'question') {
    if (choice === null || choice === undefined) return 'You skipped it';
    if (choice !== 'answer') return '';
    const l = [].concat(v.picked || []).map(String), own = line(v.text);
    if (v.auto) return `No answer, so it went with “${cut(l[0], 120)}”`;
    return [l.length ? `You chose ${cut(l.join(', '), 160)}` : '', own ? `${l.length ? 'and wrote' : 'You wrote'} “${cut(own, 160)}”` : ''].filter(Boolean).join(' ') || (v.files ? 'You sent files' : '');
  }
  if (v.wrote) return 'You wrote to it instead';
  if (p.type === 'signin') return choice === 'done' ? 'You signed in' : choice === 'stop' ? 'You didn’t sign in' : '';
  if (choice === 'save') return 'You saved the key';
  if (choice === 'create') return 'It makes one for you';
  if (choice === 'pay') return 'You said yes to paying';
  if (choice === 'stop') return 'You chose Not now';
  const b = (p.buttons || []).find((x) => x.id === choice);
  return b ? `You chose ${b.label}` : '';
}

// The agents a message names that have something waiting. text: its words; list: [{ id, name, near }]
// (near: of the same workspace). The whole name, written as it's written: "Design" isn't in "Designs" or "design".
function named(text, list) {
  const words = String(text || '').replace(/```[\s\S]*?```/g, ' ');
  const at = new Map();
  for (const a of list) {
    const n = line(a.name);
    if (!n) continue;
    const re = new RegExp(`(?<![\\p{L}\\p{N}_])${n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/ /g, '\\s+')}(?![\\p{L}\\p{N}_])`, 'gu');
    // Inside a longer agent's name it's that one that's meant ("Review" in "Shop Review").
    const longer = list.filter((b) => b !== a && b.name.length > n.length && b.name.includes(n)).map((b) => b.name);
    let s = words;
    for (const l of longer) s = s.split(l).join(' '.repeat(l.length));
    const m = re.exec(s);
    if (m) at.set(a, m.index);
  }
  // Two of one name: the one near.
  const l = [...at.keys()].filter((a) => a.near || ![...at.keys()].some((b) => b.near && b.name === a.name));
  return l.sort((a, b) => at.get(a) - at.get(b)).map((a) => a.id);
}

module.exports = { cardsOf, optsOf, wordsOf, named };

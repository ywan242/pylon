'use strict';
// A call with several agents (docs/VOICE.md): whom it's with, what the others do meanwhile, and questions answered by
// voice. A call is with one agent: only that one speaks. Another's question is offered at a pause, and a yes hands the
// call over and, once answered, back. What the others finished is counted, offered once, and told when asked for.
// One question is open at a time, and a yes counts only for one that was said to its end. An answer is said back and
// ticked, and goes to its agent a moment later, so "no, the other one" still changes it. Approvals take a tap, always.
// Pure: what it needs of Pylon comes in as `o` (src/voice-main.js), so scripts/check-voice-call.js can run whole calls.
const HOLD = 3000; // an answer waits this long to be changed
const PAUSE = 1500, LULL = 3000; // nobody spoke for this long: the agent's own things, and the others'
const OFFER = 15000, ASKED = 60000; // how long an offer, and a question, is waited for
const NEWS = 90000; // at least this long between two offers of what others finished
const LATE = 60000; // "no, the other one" after the answer has gone, and a yes after an offer or an approval was let go
const NOISE = 10000; // sound this long without a word written down is the room, not the user
const LONGEST = 15000; // an answer goes after this long, whatever the room sounds like
const DESK = 45000; // a turn of the desk whose end never came
const SILENT = 'Pylon has said it to the user itself. Your work is done: write nothing at all, not a word.';

const norm = (s) => String(s || '').toLowerCase().replace(/[’‘]/g, "'").replace(/[^\p{L}\p{N}' ]+/gu, ' ').replace(/\s+/g, ' ').trim();
const YES = /^((yes|yeah|yep|yup|sure|ok|okay|please|right|correct|exactly|definitely|absolutely|mm hmm|mhm|uh huh)( |$))+(please|do it|do that|go ahead|go for it|take it|let's hear( it| them)?|tell me|i do|i would)?$|^(go ahead|go on|do it|take it|let's hear( it| them)?|tell me|i'll take it|go for it|((yes|yeah|ok|okay|sure) )?(that )?(sounds good|works for me|works|good idea)( to me)?)$/;
const NO = /^(no|nope|nah|not now|no thanks|no thank you|not yet|later|maybe later|skip( it)?|leave it|not right now)( thanks| thank you| please| not now| later)*$/;
const LATER = /^(no )?(later|not now|maybe later|not yet|skip( it| that| this one)?|next( one)?|leave (it|that)( for later| open| for now)?|i'll (answer|do|decide)( it| that)? later|ask me later|not right now)( please)?$/;
const PICK = /^(yes )?(i'?ll |i |let's |just )?((go|do) )?(with )?(your (pick|choice|advice|suggestion|recommendation)|you (pick|choose|decide)|whatever you (think|suggest|recommend|say|like)( is best)?|what you (suggest|recommend|said|say)|(as|like) you (suggest|recommend|said|say)|the one you('d| would)? (picked|pick|suggested|suggest|recommended|recommend|take)|the recommended( one)?)$/;
const WANTS = /^(what|what's|whats|why|how|which|who|when|where|is|are|does|do you|can|could|would|tell me more|explain|say (that|it) again|repeat|describe)\b/;
const TURN = /^((no|nope|wait|actually|sorry|hold on|oh|not that( one)?|i mean|i meant|make (it|that)|change (it|that) to)( |$))+/;
const ORD = ['first', 'second', 'third', 'fourth', 'fifth', 'sixth'], NUM = ['one', 'two', 'three', 'four', 'five', 'six'];
const FEW = ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten'];
const LITTLE = new Set('the a an one please i i\'d i\'ll would like want go with take let\'s let us just do for me my choose pick option answer number think it that\'s that is to and of us we should ok okay yes yeah sure um uh'.split(' '));
// Said while thinking, or to be polite: no answer to anything.
const FILL = /^((um+|uh+|uhm|erm?|hm+|well|so|hey|hello|oh|ah|let me (think|see)( about (it|that))?|let's see|give me a (second|moment|minute|sec)|(just )?(a|one|1) (second|moment|minute|sec)|hold on|hang on|wait|i don't know( yet)?|i'm not sure( yet)?|not sure( yet)?|i'm thinking|thinking|thanks|thank you|thanks a lot|cheers|great|cool|nice|please|ok|okay)( |$))+$/;
// Heard, more than agreed: enough for a yes-or-no question and an offer, not to pick one of several.
const NOD = /^((ok|okay|right|mm hmm|mhm|uh huh)( |$))+$/;
const PRAISE = /^((great|cool|nice)( |$))+$/; // (an answer all the same, to a question in their own words)
const HUM = /^((um+|uh+|hm+|well|ok|okay|i don't know|i'm not sure|not sure)( |$))+/;
const picks = (t) => PICK.test(t) || PICK.test(t.replace(HUM, '').trim());
// A job for someone, not one of a question's answers.
const JOB = /^((and|also|ok|okay|please|then|oh|hey) )*(tell|ask|message|remind|call|let) \w+/;
// Words that would press a card's button: "approve it", "book it", or what the card itself says ("send the invoice").
const press = (t, line) => {
  const w = t.split(' ').filter((x) => !LITTLE.has(x)), on = new Set(norm(line).split(' '));
  return w.length > 0 && (w.every((x) => on.has(x)) || (w.length === 1 && /^(approve|allow|accept|confirm|book|pay|buy)$/.test(w[0])));
};
const few = (n) => FEW[n] || String(n);
const low = (s) => (/^(I\b|[A-Z]{2}|[A-Z][a-z]*[A-Z])/.test(s) ? s : s.charAt(0).toLowerCase() + s.slice(1));
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const bare = (s) => String(s || '').replace(/[\s.!,;:]+$/, '');
const cut = (s, n) => { s = String(s || '').trim(); if (s.length <= n) return s; const c = s.slice(0, n); return bare(c.slice(0, Math.max(c.lastIndexOf(' '), n / 2))); };
// The first sentence of an answer, short enough to be one of several.
const first = (s, n = 160) => cut((String(s || '').match(/^[\s\S]*?[.!?。！？](?=\s|$)/) || [String(s || '')])[0], n);
const sent = (s) => (/[.!?。！？]$/.test(s) ? s : s + '.');
const list = (l, or) => (l.length < 2 ? l.join('') : `${l.slice(0, -1).join(', ')}${l.length > 2 ? ',' : ''} ${or} ${l[l.length - 1]}`);

// Which answer the words mean: { i } its number, 'unclear' (they point at one, but not which), or null (something else).
// had: the answer they had given, for "the other one".
function match(text, opts, had = -1) {
  const t = norm(text), labels = opts.map((x) => norm(x.label)), n = opts.length;
  if (!t || !n) return null;
  let i = labels.indexOf(t);
  if (i >= 0) return { i };
  if (picks(t)) return { i: 0 };
  // "One.", "number two, please", "3".
  const no = t.match(/^(?:(?:number|option|answer|i'd|i'll|go|with|take) )*(one|two|three|four|five|six|[1-9])(?: please)?$/);
  if (no) { const x = NUM.includes(no[1]) ? NUM.indexOf(no[1]) : Number(no[1]) - 1; return x < n ? { i: x } : 'unclear'; }
  if (YES.test(t)) { i = labels.findIndex((l) => /^yes\b/.test(l)); if (i >= 0) return { i }; return labels.some((l) => /^no\b/.test(l)) && n === 2 ? { i: labels.findIndex((l) => !/^no\b/.test(l)) } : { i: 0 }; }
  if (/^(no|nope|nah|no thanks|no thank you)$/.test(t)) { i = labels.findIndex((l) => /^(no|don't|not)\b/.test(l)); return i >= 0 ? { i } : 'unclear'; }
  const words = t.split(' '), core = words.filter((w) => !LITTLE.has(w));
  if (/\bother( one)?$/.test(t) && core.every((w) => w === 'other' || w === 'no')) return n === 2 ? { i: had >= 0 ? 1 - had : 1 } : 'unclear';
  // "The second one", "number two", "option 2", "the last".
  const o = core.length === 1 || /\b(number|option|answer)\b/.test(t) ? core.length === 1 && core[0] === 'last' ? n - 1 : ORD.indexOf(core[0]) >= 0 && core.length === 1 ? ORD.indexOf(core[0]) : /\b(number|option|answer) (\w+)$/.test(t) ? ((x) => (NUM.includes(x) ? NUM.indexOf(x) : Number(x) - 1))(t.match(/\b(number|option|answer) (\w+)$/)[2]) : -1 : -1;
  if (o >= 0) return o < n ? { i: o } : 'unclear';
  if (!core.length) return null;
  // Its words, or enough of them to be no other's: "the short one" for "Short hair", "fix it" for "Fix the hair".
  const has = labels.map((l) => { const w = l.split(' '); return core.every((x) => w.some((y) => y === x || (x.length > 3 && y.startsWith(x)) || (y.length > 3 && x.startsWith(y)))); });
  if (has.filter(Boolean).length === 1) return { i: has.indexOf(true) };
  if (has.filter(Boolean).length > 1) return 'unclear';
  return /^(the|that|this) \w+( \w+)? one$/.test(t) ? 'unclear' : null;
}
// Several at once, where they may pick several: "the first and the last".
function matches(text, q) {
  if (!q.multi) return null;
  if (/^(all|both|everything|all of (them|it)|both of them)$/.test(norm(text))) return q.options.map((x, i) => i);
  const l = String(text).split(/,|\band\b|\bplus\b/i).map((x) => x.trim()).filter(Boolean).map((x) => match(x, q.options));
  return l.length > 1 && l.every((x) => x && x !== 'unclear') ? [...new Set(l.map((x) => x.i))] : null;
}

/* The words */
const labelsIn = (ask, opts) => { const w = new Set(norm(ask).split(' ')); return opts.every((x) => norm(x.label).split(' ').every((y) => w.has(y))); };
// What an answer means, in a few words: up to its first stop.
const why = (d) => cut(bare(String(d || '').split(/[.;](?=\s|$)/)[0]), 110);
// The answer the agent would take, when it says why: only then can a yes to several answers mean it.
const pickOf = (q) => ((q.options || []).length > 1 && q.options[0].desc ? why(q.options[0].desc) : '');
// A question as a person asks it: what it is, the answers unless they're in it, and the one the agent would take (its
// first, when it says why). of: another's, told by the agent on the call.
function wordsOf(q, of) {
  const opts = q.options || [], ask = cut(q.ask, 300), one = opts[0], pick = pickOf(q), I = of ? 'It would' : 'I’d';
  if (!opts.length) return sent(ask);
  if (opts.length > 3) return `${sent(ask)} There are ${few(opts.length).toLowerCase()} answers. ${pick ? `${I} go with: ${bare(one.label)}. Then: ${bare(opts[1].label)}.` : `The first two: ${bare(one.label)}, or ${low(bare(opts[1].label))}.`} The rest are on the card.`;
  const which = labelsIn(ask, opts) ? '' : ` ${cap(list(opts.map((x, i) => (i ? low(bare(x.label)) : bare(x.label))), 'or'))}?`;
  return `${sent(ask)}${which}${pick ? ` ${I} go with ${q.options.length > 1 && bare(one.label).split(' ').length > 1 ? `the first: ${low(pick)}` : `${low(bare(one.label))}: ${low(pick)}`}.` : ''}`;
}
const shortOf = (q) => (q.options.length ? `${cap(list(q.options.slice(0, 4).map((x, i) => (i ? low(bare(x.label)) : bare(x.label))), 'or'))}?` : sent(cut(q.ask, 200)));
const backOf = (labels, text, changed) => {
  if (text && !labels.length) return text.length > 100 ? 'Got it.' : `OK: ${low(sent(bare(text)))}`;
  const l = bare(list(labels, 'and'));
  if (/^(yes|no)\b/i.test(l)) return `OK, ${low(l)}.`;
  return changed ? `${cap(l)}, then.` : l.split(' ').length < 3 && labels.length === 1 ? `${cap(l)} it is.` : `OK: ${low(l)}.`;
};

function setUp(o) {
  const now = o.now || Date.now;
  let to = '', back = '', goBack = false, on = false;
  let open = null; // what waits for their word: { kind: 'offer' | 'news' | 'q' | 'card', id, q, said, at, walk }
  let pend = null, last = null; // the answer not sent yet, and the one just sent
  let held = null; // the call's agent's answer, until it can be said: { text, team }
  let kept = null; // the same of the agent they go back to
  let lapsed = null; // an offer or an approval nobody answered: a late yes is still for it, as long as nothing else was said
  let readText = ''; // the call's agent's answer read last
  let line = [], known = new Set(), lookedAt = 0; // others who need the user, not offered yet; what waited before the call (told when they ask what's waiting)
  let walk = null; // "What's waiting for me?": who is still to come
  let card = '', cardQ = ''; // whose card is shown under the call, and which
  let others = new Map(); // who finished meanwhile: id → { text, gave, offered }
  let told = new Set(), asked = new Set(), gave = new Set(); // questions said; who got something the user said; and who was given a job in this call
  let user = 0, from = 0, wrote = 0, loud = 0, loudFrom = 0, desk = 0, newsAt = 0, shown = '', tries = new Map();
  const name = (id) => o.name(id) || 'Pylon';
  // An agent can have several open: the one it waits for now comes first, then the newest. want: just that one, if it's still there.
  const qs = (id) => (id && o.may(id) ? o.questions(id) : []), cs = (id) => (id && o.may(id) ? o.cards(id) : []);
  const q = (id, want) => (want ? qs(id).find((x) => x.id === want) : qs(id)[0]) || null;
  const cardOf = (id, want) => (want ? cs(id).find((x) => x.id === want) : cs(id)[0]) || null;
  const spoke = () => Math.max(user, o.until());

  function show() {
    const n = [...others.keys()].filter(o.may).length;
    const sub = back ? `Then back to ${name(back)}` : open && open.kind === 'news' ? '' : n ? `${n} other${n > 1 ? 's' : ''} finished` : to && o.team(to) && !o.busy(to) ? 'Waiting for its team' : '';
    const s = { type: 'call', to: to ? { id: to, name: name(to) } : null, sub, offer: open && open.kind === 'offer' ? { id: open.id, name: name(open.id) } : null, card: card && card !== to ? card : '', cardQ: card && card !== to ? cardQ : '', ask: open && open.kind === 'q' && !open.walk ? open.id : '' };
    const k = JSON.stringify(s) + (card ? JSON.stringify(cardOf(card, cardQ)) : '');
    if (k !== shown) { shown = k; o.show(s); }
  }
  function say(text, x, quiet) {
    lapsed = null;
    if (x) { x.said = false; x.at = now(); }
    o.say(text, { quiet: !!quiet, asks: !!x, done: (how) => {
      if (!x || open !== x) return;
      // Never a word of it was heard: said again, once.
      if (how === 'none') { const k = x.id + (x.q || x.kind); if (!tries.get(k)) { tries.set(k, 1); say(text, x, quiet); return; } }
      x.said = how === 'done'; x.at = now();
    } });
  }
  const shut = () => { open = null; };

  function ask(id, x, how, want) { // how: '' the call's own, 'here' just handed over, 'first' | 'next' | 'one' in a round
    const y = q(id, want);
    told.add(y.id);
    open = { kind: 'q', id, q: y.id, walk: !!x };
    say(x ? `${how === 'next' ? 'Next, ' : ''}${name(id)}${how === 'first' ? ' first' : ''}: ${wordsOf(y, true)}` : `${how === 'here' ? `${name(id)} here. ` : ''}${wordsOf(y)}`, open, !x);
    o.note(`Pylon is asking the user for ${name(id)}: “${cut(y.ask, 300)}” The answers: ${y.options.map((z, i) => `${i + 1}. ${z.label}${z.desc ? ` (${z.desc})` : ''}`).join('; ') || 'in their own words'}. Hand off what they say next, whatever it is, without a word of your own.`);
    show();
  }
  function tapFor(id, pre, want) {
    const c = cardOf(id, want);
    told.add(c.id); card = id; cardQ = c.id;
    open = { kind: 'card', id, q: c.id, walk: !!walk };
    const line = id === to ? cap(c.mine) : `${name(id)} ${c.line}`;
    say(`${pre || ''}${line}${c.tap ? ` That takes ${o.tap()}.` : ''}`, open);
    o.note(`Pylon told the user: “${cut(line, 300)}” Its card is open for them, and only they can press it. Never name its buttons. Hand off what they say next, whatever it is, without a word of your own.`);
    show();
  }
  function turn(id) { to = id; o.turn(id); others.delete(id); line = line.filter((x) => x.id !== id); readText = '';
    // What the one they leave has answered isn't lost: it's said when they're back, or counted with the others'.
    const l = [held, kept].filter(Boolean);
    held = kept = null;
    for (const x of l) if (x.id === id) held = x; else if (x.id === back) kept = x; else if (o.may(x.id)) others.set(x.id, { text: x.text, gave: true, offered: false });
  }

  // Whether the thing that's open is still there: it may have been answered with a tap.
  function gone() {
    if (card && !cardOf(card, cardQ)) card = '';
    if (pend && !q(pend.id, pend.q)) { o.picked(pend.id, pend.q, null); pend = null; shut(); after(); }
    if (!open) return;
    if ((['q', 'offer'].includes(open.kind) && !q(open.id, open.q)) || (open.kind === 'card' && !cardOf(open.id, open.q))) { const w = open.walk; shut(); if (w || back) after(); }
  }
  const after = () => { if (walk) walk.go = true; else if (back) goBack = true; };
  function nextWalk(n) {
    walk.go = false;
    let at;
    while ((at = walk.ids.shift())) if (q(at.id, at.q) || cardOf(at.id, at.q)) break;
    if (!at) { walk = null; say('That’s all.'); show(); return; }
    const pre = n ? `${few(n)} thing${n > 1 ? 's' : ''}. ` : '';
    const id = at.id, y = q(id, at.q);
    if (!y) { tapFor(id, pre || 'Next, ', at.q); return; }
    told.add(y.id); line = line.filter((x) => x.id !== id);
    open = { kind: 'q', id, q: y.id, walk: true };
    say(`${pre || 'Next, '}${name(id)}${n > 1 ? ' first' : ''}: ${wordsOf(y, id !== to)}`, open);
    show();
  }

  function commit() {
    const p = pend, y = q(p.id, p.q);
    pend = null; shut();
    if (y) { last = { id: p.id, q: p.q, ask: y.ask, options: y.options, i: p.i, picked: p.picked, at: now() }; asked.add(p.id); gave.add(p.id); o.send(p.id, p.q, { picked: p.picked, text: p.text }); }
    after(); show();
  }
  function choose(id, y, picked, text, changed) {
    pend = { id, q: y.id, picked: picked.map((i) => y.options[i].label), i: picked.length === 1 ? picked[0] : -1, text: text || '', at: now(), walk: open && open.walk };
    told.add(y.id);
    if (!open || open.kind !== 'q' || open.q !== y.id) open = { kind: 'q', id, q: y.id, said: true, at: now(), walk: !!walk };
    const back1 = backOf(pend.text ? [] : pend.picked, pend.text, changed);
    o.picked(id, y.id, pend.picked, back1); // (its words are on the call too, for as long as it can be changed)
    say(back1);
    show();
    return SILENT;
  }

  function news() {
    lapsed = null; readText = '';
    const l = [...others].filter(([id]) => o.may(id));
    others.clear(); if (open && open.kind === 'news') shut();
    if (!l.length) { say('Nothing new from the others.'); show(); return SILENT; }
    if (l.length === 1) o.answer(name(l[0][0]), l[0][1].text);
    else { const five = l.slice(0, 5); say(five.map(([id, x]) => `${name(id)}: ${sent(first(x.text))}`).join(' ') + (l.length > 5 ? ` And ${few(l.length - 5).toLowerCase()} more.` : '')); }
    show();
    return SILENT;
  }
  function take(yes, tapped) {
    gone(); again();
    if (!open || !['offer', 'news'].includes(open.kind)) return open || pend ? 'Nothing is offered now: an agent asked a question. Use answer, with the user\'s words.' : 'Nothing is offered now. If the user meant something else, do that.';
    if (yes && !tapped && !open.said) return notYet();
    const x = open;
    if (x.kind === 'news') { if (yes) return news(); shut(); say('OK.'); show(); return SILENT; }
    shut();
    if (!yes) { say('OK, later.'); show(); return SILENT; }
    if (!q(x.id, x.q)) { say('It was answered already.'); show(); return SILENT; }
    if (!back) back = to;
    turn(x.id);
    ask(x.id, false, 'here', x.q);
    return SILENT;
  }

  // A yes that comes after an offer or an approval was let go is for that one, not for the call's agent.
  function again() {
    const x = lapsed;
    if (!x || open || pend || now() - x.at > LATE || (x.kind === 'card' ? !cardOf(x.id, x.q) : x.kind === 'offer' && !q(x.id, x.q))) return;
    lapsed = null; open = x;
  }
  // What the user said, before it goes to an agent: an answer, or a yes or a no, to what's open. → what the desk is told,
  // or null: it isn't about any of that, and goes on to the agent.
  // choice: the answer the desk took them to mean, by its number or its name.
  function words(text, id, choice) {
    const r = heed(text, id, choice);
    if (r === null && !FILL.test(norm(text))) lapsed = null; // (they went on to something else)
    return r;
  }
  function heed(text, id, choice) {
    gone();
    if (id === to) id = '';
    const t = norm(text), yes = YES.test(t), no = NO.test(t);
    if (yes || no || (lapsed && lapsed.kind === 'card' && press(t, (cardOf(lapsed.id, lapsed.q) || {}).line))) again();
    if (pend) pend.through = true; // (what they said since is known now)
    // (Unless it's one of the answers: "Send it now or wait?" "Wait.")
    const at = pend || (open && open.kind === 'q' ? open : null), asked1 = at && q(at.id, at.q), own = !asked1 ? -1 : asked1.options.length ? asked1.options.findIndex((x) => norm(x.label) === t) : open && PRAISE.test(t) ? 0 : -1;
    if (pend && own >= 0 && own !== pend.i && asked1.options.length) return choose(pend.id, asked1, [own], '', true);
    if (FILL.test(t) && !yes && own < 0 && (pend ? !TURN.test(t) : open)) { if (open) open.at = now(); return SILENT; }
    if (pend) {
      const y = q(pend.id, pend.q), rest = t.replace(TURN, '').trim(), turned = rest !== t;
      const m = rest ? match(rest, y.options, pend.i) : null, same = m && m !== 'unclear' && m.i === pend.i;
      if (same || (pend.text && norm(pend.text) === t)) return SILENT; // the desk said it twice
      if (m && m !== 'unclear' && (turned || !yes) && !PICK.test(rest)) return choose(pend.id, y, [m.i], '', true);
      if ((turned && (!rest || m === 'unclear')) || no) { o.picked(pend.id, pend.q, null); open = { kind: 'q', id: pend.id, q: pend.q, walk: pend.walk, plain: true }; pend = null; say(`Which one, then? ${shortOf(y)}`, open); show(); return SILENT; }
      if (yes) return SILENT;
      if (turned && rest && !WANTS.test(rest) && !id) return choose(pend.id, y, [], String(text).replace(/^\s*((no|nope|wait|actually|sorry|hold on|oh)[\s,.]+)+/i, ''), true);
      commit();
    }
    if (last && now() - last.at < LATE && TURN.test(t)) {
      const rest = t.replace(TURN, '').trim(), m = rest && match(rest, last.options, last.i);
      // With another question open, it's for that one when it names one of its answers. "The other one" is only when one was suggested.
      const x = open && open.kind === 'q' && open.q !== last.q ? open : null, y = x && q(x.id, x.q), z = y && !(/\bother( one)?$/.test(rest) && !suggested(x, y)) ? match(rest, y.options) : null;
      if (z && !x.said && m && m !== 'unclear' && m.i !== last.i) return `NOT SENT. That can be for ${name(last.id)}'s question or for ${name(x.id)}'s, which was still being said. Ask in a few words which one.`;
      if (z) return answer(y, text, choice);
      if (m && m !== 'unclear' && m.i !== last.i && !YES.test(rest) && !PICK.test(rest)) {
        const l = last.options[m.i].label, x = last;
        last = null; asked.add(x.id);
        o.tell(x.id, `${l} instead${x.picked.length ? ` of ${x.picked.join(', ')}` : ''}, on your question “${cut(x.ask, 200)}”.`);
        say(`${cap(bare(l))}, then. ${name(x.id)} knows.`);
        return SILENT;
      }
    }
    if (open && (open.kind === 'offer' || open.kind === 'news')) {
      if (yes) return take(true);
      if (no) return take(false);
      shut(); show();
    }
    if (open && open.kind === 'card' && (!id || id === open.id)) {
      if (LATER.test(t) || no) { const w = open.walk; shut(); say('It stays.'); if (w) walk.go = true; show(); return SILENT; }
      if (yes || press(t, (cardOf(open.id, open.q) || {}).line)) { say('I can’t press that one. The card is open for you.', open); return SILENT; }
      shut();
    }
    if (open && open.kind === 'q' && (!id || id === open.id)) return answer(q(open.id, open.q), text, choice);
    const who = id || to, y = q(who);
    // Asked before it was said: it's said first, unless they name one of its answers.
    if (y && y.live) {
      const m = !yes && !no && !PICK.test(t) ? match(text, y.options) : null;
      if (m && m !== 'unclear') return choose(who, y, [m.i]);
      if (told.has(y.id)) { open = { kind: 'q', id: who, q: y.id, said: true, at: now() }; return answer(y, text, choice); }
      if (who === to) { ask(who, false, ''); return `NOT SENT. ${name(who)} waits for an answer first, and Pylon is asking the user now. Write nothing at all.`; }
      return `NOT SENT. ${name(who)} waits for the user's answer first: “${cut(y.ask, 300)}” ${shortOf(y)} Say so, and ask which.`;
    }
    if ((yes || no) && who === to && !LATER.test(t) && o.fresh(from)) return `NOT SENT. The user's “${cut(text, 30)}” came just as something new began to be read, so it isn't for that. Ask in a few words what it was for.`;
    return null;
  }
  const notYet = () => 'NOT SENT. That came before the question had been said to its end. Ask in a few words what the yes was for.';
  // Whether the user heard which answer the agent would take.
  const suggested = (x, y) => !x.plain && !!pickOf(y);
  function answer(y, text, choice) {
    const x = open;
    // "No, the second one": what comes after the no.
    if (TURN.test(norm(text)) && match(text, y.options) === null) { const rest = String(text).replace(/^\s*((no|nope|wait|actually|sorry|hold on|oh)\b[\s,.]*)+/i, ''); if (norm(rest) && match(rest, y.options)) text = rest; }
    const t = norm(text);
    if (LATER.test(t) && match(text, y.options) === null) { const w = x.walk; shut(); say('It stays.'); if (w) walk.go = true; else if (back) goBack = true; show(); return SILENT; }
    if (/\?\s*$/.test(String(text)) || WANTS.test(t)) {
      if (match(text, y.options) === null) { x.said = true; x.at = now(); return `NOT SENT: that's a question, not an answer. ${name(x.id)} asked: “${cut(y.ask, 400)}” The answers: ${y.options.map((z, i) => `${i + 1}. ${z.label}${z.desc ? ` (${z.desc})` : ''}`).join('; ')}. Answer the user from this alone, in one or two short sentences, then ask which one. If it isn't said here, say so.`; }
    }
    if (!x.said && (YES.test(t) || picks(t))) return notYet();
    // A yes is an answer to a yes-or-no question, or to the one the agent would take: else, which one?
    if (YES.test(t) && y.options.length > 1 && !y.options.some((z) => /^(yes|no)\b/.test(norm(z.label)) || norm(z.label) === t) && (NOD.test(t) || !suggested(x, y))) { x.plain = true; say(shortOf(y), x); return SILENT; }
    // Nor does a yes or a no answer "What should it do?".
    if (!y.options.length && (YES.test(t) || NO.test(t)) && /^(what|which|how|who|where|when|why)\b/.test(norm(y.ask.split(/(?<=[.?!])\s+/).filter((z) => z.includes('?')).pop() || y.ask))) { say(sent(cut(y.ask, 200)), x); return SILENT; }
    if (JOB.test(t) && y.options.length && match(text, y.options) === null && x.job !== t) { x.job = t; return `NOT SENT. It sounds like a job, not an answer to ${name(x.id)}'s question “${cut(y.ask, 200)}”. If it's for another agent, give it to that one with its id. If it is their answer, call answer again with the same words.`; }
    // "You pick", when the agent named none: the agent gets those words, and picks.
    if (picks(t) && y.options.length > 1 && !pickOf(y)) return choose(x.id, y, [], String(text).trim());
    const many = matches(text, y);
    if (many) return choose(x.id, y, many);
    const m = match(text, y.options);
    if (m && m !== 'unclear') return choose(x.id, y, [m.i]);
    const c = norm(choice), by = !c ? -1 : /^\d+$/.test(c) ? Number(c) - 1 : y.options.findIndex((z) => norm(z.label) === c);
    if (by >= 0 && by < y.options.length) return choose(x.id, y, [by], m === 'unclear' ? '' : String(text).trim());
    if (m === 'unclear') { say(shortOf(y), x); return SILENT; }
    return choose(x.id, y, [], String(text).trim());
  }

  const idsOf = (id) => [...qs(id), ...cs(id)].map((x) => x.id);
  // Who else began to need the user since the call did.
  function look() {
    if (now() - lookedAt < 1000) return;
    lookedAt = now();
    for (const id of o.waiting()) if (id !== to && id !== back && !line.some((x) => x.id === id) && idsOf(id).some((x) => !known.has(x) && !told.has(x))) line.push({ id });
  }
  // A moment at a time: what can be said now, one thing, the most pressing first.
  function tick() {
    if (!on) return;
    if (to && !o.may(to)) { const n = o.name(to); back = ''; goBack = false; if (open && open.id === to) shut(); if (pend && pend.id === to) pend = null; turn(o.home()); say(`${n || 'It'} was archived. ${to ? `You’re with ${name(to)} now.` : 'You’re talking to Pylon.'}`); show(); return; }
    gone();
    look();
    show();
    if (desk && now() - desk > DESK) desk = 0;
    if (pend && now() - pend.at > LONGEST) { commit(); return; }
    const quiet = now() - spoke();
    if (desk || !o.idle() || quiet < PAUSE) return;
    // They spoke since: what it was is known once the desk has had it.
    if (pend && user > pend.at + 300 && !pend.through && now() - user < 9000) return;
    if (pend) { if (quiet >= HOLD && now() - pend.at >= HOLD) commit(); return; }
    if (open) {
      const long = now() - Math.max(open.at, spoke()), w = open.walk;
      if (open.kind === 'q' ? long < ASKED : open.kind === 'card' ? long < (w ? ASKED : LULL) : long < OFFER) return;
      const k = open.kind, x = open;
      shut();
      if (k !== 'q') { x.at = now(); lapsed = x; }
      if (k === 'q' && w) walk = null; else if (k === 'card' && w) walk = null;
      if (k === 'q' && back) goBack = true;
      show();
      return;
    }
    if (walk) { if (walk.go) nextWalk(0); return; }
    if (goBack) { const b = back; goBack = false; back = ''; turn(o.may(b) ? b : o.home()); if (to) say(`Back with ${name(to)}.`); show(); return; }
    if (held && held.id === to && !(held.team && o.team(to))) { const h = held; held = null; lapsed = null; readText = h.text; o.answer('', h.text); show(); return; }
    const next = (x, i) => !told.has(x.id) && (!i || !known.has(x.id)), y = qs(to).find(next);
    if (y) {
      // (One that Pylon made of the words just read whole: heard already.)
      if (y.made && y.made === readText && o.whole()) { told.add(y.id); open = { kind: 'q', id: to, q: y.id, said: true, plain: true, at: now() }; } else ask(to, false, '', y.id);
      return;
    }
    const c = cs(to).find(next);
    if (c) { tapFor(to, '', c.id); return; }
    if (back || quiet < LULL) return;
    while (line.length) {
      const { id } = line.shift(), has = (x) => !told.has(x.id) && !known.has(x.id), z = qs(id).find(has), k = cs(id).find(has);
      if (id === to || !(z || k)) continue;
      if (z) { told.add(z.id); open = { kind: 'offer', id, q: z.id }; say(`${name(id)} has a question. Take it now?`, open); o.note(`Pylon asked the user whether to take a question from ${name(id)} now. Their yes or no: take.`); show(); } else tapFor(id, '', k.id);
      return;
    }
    const fresh = [...others].filter(([id, x]) => !x.offered && o.may(id)), mine = fresh.find(([, x]) => x.gave);
    if (!fresh.length || (!mine && now() - newsAt < NEWS)) return;
    for (const x of others.values()) x.offered = true;
    newsAt = now(); open = { kind: 'news' };
    const n = others.size;
    say(n === 1 ? `${name(fresh[0][0])} ${fresh[0][1].gave ? 'has answered' : 'finished'}. Want to hear?` : `${few(n)} others finished. Want to hear?`, open);
    o.note('Pylon asked the user whether to hear what others finished. Their yes or no: take.');
    show();
  }

  return {
    // The call is on, with this agent ('': Pylon itself).
    begin(id) {
      on = true; back = ''; goBack = false; open = pend = last = held = kept = lapsed = walk = null; readText = ''; wrote = loud = loudFrom = 0; card = ''; line = []; others = new Map(); told = new Set(); asked = new Set(); gave = new Set(); tries = new Map();
      user = now(); desk = 0; newsAt = 0; shown = ''; to = id || ''; lookedAt = 0;
      known = new Set(o.waiting().flatMap(idsOf));
      show();
    },
    // Over: an answer given goes, though its moment isn't up.
    end() { if (!on) return; if (pend) commit(); on = false; open = held = walk = null; },
    on: () => on, to: () => to, tick, words, take, news,
    // The user turned to another agent themself: there's no way back by itself.
    turnTo(id) { if (pend) commit(); back = ''; goBack = false; walk = null; shut(); turn(id); show(); },
    waiting() {
      const ids = o.waiting().flatMap((id) => idsOf(id).map((x) => ({ id, q: x })));
      if (pend) commit();
      shut(); goBack = false; line = [];
      if (!ids.length) { say('Nothing is waiting for you.'); show(); return SILENT; }
      walk = { ids, go: false };
      nextWalk(ids.length);
      return SILENT;
    },
    // What was said went to this agent. / It was given a job.
    given(id) { asked.add(id); gave.add(id); others.delete(id); },
    status(id, was, st, text) {
      if (!on) return;
      if (!was || !['done', 'failed'].includes(st)) return;
      const direct = asked.delete(id), t = st === 'failed' ? 'It stopped with an error.' : text || 'It’s done.';
      if (id === to || id === back) { if (id === to) held = { id, text: t, team: !direct && o.team(id) }; else kept = { id, text: t, team: !direct && o.team(id) }; return; }
      // One of a team works for its lead; and a lead whose team still works isn't done.
      if (!gave.has(id) && (o.lead(id) || o.team(id))) return;
      others.set(id, { text: t, gave: gave.has(id) || direct, offered: false });
    },
    // written: known only from the words written down, which can come seconds after they were said.
    // Sound that goes on and on without a word is a TV or a café: it holds nothing up.
    heard(written) {
      if (written) wrote = now();
      else { if (now() - loud > 2500) loudFrom = now(); loud = now(); if (now() - Math.max(loudFrom, wrote) > NOISE) return; }
      if (written && pend) return;
      if (now() - user > PAUSE) from = now(); user = now();
    },
    busy(x) { desk = x ? now() : 0; if (!x && pend && user > pend.at + 300) pend.through = true; if (!x) user = Math.max(user, now() - PAUSE); },
    asking: () => (open && open.said !== undefined ? open.kind : ''),
  };
}
module.exports = { setUp, match, wordsOf, backOf, SILENT };

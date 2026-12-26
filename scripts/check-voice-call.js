'use strict';
// Whole calls played against src/voice-call.js, with a clock of its own: npm run check runs it.
const assert = require('assert');
const { setUp, match, wordsOf, SILENT } = require('../src/voice-call');

function world() {
  let t = 1000000, speaking = 0;
  const W = { log: [], sent: [], told: [], shows: [], ticks: [], Q: {}, C: {}, team: {}, busy: {}, lead: {}, gone: {}, names: { M: 'Moderator', L: 'Tidelight Lead', H: 'Home', T: 'Travel', S: 'Strategist', A: 'Assistant' } };
  let done = null;
  const speak = (who, text, d) => { W.log.push(`${who}${text}`); speaking = t + 1000 + text.length * 30; done = d || null; };
  W.c = setUp({
    now: () => t, say: (text, x) => speak('', text, x && x.done), answer: (name, text) => speak(name ? `${name} says: ` : 'ANSWER ', text), note() {}, idle: () => t >= speaking, until: () => Math.min(t, speaking), fresh: () => !!W.fresh, whole: () => true,
    name: (id) => W.names[id], may: (id) => !!W.names[id] && !W.gone[id], home: () => 'A', busy: (id) => !!W.busy[id], team: (id) => !!W.team[id], lead: (id) => !!W.lead[id],
    questions: (id) => [].concat(W.Q[id] || []), cards: (id) => [].concat(W.C[id] || []), waiting: () => Object.keys(W.names).filter((id) => W.Q[id] || W.C[id]),
    send: (id, q, a) => { W.sent.push([id, a.picked.join('+'), a.text]); const l = [].concat(W.Q[id] || []).filter((x) => x.id !== q); if (l.length) W.Q[id] = l; else delete W.Q[id]; }, tell: (id, text) => W.told.push([id, text]), picked: (id, q, l) => W.ticks.push(l && l.join('+')), turn: (id) => W.log.push(`[${W.names[id] || 'Pylon'}]`), tap: () => 'a tap', show: (e) => W.shows.push(e),
  });
  W.run = (s) => { for (let i = 0; i < s * 4; i++) { t += 250; if (done && t >= speaking) { const d = done; done = null; d('done'); } W.c.tick(); } };
  W.user = (text, id, choice) => { W.c.heard(); W.log.push(`> ${text}`); return W.c.words(text, id, choice); };
  W.over = () => { speaking = 0; const d = done; done = null; if (d) d('cut'); };
  W.take = () => W.log.splice(0);
  return W;
}
const HAIR = { id: 'q1', ask: 'Short or long hair for Wren?', options: [{ label: 'Short', desc: 'Easier to see in the dark' }, { label: 'Long', desc: 'Moves more when Wren runs' }], live: true };
const FIX = { id: 'q2', ask: 'How do we go on?', options: [{ label: 'Fix the hair', desc: 'Keep this head. It takes a day.' }, { label: 'Leave it for later', desc: '' }], live: true };
const tests = {
  'the words of a question'() {
    assert.equal(wordsOf(HAIR), 'Short or long hair for Wren? I’d go with short: easier to see in the dark.');
    assert.equal(wordsOf(FIX), 'How do we go on? Fix the hair or leave it for later? I’d go with the first: keep this head.');
    assert.match(wordsOf({ ask: 'A name for the harbor?', options: ['Lantern Bay', 'Saltmouth', 'C', 'D', 'E'].map((label) => ({ label })) }), /five answers.*Lantern Bay, or.*rest are on the card/);
  },
  'which answer was meant'() {
    const m = (s, o = HAIR.options, had) => { const x = match(s, o, had); return x && x.i !== undefined ? x.i : x; };
    for (const s of ['Short.', 'the short one', 'The first one.', 'Your pick.', 'Yes.', 'Go with short, please', 'whatever you think', 'number one', 'I’d go with the first', 'option 1']) assert.equal(m(s), 0, s);
    for (const s of ['Long', 'the second', 'The last one', 'long please', 'option two']) assert.equal(m(s), 1, s);
    assert.equal(m('No, the other one', HAIR.options, 0), 1);
    for (const s of ['the nicer one', 'the third one', 'No.']) assert.equal(m(s), 'unclear', s);
    for (const s of ['Short, but with a hood', 'not short', 'What’s the difference?', 'Tell Shopify to check the sales']) assert.equal(m(s), null, s);
    assert.equal(m('fix it', FIX.options), 0); assert.equal(m('leave it', FIX.options), 1); assert.equal(m('Later', FIX.options), 1);
    const yn = [{ label: 'Yes, build it' }, { label: 'No, wait' }]; assert.equal(m('yes', yn), 0); assert.equal(m('no', yn), 1);
  },
  'an agent with an older question and a new one'() {
    const W = world(), OLD = { ...FIX, live: false }; W.Q.L = [OLD]; W.C.T = [{ id: 'c1', line: 'asks: book it?', mine: 'I need your OK.', tap: true }]; W.c.begin('M'); W.run(5);
    assert.deepEqual(W.take(), []);
    W.Q.L = [HAIR, OLD]; W.run(5); assert.deepEqual(W.take(), ['Tidelight Lead has a question. Take it now?']);
    W.user('Yes.'); W.run(6); assert.match(W.take().at(-1), /^Tidelight Lead here\. Short or long/);
    W.user('Short.'); W.run(9); assert.deepEqual(W.sent, [['L', 'Short', '']]); assert.deepEqual(W.take().slice(-2), ['[Moderator]', 'Back with Moderator.']);
    W.C.T = [{ id: 'c2', line: 'asks: pay for it?', mine: 'I need your OK.', tap: true }, ...W.C.T]; W.run(8);
    assert.deepEqual(W.take(), ['Travel asks: pay for it? That takes a tap.']); assert.equal(W.shows.at(-1).cardQ, 'c2');
    W.c.waiting(); W.run(3); assert.match(W.take().at(-1), /^Three things\. /);
  },
  'a whole call: a team, a question from another, and back'() {
    const W = world(); W.c.begin('M');
    W.c.given('M'); W.c.status('M', 'running', 'done', 'I’m asking the four of them.'); W.run(5);
    W.team.M = 1;
    W.c.status('M', 'running', 'done', 'Strategist is in.'); W.lead.S = 1; W.c.status('S', 'running', 'done', 'Mine.'); W.run(10);
    assert.deepEqual(W.take(), ['ANSWER I’m asking the four of them.']);
    assert.equal(W.shows.at(-1).sub, 'Waiting for its team');
    W.team.M = 0; W.c.status('M', 'running', 'done', 'All four agree.'); W.c.status('H', 'running', 'done', 'The boiler is booked. More.'); W.c.status('T', 'running', 'done', 'Two flights fit.');
    W.Q.L = HAIR; W.c.status('L', 'running', 'needs'); W.run(8);
    assert.deepEqual(W.take(), ['ANSWER All four agree.', 'Tidelight Lead has a question. Take it now?']);
    assert.equal(W.shows.at(-1).sub, '2 others finished'); assert.equal(W.shows.at(-1).offer.id, 'L');
    assert.equal(W.user('Yes.'), SILENT); W.run(6);
    assert.equal(W.shows.at(-1).sub, 'Then back to Moderator');
    assert.equal(W.user('The short one.'), SILENT); assert.deepEqual(W.sent, []); W.run(9);
    assert.deepEqual(W.sent, [['L', 'Short', '']]);
    assert.deepEqual(W.take(), ['> Yes.', '[Tidelight Lead]', 'Tidelight Lead here. Short or long hair for Wren? I’d go with short: easier to see in the dark.', '> The short one.', 'Short it is.', '[Moderator]', 'Back with Moderator.']);
    W.run(6); assert.deepEqual(W.take(), ['Two others finished. Want to hear?']);
    assert.equal(W.user('Go on.'), SILENT); W.run(3);
    assert.deepEqual(W.take(), ['> Go on.', 'Home: The boiler is booked. Travel: Two flights fit.']);
    assert.equal(W.user('And the budget?'), null);
  },
  'an answer changed, before and after it went'() {
    const W = world(); W.c.begin('L'); W.Q.L = HAIR; W.run(10); W.user('Short'); W.run(1); W.user('No, the other one.'); W.run(8);
    assert.deepEqual(W.sent, [['L', 'Long', '']]); assert.ok(W.take().includes('Long, then.'));
    assert.equal(W.user('Actually, short.'), SILENT); assert.equal(W.told[0][0], 'L'); assert.match(W.told[0][1], /^Short instead of Long/);
    const X = world(); X.c.begin('L'); X.Q.L = HAIR; X.run(10); X.user('Short'); X.run(1); X.user('Wait.'); X.run(10); assert.deepEqual(X.sent, []); assert.ok(X.take().includes('Which one, then? Short or long?'));
  },
  'their own words, a question back, and unclear ones'() {
    const W = world(); W.c.begin('L'); W.Q.L = HAIR; W.run(10); W.take();
    assert.match(W.user('What’s the difference?'), /^NOT SENT: that's a question.*Easier to see/);
    W.user('The nicer one'); W.run(4); assert.deepEqual(W.take().slice(-1), ['Short or long?']);
    W.user('Short, but with a hood.'); W.run(9);
    assert.deepEqual(W.sent, [['L', '', 'Short, but with a hood.']]); assert.ok(W.take().includes('OK: short, but with a hood.'));
  },
  'a yes counts only for what was said to its end'() {
    const W = world(); W.c.begin('M'); W.Q.L = HAIR; W.c.status('L', 'running', 'needs'); W.run(3.5); W.over();
    assert.match(W.user('Yes.'), /^NOT SENT/); assert.deepEqual(W.sent, []);
    const X = world(); X.c.begin('M'); X.fresh = true; assert.match(X.user('Yes.'), /^NOT SENT.*came just as/); X.fresh = false; assert.equal(X.user('Yes.'), null);
    const Y = world(); Y.c.begin('M'); Y.Q.M = HAIR; assert.match(Y.user('Make it rain'), /^NOT SENT.*waits for an answer first/); assert.deepEqual(Y.sent, []);
  },
  'an offer isn’t made twice'() {
    const W = world(); W.c.begin('M'); W.c.status('H', 'running', 'done', 'Done.'); W.run(6); W.user('No'); W.run(120);
    assert.deepEqual(W.take(), ['Home finished. Want to hear?', '> No', 'OK.']);
    W.Q.L = HAIR; W.c.status('L', 'running', 'needs'); W.run(60); assert.deepEqual(W.take(), ['Tidelight Lead has a question. Take it now?']);
    W.c.news(); assert.deepEqual(W.take(), ['Home says: Done.']);
  },
  'an approval takes a tap'() {
    const W = world(); W.c.begin('M'); W.C.T = { id: 'c1', tap: true, line: 'needs your OK: Book Friday’s flight?', mine: 'I need your OK.' }; W.c.status('T', 'running', 'needs'); W.run(5);
    assert.deepEqual(W.take(), ['Travel needs your OK: Book Friday’s flight? That takes a tap.']); assert.equal(W.shows.at(-1).card, 'T');
    assert.equal(W.user('Yes, book it.'), SILENT); assert.deepEqual(W.sent, []); assert.deepEqual(W.take().slice(-1), ['I can’t press that one. The card is open for you.']);
    delete W.C.T; W.run(1); assert.equal(W.shows.at(-1).card, '');
  },
  'what’s waiting, one at a time'() {
    const W = world(); W.c.begin('M'); W.Q.L = HAIR; W.C.T = { id: 'c1', tap: true, line: 'needs your OK: Book it?' }; W.c.waiting(); W.run(8); W.user('Short'); W.run(12); W.user('Later'); W.run(5);
    assert.deepEqual(W.take(), ['Two things. Tidelight Lead first: Short or long hair for Wren? It would go with short: easier to see in the dark.', '> Short', 'Short it is.', 'Next, Travel needs your OK: Book it? That takes a tap.', '> Later', 'It stays.', 'That’s all.']);
    assert.deepEqual(W.sent, [['L', 'Short', '']]);
    const X = world(); X.c.begin('M'); X.c.waiting(); assert.deepEqual(X.take(), ['Nothing is waiting for you.']);
  },
  'answered with a tap, ended, archived, switched'() {
    const W = world(); W.c.begin('M'); W.Q.L = HAIR; W.c.status('L', 'running', 'needs'); W.run(8); W.user('Yes'); W.run(6); delete W.Q.L; W.run(4); assert.deepEqual(W.take().slice(-1), ['Back with Moderator.']);
    const X = world(); X.c.begin('L'); X.Q.L = HAIR; X.run(9); X.user('Long'); X.c.end(); assert.deepEqual(X.sent, [['L', 'Long', '']]);
    const Y = world(); Y.c.begin('M'); Y.gone.M = 1; Y.run(3); assert.deepEqual(Y.take(), ['[Assistant]', 'Moderator was archived. You’re with Assistant now.']);
    const Z = world(); Z.c.begin('M'); Z.Q.L = HAIR; Z.c.turnTo('L'); Z.run(6); assert.equal(Z.take()[1], 'Short or long hair for Wren? I’d go with short: easier to see in the dark.'); Z.user('Short'); Z.run(9); assert.equal(Z.c.to(), 'L');
  },
  'someone they gave a job answers at a pause'() {
    const W = world(); W.c.begin('M'); W.c.given('H'); W.c.status('H', 'running', 'done', 'The boiler is booked. For Friday.'); W.run(5); W.user('Yes'); assert.deepEqual(W.take(), ['Home has answered. Want to hear?', '> Yes', 'Home says: The boiler is booked. For Friday.']);
  },
};
let bad = 0;
for (const [n, f] of Object.entries(tests)) { try { f(); } catch (e) { bad++; console.error(`voice call: ${n}\n  ${e.message}`); } }
if (bad) process.exit(1);
console.log(`voice call: ${Object.keys(tests).length} calls right`);

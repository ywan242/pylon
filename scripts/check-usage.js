'use strict';
// The daily usage report has nothing private in it: names, addresses, paths, a key, an app's own name and a made-up model
// are put in wherever something is counted (src/usage.js), and none of them may be in the report, nor in the file it's
// kept in. Also: its counts are right, a day turned off is never sent, one that can't be is tried again, and nothing
// goes before it was told. Plain Node: node scripts/check-usage.js
const fs = require('fs'), os = require('os'), path = require('path'), assert = require('assert');
const U = require('../src/usage'), W = require('../src/usage-words');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'check-usage-')), file = path.join(dir, 'usage.json'), ROOT = path.join(__dirname, '..');
const DAY = 86400000;
const PRIVATE = ['Zebediah', 'Quillfeather', 'zebq@quillmail.example', '/Users/zebq/Taxes 2026/passport.pdf', 'intranet.quillcorp.example', 'sk-ant-quill0123456789', 'quillbooks', 'QuillVault', 'quill-9-secret', '10.11.12.13', 'QuillError', 'ses_quill_42', 'quill.js'];
const p = PRIVATE.join(' ');
const mess = (e, name) => { e.stack = `${name || e.name}: ${e.message}\n    at Quillfeather (/Users/zebq/Taxes 2026/quill.js:3:1)\n    at zeb (https://intranet.quillcorp.example/tabs.js:7:2)\n    at x (${path.join(ROOT, 'src', 'tabs.js')}:412:9)`; if (name) e.name = name; return e; };
let clock = new Date(2026, 5, 10, 12).getTime(), sent = [], answer = 204;
const begin = (url) => U.start({ file, root: ROOT, version: '0.1.29', macos: '27.2', chip: 'Apple M4 Pro', url: () => url, now: () => clock, post: async (u, body) => { if (answer === 'none') throw new Error('no way there'); sent.push(JSON.parse(body)); return answer; } });
const clean = (where, s) => { for (const x of PRIVATE) assert(!s.toLowerCase().includes(x.toLowerCase()), `${where} has “${x}”`); assert(!/quill|zeb/i.test(s), `${where} has a private word`); };

(async () => {
  begin('http://test/usage');
  const A = 'agent Zebediah', SES = 'ses_quill_42';
  U.known({ first: clock - 40 * DAY, setup: ['message', 'quillbooks'] });
  U.got('Quillfeather'); U.used();
  // Printed errors: an error, words only, an object, one from an app of the user's, one with no place.
  U.printed(['Quillfeather failed:', mess(new TypeError(p))], new Error().stack);
  U.printed([p, 'ENOENT ' + p], `Error\n    at console.error (${ROOT}/src/main.js:79:5)\n    at y (${ROOT}/src/files.js:33:1)`);
  U.printed([{ a: p }], `Error: ${p}`);
  U.printed([mess(new Error(p), 'QuillError')], '');
  U.threw(mess(Object.assign(new Error(p), { code: 'QuillVault' }))); U.threw(p); U.threw(null); U.threw({ stack: 7, name: { a: p } });
  U.threw(mess(new Error(p)), { step: 'quillbooks', area: 'QuillVault' });
  U.inPage('browser://task/quill.js', 4, p); U.inPage(`https://intranet.quillcorp.example/task.js`, 5, p); U.inPage('app://quillbooks/task.js', 5, p);
  U.inPage('browser://task/task.js?name=Zebediah', 88, `Uncaught QuillError: ${p}`); U.inPage('browser://task/task.js', 89, `Uncaught TypeError: ${p}`);
  U.crashed('quillbooks', 'QuillVault'); U.wrong({ area: p, step: p, code: p, model: 'quill-9-secret', ms: p, at: 'quill.js:4' + p, type: 'QuillError' });
  // An agent's turn: its model, its steps, its commands, its tokens.
  U.begins(A, 'quill-9-secret');
  U.item(A, { kind: 'session', id: SES, model: 'quill-9-secret' });
  for (const [i, it] of [{ name: 'Read', input: { file_path: PRIVATE[3] } }, { name: 'QuillVault', input: { a: p } }, { name: 'Bash', input: { command: `pyl web "Zebediah" do ${p}` } }, { name: 'shell', command: `/bin/zsh -lc 'pyl quillbooks ${p}'` }, { name: 'constructor', input: {} }, { name: 'shell', command: 'pyl constructor' }].entries()) { U.item(A, { kind: 'tool', id: SES + i, ...it }); U.stepped(A, SES + i, i === 0, 1000); }
  U.item(A, { kind: 'text', text: p });
  for (const argv of [['web', 'Zebediah', 'read', p], ['web', 'Zebediah', p], ['api', 'QuillVault', 'POST', '/quill'], ['quillbooks', 'Zebediah'], ['ssh', 'Zebediah', p], ['notes', p], [p], [], ['memo', 'Zebediah', 'Quillfeather'], ['constructor', '__proto__']]) {
    for (const e of [null, mess(new Error(p)), mess(new RangeError(p), 'QuillError')]) for (const code of [1, 3, 64]) U.command(A, argv, { code, out: `HTTP 503 ${p}` }, e, 1200);
  }
  U.item(A, { kind: 'tokens', session: SES, from: 'new', first: 900, total: { 'quill-9-secret': { new: 10, again: 20, out: 5 }, 'claude-opus-5-6[1m]': { new: 100, again: 2000, out: 50 } } });
  U.item(A, { kind: 'compact', tokens: 150000 });
  U.ended(A, 'failed', p, 60000); U.ended(A, 'Quillfeather', p, 1);
  U.signedIn('signin', 'failed', U.why(p)); U.signedIn('QuillVault', 'failed', p); U.signedIn('web', 'left'); U.signedIn('signin', 'ok');
  let r = U.today(); U.save();
  assert.strictEqual(W.check(r), ''); clean('The report', JSON.stringify(r)); clean('Its file', fs.readFileSync(file, 'utf8'));
  // What it's for: the fault is found by its place, its kind and why.
  const at = (x) => r.wrong.filter((w) => w.at === x);
  assert(at('tabs.js:412').some((w) => w.type === 'TypeError' && w.area === 'web' && w.code === 'error')); assert(at('files.js:33').some((w) => w.area === 'files')); assert(at('ui/pages/task.js:89').some((w) => w.type === 'TypeError')); assert(!at('ui/pages/task.js:5').length);
  assert(r.wrong.some((w) => w.area === 'web' && w.step === 'read' && w.code === 'http-503' && w.ms === 1200 && w.model === 'other' && w.after.length === 3));
  assert.deepStrictEqual(r.tokens, { other: { new: 10, again: 20, out: 5 }, 'claude-opus-5-6': { new: 100, again: 2000, out: 50 } });
  assert.deepStrictEqual(Object.keys(r.tools).sort(), ['apps', 'other', 'reading', 'web']); assert(r.age === '3 months' && r.setup.join() === 'ai,message' && r.tools.reading.failed === 1);
  assert(r.jobs.failed === 1 && r.signins.failed === 2 && r.signins.left === 1 && r.signins.ok === 1 && r.compacting.n === 1);
  // Kept over a restart, and each token counted once: the program tells the whole total every time.
  begin('http://test/usage');
  assert.deepStrictEqual(U.today(), r);
  U.item(A, { kind: 'tokens', session: SES, from: SES, total: { 'claude-opus-5-6': { new: 130, again: 2500, out: 60 }, 'quill-9-secret': { new: 10, again: 20, out: 5 } } });
  U.item(A, { kind: 'tokens', session: SES + 'copy', from: SES, total: { 'claude-opus-5-6': { new: 131, again: 2500, out: 60 }, 'quill-9-secret': { new: 10, again: 20, out: 5 } } });
  U.item(A, { kind: 'tokens', session: 'older', from: 'older', total: { 'claude-opus-5-6': { new: 9e6, again: 0, out: 0 } } }); // one from before it counted: no guess
  assert.deepStrictEqual(U.today().tokens['claude-opus-5-6'], { new: 131, again: 2500, out: 60 });
  // Codex says only the total, whichever models it had: what's more goes to the one it's on.
  // Run the adapters on synthetic provider events. No processes or credentials.
  const emit = (_, it) => { if (it.kind === 'tokens') U.item('b', it); };
  const { CodexRunner } = require('../src/codex');
  const codex = (model, from, input, cached, output) => {
    U.begins('b', model);
    CodexRunner.prototype.onEvent.call({ emit, model, from, threadId: 'cx' }, {
      type: 'turn.completed', usage: { input_tokens: input, cached_input_tokens: cached, output_tokens: output },
    }, Date.now());
  };
  codex('gpt-6-luna', 'new', 1000, 900, 30);
  codex('gpt-6-sol', 'cx', 1800, 1650, 43);
  codex('gpt-6-sol', 'cx', 1800, 1650, 43); // same result delivered twice
  assert.deepStrictEqual(U.today().tokens['gpt-6-luna'], { new: 100, again: 900, out: 30 });
  assert.deepStrictEqual(U.today().tokens['gpt-6-sol'], { new: 50, again: 750, out: 13 });
  codex('gpt-6-sol', 'cx', 1900, 1740, 45); // a real retry spends more
  assert.deepStrictEqual(U.today().tokens['gpt-6-sol'], { new: 60, again: 840, out: 15 });
  // A resumed Claude session without a baseline uses just this turn, including cache writes.
  const { Runner } = require('../src/claude');
  const model = 'claude-opus-5-6';
  U.begins('b', model);
  const event = { session_id: 'resumed', modelUsage: { [model]: {
    inputTokens: 5000, cacheCreationInputTokens: 10000, cacheReadInputTokens: 90000, outputTokens: 2000,
  } }, usage: { input_tokens: 12, cache_creation_input_tokens: 88, cache_read_input_tokens: 700, output_tokens: 7 } };
  for (let i = 0; i < 2; i++) Runner.prototype.counted.call({ emit, from: 'resumed' }, event);
  assert.deepStrictEqual(U.today().tokens[model], { new: 231, again: 3200, out: 67 });
  assert.deepStrictEqual(U.inputSplit(), { [model]: { fresh: 12, writes: 88 } });
  U.save();
  begin('http://test/usage');
  event.modelUsage[model].cacheCreationInputTokens += 21;
  event.modelUsage[model].inputTokens += 3;
  for (let i = 0; i < 2; i++) Runner.prototype.counted.call({ emit, from: 'resumed' }, event);
  assert.deepStrictEqual(U.inputSplit(), { [model]: { fresh: 15, writes: 109 } });
  assert.deepStrictEqual(U.today().tokens[model], { new: 255, again: 3200, out: 67 });
  assert(!('inputSplit' in U.today()));
  // A loud day stays within its size, and one loud fault leaves room.
  for (let i = 0; i < 500; i++) U.threw(mess(new TypeError(p)));
  assert(U.today().wrong.filter((w) => w.at === 'tabs.js:412' && w.step === 'other' && w.type === 'TypeError').length <= 20);
  const steps = W.STEPS.slice(0, 60), files = fs.readdirSync(path.join(ROOT, 'src')).filter((f) => W.AT.test(f + ':1'));
  for (let i = 0; i < 600; i++) U.wrong({ area: 'dashboards', step: steps[i % 60], code: 'certificate', model: 'claude-opus-5-6', ms: 1e9, after: ['connections', 'dashboards', 'connections'], at: files[i % files.length] + ':12345', type: 'QuotaExceededError' });
  assert(U.today().wrong.length === 200 && U.today().more > 700 && Buffer.byteLength(JSON.stringify(U.today())) < W.MOST.bytes && W.check(U.today()) === '');
  // Nothing goes before it was told, nor for today; what was before that day never does.
  await U.send(); clock += DAY; U.ended(A, 'done'); await U.send(); assert.strictEqual(sent.length, 0);
  U.tell(); await U.send(); assert.strictEqual(sent.length, 0);
  clock += DAY; answer = 'none'; await U.send(); answer = 503; await U.send(); assert.strictEqual(sent.length, 1); // (not reached, then in trouble)
  answer = 204; await U.send(); assert(sent.length === 2 && sent[1].day === '2026-06-11' && sent[0].n === sent[1].n && sent[1].jobs.done === 1);
  await U.send(); assert.strictEqual(sent.length, 2); // once
  // Off: counted here, never sent, though it's on again the same day.
  assert(U.goes()); U.set(false); U.ended(A, 'done'); assert.strictEqual(U.today().jobs.done, 1); assert(!U.goes()); U.set(true); assert(!U.goes()); clock += DAY; assert(U.goes()); await U.send(); assert.strictEqual(sent.length, 2);
  U.set(false); clock += DAY; U.today(); U.set(true); clock += DAY; U.today(); clock += DAY; await U.send(); assert.deepStrictEqual(sent.slice(2).map((x) => x.day), ['2026-06-15']);
  // A week without a way there: older ones are let go.
  answer = 'none'; for (let i = 0; i < 12; i++) { U.today(); clock += DAY; await U.send(); } answer = 204; await U.send(); assert(sent.slice(3).length === 7);
  // A model's name has an end.
  assert(W.modelOf('gpt-5.1-codex-max') === 'gpt-5.1-codex-max' && W.modelOf('gpt-1.1' + '-pro'.repeat(15000)) === 'other');
  assert(W.check({ ...U.today(), tokens: { ['gpt-1.1' + '-pro'.repeat(15000)]: { new: 1, again: 1, out: 1 } } }) !== '');
  // A copy without an address sends nothing.
  begin(''); clock += DAY; await U.send(); assert.strictEqual(sent.length, 10);
  // The clock set back over midnight: the day that went isn't sent again.
  begin('http://test/usage'); U.today(); clock += DAY; await U.send(); const n = sent.length; clock -= DAY; U.ended(A, 'done'); clock += DAY; await U.send(); assert.strictEqual(sent.length, n);
  // A chip of no list goes as "other"; a report that fails its check stays, and the log says where, not what.
  const said = [], as = (x) => U.start({ file, root: ROOT, version: '0.1.29', macos: '27.2', url: () => 'http://test/usage', now: () => clock, post: async (u, body) => { sent.push(JSON.parse(body)); return 204; }, log: (s) => said.push(s), ...x });
  for (const chip of ['Apple A18 Pro', 'Apple processor', 'VirtualApple @ 2.50GHz', '', undefined, p]) { as({ chip }); assert(U.today().chip === 'other' && W.check(U.today()) === ''); }
  as({ chip: 'Intel', version: p }); U.today(); clock += DAY; await U.send(); assert(sent.length === n && said.length === 1 && /pylon/.test(said[0])); clean('The log', said[0]);
  // Its file damaged: off, as it may have been turned off; a field of it damaged: that one begins anew.
  U.save(); const whole = JSON.parse(fs.readFileSync(file, 'utf8')), quiet = console.error; console.error = () => {};
  for (const bad of ['{"v":1,"on":fal', '[]', JSON.stringify({ ...whole, on: null })]) { fs.writeFileSync(file, bad); as({ chip: 'Intel' }); assert.strictEqual(U.state().on, false); U.tell(); assert.strictEqual(U.state().on, false); }
  console.error = quiet;
  fs.writeFileSync(file, JSON.stringify({ ...whole, used: null, sent: 7, setup: {} })); as({ chip: 'Intel' }); U.used(); assert(U.state().on && W.check(U.today()) === '');
  for (const x of sent) { assert.strictEqual(W.check(x), ''); clean('One that was sent', JSON.stringify(x)); }
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('The usage report: nothing private in it, and its counts are right.');
})().catch((e) => { console.error(e.stack || e); process.exit(1); });

'use strict';
// In a test copy only (pyl pylon test, PYLON_TEST_COPY): at most so many real agents at work at once. They run on the user's
// own plan, and a test's loop, or many waiting conversations that go on together, spends it unseen (74 at once, 28 Dec 2026).
// Six, as a test of a lead with its team needs that many; a test that needs more says so: pyl pylon test start --agents 12.
// A stand-in isn't held back: an AI on this Mac (ANTHROPIC_BASE_URL), or a program put in place of the real one (CLAUDE_PATH,
// CODEX_PATH, AGY_PATH). Quick calls (a name, a yes or no) aren't agents, and aren't counted.
const { spawn } = require('child_process');

const MOST = 6;
const on = new Set(); // the real ones at work
const most = () => { const n = Number(process.env.PYLON_TEST_AGENTS); return Number.isInteger(n) && n >= 0 && process.env.PYLON_TEST_AGENTS ? n : MOST; };
const isHere = (url) => { try { return /^(127\.0\.0\.1|localhost|\[::1\])$/.test(new URL(url).hostname); } catch (e) { return false; } };
const PUT = { claude: 'CLAUDE_PATH', codex: 'CODEX_PATH', antigravity: 'AGY_PATH' };
const standIn = (ai, program, env) => (ai === 'claude' && isHere(env.ANTHROPIC_BASE_URL)) || program === process.env[PUT[ai]];

// Starts an agent's program, as spawn does. One too many isn't started: it throws, which its conversation says.
// ai: 'claude' | 'codex' | 'antigravity'; program: the AI's own (cmd may be the sandbox it runs in). start: how it's started,
// if not by spawn (under a holder: run-main.js, which keeps `real` for after a restart).
function startAgent(ai, program, cmd, args, opts, start = spawn) {
  if (process.env.PYLON_TEST_COPY !== '1' || standIn(ai, program, opts.env)) return start(cmd, args, opts);
  if (on.size >= most()) {
    const why = `this is a test copy, which has at most ${most()} real agents at work at once (they use the user’s plan), and ${on.size} are. For more: pyl pylon test restart --agents <number>.`;
    console.error(`An agent wasn’t started: ${why}`);
    throw new Error(why);
  }
  return counts(start(cmd, args, Object.assign({ real: true }, opts)));
}
// The model of a test copy's Claude agents that were given none. Left out, it's the user's own default in Claude Code, which can
// be the dearest there is: on 28 Dec 2026 the test copies, all on Fable that way, were 40% of all that Pylon's agents used.
// A test about how a model behaves picks its own, as the user does.
const modelOf = (model, env = process.env) => model || (process.env.PYLON_TEST_COPY === '1' && !isHere(env.ANTHROPIC_BASE_URL) ? 'sonnet' : '');

// One at work, also one that worked on while Pylon was away.
function counts(p) {
  const over = () => on.delete(p);
  on.add(p);
  p.once('close', over); p.once('error', () => { if (!p.pid) over(); });
  return p;
}
module.exports = { startAgent, counts, modelOf, MOST };

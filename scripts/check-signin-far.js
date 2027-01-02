'use strict';
// Signing in on a server (src/signin-far.js), with made-up programs that print what Claude Code 2.1.358 and Codex 0.180.0 do.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { FarSignIn, needOf } = require('../src/signin-far');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pylon-signin-'));
const bin = (name, sh) => { const f = path.join(dir, name); fs.writeFileSync(f, `#!/bin/bash\n${sh}\n`, { mode: 0o755 }); return f; };
const claude = bin('claude', `echo "Opening browser to sign in…"; echo "If the browser didn't open, visit:"; echo "https://claude.ai/oauth/authorize?made-up"
while printf 'Paste code here if prompted > ' && read -r c; do case "$c" in
  good#code) echo "Login successful."; exit 0;;
  odd#code) echo "Couldn't log in: The network is down."; exit 1;;
  *#*) echo "Couldn't log in: That code wasn't accepted. It may be incomplete, expired, already used, or from an earlier sign-in attempt. Sign in again to get a new code."; exit 1;;
  *) echo "That doesn't look like the full code. Copy all of it, including the # in the middle.";; esac; done`);
const codex = (end) => bin('codex' + Math.random().toString(36).slice(2), `printf '\\n1. Open this link in your browser and sign in to your account\\n   \\033[94mhttps://auth.openai.com/codex/device\\033[0m\\n\\n2. Enter this one-time code \\033[90m(expires in 15 minutes)\\033[0m\\n   \\033[94mMADE-UP123\\033[0m\\n\\nContinue only if you started this login in Codex.\\n'; ${end}`);

const make = (id, p) => { const s = new FarSignIn({ id, name: id, file: path.join(dir, id + '.json'), find: async () => ({ ok: true, path: p, env: process.env }) }); s.seen = []; for (const e of ['open', 'note', 'done']) s.on(e, (x) => s.seen.push([e, x])); return s; };
const when = (s, ev) => new Promise((ok, no) => { const t = setTimeout(() => no(new Error(`${s.id}: no ${ev}`)), 5000); s.once(ev, (x) => { clearTimeout(t); ok(x); }); });

async function paste() {
  const s = make('claude', claude);
  let ev = when(s, 'open'); await s.start(true); await ev;
  assert.equal(s.url, 'https://claude.ai/oauth/authorize?made-up');
  assert.equal(s.card().say, 'Its page shows a code. Copy it and come back.');
  assert.ok(fs.existsSync(s.file));
  s.open(); assert.equal(s.card().say, 'Paste the code from Claude’s page.');
  ev = when(s, 'note'); s.code('half'); assert.ok(s.card().checking); await ev;
  assert.deepEqual([s.card().say, s.card().bad, s.card().opened, s.card().checking], ['That isn’t the whole code. Copy all of it, with the # in the middle.', true, true, false]);
  ev = when(s, 'done'); s.code('wr ong#co\nde');
  assert.equal((await ev).message, 'That code is wrong or too old. Sign in again for a new one.');
  assert.ok(!fs.existsSync(s.file));
  // The next one is ready on the card, which still says why.
  ev = when(s, 'open'); await s.start(true); await ev;
  assert.deepEqual([s.card().say, s.card().bad, s.card().opened], ['That code is wrong or too old. Open the page for a new one.', true, false]);
  s.open(); ev = when(s, 'done'); s.code('odd#code');
  assert.equal((await ev).message, 'The network is down.');
  assert.ok(s.notBefore > Date.now());
  ev = when(s, 'open'); await s.start(); await ev;
  ev = when(s, 'done'); s.code('good#code'); assert.deepEqual(await ev, { ok: true });
  assert.equal(s.said, '');
  ev = when(s, 'open'); await s.start(); await ev;
  ev = when(s, 'done'); s.cancel(); assert.deepEqual(await ev, { ok: false, cancelled: true });
}
async function type() {
  const out = 'sleep 0.3; echo "Error logging in with device code: device auth timed out after 15 minutes"; exit 1';
  const run = async (end, opened, quiet) => { const s = make('codex', codex(end)), ev = when(s, 'open'), done = when(s, 'done'); await s.start(quiet); await ev; assert.equal(s.type, 'MADE-UP123'); assert.equal(s.card().say, 'Paste this code on ChatGPT’s page.'); if (opened) s.open(); return [await done, s]; };
  for (const [r, s] of await Promise.all([run(out, true, true), run(out, false, true), run('exit 1', true), run('kill -9 $$', false)])) {
    // Never the code itself, however it ended.
    assert.ok(!JSON.stringify([r, s.said, s.card()]).includes('MADE-UP123'), JSON.stringify(r));
    s.r = r; type.all = (type.all || []).concat(s);
  }
  // (Said once the new one is there.)
  assert.equal(type.all[0].card().say, 'Getting ChatGPT ready…');
  const next = when(type.all[0], 'open'); await type.all[0].start(true); await next;
  assert.equal(type.all[0].card().say, 'The code ran out. This is a new one.');
  const end = when(type.all[0], 'done'); type.all[0].cancel(); await end;
  assert.deepEqual(type.all[1].r, { ok: false, cancelled: true });
  assert.equal(type.all[2].r.message, 'Sign-in didn’t finish. Try again.');
}
async function cut() {
  // A Pylon that starts anew after one was cut off: it says so, and ends what was left (Linux: /proc).
  const s = make('codex', codex('sleep 60 & wait')), ev = when(s, 'open'); await s.start(); await ev;
  const pid = s.proc.pid, there = () => { try { process.kill(-pid, 0); return true; } catch (e) { return false; } };
  s.quit(); await when(s, 'done');
  assert.ok(fs.existsSync(s.file));
  // (All were ended at once, but one may take a moment to be gone: it's the system that takes it away.)
  for (const t = Date.now(); there() && Date.now() - t < 5000;) await new Promise((r) => setTimeout(r, 5));
  assert.ok(!there());
  if (process.platform !== 'linux') return;
  const n = make('codex', codex('sleep 60 & wait'));
  assert.equal(n.said, 'Pylon restarted while you were signing in. Sign in again: the old code no longer works.');
  // (Said once the new one is there.)
  assert.equal(n.card().say, 'Getting ChatGPT ready…');
  const next = when(n, 'open'); await n.start(true); await next;
  assert.equal(n.card().say, 'Pylon restarted while you were signing in. This is a new code.');
  const end = when(n, 'done'); n.cancel(); await end;
}
assert.equal(needOf('claude', ['Assistant', 'Travel', 'Orders'], 'a', 1).say, 'Assistant and 2 more wait');
Promise.all([paste(), type().then(cut)]).then(() => { console.log('Signing in on a server: all right.'); }, (e) => { console.error(e); process.exitCode = 1; })
  .finally(() => { fs.rmSync(dir, { recursive: true, force: true }); });

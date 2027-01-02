'use strict';
// How much of an AI's plan is used, and when it resets: each asked of its own program, which signs in by itself. None
// takes tokens for it, and Pylon never sees the sign-in. No state (aiusage-main.js says when, and keeps it).
//
//   { plan, windows: [{ name: '5 hours' | 'week' | …, model?, used: 0–100, resets: ms, 0 when it isn't said }], full, until, credits? }
//   or { why }: there's nothing to show (WHY has the words)
//
// model: that window is only for those models; the others count for all. full: nothing goes any more until `until` (0:
// not said), as trouble.js' limit. credits: what's bought beside the plan, only when there is some: { left, unlimited }
// (ChatGPT's own credits) or { used, limit, currency } (Claude's, in money; limit null: none).
const { spawn } = require('child_process');
const os = require('os');
const { findClaude, authStatus, sh } = require('./claude');
const { findCodex } = require('./codex');
const { limits, quit } = require('./codex-account');

const WHY = { none: 'not installed', signedout: 'not signed in', key: 'no plan: it’s paid by use', old: 'its program is too old to say', failed: 'it didn’t say' };
const NAMES = { free: 'Free', go: 'Go', plus: 'Plus', pro: 'Pro', max: 'Max', team: 'Team', business: 'Business', enterprise: 'Enterprise', edu: 'Edu' };
const planName = (s) => (Object.prototype.hasOwnProperty.call(NAMES, s) ? NAMES[s] : '');
const num = (x) => (x === null || x === undefined || x === '' || !Number.isFinite(Number(x)) ? null : Number(x));
const when = (s) => (s && Date.parse(s)) || 0;
// 100 only when it's all used: 99.6 isn't.
const share = (n) => (n >= 100 ? 100 : Math.max(0, Math.min(99, Math.round(n))));
const lasts = (mins) => (!mins ? 'limit' : mins === 10080 ? 'week' : mins >= 40000 && mins <= 45000 ? 'month' : mins % 1440 === 0 ? (mins === 1440 ? 'day' : `${mins / 1440} days`) : mins % 60 === 0 ? (mins === 60 ? 'hour' : `${mins / 60} hours`) : `${mins} minutes`);
const win = (name, used, resets, model) => Object.assign({ name }, model ? { model: String(model) } : {}, { used: share(used), resets });
// goes: it goes on though a window is full (paid for beside the plan). shut: it said itself that nothing goes.
function made(plan, windows, { goes, shut, credits }) {
  const all = windows.filter((w) => !w.model && w.used === 100), full = !!shut || (all.length > 0 && !goes);
  return Object.assign({ plan: planName(plan), windows, full, until: full ? Math.max(0, ...all.map((w) => w.resets)) : 0 }, credits ? { credits } : {});
}

/* ---------- Claude Code ---------- */
// Its get_usage, what its /usage shows (Agent SDK, sdk.d.ts: SDKControlGetUsageResponse; experimental, so nothing in it is
// taken for granted). skip_behaviors: else it reads a week of conversations for it. No message is sent, so no turn begins.
function claudeAsk(c) {
  return new Promise((resolve) => {
    // The user's settings count (a key instead of a plan is set there); their hooks don't run for this.
    const args = ['-p', '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose', '--no-session-persistence', '--tools', '', '--strict-mcp-config', '--mcp-config', '{"mcpServers":{}}',
      '--setting-sources', 'user', '--settings', '{"disableAllHooks":true}'];
    let p, buf = '', timer = null;
    const end = (r) => { clearTimeout(timer); resolve(r); if (p) quit(p); };
    try { p = spawn(c.path, args, { cwd: os.tmpdir(), env: c.env, stdio: ['pipe', 'pipe', 'ignore'] }); } catch (e) { resolve(null); return; }
    timer = setTimeout(() => end(null), 30000);
    p.on('error', () => end(null)); p.on('close', () => end(null)); p.stdin.on('error', () => { /* its close says so */ });
    p.stdout.setEncoding('utf8');
    p.stdout.on('data', (d) => {
      buf += d;
      for (let i; (i = buf.indexOf('\n')) >= 0;) {
        const line = buf.slice(0, i); buf = buf.slice(i + 1);
        let m; try { m = JSON.parse(line); } catch (e) { continue; }
        if (m && m.type === 'control_response' && m.response) { end(m.response); return; }
      }
    });
    p.stdin.write(JSON.stringify({ type: 'control_request', request_id: 'usage', request: { subtype: 'get_usage', skip_behaviors: true } }) + '\n');
  });
}
function claudeOf(r) {
  if (!r) return { why: 'failed' };
  if (r.subtype === 'error') return { why: /unsupported|unknown/i.test(`${r.error_code || ''} ${r.error || ''}`) ? 'old' : 'failed' };
  const u = r.response || {}, l = u.rate_limits;
  if (!u.rate_limits_available) return { why: 'key' };
  if (!l) return { why: 'failed' };
  const windows = [], add = (name, x, model) => { const n = x && num(x.utilization); if (x && n !== null) windows.push(win(name, n, when(x.resets_at), model)); };
  add('5 hours', l.five_hour); add('week', l.seven_day);
  const own = Array.isArray(l.model_scoped) ? l.model_scoped.filter((x) => x && x.display_name) : [];
  for (const x of own) add('week', x, x.display_name);
  for (const [k, name] of [['seven_day_opus', 'Opus'], ['seven_day_sonnet', 'Sonnet']]) if (!own.some((x) => x.display_name === name)) add('week', l[k], name);
  const e = l.extra_usage, on = !!(e && e.is_enabled), part = 10 ** (num(e && e.decimal_places) ?? 2), money = (x) => (num(x) === null ? null : num(x) / part);
  return made(u.subscription_type, windows, { goes: on && !e.spend_limit_reached && !(num(e.utilization) >= 100),
    credits: on && { used: money(e.used_credits) || 0, limit: money(e.monthly_limit), currency: String(e.currency || 'USD') } });
}
async function claude() {
  const c = await findClaude();
  if (!c.ok) return { why: 'none' };
  const r = claudeOf(await claudeAsk(c));
  // Without a plan it says the same for a key as for nobody signed in.
  return r.why === 'key' && !(await authStatus()).signedIn ? { why: 'signedout' } : r;
}

/* ---------- Codex ---------- */
function codexOf(r) {
  if (r.why) return r;
  const main = r.rateLimits || {}, by = r.rateLimitsByLimitId || {}, windows = [];
  for (const b of [main, ...Object.entries(by).filter(([id]) => id !== (main.limitId || 'codex')).map(([, x]) => x)]) {
    for (const w of b ? [b.primary, b.secondary] : []) if (w && num(w.usedPercent) !== null) windows.push(win(lasts(w.windowDurationMins), num(w.usedPercent), (w.resetsAt || 0) * 1000, b === main ? '' : b.limitName || b.limitId));
  }
  const c = main.credits, some = !!(c && (c.unlimited || c.hasCredits));
  // Whether anything goes is what it says itself, where it does; the numbers only stand in for it.
  const said = typeof r.ordinaryUsageAllowed === 'boolean';
  return made(main.planType, windows, { goes: some || (said && r.ordinaryUsageAllowed), shut: !some && ((said && !r.ordinaryUsageAllowed) || !!main.rateLimitReachedType),
    credits: some && { left: num(c.balance), unlimited: !!c.unlimited } });
}
async function codex() {
  const c = await findCodex();
  return c.ok ? codexOf(await limits(c)) : { why: 'none' };
}

/* ---------- Antigravity ---------- */
// agy usage --json. Its models come in groups, each with its own windows: Gemini's are the plan's, as Pylon's agents on it
// use those; another group's carry its name. It names no plan.
function agyOf(text) {
  let g = null;
  try { g = JSON.parse(text).command.data.groups; } catch (e) { /* below */ }
  if (!Array.isArray(g)) return { why: 'failed' };
  const windows = [];
  for (const x of g) for (const b of x.buckets || []) {
    const left = num(b.remaining_fraction);
    if (left !== null) windows.push(win(b.window === 'weekly' ? 'week' : b.window === '5h' ? '5 hours' : String(b.window || 'limit'), left <= 0 ? 100 : Math.min(99, (1 - left) * 100), when(b.reset_time), /gemini/i.test(x.name) ? '' : String(x.name || 'Others').replace(/ models$/i, '')));
  }
  windows.sort((a, b) => !!a.model - !!b.model || (b.name === '5 hours') - (a.name === '5 hours'));
  return made('', windows, {});
}
async function antigravity(findAgy) {
  const c = await findAgy();
  if (!c.ok) return { why: 'none' };
  if (!c.usage) return { why: 'old' }; // (asked anyway, it would take the word for a message)
  const how = { env: c.env, cwd: os.tmpdir(), timeout: 30000, killSignal: 'SIGKILL' }, r = await sh(c.path, ['usage', '--json'], how);
  if (r.code === 0) return agyOf(r.stdout);
  return { why: (await sh(c.path, ['login', '--status'], how)).code ? 'signedout' : 'failed' };
}

module.exports = { WHY, claude, codex, antigravity, claudeOf, codexOf, agyOf };

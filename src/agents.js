'use strict';
// Other coding agents that speak MCP, and how to add this browser to each one.
// They all launch the same stdio bridge, so their configs carry no token.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFile } = require('child_process');

const HOME = os.homedir();
const MAC = process.platform === 'darwin';
const appSupport = (...p) => (MAC ? path.join(HOME, 'Library', 'Application Support', ...p) : path.join(HOME, '.config', ...p));

function run(cmd, args, env) {
  return new Promise((resolve) => execFile(cmd, args, { env, timeout: 30000, cwd: HOME }, (err, stdout, stderr) =>
    resolve({ ok: !err, out: String(stdout || '') + String(stderr || '') })));
}
async function which(name, env) {
  const r = await run('/usr/bin/which', [name], env);
  return r.ok ? r.out.trim().split('\n')[0] : '';
}

function agents(bin) {
  const json = (id, name, file, key, entry, matches) => ({ id, name, kind: 'json', file, key, entry, dir: path.dirname(file), matches });
  return [
    { id: 'codex', name: 'Codex', kind: 'cli', cli: 'codex', file: path.join(HOME, '.codex', 'config.toml'), dir: path.join(HOME, '.codex'), matches: /codex/i,
      snippet: `[mcp_servers.browser]\ncommand = ${JSON.stringify(bin)}\n`, where: '~/.codex/config.toml' },
    json('cursor', 'Cursor', path.join(HOME, '.cursor', 'mcp.json'), 'mcpServers', { command: bin }, /cursor/i),
    json('vscode', 'VS Code', appSupport('Code', 'User', 'mcp.json'), 'servers', { type: 'stdio', command: bin }, /^(?!.*cursor).*(visual studio code|vscode|copilot)/i),
    json('windsurf', 'Windsurf', path.join(HOME, '.codeium', 'windsurf', 'mcp_config.json'), 'mcpServers', { command: bin }, /windsurf|codeium/i),
    json('gemini', 'Gemini CLI', path.join(HOME, '.gemini', 'settings.json'), 'mcpServers', { command: bin }, /gemini/i),
  ].map((a) => {
    if (a.kind === 'json') {
      a.where = a.file.replace(HOME, '~');
      a.snippet = JSON.stringify({ [a.key]: { browser: a.entry } }, null, 2);
    }
    return a;
  });
}

function readText(file) { try { return fs.readFileSync(file, 'utf8'); } catch (e) { return null; } }

async function status(bin, env, seen) {
  const now = Date.now();
  const out = [];
  for (const a of agents(bin)) {
    const text = readText(a.file);
    let cliPath = '';
    if (a.kind === 'cli') cliPath = await which(a.cli, env);
    const installed = a.kind === 'cli' ? !!cliPath || fs.existsSync(a.dir) : fs.existsSync(a.dir);
    const added = !!text && (text.includes(bin) || /pylon-mcp/.test(text));
    let last = 0;
    for (const [who, t] of seen) if (a.matches.test(who) && t > last) last = t;
    out.push({ id: a.id, name: a.name, installed, added, canAdd: installed && (a.kind === 'cli' ? !!cliPath : true),
      where: a.where, snippet: a.snippet, usedAgo: last ? Math.round((now - last) / 1000) : null });
  }
  return out;
}

// Adds or removes the browser in one agent's config. JSON files are parsed and written back with a
// backup next to them; a file that isn't plain JSON (comments, say) is left alone.
async function change(id, bin, env, remove) {
  const a = agents(bin).find((x) => x.id === id);
  if (!a) return { ok: false, message: 'Unknown agent.' };
  if (a.kind === 'cli') {
    const cli = await which(a.cli, env);
    if (!cli) return { ok: false, message: `${a.name} isn’t on this Mac’s PATH. Paste the setup into ${a.where} instead.` };
    await run(cli, ['mcp', 'remove', 'browser'], env);
    if (remove) return { ok: true };
    const r = await run(cli, ['mcp', 'add', 'browser', '--', bin], env);
    return r.ok ? { ok: true } : { ok: false, message: r.out.trim() };
  }
  let obj = {};
  const text = readText(a.file);
  if (text && text.trim()) {
    try { obj = JSON.parse(text); } catch (e) { return { ok: false, message: `${a.where} has comments or isn’t plain JSON, so it was left as it is. Paste the setup in yourself.` }; }
    fs.writeFileSync(a.file + '.before-browser', text);
  }
  if (!obj[a.key] || typeof obj[a.key] !== 'object') obj[a.key] = {};
  if (remove) delete obj[a.key].browser; else obj[a.key].browser = a.entry;
  fs.mkdirSync(a.dir, { recursive: true });
  fs.writeFileSync(a.file, JSON.stringify(obj, null, 2) + '\n');
  return { ok: true };
}

module.exports = { status, change };

'use strict';
// MCP over stdio for any coding agent (Codex, Cursor, VS Code, Windsurf, Gemini CLI, …).
// It forwards each message to the running browser's local MCP server, reading the token itself,
// so an agent's config needs only this command. If the browser isn't open, it still answers
// initialize and tools/list, and starts the browser on the first tool call.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const DATA = process.env.PYLON_DATA_DIR || (process.platform === 'darwin'
  ? path.join(os.homedir(), 'Library', 'Application Support', 'Pylon')
  : process.platform === 'win32' ? path.join(process.env.APPDATA || os.homedir(), 'Pylon')
    : path.join(process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config'), 'Pylon'));

const log = (...a) => process.stderr.write('[pylon-mcp] ' + a.join(' ') + '\n');
// PYLON_MCP_LOG=/path/file records every message in and out, for debugging an agent's setup.
const trace = (dir, msg) => {
  if (!process.env.PYLON_MCP_LOG) return;
  const s = JSON.stringify(msg);
  fs.appendFileSync(process.env.PYLON_MCP_LOG, `${new Date().toISOString()} ${dir} ${s.length > 1500 ? s.slice(0, 1500) + '…' : s}\n`);
};
const send = (msg) => { trace('out', msg); process.stdout.write(JSON.stringify(msg) + '\n'); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const readJson = (name) => { try { return JSON.parse(fs.readFileSync(path.join(DATA, name), 'utf8')); } catch (e) { return null; } };

let client = 'mcp-client';
let launching = null;

async function post(msg, timeoutMs) {
  const conf = readJson('connect.json');
  if (!conf || !conf.token) throw Object.assign(new Error('not set up'), { down: true });
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), timeoutMs || 15000);
  try {
    const r = await fetch(`http://127.0.0.1:${conf.livePort || conf.port}/mcp`, {
      method: 'POST', signal: ctl.signal,
      headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', Authorization: 'Bearer ' + conf.token, 'X-Browser-Client': client },
      body: JSON.stringify(msg),
    });
    if (r.status === 202) return null;
    const text = await r.text();
    if (!r.ok && !text.startsWith('{')) throw new Error(`HTTP ${r.status}`);
    return JSON.parse(text);
  } catch (e) {
    if (e.cause && /ECONNREFUSED|ECONNRESET/.test(e.cause.code || '')) e.down = true;
    throw e;
  } finally { clearTimeout(t); }
}

function electronBinary() {
  const dist = path.join(ROOT, 'node_modules', 'electron', 'dist');
  const mac = path.join(dist, 'Electron.app', 'Contents', 'MacOS', 'Electron');
  if (fs.existsSync(mac)) return mac;
  for (const b of ['electron', 'electron.exe']) if (fs.existsSync(path.join(dist, b))) return path.join(dist, b);
  return null;
}

async function launch() {
  if (process.env.PYLON_DATA_DIR || Object.keys(process.env).some((k) => /^PYL_/.test(k))) return false; // (as pyl: an agent's shell never starts it)
  if (launching) return launching;
  launching = (async () => {
    const bin = electronBinary();
    if (!bin) return false;
    log('the browser is not open; starting it');
    const env = Object.assign({}, process.env);
    delete env.ELECTRON_RUN_AS_NODE;
    spawn(bin, [ROOT], { cwd: ROOT, env, detached: true, stdio: 'ignore' }).unref();
    for (let i = 0; i < 60; i++) {
      await sleep(500);
      try { await post({ jsonrpc: '2.0', id: 'up', method: 'ping' }, 2000); return true; } catch (e) { /* not yet */ }
    }
    return false;
  })();
  const ok = await launching;
  launching = null;
  return ok;
}

function offlineAnswer(m) {
  const cache = readJson('tools.json') || {};
  if (m.method === 'initialize') {
    return { jsonrpc: '2.0', id: m.id, result: {
      protocolVersion: (m.params && m.params.protocolVersion) || '2025-06-18',
      capabilities: { tools: { listChanged: false } },
      serverInfo: { name: 'browser', version: cache.version || '0.0.0' },
      instructions: cache.instructions || 'Tools for the user\'s browser. The browser starts on the first tool call.',
    } };
  }
  if (m.method === 'tools/list') return { jsonrpc: '2.0', id: m.id, result: { tools: cache.tools || [] } };
  if (m.method === 'ping') return { jsonrpc: '2.0', id: m.id, result: {} };
  return null;
}

async function handle(m) {
  const isRequest = m && m.id !== undefined && m.id !== null;
  if (m && m.method === 'initialize' && m.params && m.params.clientInfo && m.params.clientInfo.name) client = String(m.params.clientInfo.name).slice(0, 60);
  const slow = m && m.method === 'tools/call';
  try {
    const r = await post(m, slow ? 180000 : 15000);
    if (r && isRequest) send(r);
    return;
  } catch (e) {
    if (!e.down) {
      if (isRequest) send({ jsonrpc: '2.0', id: m.id, error: { code: -32000, message: 'The browser did not answer: ' + e.message } });
      return;
    }
  }
  // The browser isn't running.
  if (!isRequest) return;
  const offline = offlineAnswer(m);
  if (offline) return send(offline);
  if (slow && await launch()) {
    try { const r = await post(m, 180000); if (r) send(r); return; } catch (e) { /* fall through */ }
  }
  const how = `cd ${JSON.stringify(ROOT)} && npm start`;
  if (slow) send({ jsonrpc: '2.0', id: m.id, result: { isError: true, content: [{ type: 'text', text: `The browser isn't open and couldn't be started. Ask the user to open it (${how}), then try again.` }] } });
  else send({ jsonrpc: '2.0', id: m.id, error: { code: -32000, message: `The browser isn't open. Start it with: ${how}` } });
}

let buf = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (chunk) => {
  buf += chunk;
  let i;
  while ((i = buf.indexOf('\n')) >= 0) {
    const line = buf.slice(0, i).trim();
    buf = buf.slice(i + 1);
    if (!line) continue;
    let msg;
    try { msg = JSON.parse(line); } catch (e) { send({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }); continue; }
    trace('in', msg);
    for (const m of Array.isArray(msg) ? msg : [msg]) handle(m).catch((e) => log('error', e.message));
  }
});
process.stdin.on('end', () => setTimeout(() => process.exit(0), 200));

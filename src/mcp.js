'use strict';
// A small MCP server over Streamable HTTP, on 127.0.0.1 only, behind a bearer token.
// Plain JSON responses (no SSE stream), which the spec allows and Claude Code accepts.
const http = require('http');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const VERSION = '0.1.0';
const INSTRUCTIONS = 'These tools drive the user\'s own browser, which they are looking at. ' +
  'Tabs are named t1, t2…; tools act on the tab the user is looking at unless given tab_id. ' +
  'Read with read_page or find (they return refs like ref_12 for click/type), take a screenshot when layout matters, ' +
  'and use network or http_request to see data and test endpoints. The browser is signed in as the user: ' +
  'never type passwords, payment details or one-time codes, and do not send, buy, post or delete unless asked to. ' +
  'The user keeps a vault of sign-ins, cards, addresses and personal details: vault_list shows what is there (names only) and ' +
  'vault_fill puts an item into the page without showing you the values. The browser also keeps a memory for the user, one per ' +
  'workspace (the shown one\'s), for everything and per site, shared by every agent: read it with memory_read at the start of a task, and add durable facts ' +
  'that would help next time with memory_add.';

// taskOf(token): the task whose own key it is ('' : none). Its commands are that task's, whatever they say.
function startMcp({ port, sock, tokens: initial, taskOf, tools, onCall, dev, pyl, proxy }) {
  let tokens = Object.assign({}, initial);
  const sessions = new Map(); // session id → client name
  const seen = new Map();     // client name → last time it called
  const server = http.createServer(async (req, res) => {
    const reply = (code, body, headers) => {
      res.writeHead(code, Object.assign({ 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }, headers || {}));
      res.end(body === undefined ? '' : JSON.stringify(body));
    };
    // Only this machine, and not a web page pretending to be it.
    const host = String(req.headers.host || '').replace(/:\d+$/, '');
    if (!['127.0.0.1', 'localhost', '[::1]'].includes(host)) return reply(403, { error: 'Wrong host' });
    if (req.headers.origin && !/^https?:\/\/(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/.test(req.headers.origin)) return reply(403, { error: 'Wrong origin' });
    // A script's call under pyl run: /x/<run key>/<connection>/<path>. The run key (made for that
    // run, gone when it ends) stands in for the token; the connection's own sign-in is added later.
    const xm = proxy && /^\/x\/([a-f0-9]{32})\/([^/?#]+)(.*)$/.exec(req.url);
    if (xm) {
      req.setTimeout(0); res.setTimeout(0);
      const chunks = [];
      let n = 0;
      for await (const c of req) { n += c.length; if (n > 1e9) return reply(413, { error: 'Over 1 GB: too large for one call through Pylon' }); chunks.push(c); } // (a release's package, a video)
      const gone = new AbortController();
      res.on('close', () => { if (!res.writableEnded) gone.abort(); }); // its script was stopped
      let r;
      try { r = await proxy(xm[1], decodeURIComponent(xm[2]), { method: req.method, path: xm[3] || '/', headers: req.headers, body: Buffer.concat(chunks), signal: gone.signal }); }
      catch (e) { r = { status: 502, headers: { 'content-type': 'application/json' }, body: Buffer.from(JSON.stringify({ error: e.message })) }; }
      if (res.destroyed) return;
      res.writeHead(r.status || 502, Object.assign({ 'Cache-Control': 'no-store' }, r.headers || {}));
      return res.end(r.body);
    }
    const auth = String(req.headers.authorization || '');
    const key = auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
    const its = key && taskOf ? taskOf(key) : '';
    const source = its ? 'task' : key ? tokens[key] : undefined;
    if (!source) return reply(401, { error: 'This browser needs its token. Open "Connect Claude Code" in the browser to get it.' });

    // Which agent is calling: the stdio bridge says so in a header; HTTP clients get a session id.
    const sid = String(req.headers['mcp-session-id'] || '');
    let who = String(req.headers['x-browser-client'] || '') || sessions.get(sid) || '';

    const url = req.url.split('?')[0];
    if (its && url !== '/pyl') return reply(403, { error: 'A task reaches Pylon with pyl only.' });
    let raw = '';
    req.setEncoding('utf8'); // a letter cut between two chunks stays whole
    const most = url === '/pyl' ? 30e6 : 10e6; // pyl may carry files (a message's --file)
    for await (const chunk of req) { raw += chunk; if (raw.length > most) return reply(413, { error: 'Too large' }); }

    if (url === '/dev' && dev && req.method === 'POST') {
      try { return reply(200, await dev(JSON.parse(raw || '{}'))); } catch (e) { return reply(500, { error: e.message }); }
    }
    // Pylon's command line (bin/pyl): one command in, its output and exit code out.
    if (url === '/pyl' && pyl && req.method === 'POST') {
      let body;
      try { body = JSON.parse(raw || '{}'); } catch (e) { return reply(400, { out: 'Bad request', code: 64 }); }
      if (its) body.task = its; // an agent can't leave its name off, or go by another's
      // The command can wait for the user; don't let Node's server cut it off.
      req.setTimeout(0); res.setTimeout(0);
      // The command's caller went away (stopped, killed): what it asked the user is withdrawn.
      const gone = new AbortController();
      res.on('close', () => { if (!res.writableEnded) gone.abort(); });
      // A caller that asks for it (X-Pyl-Progress) hears, as "#" lines before the answer, when the
      // command is waiting on the user, so it doesn't look stuck.
      let note = null;
      if (req.headers['x-pyl-progress']) {
        res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.flushHeaders(); // it hears that its command was taken: if Pylon goes now, it may have been done
        note = (line) => { if (!res.writableEnded) res.write('# ' + String(line).replace(/\n/g, ' ') + '\n'); };
      }
      let r;
      try { r = await pyl(body, source, gone.signal, note); } catch (e) { r = { out: e.message, code: 1 }; }
      if (note) return res.end(JSON.stringify(r));
      return reply(200, r);
    }
    if (url !== '/mcp') return reply(404, { error: 'Not found' });
    if (req.method === 'GET') return reply(405, { error: 'No event stream; send requests with POST.' }, { Allow: 'POST, DELETE' });
    if (req.method === 'DELETE') return reply(200, {});
    if (req.method !== 'POST') return reply(405, { error: 'Use POST' }, { Allow: 'POST, DELETE' });

    let msg;
    try { msg = JSON.parse(raw); } catch (e) { return reply(400, { jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }); }
    const batch = Array.isArray(msg);
    const answers = [];
    let newSession = '';
    for (const m of batch ? msg : [msg]) {
      if (m && m.method === 'initialize') {
        const info = (m.params && m.params.clientInfo) || {};
        who = String(info.name || who || 'mcp-client').slice(0, 60);
        if (!req.headers['x-browser-client']) { newSession = crypto.randomUUID(); sessions.set(newSession, who); }
      }
      const a = await handle(m, source, who || (source === 'browser' ? 'claude-code' : 'mcp-client'));
      if (a) answers.push(a);
    }
    const extra = newSession ? { 'Mcp-Session-Id': newSession } : {};
    if (!answers.length) return reply(202, undefined, extra);
    reply(200, batch ? answers : answers[0], extra);
  });

  async function handle(m, source, who) {
    if (m && m.method) seen.set(who, Date.now());
    if (!m || typeof m !== 'object' || m.jsonrpc !== '2.0') return { jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Invalid request' } };
    if (m.id === undefined || m.id === null) return null; // a notification
    const ok = (result) => ({ jsonrpc: '2.0', id: m.id, result });
    const fail = (code, message) => ({ jsonrpc: '2.0', id: m.id, error: { code, message } });
    switch (m.method) {
      case 'initialize':
        return ok({
          protocolVersion: (m.params && m.params.protocolVersion) || '2025-06-18',
          capabilities: { tools: { listChanged: false } },
          serverInfo: { name: 'browser', version: VERSION },
          instructions: INSTRUCTIONS,
        });
      case 'ping': return ok({});
      case 'tools/list': return ok({ tools: tools.list });
      case 'tools/call': {
        const name = m.params && m.params.name, args = (m.params && m.params.arguments) || {};
        if (onCall) onCall(name, args, source, null, who);
        const r = await tools.call(name, args, { source, who });
        if (onCall) onCall(name, args, source, r, who);
        return ok(r);
      }
      case 'resources/list': return ok({ resources: [] });
      case 'prompts/list': return ok({ prompts: [] });
      default: return fail(-32601, `No method ${m.method}`);
    }
  }

  return new Promise((resolve, reject) => {
    let p = port, tries = 0;
    const attempt = () => {
      server.once('error', (e) => {
        if (e.code === 'EADDRINUSE' && tries++ < 20) { p += 1; attempt(); } else reject(e);
      });
      server.requestTimeout = 0; server.headersTimeout = 60000;
      server.listen(p, '127.0.0.1', () => {
        // The same server on a Unix socket too: a task's sandbox lets the agent reach this one
        // path and nothing else on the machine.
        if (sock) {
          try { fs.mkdirSync(path.dirname(sock), { recursive: true, mode: 0o700 }); fs.rmSync(sock, { force: true }); } catch (e) { /* listen says */ }
          const s2 = http.createServer(server.listeners('request')[0]);
          s2.requestTimeout = 0; s2.headersTimeout = 60000;
          s2.on('error', (e) => console.error('pyl socket:', e.message));
          s2.listen(sock, () => { try { fs.chmodSync(sock, 0o600); } catch (e) { /* fine */ } });
        }
        resolve({ port: p, sock, server, seen, setTokens: (t) => { tokens = Object.assign({}, t); } });
      });
    };
    attempt();
  });
}

module.exports = { startMcp, INSTRUCTIONS, VERSION };

// What was said and done earlier in an agent's own conversation, also after it was shortened (pyl agents find). Read from
// the file its AI program keeps, which grows to 800 MB: from its end back, a part at a time, on a thread of its own, and
// only as far as the newest matches.
//
// A piece is one message, command or output. Its number is where its line begins in that file, plus which piece of that
// line it is; files only grow, so it stays. A long output Claude Code keeps in a file of its own has that file's name.
const fs = require('fs');
const path = require('path');
const os = require('os');
const { Worker, isMainThread, parentPort, workerData } = require('worker_threads');

const PART = 4 << 20, MOST = 8, AROUND = 150, LONG = 32 << 20;
const TOP = 'Newest first, in ', END = 'One of them whole: pyl agents find --open <number>';
const MID = '[New message(s) while you work.';

/* ---------- Where each keeps it ---------- */
const within = (dir) => { try { return fs.readdirSync(dir); } catch (e) { return []; } };
// (env: what that program is started with, which may keep it elsewhere)
function fileOf(agent, id, env = process.env) {
  if (!/^[\w-]{8,}$/.test(String(id || ''))) return '';
  const there = (f) => (fs.existsSync(f) ? f : '');
  if (agent === 'antigravity') return there(path.join(os.homedir(), '.gemini', 'antigravity-cli', 'brain', id, '.system_generated', 'logs', 'transcript_full.jsonl'));
  if (agent === 'codex') {
    const own = env.CODEX_HOME || path.join(os.homedir(), '.codex'), top = path.join(own, 'sessions');
    const down = (dir, deep) => {
      for (const n of within(dir).sort().reverse()) {
        const f = deep ? down(path.join(dir, n), deep - 1) : n.endsWith(`-${id}.jsonl`) ? path.join(dir, n) : '';
        if (f) return f;
      }
      return '';
    };
    return down(top, 3) || down(path.join(own, 'archived_sessions'), 0);
  }
  // Claude Code: by the folder it was started in, which may have moved since.
  const top = path.join(env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude'), 'projects');
  for (const d of within(top)) { const f = there(path.join(top, d, id + '.jsonl')); if (f) return f; }
  return '';
}

/* ---------- The pieces of a line ---------- */
// Without what this command itself was asked and gave before (it was pyl tasks find).
const bare = (s) => String(s || '')
  .replace(/^Newest first, in [^\n]*:$[\s\S]*?(?:^One of them whole: pyl (?:agents|tasks) find [^\n]*$|(?![\s\S]))/gm, '')
  .replace(/^\[Piece \S+ · [^\n]*\]$[\s\S]*?(?:^\[End of piece \S+\]$|(?![\s\S]))/gm, '')
  .replace(/\bpyl(?:\.js)? (?:agents|tasks) find\b(?:"(?:\\.|[^"\\])*"|'[^']*'|[^\n;&|])*/g, '').trim();
const texts = (c) => (typeof c === 'string' ? c : Array.isArray(c) ? c.map((b) => (typeof b === 'string' ? b : (b && b.text) || '')).filter(Boolean).join('\n') : '');
const strings = (x) => (typeof x === 'string' ? [x] : x && typeof x === 'object' ? Object.values(x).flatMap(strings) : []);
const ran = (name, input) => ({ who: 'a command', text: bare((input && (input.command || input.CommandLine)) || `${name} ${strings(input).join('\n')}`) });
const gave = (text) => ({ who: 'what it printed', text: bare(text) });
// Pylon's own notes: before a message, and lines around one.
const NOTE = /^\s*\[(?:Pylon: (?:(?!\]\n\n)[\s\S])*|(?:Your plan from before|Review is off)[^\n]*)\](?:\n\n|\s*(?![\s\S]))/;
const LINES = /^\[(?:This task is in the workspace|The user named (?:this|these) connection|The connection to set up: |“?[^\n]{1,80} has (?:an API|APIs) too: |Find the connections|Any other connection|Answer it with: |It goes on: the rest|Pylon: To save tokens|From Pylon: )[^\n]*\]$/gm;
// Who speaks from a head on. A message is the user's only while no such head stands before it: what comes after one
// keeps that name, up to the next head, and never becomes the user's again (words of others can hold any line).
const HEAD = /^\[(?:From crew member (.+?)(?:, to .+? only)?; their words|From ([^\]\n]+?), not the user|You were just made, by “(.*?)” \(|Your hook “(.*?)” \(|(The message goes on:\])|From Pylon: this turn )/m;
const nameOf = (m) => m[1] || m[2] || m[3] || (m[4] !== undefined ? `your hook “${m[4]}”` : 'not known who');
const USERS = /^\[(?:The user |This is the user again|Now the user says:)/;
// A message as the agent got it: who wrote each part, without what Pylon put around it.
function said(text) {
  let s = String(text || '').replace(/<system-reminder>[\s\S]*?<\/system-reminder>/g, '');
  if (s.startsWith(MID)) s = s.slice(s.indexOf('\n') + 1);
  // Its instructions told again (sysSay), whole or a part of them.
  s = s.replace(/^\[Pylon: your instructions (?:changed[^\n]*\]\nThey are now, in full:|go on:\])[\s\S]*?^(?:\[It goes on: [^\n]*\]|\[End of your instructions\.\])$/gm, '');
  // (Told before there was an end to them: the message after them can't be told apart.)
  const mixed = /^\s*\[Pylon: your instructions changed/.test(s);
  while (NOTE.test(s)) s = s.replace(NOTE, '');
  const out = [], put = (who, t) => { t = t.replace(LINES, '').trim(); if (t) out.push({ who, text: t }); };
  let who = mixed ? 'Pylon, or the message after it' : '';
  // What was said before, told again to a new conversation: up to what is new.
  const old = /^\s*\[(?:The user switched this task to you from |Your earlier conversation of this task is gone)[\s\S]*\n(?=\[(Now the user says:|Now:)\]\n)/.exec(s);
  if (old) { put('what was said before', old[0]); s = s.slice(old[0].length); if (old[1] === 'Now:') { who = 'not known who'; s = s.slice(7); } }
  // Between the messages of other tasks.
  const add = (t) => {
    for (let m; (m = HEAD.exec(t)); ) {
      own(t.slice(0, m.index)); who = nameOf(m);
      const end = t.indexOf('\n', m.index), next = HEAD.exec(end < 0 ? '' : t.slice(end));
      const to = next ? end + next.index : t.length;
      put(who, t.slice(m.index, to)); t = t.slice(to);
    }
    own(t);
  };
  // Words with no such head before them; one Pylon writes that isn't known here never gives them the user's name.
  const own = (t) => {
    t = t.replace(LINES, '').trim();
    const by = /^\[(.+?) answered your question “/.exec(t);
    put(who || (/^\[Pylon\b/.test(t) ? 'Pylon' : by ? by[1].replace(/^The user$/, 'the user') : /^\[[^\n]*\](?:\n|$)/.test(t) && !USERS.test(t) ? 'not known who' : 'the user'), t);
  };
  let at = 0;
  // (Up to the line that says how to answer that one: its words can hold another's message. It was "from the task “…”".)
  for (let m; (m = /^\[A message from (?:the task )?“(.*?)” \((\w+)\)[^\n]*\]\n/m.exec(s.slice(at))); ) {
    const from = at + m.index + m[0].length, rest = s.slice(from);
    const end = new RegExp(`^\\[Answer it with: pyl agents message ${m[2]}\\b`, 'm').exec(rest) || /^\[Answer it with: |^\[A message from (?:the task )?“/m.exec(rest);
    add(s.slice(at, at + m.index)); put(m[1], end ? rest.slice(0, end.index) : rest);
    at = end ? from + end.index : s.length;
  }
  add(s.slice(at));
  return out;
}
const OF = {
  claude(d) {
    if (d.isSidechain || d.isMeta || d.isCompactSummary) return [];
    const a = d.attachment, c = (d.message || {}).content;
    if (d.type === 'attachment' && a) {
      if (a.type === 'hook_additional_context') return [].concat(a.content || []).filter((x) => String(x).startsWith(MID)).flatMap(said);
      return a.type === 'queued_command' && a.commandMode !== 'task-notification' ? said(texts(a.prompt)) : [];
    }
    if (d.type === 'user') return typeof c === 'string' ? (/^<(?:(?:local-)?command-|task-notification>)/.test(c) ? [] : said(c)) : (c || []).flatMap((b) => (b.type === 'text' ? said(b.text) : b.type === 'tool_result' ? [gave(texts(b.content))] : []));
    if (d.type === 'assistant') return (Array.isArray(c) ? c : []).flatMap((b) => (b.type === 'text' ? [{ who: 'you', text: b.text }] : b.type === 'tool_use' ? [ran(b.name, b.input)] : []));
    return [];
  },
  codex(d) {
    const p = d.payload || {}, it = p.item || {};
    if (d.type === 'event_msg') return it.type === 'CommandExecution' ? [ran('', { command: (it.command || []).slice(-1)[0] }), gave(it.aggregated_output)] : [];
    if (d.type !== 'response_item') return [];
    if (p.type === 'message') {
      const t = texts(p.content);
      if (p.role === 'assistant') return [{ who: 'you', text: t }];
      return (p.role === 'user' && !/^\s*(?:<(?:environment_context|skill|user_instructions|turn_aborted|permissions)|# AGENTS\.md)/.test(t)) || t.startsWith(MID) ? said(t) : [];
    }
    if (/_output$/.test(p.type || '')) {
      return [gave((Array.isArray(p.output) ? p.output.map((b) => b.text || '') : [String(p.output || '')]).filter((t) => !/^Script (?:completed|running|failed)\n/.test(t)).map((t) => { try { const o = JSON.parse(t); return typeof o.output === 'string' ? o.output : t; } catch (e) { return t; } }).join('\n'))];
    }
    if (p.type === 'custom_tool_call' || p.type === 'function_call') {
      const s = String(p.input || p.arguments || ''), cmds = [...s.matchAll(/\bcmd"?\s*:\s*("(?:\\.|[^"\\])*")/g)].map((m) => { try { return JSON.parse(m[1]); } catch (e) { return m[1]; } });
      return [ran(p.name, { command: cmds.join('\n') || `${p.name} ${s}` })];
    }
    return [];
  },
  antigravity(d) {
    const t = String(d.content || '');
    if (d.type === 'USER_INPUT') { const m = /<USER_REQUEST>\n?([\s\S]*?)\n?<\/USER_REQUEST>/.exec(t); return said(m ? m[1] : t); }
    if (d.type === 'PLANNER_RESPONSE') return [{ who: 'you', text: t }, ...(d.tool_calls || []).map((c) => ran(c.name, c.args))];
    return d.type === 'GENERIC' ? [gave(t.replace(/^(?:(?:Created|Completed) At: [^\n]*\n)+/, '') || d.error)] : [];
  },
};
const timeOf = (d) => Date.parse(d.timestamp || d.created_at || '') || 0;

/* ---------- Reading back ---------- */
const readAt = (fd, from, to) => { const b = Buffer.allocUnsafe(Math.max(0, to - from)); let n = 0; while (n < b.length) { const r = fs.readSync(fd, b, n, b.length - n, from + n); if (!r) break; n += r; } return b.subarray(0, n); };
// The line a place in the file is in.
function lineAt(fd, at, size) {
  let from = at, to = at;
  for (let step = 1 << 14; from > 0; step *= 4) { const a = Math.max(0, from - step), i = readAt(fd, a, from).lastIndexOf(10); if (i >= 0) { from = a + i + 1; break; } from = a; }
  for (let step = 1 << 16; to < size; step *= 4) { const b = readAt(fd, to, Math.min(size, to + step)), i = b.indexOf(10); if (i >= 0) { to += i; break; } to += b.length; if (!b.length) break; }
  return { from, to };
}
// What to look for in the file as it is (JSON, bytes): the longest plain run of letters and digits in the words; words
// in another script as they're written there.
function rough(words) {
  const runs = words.flatMap((w) => w.match(/[a-z0-9_]+/g) || []).sort((a, b) => b.length - a.length);
  const esc = (s) => s.replace(/[.*+?^${}()|[\]\\/-]/g, '\\$&'), raw = (s) => esc(Buffer.from(JSON.stringify(s).slice(1, -1)).toString('latin1')).replace(/[<>&]/g, (c) => `(?:${c}|\\\\u00${c.charCodeAt(0).toString(16)})`); // (JSON may have these three so)
  const w = words.slice().sort((a, b) => b.length - a.length)[0];
  return new RegExp(runs[0] && (runs[0].length > 2 || runs[0] === w) ? runs[0] : [...new Set([raw(w), raw(w.toUpperCase()), raw(w[0].toUpperCase() + w.slice(1))])].join('|'), 'gi');
}
// Each line that may have them, the newest first, until each() says it's enough.
function linesBack(fd, size, re, each) {
  let before = size; // (a line is looked at once)
  for (let to = size; to > 0; to -= PART) {
    const from = Math.max(0, to - PART), s = readAt(fd, from, Math.min(size, to + 400)).toString('latin1'); // (a word may lie across two parts)
    const at = []; let m; re.lastIndex = 0;
    while ((m = re.exec(s))) at.push(from + m.index);
    for (const p of at.reverse()) {
      if (p >= before) continue;
      const l = lineAt(fd, p, size);
      before = l.from;
      if (each(l) === false) return;
    }
  }
}
function pieces(agent, fd, l) {
  if (readAt(fd, l.from, Math.min(l.to, l.from + 30)).toString('latin1').startsWith('{"type":"api-request')) return []; // (Claude Code's copies of what it sent: half the file)
  let d; try { d = JSON.parse(readAt(fd, l.from, l.to).toString('utf8')); } catch (e) { return []; } // (still being written)
  const at = timeOf(d);
  return OF[agent](d).map((p, i) => ({ ...p, at, n: String(l.from + i) }));
}
const OWN = /Full output saved to: (\S.*?\/tool-results\/([\w-]+)\.txt)/;

/* ---------- Finding, and one whole ---------- */
// The words around the place where most of them are together.
function around(text, words) {
  const low = text.toLowerCase(); let best = null;
  if (low.length !== text.length) text = low; // (a few letters change length)
  const first = words.slice().sort((a, b) => b.length - a.length)[0];
  for (let i = low.indexOf(first), n = 0; i >= 0 && n < 2000; i = low.indexOf(first, i + 1), n++) {
    const near = low.slice(Math.max(0, i - AROUND), i + AROUND), has = words.filter((w) => near.includes(w)).length + (near.includes(words.join(' ')) ? 1 : 0);
    if (!best || has > best.has) best = { i, has };
    if (has > words.length) break;
  }
  const a = Math.max(0, best.i - AROUND), b = Math.min(text.length, best.i + first.length + AROUND);
  return (a ? '…' : '') + text.slice(a, b).replace(/\s+/g, ' ').trim() + (b < text.length ? '…' : '');
}
// (files: its conversation's files, the oldest first: Claude Code begins another when Pylon has it shortened between two
// jobs, run-main.js. A piece of the second is number.1, of the third number.2.)
function find({ agent, files, words }) {
  const all = { hits: [], seen: new Set() };
  for (let i = files.length - 1; i >= 0 && all.hits.length < MOST; i--) if (files[i]) findIn({ agent, file: files[i], words, of: i ? '.' + i : '' }, all);
  return all.hits.sort((a, b) => b.at - a.at).slice(0, MOST);
}
function findIn({ agent, file, words, of }, { hits, seen }) {
  const re = rough(words);
  const take = (p) => {
    const low = p.text.toLowerCase();
    if (!words.every((w) => low.includes(w))) return;
    const some = around(p.text, words), key = some.replace(/[^\p{L}\p{M}\p{N}_]*…|…[^\p{L}\p{M}\p{N}_]*/gu, '').toLowerCase();
    if (seen.has(key)) return;
    seen.add(key); hits.push({ n: p.n + of, at: p.at, who: p.who, some });
  };
  const fd = fs.openSync(file, 'r');
  try {
    linesBack(fd, fs.fstatSync(fd).size, re, (l) => {
      for (const p of pieces(agent, fd, l).reverse()) if (!OWN.test(p.text.slice(0, 600))) take(p);
      return hits.length < MOST;
    });
  } finally { fs.closeSync(fd); }
  // Long outputs Claude Code put in files of their own.
  if (agent === 'claude') {
    const dir = path.join(file.slice(0, -6), 'tool-results'), last = hits.length >= MOST ? hits[hits.length - 1].at : 0;
    const l = within(dir).filter((n) => n.endsWith('.txt')).map((n) => { try { const s = fs.statSync(path.join(dir, n)); return { n, at: s.mtimeMs, size: s.size }; } catch (e) { return { at: -1 }; } });
    let n = 0;
    for (const f of l.filter((x) => x.at > last && x.size < LONG).sort((a, b) => b.at - a.at)) {
      const had = hits.length;
      try { take({ ...gave(fs.readFileSync(path.join(dir, f.n), 'utf8')), at: f.at, n: f.n.slice(0, -4) }); } catch (e) { /* gone */ }
      if (hits.length > had && ++n >= MOST) break;
    }
  }
}
function open({ agent, files, n: name }) {
  const [, n, of] = /^(.*?)(?:\.(\d+))?$/.exec(name), file = files[Number(of || 0)];
  if (!file) return null;
  if (!/^\d+$/.test(n)) {
    const f = path.join(file.slice(0, -6), 'tool-results', n + '.txt');
    return agent === 'claude' && /^[\w-]+$/.test(n) && fs.existsSync(f) ? { ...gave(fs.readFileSync(f, 'utf8')), at: fs.statSync(f).mtimeMs, n } : null;
  }
  const fd = fs.openSync(file, 'r');
  try {
    const size = fs.fstatSync(fd).size;
    return Number(n) < size ? pieces(agent, fd, lineAt(fd, Number(n), size)).find((p) => p.n === n) || null : null;
  } finally { fs.closeSync(fd); }
}
// { agent, sessions, env, words } → pieces, or { agent, sessions, env, n } → that one, whole; null: none of its files is on this Mac.
function look({ env = process.env, ...o }) {
  o.env = { CODEX_HOME: env.CODEX_HOME, CLAUDE_CONFIG_DIR: env.CLAUDE_CONFIG_DIR };
  return new Promise((ok, no) => {
    const w = new Worker(__filename, { workerData: { find: o } });
    w.once('message', ok); w.once('error', no); w.once('exit', () => no(new Error('Reading the conversation stopped halfway.')));
  });
}

/* ---------- Shortened? ---------- */
// Codex and Antigravity don't say so: it's in what their file got since it was last looked at.
const marks = new Map(); // conversation → { file, at }
function shortened(agent, id, env) {
  let m = marks.get(id);
  try {
    if (!m || !m.file) marks.set(id, m = { file: fileOf(agent, id, env), at: -1 });
    if (!m.file) return false;
    const size = fs.statSync(m.file).size, from = m.at;
    m.at = size;
    if (from < 0 || size <= from) return false;
    const fd = fs.openSync(m.file, 'r');
    try { return readAt(fd, Math.max(from, size - LONG), size).includes(agent === 'codex' ? '"type":"compacted"' : '"type":"CHECKPOINT"'); } finally { fs.closeSync(fd); }
  } catch (e) { return false; }
}

// Codex: how long the conversation is (its last call, or what a shortening left), what the last shortening left (left; 0: none seen in
// the end of its file), and what its last call took. null: not known.
function lastCall(id, env) {
  try {
    const f = fileOf('codex', id, env), size = fs.statSync(f).size, fd = fs.openSync(f, 'r');
    let l; try { l = readAt(fd, Math.max(0, size - PART), size).toString('utf8').split('\n'); } finally { fs.closeSync(fd); }
    const last = (type) => { for (let i = l.length - 1; i > 0; i--) if (l[i].slice(0, 300).includes(`"type":"${type}"`)) try { return JSON.parse(l[i]); } catch (e) { /* cut */ } return null; };
    const n = last('token_count'), u = last('token_usage_record');
    const long = (x) => ((((x || {}).payload || {}).info || {}).last_token_usage || {}).total_tokens || 0, is = (x, type) => x.slice(0, 300).includes(`"type":"${type}"`);
    const c = l.findLastIndex((x) => is(x, 'compacted')), after = c < 0 ? '' : l.slice(c).find((x) => is(x, 'token_count'));
    let left = 0; try { left = after ? long(JSON.parse(after)) : 0; } catch (e) { /* being written */ }
    return { size: long(n), left, at: u ? Date.parse(u.timestamp) : 0, used: u ? u.payload.usage : null };
  } catch (e) { return null; }
}

if (!isMainThread && workerData && workerData.find) {
  const o = workerData.find, files = o.sessions.map((id) => fileOf(o.agent, id, o.env));
  parentPort.postMessage(!files.some(Boolean) ? null : o.words ? { hits: find({ ...o, files }) } : { piece: open({ ...o, files }) });
}
module.exports = { look, shortened, lastCall, fileOf, find, open, said, bare, TOP, END, MOST };

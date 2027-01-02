'use strict';
// What agents did and said, in a few plain words: for a conversation's page (task.js), and for the same
// conversation on the phone (src/phone.js).
const SHOT = /Screenshot saved: (\S+\.(?:png|jpe?g))/i;
const IS_SHOT = /\/screenshots\/[^/]+\.(png|jpe?g)$/i;
function words(cmd) { // split like a shell, keeping quoted parts together
  const out = []; const re = /"((?:[^"\\]|\\.)*)"|'([^']*)'|(\S+)/g; let m;
  while ((m = re.exec(cmd))) out.push(m[1] !== undefined ? m[1] : m[2] !== undefined ? m[2] : m[3]);
  return out;
}
const short = (x, n) => { x = String(x || '').replace(/\s+/g, ' ').trim(); return x.length > (n || 48) ? x.slice(0, (n || 48) - 1) + '…' : x; };
// What a shell was given to run (/bin/zsh -lc "…", as Codex writes every command): the command itself, out of its quotes. They
// may be of both kinds, one after the other ("a "'$b'), and one word has none. Anything else stays as it is.
function bare(cmd) {
  const s = String(cmd || ''), m = /^(?:\/bin\/)?(?:bash|zsh|sh) -l?c (?=\S)/.exec(s);
  if (!m) return s;
  let out = '', q = '';
  for (let i = m[0].length; i < s.length; i++) {
    const c = s[i];
    if (c === q) q = '';
    else if (q === "'") out += c;
    else if (c === '\\' && (!q || /["\\$`\n]/.test(s[i + 1] || ''))) out += s[++i] || '';
    else if (!q && (c === '"' || c === "'")) q = c;
    else if (!q && /\s/.test(c)) return s; // (more than the one: the shell was given words of its own)
    else out += c;
  }
  return q ? s : out;
}
// A command's set-up (cd somewhere, NAME=value) says nothing about what it does: shown without it.
const tidy = (cmd) => String(cmd || '').replace(/^(\s*(cd\s+("[^"]*"|'[^']*'|\S+)|[A-Za-z_]\w*=("[^"]*"|'[^']*'|[^\s;&]*))\s*(;|&&)\s*)+/, '');
// A command without the agent's own description, in plain words: what its telling part does
// ("Committed changes", "Ran probe.py"). The command itself shows when the line is opened.
const TRIVIAL = new Set(['cd', 'export', 'echo', 'printf', 'true', 'false', 'set', 'source', '.', 'test', '[', 'sleep', 'wait', 'time', 'sudo', 'env', 'tail', 'head']);
function plainCmd(cmd) {
  const segs = String(cmd || '').split(/\s*(?:&&|\|\||;|\||\n)\s*/).map((x) => words(x).filter((y) => !/^[A-Za-z_]\w*=/.test(y))).map((x) => (/^(do|then|else|\{|\()$/.test(x[0]) ? x.slice(1) : x)).filter((x) => x.length && !/^(for|while|until|if|done|fi|esac|\}|\))$/.test(x[0]));
  if (!segs.length || segs.every((x) => TRIVIAL.has(x[0]))) return 'Ran a command';
  const git = segs.filter((x) => x[0] === 'git').map((x) => x.find((y, i) => i > 0 && !y.startsWith('-') && !/^(-C|-c)$/.test(x[i - 1])) || '');
  if (git.length) {
    const has = (v) => git.includes(v);
    return has('commit') ? (has('push') ? 'Committed and pushed changes' : 'Committed changes') : has('push') ? 'Pushed changes' : has('pull') || has('fetch') ? 'Got the latest changes'
      : has('clone') ? 'Cloned a repository' : has('add') ? 'Staged changes' : has('checkout') || has('switch') ? 'Switched branches' : 'Looked at the changes';
  }
  // Tidying up (rm, mkdir…) is what it did only when it did nothing else.
  const seg = segs.find((x) => !TRIVIAL.has(x[0]) && !/^(rm|rmdir|mkdir|touch|ln|chmod)$/.test(x[0])) || segs.find((x) => !TRIVIAL.has(x[0])) || segs[0];
  const [p, a] = seg, file = seg.slice(1).find((y) => /\.(js|mjs|py|sh|rb|ts)$/.test(y));
  const name = file ? file.split('/').pop() : '';
  if (/^(npm|pnpm|yarn|bun|pip3?|uv|brew|gem|cargo)$/.test(p) && /^(install|i|add|ci)$/.test(a || '')) return 'Installed packages';
  if (/^(pip3?|npm)$/.test(p) && /^(download|pack)$/.test(a || '')) return 'Downloaded packages';
  if (p === 'pwd') return 'Checked the folder';
  if (/^(npm|pnpm|yarn)$/.test(p) && /^(run|test|start|build)$/.test(a || '')) return `Ran ${p} ${a === 'run' ? seg[2] || '' : a}`.trim();
  if (/^(node|python3?|ruby|deno|bun|bash|sh|zsh|osascript)$/.test(p)) return seg.includes('--check') ? `Checked ${name || 'a script'}` : name ? `Ran ${name}` : 'Ran a script';
  if (/^(grep|rg|ag|find|fd|mdfind)$/.test(p)) return 'Searched files';
  if (p === 'sed' && seg.includes('-i')) return 'Edited a file';
  if (/^(cat|less|sed|awk|wc|jq|diff|cmp|strings|xxd|file|stat)$/.test(p)) return 'Read a file';
  if (/^(ls|tree|du)$/.test(p)) return 'Listed files';
  if (/^(mv|cp|rsync)$/.test(p)) return p === 'mv' ? 'Moved files' : 'Copied files';
  if (/^(rm|rmdir|trash)$/.test(p)) return 'Removed files';
  if (/^(mkdir|touch|ln|chmod)$/.test(p)) return 'Made files';
  if (/^(tar|zip|unzip|gzip|gunzip)$/.test(p)) return 'Packed files';
  if (/^(curl|wget|http)$/.test(p)) return 'Fetched a web address';
  if (/^(ffmpeg|ffprobe|sips|magick|convert)$/.test(p)) return 'Worked on media';
  if (p === 'sleep' || p === 'wait') return 'Waited';
  return `Ran ${short(p.split('/').pop(), 30)}`;
}
// A shell line's own commands, split at ; && || | and new lines outside quotes, without a heredoc's text.
function parts(cmd) {
  const s = String(cmd || '').replace(/<<-?\s*['"]?(\w+)['"]?([^\n]*)\n[\s\S]*?\n\s*\1(?=\s|$)/g, '$2');
  const out = []; let cur = '', q = '';
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c === '\\' && q !== "'") { cur += c + (s[++i] || ''); continue; }
    if (q) { if (c === q) q = ''; cur += c; continue; }
    if (c === '"' || c === "'") { q = c; cur += c; continue; }
    if (/[;\n|]/.test(c) || (c === '&' && s[i + 1] === '&')) { out.push(cur); cur = ''; if (s[i + 1] === c) i++; continue; }
    cur += c;
  }
  // Without what may stand before a command: an opening bracket, VAR=value.
  return out.concat(cur).map((x) => x.trim().replace(/^[({]\s*/, '').replace(/^(?:\w+=(?:"[^"]*"|'[^']*'|[^\s"']*)\s+)+/, '').replace(/^(pyl\s[^"'(]*)\)$/, '$1').trim()).filter(Boolean);
}
// The pyl command a shell line is there for: the crew it talks to, else the last one (what comes
// before gets ready for it). '' when it has none.
function pylPart(cmd) {
  const p = parts(cmd).filter((x) => /^pyl\s/.test(x));
  return p.find((x) => /^pyl\s+crew\s+(say|round)\b/.test(x)) || p.find((x) => /^pyl\s+(ask|image)\b/.test(x)) || p[p.length - 1] || '';
}
const PYL_AREA = { designs: 'a design', notes: 'a note', sheet: 'a sheet', files: 'files', calendar: 'the calendar', dashboards: 'a dashboard', video: 'a video', apps: 'an app', image: 'a picture', tools: 'tools', hooks: 'hooks', watch: 'a watch', look: 'the look' };
function describe(cmd, out, desc) {
  const first = String(out || '').split('\n').find((l) => l.trim()) || '';
  const file = /^(read|edit|write) (.+)$/.exec(cmd);
  if (file) return { icon: file[1] === 'read' ? 'file' : 'edit', text: `${{ read: 'Read', edit: 'Edited', write: 'Wrote' }[file[1]]} ${file[2].split('/').pop()}` };
  const look = /^search ([\s\S]+)$/.exec(cmd);
  if (look) return { icon: 'find', text: `Searched for “${short(look[1], 40)}”` };
  cmd = tidy(bare(cmd));
  const w = words(cmd);
  if (w[0] !== 'pyl') {
    const main = desc ? '' : pylPart(cmd);
    return main ? describe(main, out) : { icon: 'run', text: desc ? short(desc, 90) : plainCmd(cmd) };
  }
  const [, verb, conn, act, ...rest] = w;
  if (verb === 'web') {
    const arg = rest.filter((x) => !x.startsWith('--')).join(' ');
    const clicked = /^Clicked (?:\w+ )?"([^"]*)"/.exec(first);
    const loaded = /^Loaded \S+ · (.*?) · /.exec(first);
    switch (act || 'open') {
      case 'open': case 'reload': return { icon: 'open', text: `Opened ${loaded ? short(loaded[1]) : short(arg || conn)}`, where: conn };
      case 'back': return { icon: 'open', text: 'Went back', where: conn };
      case 'forward': return { icon: 'open', text: 'Went forward', where: conn };
      case 'read': return { icon: 'read', text: 'Read the page', where: conn };
      case 'text': return { icon: 'read', text: 'Read the page', where: conn };
      case 'find': return { icon: 'read', text: `Looked for “${short(arg, 32)}”`, where: conn };
      case 'click': return { icon: 'click', text: `Clicked “${short(clicked ? clicked[1] : arg, 40)}”`, where: conn };
      case 'type': return { icon: 'type', text: `Typed “${short(rest.filter((x) => !/^(ref_\d+|--\w+)$/.test(x)).join(' '), 32)}”`, where: conn };
      case 'key': return { icon: 'type', text: `Pressed ${short(arg, 24)}`, where: conn };
      case 'scroll': return { icon: 'read', text: `Scrolled ${arg || 'down'}`, where: conn };
      case 'wait': return { icon: 'read', text: /^\d/.test(arg) ? `Waited ${arg} s` : `Waited for “${short(arg, 30)}”`, where: conn };
      case 'screenshot': return { icon: 'shot', text: 'Took a screenshot', where: conn };
      case 'download': return { icon: 'vault', text: /vault/i.test(first) ? 'Saved a file to the vault' : `Downloaded ${short(arg, 32)}`, where: conn };
      case 'keep': return { icon: 'vault', text: 'Saved a secret to the vault', where: conn };
      default: return { icon: 'run', text: short(w.slice(2).join(' '), 60), where: conn };
    }
  }
  if (verb === 'ssh') { const i = w.indexOf('--'); return { icon: 'run', text: short(w.slice(i >= 0 ? i + 1 : 3).join(' '), 64), mono: true, where: conn }; }
  if (verb === 'api') return { icon: 'api', text: `${act || ''} ${short(rest[0] || '', 56)}`.trim(), mono: true, where: conn };
  if (verb === 'memo') {
    if (act === 'add') return { icon: 'memo', text: rest[0] === 'function' ? `Noted how to ${short(String(rest[1] || '').replace(/_/g, ' '), 40)}` : `Noted: ${short(rest.slice(1).filter((x) => !x.startsWith('--')).join(' '), 44)}`, where: conn };
    if (act === 'remove') return { icon: 'memo', text: 'Removed a memo note', where: conn };
    return { icon: 'memo', text: 'Read the memo', where: conn };
  }
  if (verb === 'ask') { // (whom, its conversation says: it may be a guest)
    const q = [];
    for (let i = 2; i < w.length && !/^-/.test(w[i]); i++) q.push(w[i]);
    const a = /^[^:]{1,100} (?:chose|picked|wrote): (.*)$/.exec(first);
    return { icon: 'read', text: a ? `Asked: ${short(q.join(' '), 60)} → ${short(a[1], 40)}` : /skipped/.test(first) ? `Asked: ${short(q.join(' '), 70)} (skipped)` : `Asked: ${short(q.join(' '), 80)}` };
  }
  if (verb === 'list' || verb === 'ls') return { icon: 'read', text: 'Listed connections' };
  if (verb === 'add') return { icon: 'add', text: `Added ${short((w[w.indexOf('--name') + 1] && w.includes('--name')) ? w[w.indexOf('--name') + 1] : w[3], 40)}` };
  if (verb === 'vault') return { icon: 'vault', text: conn === 'use' ? 'Used an item from the vault' : conn === 'import' ? 'Added a file to the vault' : 'Looked in the vault' };
  if (verb === 'help' || conn === 'help') return { icon: 'read', text: 'Read the help' };
  if (verb === 'crew') {
    const to = w.includes('--to') ? w[w.indexOf('--to') + 1] : 'the crew';
    return { icon: 'read', text: { add: `Brought in ${short(act, 24)}`, say: `Asked ${short(to, 24)}`, round: 'Let the crew talk on', end: 'Ended the crew', remove: `${short(act, 24)} left` }[conn] || 'Looked at the crew' };
  }
  if (verb === 'agents' || verb === 'tasks') { // (tasks: as it was called)
    if (conn === 'wait') {
      const end = w.findIndex((x, i) => i > 2 && /^\d?[<>|;&]/.test(x)), on = w.slice(3, end < 0 ? undefined : end).filter((x) => !x.startsWith('-')), name = on.find((x) => !/^t[0-9a-f]{8}$/.test(x)), more = on.length - 1;
      return { icon: 'read', text: !name ? `Waited for ${on.length === 1 ? 'another agent' : on.length ? `${on.length} agents` : 'other agents'}` : `Waited for ${short(name, 30)}${more ? ` and ${more} more` : ''}` };
    }
    const did = conn === 'new' ? (verb === 'tasks' || w.includes('--once') ? 'Gave out a one-off job' : 'Made an agent') : { message: 'Wrote to another agent', find: 'Looked for what was said earlier', brief: 'Wrote down what a subagent should know', archive: 'Archived an agent', restore: 'Brought an agent back', show: 'Looked at what an agent did', tools: 'Asked for more tools' }[conn];
    return { icon: 'read', text: did || 'Looked at the agents' };
  }
  if (verb === 'pylon') return { icon: 'run', text: { test: 'Tried it in the test copy', sync: 'Got Pylon’s latest', update: 'Asked to update Pylon', errors: 'Looked at Pylon’s errors', log: 'Looked at Pylon’s log' }[conn] || 'Looked at Pylon' };
  if (verb === 'run') return { icon: 'run', text: `Ran ${short(act || 'a script', 32)}`, where: conn };
  if (PYL_AREA[verb]) return /^(list|ls|show|read|find|search|guide|shot)$/.test(conn || 'list') ? { icon: 'read', text: `Looked at ${PYL_AREA[verb]}` } : { icon: 'run', text: `Worked on ${PYL_AREA[verb]}` };
  if (verb === 'changes') return { icon: 'read', text: 'Looked at what changed' };
  return { icon: 'run', text: short(words(parts(cmd)[0]).slice(1).join(' '), 60), mono: true };
}
const SENT_CMD = /^\s*(?:\S*\/)?pyl (agents|tasks) (message|msg|say|reply)\b/;
const sentHere = (t, s, i) => s.kind === 'cmd' && s.state !== 'run' && s.state !== 'error' && SENT_CMD.test(s.cmd || '') && parts(s.cmd).every((c) => SENT_CMD.test(c)) && /^(Sent to [^\n]+(\n|$))+$/.test(String(s.out || '').trim()) && t.steps.slice(i + 1, i + 12).some((x) => x.kind === 'sent');
// What a command did, part by part, when one line does several things.
const SHELL_WORD = /^(for|while|until|if|then|else|elif|do|done|fi|case|esac|in|function|return|exit|local|[(){}\[\]]+)$/;
function didList(cmd) {
  const out = [];
  for (const p of parts(cmd)) {
    const w = words(p), k = w.findIndex((x) => !SHELL_WORD.test(x) && !/^[A-Za-z_]\w*=/.test(x));
    if (k < 0 || TRIVIAL.has(w[k]) || /^[#'"\\]/.test(p)) continue;
    const said = describe(k ? w.slice(k).map((x) => (/\s/.test(x) ? JSON.stringify(x) : x)).join(' ') : p, '').text;
    if (said && said !== 'Ran a command' && said !== out[out.length - 1]) out.push(said);
  }
  return out;
}
// What a run of steps did, in a few words: "Ran 3 commands, read 2 files".
const KIND = {
  file: ['read', 'file', 'files'], edit: ['edited', 'file', 'files'], find: ['searched', 'time', 'times'], open: ['opened', 'page', 'pages'], click: ['clicked', 'time', 'times'], type: ['typed', 'time', 'times'],
  read: ['looked at', 'page', 'pages'], shot: ['took', 'screenshot', 'screenshots'], memo: ['used', 'memo note', 'memo notes'],
  vault: ['used', 'vault item', 'vault items'], add: ['added', 'connection', 'connections'], api: ['made', 'API call', 'API calls'], run: ['ran', 'command', 'commands'],
};
// Messages among them (it.msg: 'to' or 'from', it.who) are said with whom: "wrote to Review". most: how many kinds are named.
function sumText(items, most = 3) {
  const n = {}, order = [], who = { to: [], from: [] };
  items.forEach((it) => {
    const k = it.msg || (KIND[it.d.icon] ? it.d.icon : 'run');
    if (!order.includes(k)) order.push(k);
    if (it.msg) { if (!who[k].includes(it.who)) who[k].push(it.who); } else n[k] = (n[k] || 0) + it.n;
  });
  const and = (l) => (l.length > 2 ? `${l.length} agents` : l.join(' and '));
  // Clicking and typing on the same page read better as one thing.
  const parts = order.map((k) => { if (who[k]) return `${k === 'to' ? 'wrote to' : 'heard from'} ${and(who[k])}`; const [v, one, many] = KIND[k]; return k === 'memo' ? 'used the memo' : k === 'click' || k === 'type' || k === 'find' ? `${v} ${n[k] === 1 ? 'once' : n[k] === 2 ? 'twice' : n[k] + ' times'}` : `${v} ${n[k]} ${n[k] === 1 ? one : many}`; });
  const txt = (parts.length > most ? parts.slice(0, most).concat('and more') : parts).join(', ');
  return txt[0].toUpperCase() + txt.slice(1);
}
// The step running now, in words that say it's going on: "Editing task.js", not "Edited".
const ING = { ran: 'Running', read: 'Reading', made: 'Making', took: 'Taking', wrote: 'Writing', sent: 'Sending', found: 'Finding', built: 'Building', put: 'Putting', set: 'Setting', got: 'Getting', went: 'Going', began: 'Beginning', drew: 'Drawing', kept: 'Keeping', left: 'Leaving', asked: 'Asking', brought: 'Bringing', had: 'Having', saw: 'Seeing', gave: 'Giving', chose: 'Choosing' };
function ing(text) {
  const m = /^([A-Za-z]+)(.*)$/s.exec(text || '');
  if (!m) return text || '';
  const w = m[1], l = w.toLowerCase();
  const n = ING[l] || (/ied$/.test(l) ? w.slice(0, -3) + 'ying' : /[a-z]{2}ed$/.test(l) && !/eed$/.test(l) ? w.slice(0, -2) + 'ing' : w);
  return n + m[2];
}
/* ---------- What runs now ---------- */
// How long something has run: 0:42, from ten minutes on 14 min.
const lasting = (ms) => { const s = Math.max(0, Math.floor(ms / 1000)), m = Math.floor(s / 60); return m >= 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : m >= 10 ? `${m} min` : `${m}:${String(s % 60).padStart(2, '0')}`; };
const doingText = (cmd, desc) => ing(cmd || desc ? describe(cmd || '', '', desc).text : 'Ran a command');
// Everything that runs in a conversation at work, the longest first: its commands, its helpers (subagents), and
// what it left in the background (t.left: src/claude.js). key: s, a or b, and its step or its id there.
function runningOf(t) {
  if (t.status !== 'running') return [];
  const out = [], bg = (t.left || {}).list || [];
  t.steps.forEach((s, i) => {
    if (s.sub || s.state !== 'run') return;
    if (s.kind === 'cmd') out.push({ key: 's' + i, kind: 'cmd', text: doingText(s.cmd, s.desc), since: s.at || 0 });
    else if (s.kind === 'agent') {
      const last = [...t.steps].reverse().find((x) => x.sub === s.id && x.kind === 'cmd');
      out.push({ key: 'a' + i, kind: 'helper', id: s.id, text: s.title, since: s.at || 0, sub: last ? doingText(last.cmd, last.desc) : 'Starting' });
    }
  });
  for (const x of bg) if (!out.some((y) => y.id && y.id === x.tool)) out.push({ key: 'b' + x.id, kind: x.helper ? 'helper' : 'left', text: x.helper ? x.desc || 'A helper' : doingText(x.cmd, x.desc), since: x.since });
  return out.sort((a, b) => a.since - b.since);
}
// The same in one line: { text, since, over: its turn is over and it waits for what still runs }.
function nowOf(t) {
  if (t.status !== 'running') return null;
  if (t.compacting) return { text: 'Compacting the conversation', since: t.compacting };
  const all = runningOf(t), of = (k) => all.filter((x) => x.kind === k), cmds = of('cmd'), help = of('helper'), left = of('left');
  if (cmds.length) return { text: cmds.length > 1 ? `${cmds.length} commands running` : cmds[0].text, since: cmds[0].since };
  if (help.length) return { text: help.length > 1 ? `${help.length} helpers at work` : '1 helper at work', since: help[0].since };
  if (left.length && t.left.over) return { text: left.length > 1 ? `${left.length} commands still running` : `Still running: ${left[0].text.replace(/^[A-Z](?=[a-z]+ing\b)/, (c) => c.toLowerCase())}`, since: left[0].since, over: true };
  const L = t.live, last = t.steps.filter((s) => !s.sub).pop();
  if (L) return { text: String(L.label || 'Thinking').replace(/…$/, '').replace(/^Working$/, 'Thinking'), since: L.since || 0 };
  return !last || last.kind === 'you' ? { text: 'Starting', since: (last && last.at) || 0 } : { text: 'Thinking', since: (last.at || 0) + (last.ms || 0) };
}
// The last steps of this turn that are over, the newest first.
function beforeOf(t, n) {
  const out = [], on = new Set(((t.left || {}).list || []).map((x) => x.cmd).filter(Boolean));
  for (let i = t.steps.length - 1; i >= 0 && out.length < n && t.steps[i].kind !== 'you'; i--) {
    const s = t.steps[i];
    if (s.sub || s.state === 'run' || (s.kind === 'cmd' && on.has(s.cmd))) continue;
    if (s.kind === 'cmd') out.push({ text: describe(s.cmd || '', s.out, s.desc).text, bad: s.state === 'error', at: s.at || 0 });
    else if (s.kind === 'agent') out.push({ text: `${s.title}, a helper`, bad: s.state === 'error', at: s.at || 0 });
  }
  return out;
}
// Where a part of a conversation may begin, at step n or before: with someone's words, so no row of steps is cut in two.
function startAt(steps, n) {
  let i = Math.max(0, n);
  while (i > 0 && !(['you', 'text'].includes(steps[i].kind) && !steps[i].sub)) i--;
  return i;
}
const plain = (l) => l.replace(/^\s*(#{1,6}\s+|[-*]\s+|>\s?)/, '').replace(/\*\*([^*]+)\*\*/g, '$1').replace(/`([^`]+)`/g, '$1').replace(/\[([^\]]+)\]\([^)\s]+\)/g, '$1').trim();
const CAPS = (l) => /^[^a-z]{4,70}$/.test(l) && /[A-Z]{3}/.test(l); // a heading, as agents write them
// Its first line (a long one: its first sentence), and what comes after in one run of words.
function gist(text) {
  const all = String(text || '').split('\n').filter((l) => l.trim() && !/^\s*```/.test(l));
  const head = (l) => CAPS(l) || /^#{1,6}\s/.test(l), k = all.findIndex((l, i) => i > 1 && head(l)); // up to its first heading
  const lines = (k > 0 ? all.slice(0, k) : all).filter((l, i) => !i || !head(l)).map(plain);
  let first = lines[0] || '', rest = lines.slice(1).join(' ');
  if (first.length > 180) { const m = /^.{20,180}?[.!?:](?=\s)/.exec(first), n = m ? m[0].length : first.lastIndexOf(' ', 170) > 20 ? first.lastIndexOf(' ', 170) : 170; rest = `${first.slice(n).trim()} ${rest}`; first = first.slice(0, n) + (m ? '' : '…'); }
  return { first, rest: rest.slice(0, 500) };
}
const isLong = (text, most = 4, wide = 95) => String(text || '').split('\n').filter((l) => l.trim()).reduce((n, l) => n + Math.ceil(l.length / wide), 0) > most;
// Agents write a heading right above its list, and go on right after it: each gets a paragraph of
// its own, so md() draws them as headings and lists.
function loose(text) {
  return String(text || '').split(/(```[\s\S]*?(?:```|$))/).map((b, i) => {
    if (i % 2) return b;
    const out = [];
    let was = '';
    for (const l of b.split('\n')) {
      const item = /^\s*([-*]|\d+[.)])\s+/.test(l), more = /^(dot|num)$/.test(was) && /^\s{2,}\S/.test(l) && !item;
      if (more) { out[out.length - 1] += ' ' + l.trim(); continue; }
      const caps = !item && CAPS(l), k = !l.trim() ? '' : item ? (/^\s*\d/.test(l) ? 'num' : 'dot') : caps || /^#{1,6}\s/.test(l) ? 'head' : 'text';
      if (k && was && (k !== was || k === 'head')) out.push('');
      out.push(caps ? '#### ' + l.trim() : item ? l.replace(/^(\s*\d+)\)/, '$1.') : l);
      was = k;
    }
    return out.join('\n');
  }).join('');
}
// A command the agent suggested for the person to run: a ```sh block in what it said. What it runs: a block
// that is only simple commands, one after another, each only if the one before worked; any other (a loop, a
// text of several lines) just as it's written. '' when there's nothing in it to run, when it isn't whole,
// or when it holds something that doesn't show or that a terminal takes for a key.
const HIDDEN = /[\u0000-\u0008\u000b-\u001f\u007f-\u00a0\u00ad\u034f\u061c\u115f\u1160\u1680\u17b4\u17b5\u180b-\u180e\u2000-\u200f\u2028-\u202f\u205f-\u206f\u2800\u3000\u3164\ufeff\uffa0\u{e0000}-\u{e0fff}]/u;
function runnable(text) {
  const all = String(text || '').replace(/\r\n/g, '\n').trim();
  if (HIDDEN.test(all)) return '';
  const raw = all.split('\n'), first = raw.find((l) => l.trim() && !/^\s*#/.test(l)) || '';
  if (!first) return '';
  const here = (l) => /<</.test(l), console1 = /^\s*\$ /.test(first);
  // A console block: its commands, not its output. One that goes on over several lines can't be told from output.
  const from = console1 ? raw.filter((l) => /^\s*\$ /.test(l)).map((l) => l.trim().slice(2)) : raw;
  if (console1 && from.some((l) => here(l) || /\\$/.test(l))) return '';
  if (!from.some(here) && shellLine(from.join('\n')).open) return '';
  // Lines a \ goes on from, put together: only where it does just that.
  let lines = from.map((l) => l.trim()), plain = !from.some((l) => here(l) || shellLine(l).open || /\\\\$/.test(l) || (/\\$/.test(l) && shellLine(l).note >= 0) || (/\$\(|`/.test(l) && l.includes('#'))); // (a # inside $( ) may be no note)
  if (plain) {
    lines = from.join('\n').replace(/\\\n[ \t]*/g, ' ').split('\n').map((l) => { const n = shellLine(l).note; return (n < 0 ? l : l.slice(0, n)).trim(); }).filter(Boolean);
    plain = !lines.some((l) => /(^|[;\s&|(])(do|then|else|\{|\()$|^(done|fi|esac|\}|\)|do|then|else|elif)\b|^[})]|[;&|\\]$|^[;&|]/.test(l));
  }
  if (plain) return lines.join(' && ');
  return console1 ? '' : all;
}
// How a shell reads it: open, a quote that isn't closed at its end; note, where a # note begins (-1: none).
function shellLine(l) {
  let q = '', note = -1;
  for (let i = 0; i < l.length; i++) {
    const c = l[i];
    if (c === '\\' && q !== "'") { i++; continue; }
    if (q) { if (c === q) q = ''; continue; }
    if (c === '"' || c === "'" || c === '`') { q = c; continue; }
    if (c === '#' && (!i || /[\s;&|()]/.test(l[i - 1]))) { if (note < 0) note = i; const n = l.indexOf('\n', i); if (n < 0) break; i = n; }
  }
  return { open: !!q, note };
}
// The shell blocks in what it said, in order, as md.js marks them (data-sh) → [{ shown, cmd }]
const SH = /^(sh|bash|zsh|shell|console)\n/i;
const shells = (text) => String(text || '').split(/```/).filter((b, i) => i % 2 && SH.test(b)).map((b) => { const shown = b.replace(/^\w*\n/, '').trim(); return { shown, cmd: runnable(shown) }; });
// A command can be suggested more than once, in the same words (a release's, each time). Each run belongs to the card it was
// started from, known by when its words were said (said, the step's at): task.ran[cmd] is the last run, was: those of its
// other cards. One from before that was kept (no said) counts for a card whose words were said before it began.
function runFor(v, said) {
  const l = v ? [v, ...(v.was || [])] : [], at = said || 0;
  return l.find((r) => r.said === at) || l.find((r) => r.said === undefined && !((r.state === 'running' ? r.at : r.at - (r.ms || 0)) < at)) || null;
}
// One more begins, from that card: → what task.ran[cmd] is then. (One that still says it runs was cut off with Pylon.)
function runBegun(v, said, now) {
  const { was = [], ...last } = v || {};
  return { state: 'running', at: now, said, was: (v ? [last, ...was] : []).filter((r) => r.said !== said).slice(0, 20).map((r) => (r.state === 'running' ? { ...r, state: 'done', stopped: true } : r)) };
}
// What an agent's first starts make (src/starts.js), each with its icon: here and on the phone.
const MAKES = {
  project: ['#4F5BD5', 'M11.25 3.7a1.5 1.5 0 0 1 1.5 0l6 3.45a1.5 1.5 0 0 1 .75 1.3v7.1a1.5 1.5 0 0 1-.75 1.3l-6 3.45a1.5 1.5 0 0 1-1.5 0l-6-3.45a1.5 1.5 0 0 1-.75-1.3v-7.1a1.5 1.5 0 0 1 .75-1.3zM4.75 7.6 12 11.75l7.25-4.15M12 11.75v8.6'],
  agent: ['#D9692B', 'M6 4.500h12a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-6.500L7 20v-3.500H6a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2z'],
  connection: ['#2E8A94', 'M8.500 3.500V8M15.500 3.500V8M5.500 8h13v2.500a6.500 6.500 0 0 1-13 0zM12 17v3.500'],
  note: ['#D9692B', 'M7 3.5h7.25L19 8.25V18.5a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2v-13a2 2 0 0 1 2-2zM8.5 13h7M8.5 16.5h4.5'],
  sheet: ['#3B8A55', 'M6 4h12a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2zM4 9.500h16M10 9.500V20'],
  design: ['#C2477F', 'M8.75 7.5h6.5a1.25 1.25 0 0 1 1.25 1.25v6.5a1.25 1.25 0 0 1-1.25 1.25h-6.5A1.25 1.25 0 0 1 7.5 15.25v-6.5A1.25 1.25 0 0 1 8.75 7.5zM7.5 3.5v1.5M16.5 19v1.5M3.5 7.5H5M19 16.5h1.5'],
  picture: ['#8457C7', 'M5.5 8.5h9a2 2 0 0 1 2 2v7.5a2 2 0 0 1-2 2h-9a2 2 0 0 1-2-2v-7.5a2 2 0 0 1 2-2zM7.5 5h10a2.5 2.5 0 0 1 2.5 2.5V15M3.5 17.25l3.5-3.25 2.5 2.25 2-1.75 3.5 3.25'],
  repeats: ['#2E8A94', 'M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16zM12 8v4.300l2.800 1.700'],
};
MAKES.app = MAKES.project;
const makesIcon = (k) => { const [c, d] = Object.prototype.hasOwnProperty.call(MAKES, k) ? MAKES[k] : MAKES.note; return `<svg class="ft" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect width="24" height="24" rx="6" fill="${c}" stroke="none"/><path transform="translate(3 3) scale(.75)" d="${d}"/></svg>`; };
const goIcon = '<svg class="fgo" width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3.500 8h9M8.800 4.300L12.500 8l-3.700 3.700"/></svg>';
if (typeof module !== 'undefined') module.exports = { makesIcon, goIcon, SHOT, IS_SHOT, words, short, bare, tidy, parts, pylPart, describe, sentHere, didList, KIND, sumText, ing, plain, gist, isLong, loose, runnable, shells, runFor, runBegun, lasting, runningOf, nowOf, beforeOf, startAt };

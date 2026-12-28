'use strict';
// This Pylon, looked into from another of the user's Macs that may open it (pyl remote, over the sealed link:
// home.js 'remote'): what agents and tasks there are, then one of them, its steps, a step's whole output; the log.
// Only reads. Keys, passwords and addresses past the host are taken out (report.js clean) before anything leaves.
const { clean, failures } = require('./report');

const USAGE = `list [<words>] [--failed] [--all] | show <id or name> [--steps] [--failed] [--from <n>] | step <id or name> <n> | failed [<id or name>] [--days 7] | log [<words>] [--n 200] | errors [<words>] [--n 100] | state | panel | report`;
const VALUED = ['--n', '--from', '--days'];
const MOST = 300000; // characters in one answer
const when = (ms) => (ms ? new Date(ms).toISOString().slice(0, 16).replace('T', ' ') : '?');
const first = (s) => String(s || '').split('\n').map((l) => l.trim()).find(Boolean) || '';
const nameOf = (t) => t.name || first(t.prompt).slice(0, 70) || '(no name)';
const bad = (s) => s.state === 'error';
const no = (out) => ({ out, code: 64 });

// o: { tasks(), wsName(id), state() → text, log (report.js Log), version }. argv: as typed after the Mac's name. → { out, code }
function look(o, argv) {
  const [sub = 'list', ...rest] = argv.map(String);
  const words = rest.filter((a, i) => !a.startsWith('--') && !VALUED.includes(rest[i - 1]));
  const has = (f) => rest.includes(f), num = (f, d) => { const i = rest.indexOf(f), n = i >= 0 ? Number(rest[i + 1]) : NaN; return n > 0 ? Math.floor(n) : d; };
  const all = o.tasks(), ok = (out) => ({ out: clean(out).slice(0, MOST), code: 0 });
  const find = (k) => {
    const q = String(k || '').toLowerCase(), by = (f) => all.filter(f).sort((a, b) => (b.updated || 0) - (a.updated || 0))[0];
    return q ? by((t) => t.id === q) || by((t) => String(t.name || '').toLowerCase() === q) || by((t) => String(t.name || '').toLowerCase().includes(q)) : null;
  };
  const none = (k) => no(k ? `No agent or task “${k}” there: list shows them.` : `Say which one, by its id or name: list shows them.`);

  if (sub === 'hi') return ok(`Pylon ${o.version}`);
  if (sub === 'state') return ok(o.state());
  if (sub === 'log' || sub === 'errors') {
    // An entry's further lines are indented: they stay with it.
    const q = words.join(' ').toLowerCase(), l = o.log.tail(2e6).split(/\n(?! {4})/).filter((x) => x && (sub === 'log' || / (error|crash)\b/i.test(x.slice(0, 40))) && x.toLowerCase().includes(q));
    const n = num('--n', sub === 'log' ? 200 : 100);
    return ok(l.length ? `${l.length > n ? `(the last ${n} of ${l.length}; more with --n)\n` : ''}${l.slice(-n).join('\n')}` : q ? `Nothing in its log says “${q}”.` : 'Nothing in its log.');
  }
  if (sub === 'failed') {
    const k = words.join(' '), t = k ? find(k) : null, days = num('--days', 7);
    if (k && !t) return none(k);
    return ok(failures(t ? [t] : all, Date.now() - days * 86400000).join('\n') || `Nothing failed there in the last ${days} days.`);
  }
  if (sub === 'list' || sub === 'ls') {
    const q = words.join(' ').toLowerCase().split(/\s+/).filter(Boolean), fails = (t) => (t.steps || []).filter(bad).length;
    const l = all.filter((t) => (has('--all') || q.length || !t.archived) && (!has('--failed') || t.error || fails(t)) && q.every((w) => `${t.id} ${t.name} ${t.prompt} ${t.answer} ${t.error}`.toLowerCase().includes(w)))
      .sort((a, b) => (b.updated || b.created || 0) - (a.updated || a.created || 0));
    const row = (t) => {
      const f = fails(t), up = t.parent && all.find((x) => x.id === t.parent);
      return `  ${t.id}  ${when(t.updated || t.created)}  ${String(t.status || '').padEnd(8)} ${nameOf(t)} · ${o.wsName(t.ws || 'personal')}${up ? ` · under ${nameOf(up)}` : ''} · ${t.agent || '?'} · ${(t.steps || []).length} steps${f ? `, ${f} failed` : ''}${t.archived ? ' · archived' : ''}${t.error ? `\n      ${first(t.error).slice(0, 200)}` : ''}`;
    };
    const agents = l.filter((t) => t.kind === 'agent'), tasks = l.filter((t) => t.kind !== 'agent'), most = has('--all') ? 1000 : 60;
    if (!l.length) return ok('None there.');
    return ok([`Pylon ${o.version}. Times are UTC, the latest first.`, '', `Agents (${agents.length}):`, ...agents.map(row), '', `Tasks (${tasks.length}):`, ...tasks.slice(0, most).map(row), ...(tasks.length > most ? [`  … ${tasks.length - most} more: narrow with words, or --all`] : [])].join('\n'));
  }
  if (sub === 'show') {
    const k = words.join(' '), t = find(k);
    if (!t) return none(k);
    const steps = t.steps || [], out = [`${t.id} · ${nameOf(t)} · ${t.kind || 'task'} · ${o.wsName(t.ws || 'personal')} · ${t.agent || '?'} · ${t.status}${t.waiting ? ` (${t.waiting})` : ''}`, `begun ${when(t.created)}, last ${when(t.updated)} UTC · ${steps.length} steps, ${steps.filter(bad).length} failed`];
    if (t.error) out.push('', 'Error:', String(t.error).slice(0, 4000));
    if (!has('--steps') && !has('--failed')) {
      const said = steps.filter((s) => s.kind === 'you').slice(-10);
      out.push('', 'Asked:', String(t.prompt || '').slice(0, 6000));
      if (said.length) out.push('', 'The user’s last messages:', ...said.map((s) => `  ${when(s.at)}  ${String(s.text || '').slice(0, 1000).replace(/\n/g, '\n    ')}`));
      out.push('', 'Its last answer:', String(t.answer || '(none yet)').slice(0, 8000), '', 'Its steps: show … --steps (--failed: only those that failed)');
      return ok(out.join('\n'));
    }
    const n = steps.map((s, i) => [s, i + 1]).filter(([s]) => !has('--failed') || bad(s)), from = num('--from', 0), most = 200;
    const part = from ? n.filter(([, i]) => i >= from).slice(0, most) : n.slice(-most);
    out.push('', 'Steps:');
    if (part.length && part[0] !== n[0]) out.push(`  (earlier ones: --from 1)`);
    for (const [s, i] of part) {
      const did = s.kind === 'cmd' ? `$ ${String(s.cmd || '').slice(0, 300)}` : s.kind === 'you' ? `[user] ${first(s.text).slice(0, 300)}` : s.kind === 'text' ? `[agent] ${first(s.text).slice(0, 300)}` : `[${s.kind}] ${first(s.title || s.text).slice(0, 200)}`;
      out.push(`  ${i}. ${when(s.at)} ${bad(s) ? 'FAILED ' : ''}${did.replace(/\n/g, '\n      ')}`); // (said first: clean may take the rest of a line)
      if (s.out) out.push(`      → ${bad(s) ? clean(String(s.out).slice(-20000)).trim().slice(-800).replace(/\n/g, '\n        ') : first(s.out).slice(0, 160)}`);
    }
    const last = part.length ? part[part.length - 1][1] : 0, more = n.filter(([, i]) => i > last).length;
    if (more) out.push(`  … ${more} more: --from ${last + 1}`);
    out.push('', 'One in full: step <id> <n>');
    return ok(out.join('\n'));
  }
  if (sub === 'step') {
    const n = Number(words[words.length - 1]), k = words.slice(0, -1).join(' '), t = find(k);
    if (!t) return none(k);
    const s = (t.steps || [])[n - 1];
    if (!s) return no(`${nameOf(t)} has ${(t.steps || []).length} steps: say which by its number.`);
    return ok([`Step ${n} of ${nameOf(t)} (${t.id}) · ${when(s.at)} UTC · ${s.kind}${s.state ? ` · ${s.state}` : ''}`, '', String(s.cmd || s.title || s.text || ''), ...(s.out ? ['', 'It said:', String(s.out)] : [])].join('\n'));
  }
  return no(`pyl remote "<Mac>" ${USAGE}`);
}

module.exports = { look, USAGE };

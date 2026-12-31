'use strict';
// The automatic page summary after one action or a batch. A step number
// refers only to a full read already included in this same response.
function whatChanged(was, now, sameDoc, id, step) {
  const cut = (s, n) => (s.length > n ? `${s.slice(0, s.lastIndexOf('\n', n) > 0 ? s.lastIndexOf('\n', n) : n)}\n… (${s.length - n} more characters: pyl web ${id} read)` : s);
  if (!now) return '';
  if (sameDoc && step && now === was) return `\nThe current page outline exactly matches step ${step} above.`;
  const whole = () => `\nThe page now:\n${cut(now, 6000)}`;
  if (!sameDoc || !was) return whole();
  const left = new Map(), lines = (s) => s.split('\n').filter((l) => l.trim());
  const before = lines(was);
  for (const l of before) left.set(l.trim(), (left.get(l.trim()) || 0) + 1);
  const added = [], all = lines(now);
  // Counts alone miss sorting or regrouping. Match controls by ref so
  // moving and renaming one in the same step is still seen as a move.
  if (step) {
    const identity = (l) => l.replace(/^( *)- .*\[(ref_\d+)\](?: → .*|$)/, '$1$2');
    const order = before.map(identity), known = new Set(order);
    let pos = 0;
    for (const l of all) {
      const key = identity(l);
      if (!known.has(key)) {
        if (left.has(l.trim())) return whole(); // same line at a different depth
        continue;
      }
      const at = order.indexOf(key, pos);
      if (at < 0) return whole();
      pos = at + 1;
    }
  }
  for (const l of all) { const n = left.get(l.trim()) || 0; if (n) left.set(l.trim(), n - 1); else added.push(l); }
  const gone = [...left].flatMap(([l, n]) => Array(n).fill(l));
  if (!added.length && !gone.length) return '\nNothing on the page changed, so far.';
  // A count alone leaves the agent guessing which refs are still usable.
  // Keep the complete removed lines (including refs at the end of long labels).
  if (step && gone.length) {
    const delta = `\nWhat changed on the page since step ${step}:${added.length ? '\n' + added.join('\n') : ''}\nGone: ${gone.join('  |  ')}`;
    return delta.length <= 6000 && delta.length < now.length ? delta : whole();
  }
  if (added.length > 20 && added.length > all.length * 0.6) return whole();
  return `\nWhat changed on the page${step ? ` since step ${step}` : ''}:${added.length ? `\n${cut(added.join('\n'), 4000)}` : ''}${gone.length ? `\nGone: ${gone.length > 6 ? `${gone.length} lines` : gone.map((l) => l.slice(0, 120)).join('  |  ')}` : ''}`;
}

function batchChanges(was, doc, now, here, id, read) {
  return read && read.doc === here
    ? whatChanged(read.body, now, true, id, read.step)
    : whatChanged(was, now, here === doc, id);
}

module.exports = { whatChanged, batchChanges };

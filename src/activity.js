'use strict';
// The log of pyl commands (activity.jsonl), a line each: the last 5,000 are kept.
const fs = require('fs');
const KEEP = require('./keep');

const LINES = 5000, OVER = 500; // cut once it's this much over, not at every line

function activity(file) {
  let n = -1; // how many lines it has: counted at the first one of this run
  const cut = () => {
    const lines = fs.readFileSync(file, 'utf8').split('\n').filter(Boolean);
    n = lines.length;
    if (n > LINES) { KEEP.write(file, lines.slice(-LINES).join('\n') + '\n', { mode: 0o600 }); n = LINES; }
  };
  return (entry) => {
    try {
      fs.appendFileSync(file, JSON.stringify(entry) + '\n', { mode: 0o600 });
      if (n < 0 || ++n >= LINES + OVER) cut();
    } catch (e) { /* not logged */ }
  };
}

module.exports = { activity };

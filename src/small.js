'use strict';
// What an agent wrote, read by a small model: Codex's own for one on Codex, else Claude's, on the user's own sign-in. (Antigravity
// has none that only answers.) Without that sign-in it throws, and who asks goes on without.
const { think } = require('./claude');
const { codexThink } = require('./codex');

// Sonnet, not Haiku: in tests Haiku stopped early and judged results poorly, and Sonnet, taking
// fewer steps, finished sooner. (An app's quick asks ran on it too, 16–30 s a search, until they went to
// the agent responsible, which works on its own model.)
const FAST_MODEL = { claude: { model: 'sonnet', effort: 'low' } };

async function small(agent, rules, input, ms) {
  if (agent === 'codex') return codexThink(rules, input, { ms });
  return think(rules, input, { model: FAST_MODEL.claude.model, effort: FAST_MODEL.claude.effort, ms: ms || 60000 });
}

module.exports = { small, FAST_MODEL };

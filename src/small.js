'use strict';
// What an agent wrote, read by the small model of the AI it works with itself, never by another company's. Antigravity has
// none that only answers: that throws, as when the model can't be reached, and who asks goes on without.
const { think } = require('./claude');
const { codexThink } = require('./codex');

// Sonnet, not Haiku: in tests Haiku stopped early and judged results poorly, and Sonnet, taking
// fewer steps, finished sooner. (An app's quick asks ran on it too, 16–30 s a search, until they went to
// the agent responsible, which works on its own model.)
const FAST_MODEL = { claude: { model: 'sonnet', effort: 'low' } };

async function small(agent, rules, input, ms = 60000) {
  if (agent === 'codex') return codexThink(rules, input, { ms });
  if ((agent || 'claude') === 'claude') return think(rules, input, { model: FAST_MODEL.claude.model, effort: FAST_MODEL.claude.effort, ms });
  throw new Error('No small model of its own.');
}

module.exports = { small, FAST_MODEL };

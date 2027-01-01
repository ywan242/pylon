'use strict';
// What every call of an agent carries, kept small. Each of an agent's steps sends the whole conversation again, so what
// stands in it for nothing is paid for hundreds of times (measured in Dec 2026: some 190,000 tokens with every call,
// of which 13,000 were descriptions of things no agent had used in 14 days and 57,000 steps).
//
// Not here: a lower bashOutputMaxChars. At 10,000 agents ran twice the commands for the same answers, and used more.
//
// Claude Code's own settings do it (tried with 2.1.358). Codex and Antigravity begin small by themselves (15,000 to 17,000
// tokens, 5,000 of them Pylon's), but were shortened late: Codex at 90% of its model's window (232,000, on Sol 427,000),
// Antigravity at 512,000. They are now at other.at, their own count of tokens: lower than Claude Code. Codex's are also
// shortened between jobs (codex, below); Antigravity's aren't: how long one is stands only in its own database.
const other = { at: 165000 };

// Tools put away, two kinds. No agent used the first three (ScheduleWakeup can't work here: nothing runs on between turns,
// Pylon's hooks do that; what ReportFindings gives, Pylon doesn't show). The others do what pyl does: Agent and SendMessage
// (pyl agents new --once, wait, message), the crons and RemoteTrigger (pyl hooks), WebFetch (pyl browse), and so on. With
// their skills they were 14,500 characters of every call. They come with the user's asking for a workflow or a skill, and
// when the agent asks for them itself (pyl tools workflow), as no list of words has every way to say it. Taken wide: one
// yes too many costs some tokens until the conversation is shortened, one no too many loses what was asked.
// Glob and Grep aren't here: Claude Code offers them only when they're named as allowed (run-main.js), else its shell has both.
const RARE = ['Workflow', 'ScheduleWakeup', 'ReportFindings', 'Task', 'Agent', 'SendMessage', 'CronCreate', 'CronDelete', 'CronList', 'RemoteTrigger',
  'PushNotification', 'EnterWorktree', 'ExitWorktree', 'Monitor', 'NotebookEdit', 'SavePlugin', 'McpTaskCheck', 'WebFetch', 'Skill'];
const WORDS = /ultracode|(?<!net)work-?\s?flow|orchestrat|orquest|\bskills?\b|技能|スキル|스킬|habilidad|fähigkeit|deep-?\s?research|dataviz|compétence|competenza|multi-?\s?agent|sub-?agent|fan(ning)?[ -]?(it |them |this )?out|agents? (in parallel|at once)|arbeitsabl|flujos? de trabajo|flux de travail|fluxos? de trabalho|fluss[io] di lavoro|工作流|ワークフロー|워크플로/i;
const SLASH = /(?:^|[\s("“'`])\/(?!(?:compact|clear)\b)[a-z][\w:-]*(?![\w:/-])/i;
// (Naming the command that brings them back isn't asking for them: agents who change Pylon write about it.)
const asks = (text) => {
  const s = String(text || '').replace(/\bpyl (?:tools workflow|tasks tools)\b/g, '');
  return WORDS.test(s) || SLASH.test(s);
};
// Inspect the person's words, never the assembled prompt (other agents,
// attachment paths, quoted questions and Pylon notices can mention tools).
// An agent-created one-off may have a sender only on the task at launch.
// Later replies on that same task can come directly from a person.
function asksForTools(shown, text, delegated = false) {
  if (delegated) return false;
  if (!shown) return asks(text);
  return [].concat(shown).some((m) => m && !m.from && !m.by && !m.hand && !m.wait && !m.ran && asks(m.text));
}
const PUT_AWAY = 'To save tokens, Claude Code\'s tools that pyl has too (subagents, web fetch, schedules), its Workflow and the user\'s Claude skills are put away. Instead of a subagent: `pyl agents new --once`, then `pyl agents wait`. When the user asks for a workflow or a Claude skill, in any words, run `pyl tools workflow` and end your turn: the next one begins by itself, with them.';

const claude = (t) => ({
  env: {
    // Shortened at some 215,000 tokens (this, less what it keeps free), not at 370,000. At 200000 here, twice as many jobs
    // were shortened halfway (210 against 102 over 14,600 calls, with `short` below), for 3% less.
    CLAUDE_CODE_AUTO_COMPACT_WINDOW: '250000',
    // Skills by name, with a few words each: all of them still work, by name or when they fit.
    SLASH_COMMAND_TOOL_CHAR_BUDGET: '1000',
    // Its to-do list as one list: empty once all is done. As tasks, the finished ones came back with every reminder.
    CLAUDE_CODE_ENABLE_TASKS: '0',
  },
  settings: {
    skillListingMaxDescChars: 100,
  },
  deny: t && t.allTools ? [] : RARE,
});

// A conversation is shortened between two jobs, so the next one doesn't begin nearly full and stop halfway for it (its own
// limit, above, comes at some 215,000). Not at once: of 1,672 turns that ended over 90,000 tokens two in three went on
// within five minutes, mostly about the same thing, with all of it still at hand. One that's nearly full can't wait for that.
// Worked out over 14,600 real calls, with the limit above: a quarter of the shortenings in the middle of a job (416 → 102), for 5% less in all.
// Within the hour the AI's cache still has it; after, reading it all again costs more than it saves.
// And only once it has grown by this much since the last time (grown): what a shortening leaves differs (28,000 to 110,000 tokens),
// and one left above from was shortened again after every turn, for nothing: on Codex 82,000 tokens came out as 89,000. Over 4,744
// real turns 80,000 cost the same as less (at 85,000 left: a fifth less than without), and twice in a row came 66 times, not 1,568.
const short = { grown: 80000, from: 90000, after: 5 * 60000, full: 130000, fullAfter: 20000, warm: 55 * 60000 };
// Codex: in the conversation itself, as a copy of it has nothing in the AI's cache (0 of 27,000 tokens; in place 99.9%). Stopped
// halfway, it's as it was (tried with 0.180.0). Its limit counts what's read again at a tenth: 1% of five hours for some 36,000
// tokens' worth, the same over 221 calls of one conversation. Over the real conversations here that made about a sixth less, a
// quarter for the longest, which went on 20 seconds after most of its turns: so a nearly full one hardly waits. It costs what
// some five calls at that length do. The cache lasted over every pause up to half an hour. What people and agents wrote stays word for
// word, so much can be left (87,000): grown is less than Claude Code's, to come before its limit in the middle of a job (other.at).
const codex = { grown: 60000, from: 90000, after: 60000, full: 120000, fullAfter: 5000, warm: 30 * 60000, hold: 60000 };
// left: how long it was right after the last time (0: never yet).
const shortIn = (size, left, s = short) => (size < Math.max(s.from, left ? left + s.grown : 0) ? 0 : size >= s.full ? s.fullAfter : s.after);
// What the summary is for, then. (Not the code it read, given back: of what was read last before 213 shortenings, one line in
// ten was read again after, and that was a sixth of what was. The names of its places are short, and find it at once.)
const SHORTEN = '/compact The last job is done and its answer given; the next message may be about it or something new. Keep: what was asked for and decided, in the words used, and what must not be done; how things stand now (branches, versions, files, ids, numbers); what is still open or awaited, and from whom; what was tried and didn\'t work. For code still being worked on, name the file and the functions, each with what it does. Leave out how finished work was done, step by step, and what commands printed.';

module.exports = { other, claude, asksForTools, RARE, PUT_AWAY, short, codex, shortIn, SHORTEN };

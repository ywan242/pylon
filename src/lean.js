'use strict';
// What every call of an agent carries, kept small. Each of an agent's steps sends the whole conversation again, so what
// stands in it for nothing is paid for hundreds of times (measured in Dec 2026: some 190,000 tokens with every call,
// of which 13,000 were descriptions of things no agent had used in 14 days and 57,000 steps).
//
// Not here: a lower bashOutputMaxChars. At 10,000 agents ran twice the commands for the same answers, and used more.
//
// Claude Code's own settings do it (tried with 2.1.358). Codex and Antigravity begin small by themselves (15,000 to 17,000
// tokens, 5,000 of them Pylon's), but were shortened late: Codex at 90% of its model's window (232,000, on Sol 427,000),
// Antigravity at 512,000. They are now at the size Claude Code does it at: other.at, their own count of tokens.
const other = { at: 165000 };

// Tools put away, two kinds. No agent used the first three (ScheduleWakeup can't work here: nothing runs on between turns,
// Pylon's hooks do that; what ReportFindings gives, Pylon doesn't show). The others do what pyl does: Agent and SendMessage
// (pyl agents new --once, wait, message), the crons and RemoteTrigger (pyl hooks), WebFetch (pyl browse), and so on. With
// their skills they were 14,500 characters of every call. They come with the user's asking for a workflow or a skill, and
// when the agent asks for them itself (pyl tools workflow), as no list of words has every way to say it. Taken wide: one
// yes too many costs some tokens until the conversation is shortened, one no too many loses what was asked.
// Glob and Grep aren't here: Claude Code offers them only when they're named as allowed (main.js), else its shell has both.
const RARE = ['Workflow', 'ScheduleWakeup', 'ReportFindings', 'Task', 'Agent', 'SendMessage', 'CronCreate', 'CronDelete', 'CronList', 'RemoteTrigger',
  'PushNotification', 'EnterWorktree', 'ExitWorktree', 'Monitor', 'NotebookEdit', 'SavePlugin', 'McpTaskCheck', 'WebFetch', 'Skill'];
const WORDS = /ultracode|work-?\s?flow|orchestrat|orquest|\bskills?\b|技能|スキル|스킬|habilidad|fähigkeit|deep-?\s?research|dataviz|compétence|competenza|multi-?\s?agent|sub-?agent|fan(ning)?[ -]?(it |them |this )?out|agents? (in parallel|at once)|arbeitsabl|flujos? de trabajo|flux de travail|fluxos? de trabalho|fluss[io] di lavoro|工作流|ワークフロー|워크플로/i;
const SLASH = /(?:^|[\s("“'`])\/(?!(?:compact|clear)\b)[a-z][\w:-]*(?![\w:/-])/i;
// (Naming the command that brings them back isn't asking for them: agents who change Pylon write about it.)
const asks = (text) => { const s = String(text || '').replace(/\bpyl (?:tools workflow|tasks tools)\b/g, ''); return WORDS.test(s) || SLASH.test(s); };
const PUT_AWAY = 'To save tokens, Claude Code\'s tools that pyl has too (subagents, web fetch, schedules), its Workflow and the user\'s Claude skills are put away. Instead of a subagent: `pyl agents new --once`, then `pyl agents wait`. When the user asks for a workflow or a Claude skill, in any words, run `pyl tools workflow` and end your turn: the next one begins by itself, with them.';

const claude = (t) => ({
  env: {
    // Shortened at 200,000 tokens, not at 370,000: every step after that costs half.
    CLAUDE_CODE_AUTO_COMPACT_WINDOW: '200000',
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

module.exports = { other, claude, asks, RARE, PUT_AWAY };

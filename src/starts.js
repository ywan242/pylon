'use strict';
const { HERE } = require('./where');
// The first page of an agent nobody has written to yet: two or three things to begin with, written from what it's for by the user's AI
// (one short request without tools, as a new agent is made).
// Assistant's come with Pylon: on a new Mac no AI has run yet, and what's of use first is setting Pylon up.
const ASSISTANT = { about: `Works for you on ${HERE}, and makes more agents for bigger jobs.`,
  starts: [{ say: 'Start a new project with me', makes: 'project' }, { say: 'Make an agent for something I do often', makes: 'agent' }, { say: 'Connect a website or app I use', makes: 'connection' }] };
const KINDS = ['app', 'note', 'sheet', 'design', 'picture', 'repeats'], MOST = 38; // (one line on a phone; asked for, and a little more is taken: German runs longer)
const RULES = `You write what the user of an app could ask a new agent first. You get its name, what it is for and what it has. Reply with JSON only: a list of three, [{"say": "…", "makes": "…"}].
say: the request as the user would write it to the agent, whole, to be sent as it stands. At most ${MOST} characters, sentence case, no full stop, in the language of what it is for.
makes: what comes of it: ${KINDS.join(', ')} (repeats: something it does every day or week).
Each must be useful by itself, concrete, and about what this agent is for; three different kinds of work. It must be able to finish each with only what it has and the web: never something that needs a file, an account, a figure or a detail the user has not given. Three as good as you can; fewer when fewer are good.`;
const input = (a) => `Name: ${a.name}\nFor: ${a.about}${a.project ? `\nWorks on the project: ${a.project}` : ''}\nConnections: ${(a.conns || []).join(', ') || 'none'}\nFiles: ${(a.files || []).join(', ') || 'none'}`;
function read(out) {
  let l = [];
  try { l = JSON.parse(String(out).slice(String(out).indexOf('['), String(out).lastIndexOf(']') + 1)); } catch (e) { return []; }
  return (Array.isArray(l) ? l : []).map((x) => ({ say: String((x && x.say) || '').replace(/\s+/g, ' ').trim().replace(/\.$/, ''), makes: KINDS.includes(x && x.makes) ? x.makes : 'note' })).filter((x) => x.say && x.say.length <= MOST + 14).slice(0, 3);
}
module.exports = { RULES, input, read, ASSISTANT };

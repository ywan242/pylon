'use strict';
const CALL = require('./voice-call');
const PH = require('./phone');
const SCR = require('./screens');
// Handed in (main.js, give):
//   agents-main: agentTeam agentsLive
//   asks-main: cardsWait asks needsList askShown signWaits inCall
//   ground: taskName sendPages trace wsOfTask isTask param send pushState
//   layout-main: sendVbar paneTab setSideHidden
//   main: conns voice devices workspaces pylon
//   messages-main: answerTask replyTask queueReply stopTask
//   notify-main: needsNow
//   paykey-main: payWaits keyWaits
//   phone-main: phoneMay phoneTask
//   run-main: busyTask answerKey taskRunners
//   screen-main: screenKeep onScreen
//   state-main: tabView
//   tabs-main: openTask closeTab showSource openSettings
//   talk-main: talkOk canTalk talkPhone talkRefused
//   taskview-main: taskPages
//   window-main: bringUp talkKeys
//   workspaces-main: assistant switchWs
let phoneMay, conns, assistant, cardsWait, voice, taskName, busyTask, agentTeam, asks, answerKey, needsList, answerTask,
  replyTask, sendPages, sendVbar, devices, trace, agentsLive, workspaces, wsOfTask, askShown, screenKeep, payWaits, keyWaits,
  signWaits, pylon, taskRunners, queueReply, openTask, bringUp, tabView, isTask, param, onScreen, stopTask, taskPages, paneTab,
  setSideHidden, switchWs, closeTab, needsNow, phoneTask, inCall, send, showSource, openSettings, talkOk, canTalk, talkPhone, talkRefused, talkKeys,
  pushState;
function take(o) {
  ({ phoneMay = phoneMay, conns = conns, assistant = assistant, cardsWait = cardsWait, voice = voice, taskName = taskName,
    busyTask = busyTask, agentTeam = agentTeam, asks = asks, answerKey = answerKey, needsList = needsList,
    answerTask = answerTask, replyTask = replyTask, sendPages = sendPages, sendVbar = sendVbar, devices = devices, trace = trace,
    agentsLive = agentsLive, workspaces = workspaces, wsOfTask = wsOfTask, askShown = askShown, screenKeep = screenKeep,
    payWaits = payWaits, keyWaits = keyWaits, signWaits = signWaits, pylon = pylon, taskRunners = taskRunners,
    queueReply = queueReply, openTask = openTask, bringUp = bringUp, tabView = tabView, isTask = isTask, param = param,
    onScreen = onScreen, stopTask = stopTask, taskPages = taskPages, paneTab = paneTab, setSideHidden = setSideHidden,
    switchWs = switchWs, closeTab = closeTab, needsNow = needsNow, phoneTask = phoneTask, inCall = inCall, send = send,
    showSource = showSource, openSettings = openSettings, talkOk = talkOk, canTalk = canTalk, talkPhone = talkPhone, talkRefused = talkRefused,
    talkKeys = talkKeys, pushState = pushState } = o);
}

// A call: whom it's with, what the others do meanwhile, and answers given by voice (src/voice-call.js decides it all).
let voiceSeen = new Map();
const setVoiceSeen = (v) => { voiceSeen = v; };
// Who the user talks to: one of their agents (its id), which gets what they say, or Pylon ('').
let voiceTo = '', voiceToName = '', voiceSent = {}, voiceHeard = 0;
const voiceToNow = () => voiceTo;
const setVoiceSent = (v) => { voiceSent = v; };
const voiceMay = (id) => { const t = voicePhone ? phoneMay(id) : conns.task(id); return t && !t.hidden && !t.archived ? t : null; };
const voiceTalks = () => voiceMay(voiceTo);
// A call that isn't with an agent is with Assistant; with Pylon itself only where there is none.
const voiceHome = () => { const t = assistant(); return t && voiceMay(t.id) ? t.id : ''; };
const callCards = (id) => { const t = phoneMay(id); return t ? cardsWait(t).filter((c) => c.k !== 'question').sort((a, b) => b.at - a.at) : []; };
let voiceOwn = false; // (they asked for the other agent themself: its conversation opens anyway)
const call = CALL.setUp({
  say: (text, x) => voice.speak(text, x), answer: (name, text) => voice.answer(name, text), note: (text) => voice.note(text),
  idle: () => voice.idle(), until: () => voice.until(), fresh: (at) => voice.fresh(at), whole: () => voice.whole(),
  name: (id) => { const t = conns.task(id); return t ? taskName(t) : ''; }, may: (id) => !!(voiceMay(id) && phoneMay(id)), home: voiceHome,
  busy: (id) => busyTask(id), team: (id) => agentTeam(id).some((x) => !x.archived && (busyTask(x.id) || x.status === 'running')),
  lead: (id) => { const t = conns.task(id), p = t && t.parent && conns.task(t.parent); return !!p && !p.archived; },
  questions: (id) => {
    const t = phoneMay(id);
    return (t ? cardsWait(t) : []).filter((x) => x.k === 'question').sort((a, b) => b.at - a.at).map((c) => ({ id: c.q, ask: voiceWords(c.title), options: c.options.map((x) => ({ label: x.label, desc: voiceWords(x.desc) })), multi: c.multi, live: asks.line(id).some((x) => x.id === c.q && !x.left), made: asks.line(id).some((x) => x.id === c.q && x.left && x.of && x.of === answerKey(t)) ? voiceWords(t.answer) : '' })).sort((a, b) => b.live - a.live);
  },
  cards: (id) => callCards(id).map((c) => {
    const t1 = c.title.replace(/^[A-Z](?=[a-z]+ )/, (x) => x.toLowerCase()), what = { approve: `ask: ${t1}`, pay: `ask: ${t1}`, key: 'need a key from you.', signin: 'need you to sign in.' }[c.k] || 'need you on the page.', w = voiceWords(what);
    return { id: c.q, tap: c.k === 'approve' || c.k === 'pay', line: w.replace(/^(\w+)/, '$1s').replace(/([^.?!])$/, '$1.'), mine: ['approve', 'pay'].includes(c.k) ? `I need your OK. ${voiceWords(c.title).replace(/([^.?!])$/, '$1.')}` : `I ${w.replace(/([^.?!])$/, '$1.')}` };
  }),
  waiting: () => [...new Set(needsList().map((c) => c.task))].filter((id) => voiceMay(id)),
  send: (id, q, a) => { voiceSent = { id, text: a.text || a.picked.join(', '), at: Date.now() }; answerTask({ id, q, choice: 'answer', picked: a.picked, text: a.text }, voicePhone ? 'the phone' : undefined); },
  tell: (id, text) => { const t = voiceMay(id); if (t) replyTask(t, text); },
  picked: (id, q, labels, words) => { const e = { id, q, picked: labels, words: words || '' }; sendPages('picked', e); if (voicePhone) voicePhone.send({ type: 'picked', ...e }); else voiceAt.run(() => sendVbar('voice', { type: 'picked', ...e })); },
  turn: (id) => { voiceTurn(id); if (!voiceOwn && id && voicePhone && voicePhone.talk()) voicePhone.send({ type: 'go', task: { id, name: voiceToName } }); },
  tap: () => (voicePhone ? 'a tap' : 'a click'),
  show: (e) => {
    const c = e.card && callCards(e.card).find((x) => x.q === e.cardQ);
    if (voicePhone) voicePhone.send({ ...e, card: c ? { id: e.card, who: taskName(conns.task(e.card)), card: PH.nearCard(c, devices ? devices.name() : 'the Mac') } : null });
    else voiceAt.run(() => sendVbar('voice', { ...e, card: c ? e.card : '' }));
  },
});
const voiceToLine = (t) => (t ? `The user is talking to the agent ${taskName(t)} now (id ${t.id}): every question and request is for it: pass it on with reply_task and never answer it yourself, however easy it is.` : 'The user is talking to Pylon now, not to one agent.');
const voiceSide = (t) => (t ? `From now on the user talks to their agent ${taskName(t)}, through you. Hand off everything they ask or say, word for word, even small questions you know the answer to: only ${taskName(t)} answers. As you hand off, say nothing: never that it was passed on, sent or approved before the desk reports it, as it may not have been. Wanting another agent, or Pylon, isn't for it: hand that off as a switch.` : 'The user talks to you, Pylon, again.');
function voiceTurn(id) {
  voiceTo = id;
  trace('voice', `talking to ${(voiceMay(id) && taskName(voiceMay(id))) || 'Pylon'}${voicePhone ? ', on a phone' : ''}`);
  if (voiceTalks()) voiceToName = taskName(voiceTalks());
  const t = voiceTalks(), e = { type: 'to', task: t ? { id: t.id, name: taskName(t) } : null };
  if (voicePhone) voicePhone.send(e); else voiceAt.run(() => sendVbar('voice', e));
  voice.note(voiceSide(t)); // (no call yet: it's told as it starts)
}
// An agent by its id or its name, as it was said: { t }, or { why } with the names there are.
function voiceAgent(who) {
  const w = String(who || '').trim(), k = w.toLowerCase(), all = agentsLive().filter((t) => voiceMay(t.id)), nm = (t) => taskName(t).toLowerCase();
  if (voiceMay(w)) return { t: voiceMay(w) };
  const l = [all.filter((t) => nm(t) === k), all.filter((t) => nm(t).split(/\s+/).includes(k)), all.filter((t) => k && nm(t).includes(k))].find((x) => x.length) || [];
  if (l.length === 1) return { t: l[0] };
  return { why: `${l.length ? `${l.length} agents fit “${w}”: ask which` : `No agent called “${w}”. The agents`}: ${(l.length ? l : all).map((t) => `${taskName(t)} in ${workspaces.of(wsOfTask(t)).name} (${t.id})`).join('; ')}.` };
}
// Whether the agent they talked to was archived meanwhile: they talk to Pylon again, and what they said for it goes nowhere else.
function voiceLeft() {
  if (!voiceTo || voiceTalks()) return '';
  const was = voiceToName;
  call.turnTo(voiceHome());
  return `${was} was archived. You’re talking to ${voiceTalks() ? voiceToName : 'Pylon'} now.`;
}
// What the user said for an agent, given to it as if typed at its page, but never past a card that only they may answer:
// words would turn it down. A question is answered with them. instead: they clearly turn it down, or want something else.
function voiceSay(a) {
  const left = voiceLeft(), id = String(a.id || '') || voiceTo, t = voiceMay(id), was = conns.task(id);
  let text = String(a.text || '').trim();
  if (left && (!a.id || !t)) return `${left} Nothing was sent: tell the user so, and don't give it to another.`;
  if (!t) return was ? `${taskName(was)} was archived. Nothing was sent: tell the user so, and don't give it to another.` : id ? 'No such conversation. Nothing was sent.' : 'Nothing was sent: say which one (its id).';
  // An answer to what's open, or a yes or no to what was offered: not for the agent as a message.
  if (text && call.on() && (call.asking() || !voice.meant(text))) { const r = call.words(text, String(a.id || ''), a.choice); if (r !== null) return r; }
  a.id = t.id;
  // "Let it go on" is no answer to a question (unless that's one of its answers): it's read out instead.
  const on = /^\W*(please\s+|just\s+|ok(ay)?\W+|you can\s+)*(continue|carry on|go on|keep (going|working)|proceed|resume|pick up)\b.{0,60}$/i.test(text);
  if ((a.go || on) && voiceAsks(t) && !askShown(t.id).options.some((o) => o.label.toLowerCase() === text.replace(/[.!]+$/, '').toLowerCase())) return `NOT SENT. It waits for the user's answer. ${voiceAsks(t)}`;
  if (!text && a.go) text = 'Continue where you left off.';
  if (!text) return 'Say what to tell it.';
  // The same words twice, said once: the second time they'd answer what it asked since, unheard.
  const now = Date.now(), twice = voiceSent.id === t.id && voiceSent.text === text && voiceHeard < voiceSent.at + 1500;
  if (twice) return `${taskName(t)} has that already. Nothing more was sent: wait for the user to say something new.`;
  // One thing said goes to one agent: not, in other words, to a second one too.
  if (voiceSent.id && voiceSent.id !== t.id && voiceHeard < voiceSent.at + 1500) { const w = (x) => new Set(String(x).toLowerCase().match(/[\p{L}\p{N}]+/gu) || []), p = w(voiceSent.text), n = [...w(text)]; if (n.length > 2 && n.filter((x) => p.has(x)).length >= n.length * 0.7) return `NOT SENT: ${taskName(conns.task(voiceSent.id))} got that already, and it's for one agent only. Write nothing.`; }
  // "Yes" to "Want the rest?" is for the voice, not the agent.
  if (voice && voice.meant(text)) return 'NOT SENT. The user wants the rest of the answer that was being read: use read_on.';
  const sent = () => { voiceSent = { id: t.id, text, at: now }; call.given(t.id); if (voice) voice.past(); };
  const n = taskName(t), fits = (y) => y && y.type === 'question' && (y.options || []).find((x) => x.label.toLowerCase() === text.replace(/[.!]+$/, '').toLowerCase());
  // (At work on something else, an old question isn't on show: only the very words of one of its answers, and more than a yes, are for it.)
  const q = askShown(t.id) || (/\s/.test(text) && asks.line(t.id).find((y) => y.left && fits(y))) || null, o = fits(q);
  // (One left open earlier takes only one of its answers: other words are something new for the agent.)
  if (q && q.type === 'question' && (o || !q.left)) {
    sent();
    answerTask({ id: t.id, q: q.id, choice: 'answer', picked: o ? [o.label] : [], text: o ? '' : text }, voicePhone ? 'the phone' : undefined);
    return `That answered ${n}'s question.`;
  }
  const what = voiceCard(t);
  if (what && !a.instead) {
    const e = { type: 'about', task: { id: t.id, name: n }, open: true };
    setImmediate(() => { if (voicePhone) voicePhone.send(e); else voiceAt.run(() => sendVbar('voice', e)); });
    return `NOT SENT. ${n} waits for ${what}. Only the user can do that, with a tap on its card: saying yes doesn't. Tell them so, and offer to open it (show). Only if they clearly turn it down or want something else instead, send it again with instead: true.`;
  }
  sent();
  screenKeep(t, text);
  replyTask(t, text);
  return what ? `Told ${n}; what it waited for was turned down.` : `Told ${n}.`;
}
// What an agent waits for that only a tap or a sign-in settles ('': nothing).
function voiceCard(t) {
  const q = askShown(t.id);
  if (q && q.type !== 'question' && !q.left) return `the user's approval (“${String(q.ask || q.title || '').slice(0, 200)}”)`;
  if (payWaits.live(t.id)) return 'a payment';
  if (keyWaits.live(t.id)) return 'a key';
  if (signWaits.get(t.id)) return 'a sign-in';
  if (pylon.guideOf(t.id)) return 'something the user does on the page';
  return t.status === 'needs' && !q ? 'the user on its page' : '';
}
// Something new, for Assistant: it never answers, or turns down, what Assistant waits for.
function voiceNew(t, text) {
  if (asks.line(t.id).some((x) => !x.left) || voiceCard(t)) {
    if (!(taskRunners.get(t.id) || {}).busy) return `NOT SENT. ${taskName(t)} waits for the user. Tell them to open it and answer first.`;
    queueReply(t, text, []);
    return `${taskName(t)} gets it after what it waits for now: the user has to answer that first. Tell them so.`;
  }
  screenKeep(t, text);
  call.given(t.id);
  replyTask(t, text);
  return `Given to ${taskName(t)} (${t.id}).`;
}
// A question, read out with its answers: what they say then answers it.
function voiceAsks(t) {
  const q = askShown(t.id);
  return q && q.type === 'question' ? `${taskName(t)} asks: ${voiceWords(q.ask || q.title)} ${(q.options || []).map((o) => o.label).join(', or ')}`.trim() : '';
}
function voiceTalkTo(who) {
  if (/^\W*pylon\W*$/i.test(who) && !agentsLive().some((t) => voiceMay(t.id) && taskName(t).toLowerCase() === 'pylon')) who = '';
  if (!String(who || '').trim()) { call.turnTo(voiceHome()); if (voicePhone) voicePhone.send({ type: 'go', task: null }); return voiceToLine(voiceTalks()); }
  const { t, why } = voiceAgent(who);
  if (!t) return why;
  voiceOwn = true;
  try { call.turnTo(t.id); } finally { voiceOwn = false; }
  if (voicePhone) voicePhone.send({ type: 'go', task: { id: t.id, name: taskName(t) } }); else { openTask(t.id); bringUp(); }
  return voiceToLine(t);
}
// An answer as it's read out: its words without the marks.
function voiceWords(text) {
  return String(text || '').replace(/```[\s\S]*?```/g, ' ').replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/https?:\/\/(?:www\.)?([^\s/?#)>\]]+)(?:[/?#][^\s)>\]]*[^\s)>\].,;:!?])?\/?/g, '$1').replace(/^\s*(?:#+|[-*+]|\d+\.|>)\s+/gm, '').replace(/[*`|]+/g, ' ').replace(/\s*\n+\s*/g, '\n').replace(/([^.!?:;,])\n/g, '$1. ').replace(/\s+/g, ' ').trim();
}
function voiceTasks() {
  if (!voice || voice.state() !== 'live') return;
  for (const t of conns.tasks) {
    const was = voiceSeen.get(t.id);
    voiceSeen.set(t.id, t.status);
    if (t.hidden || was === t.status || !phoneMay(t.id)) continue;
    call.status(t.id, was, t.status, t.status === 'done' ? voiceWords(t.answer) : '');
  }
}
// What only a call has: an answer, a yes or no to an offer, what waits, and what the others did.
const CALL_ACTS = {
  answer: (a) => voiceSay({ id: a.id, text: a.words, choice: a.choice }),
  take: (a) => (a.yes && !call.asking() && voice.meant('yes') ? 'That yes was to “Want the rest?”: use read_on.' : call.take(!!a.yes)),
  waiting: () => call.waiting(),
  others: () => call.news(),
};
// What the user is looking at in Pylon: the page in front, and with a task, the page beside it.
// text: also what those pages say (the desk's on_screen tool); without it, a line for each.
function viewLine(t) {
  if (t.private) return 'a page the user is signing in on, theirs alone';
  const v = tabView(t);
  const k = v.kind;
  const what = k === 'task' ? (v.task ? `the conversation with “${v.title}” (id ${v.task}, ${v.status === 'needs' ? 'waiting for the user' : v.status})` : 'the first page of a workspace with no agent yet')
    : k === 'web' ? `the web page “${v.title}” (${t.url})${v.connName ? ' of the ' + v.connName + ' connection' : ''}`
      : k === 'home' ? `Pylon's ${v.title} page` : `${v.connName && v.connName !== v.title ? v.connName + ': ' : ''}“${v.title}” (a ${k} page in Pylon)`;
  return what + (v.ask ? '; it has a card waiting for the user' : '');
}
// Voice does what the user would with the mouse: these answer the desk's tools of the same names.
const frontTask = () => { const a = tabs && tabs.active; return a && isTask(a) ? conns.task(param(a, 'id')) : null; };
const taskTab = (id) => tabs.all().find((x) => isTask(x) && param(x, 'id') === id && !x.wc.isDestroyed());
const VOICE_ACTS = {
  talk_to: (a) => voiceTalkTo(a.who),
  reply_task: voiceSay,
  // Something new goes to Assistant, as from the phone; without one, it's a task of its own.
  new_task: (a) => {
    const t = assistant(), text = String(a.prompt || '').trim(), c = conns.get(String(a.conn || ''));
    if (!t || !text) return undefined;
    return voiceNew(t, c ? `${text}\n\n(With ${c.name}.)` : text);
  },
  on_screen: () => onScreen(true),
  show: (a) => voiceShow(a.what),
  stop_task: (a) => {
    const task = a.id || voiceTo ? voiceMay(String(a.id || voiceTo)) : frontTask();
    if (!task) return 'No such task, or it was archived. Nothing was done.';
    if (task.status !== 'running' && task.status !== 'needs') return `${taskName(task)} isn't running (${task.status}).`;
    stopTask(task.id);
    return `Stopped ${taskName(task)}.`;
  },
  continue_task: (a) => {
    const task = a.id || voiceTo ? voiceMay(String(a.id || voiceTo)) : frontTask();
    if (!task) return 'No such task, or it was archived. Nothing was done.';
    if (task.status === 'running') return `${taskName(task)} is already running.`;
    return voiceSay({ id: task.id, text: String(a.text || '').trim(), go: true });
  },
  // One of a task's pages, in the panel beside it (the task comes to the front first).
  beside: async (a) => {
    const task = conns.task(String(a.id || '')) || frontTask();
    if (!task) return 'No task in front: say which.';
    const R = taskPages(task), pages = R.pages.concat(R.earlier);
    const w = String(a.page || '').toLowerCase().trim();
    const p = pages.find((x) => [x.name, x.title, x.url, x.conn].some((v) => v && String(v).toLowerCase().includes(w))) || (!w && pages[0]);
    if (!p) return pages.length ? `No page like “${a.page}”. Its pages: ${pages.map((x) => x.name + (x.title ? ' – ' + x.title : '')).join('; ')}.` : `${taskName(task)} has no pages.`;
    const tab = p.tab || await paneTab(task, p.key);
    const go = () => { const t = taskTab(task.id); if (t) t.wc.send('page:pane', { tab, open: true }); };
    if (!frontTask() || frontTask().id !== task.id) { openTask(task.id); setTimeout(go, 900); } else go();
    return `Showing ${p.name}${p.title ? ' – ' + p.title : ''} beside ${taskName(task)}.`;
  },
  panel: (a) => {
    const what = String(a.what || '');
    if (what === 'hide_side' || what === 'show_side') { setSideHidden(what === 'hide_side'); return 'Done.'; }
    const t = tabs.active;
    if (!t || !isTask(t)) return 'No task in front.';
    t.wc.send('page:pane', { act: { hide_beside: 'hide', show_beside: 'show', expand_beside: 'expand', unexpand_beside: 'expand-off' }[what] || 'show' });
    return 'Done.';
  },
  workspace: (a) => {
    const w = String(a.name || '').toLowerCase().trim();
    const ws = workspaces.list().find((x) => x.id === w || x.name.toLowerCase() === w) || workspaces.list().find((x) => x.name.toLowerCase().includes(w));
    if (!ws) return `No workspace like “${a.name}”. There are: ${workspaces.list().map((x) => x.name).join(', ')}.`;
    switchWs(ws.id);
    return `In ${ws.name} now.`;
  },
  close_tab: () => { const t = tabs.active; if (!t) return 'Nothing open.'; const v = tabView(t); closeTab(t.id); return `Closed ${v.title}.`; },
};
// Talking from a phone (src/phone.js): who it is, or null when it's one of the Macs' screens. What's
// asked there reaches the conversations a phone may see, in every workspace, and nothing of the Mac's screen.
let voicePhone = null; // { id, talk() the conversation open on it, send(event) }
const voicePhoneNow = () => voicePhone;
const setVoicePhone = (v) => { voicePhone = v; };
const phoneLine = (t) => `${t.id} · ${taskName(t)} (${(workspaces.get(wsOfTask(t)) || {}).name || ''}) · ${needsNow(t) ? 'needs the user' : t.status}\n    ${PH.lineOf(phoneTask(t.id))}`;
const phoneOnes = () => conns.tasks.filter((t) => phoneMay(t.id));
const phoneOne = (a) => (a.id || voiceTo ? phoneMay(String(a.id || voiceTo)) : phoneMay(voicePhone.talk()));
const SEEN = require('./where').server ? 'computer' : 'Mac';
const NOT_HERE = `That can only be done on ${require('./where').server ? 'a computer' : 'the Mac'}. From the phone: the conversations, what they say, and telling an agent something.`;
const PHONE_ACTS = {
  talk_to: (a) => voiceTalkTo(a.who),
  tasks_status: () => phoneOnes().filter((t) => t.kind === 'agent' || t.status === 'running' || t.status === 'needs' || (t.updated || 0) > Date.now() - 86400000)
    .sort((a, b) => ({ needs: 0, running: 1 }[a.status] ?? 2) - ({ needs: 0, running: 1 }[b.status] ?? 2) || (b.updated || 0) - (a.updated || 0)).slice(0, 25).map(phoneLine).join('\n') || 'No agents yet.',
  find_tasks: (a) => {
    const w = String(a.words || '').toLowerCase().split(/\s+/).filter(Boolean);
    const l = phoneOnes().filter((t) => { const s = [taskName(t), t.prompt, t.answer, t.about].join(' ').toLowerCase(); return w.every((x) => s.includes(x)); }).sort((x, y) => (y.updated || 0) - (x.updated || 0)).slice(0, 12);
    return l.map(phoneLine).join('\n') || 'Nothing found with those words.';
  },
  task_show: (a) => {
    const t = phoneOne(a);
    if (!t) return 'No such conversation.';
    const words = PH.itemsOf(phoneTask(t.id), 60, devices ? devices.name() : 'the Mac').items.filter((x) => x.text && (a.steps || x.t !== 'did')).slice(a.steps ? -40 : -8).map((x) => `${x.t === 'you' ? 'The user: ' : x.t === 'msg' ? `${x.to ? 'To' : 'From'} ${x.who}: ` : ''}${x.text}${x.list && x.list.length ? '\n  ' + x.list.join('\n  ') : ''}`);
    // The newest whole, the ones before it as far as there's room.
    let room = 11000;
    const out = [];
    for (const [i, w] of words.reverse().entries()) { const x = w.slice(0, i ? Math.min(3000, room) : room); if (!x) break; out.unshift(x); room -= x.length; }
    return `${phoneLine(t)}\n\n${out.join('\n\n')}`;
  },
  // Something new goes to Assistant, which does it or hands it to the right agent.
  new_task: (a) => {
    const t = assistant(), text = String(a.prompt || '').trim();
    if (!text) return 'Say what it should do.';
    if (!t || !phoneMay(t.id)) return 'There is no Assistant to give it to. Ask the user which agent should do it, then use reply_task.';
    const r = voiceNew(t, text);
    voicePhone.send({ type: 'about', task: { id: t.id, name: taskName(t) }, sent: !/^NOT/.test(r), open: /^NOT/.test(r) });
    return r;
  },
  reply_task: (a) => {
    const r = voiceSay(a);
    if (/^(Told|That answered)/.test(r)) voicePhone.send({ type: 'about', task: { id: a.id, name: taskName(conns.task(a.id)) }, sent: true });
    return r;
  },
  on_screen: () => { const t = phoneMay(voicePhone.talk()); return t ? `On the user's phone, the conversation ${PHONE_ACTS.task_show({ id: t.id })}` : `On the user's phone, the list of agents:\n${PHONE_ACTS.tasks_status()}`; },
  show: (a) => {
    const { t, why } = voiceAgent(a.what);
    if (!t) return `Only a conversation opens on the phone. ${why} ${NOT_HERE}`;
    voicePhone.send({ type: 'go', task: { id: t.id, name: taskName(t) } });
    return `Showing ${taskName(t)}.`;
  },
  stop_task: (a) => { const t = phoneOne(a); if (!t) return 'No such conversation.'; if (!['running', 'needs'].includes(t.status)) return `${taskName(t)} isn't working.`; stopTask(t.id); return `Stopped ${taskName(t)}.`; },
  continue_task: (a) => { const t = phoneOne(a); if (!t) return 'No such conversation.'; if (t.status === 'running') return `${taskName(t)} is already working.`; return voiceSay({ id: t.id, text: String(a.text || '').trim(), go: true }); },
  beside: () => NOT_HERE, panel: () => NOT_HERE, workspace: () => 'The phone shows every workspace already.', close_tab: () => NOT_HERE, connections: () => NOT_HERE,
};
const voiceActs = () => Object.fromEntries(Object.keys(PHONE_ACTS).concat(Object.keys(CALL_ACTS)).map((k) => [k, (a) => (CALL_ACTS[k] ? voiceAt.run(() => CALL_ACTS[k](a)) : voicePhone ? PHONE_ACTS[k](a) : VOICE_ACTS[k] ? voiceAt.run(() => VOICE_ACTS[k](a)) : undefined)]));
// The phone's side of a call: its offer in and the answer out, as the window's (voice-start); one call at a time, the newest.
async function phoneVoice(who, a) {
  if (a.does === 'ready') return talkPhone(true);
  const mine = voicePhone && voicePhone.id === who.id;
  // Someone speaks there. The answer says whether that call is still Pylon's: not after Pylon reopened.
  if (a.does === 'heard') { const on = !!mine && inCall(); if (on) voiceLast = Date.now(); if (on && a.take) call.take(true, true); if (on && a.me) call.heard(); if (on && a.cue) trace('voice', `the notes on the phone: steady after ${a.cue}`); return on; }
  if (a.does === 'stop') { if (mine) { await voice.stop(); if (voicePhone && voicePhone.id === who.id) voicePhone = null; } return true; }
  await talkOk();
  if (voice.state() !== 'off') { if (!voicePhone) voiceAt.run(() => send('voice-toggle', { stop: true })); await voice.stop('taken'); }
  voicePhone = who; voiceSent = {};
  voiceTurn(phoneMay(a.to) ? a.to : voiceHome());
  call.begin(voiceTo);
  voiceSeen = new Map(conns.tasks.map((x) => [x.id, x.status]));
  voiceView = phoneView1();
  return voice.start(a.sdp, `The user talks from their phone, away from the ${SEEN}. They can't see the ${SEEN}. Give work to an agent with reply_task when one fits what's asked; anything else is new_task.\nTheir agents now:\n${PHONE_ACTS.tasks_status()}\n\n${voiceView}\n${voiceSide(voiceTalks())}`, voiceToLine(voiceTalks()));
}
const phoneView1 = () => { const t = phoneMay(voicePhone.talk()); return t ? `Open on the phone: the conversation with ${taskName(t)} (id ${t.id}).` : 'Open on the phone: the list of agents.'; };
// Voice's show: a connection, a task or one of Pylon's pages to the front, the window too.
function voiceShow(what) {
  let w = String(what || '').trim();
  const k = w.toLowerCase();
  const page = { 'needs you': 'needs', apps: 'allapps', connections: 'allconns' }[k];
  if (!page && !['settings', 'setup', 'set up'].includes(k) && !conns.task(w) && !conns.get(w) && voiceAgent(w).t) w = voiceAgent(w).t.id;
  if (page) showSource(page);
  else if (k === 'settings') openSettings('');
  else if (k === 'setup' || k === 'set up') openSettings('setup');
  else if (conns.task(w)) openTask(w);
  else if (conns.get(w)) showSource(w);
  else return `Nothing called “${w}”: use a connection's id (connections), a task's id, or needs you, apps, connections, settings, setup.`;
  if (win && !win.isDestroyed()) bringUp();
  return `Showing ${conns.task(w) ? 'the task ' + taskName(conns.task(w)) : conns.get(w) ? conns.get(w).name : k}.`;
}
// What voice does, to the window (the mic) and the bar: a tool's task by its name.
let voiceLast = 0, voiceIdle = null, voiceBeat = null;
const setVoiceLast = (v) => { voiceLast = v; };
let voiceAt = SCR.here; // the screen it was started on: what it shows and does is there
const voiceAtNow = () => voiceAt;
const setVoiceAt = (v) => { voiceAt = v; };
// A call the window has just begun (the microphone opens, macOS may ask): on that screen it's on already, so the strip comes and
// the mark goes at the click. state: starting, off, or error with why.
let soonAt = null;
function voiceSoon({ state, message }) {
  const was = soonAt;
  if (state === 'off' && !was) return;
  soonAt = state === 'starting' ? SCR.now() : null;
  sendVbar('voice', { type: 'state', state: state === 'starting' ? state : state === 'error' ? 'error' : 'off', message: String(message || '') });
  pushState();
}
// The Talk mark in t's message box (ui/pages/talkmark.js): only where a call from it would be with t.
const talkMark = (t) => {
  if (t.kind !== 'agent' || !phoneMay(t.id) || !canTalk()) return '';
  return soonAt === SCR.now() || (voice && voice.state() !== 'off' && !voicePhone && voiceAt === SCR.now()) ? 'on' : 'can';
};
function voiceEvent(e) {
  voiceLast = Date.now();
  if (e.type === 'state') { soonAt = null; pushState(); }
  if (e.type === 'state') trace('voice', e.state, e.reason || '', e.message || '', voicePhone ? 'on a phone' : '');
  if (e.type === 'state') talkKeys();
  if (e.type === 'state' && e.why) talkRefused(e.why);
  if (e.type === 'hears') { call.heard(true); return; }
  if (e.type === 'said' && e.role === 'user') { voiceHeard = voiceLast; if (/[\p{L}\p{N}]/u.test(e.text)) call.heard(true); }
  if (e.type === 'busy') call.busy(e.on);
  if (e.type === 'state') {
    clearInterval(voiceBeat); voiceBeat = null;
    if (e.state === 'live') { call.heard(); voiceBeat = setInterval(() => { if (voice.state() === 'live') { try { voiceAt.run(call.tick); } catch (er) { console.error('Voice:', er.message); } } }, 300); } else if (e.state !== 'starting') call.end();
  }
  if (e.type === 'tool') {
    const a = e.args || {};
    const t = a.id ? conns.task(String(a.id)) : null;
    if (t) e.task = { id: t.id, name: taskName(t) };
    else if (e.tool === 'new_task' && assistant()) e.task = { id: assistant().id, name: taskName(assistant()) };
    else if (e.tool === 'new_task') e.task = { id: '', name: 'New: ' + String(a.prompt || '').trim().split('\n')[0].slice(0, 60) };
  }
  if (e.type === 'state' && e.state === 'live' && !voiceIdle) {
    // Quiet for two minutes (nobody spoke, nothing said): voice turns itself off.
    voiceIdle = setInterval(() => { if (voice.state() === 'live' && Date.now() - voiceLast > 120000) voice.stop('idle'); }, 10000);
  }
  if (e.type === 'state' && e.state !== 'live' && e.state !== 'starting' && voiceIdle) { clearInterval(voiceIdle); voiceIdle = null; }
  if (voicePhone) { if (e.type !== 'desk') voicePhone.send({ type: e.type, on: e.on, state: e.state, reason: e.reason, message: e.message, role: e.role, text: e.text, quiet: e.quiet, tool: e.tool, task: e.task }); return; }
  voiceAt.run(() => { send('voice', e); sendVbar('voice', e); });
}
// While voice is on, a change of page is a note for it, so “this” means what's in front.
let voiceView = '', voiceViewTimer = null;
const setVoiceView = (v) => { voiceView = v; };
function voiceScreen() {
  if (!voice || voice.state() !== 'live' || voiceViewTimer) return;
  voiceViewTimer = setTimeout(async () => {
    voiceViewTimer = null;
    const s = voicePhone ? phoneView1() : await voiceAt.run(() => onScreen(false));
    if (s !== voiceView) { voiceView = s; voice.note('The user is now looking at:\n' + s); }
  }, 800);
}

module.exports = { take,
  setVoiceSeen, voiceToNow, setVoiceSent, voiceMay, voiceTalks, voiceHome, call, voiceToLine, voiceSide, voiceTurn, voiceNew,
  voiceTasks, viewLine, frontTask, voicePhoneNow, setVoicePhone, voiceActs, phoneVoice, setVoiceLast, voiceAtNow, setVoiceAt,
  voiceEvent, voiceSoon, talkMark, setVoiceView, voiceScreen };

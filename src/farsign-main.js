'use strict';
// Signing in to an AI where Pylon runs on a server (signin-far.js, docs/SERVER-SIGNIN.md): the phone's card in a conversation that
// waits for it, and its one row in Needs you, there and on the laptop. For the owner only (forPhones in phone-main.js, and Pylon's own
// pages): never a guest's, nor an agent's. What's shown here of it holds no address and no code.
const FAR = require('./signin-far');
const OUT = require('./ai-out');
// Handed in (main.js, give):
//   ai-main: aiTrouble aiKey aiLook agentStatus installed
//   asks-main: outside needsList
//   ground: signIns taskName sendPages file wsOfTask
//   main: devices conns workspaces
let aiTrouble, aiKey, aiLook, agentStatus, installed, outside, signIns, taskName, sendPages, devices, needsList, file, conns, workspaces,
  wsOfTask;
function take(o) {
  ({ aiTrouble = aiTrouble, aiKey = aiKey, aiLook = aiLook, agentStatus = agentStatus, installed = installed, outside = outside,
    signIns = signIns, taskName = taskName, sendPages = sendPages, devices = devices, needsList = needsList, file = file,
    conns = conns, workspaces = workspaces, wsOfTask = wsOfTask } = o);
}

// (Once it's sure, ai-out.js: a network's fault or a slip of the AI's asks nobody for a sign-in.)
const waits = (id) => { const t = FAR.on && FAR.NAMES[id] && aiTrouble.get(id); return t && OUT.sure(t) ? t : null; };
// Who waits for it, as the person knows them: a job hidden under another one is that one's. One that was stopped or put away doesn't.
const shownAs = (t) => { for (let n = 0; t && t.hidden && n < 5; n++) t = t.under && conns.task(t.under); return t && !t.hidden && !t.archived && !t.improve && !t.there ? t : null; };
const whose = (id, t = waits(id)) => (t ? [...new Set([...t.tasks.keys()].map((x) => conns.task(x))
  .filter((x) => x && !x.archived && aiKey(x) === id && (x.status === 'waits' || (x.queue || []).length || (x.status === 'running' && t.probe === x.id))).map(shownAs).filter(Boolean))] : []);
const AIS = Object.keys(FAR.NAMES), rowOf = (id, l) => (l.length ? FAR.needOf(id, l.map(taskName), l[0].id, waits(id).since) : null);
// Needs you, with a row for each AI that someone waits for. On a Mac it's what it always is.
const needsAll = () => {
  const l = needsList();
  if (!FAR.on) return l;
  const out = AIS.map((id) => { const n = rowOf(id, whose(id)); return n ? { q: `ai:${id}`, k: 'open', title: n.title, detail: n.say, go: 'Sign in', ai: id, at: n.at, task: n.id, name: n.name, ws: workspaces.of(wsOfTask(conns.task(n.id))).name } : null; }).filter(Boolean);
  return out.length ? l.concat(out).sort((a, b) => b.at - a.at) : l;
};
// Something about it changed: what shows it is drawn again; and the person is told, once for each time it's out (notify-main.js).
function moved() {
  for (const id of AIS) {
    const t = aiTrouble.get(id), l = whose(id);
    if (l.length) { OUT.emit('tell', Object.assign({ ai: id }, rowOf(id, l))); continue; }
    OUT.emit('over', id);
    if (OUT.resumed && !(t && whose(id, t).length)) OUT.forget(id); // (nobody waits any more: the next time is another)
  }
  sendPages('needs', null);
  if (devices) devices.phones.tell();
}

// Its page's address is there before anyone presses: installed if it's missing, and begun, as soon as a phone shows the card.
const readying = new Set();
async function begin(id) {
  const s = signIns[id], r = await installed(id);
  if (!r.ok) { s.failed(r.message); return; }
  const st = await agentStatus();
  sendPages('status', st);
  if (st[id].auth.signedIn) { aiLook(id); return; }
  const b = r.installing ? { ok: true } : await s.start(true);
  if (!b.ok) s.failed(b.message);
}
function ready(id) {
  const s = signIns[id];
  if (s.busy || readying.has(id) || Date.now() < s.notBefore) return;
  readying.add(id);
  outside(() => begin(id)).catch((e) => s.failed(e.message)).finally(() => { readying.delete(id); devices.phones.tell(); });
}

const farAi = {
  // Once, as Pylon starts: the phones follow what it says, and who waited goes on.
  watch() { if (!FAR.on) return; OUT.keep(file('ai-out.json')); OUT.on('moved', moved); for (const id of AIS) { for (const e of ['open', 'note', 'done', 'again']) signIns[id].on(e, () => { if (devices) devices.phones.tell(); }); signIns[id].on('done', (r) => { if (r.ok) { OUT.signed(aiTrouble.get(id)); aiLook(id); } }); } },
  // Rows for Needs you, one for each AI that someone waits for. may(id): a conversation phones may see.
  needs: (may) => AIS.map((id) => rowOf(id, whose(id).filter((t) => may(t.id)))).filter(Boolean),
  // What a conversation waits for: '' or the AI.
  of: (t) => (FAR.on && t && !t.there && AIS.find((id) => whose(id).some((x) => x.id === t.id))) || '',
  // Its card, for the phone that shows it.
  card: (id) => { ready(id); return signIns[id].card(); },
  // From the card: its page was opened; the code from it. Only while a conversation there waits for that AI.
  opened: (id) => { if (waits(id)) { signIns[id].open(); devices.phones.tell(); } return true; },
  code: (id, code) => { const ok = !!waits(id) && signIns[id].code(code); devices.phones.tell(); return ok; },
};

module.exports = { take, farAi, needsAll, FAR };

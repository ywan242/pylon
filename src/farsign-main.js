'use strict';
// Signing in to an AI from a phone, where Pylon runs on a server (signin-far.js, docs/SERVER-SIGNIN.md): its card in a conversation
// that waits for it, and its row in Needs you. For the owner's phones only (forPhones in phone-main.js): never a guest's, nor an agent's.
const FAR = require('./signin-far');
// Handed in (main.js, give):
//   ai-main: aiTrouble aiKey aiLook agentStatus installed
//   asks-main: outside
//   ground: signIns taskName sendPages
//   main: devices
let aiTrouble, aiKey, aiLook, agentStatus, installed, outside, signIns, taskName, sendPages, devices;
function take(o) {
  ({ aiTrouble = aiTrouble, aiKey = aiKey, aiLook = aiLook, agentStatus = agentStatus, installed = installed, outside = outside,
    signIns = signIns, taskName = taskName, sendPages = sendPages, devices = devices } = o);
}

const waits = (id) => { const t = FAR.on && FAR.NAMES[id] && aiTrouble.get(id); return t && ['signedout', 'missing'].includes(t.kind) ? t : null; };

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
  watch() { if (FAR.on) for (const id of Object.keys(FAR.NAMES)) { for (const e of ['open', 'note', 'done', 'again']) signIns[id].on(e, () => { if (devices) devices.phones.tell(); }); signIns[id].on('done', (r) => { if (r.ok) aiLook(id); }); } },
  // Rows for Needs you, one for each AI that someone waits for. may(id): a conversation phones may see.
  needs: (may) => Object.keys(FAR.NAMES).map((id) => { const t = waits(id), l = t ? [...t.tasks.keys()].map((x) => may(x)).filter((x) => x && aiKey(x) === id) : []; return l.length ? FAR.needOf(id, l.map(taskName), l[0].id, t.since) : null; }).filter(Boolean),
  // What a conversation waits for: '' or the AI.
  of: (t) => { const id = t && !t.there ? aiKey(t) : '', w = waits(id); return w && w.tasks.has(t.id) ? id : ''; },
  // Its card, for the phone that shows it.
  card: (id) => { ready(id); return signIns[id].card(); },
  // From the card: its page was opened; the code from it. Only while a conversation there waits for that AI.
  opened: (id) => { if (waits(id)) { signIns[id].open(); devices.phones.tell(); } return true; },
  code: (id, code) => { const ok = !!waits(id) && signIns[id].code(code); devices.phones.tell(); return ok; },
};

module.exports = { take, farAi, FAR };

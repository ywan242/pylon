'use strict';
// The page out of sight that holds a Mac's direct connections (src/direct.js says what, by number): only a browser's page has them.
const peers = new Map(), B = window.direct;
B.on(async ({ id, does, d, ask }) => {
  if (does === 'new') {
    const say = (what) => (x) => B.say({ id, what, d: x });
    peers.set(id, new DIRECT.Direct({ stun: d.stun, nets: d.nets, open: say('open'), note: say('note'), moved: say('moved'), over: (why) => { peers.delete(id); B.say({ id, what: 'over', d: why }); } }));
    return;
  }
  const p = peers.get(id);
  if (does === 'end') { if (p) p.end(); return; }
  try {
    if (!p) throw new Error('Not connected');
    const r = await p[{ offer: 'offer', answer: 'answer', take: 'take', send: 'send' }[does]](d);
    B.say({ id, ask, d: r });
  } catch (e) { B.say({ id, ask, err: String(e && e.message) }); }
});
B.say({ what: 'ready' });

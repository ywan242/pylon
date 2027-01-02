'use strict';
// What's written on the phone while its Mac isn't there waits on the relay too (src/mailbox.js), so it's done when the Mac is
// back, also when this page is closed by then. It stays here as well (S.out, pump in app.js) until the Mac says it has it.
const { Waiting } = require('../src/mailbox.js');

// o: { S, save(m) (kept here with what's new of it), rand, over() (that Mac disconnected this phone while it was away) }
// One in S.out: { mid, id, text, files, q, picked, own, at, and box, why, no: as a row of src/visit.js }
function waits(o) {
  const { S } = o;
  let w = null;
  return { soon: () => w && w.soon(), lost: () => w && w.lost(), open: () => w && w.open(), undo: (m) => w.undo(m),
    begin(dev) {
      if (w) w.end();
      w = new Waiting({ dev, up: () => S.up, room: () => S.link && S.link.room, all: () => S.out.filter((m) => !m.gone && !m.why),
        size: (m) => m.files.reduce((n, f) => n + f.data.byteLength, m.text.length),
        mark: (m, patch) => { Object.assign(m, patch); if (S.out.includes(m)) o.save(m); },
        pack: async (m) => {
          const files = m.files.map((f) => ({ f: o.rand(6), name: f.name, type: f.type, b: Buffer.from(f.data) }));
          return { fn: 'say', a: { id: m.id, text: m.text, q: m.q, files: files.map((x) => x.f), ...(m.own ? { picked: m.picked, own: true } : {}) }, files };
        } });
      w.soon();
    },
    // Its place on the relay is gone: disconnected there, or only lost by the relay (then it's made anew by that Mac).
    gone() { const x = w; if (x) x.mail.over().then((yes) => { if (yes && w === x) o.over(); }, () => {}); },
    end() { if (w) w.end(); w = null; },
    now() { if (w && !S.up) { w.from = 0; w.go(); } } }; // (the page goes: it may not get another moment)
}
module.exports = { waits };

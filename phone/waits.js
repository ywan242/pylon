'use strict';
// What's written on the phone while its Mac isn't there waits on the relay too (src/mailbox.js), so it's done when the Mac is
// back, also when this page is closed by then. It stays here as well (S.out, pump in app.js) until the Mac says it has it.
const { MailOut, fits, AFTER_MS } = require('../src/mailbox.js');

// o: { S, save(m) (kept here with what's new of it), rand }
function waits(o) {
  const { S } = o;
  let mail = null, timer = 0, busy = false, none = false, from = Date.now();
  const size = (m) => m.files.reduce((n, f) => n + f.data.byteLength, m.text.length), all = () => S.out.filter((m) => !m.gone);
  async function go() {
    if (busy || none || !mail) return;
    busy = true;
    const to = mail;
    try {
      // In the order written: past one that doesn't fit, none goes.
      for (let m; !S.up && mail === to && (m = all().find((x) => x.box !== 'in'));) {
        if (!fits(all().filter((x) => x.box === 'in').map((x) => ({ size: size(x), at: x.boxAt })), size(m))) { m.box = 'full'; o.save(m); return; }
        const files = m.files.map((f) => ({ f: o.rand(6), name: f.name, type: f.type, b: Buffer.from(f.data) }));
        await to.put({ mid: m.mid, fn: 'say', a: { id: m.id, text: m.text, q: m.q, files: files.map((x) => x.f), ...(m.own ? { picked: m.picked, own: true } : {}) }, files });
        m.box = 'in'; m.boxAt = Date.now();
        if (all().includes(m)) o.save(m);
        if (mail === to && S.link) S.link.room.post({ t: 'mail' }).catch(() => {}); // (it may be there after all)
      }
    } catch (e) { if (e.code === 410) none = true; else later(15000); } finally { busy = false; }
  }
  const later = (ms) => { clearTimeout(timer); timer = setTimeout(go, ms); };
  const soon = () => { if (!S.up) later(Math.max(0, from + AFTER_MS - Date.now())); };
  return { soon,
    begin(dev) { mail = new MailOut(dev); none = false; from = Date.now(); soon(); },
    open() { none = false; clearTimeout(timer); },
    lost() { from = Date.now(); soon(); },
    now() { if (!S.up && all().some((m) => m.box !== 'in')) { clearTimeout(timer); go(); } } }; // (the page goes: it may not get another moment)
}
module.exports = { waits };

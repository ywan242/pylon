'use strict';
// What was last seen stays on the phone: the list, and the conversations opened last, to read while the Mac is off. Text only:
// pictures, cards, sign-ins, commands that wait and what was typed on a card aren't kept. Gone when the phone is disconnected,
// and one that left the list (it isn't shared any more, it's archived) with the next list.
//
// So much, as a browser gives a page little room before it asks or empties it, and it's the latest that's read on the way:
const TALKS = 30, ITEMS = 60, LETTERS = 200000;
const TALK = ['id', 'name', 'error', 'took', 'turn', 'said', 'cut', 'queue', 'news', 'paused'];

// A database of its own: a phone page from before this one opens the other as it was.
// id: the Pylon's (phone/pylons.js); '': the Mac that was scanned.
function kept(id) {
  let DB = null;
  const open = () => DB || (DB = new Promise((yes) => { try { const r = indexedDB.open(id ? `pylon-kept-${id}` : 'pylon-kept', 1); r.onupgradeneeded = () => r.result.createObjectStore('kept', { keyPath: 'id' }); r.onsuccess = () => yes(r.result); r.onerror = () => yes(null); } catch (e) { yes(null); } }));
  const db = async (how, fn) => { const d = await open(); if (!d) return undefined; return new Promise((yes) => { try { const t = d.transaction('kept', how), x = fn(t.objectStore('kept')); t.oncomplete = () => yes(x && x.result); t.onerror = t.onabort = () => yes(undefined); } catch (e) { yes(undefined); } }); };
  const late = new Map(); // what came, kept a moment later: an agent at work changes its conversation all the time
  let timer = 0, rows = null, over = false;
  const homeIn = (d) => ({ mac: d.mac, needs: [], groups: d.groups });
  function talkIn(t) {
    const o = { queue: [], cards: [], runs: [], status: t.status === 'failed' || t.status === 'stopped' ? t.status : 'done', working: false, card: null, site: null, first: null, now: null, stops: false };
    for (const k of TALK) if (t[k] !== undefined) o[k] = t[k];
    let n = 0;
    const l = t.items.filter((x) => x.t !== 'need').slice(-ITEMS), from = l.findLastIndex((x) => (n += (x.text || '').length) > LETTERS);
    o.items = (from < 0 ? l : l.slice(from + 1)).map((x) => (x.on ? Object.assign({}, x, { on: typeof x.on === 'string' ? x.on : undefined }) : x));
    return o;
  }
  async function flush() {
    clearTimeout(timer); timer = 0;
    const l = [...late.values()]; late.clear();
    if (over || !l.length) return;
    await db('readwrite', (s) => { for (const x of l) s.put(x); return null; });
    await tidy();
  }
  // Those that left the list go, and the ones opened longest ago.
  async function tidy() {
    const all = (await db('readonly', (s) => s.getAll())) || [], talks = all.filter((x) => x.id !== 'home').sort((a, b) => b.at - a.at);
    const off = talks.filter((x, i) => i >= TALKS || (rows && x.listed && !rows.has(x.id)));
    if (off.length) await db('readwrite', (s) => { for (const x of off) s.delete(x.id); return null; });
  }
  const put = (x) => { if (over) return; late.set(x.id, x); if (!timer) timer = setTimeout(flush, 2000); };
  return {
    home(d) { rows = new Set(d.groups.flatMap((g) => g.rows.map((r) => r.id))); put({ id: 'home', at: Date.now(), d: homeIn(d) }); },
    talk(t) { put({ id: t.id, at: Date.now(), listed: !!rows && rows.has(t.id), d: talkIn(t) }); },
    flush,
    // → as the Mac sent it, with stale; null: not kept
    async get(id) { const x = late.get(id) || await db('readonly', (s) => s.get(id)); return x && !over ? Object.assign({}, x.d, { stale: true, at: x.at }) : null; },
    async drop(id) { late.delete(id); await db('readwrite', (s) => s.delete(id)); },
    begin() { over = false; },
    async clear() { over = true; rows = null; clearTimeout(timer); timer = 0; late.clear(); await db('readwrite', (s) => s.clear()); },
  };
}
module.exports = { kept };

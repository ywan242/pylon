'use strict';
// What's written to an agent and not sent yet, with its files (staged: attach-main.js attachPut), by conversation: Pylon may
// restart at any time (an update, a restart of the Mac), and the box has it again.
const { app } = require('electron');
const KEEP = require('./keep');

function open(file) {
  const all = new Map(Object.entries(KEEP.readJson(file, {}) || {}));
  let soon = null;
  const save = () => { clearTimeout(soon); soon = null; try { KEEP.write(file, JSON.stringify(Object.fromEntries(all)), { mode: 0o600 }); } catch (e) { console.error('Drafts:', e.message); } };
  app.on('will-quit', () => { if (soon) save(); });
  return {
    of: (id) => all.get(id) || null,
    keep(id, text, files) {
      if (text || files.length) all.set(id, { text, files, at: Date.now() }); else if (!all.delete(id)) return true;
      if (!soon) soon = setTimeout(save, 1000);
      return true;
    },
    // It was sent: what was written since stays. (The page that sent it may be gone.) → whether that changed anything
    sent(id, text, files) {
      const d = all.get(id);
      if (!d || !(d.text === text || (text && d.text.startsWith(text + '\n')) || (!text && files.length)) || files.some((f) => !d.files.includes(f))) return false;
      return this.keep(id, d.text.slice(text.length).replace(/^\n/, ''), d.files.filter((f) => !files.includes(f)));
    },
  };
}

module.exports = { open };

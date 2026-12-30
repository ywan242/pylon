'use strict';
// A notification of macOS's, and in Pylon's log (pyl pylon log --grep notification) whether macOS took it: one from
// an app that isn't allowed to notify is lost without a word. Never what it says.
const { Notification } = require('electron');
let trace = () => {};
function notify(o) {
  const n = new Notification(o);
  n.on('show', () => trace('notification', 'shown'));
  n.on('failed', (e, why) => trace('notification', 'failed:', String(why || 'macOS didn’t say why')));
  return n;
}
module.exports = { notify, logTo: (fn) => { trace = fn; } };

'use strict';
// What this Pylon is called, wherever it's named: on devices, in links, at the user's account. A Mac has a name of its own
// (link.js). A machine rented for it is called after its address, so there it's the name it was ordered under: root's daemon has
// it from Cloud and leaves it in /opt/pylon/cloud.json (server/daemon/main.js). The user can't name a Pylon itself yet: a name
// they give goes before both, here.
const fs = require('fs');
const path = require('path');
const LINK = require('./link');
const { shownName } = require('./cloud-words');

const ROOT = process.platform === 'linux' ? process.env.PYLON_SERVER || '' : '';
// Looked for until it's there: Pylon may be up before the machine has heard from Cloud. '': none (a server of one's own, or one
// that joined before its name was kept).
let ordered = '';
function orderedName() {
  if (!ordered && ROOT) try { const { name } = JSON.parse(fs.readFileSync(path.join(ROOT, 'cloud.json'), 'utf8')); if (typeof name === 'string') ordered = shownName(name).toWellFormed(); } catch (e) { /* not there */ }
  return ordered;
}
const deviceName = () => orderedName() || LINK.deviceName();

module.exports = { deviceName, orderedName };

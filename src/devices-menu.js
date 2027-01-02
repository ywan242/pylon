'use strict';
// What the menu at the foot of the left panel says: this Mac, the user's other Macs, and their Pylon in the cloud as one more
// (docs/DEVICES.md; drawn in the design "Pylon Cloud", 1.1 and 1.6). Only what's in it: devices.js shows it and does what's picked.
const SAY = { setup: ', being set up', paused: ', paused', offline: ', offline', down: ', down', back: ', can come back' };

// shown: the one on screen ('': this Mac); homes: those connected; cloud: what cloud-page.js's side() gives; up(h), needs(h): of a home.
// online: this Mac has internet. One in the cloud that can't be reached is down, a Mac is offline.
// → [{ label, on: it's shown, home: to show it, page: its number, to open its page ('': where one is ordered), line }]
function menuRows({ shown, homes, cloud, up, needs, online = true }) {
  const of = (h) => cloud.list.find((x) => x.home === h.id || (x.id && x.id === h.cloud));
  const row = (name, h, x) => {
    const on = !!h && h.id === shown, state = x ? x.state : '', wait = (x && x.needs) || (h && !on && needs(h));
    const label = `${name}${SAY[state] || (on && !up(h) ? SAY[h.cloud && online ? 'down' : 'offline'] : '') || (wait ? ', needs you' : '')}`;
    // (One that can't be worked in now opens its page. One that's down may be there again by the time it's picked.)
    return { label, on, ...(h && (!state || state === 'down') ? { home: h.id } : { page: x.id }) };
  };
  const macs = homes.filter((h) => !h.cloud), clouds = homes.filter((h) => h.cloud), loose = cloud.list.filter((x) => !clouds.some((h) => of(h) === x));
  return [{ label: 'This Mac', on: !shown, home: '' }, ...macs.map((h) => row(h.name, h)), ...clouds.map((h) => row((of(h) || h).name, h, of(h))), ...loose.map((x) => row(x.name, null, x)),
    { line: true }, ...(cloud.offer && !cloud.list.length && !clouds.length ? [{ label: 'Run Pylon in the cloud…', page: '' }] : [])];
}
module.exports = { menuRows };

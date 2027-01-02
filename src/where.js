'use strict';
// What Pylon runs on, as the user reads it: a Mac of theirs, or a server (docs/SERVER.md), where there's no Finder,
// Dock or Downloads folder to look in. A page learns it with ui.js, which it gets from the Pylon it shows: so it's
// right too on a Mac or a phone that looks at a server's.
const server = process.platform === 'linux';
const HERE = server ? 'your server' : 'this Mac', YOURS = server ? 'your server' : 'your Mac';
const uiJs = (js) => (server ? Buffer.concat([Buffer.from('window.ON_SERVER = true;\n'), js]) : js);

module.exports = { server, HERE, YOURS, uiJs };

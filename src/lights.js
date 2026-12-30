'use strict';
// Where the window's red, yellow and green sit: their middle at 26, the middle of the 52px bars beside them. They're 14 high from
// macOS 26 (Darwin 25) on, 12 before.
const LIGHTS = { x: 20, y: parseInt(require('os').release(), 10) >= 25 ? 19 : 20 };
module.exports = { LIGHTS };

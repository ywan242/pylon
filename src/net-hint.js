'use strict';
// Node's fetch marks each connection with how it may be carried (setTypeOfService), only a hint. When the other side has just
// dropped it, that throws outside the fetch, past every catch: Pylon would show an error window, a server would stop. Here the
// hint is left out then, and the fetch fails as any other does. (Node 24, undici 7.29; needed until they catch it themselves.)
const { Socket } = require('net');
const set = Socket.prototype.setTypeOfService;
if (set) Socket.prototype.setTypeOfService = function setTypeOfService(...a) { try { return set.apply(this, a); } catch (e) { if (e.syscall !== 'setTypeOfService') throw e; return this; } };

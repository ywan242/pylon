import { Buffer as B } from 'buffer';
// (The polyfill has no base64url: the form link.js writes everything in.)
const str = B.prototype.toString, from = B.from;
B.prototype.toString = function (enc, ...a) { return enc === 'base64url' ? str.call(this, 'base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '') : str.call(this, enc, ...a); };
B.from = (x, enc, ...a) => (enc === 'base64url' ? from(String(x).replace(/-/g, '+').replace(/_/g, '/'), 'base64') : from(x, enc, ...a));
export const Buffer = B;
export const setImmediate = (f) => { const c = new MessageChannel(); c.port1.onmessage = () => { c.port1.close(); f(); }; c.port2.postMessage(0); return 1; };

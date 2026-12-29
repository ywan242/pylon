'use strict';
// Runs in a window a page opens (a sign-in's “Continue with Google”), in a world of its own that the page can't reach: only
// the passkey help for its first page, before that page's scripts run. As in page-preload.js, which says why.
const { ipcRenderer, webFrame } = require('electron');
if (/^https?:$/.test(location.protocol) && history.length <= 1 && window.PublicKeyCredential) {
  const help = ipcRenderer.sendSync('passkey-help');
  if (help) webFrame.executeJavaScript(help).catch(() => {});
}

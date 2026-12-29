'use strict';
// What Pylon's pages say the browser is (the User-Agent). To sites: Chrome with the version it's built on, as
// some turn away a name they don't know. To Google's sign-in: Electron, which is what it is. Google refuses
// one that says it's plain Chrome and isn't ("This browser or app may not be secure"), and takes this.
const bare = (ua) => String(ua || '').replace(/ (Browser|Pylon)\/\S+/gi, ''); // without the app's own name
const toSites = (ua) => bare(ua).replace(/ Electron\/\S+/g, '');
const GOOGLE = ['https://accounts.google.com/*', 'https://accounts.youtube.com/*'];
// Only the header of what's asked of those two: the page's own navigator.userAgent stays.
// (A session keeps one onBeforeSendHeaders listener: another need for it goes in here.)
function tellGoogle(ses, ua) {
  ses.webRequest.onBeforeSendHeaders({ urls: GOOGLE }, (d, cb) => {
    const h = d.requestHeaders, k = Object.keys(h).find((x) => x.toLowerCase() === 'user-agent') || 'User-Agent';
    cb({ requestHeaders: Object.assign(h, { [k]: ua }) });
  });
}
module.exports = { bare, toSites, tellGoogle };

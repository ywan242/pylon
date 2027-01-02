'use strict';
// Scrub the whole line before clipping it. A redirect can itself contain another URL.
const ADDRESS = /(?:[a-z][a-z0-9+.-]{0,31}:)?(?:\\?\/){2}[^\s"<>]+/gi;
const PRIVATE = /^(?:sign-in|magiclink|resetpassword|confirm(?:ation)?|verify|verification|activate|activation|reset|recover|recovery|magic|invite|invitation|join|handoff|callback|token|auth|login|signin|sso|oauth2?|password|unsubscribe)(?:[-_.].*)?$/i;
function logUrls(text) {
  return text.replace(ADDRESS, (raw) => {
    const url = raw.replace(/\\\//g, '/').split(/[?#]/, 1)[0];
    const [, scheme, authority, path] = /^((?:[^/]+:)?\/\/)([^/]*)(.*)$/.exec(url);
    let safe = scheme + authority.slice(authority.lastIndexOf('@') + 1);
    let hide = false;
    for (const part of path.split('/').slice(1)) {
      if (!part) { safe += '/'; continue; }
      // Codes also occur without a route name (short links, signed downloads).
      if (hide || /%|;|=|[a-z0-9_-]{24,}/i.test(part)) return safe + '/…';
      safe += '/' + part;
      hide = PRIVATE.test(part);
    }
    return safe;
  });
}

module.exports = { logUrls };

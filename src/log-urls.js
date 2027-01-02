'use strict';
// Scrub the whole line before clipping it. A redirect can itself contain another URL.
const ADDRESS = /(?:[a-z][a-z0-9+.-]{0,31}:)?\/\/[^\s"<>]+/gi;
const PRIVATE = /^(?:c|s|accept|session|code|cb|sign-in|magiclink|resetpassword|confirm(?:ation|email)?|verify|verification|activate|activation|reset|recover|recovery|magic|invite|invitation|join|handoff|callback|token|auth|login|signin|sso|oauth2?|password|unsubscribe)(?:[-_.].*)?$/i;
function logUrls(text) {
  return text.replace(/\\+(?:u002f|\/)/gi, '/').replace(/\\+u003f/gi, '?')
    .replace(/(?:%3a)?%2f%2f[^\s"<>]+/gi, '(encoded address)')
    .replace(ADDRESS, (raw) => {
      const url = raw.split(/[?#]/, 1)[0];
      if (/^file:/i.test(url)) return url;
      const [, scheme, authority, path] = /^((?:[^/]+:)?\/\/)([^/]*)(.*)$/.exec(url);
      let safe = scheme + authority.slice(authority.lastIndexOf('@') + 1);
      let hide = PRIVATE.test(authority);
      for (const part of path.split('/').slice(1)) {
        if (!part) { safe += '/'; continue; }
        // Codes also occur without a route name (short links, signed downloads).
        if (hide || /%|;|=|[a-z0-9_-]{24,}/i.test(part)) return safe + '/…';
        safe += '/' + part;
        hide = PRIVATE.test(part);
      }
      return safe;
    })
    // Host without a scheme, or a request line like GET /callback?code=...
    .replace(/(^|[\s"'(=])((?:localhost|[\w.-]+\.[a-z]{2,})(?::\d+)?|\/)([^\s"<>?#]*)[?#][^\s"<>]*/gim, '$1$2$3');
}

module.exports = { logUrls };

'use strict';
// Keep known diagnostics, never guess whether an arbitrary code is a sign-in code.
const ERRORS = new Set([...Object.keys(require('os').constants.errno), 'rate_limit_exceeded']);
// A redirect can itself contain another URL.
const ADDRESS = /(?:(?:[a-z][a-z0-9+.-]{0,31}:)?\/\/|(?<![^\s"'(=])(?=(?:localhost|[\w.-]{1,253}\.[a-z]{2,24})(?::\d+)?[/?#]))[^\s"<>]+/gi;
const PRIVATE = /^(?:c|s|accept|session|code|cb|sign-in|magiclink|resetpassword|confirm(?:ation|email)?|verify|verification|activate|activation|reset|recover|recovery|magic|invite|invitation|join|handoff|callback|token|auth|login|signin|sso|oauth2?|password|unsubscribe)(?:[-_.].*)?$/i;
function logUrls(text) {
  return text.replace(/(?<!\\)\\+(?:u002f|\/)/gi, '/').replace(/(?<!\\)\\+u003f/gi, '?')
    .replace(/(?:%(?:25)?3a)?%(?:25)?2f%(?:25)?2f[^\s"<>]+/gi, '(encoded address)')
    .replace(ADDRESS, (raw) => {
      const url = raw.split(/[?#]/, 1)[0];
      if (/^file:/i.test(url)) return url;
      const [, scheme = '', authority, path] = /^((?:[^/]+:)?\/\/)?([^/]*)(.*)$/.exec(url);
      let safe = scheme + authority.slice(authority.lastIndexOf('@') + 1);
      let hide = PRIVATE.test(authority);
      for (const part of path.split('/').slice(1)) {
        if (!part) { safe += '/'; continue; }
        // Codes also occur without a route name (short links, signed downloads).
        if (hide || /%|;|=|[a-z0-9_-]{24,}/i.test(part) ||
            (part.length >= 6 && /[A-Z]/.test(part) && /[a-z]/.test(part) && /\d/.test(part))) return safe + '/…';
        safe += '/' + part;
        hide = PRIVATE.test(part);
      }
      return safe;
    })
    // Request lines like GET /callback?code=...
    .replace(/(^|[\s"'(=])(\/[^\s"<>?#]*)[?#][^\s"<>]*/gim, '$1$2')
    .replace(/("code"\s*:\s*")([^"\n]*)/gi, (all, start, value) => ERRORS.has(value) ? all : start + '(hidden)')
    // Relative callbacks, IPs, custom schemes and encoded query strings.
    .replace(/(?:[?&#]|%(?:25)?(?:3f|26|23))[\w.%~-]+(?:=|%(?:25)?3d)[^\s"<>]*/gi, '');
}

module.exports = { logUrls };

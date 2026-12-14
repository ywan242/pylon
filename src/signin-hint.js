'use strict';
// While a command waits for the user to sign in, the page itself says what to do: a banner at the
// bottom ("Enter your password · Claude Code is waiting") and a glowing
// outline around the field to fill in, or the button to press. It runs in Pylon's isolated
// world, in a closed shadow root that takes no clicks, so it never gets in the page's way. Each
// call refreshes it (a sign-in is several pages, and each new page needs it drawn again);
// hide() removes it.

function hint() {
  // Runs in the page (isolated world). `o` is { site, who }.
  return function (o) {
    const shown = (el) => {
      if (!el || !el.isConnected) return false;
      const r = el.getBoundingClientRect();
      if (r.width < 4 || r.height < 4) return false;
      const s = getComputedStyle(el);
      return s.visibility !== 'hidden' && s.display !== 'none' && Number(s.opacity) > 0.05;
    };
    const empty = (el) => !el.value;
    // What to do now, and where: the first field still to fill, in the order a sign-in asks.
    function target() {
      const fields = Array.from(document.querySelectorAll('input, select, textarea')).filter((el) => shown(el) && !el.disabled && !['hidden', 'submit', 'button', 'checkbox', 'radio', 'image', 'reset'].includes((el.type || '').toLowerCase()));
      const ac = (el) => (el.getAttribute('autocomplete') || '').toLowerCase();
      const words = (el) => `${el.name} ${el.id} ${el.getAttribute('aria-label') || ''} ${el.placeholder || ''} ${(el.labels && el.labels[0] && el.labels[0].innerText) || ''}`.toLowerCase();
      const pick = (test, say) => { const el = fields.find((f) => test(f) && empty(f)); return el ? { el, say } : null; };
      const found = pick((f) => ac(f) === 'one-time-code' || /\b(otp|one.?time|verification|mfa|2fa|totp|security code|auth.?code)\b/.test(words(f)), 'Enter the verification code')
        || pick((f) => /\b(account id|alias)\b/.test(words(f)), 'Enter your account ID')
        || pick((f) => f.type === 'email' || ac(f) === 'email' || (/\be.?mail\b/.test(words(f)) && !/\buser.?name\b/.test(words(f))), 'Enter your email')
        || pick((f) => ac(f) === 'username' || /\b(user.?name|user id)\b/.test(words(f)), 'Enter your username')
        || pick((f) => /\b(login|account)\b/.test(words(f)), 'Enter your email or username')
        || pick((f) => f.type === 'password' || ac(f) === 'current-password', 'Enter your password');
      if (found) return found;
      // An account chooser (Google's, Shopify's): nothing to type, an account to pick.
      const head = Array.from(document.querySelectorAll('h1, h2, [role=heading]')).filter(shown).map((e) => e.innerText).join(' ');
      if (/\/(select|accountchooser|choose[-_]?account|account[-_]?select)\b/i.test(location.pathname) || /\b(choose|pick|select) (an|your|a) account\b/i.test(head)) return { el: null, say: 'Pick your account' };
      // Nothing to type: the button that goes on, if there's one clear one.
      const btn = Array.from(document.querySelectorAll('button, input[type=submit], [role=button], a')).filter(shown)
        .find((b) => /^\s*(sign ?in|log ?in|next|continue|verify|submit)\s*$/i.test(b.innerText || b.value || ''));
      if (btn) return { el: btn, say: `Press “${(btn.innerText || btn.value).trim()}”` };
      return { el: null, say: 'Sign in on this page' };
    }

    let h = window.__pylHint;
    if (!h) {
      const host = document.createElement('pyl-signin-hint');
      host.style.cssText = 'all:initial;position:fixed;inset:0;z-index:2147483647;pointer-events:none;';
      const root = host.attachShadow({ mode: 'closed' });
      root.innerHTML = `<style>
        .bar{position:fixed;bottom:18px;left:50%;transform:translateX(-50%);max-width:calc(100vw - 32px);display:flex;align-items:center;gap:8px;white-space:nowrap;
          padding:8px 14px 8px 12px;border-radius:999px;background:rgba(22,24,29,.94);color:#F4F4F5;font:500 13px/1.3 -apple-system,system-ui,sans-serif;
          box-shadow:0 6px 24px rgba(0,0,0,.22),0 0 0 .5px rgba(255,255,255,.08) inset;animation:in .25s ease-out}
        .bar>span:last-child{overflow:hidden;text-overflow:ellipsis}
        .dot{flex:none;width:8px;height:8px;border-radius:50%;background:#FF6B3D;box-shadow:0 0 0 0 rgba(255,107,61,.7);animation:pulse 1.6s infinite}
        .what{font-weight:600}.who{color:#A1A1AA}
        .ring{position:fixed;border-radius:10px;border:2px solid #FF6B3D;box-shadow:0 0 0 4px rgba(255,107,61,.22),0 0 24px rgba(255,107,61,.45);
          animation:glow 1.6s ease-in-out infinite;transition:all .15s ease-out}
        .tag{position:fixed;padding:4px 10px;border-radius:999px;background:#FF6B3D;color:#fff;font:600 12px/1.3 -apple-system,system-ui,sans-serif;
          white-space:nowrap;box-shadow:0 4px 14px rgba(255,107,61,.35)}
        @keyframes pulse{70%{box-shadow:0 0 0 8px rgba(255,107,61,0)}100%{box-shadow:0 0 0 0 rgba(255,107,61,0)}}
        @keyframes glow{50%{box-shadow:0 0 0 6px rgba(255,107,61,.12),0 0 32px rgba(255,107,61,.6)}}
        @keyframes in{from{opacity:0;transform:translate(-50%,8px)}}
        @media (prefers-reduced-motion:reduce){.dot,.ring,.bar{animation:none}}
      </style><div class="bar"><span class="dot"></span><span><span class="what"></span><span class="who"></span></span></div><div class="ring" hidden></div><div class="tag" hidden></div>`;
      document.documentElement.appendChild(host);
      h = window.__pylHint = { host, root, el: null, say: '', timer: 0 };
      // Follow the field as the page scrolls, resizes or redraws.
      const place = () => {
        const ring = root.querySelector('.ring'), tag = root.querySelector('.tag');
        if (!h.el || !shown(h.el)) { ring.hidden = true; tag.hidden = true; return; }
        const r = h.el.getBoundingClientRect(), pad = 6;
        Object.assign(ring.style, { left: `${r.left - pad}px`, top: `${r.top - pad}px`, width: `${r.width + pad * 2}px`, height: `${r.height + pad * 2}px` });
        ring.hidden = false;
        tag.textContent = h.say;
        tag.hidden = false;
        // On the outline's top-right corner, where it hides least of the page (labels sit on the left).
        const tw = tag.offsetWidth || 160, th = tag.offsetHeight || 22;
        const left = Math.max(8, Math.min(innerWidth - tw - 8, r.right + pad - tw - 10));
        const top = r.top - pad - th / 2 > 8 ? r.top - pad - th / 2 : r.bottom + pad - th / 2;
        Object.assign(tag.style, { left: `${left}px`, top: `${top}px` });
      };
      h.timer = setInterval(place, 200);
      h.place = place;
    }
    if (!h.host.isConnected) document.documentElement.appendChild(h.host);
    const t = target();
    h.el = t.el;
    h.say = t.say;
    h.root.querySelector('.what').textContent = t.say;
    h.root.querySelector('.who').textContent = `  ·  ${o.who} is waiting`;
    h.place();
    return t.say;
  };
}

const show = (o) => `(${hint().toString()})(${JSON.stringify(o)})`;
const hide = () => `(() => { const h = window.__pylHint; if (h) { clearInterval(h.timer); h.host.remove(); window.__pylHint = null; } return true; })()`;

module.exports = { show, hide };

'use strict';
// Runs inside each page, in an isolated world: it shares the page's DOM but not its
// JavaScript, so the page can't see or tamper with it. Installed once per document.

function lib() {
  if (window.__cb) return;

  const refOf = new WeakMap();
  const vaulted = new WeakSet(); // fields the browser filled from the vault: their values are never read out
  const byRef = new Map();
  // A frame from another site numbers its refs from its own base (frame 2: ref_200001…), so a ref
  // says which frame it's in.
  let count = window.__cbBase || 0;

  const ref = (el) => {
    let r = refOf.get(el);
    if (!r) { r = 'ref_' + (++count); refOf.set(el, r); byRef.set(r, new WeakRef(el)); }
    return r;
  };
  const get = (r) => {
    const w = byRef.get(r);
    const el = w && w.deref();
    if (!el || !el.isConnected) throw new Error(r + ' is no longer on the page. Read the page again for fresh refs.');
    return el;
  };
  const clip = (s, max) => {
    s = String(s || '').replace(/\s+/g, ' ').trim();
    return s.length > max ? s.slice(0, max - 1) + '…' : s;
  };
  const q = (s) => '"' + s.replace(/"/g, '\\"') + '"';

  const INTERACTIVE = new Set(['link', 'button', 'textbox', 'searchbox', 'checkbox', 'radio', 'combobox', 'listbox',
    'option', 'menuitem', 'menuitemcheckbox', 'menuitemradio', 'tab', 'switch', 'slider', 'spinbutton', 'treeitem', 'clickable']);
  // Roles whose name already holds their text, so their children aren't read again.
  const LEAF = new Set(['link', 'button', 'heading', 'option', 'tab', 'menuitem', 'menuitemcheckbox', 'menuitemradio',
    'textbox', 'searchbox', 'combobox', 'checkbox', 'radio', 'switch', 'slider', 'spinbutton', 'img', 'clickable', 'treeitem']);
  const SHOWN = new Set(['heading', 'img', 'navigation', 'main', 'banner', 'contentinfo', 'complementary', 'form', 'dialog',
    'alertdialog', 'alert', 'table', 'region', 'search', 'iframe', 'video', 'audio', 'tablist', 'menu', 'menubar', 'listbox', 'tree', 'grid']);
  const SKIP = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE', 'HEAD', 'META', 'LINK', 'svg', 'SVG', 'PATH', 'BR', 'WBR']);
  const HAS_ROLE = 'a[href],button,input,select,textarea,[role],[tabindex],h1,h2,h3,h4,h5,h6,img,[contenteditable],table,iframe,video,audio,summary,nav,main,form,dialog,[onclick]';

  function roleOf(el, st) {
    const explicit = el.getAttribute('role');
    if (explicit) return explicit.split(/\s+/)[0];
    const tag = el.tagName.toLowerCase();
    switch (tag) {
      case 'a': return el.hasAttribute('href') ? 'link' : null;
      case 'button': case 'summary': return 'button';
      case 'input': {
        const ty = (el.getAttribute('type') || 'text').toLowerCase();
        if (ty === 'hidden') return null;
        if (['button', 'submit', 'reset', 'image', 'file', 'color'].includes(ty)) return 'button';
        if (ty === 'checkbox') return 'checkbox';
        if (ty === 'radio') return 'radio';
        if (ty === 'range') return 'slider';
        if (ty === 'number') return 'spinbutton';
        if (ty === 'search') return 'searchbox';
        return 'textbox';
      }
      case 'textarea': return 'textbox';
      case 'select': return el.multiple || el.size > 1 ? 'listbox' : 'combobox';
      case 'option': return 'option';
      case 'img': return 'img';
      case 'h1': case 'h2': case 'h3': case 'h4': case 'h5': case 'h6': return 'heading';
      case 'nav': return 'navigation';
      case 'main': return 'main';
      case 'header': return el.closest('article,section,main,aside,nav') ? null : 'banner';
      case 'footer': return el.closest('article,section,main,aside,nav') ? null : 'contentinfo';
      case 'aside': return 'complementary';
      case 'form': return 'form';
      case 'dialog': return 'dialog';
      case 'table': return 'table';
      case 'tr': return 'row';
      case 'iframe': return 'iframe';
      case 'video': return 'video';
      case 'audio': return 'audio';
    }
    if (el.isContentEditable && el.hasAttribute('contenteditable')) return 'textbox';
    const tabbable = el.hasAttribute('tabindex') && el.tabIndex >= 0;
    const pointer = (st || getComputedStyle(el)).cursor === 'pointer' &&
      !(el.parentElement && getComputedStyle(el.parentElement).cursor === 'pointer');
    if (el.hasAttribute('onclick') || (tabbable && pointer) || (pointer && el.children.length <= 3 && clip(el.innerText, 60))) return 'clickable';
    return null;
  }

  function nameOf(el, role) {
    const aria = el.getAttribute('aria-label');
    if (aria) return clip(aria, 120);
    const by = el.getAttribute('aria-labelledby');
    if (by) {
      const t = by.split(/\s+/).map((id) => { const n = document.getElementById(id); return n ? n.innerText : ''; }).join(' ');
      if (t.trim()) return clip(t, 120);
    }
    const tag = el.tagName;
    if (tag === 'IMG') return clip(el.alt || el.title, 120);
    if (tag === 'INPUT' && ['button', 'submit', 'reset'].includes(el.type)) return clip(el.value || el.type, 120);
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') {
      if (el.labels && el.labels.length) return clip(el.labels[0].innerText, 120);
      return clip(el.placeholder || el.title || el.name || '', 120);
    }
    if (tag === 'IFRAME') return clip(el.title || el.name, 120);
    if (LEAF.has(role) || role === 'row' || role === 'tab') {
      const own = clip(el.innerText || el.textContent, 120);
      if (own) return own;
      const inner = el.querySelector('img[alt], [aria-label], svg title, [title]');
      if (inner) return clip(inner.getAttribute('alt') || inner.getAttribute('aria-label') || inner.getAttribute('title') || inner.textContent, 120);
      return clip(el.title, 120);
    }
    return clip(el.title, 120);
  }

  function hidden(el, st) {
    return st.display === 'none' || st.visibility === 'hidden' || st.visibility === 'collapse' ||
      el.getAttribute('aria-hidden') === 'true' || el.hidden === true;
  }
  function sized(el) {
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  }

  // A box for a card's number, code or expiry (Pylon fills these from the Cards app, outside this
  // reader): its value is never read out. Nor is anything that looks like a card number.
  function cardBox(el) {
    const ac = (el.getAttribute('autocomplete') || '').toLowerCase();
    if (/cc-(number|csc|exp)/.test(ac)) return true;
    const hay = [el.name, el.id, el.getAttribute('placeholder'), el.getAttribute('aria-label'), el.getAttribute('data-elements-stable-field-name')].join(' ').toLowerCase();
    if (/card.?num|cardnumber|cc.?num|\bcvc|\bcvv|\bcsc|security.?code|verification.?value|exp.?date|expir/.test(hay)) return true;
    const d = String(el.value || '').replace(/[\s-]/g, '');
    if (!/^\d{13,19}$/.test(d)) return false;
    let sum = 0;
    for (let i = 0; i < d.length; i++) { let n = Number(d[d.length - 1 - i]); if (i % 2) { n *= 2; if (n > 9) n -= 9; } sum += n; }
    return sum % 10 === 0;
  }
  function extra(el, role) {
    const bits = [];
    if (role === 'heading') {
      const m = /^H(\d)$/.exec(el.tagName);
      bits.push('level=' + (m ? m[1] : el.getAttribute('aria-level') || '?'));
    }
    if (el.tagName === 'SELECT') {
      const o = el.selectedOptions && el.selectedOptions[0];
      if (o) bits.push(vaulted.has(el) ? 'value=(filled from the vault)' : 'value=' + q(clip(o.text, 80)));
      bits.push(el.options.length + ' options');
    } else if (['textbox', 'searchbox', 'spinbutton', 'slider', 'combobox'].includes(role)) {
      if (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA') {
        if (vaulted.has(el) && el.value) bits.push('value=(filled from the vault)');
        else if (el.value && cardBox(el)) bits.push('value=(card details, hidden)');
        else if (el.type === 'password') { if (el.value) bits.push('value=(hidden)'); }
        else if (el.value) bits.push('value=' + q(clip(el.value, 80)));
        if (el.type && !['text', 'search', 'textarea'].includes(el.type)) bits.push('type=' + el.type);
      } else if (el.isContentEditable) {
        const v = clip(el.innerText, 80);
        if (v) bits.push('value=' + q(v));
      }
    }
    if (role === 'checkbox' || role === 'radio' || role === 'switch') {
      const on = typeof el.checked === 'boolean' ? el.checked : el.getAttribute('aria-checked') === 'true';
      bits.push(on ? 'checked' : 'unchecked');
    }
    if (el.disabled || el.getAttribute('aria-disabled') === 'true') bits.push('disabled');
    const exp = el.getAttribute('aria-expanded');
    if (exp) bits.push('expanded=' + exp);
    if (el.getAttribute('aria-selected') === 'true' || el.getAttribute('aria-current')) bits.push('selected');
    if (el.required) bits.push('required');
    return bits;
  }

  function hrefOf(el) {
    const h = el.getAttribute('href');
    if (!h || h.startsWith('javascript:')) return '';
    try {
      const u = new URL(h, location.href);
      return u.origin === location.origin ? u.pathname + u.search + u.hash : u.href;
    } catch (e) { return h; }
  }

  function describe(el) {
    const st = getComputedStyle(el);
    const role = roleOf(el, st) || el.tagName.toLowerCase();
    const name = nameOf(el, role) || clip(el.innerText || el.textContent, 60);
    return role + (name ? ' ' + q(clip(name, 60)) : '');
  }

  function line(el, role, name) {
    let s = role;
    if (name) s += ' ' + q(name);
    const bits = extra(el, role);
    if (bits.length) s += ' [' + bits.join(', ') + ']';
    if (INTERACTIVE.has(role) || role === 'row' || role === 'img' || role === 'iframe') s += ' [' + ref(el) + ']';
    if (role === 'link') { const h = hrefOf(el); if (h) s += ' → ' + clip(h, 120); }
    return s;
  }

  function kids(el) {
    if (el.tagName === 'SLOT') return el.assignedElements({ flatten: true });
    if (el.shadowRoot) return Array.from(el.shadowRoot.childNodes);
    return Array.from(el.childNodes);
  }

  function tree(opts) {
    const filter = (opts && opts.filter) || 'all';
    const max = (opts && opts.max) || 40000;
    const onlyInteractive = filter === 'interactive';
    const out = [];
    let size = 0, cut = false;
    const push = (depth, s) => {
      if (cut) return;
      const l = (onlyInteractive ? '' : '  '.repeat(Math.min(depth, 12))) + '- ' + s;
      size += l.length + 1;
      if (size > max) { cut = true; return; }
      out.push(l);
    };

    function walk(node, depth, inter) {
      if (cut) return;
      if (node.nodeType === 3) {
        if (onlyInteractive || inter) return;
        const t = clip(node.nodeValue, 300);
        if (t) push(depth, 'text: ' + q(t));
        return;
      }
      if (node.nodeType !== 1) return;
      const el = node;
      if (SKIP.has(el.tagName)) return;
      const st = getComputedStyle(el);
      if (hidden(el, st)) return;
      const role = roleOf(el, st);
      const visible = sized(el) || role === 'option';
      let d = depth;

      if (role && visible) {
        const isInter = INTERACTIVE.has(role);
        if (role === 'row' && !onlyInteractive && !inter) {
          const cells = Array.from(el.children).map((c) => clip(c.innerText, 80));
          if (cells.some(Boolean)) push(depth, 'row: ' + cells.join(' | '));
          for (const c of kids(el)) walk(c, depth + 1, true);
          return;
        }
        if (isInter || (!onlyInteractive && !inter && SHOWN.has(role))) {
          const name = nameOf(el, role);
          if (isInter || name || !['img', 'region'].includes(role)) {
            push(depth, line(el, role, name));
            d = depth + 1;
          }
        }
        if (role === 'iframe') {
          let doc = null;
          try { doc = el.contentDocument; } catch (e) { doc = null; }
          if (doc && doc.body) walk(doc.body, d, inter);
          else if (el.__pylFrame) push(d, '@@frame:' + el.__pylFrame + '@@'); // Pylon reads it there
          else if (!onlyInteractive) push(d, 'text: "(content from another site, not readable here)"');
          return;
        }
        if (role === 'combobox' && el.tagName === 'SELECT') {
          if (!onlyInteractive) Array.from(el.options).slice(0, 30).forEach((o) => push(d, 'option ' + q(clip(o.text, 80)) + (o.selected ? ' [selected]' : '')));
          return;
        }
        if (LEAF.has(role)) return;
      }

      // A block of plain text with nothing to act on inside: one line, not many fragments.
      if (!role && !onlyInteractive && !inter && el.children.length && !el.shadowRoot && !el.querySelector(HAS_ROLE)) {
        if (visible) {
          const t = clip(el.innerText, 400);
          if (t) push(depth, 'text: ' + q(t));
        }
        return;
      }
      for (const c of kids(el)) walk(c, d, inter);
    }

    walk(document.body || document.documentElement, 0, false);
    if (cut) out.push('… (cut at ' + max + ' characters; use filter "interactive", find, or a larger max_chars)');
    return out.join('\n');
  }

  function deepAll(root, acc) {
    acc = acc || [];
    for (const el of root.querySelectorAll('*')) {
      acc.push(el);
      if (el.shadowRoot) deepAll(el.shadowRoot, acc);
    }
    return acc;
  }

  function find(query, limit) {
    const needle = String(query || '').toLowerCase().trim();
    if (!needle) throw new Error('Give something to look for.');
    limit = limit || 25;
    const hits = [];
    let order = 0;
    for (const el of deepAll(document)) {
      if (hits.length >= 400) break;
      if (SKIP.has(el.tagName)) continue;
      const st = getComputedStyle(el);
      if (hidden(el, st) || !sized(el)) continue;
      const role = roleOf(el, st);
      if (role) {
        const name = nameOf(el, role);
        const hay = [role, name, el.getAttribute('placeholder'), el.id, el.getAttribute('name'), el.getAttribute('title')].join(' ').toLowerCase();
        if (hay.includes(needle)) {
          // Best first: the name is the words, then things you act on, then headings and text, rows last.
          const exact = name.toLowerCase() === needle ? 0 : name.toLowerCase().includes(needle) ? 1 : 2;
          const kind = role === 'row' ? 3 : INTERACTIVE.has(role) ? 0 : 1;
          hits.push({ score: exact * 10 + kind, order: order++, text: line(el, role, name) });
          continue;
        }
      }
      if (!role && el.children.length === 0) {
        const t = el.textContent || '';
        if (t.toLowerCase().includes(needle)) hits.push({ score: (clip(t, 200).toLowerCase() === needle ? 0 : 10) + 2, order: order++, text: 'text ' + q(clip(t, 120)) + ' [' + ref(el) + ']' });
      }
    }
    hits.sort((a, b) => a.score - b.score || a.order - b.order);
    return hits.slice(0, limit).map((h) => h.text);
  }

  // What inside an element acts on its own (a chip, an icon button), apart from the element itself.
  const CTL = 'button,a[href],input,select,textarea,label,[role],[tabindex],[onclick],[jsaction],[title],[aria-label],[data-tooltip]';
  function apart(el, n) { for (; n && n !== el; n = n.parentElement) if (n.matches && n.matches(CTL)) return true; return false; }
  function ownAt(el, px, py) {
    const top = document.elementFromPoint(px, py);
    return !!top && (top === el || el.contains(top)) && !apart(el, top);
  }
  // Places to click an element, best first: on its own text (the widest runs), then across it.
  function spots(el, b) {
    if (el.ownerDocument !== document || b.width * b.height <= 400) return [];
    const runs = [];
    const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    for (let tn = walk.nextNode(); tn; tn = walk.nextNode()) {
      if (!tn.data.trim() || apart(el, tn.parentElement)) continue;
      const range = document.createRange(); range.selectNodeContents(tn);
      for (const r of range.getClientRects()) {
        if (r.width < 4 || r.height < 4 || r.right < b.left || r.left > b.right || r.bottom < b.top || r.top > b.bottom) continue;
        runs.push(r);
      }
    }
    runs.sort((p, q) => q.width - p.width);
    const out = [];
    for (const r of runs) for (const f of [0.5, 0.15, 0.85]) out.push([Math.min(Math.max(r.left + r.width * f, b.left + 2), b.right - 2), r.top + r.height / 2]);
    for (const fy of [0.5, 0.3, 0.7]) for (const fx of [0.5, 0.35, 0.65, 0.2, 0.8, 0.1, 0.9, 0.05, 0.95]) out.push([b.left + b.width * fx, b.top + b.height * fy]);
    const ok = out.filter(([px, py]) => ownAt(el, px, py));
    return ok.length ? ok : [];
  }
  // The other places to click an element after the pointer moved onto it (a hover can show buttons
  // over it: a mail row's Archive), and whether a place is still the element itself.
  function spotsOf(r) { const el = get(r); return el.ownerDocument === document ? spots(el, el.getBoundingClientRect()).slice(0, 14).map(([px, py]) => [Math.round(px), Math.round(py)]) : []; }
  function stillOn(r, px, py) { const el = get(r); return el.ownerDocument !== document || ownAt(el, px, py); }

  function point(r) {
    const el = get(r);
    el.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' });
    const b = el.getBoundingClientRect();
    if (!b.width && !b.height) throw new Error(r + ' takes no space on screen, so it can\'t be clicked. Try a nearby element.');
    let x = b.left + b.width / 2, y = b.top + b.height / 2;
    // The middle of a big element (a mail row) can be a smaller control inside it (a label chip with
    // a remove button that shows on hover): aim at the element's own longest text instead (the
    // subject), away from anything inside it that acts on its own.
    const sp = spots(el, b);
    if (sp.length) { x = sp[0][0]; y = sp[0][1]; }
    let w = el.ownerDocument.defaultView;
    while (w && w !== window && w.frameElement) {
      const f = w.frameElement.getBoundingClientRect();
      x += f.left + w.frameElement.clientLeft;
      y += f.top + w.frameElement.clientTop;
      w = w.parent;
    }
    let covered = '';
    if (el.ownerDocument === document) {
      const top = document.elementFromPoint(x, y);
      if (top && top !== el && !el.contains(top) && !top.contains(el)) covered = describe(top);
    }
    return { x: Math.round(x), y: Math.round(y), desc: describe(el), covered };
  }

  function at(x, y) {
    const el = document.elementFromPoint(x, y);
    return el ? describe(el) : 'nothing';
  }

  function select(r) {
    const el = get(r);
    if ((el.tagName === 'INPUT' || el.tagName === 'TEXTAREA') && typeof el.select === 'function') { el.focus(); el.select(); }
    else if (el.isContentEditable) {
      el.focus();
      const range = document.createRange();
      range.selectNodeContents(el);
      const s = getSelection(); s.removeAllRanges(); s.addRange(range);
    }
    return describe(el);
  }

  function setValue(r, value) {
    const el = get(r);
    const fire = () => { el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); };
    if (el.tagName === 'SELECT') {
      const want = String(value);
      const opt = Array.from(el.options).find((o) => o.value === want) || Array.from(el.options).find((o) => o.text.trim().toLowerCase() === want.toLowerCase());
      if (!opt) throw new Error('No option ' + q(want) + '. Options: ' + Array.from(el.options).slice(0, 20).map((o) => q(o.text.trim())).join(', '));
      el.value = opt.value; fire();
      return describe(el) + ' set to ' + q(opt.text.trim());
    }
    if (el.type === 'checkbox' || el.type === 'radio') {
      const want = value === true || value === 'true' || value === 'on' || value === 1;
      if (el.checked !== want) el.click();
      return describe(el) + (el.checked ? ' checked' : ' unchecked');
    }
    if ('value' in el) {
      const proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
      const setter = Object.getOwnPropertyDescriptor(proto, 'value');
      if (setter && setter.set) setter.set.call(el, String(value)); else el.value = String(value);
      fire();
      return describe(el) + ' set to ' + q(clip(String(value), 60));
    }
    throw new Error('That element has no value to set. Use click or type.');
  }

  function scrollTo(r) {
    const el = get(r);
    el.scrollIntoView({ block: 'center', behavior: 'instant' });
    return describe(el);
  }

  function text(max) {
    const main = document.querySelector('main, [role=main], article');
    const body = document.body ? document.body.innerText : '';
    let s = main && main.innerText.length > 200 ? main.innerText : body;
    // An open dialog (a sign-up offer, a confirmation, a cookie banner) sits over the page and
    // often outside its main part: it goes first, so it isn't missed.
    const open = Array.from(document.querySelectorAll('dialog[open], [role=dialog], [role=alertdialog], [aria-modal=true]'))
      .filter((d) => sized(d) && !hidden(d, getComputedStyle(d)) && !Array.from(document.querySelectorAll('dialog[open], [role=dialog], [role=alertdialog], [aria-modal=true]')).some((o) => o !== d && o.contains(d)))
      .map((d) => d.innerText.trim()).filter(Boolean);
    // (Said once: taken out of the page's text below it.)
    if (open.length) s = open.map((t) => '[Dialog open over the page]\n' + t).join('\n\n') + '\n\n[The page]\n' + open.reduce((a, t) => a.replace(t, ''), s);
    s = s.replace(/\n{3,}/g, '\n\n').trim();
    return s.length > max ? s.slice(0, max) + '\n… (cut at ' + max + ' characters)' : s;
  }

  function present(o) {
    if (o.selector) return !!document.querySelector(o.selector);
    if (o.text) return (document.body ? document.body.innerText : '').toLowerCase().includes(String(o.text).toLowerCase());
    return true;
  }

  function viewport() {
    return {
      w: window.innerWidth, h: window.innerHeight,
      y: Math.round(window.scrollY), H: document.documentElement.scrollHeight,
      title: document.title, url: location.href,
    };
  }

  // The fields a vault item could go into, described for the browser (not values).
  function inputs() {
    const out = [];
    for (const el of document.querySelectorAll('input, select, textarea')) {
      const type = (el.getAttribute('type') || (el.tagName === 'SELECT' ? 'select' : el.tagName === 'TEXTAREA' ? 'textarea' : 'text')).toLowerCase();
      if (['hidden', 'submit', 'button', 'reset', 'checkbox', 'radio', 'file', 'image', 'range', 'color'].includes(type)) continue;
      if (el.disabled || el.readOnly || !sized(el) || hidden(el, getComputedStyle(el))) continue;
      out.push({ ref: ref(el), tag: el.tagName.toLowerCase(), type, name: el.name || '', id: el.id || '', ac: el.getAttribute('autocomplete') || '',
        label: (el.labels && el.labels[0] ? el.labels[0].innerText : el.getAttribute('aria-label') || '').trim().slice(0, 80),
        placeholder: el.placeholder || '', maxLength: el.maxLength > 0 ? el.maxLength : 0, desc: describe(el) });
    }
    return out;
  }

  // Puts a vault value into a field, as typing would, and remembers not to read it back out.
  function fill(r, value) {
    const el = get(r);
    const choices = Array.isArray(value) ? value.map(String) : [String(value)];
    const fire = () => { el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); el.dispatchEvent(new Event('blur')); };
    if (el.tagName === 'SELECT') {
      const opts = Array.from(el.options);
      const norm = (s) => String(s).trim().toLowerCase();
      let opt = null;
      for (const c of choices) { opt = opts.find((o) => norm(o.value) === norm(c)) || opts.find((o) => norm(o.text) === norm(c)) || opts.find((o) => norm(o.text).startsWith(norm(c)) && c.length > 2); if (opt) break; }
      if (!opt) return false;
      el.value = opt.value;
    } else {
      el.focus();
      const proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
      const d = Object.getOwnPropertyDescriptor(proto, 'value');
      if (d && d.set) d.set.call(el, choices[0]); else el.value = choices[0];
    }
    vaulted.add(el);
    fire();
    return true;
  }

  // What is typed in the form's fields, for the browser to offer saving to the vault. Only the
  // browser asks for this; agents get the answer to the offer, not the values.
  function values(refs) {
    const list = refs && refs.length ? refs.map(get) : Array.from(document.querySelectorAll('input, select'));
    return list.filter((el) => !el.disabled && sized(el)).map((el) => ({
      tag: el.tagName.toLowerCase(), type: (el.getAttribute('type') || (el.tagName === 'SELECT' ? 'select' : 'text')).toLowerCase(),
      name: el.name || '', id: el.id || '', ac: el.getAttribute('autocomplete') || '', placeholder: el.placeholder || '',
      label: (el.labels && el.labels[0] ? el.labels[0].innerText : el.getAttribute('aria-label') || '').trim().slice(0, 80),
      value: el.tagName === 'SELECT' ? ((el.selectedOptions[0] || {}).text || '') : String(el.value || '').slice(0, 500),
    })).filter((f) => f.value);
  }

  // A secret shown on the page (a field's value, or an element's text), for Pylon to keep in
  // the vault. Marked like a filled field, so reading the page never shows it afterwards.
  const secret = (r) => {
    const el = get(r);
    const own = (x) => String(('value' in x && typeof x.value === 'string' && x.value) ? x.value : (x.innerText || x.textContent || '')).trim();
    const v = own(el);
    // The element's own value or text, when it's one long run without spaces: that's the secret.
    if (/^\S{12,}$/.test(v) || /^(INPUT|TEXTAREA)$/.test(el.tagName)) { vaulted.add(el); return v; }
    // A key in words: 16 or more key characters with a digit in them (not a long word).
    const keyLike = (t) => /^(?=.*\d)[A-Za-z0-9_.+/=-]{16,}$/.test(t);
    // Pointed at a "Copy" button (or a box) beside a secret that has no ref of its own: the one
    // key-like string in the nearest box around it that has one. Two different ones: not a guess.
    for (let box = el, up = 0; box && up < 5; box = box.parentElement, up++) {
      const found = new Map();
      for (const f of box.querySelectorAll('input, textarea')) if (keyLike(f.value.trim())) found.set(f.value.trim(), f);
      const walk = document.createTreeWalker(box, NodeFilter.SHOW_TEXT);
      for (let n = walk.nextNode(); n; n = walk.nextNode()) for (const t of n.textContent.split(/\s+/)) if (keyLike(t) && n.parentElement) found.set(t, n.parentElement);
      if (found.size === 1) { const [[t, at]] = [...found]; vaulted.add(at); return t; }
      if (found.size > 1) throw new Error('More than one key-like string there; point at the one to keep.');
    }
    // A button's or link's own label ("Copy") is never the secret.
    if (/^(BUTTON|A)$/.test(el.tagName) || /^(button|link)$/.test(el.getAttribute('role') || '')) return '';
    vaulted.add(el);
    return v;
  };
  // Where a frame from another site shows, in this document's viewport (its content box).
  function frameBox(n) {
    const el = deepAll(document).find((x) => x.tagName === 'IFRAME' && x.__pylFrame === n);
    if (!el) return null;
    const b = el.getBoundingClientRect(), st = getComputedStyle(el);
    return { x: b.left + el.clientLeft + parseFloat(st.paddingLeft || 0), y: b.top + el.clientTop + parseFloat(st.paddingTop || 0), w: el.clientWidth, h: el.clientHeight };
  }
  function frameShow(n) {
    const el = deepAll(document).find((x) => x.tagName === 'IFRAME' && x.__pylFrame === n);
    if (el) { const b = el.getBoundingClientRect(); if (b.bottom < 0 || b.top > innerHeight || b.right < 0 || b.left > innerWidth) el.scrollIntoView({ block: 'nearest', behavior: 'instant' }); }
    return !!el;
  }
  window.__cb = { frameBox, frameShow, tree, find, point, spotsOf, stillOn, at, select, setValue, scrollTo, text, present, viewport, inputs, fill, values, secret, describe: (r) => describe(get(r)), el: get };
}

module.exports = { PAGE_LIB: '(' + lib.toString() + ')();' };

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
    if (!el || !el.isConnected || !el.ownerDocument.defaultView) throw new Error(r + ' is no longer on the page. Read the page again for fresh refs.');
    return el;
  };
  const clip = (s, max) => {
    s = String(s || '').replace(/\s+/g, ' ').trim();
    return s.length > max ? s.slice(0, max - 1) + '…' : s;
  };
  const q = (s) => '"' + s.replace(/"/g, '\\"') + '"';
  // Up and through the page as it's drawn: out of a web component's shadow to the element holding it.
  const up = (n) => n.assignedSlot || n.parentElement || (n.getRootNode && n.getRootNode().host) || null;
  const within = (el, n) => { for (; n; n = up(n)) if (n === el) return true; return false; };
  // The innermost element at a point of el's own document (a component's inside too).
  const topAt = (el, px, py) => {
    let t = el.ownerDocument.elementFromPoint(px, py);
    while (t && t.shadowRoot) { const x = t.shadowRoot.elementFromPoint(px, py); if (!x || x === t || !within(t, x)) break; t = x; }
    return t;
  };
  // A box, a dot or a file field a site hides and draws itself: its label stands for it.
  const standIn = (el) => {
    if (el.tagName !== 'INPUT' || !/^(checkbox|radio|file)$/.test(el.type)) return null;
    const b = el.getBoundingClientRect(), st = getComputedStyle(el);
    if (b.width > 1 && b.height > 1 && st.display !== 'none' && st.visibility !== 'hidden' && Number(st.opacity) > 0.05) return null;
    return Array.from(el.labels || []).find((l) => { const r = l.getBoundingClientRect(), s = getComputedStyle(l); return r.width > 1 && r.height > 1 && s.visibility !== 'hidden' && s.display !== 'none'; }) || null;
  };
  // Elements with a web component somewhere inside: innerText leaves out what those show.
  const hostsIn = () => {
    const s = new Set();
    for (const el of deepAll(document)) if (el.shadowRoot) for (let n = el; n && !s.has(n); n = up(n)) s.add(n);
    return s;
  };
  // The text as it shows, web components' too.
  const textIn = (el, hosts) => {
    if (!hosts.has(el)) return el.innerText !== undefined ? el.innerText : el.textContent || '';
    let s = '';
    for (const n of kids(el)) {
      if (n.nodeType === 3) { s += n.nodeValue.replace(/\s+/g, ' '); continue; }
      if (n.tagName === 'BR') { s += '\n'; continue; }
      if (n.nodeType !== 1 || SKIP.has(n.tagName)) continue;
      const st = getComputedStyle(n);
      if (st.display === 'none' || st.visibility === 'hidden') continue;
      const t = textIn(n, hosts);
      if (!t) continue;
      s += /^(inline|contents)/.test(st.display) ? t : '\n' + t + '\n';
    }
    return s.replace(/[ \t]*\n[ \t]*/g, '\n').replace(/\n{3,}/g, '\n\n');
  };
  // What a component's own button shows when its words come from outside it (<slot>).
  const slotted = (el) => Array.from(el.querySelectorAll('slot')).map((s) => s.assignedNodes({ flatten: true }).map((n) => n.textContent).join(' ')).join(' ');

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
    // A label isn't listed apart from the box or field it's for.
    if (tag === 'label' && el.control && (sized(el.control) || standIn(el.control))) return null;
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
      const t = by.split(/\s+/).map((id) => { const n = (el.getRootNode().getElementById ? el.getRootNode() : document).getElementById(id); return n ? n.innerText : ''; }).join(' ');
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
      const own = clip(el.innerText || el.textContent, 120) || clip(slotted(el), 120);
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
  // A key the site shows to be copied: a field that can't be typed in, called a key, token or secret, holding one
  // long run (not its ID, nor an address). Never read out either, whatever form this service's keys have.
  function keyBox(el) {
    if (!(el.tagName === 'INPUT' || el.tagName === 'TEXTAREA') || !(el.readOnly || el.disabled)) return false;
    const v = String(el.value || '').trim();
    if (v.length < 16 || /\s/.test(v) || /^https?:\/\//i.test(v)) return false;
    const by = (el.getAttribute('aria-labelledby') || '').split(/\s+/).filter(Boolean).map((i) => document.getElementById(i));
    const said = [...(el.labels || []), ...by].map((x) => (x ? x.textContent : ''));
    const hay = [el.name, el.id, el.getAttribute('placeholder'), el.getAttribute('aria-label'), ...said].join(' ').replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[_-]+/g, ' ').toLowerCase();
    return /\b(api ?key|key|token|secret|password)\b/.test(hay) && !/\b(key|token|secret|client|public) ?(id|key id)\b|\bpublic key\b/.test(hay.replace(/client secret/g, 'secret'));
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
        else if (keyBox(el)) bits.push('value=(a key, hidden: keep it with save-secret)');
        else if (el.value) bits.push('value=' + q(clip(el.value, 80)));
        if (el.type && !['text', 'search', 'textarea'].includes(el.type)) bits.push('type=' + el.type);
        if (el.readOnly) bits.push('read-only');
      } else if (el.isContentEditable) {
        const v = clip(el.innerText, 80);
        if (v) bits.push('value=' + q(v));
      }
    }
    if (el.tagName === 'INPUT' && el.type === 'file') bits.push('type=file', el.files && el.files.length ? 'holds ' + Array.from(el.files).map((f) => q(clip(f.name, 60))).join(', ') : 'empty');
    if (el.tagName === 'INPUT' && el.type === 'color') bits.push('value=' + q(el.value), 'type=color');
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

  // Some editors repeat the same labelled textbox on a non-editable wrapper.
  // Give the agent the actual editing surface's ref, so normal click, cover
  // and focus checks all apply to the element that will receive the text.
  function editorField(el) {
    const box = '[role="textbox"][aria-multiline="true"][aria-label]';
    if (el.isContentEditable || !el.matches(box) || !el.ariaLabel?.trim() || el.matches('[aria-disabled=true],[aria-readonly=true]')) return el;
    const fields = el.querySelectorAll('[contenteditable],input,textarea,[role="textbox"]');
    const field = fields[0];
    if (fields.length !== 1 || !field.isContentEditable || !field.matches(box) ||
        field.ariaLabel !== el.ariaLabel || field.matches('[aria-labelledby],[aria-disabled=true],[aria-readonly=true]') ||
        !sized(field) || hidden(field, getComputedStyle(field))) return el;
    for (let n = field.parentElement; n !== el; n = n.parentElement) {
      if (n.matches('dialog,[role],button,a[href],[onclick],[popover],[inert],[aria-hidden=true]')) return el;
    }
    return field;
  }
  function line(el, role, name) {
    let s = role;
    if (name) s += ' ' + q(name);
    const bits = extra(el, role);
    if (bits.length) s += ' [' + bits.join(', ') + ']';
    if (INTERACTIVE.has(role) || role === 'row' || role === 'img' || role === 'iframe') s += ' [' + ref(role === 'textbox' ? editorField(el) : el) + ']';
    if (role === 'link') { const h = hrefOf(el); if (h) s += ' → ' + clip(h, 120); }
    return s;
  }

  function kids(el) {
    if (el.tagName === 'SLOT') return el.assignedNodes({ flatten: true });
    if (el.shadowRoot) return Array.from(el.shadowRoot.childNodes);
    return Array.from(el.childNodes);
  }

  function tree(opts) {
    const filter = (opts && opts.filter) || 'all';
    const max = (opts && opts.max) || 40000;
    const onlyInteractive = filter === 'interactive';
    const out = [], hosts = hostsIn();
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
      const stand = standIn(el);
      if (hidden(el, st) && !stand) return;
      const role = roleOf(el, st);
      const visible = sized(el) || role === 'option' || !!stand;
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
          if (!onlyInteractive && el.options.length > 30) push(d, 'text: "… and ' + (el.options.length - 30) + ' more options"');
          return;
        }
        if (LEAF.has(role)) return;
      }

      // A block of plain text with nothing to act on inside: one line, not many fragments.
      if (!role && !onlyInteractive && !inter && el.children.length && !hosts.has(el) && !el.querySelector(HAS_ROLE)) {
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
    const hits = [], seen = new Set();
    let order = 0;
    for (const el of deepAll(document)) {
      if (hits.length >= 400) break;
      if (SKIP.has(el.tagName)) continue;
      const st = getComputedStyle(el);
      if ((hidden(el, st) || !sized(el)) && !standIn(el)) continue;
      const role = roleOf(el, st);
      if (role) {
        const name = nameOf(el, role);
        const hay = [role, name, el.getAttribute('placeholder'), el.id, el.getAttribute('name'), el.getAttribute('title')].join(' ').toLowerCase();
        if (hay.includes(needle)) {
          // Best first: the name is the words, then things you act on, then headings and text, rows last.
          const exact = name.toLowerCase() === needle ? 0 : name.toLowerCase().includes(needle) ? 1 : 2;
          const kind = role === 'row' ? 3 : INTERACTIVE.has(role) ? 0 : 1;
          hits.push({ score: exact * 10 + kind, order: order++, text: line(el, role, name) });
          if (exact < 2 && LEAF.has(role)) seen.add(el);
        }
      }
    }
    // Text: the smallest element showing all the words, also when part of it is bold or a link.
    const hosts = hostsIn(), words = needle.replace(/\s+/g, ' ');
    const has = (el) => (hosts.has(el) ? textIn(el, hosts) : el.textContent || '').replace(/\s+/g, ' ').toLowerCase().includes(words);
    const texts = (el) => {
      if (el.nodeType !== 1 || SKIP.has(el.tagName) || seen.has(el) || !has(el)) return seen.has(el);
      const st = getComputedStyle(el);
      if (hidden(el, st)) return false;
      let deeper = false;
      for (const k of kids(el)) if (texts(k)) deeper = true;
      if (deeper) return true;
      if (!sized(el) || hits.length >= 400) return false;
      const t = clip(textIn(el, hosts), 4000);
      if (!t.toLowerCase().includes(words)) return false; // in a part that's closed, or words of two blocks run together
      const at = t.toLowerCase().indexOf(words), from = at > 80 ? at - 40 : 0;
      const role = roleOf(el, st), opt = el.tagName === 'SELECT' && Array.from(el.options).find((o) => o.text.replace(/\s+/g, ' ').toLowerCase().includes(words));
      if (opt) { hits.push({ score: 11, order: order++, text: line(el, role, nameOf(el, role)) + ' (one option is ' + q(clip(opt.text, 80)) + ')' }); return true; }
      hits.push({ score: (t.toLowerCase() === words ? 0 : 10) + 2, order: order++, text: 'text ' + q((from ? '…' : '') + clip(t.slice(from), 120)) + ' [' + ref(el) + ']' });
      return true;
    };
    if (document.body) texts(document.body);
    hits.sort((a, b) => a.score - b.score || a.order - b.order);
    return hits.slice(0, limit).map((h) => h.text);
  }

  // What inside an element acts on its own (a chip, an icon button), apart from the element itself.
  const CTL = 'button,a[href],input,select,textarea,label,[role],[tabindex],[onclick],[jsaction],[title],[aria-label],[data-tooltip]';
  // (A web component's own inside is the component, not something apart from it.)
  function apart(el, n) { for (; n && n !== el; n = up(n)) { if (n.getRootNode().host === el) return false; if (n.matches && n.matches(CTL)) return true; } return false; }
  // Use the same ownership check when aiming, just before pressing and on the event itself.
  function owns(el, hit, layers) {
    if (within(el, hit)) return !apart(el, hit);
    for (const label of el.labels || []) if (within(label, hit)) return !apart(label, hit);
    // Some controls put the visible caption in a separate layer over the button.
    // Keep captions in a tight wrapper, never a second control or a popup.
    const role = roleOf(el, getComputedStyle(el));
    const field = ['textbox', 'combobox', 'checkbox', 'searchbox', 'radio', 'switch'].includes(role) || el.tagName === 'SELECT';
    if (!field && !['button', 'clickable', 'link'].includes(role)) return false;
    let box = up(el);
    // A picker may wrap its input in padding beside the drawn placeholder.
    if (field && box && !within(box, hit) && !box.matches(CONTROL)) box = up(box);
    if (!box || box === el.ownerDocument.body || !within(box, hit)) return false;
    const b = el.getBoundingClientRect(), w = box.getBoundingClientRect();
    if (!w.width || !w.height || w.width > b.width + (field ? 64 : 32) || w.height > b.height + 32 || b.width > 520 || b.height > 120) return false;
    if (hit === box) return getComputedStyle(el).pointerEvents === 'none' && !box.matches(CONTROL + ',dialog,[role],[tabindex],[popover]');
    let layer = hit;
    for (let n = hit; n !== box; n = up(n)) {
      if (layers) layers.push(n);
      if (n.matches(CONTROL + ',label,dialog,[role],[tabindex],[popover],[contenteditable],[jsaction]') ||
          /^(fixed|sticky)$/.test(getComputedStyle(n).position)) return false;
      layer = n;
    }
    const r = layer.getBoundingClientRect();
    const bounds = field ? w : b;
    if (r.left < bounds.left - 2 || r.top < bounds.top - 2 || r.right > bounds.right + 2 || r.bottom > bounds.bottom + 2) return false;
    const words = clip(layer.innerText || layer.textContent, 160);
    if (field || !words) return true;
    const name = nameOf(el, role);
    return !!name && (words === name || (words.startsWith(name + ' ') && !/\p{L}/u.test(words.slice(name.length))));
  }
  function ownAt(el, px, py) {
    const top = topAt(el, px, py);
    return !!top && owns(el, top);
  }
  // A scripted caption can forward the press. Match the whole name, including
  // at event time, and keep separately actionable elements out.
  function sameCaption(el, layers) {
    const layer = layers[layers.length - 1];
    if (!layer) return false;
    const words = clip(layer.innerText || layer.textContent, 121);
    if (!words || words.endsWith('…') || words !== nameOf(el, roleOf(el, getComputedStyle(el)))) return false;
    const named = '[aria-label],[aria-labelledby],[alt]';
    if (layer.matches(named) || layer.querySelector(CONTROL + ',label,dialog,[role],[tabindex],[popover],[contenteditable],[jsaction],' + named)) return false;
    // A tooltip repeating the caption doesn't introduce another action.
    for (const n of [layer, ...layer.querySelectorAll('[title]')]) {
      if (n.hasAttribute('title') && clip(n.getAttribute('title'), 121) !== words) return false;
    }
    return true;
  }
  // A custom checkbox can draw its tick on an unnamed sibling and toggle the
  // native box from that sibling's listener. Keep the same hit path guard.
  function drawnTick(el, layers) {
    if (!el.matches('input[type=checkbox],input[type=radio]') || !layers.length) return false;
    const mark = layers[layers.length - 1];
    if (mark.parentElement !== el.parentElement || mark.textContent.trim()) return false;
    const named = '[aria-label],[aria-labelledby],[title],[alt],[role],[tabindex],a[href],button,input,select,textarea';
    if (mark.matches(named) || mark.querySelector(named)) return false;
    const b = el.getBoundingClientRect(), r = mark.getBoundingClientRect();
    return r.width <= 48 && r.height <= 48 && r.left >= b.left - 8 && r.right <= b.right + 8 &&
      r.top >= b.top - 8 && r.bottom <= b.bottom + 8;
  }
  // Places to click an element, best first: on its own text (the widest runs), then across it.
  function spots(el, b) {
    if (b.width * b.height <= 400) return [];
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
  function spotsOf(r) {
    const el = handle(get(r)), o = offset(el), b = el.getBoundingClientRect();
    // Small controls only have a centre. It can move as the page settles.
    const x = b.left + b.width / 2, y = b.top + b.height / 2;
    if (b.width * b.height <= 400) return b.width && b.height && ownAt(el, x, y) ? [[Math.round(x + o.x), Math.round(y + o.y)]] : [];
    return spots(el, b).slice(0, 14).map(([px, py]) => [Math.round(px + o.x), Math.round(py + o.y)]);
  }
  function stillOn(r, px, py) { const el = handle(get(r)), o = offset(el); return ownAt(el, px - o.x, py - o.y) && !overAt(el, px - o.x, py - o.y); }
  // Something over the frame el is in, at el's point there: what it is ('' when nothing is).
  function overAt(el, x, y) {
    for (let w = el.ownerDocument.defaultView; w && w !== window && w.frameElement; w = w.parent) {
      const fr = w.frameElement, b = fr.getBoundingClientRect();
      x += b.left + fr.clientLeft; y += b.top + fr.clientTop;
      const top = topAt(fr, x, y);
      if (top && top !== fr && !within(top, fr) && !within(fr, top)) return describe(top);
    }
    return '';
  }
  // What lies over el, by something one can find: a bare layer's own words are those of the box around it (a pop-up's).
  function coverOf(top, el) {
    for (let n = top; n && n !== document.body && !within(n, el); n = up(n)) { const d = describe(n); if (/\s/.test(d)) return d; }
    return describe(top);
  }
  // What to press for an element: itself, or the label standing for a box the site hides.
  const handle = (el) => standIn(el) || el;
  // Where el's document starts in this window (it may be in a frame of the same site).
  function offset(el) {
    let x = 0, y = 0;
    for (let w = el.ownerDocument.defaultView; w && w !== window && w.frameElement; w = w.parent) {
      const f = w.frameElement.getBoundingClientRect();
      x += f.left + w.frameElement.clientLeft; y += f.top + w.frameElement.clientTop;
    }
    return { x, y };
  }

  function point(r) {
    const self = get(r), el = handle(self);
    el.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' });
    const b = el.getBoundingClientRect();
    if (!b.width && !b.height) throw new Error(r + ' takes no space on screen, so it can\'t be clicked. Try a nearby element.');
    let x = b.left + b.width / 2, y = b.top + b.height / 2;
    // The middle of a big element (a mail row) can be a smaller control inside it (a label chip with
    // a remove button that shows on hover): aim at the element's own longest text instead (the
    // subject), away from anything inside it that acts on its own.
    const sp = spots(el, b);
    if (sp.length) { x = sp[0][0]; y = sp[0][1]; }
    let covered = '';
    const top = topAt(el, x, y);
    if (top && !owns(el, top) && !within(top, el)) covered = coverOf(top, el);
    covered = covered || overAt(el, x, y);
    const o = offset(el);
    return { x: Math.round(x + o.x), y: Math.round(y + o.y), desc: describe(self), covered };
  }

  // Before and after a press: whether it can be pressed at all, and a box's tick.
  function state(r) {
    const el = get(r), role = roleOf(el, getComputedStyle(el));
    return { off: el.matches(':disabled'), says: el.getAttribute('aria-disabled') === 'true', file: el.tagName === 'INPUT' && el.type === 'file', many: !!el.multiple,
      on: ['checkbox', 'radio', 'switch', 'menuitemcheckbox', 'menuitemradio'].includes(role) ? (typeof el.checked === 'boolean' && /^(checkbox|radio)$/.test(el.type) ? el.checked : el.getAttribute('aria-checked') === 'true') : null };
  }
  // A control's own words, for asking the user about it. link: it only goes to another page.
  function label(r) {
    const el = get(r), role = roleOf(el, getComputedStyle(el)) || '';
    return { name: nameOf(el, role) || clip(el.innerText || el.textContent, 60), link: role === 'link' && !!hrefOf(el) && !/^#/.test(el.getAttribute('href')), sig: sigOf(el), ref: ref(el) };
  }
  /* What a control is, to tell right before it's pressed that it's still that: its page, its own words, and the
     words around it (its row's, else those just by it). A page can keep an element and make it another one. */
  // As words, with times and counts down in one form (12 seconds → 12s).
  const wordsOf = (x) => String(x || '').replace(/\bjust now\b/gi, '0m ago').replace(/\b(an?|one) (minute|second) ago\b/gi, '1$2 ago')
    .replace(/(\d+)\s*(seconds?|secs?|s|minutes?|mins?|m)\b/gi, (m, n, u) => n + u[0].toLowerCase()).split(/\s+/).filter(Boolean).slice(0, 80);
  function said(n, but) {
    let out = '';
    const w = n.ownerDocument.createTreeWalker(n, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
    while (w.nextNode() && out.length < 1500) {
      const c = w.currentNode, e = c.nodeType === 1 ? c : c.parentElement;
      if (!e || e === but || but.contains(e) || vaulted.has(e) || e.closest('script, style, svg, [role=tooltip]')) continue;
      if (c.nodeType === 3) { if (!e.closest('select, textarea')) out += ' ' + c.data; }
      else if (e.tagName === 'SELECT') out += ' ' + (e.selectedOptions[0] ? e.selectedOptions[0].text : '');
      else if (e.tagName === 'TEXTAREA' || (e.tagName === 'INPUT' && !/^(password|hidden|checkbox|radio|file|submit|button|image)$/.test(e.type))) out += ' ' + e.value;
      else if (e.tagName === 'IMG') out += ' ' + e.alt;
    }
    return wordsOf(out);
  }
  // Its row: a list's or a table's, or one of several boxes of a kind beside each other.
  const isRow = (n) => n.matches('li, tr, [role=row], [role=listitem], [role=option], article')
    || (!!n.parentElement && n.parentElement !== n.ownerDocument.documentElement && Array.from(n.parentElement.children).some((k) => k !== n && k.tagName === n.tagName && k.className === n.className && k.childElementCount > 0));
  function aroundOf(el) {
    for (let n = up(el), i = 0; n && n.parentElement && n !== el.ownerDocument.body && i < 12; n = up(n), i++) if (isRow(n)) { const t = said(n, el); if (t.length) return t; }
    for (let n = up(el), i = 0; n && n !== el.ownerDocument.body && i < 5; n = up(n), i++) { const t = said(n, el); if (t.length) return t.join(' ').length > 200 ? [] : t; }
    return [];
  }
  function ownOf(el) {
    const role = roleOf(el, getComputedStyle(el)) || '', name = nameOf(el, role) || el.innerText || el.textContent;
    const hint = el.placeholder && clip(el.placeholder, 120) === name; // a field known by its hint: that may change by itself
    return { page: el.ownerDocument.defaultView.performance.timeOrigin, role: el.tagName + ' ' + role, name: wordsOf(hint ? 'field ' + (el.name || el.id) : name), href: role === 'link' ? el.getAttribute('href') || '' : '' };
  }
  // Some words change by themselves (a price, a count of people): how often those around the control asked about did.
  let watched = null;
  function watch(el) {
    if (watched && watched.el === el) return;
    if (watched) clearInterval(watched.timer);
    const w = watched = { el, last: aroundOf(el).join(' '), times: 0, until: Date.now() + 600000 };
    w.timer = setInterval(() => {
      if (!el.isConnected || Date.now() > w.until) { clearInterval(w.timer); return; }
      const now = aroundOf(el).join(' ');
      if (now !== w.last) { w.last = now; w.times++; }
    }, 200);
  }
  function sigOf(el) { watch(el); return Object.assign(ownOf(el), { around: aroundOf(el), at: Date.now() }); }
  // A clock or a count down that went on about as long as it has been.
  function onTime(a, b, secs) {
    const v = (x) => { const c = /^\(?(?:(\d+):)?(\d+):(\d\d)\)?[.,]?$/.exec(x), u = /^\(?(\d+)([sm]?)\)?[.,]?$/.exec(x); return c ? [(+c[1] || 0) * 3600 + c[2] * 60 + +c[3], 's'] : u && (u[2] || /^\(/.test(x)) ? [+u[1], u[2] || 's'] : null; };
    const p = v(a), q = v(b);
    return !!p && !!q && p[1] === q[1] && Math.abs(p[0] - q[0]) <= (p[1] === 'm' ? secs / 60 + 1 : secs + 2);
  }
  // '' the same (but for time going by), 'ticks' only numbers differ, 'other'.
  function differs(was, now, secs) {
    if (was.length !== now.length) return 'other';
    const bare = (x) => x.replace(/\d[\d.,]*/g, '#');
    let r = '';
    for (let i = 0; i < was.length; i++) if (was[i] !== now[i] && !onTime(was[i], now[i], secs)) { if (bare(was[i]) !== bare(now[i]) || !/\d\.\d|[%$€£¥:]|\d[sm]\b/.test(was[i])) return 'other'; r = 'ticks'; } // (a plain number may be an order's)
    return r;
  }
  // Is el still what sig says? '' yes, 'ticks' (a number by it changed: maybe by itself, look again), 'other' no.
  // under: with the pointer on it, which can add to its row and change where a link says it goes. own: its own words only.
  function stillIs(el, sig, under, own) {
    const now = ownOf(el), secs = (Date.now() - sig.at) / 1000;
    if (now.page !== sig.page || now.role !== sig.role || (now.href !== sig.href && !under) || differs(sig.name, now.name, secs)) return 'other';
    if (own || !sig.around.length) return '';
    const by = aroundOf(el);
    let d = differs(sig.around, by, secs);
    if (d === 'other' && under) { let i = 0; for (const x of by) if (i < sig.around.length && (x === sig.around[i] || onTime(sig.around[i], x, secs))) i++; if (i === sig.around.length) d = ''; }
    return d === 'ticks' && watched && watched.el === el && watched.times > 1 ? '' : d;
  }
  /* The press itself: until disarm, one that lands on anything but this control is stopped before the page sees it.
     → '' ready, or why not: 'ticks', 'other', 'gone', 'moved' (something else is at that point), 'covered' by another control. */
  const CONTROL = 'a[href], button, input, select, textarea, summary, [role=button], [role=link], [role=menuitem], [role=tab], [role=option], [role=checkbox], [role=radio], [role=switch], [onclick]';
  let armed = null;
  function disarm() { if (!armed) return false; const a = armed; armed = null; clearTimeout(a.timer); for (const [w, f] of a.on) for (const k of PRESS) try { w.removeEventListener(k, f, true); } catch (e) { /* gone */ } return a.stopped; }
  const PRESS = ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click', 'dblclick', 'auxclick', 'contextmenu'];
  function hold(pairs) { disarm(); const a = armed = { on: pairs, stopped: false, timer: setTimeout(disarm, 5000) }; for (const [w, f] of pairs) for (const k of PRESS) w.addEventListener(k, f, true); return a; }
  const stop = (e) => { e.preventDefault(); e.stopImmediatePropagation(); if (armed) armed.stopped = true; };
  function arm(r, sig, x, y, covered) {
    let el = null;
    try { el = get(r); } catch (e) { /* drawn anew: the very same one at this point will do */
      let n = document.elementFromPoint(x, y);
      if (n) n = topAt(n, x, y) || n;
      for (let i = 0; n && i < 8 && !el; i++, n = up(n)) { const now = ownOf(n); if (now.role === sig.role && now.page === sig.page && now.href === sig.href && now.name.join(' ') === sig.name.join(' ') && aroundOf(n).join(' ') === sig.around.join(' ')) el = n; }
      if (!el) return 'gone';
    }
    const is = stillIs(el, sig, true);
    if (is) return is;
    const h = handle(el), o = offset(el), win = el.ownerDocument.defaultView;
    const layers = [], top = topAt(h, x - o.x, y - o.y);
    if (!top || overAt(h, x - o.x, y - o.y)) return covered ? 'covered' : 'moved';
    if (!owns(h, top, layers)) return covered ? { cover: coverOf(top, h) } : 'moved';
    const tick = drawnTick(h, layers), caption = sameCaption(h, layers);
    let down = false; // it was on it when pressed: what the page does from there on is its own
    const f = (e) => {
      if (down && armed && !armed.stopped) return;
      const hit = e.composedPath()[0], now = [];
      const on = hit && hit.nodeType === 1 && owns(h, hit, now) &&
        now.length === layers.length && now.every((n, i) => n === layers[i]) &&
        (!tick || drawnTick(h, now)) && (!caption || sameCaption(h, now));
      if (on && !(armed && armed.stopped) && stillIs(el, sig, true) !== 'other') down = true; else stop(e);
    };
    hold(win === window ? [[window, f]] : [[win, f], [window, stop]]);
    // A sibling that looks passive may have its own scripted click handler.
    return layers.length && !tick && !caption ? { layers: layers.map(ref), cover: coverOf(top, h) } : '';
  }
  // What Enter presses: the button or link that has focus, or the button that sends the form of
  // the field that has it (r: the field, else the one with focus).
  function enter(r) {
    let el = r ? get(r) : document.activeElement;
    while (!r && el && el.shadowRoot && el.shadowRoot.activeElement) el = el.shadowRoot.activeElement;
    if (!el || el === document.body) return null;
    if (/^(button|link|menuitem)$/.test(roleOf(el, getComputedStyle(el)) || '')) return label(ref(el));
    if (el.tagName !== 'INPUT' || !el.form) return null;
    const b = Array.from(el.form.elements).find((x) => /^(submit|image)$/.test(x.type) && !x.disabled);
    if (!b) return null;
    const l = label(ref(b));
    return Object.assign(l, { form: true }); // (what's said around it can change with what's typed)
  }

  function at(x, y) {
    let el = document.elementFromPoint(x, y);
    if (el) el = topAt(el, x, y) || el;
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

  // Kinds of field that take a whole value in one form only: they refuse anything else without a word.
  const WHOLE = { date: '2026-12-24', time: '14:30', 'datetime-local': '2026-12-24T14:30', month: '2026-12', week: '2026-W52', color: '#ff8800', range: 'a number' };
  // A field's value, when it may be read out.
  const readable = (el) => !vaulted.has(el) && el.type !== 'password' && !cardBox(el) && !keyBox(el);
  function setValue(r, value) {
    const el = get(r);
    const fire = () => { el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); };
    if (el.matches(':disabled')) throw new Error(describe(el) + " is disabled, so it can't be changed now. Something else on the page has to be done first.");
    if (el.tagName === 'SELECT') {
      const opts = Array.from(el.options), flat = (s) => String(s).replace(/\s+/g, ' ').trim().toLowerCase();
      const pick = (w) => opts.find((o) => o.value === w) || opts.find((o) => flat(o.text) === flat(w));
      const want = String(value);
      let got = [pick(want)];
      if (!got[0] && el.multiple) got = want.split(',').map((w) => pick(w.trim()));
      if (got.some((o) => !o)) throw new Error('No option ' + q(want) + '. Options: ' + opts.slice(0, 40).map((o) => q(o.text.trim())).join(', ') + (opts.length > 40 ? ' … and ' + (opts.length - 40) + ' more (find "<words>" finds one)' : ''));
      const shut = got.find((o) => o.disabled || (o.parentElement.tagName === 'OPTGROUP' && o.parentElement.disabled));
      if (shut) throw new Error('The option ' + q(shut.text.trim()) + " is disabled, so it can't be chosen.");
      if (el.multiple) for (const o of opts) o.selected = got.includes(o); else el.value = got[0].value;
      if (!el.multiple && !got[0].selected) got[0].selected = true; // another option has the same value
      const said = describe(el) + ' set to ' + got.map((o) => q(o.text.trim())).join(', ');
      fire();
      return said + (el.isConnected && !el.multiple && el.selectedOptions[0] !== got[0] ? ', but the page changed it to ' + q(((el.selectedOptions[0] || {}).text || '').trim()) : '');
    }
    if (el.type === 'checkbox' || el.type === 'radio') {
      const want = value === true || value === 1 || /^(true|on|yes|checked|1)$/i.test(String(value));
      if (el.type === 'radio' && !want && el.checked) throw new Error('A choice like ' + describe(el) + ' is undone by choosing another one.');
      if (el.checked !== want) el.click();
      if (el.checked !== want) throw new Error(describe(el) + ' is still ' + (el.checked ? 'checked' : 'unchecked') + ': the page undid it. Try click.');
      return describe(el) + (el.checked ? ' checked' : ' unchecked');
    }
    const plain = el.tagName === 'TEXTAREA' || (el.tagName === 'INPUT' && !/^(button|submit|reset|image|file|hidden)$/.test(el.type));
    if (!plain) throw new Error(el.type === 'file' ? 'That takes a file: use upload.' : 'That element has no value to set. Use click or type.');
    if (el.readOnly) throw new Error(describe(el) + ' is read-only: the page fills it in itself. If it opens a picker, click it and choose there.');
    const want = String(value);
    const proto = el.tagName === 'TEXTAREA' ? el.ownerDocument.defaultView.HTMLTextAreaElement.prototype : el.ownerDocument.defaultView.HTMLInputElement.prototype;
    const setter = Object.getOwnPropertyDescriptor(proto, 'value');
    const set = (v) => { if (setter && setter.set) setter.set.call(el, v); else el.value = v; };
    if (el.maxLength > 0 && want.length > el.maxLength) throw new Error(describe(el) + ' takes at most ' + el.maxLength + ' characters, and that is ' + want.length + '.');
    const was = el.value;
    set(want);
    const took = el.type === 'color' ? el.value === want.toLowerCase() : el.type === 'range' ? !isNaN(parseFloat(want)) : !want || el.value !== '';
    if (!took) { set(was); throw new Error(describe(el) + " didn't take " + q(clip(want, 60)) + '.' + (WHOLE[el.type] ? ' It takes a value like ' + WHOLE[el.type] + '.' : el.type === 'number' ? ' It takes a number, like 12.5.' : '')); }
    el.focus(); fire();
    const now = el.value, same = now === want || (el.type === 'number' && Number(now) === Number(want));
    const lim = el.type === 'range' && !same ? ' (it goes from ' + (el.min || 0) + ' to ' + (el.max || 100) + (el.step ? ', in steps of ' + el.step : '') + ')' : '';
    return describe(el) + ' set to ' + (same || !readable(el) ? q(clip(want, 60)) : q(clip(now, 60)) + lim);
  }
  // Before typing: what kind of field it is. set: it takes a whole value at once (a date).
  function typable(r) {
    const el = get(r);
    if (el.matches(':disabled')) throw new Error(describe(el) + " is disabled, so nothing can be typed in it now. Something else on the page has to be done first.");
    if (el.tagName === 'SELECT') throw new Error('That is a dropdown: use select with the option.');
    if (el.tagName === 'INPUT') {
      if (el.type === 'file') throw new Error('That takes a file: use upload.');
      if (/^(checkbox|radio|button|submit|reset|image)$/.test(el.type)) throw new Error(describe(el) + " isn't a field to type in. Use click.");
      if (WHOLE[el.type]) return { set: true };
    }
    if ((el.tagName === 'INPUT' || el.tagName === 'TEXTAREA') && el.readOnly) throw new Error(describe(el) + ' is read-only: the page fills it in itself. If it opens a picker, click it and choose there.');
    return { set: false };
  }
  // After clicking into a field: the cursor is in it (put there when the click didn't), so nothing
  // is typed into another one. Returns what it holds, to tell what the typing changed.
  function ready(r) {
    const el = get(r);
    const own = el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable;
    if (!own) return { held: null };
    const inIt = () => { const a = el.getRootNode().activeElement; return !!a && (within(el, a) || (el.isContentEditable && a.isContentEditable && within(a, el))); };
    if (!inIt()) el.focus();
    if (!inIt()) { const a = el.ownerDocument.activeElement; throw new Error("Couldn't put the cursor in " + describe(el) + (a && a !== el.ownerDocument.body ? ': ' + describe(a) + ' keeps it' : '') + '. Nothing was typed.'); }
    return { held: el.isContentEditable ? null : el.value };
  }
  // After typing: '' when it holds what was typed, else what it holds (or that it can't be told).
  function typed(r, held, want) {
    let el;
    try { el = get(r); } catch (e) { return ''; } // the page drew it again
    if (held === null || !(el.tagName === 'INPUT' || el.tagName === 'TEXTAREA')) return '';
    const flat = (s) => String(s).replace(/\s+/g, ' ').trim();
    if (!flat(want) || flat(el.value).includes(flat(want))) return '';
    if (!readable(el)) return el.value === held ? ' But what it holds didn’t change: the page didn’t take it.' : '';
    if (el.value === held) return held ? ' But it still holds ' + q(clip(held, 80)) + ': the page didn’t take it.' : ' But it’s empty now: the page took it away (into a tag, say) or didn’t accept it. Read the page.';
    return ' It holds ' + q(clip(el.value, 80)) + ' now' + (el.maxLength > 0 && el.value.length >= el.maxLength ? ' (it takes at most ' + el.maxLength + ' characters).' : '.');
  }

  // What a wheel turn at a point can move: the areas around it and the page, told apart after.
  let areas = [];
  function scrollMark(x, y) {
    areas = [];
    let t = document.elementFromPoint(x, y);
    if (t) t = topAt(t, x, y) || t;
    for (let n = t; n; n = up(n)) if (n !== document.body && n !== document.documentElement && (n.scrollHeight > n.clientHeight + 1 || n.scrollWidth > n.clientWidth + 1)) areas.push([n, n.scrollTop, n.scrollLeft]);
    const root = document.scrollingElement || document.documentElement;
    areas.push([root, root.scrollTop, root.scrollLeft]);
    return { frame: !!t && t.tagName === 'IFRAME' };
  }
  function scrollSaid() {
    const root = document.scrollingElement || document.documentElement;
    const m = areas.find(([n, y, x]) => Math.abs(n.scrollTop - y) > 0.5 || Math.abs(n.scrollLeft - x) > 0.5);
    if (!m) return '';
    const n = m[0], h = n === root ? window.innerHeight : n.clientHeight;
    const end = n.scrollTop + h >= n.scrollHeight - 2 ? ', its end' : n.scrollTop < 1 ? ', its start' : '';
    return (n === root ? 'The page is' : 'The area under the pointer (' + clip(describe(n), 60) + ') is') + ' at ' + Math.round(n.scrollTop) + ' of ' + n.scrollHeight + ' (' + h + ' tall' + end + ')';
  }

  function scrollTo(r) {
    const el = get(r);
    el.scrollIntoView({ block: 'center', behavior: 'instant' });
    return describe(el);
  }

  // all: the whole page, not only its main part. rest: how much was left out that way.
  function text(max, all) {
    const hosts = hostsIn();
    const main = all ? null : document.querySelector('main, [role=main], article');
    const body = document.body ? textIn(document.body, hosts) : '';
    const mainText = main ? textIn(main, hosts) : '';
    let s = mainText.length > 200 ? mainText : body;
    rest = s === body ? 0 : Math.max(0, body.trim().length - s.trim().length);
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

  let rest = 0;
  const left = () => rest;
  function present(o) {
    if (o.selector) return !!document.querySelector(o.selector);
    if (o.text) { const flat = (s) => s.replace(/\s+/g, ' ').toLowerCase(); return flat(document.body ? textIn(document.body, hostsIn()) : '').includes(flat(String(o.text)).trim()); }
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
  // The same for a frame from another site.
  function overFrame(n, x, y) {
    const el = deepAll(document).find((f) => f.tagName === 'IFRAME' && f.__pylFrame === n), top = el && topAt(el, x, y);
    return top && top !== el && !within(top, el) && !within(el, top) ? describe(top) : '';
  }
  function frameShow(n) {
    const el = deepAll(document).find((x) => x.tagName === 'IFRAME' && x.__pylFrame === n);
    if (el) { const b = el.getBoundingClientRect(); if (b.bottom < 0 || b.top > innerHeight || b.right < 0 || b.left > innerWidth) el.scrollIntoView({ block: 'nearest', behavior: 'instant' }); }
    return !!el;
  }
  window.__cb = { frameBox, overFrame, frameShow, tree, find, point, spotsOf, stillOn, at, arm, disarm: () => disarm(), armFrame: () => { hold([[window, stop]]); return ''; }, sig: (r) => sigOf(get(r)), still: (r, sig, own) => { let el; try { el = get(r); } catch (e) { return 'gone'; } return stillIs(el, sig, false, own); }, state, label, enter, select, setValue, typable, ready, typed, scrollMark, scrollSaid, left, scrollTo, text, present, viewport, inputs, fill, values, secret, describe: (r) => describe(get(r)), el: get };
}

module.exports = { PAGE_LIB: '(' + lib.toString() + ')();' };

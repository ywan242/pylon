'use strict';
// Pylon, used by an agent as the user uses it (pyl web pylon …): its pages opened, read, clicked and typed in,
// in a window of the agent's own that nobody sees (a screen, as a device has: screens.js). What it
// changes there is changed for everyone; what the user has on screen stays as it is.
//
// A page asks Pylon for things by name (pages-commands.js, pageCommand and command), so what an agent may press is
// decided there, whatever the button looks like: FREE goes on; NEVER is the user's alone, each with why;
// all else, also what is new and not listed here, asks the user on one card.

const list = (s) => new Set(s.trim().split(/\s+/));
// Looking, going somewhere, and what an agent may do with its own commands anyway.
const FREE = list(`
  prefs state side-hidden dock-high settings home svc-open apps-mine app-open app-get show-src add-conn conns conn-get conn-pace
  ws-list ws-here archived-list new-ws choose-conns new-agent ws-home ws-switch conns-filter conns-ws-check conn-check conn-open
  memo-set memo-get memo-open conn-setup-open conn-setup-aside conn-setup-seen task-how task-get task-drawn pane pane-keep pane-earlier pane-nav pane-open pane-menu pane-back pane-away float-size agent-open project-get project-jobs project-job project-job-open project-job-asked
  project-open project-play mem-get frame draft-held devices-state devices-open framed frame-act shot tasks-recent attach-card thing-pic thing-open attach-thumb
  attach-full attach-open cards-list apps-glance sheets-list share-get sheets-show sheet-open sheet-data sheet-op sheet-undo sheet-copy cal-state cal-show
  files-list shelf-list shelf-search shelf-open shelf-view shelf-rename shelf-files pin-items pin-open files-history files-undo files-pin files-search files-parts
  files-open files-close notes-search notes-list note-get note-save unsaved note-open notes-folder designs-list design-get design-change-point design-change-focus comment-show
  comment-point design-open videos-list video-cover video-get video-open dashboards-list dash-get dash-open dash-discard dash-tile-set dash-refresh dash-stop access-get hooks-list conn-hooks look-show look-open file-info
  task-pane-close task-doing task-show ask-writing needs-list needs-past needs-past-open agents-ready settings-get status cli-info memos open-conn open-list open-task vault-list privacy-info
  usage-get google-state account-state account-pylons account-cloud account-online project-online-open account-more setup-list about welcome-icon copy
  note-layout vbar-size overlay side-keys navigate back forward reload tab-select tab-close row-task-files devices-menu voice-times talk-ready site-suggest
  cloud-pylon-state cloud-pylon-open cloud-pylon-order cloud-pylon-back cloud-pylon-settings
  ws-memory agent-memory test-log move-able moves move-there move-left`);
const YES = 'That’s the user’s answer to give: Pylon asked them, not you.';
const WORDS = 'What’s sent there counts as the user’s own words. Write to an agent with pyl agents message, or say it in your answer.';
const SECRET = 'Passwords, keys and cards stay between the user and Pylon’s vault.';
const DOOR = 'Who gets into this Pylon is the user’s to say: pyl devices connect puts the code and the question on a card.';
const TERM = 'A terminal of Pylon’s runs outside your own limits. Run commands in your shell; for a server, pyl ssh.';
const NEVER = new Map([
  [YES, 'dash-keep prompt-answer task-answer task-signin task-pay task-key login-code login-tab google-begin google-cancel account-remove account-google account-ask account-again account-code account-new account-cancel account-out account-ways account-pylons-do cloud-pylon-do account-cloud-do account-online-do'],
  [WORDS, 'task-reply task-send-now crew-talk files-ask files-task dash-ask look-ask look-task-open design-task cal-task ws-start design-change-reply design-change-stop comment-undo app-comment conn-setup conn-setup-more project-fix talk-begin voice-start voice-soon voice-stop voice-take voice-level'],
  [SECRET, 'vault-reveal vault-copy vault-add vault-update cards-add cards-update cards-rules conn-secret conn-renew conn-key conn-ssh-password token-new'],
  [DOOR, 'device-offer device-phone device-answer device-offer-end device-link device-link-copy device-link-cancel device-link-join device-join device-join-end'],
  [TERM, 'term-open term-start term-input term-resize term-close task-run-cmd'],
].flatMap(([why, l]) => l.split(' ').map((c) => [c, why])));
// Settings that only change how Pylon looks and works; the others say what agents may do.
const LOOKS = list('theme uiText pageZoom tabsAt tabs newTab search suggest restoreTabs agent models efforts crewModel subagentModel panelHidden keepAwake yourName imageWith');

// Free where the agent works, asked elsewhere: what each is about is in `here` (operate-main.js, uiHere), as for pyl's own commands.
const HERE = list('agent-new project-new project-rename conn-rename conn-about row-task-rename conn-setup-go');

// → { ok }, { skip } (nothing done, nothing said), { no: why } or { ask }
function may(cmd, arg, here) {
  if (cmd === 'comments') { // (a draft goes along when the user sends theirs)
    const op = String((arg || {}).op || '');
    return ['get', 'open', 'pic', 'new-agent'].includes(op) ? { ok: true } : op === 'seen' ? { skip: true } : { no: WORDS };
  }
  if (HERE.has(cmd)) return here && here(cmd, arg || {}) ? { ok: true } : { ask: true };
  if (NEVER.has(cmd)) return { no: NEVER.get(cmd) };
  if (cmd === 'settings-set') return LOOKS.has(String((arg || {}).key).split('.')[0]) ? { ok: true } : { ask: true };
  return FREE.has(cmd) ? { ok: true } : { ask: true };
}
// A menu's lines act by themselves, not by a name a page asks with: those that only open or name something go on.
const mayPick = (label) => /^(open|rename|show|copy|new|pin|unpin|reload|back|forward|sort|view)\b/i.test(String(label || '').trim());

/* ---------- What's on a page, and acting on it (runs in the page) ---------- */
function inPage(what, a, b, c) {
  const W = window.__ui || (window.__ui = { refs: new Map(), of: new WeakMap(), n: 0, pre: '' });
  const seen = (e) => { const r = e.getBoundingClientRect(), s = getComputedStyle(e); return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && !(s.opacity === '0' && s.pointerEvents === 'none'); };
  const flat = (s) => String(s || '').replace(/\s+/g, ' ').trim();
  const hid = (e) => e.type === 'password' || e.autocomplete === 'one-time-code'; // (never said what's in it)
  const CTL = 'button, a[href], input, textarea, select, summary, [role=button], [role=switch], [role=tab], [role=checkbox], [role=menuitem], [contenteditable=true], [contenteditable=""], [data-do], [data-act], [tabindex]:not([tabindex="-1"]), .trow, .row[data-id]';
  const row = (e) => { const r = e.closest('.row, li, label'); const t = r && (r.querySelector('.t') || r); return t ? flat(t.innerText).slice(0, 80) : ''; };
  const name = (e) => flat(e.getAttribute('aria-label') || (/^(INPUT|TEXTAREA|SELECT)$/.test(e.tagName) ? (e.labels && e.labels[0] && e.labels[0].innerText) || e.placeholder : e.innerText) || e.title || row(e)).slice(0, 120);
  const kind = (e) => e.getAttribute('role') || ({ A: 'link', INPUT: e.type === 'checkbox' || e.type === 'radio' ? e.type : 'field', TEXTAREA: 'field', SELECT: 'choice', SUMMARY: 'button' }[e.tagName] || (e.isContentEditable ? 'field' : 'button'));
  const ref = (e) => { let n = W.of.get(e); if (!n) { n = ++W.n; W.of.set(e, n); W.refs.set(n, e); } return `ref_${W.pre}${n}`; };
  const state = (e) => {
    const s = [];
    if (e.disabled || e.getAttribute('aria-disabled') === 'true') s.push('off limits now');
    const on = e.getAttribute('aria-checked') || e.getAttribute('aria-pressed') || (/^(checkbox|radio)$/.test(e.type) ? String(e.checked) : '');
    if (on) s.push(on === 'true' ? 'on' : 'off');
    if (e.getAttribute('aria-selected') === 'true' || e.getAttribute('aria-current')) s.push('chosen');
    if (e.tagName === 'SELECT') s.push(`now “${flat((e.selectedOptions[0] || {}).text)}”, of: ${[...e.options].map((o) => flat(o.text)).join(' | ').slice(0, 400)}`);
    else if (kind(e) === 'field') { const v = hid(e) ? (e.value ? '(filled in)' : '') : flat(e.isContentEditable ? e.innerText : e.value).slice(0, 200); s.push(v ? `“${v}”` : 'empty'); }
    return s.length ? ` (${s.join(', ')})` : '';
  };
  const keys = (at, k) => {
    const p = k.split('+'), key = p.pop(), m = (x) => p.some((y) => x.test(y)), o = { key: { esc: 'Escape', return: 'Enter', space: ' ' }[key.toLowerCase()] || key, bubbles: true, cancelable: true, composed: true, metaKey: m(/^(cmd|command|meta)$/i), ctrlKey: m(/^(ctrl|control)$/i), shiftKey: m(/^shift$/i), altKey: m(/^(alt|option)$/i) };
    const go = at.dispatchEvent(new KeyboardEvent('keydown', o));
    if (go && o.key === 'Enter' && /^(BUTTON|A|SUMMARY)$/.test(at.tagName)) at.click(); // (a made-up key presses nothing by itself)
    at.dispatchEvent(new KeyboardEvent('keyup', o));
  };
  // A dialog's words: its fields with what's in them, not a choice's every option, nor its buttons.
  const says = (o) => {
    const out = [], walk = (n) => {
      if (n.nodeType === 3) { out.push(n.nodeValue); return; }
      if (n.nodeType !== 1 || !seen(n) && getComputedStyle(n).display !== 'contents' || /^(BUTTON|SVG|svg|STYLE|SCRIPT)$/.test(n.tagName)) return;
      if (/^(INPUT|TEXTAREA|SELECT)$/.test(n.tagName)) { const v = hid(n) ? '' : n.type === 'checkbox' || n.type === 'radio' ? (n.checked ? 'on' : 'off') : n.tagName === 'SELECT' ? (n.selectedOptions[0] || {}).text : n.value; out.push(v ? `“${flat(v).slice(0, 120)}”` : '(empty)'); return; }
      for (const c of n.childNodes) walk(c);
      if (!/^inline/.test(getComputedStyle(n).display)) out.push('\n');
    };
    walk(o);
    return out.join('').split('\n').map(flat).filter(Boolean).join(' · ');
  };
  // What a press is about, for the user's card: what its menu or dialog says, or its row.
  const about = (e) => { const o = e.closest('[role=menu], [role=dialog], dialog, #rowMenu, .sheet'); return o && !o.matches('[role=menu], #rowMenu') ? says(o).slice(0, 400) : o ? W.opener || '' : form(e) || row(e); }; // (a menu: what it was opened on)
  // Beside a field, or in its form: what's filled in there. A switch: which way it goes.
  const form = (e) => {
    const on = e.getAttribute('aria-checked') || e.getAttribute('aria-pressed') || (e.type === 'checkbox' ? String(e.checked) : '');
    if (on) return `${row(e) || name(e)}: ${on === 'true' ? 'on → off' : 'off → on'}`;
    const typed = 'textarea, select, input:not([type=checkbox]):not([type=radio]):not([type=button]):not([type=submit]):not([type=hidden])';
    let o = e.matches(typed) ? e : null;
    for (let x = e.parentElement, n = 0; !o && x && x !== document.body && n < 6; x = x.parentElement, n++) if ([...x.querySelectorAll(typed)].some(seen)) o = x;
    if (!o) return '';
    return [...(o === e ? [e] : o.querySelectorAll(typed))].filter(seen).slice(0, 8).map((x) => {
      const v = hid(x) ? '(hidden)' : x.tagName === 'SELECT' ? (x.selectedOptions[0] || {}).text : x.value, was = x.tagName === 'SELECT' || hid(x) ? '' : x.defaultValue;
      return `${name(x)}: ${was && was !== v ? `“${flat(was).slice(0, 150)}” → ` : ''}${v ? `“${flat(v).slice(0, 300)}”` : '(empty)'}`;
    }).join('\n');
  };
  if (what === 'key') {
    const at = document.activeElement || document.body, none = at === document.body || at === document.documentElement;
    const box = none && [...document.querySelectorAll('dialog[open], [role=dialog], [role=menu]')].filter(seen).pop();
    setTimeout(() => keys(at, a), 0);
    return { label: none || !name(at) ? a : `${a}, on ${name(at)}`, row: box ? about(box) : none ? '' : about(at) };
  }
  if (what === 'scroll') {
    const box = [...document.querySelectorAll('*')].filter((e) => e.scrollHeight > e.clientHeight + 40 && /auto|scroll/.test(getComputedStyle(e).overflowY) && seen(e)).sort((x, y) => y.clientHeight * y.clientWidth - x.clientHeight * x.clientWidth)[0] || document.scrollingElement;
    box.scrollBy(0, (a === 'up' ? -0.8 : 0.8) * box.clientHeight); return { label: a, row: '' };
  }
  const all = () => [...document.querySelectorAll(CTL)].filter(seen);
  if (what === 'read') {
    W.pre = a || ''; // the letter of its numbers: s beside a conversation, p the left panel
    for (const [n, e] of W.refs) if (!e.isConnected) W.refs.delete(n);
    const out = [];
    let line = '';
    const end = () => { const t = flat(line); if (t) out.push(t); line = ''; };
    const walk = (n) => {
      if (n.nodeType === 3) { line += n.nodeValue; return; }
      if (n.nodeType !== 1 || /^(SCRIPT|STYLE|SVG|svg|TEMPLATE|NOSCRIPT)$/.test(n.tagName)) return;
      const s = getComputedStyle(n);
      if (s.display === 'none' || s.visibility === 'hidden' || (s.opacity === '0' && s.pointerEvents === 'none')) return;
      if (n.matches(CTL) && seen(n)) {
        end();
        const inner = [...n.querySelectorAll(CTL)].filter(seen), own = name(n);
        out.push(`- ${kind(n)} "${own}" [${ref(n)}]${state(n)}`);
        for (const x of inner) out.push(`  - ${kind(x)} "${name(x)}" [${ref(x)}]${state(x)}`);
        return;
      }
      const block = !/^inline/.test(s.display);
      if (block) end();
      for (const c of n.childNodes) walk(c);
      if (block) end(); else line += ' ';
    };
    walk((b && document.getElementById(b)) || document.body);
    end();
    return out.join('\n');
  }
  // For a picture: each button's number beside it, there only while it's taken.
  if (what === 'marks' || what === 'unmark') {
    const old = document.getElementById('__uimarks');
    if (old) old.remove();
    if (what === 'unmark') return true;
    W.pre = a || '';
    const box = document.createElement('div');
    box.id = '__uimarks'; box.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:2147483647';
    for (const e of all()) {
      const r = e.getBoundingClientRect();
      if (r.bottom < 0 || r.top > innerHeight || r.right < 0 || r.left > innerWidth) continue;
      const m = document.createElement('span');
      m.textContent = ref(e).slice(4);
      m.style.cssText = `position:absolute;left:${Math.max(0, r.left - 4)}px;top:${Math.max(0, r.top - 6)}px;font:600 10px/14px -apple-system,sans-serif;padding:0 4px;border-radius:4px;background:#c2410c;color:#fff`;
      box.append(m);
    }
    document.body.append(box);
    return true;
  }
  // By its number, or its words: exactly those first, then the only one with them in it.
  const want = String(a), num = /^ref_[sp]?(\d+)$/.exec(want);
  let e = null;
  if (num) { e = W.refs.get(Number(num[1])); if (!e || !e.isConnected) return { none: `${want} isn’t on the page any more: read it again.` }; }
  else {
    const low = flat(want).toLowerCase(), l = all().filter((x) => what !== 'type' || kind(x) === 'field');
    let hit = l.filter((x) => name(x).toLowerCase() === low);
    if (!hit.length) hit = l.filter((x) => name(x).toLowerCase().includes(low) || row(x).toLowerCase() === low);
    hit = hit.filter((x) => !hit.some((y) => y !== x && x.contains(y)));
    if (!hit.length) return { none: `Nothing to ${what === 'type' ? 'type in' : 'press'} here says “${want}”.` };
    if (hit.length > 1) return { none: `${hit.length} here say “${want}”. By ref: ${hit.slice(0, 8).map((x) => `${ref(x)} ${name(x).slice(0, 50)}${row(x) && row(x) !== name(x) ? ` (${row(x).slice(0, 50)})` : ''}`).join(', ')}.` };
    [e] = hit;
  }
  if (!seen(e)) return { none: 'That isn’t on the page now: read it again.' };
  if (e.disabled) return { none: `“${name(e)}” can’t be pressed now.` };
  e.scrollIntoView({ block: 'center' });
  const said = about(e), label = c && c.submit ? `Enter, on ${name(e)}` : name(e);
  if (what === 'click') {
    if (!e.closest('[role=menu], #rowMenu')) W.opener = name(e);
    const r = e.getBoundingClientRect(), o = { bubbles: true, cancelable: true, composed: true, view: window, button: 0, detail: 1, clientX: r.x + r.width / 2, clientY: r.y + r.height / 2 };
    setTimeout(() => {
      for (const [T, t] of [[PointerEvent, 'pointerdown'], [MouseEvent, 'mousedown'], [PointerEvent, 'pointerup'], [MouseEvent, 'mouseup']]) e.dispatchEvent(new T(t, Object.assign({ buttons: /down/.test(t) ? 1 : 0 }, o)));
      if (e.focus) e.focus({ preventScroll: true });
      const dots = b && (e.querySelector('[data-rmenu]') || (e.parentElement && e.parentElement.querySelector('[data-rmenu]'))); // the row's ⋯, there only with the mouse on it
      if (dots) dots.click(); else if (b) e.dispatchEvent(new MouseEvent('contextmenu', Object.assign({}, o, { button: 2 }))); else e.click();
    }, 0);
    return { label, row: said };
  }
  if (what === 'type') {
    if (hid(e)) return { none: 'A password is typed by the user, or by Pylon from its vault.' };
    e.focus();
    if (e.tagName === 'SELECT') return { none: 'That’s a choice: use select.' };
    const clear = c && c.clear, whole = clear || e.isContentEditable ? b : e.value + b;
    if (e.isContentEditable) { const l = document.getSelection(); l.selectAllChildren(e); if (!clear) l.collapseToEnd(); document.execCommand('insertText', false, b); }
    else { if (clear) e.select(); else try { e.setSelectionRange(e.value.length, e.value.length); } catch (x) { /* not a text field */ } if (!document.execCommand('insertText', false, b) || e.value !== whole) { Object.getOwnPropertyDescriptor(Object.getPrototypeOf(e), 'value').set.call(e, whole); e.dispatchEvent(new Event('input', { bubbles: true })); } }
    if (c && c.submit) setTimeout(() => keys(e, 'Enter'), 0); else e.dispatchEvent(new Event('change', { bubbles: true }));
    return { label, row: said };
  }
  if (what === 'select') {
    const opt = e.options && [...e.options].find((x) => flat(x.text).toLowerCase() === flat(b).toLowerCase());
    if (!opt) return { none: e.options ? `“${label}” has: ${[...e.options].map((x) => flat(x.text)).join(' | ')}.` : 'That isn’t a choice: use click.' };
    e.value = opt.value; e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true }));
    return { label, row: said };
  }
  return { none: 'Unknown.' };
}
const code = (...a) => `(${inPage})(${a.map((x) => JSON.stringify(x === undefined ? null : x)).join(', ')})`;

// The place an agent has here (as home.js's Seat for a device): no connection, nobody looking at it.
// Menus and questions that would come up on the user's Mac wait here for the agent.
class Place {
  constructor(id, task, name) {
    Object.assign(this, { id, task, name, agent: true, screen: null, on: true, size: [1280, 900], focused: false, used: Date.now(), link: { isOpen: false }, slept: new Set() });
    this.menu = null; this.box = null; // { items | buttons, done }
    this.waits = 0; this.no = ''; this.last = ''; this.yes = 0; this.from = ''; // questions to the user under way; why something was refused; what was pressed; when they said yes to a menu's line; what the page asked for last
  }
  inUse() { return false; }
  out() {}
  draft() { return ''; }
  drafts() {}
  ask(fn, d) {
    if (fn === 'popup') return new Promise((r) => { if (this.menu) this.menu.done(null); this.menu = { items: d.items, from: this.from, done: (p) => { this.menu = null; r(p); } }; });
    if (fn === 'box') return new Promise((r) => { if (this.box) this.box.done(-1); const yes = Date.now() - this.yes < 3000; this.yes = 0; this.box = { d, yes, done: (i) => { this.box = null; r({ response: i < 0 ? d.cancelId || 0 : i, checkboxChecked: false }); } }; });
    if (fn === 'open-files' || fn === 'save-file') this.no = 'That chooses a file on the user’s Mac. Bring files in with pyl files add.';
    return Promise.reject(new Error('Not in an agent’s window.'));
  }
}
const lines = (items, at) => items.flatMap((i) => (i.t === 'separator' || !i.l ? [] : [Object.assign({ path: i.p, say: at ? `${at} › ${i.l}` : i.l }, i)].concat(i.s ? lines(i.s, i.l) : [])));

module.exports = { may, mayPick, code, Place, lines, FREE, NEVER, HERE };

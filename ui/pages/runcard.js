'use strict';
// A command an agent suggests, in its answer (docs/DESIGN-SYSTEM.md, "A command to run"; drawn in the design "The command card,
// lighter"), on the Mac (task.js) and the phone (phone/app.js) alike: a light card with Run while it waits, and one row without
// a frame from the moment it runs. Below, how one becomes the other.
const RUN_LINES = 5; // a script longer than this shows its first lines, one fewer, and how many more there are
const runEsc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const runSvg = (d, w = 1.3) => `<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const RUN_ICON = {
  copy: runSvg('<rect x="5.5" y="5.5" width="8" height="8" rx="1.5"/><path d="M10.5 5.5V4A1.5 1.5 0 0 0 9 2.5H4A1.5 1.5 0 0 0 2.5 4v5A1.5 1.5 0 0 0 4 10.5h1.5"/>'),
  again: runSvg('<path d="M12.8 9.2A5 5 0 1 1 12.3 5.4"/><path d="M12.9 2.6v3h-3"/>'),
  done: runSvg('<path d="M3.5 8.5l3 3 6-7"/>', 1.5), failed: runSvg('<path d="M4.5 4.5l7 7M11.5 4.5l-7 7"/>', 1.5),
  stopped: runSvg('<rect x="4.5" y="4.5" width="7" height="7" rx="1.5" fill="currentColor" stroke="none"/>'),
  running: '<span class="rcspin"></span>', waiting: '<span class="rcdot"></span>',
};
const RUN_SAYS = { running: 'Running', waiting: 'Waiting for you', done: 'Done', failed: 'Failed', stopped: 'Stopped' };
// In a row, the command in one line; going to a folder first says nothing about what it does.
const runLine = (cmd) => { const l = String(cmd).replace(/\s+/g, ' ').trim(); return l.replace(/^cd (?:"[^"]*"|'[^']*'|(?:\\.|[^\s;&|"'\\])+) && (?=\S)/, ''); };
// All of it, as it was written: a line wraps between words.
const runWords = (text) => text.replace(/\t/g, '  ').split(/(\s+)/).map((w) => (!w || /^\s/.test(w) ? w : `<span class="w">${runEsc(w)}</span>`)).join('');
const runIcon = (kind, name, attrs) => `<button class="rcicon" ${attrs} aria-label="${name}" title="${name}">${RUN_ICON[kind]}</button>`;

// o: { shown, cmd, state ('': not run yet, or one of RUN_SAYS), open, wait (Run was pressed), when: what stands after the command
// (html), tip, copy, run, act: (html: what a running one has), more, out (html, under it when it's open) }; copy, run and more are
// the attributes that say what those buttons do. → { look: card | more | row | open, html }
function runHtml(o) {
  if (!o.state) {
    const l = o.shown.split('\n'), left = l.length > RUN_LINES && !o.open ? l.length - RUN_LINES + 1 : 0;
    return { look: o.open ? 'more' : 'card', html: `<div class="rcwords">${runWords(left ? l.slice(0, -left).join('\n') : o.shown)}${left ? `<button class="rcmore" ${o.more}>${left} more lines</button>` : ''}</div><span class="rcbtns">${runIcon('copy', 'Copy', o.copy)}<button class="rcgo" ${o.run}${o.wait ? ' disabled' : ''}>Run</button></span>` };
  }
  const on = o.state === 'running' || o.state === 'waiting';
  return { look: o.open ? 'open' : 'row', html: `<div class="rcline"><span class="rcsign ${o.state}" role="img" aria-label="${RUN_SAYS[o.state]}">${RUN_ICON[o.state]}</span><span class="rcwords" ${o.more} role="button" tabindex="0" aria-expanded="${!!o.open}"${o.tip ? ` title="${runEsc(o.tip)}"` : ''}>${o.open ? runWords(o.shown) : runEsc(runLine(o.cmd))}</span>${o.when ? `<span class="rcwhen">${o.when}</span>` : ''}${o.open ? runIcon('copy', 'Copy', o.copy) : ''}${on ? o.act : runIcon('again', 'Run again', `${o.run}${o.wait ? ' disabled' : ''}`)}</div>${o.open && o.out ? o.out : ''}` };
}
// Copied: its sign says so for a moment.
function runCopied(b) { b.innerHTML = RUN_ICON.done; b.classList.add('ok'); setTimeout(() => { b.innerHTML = RUN_ICON.copy; b.classList.remove('ok'); }, 1500); }
// A click that ends a selection in the command isn't one on it.
const runPicked = (b) => { const s = getSelection(); return !!s && !s.isCollapsed && b.contains(s.anchorNode); };

/* ---------- From card to row ---------- */
// It's laid out at once as it ends up. The old card's paper shrinks to the row's size and fades, its words go out and the row's
// come in, and what's under it (or over it, at the end of the conversation) comes along from where it was, on the
// conversation's spring. Several at a time add up, so one that turns midway goes on from where it is.
// o: { holder(): the conversation, scroller(), key(el): which card it is, still (words.js), spring }
function runMover(o) {
  const cards = () => { const h = o.holder(); return h ? [...h.querySelectorAll('.runcard[data-look]')].filter((x) => !x.closest('.rghost')) : []; };
  // Where something is laid out, whatever moves it right now.
  const top = (el) => { let y = 0; for (let e = el; e; e = e.offsetParent) y += e.offsetTop; return y; };
  const at = (el) => top(el) - top(o.holder()) - o.scroller().scrollTop;
  const size = (el) => ({ el, look: el.dataset.look, state: el.dataset.state, y: at(el), h: el.offsetHeight, w: el.offsetWidth });
  // Before it's drawn. null: nothing here can move.
  function was() {
    if (o.still()) return null;
    const l = cards();
    return l.length ? { wide: o.holder().clientWidth, l: new Map(l.map((x) => [o.key(x), size(x)])) } : null;
  }
  // After. by: how far the conversation glides by itself (it has set out already).
  function go(a, by = 0) {
    if (!a || o.still()) return;
    const l = cards().map((x) => ({ a: a.l.get(o.key(x)), el: x })).filter((x) => x.a && (x.a.look !== x.el.dataset.look || x.a.state !== x.el.dataset.state));
    if (!l.length) return;
    for (const x of l) x.b = size(x.el);
    if (a.wide === o.holder().clientWidth) slide(new Map(l.map((x) => [x.el, x])), by); // (else the panel opens or shuts, and moves it all)
    for (const x of l) turn(x);
  }
  function slide(changed, by) {
    const first = changed.values().next().value, view = o.scroller().getBoundingClientRect();
    let d = first.a.y - first.b.y - by; // what's over the first card moved as its top did; what's under one, as its bottom
    const each = (el, had) => {
      for (const x of el.children) {
        if (x.closest('.rghost')) continue;
        if (getComputedStyle(x).display === 'contents') { each(x, had); continue; }
        const mine = d - had, c = changed.get(x), r = x.getBoundingClientRect();
        if (Math.abs(mine) > 0.5 && r.height && r.bottom > view.top - view.height && r.top < view.bottom + view.height) x.animate([{ transform: `translateY(${mine}px)` }, { transform: 'none' }], { duration: 360, easing: o.spring, composite: 'add' });
        if (c) d = c.a.y + c.a.h - c.b.y - c.b.h - by;
        else if (x.querySelector('.runcard[data-look]')) each(x, d);
      }
    };
    each(o.holder(), 0);
  }
  const OUT = 'cubic-bezier(0.2, 0.8, 0.2, 1)', IN = 'cubic-bezier(0.4, 0, 1, 1)';
  const comes = (el, wait = 0, ms = 240) => el && el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: ms, delay: wait, easing: OUT, fill: 'backwards' });
  function turn({ a, b, el }) {
    const paper = (x) => x === 'card' || x === 'more';
    if (a.look === b.look) { comes(el.querySelector('.rcsign')); comes(el.querySelector('.rcwhen')); return; } // (how it goes changed, no more)
    if (!paper(a.look)) { comes(el.querySelector('.rcwords')); comes(el.querySelector('.rcout')); return; } // opened or closed
    const g = document.createElement('div'), old = a.el, stays = paper(b.look), px = (n) => `${n}px`;
    g.className = 'rghost'; g.inert = true; g.setAttribute('aria-hidden', 'true');
    const p = document.createElement('div'); p.className = 'runcard'; p.dataset.paper = ''; g.append(p);
    const how = { duration: stays ? 360 : 240, easing: stays ? o.spring : OUT, fill: 'both' };
    p.animate([{ width: px(a.w), height: px(a.h), opacity: 1 }, { width: px(b.w), height: px(b.h), opacity: stays ? 1 : 0 }], how).onfinish = () => g.remove();
    if (stays) el.animate([{ boxShadow: 'none' }, { boxShadow: 'none' }], how.duration); // (its frame is the paper's, on the way)
    else {
      for (const y of [old, ...old.querySelectorAll('*')]) for (const k of [...y.attributes]) if (k.name === 'id' || (k.name.startsWith('data-') && k.name !== 'data-look')) y.removeAttribute(k.name);
      Object.assign(old.style, { position: 'absolute', left: 0, top: 0, width: px(a.w), minWidth: 0, maxWidth: 'none', margin: 0, boxShadow: 'none', background: 'none' });
      old.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 100, easing: IN, fill: 'forwards' });
      p.append(old);
    }
    el.append(g);
    if (stays) comes(el.querySelector('.rcwords')); else for (const y of el.children) if (y !== g) comes(y, 80);
  }
  return { was, go };
}
if (typeof module !== 'undefined') module.exports = { runHtml, runMover, runCopied, runPicked, runLine };
if (typeof document !== 'undefined') document.addEventListener('keydown', (e) => { if ((e.key === 'Enter' || e.key === ' ') && e.target.matches && e.target.matches('.runcard .rcwords[role=button]')) { e.preventDefault(); e.target.click(); } });

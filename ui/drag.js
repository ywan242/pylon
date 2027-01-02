'use strict';
// Dragging in the left panel: agents, projects, workspaces and what's pinned, all in one gesture (app.js draws the rows). Between two rows
// it changes the order, onto a row it puts an agent on a project or under an agent, or takes it to a workspace. Where it
// would go is found in one place (find), and shown as a slot between rows or as the row lit. The list isn't drawn anew
// meanwhile (held): the row that's dragged has to stay, or the drag would never end. Files from the Mac are app.js's.
const DRAG = (() => {
  const SPEED = 0.72, MOST = 160, EDGE = 32, HOLD = 400, OUT = 26, FAR = 4; // px a ms; ms; px; ms; px into the row; px
  let D = null, down = false, late = false, hit = null;
  const list = () => $('tasks'), mid = () => document.querySelector('.mid'), calm = matchMedia('(prefers-reduced-motion: reduce)');
  const keyOf = (el) => el.dataset.task || el.dataset.project || el.dataset.pin || (el.dataset.wsl ? 'ws:' + el.dataset.wsl : '');
  const rowsIn = (el) => [...el.querySelectorAll('.wsl, .trow')];
  const taskBy = (id) => (S.tasks || []).find((t) => t.id === id);
  // Whom an agent stands under: as src/order.js has it.
  const upOf = (t) => { const up = t.parent && taskBy(t.parent); return up && up.agent && up.ws === t.ws && up.project === t.project ? up.id : t.project || t.ws; };
  const teamOf = (id) => (S.tasks || []).filter((t) => t.agent && upOf(t) === id).flatMap((t) => [t.id, ...teamOf(t.id)]);
  // What moves, moves at one speed: from where it's seen now to its new place.
  const moves = new WeakMap(), length = (px) => (calm.matches ? 0 : Math.min(MOST, Math.abs(px) / SPEED));
  function flip(change) {
    const was = new Map(rowsIn(list()).map((el) => [keyOf(el), el.getClientRects().length ? el.getBoundingClientRect().top : null]));
    change();
    const els = rowsIn(list()).filter((el) => el.offsetParent);
    for (const el of els) if (moves.has(el)) { moves.get(el).cancel(); moves.delete(el); }
    const now = els.map((el) => el.getBoundingClientRect().top);
    els.forEach((el, i) => {
      const a = was.get(keyOf(el)), by = a === undefined || a === null ? 0 : a - now[i], ms = length(by);
      if (Math.abs(by) >= 1 && ms) moves.set(el, el.animate([{ transform: `translateY(${by}px)` }, { transform: 'none' }], { duration: ms }));
    });
  }

  /* ---------- Where it would go ---------- */
  // The rows as they stand (a row still on its way counts as there): by workspace, its label first. gone: archived or moved
  // away since the drag began, and still drawn: nothing goes on it or beside it.
  function spaces() {
    const off = mid().scrollTop, at = (el) => ({ el, top: el.offsetTop - off, end: el.offsetTop - off + el.offsetHeight });
    return [...list().querySelectorAll('.wsg')].filter((g) => !g.classList.contains('taken')).map((g) => {
      const l = g.querySelector('.wsl'), w = { ...at(l), id: l.dataset.wsl || '', gone: !S.ws.list.some((x) => x.id === l.dataset.wsl), box: g, rows: [], pins: [], all: [], slot: null };
      for (const el of g.querySelectorAll('.tlist > .trow, .tlist > .dslot')) {
        if (!el.offsetParent) continue;
        if (el === D.slot) { w.slot = at(el); continue; }
        if (el.dataset.pin) { // (beside the rows: an agent or a project goes past them)
          const q = PINS.by(el.dataset.pin), d = Number(el.dataset.d) || 0, r = { ...at(el), id: el.dataset.pin, pin: q || {}, gone: !q || q.ws !== w.id || (q.project ? 1 : 0) !== d, d };
          w.pins.push(r); w.all.push(r);
          continue;
        }
        const p = el.dataset.project && projectBy(el.dataset.project), t = !p && taskBy(el.dataset.task);
        if (p || t || keyOf(el)) w.rows.push({ ...at(el), id: keyOf(el), p, t, gone: (p || t || {}).ws !== w.id || (!!t && D.ups.has(t.id) && D.ups.get(t.id) !== upOf(t)), there: !!(p || t || {}).there, d: p ? 0 : Number(el.dataset.d) || 0 });
        if (w.rows.length && w.rows[w.rows.length - 1].el === el) w.all.push(w.rows[w.rows.length - 1]);
      }
      w.end = Math.max(w.end, ...w.all.map((r) => r.end), w.slot ? w.slot.end : 0);
      return w;
    });
  }
  // An agent between rows a and b of workspace w (either may be none). Where a project ends, two places meet: in it, or out.
  function between(w, a, b, from, x) {
    if ((a && a.gone) || (b && b.gone)) return null;
    const own = b && b.t && !b.there ? b : null;
    if (b && b.t && b.there) return null;
    const least = b ? (b.p ? 1 : b.d) : 0, most = Math.max(own ? own.d : 0, !a || a.there ? 0 : a.p ? 1 : a.d);
    if (least > most) return null;
    const d = x < OUT ? least : from === 'a' ? most : from === 'b' ? least : Math.max(least, Math.min(most, D.d));
    let at;
    if (own && own.d === d) at = { in: upOf(own.t), before: own.id };
    else if (!d) at = { in: w.id, before: '' };
    else if (a.p) at = { in: a.id, before: '' };
    else { let t = a.t; for (let n = a.d; n > d; n--) t = taskBy(upOf(t)); at = { in: upOf(t), before: '' }; }
    return D.pinned && at.in !== w.id ? null : { ...at, ws: w.id, d, by: [a && a.el, b && b.el, w.el], tip: b ? b.el : null, box: w.box };
  }
  function agentAt(W, y, x) {
    const w = W.filter((g) => g.top <= y).pop() || W[0], R = w.rows;
    if (w.gone) return null;
    const onto = (r) => (r ? !r.there && !(D.pinned && r.p) && { on: r.el, by: [r.el], kind: r.p ? 'project' : 'agent', id: r.id, ws: w.id } : { on: w.el, by: [w.el], kind: 'ws', id: w.id, ws: w.id }) || null;
    if (!w.box.querySelector('.tlist') || y < w.el.offsetTop - mid().scrollTop + w.el.offsetHeight) return onto(null);
    if (w.slot && y >= w.slot.top && y < w.slot.end + 1) { const i = R.findIndex((r) => r.top >= w.slot.end); return between(w, i < 0 ? R[R.length - 1] : R[i - 1], R[i], '', x); }
    // Over what's pinned: first after it, in that project or in the workspace.
    const pin = w.pins.find((r) => y >= r.top && y < r.end + 1);
    if (pin && pin.d) { const i = R.findIndex((r) => r.p && r.id === pin.pin.project); return i < 0 ? null : between(w, R[i], R[i + 1], 'a', x) || onto(R[i]); }
    if (pin) return (R[0] && R[0].t && between(w, null, R[0], 'b', x)) || onto(null);
    const i = R.findIndex((r) => y < r.end + 1);
    if (i < 0) return between(w, R[R.length - 1], null, 'a', x);
    if (R[i].gone) return null;
    const r = R[i], part = (y - r.top) / (r.end - r.top), beside = part < 0.25 ? R[i - 1] : part > 0.75 ? R[i + 1] : null;
    if (beside && beside.gone) return null;
    const over = () => between(w, R[i - 1], r, 'b', x), after = () => between(w, r, R[i + 1], 'a', x);
    return (part < 0.25 ? over() : part > 0.75 ? after() : onto(r)) || onto(r) || (part < 0.5 ? over() || after() : after() || over());
  }
  function projectAt(W, y) {
    const w = W.filter((g) => g.top <= y).pop() || W[0], other = w.id !== D.ws;
    if (w.gone || (other && !D.theirs) || w.rows.some((r) => r.gone && y >= r.top && y < r.end + 1)) return null;
    if (other && (!w.box.querySelector('.tlist') || y < w.el.offsetTop - mid().scrollTop + w.el.offsetHeight)) return { on: w.el, by: [w.el], kind: 'ws', id: w.id, ws: w.id };
    // Each project with its agents is one block: over its upper half before it, else after it.
    const P = w.rows.filter((r) => r.p || (r.gone && r.el.dataset.project)), rest = w.rows.find((r) => r.t && !projectBy(r.t.project));
    const end = (i) => (P[i + 1] ? P[i + 1].top : rest ? rest.top : w.end), n = P.find((p, i) => y < (p.top + w.all.filter((r) => r.top < end(i)).pop().end) / 2);
    if (n && n.gone) return null;
    return { in: w.id, before: n ? n.id : '', ws: w.id, d: 0, by: [n && n.el, w.el], tip: n ? n.el : rest ? rest.el : null, box: w.box };
  }
  // Something pinned: between two of a place, or onto a project or the workspace's name (last there). It stays in its workspace:
  // agents of another can't read it.
  function pinAt(W, y) {
    const w = W.filter((g) => g.top <= y).pop() || W[0], A = w.all, ws = { on: w.el, by: [w.el], kind: 'ws', id: w.id, ws: w.id };
    if (w.gone || w.id !== D.ws) return null;
    if (!w.box.querySelector('.tlist') || y < w.el.offsetTop - mid().scrollTop + w.el.offsetHeight) return ws;
    const onto = (r) => (r && !r.gone && !r.there ? { on: r.el, by: [r.el], kind: 'project', id: r.id, ws: w.id } : null);
    const gap = (a, b) => {
      if ((a && a.gone) || (b && b.gone)) return null;
      const at = b && b.pin ? { in: b.pin.project || w.id, before: b.id, d: b.d } : a && a.pin ? { in: a.pin.project || w.id, before: '', d: a.d } : a && a.p && !a.there ? { in: a.id, before: '', d: 1 } : !a ? { in: w.id, before: '', d: 0 } : null;
      return at && { ...at, ws: w.id, by: [a && a.el, b && b.el, w.el], tip: b ? b.el : null, box: w.box };
    };
    if (w.slot && y >= w.slot.top && y < w.slot.end + 1) { const i = A.findIndex((r) => r.top >= w.slot.end); return gap(i < 0 ? A[A.length - 1] : A[i - 1], A[i]); }
    const i = A.findIndex((r) => y < r.end + 1), r = A[i], part = r ? (y - r.top) / (r.end - r.top) : 0;
    if (!r) return gap(A[A.length - 1], null) || ws;
    if (r.pin) return part < 0.5 ? gap(A[i - 1], r) : gap(r, A[i + 1]);
    if (r.p) return (part < 0.25 ? gap(A[i - 1], r) : part > 0.75 ? gap(r, A[i + 1]) : null) || onto(r);
    return r.t.project && projectBy(r.t.project) ? onto(w.rows.find((p) => p.p && p.id === r.t.project)) : (!i && part < 0.5 && gap(null, r)) || ws;
  }
  function spaceAt(W, y) {
    // (The list got short under the hand: until it has moved half a label's step, it's still where it was.)
    if (!D.far && Math.abs(y - D.py) < 16) return null;
    D.far = true;
    const n = W.find((w) => y < (w.top + w.el.offsetHeight / 2));
    if (n && n.gone) return null;
    return { in: '', before: n ? n.id : '', ws: '', d: 0, by: [n && n.el], tip: n ? n.box : null, box: null };
  }
  function find(x, y) {
    const m = mid().getBoundingClientRect(), W = spaces();
    if (x < m.left || x >= m.right || y < m.top || y > m.bottom || !W.length) return null;
    return D.kind === 'ws' ? spaceAt(W, y) : D.kind === 'project' ? projectAt(W, y) : D.kind === 'pin' ? pinAt(W, y) : agentAt(W, y, x - m.left - 8);
  }

  /* ---------- Shown ---------- */
  const same = (a, b) => a === b || (!!a && !!b && a.on === b.on && a.in === b.in && a.before === b.before && a.ws === b.ws);
  function show(to) {
    if (same(to, D.to)) return;
    const was = D.to && D.to.on;
    D.to = to;
    if (was) was.classList.remove('dropon');
    if (to && to.on) {
      to.on.classList.add('dropon');
      // The room above the row stays (empty), or the row would leave the pointer; below it, it closes.
      const above = D.slot.offsetParent && D.slot.offsetTop < to.on.offsetTop;
      if (above) D.slot.classList.add('empty'); else if (D.slot.offsetParent) flip(() => { D.slot.hidden = true; });
      return;
    }
    const at = to || D.home;
    D.d = at.d;
    flip(() => {
      D.slot.hidden = false; D.slot.classList.remove('empty');
      D.slot.style.marginLeft = `${(D.kind === 'ws' ? 8 : 0) + at.d * 16}px`;
      const box = D.kind === 'ws' ? list() : at.box.querySelector('.tlist');
      if (at.tip) at.tip.before(D.slot); else if (box.lastElementChild && box.lastElementChild.classList.contains('newag')) box.lastElementChild.before(D.slot); else box.append(D.slot);
    });
  }
  // Held over a folded workspace it opens, and folds again once left.
  function hold(to) {
    const id = to && to.on && to.kind === 'ws' && FOLD.has(to.id) ? to.id : '';
    if (D.open && (!to || to.ws !== D.open.id)) { const o = D.open; D.open = null; if (D.slot.closest('.wsg') === o.box) show(null); flip(() => { o.body.remove(); o.chev.classList.add('shut'); }); }
    if (id === D.over) return;
    D.over = id; clearTimeout(D.wait);
    if (!id || (D.open && D.open.id === id)) return;
    const box = to.on.closest('.wsg');
    D.wait = setTimeout(() => {
      if (!D || D.done || D.over !== id) return;
      const body = document.createElement('div'), chev = box.querySelector('.chev');
      body.className = 'tlist'; body.innerHTML = wsBody(S.ws.list.find((w) => w.id === id));
      flip(() => { box.append(body); chev.classList.remove('shut'); });
      D.open = { id, box, body, chev };
    }, HOLD);
  }
  function look() {
    if (!D || D.done || !D.slot) return;
    // Where it would go has just left: back to its old place. The rows close up under the hand, so it's there until that moves on.
    if (D.to && D.S !== S) { const gone = spaces().flatMap((w) => [w, ...w.rows]).filter((r) => r.gone).map((r) => r.el); if (D.to.by.some((el) => gone.includes(el))) D.lost = [D.x, D.y]; }
    D.S = S;
    if (D.lost && Math.hypot(D.x - D.lost[0], D.y - D.lost[1]) >= 14) D.lost = null;
    const to = D.lost ? null : find(D.x, D.y);
    show(to); hold(to);
  }
  // Near the list's top or bottom, it scrolls: the nearer, the faster.
  function roll(t) {
    if (!D || D.done) return;
    const m = mid(), r = m.getBoundingClientRect(), by = Math.min(32, t - (D.t || t)); D.t = t;
    const up = r.top + EDGE - D.y, dn = D.y - (r.bottom - EDGE), k = D.x < r.left || D.x >= r.right ? 0 : up > 0 && up <= EDGE ? -up : dn > 0 && dn <= EDGE ? dn : 0;
    if (k) { const was = D.sc === undefined ? m.scrollTop : D.sc; D.sc = was + k / EDGE * 0.6 * by; m.scrollTop = D.sc; D.sc = Math.max(0, Math.min(D.sc, m.scrollHeight - m.clientHeight)); look(); } else D.sc = undefined;
    requestAnimationFrame(roll);
  }

  /* ---------- The gesture ---------- */
  // In the hand: a raised copy of the row, 12px beside the pointer. The system draws it, so it's over the pages too.
  function copy(r, kind) {
    const c = document.createElement('div'), lead = r.querySelector(kind === 'ws' ? '.chev' : kind === 'project' || kind === 'pin' ? '.pico' : '.ui-mark').cloneNode(true);
    c.className = `dhand ${kind}`;
    if (kind === 'ws') lead.classList.add('shut');
    const n = document.createElement('span'); n.textContent = r.querySelector('.name').textContent;
    c.append(lead, n);
    return c;
  }
  document.addEventListener('dragstart', (e) => {
    const r = e.target.closest && e.target.closest('#tasks [draggable="true"]');
    if (!r) return;
    if (D) over();
    const agent = r.dataset.agent, pj = r.dataset.project, pin = r.dataset.pin, kind = agent ? 'agent' : pj ? 'project' : pin ? 'pin' : 'ws', id = agent || pj || pin || r.dataset.wsl, t = agent && taskBy(agent), p = pj ? projectBy(pj) : pin ? PINS.by(pin) : null;
    const c = copy(r, kind), pad = document.createElement('div');
    pad.className = 'dpad'; pad.append(c); document.body.append(pad); setTimeout(() => pad.remove());
    e.dataTransfer.setDragImage(pad, 0, c.offsetTop + c.offsetHeight / 2);
    // (An agent may also be dropped on a project's page, on a person: that reads its number in the type, all that's told before the drop.)
    e.dataTransfer.effectAllowed = agent ? 'copyMove' : 'move';
    if (agent) { e.dataTransfer.setData('text/plain', id); e.dataTransfer.setData(`pylon/agent-${id}`, id); } else e.dataTransfer.setData(`pylon/${kind}`, id);
    const ups = new Map((S.tasks || []).filter((x) => x.agent).map((x) => [x.id, upOf(x)]));
    D = { kind, id, r, ups, px: e.clientX, py: e.clientY, ws: (t || p || { ws: id }).ws, theirs: !!(p && p.there), pinned: !!(t && t.assistant), x: e.clientX, y: e.clientY, d: 0, to: null, over: '', subs: kind === 'ws' ? [] : teamOf(id).concat(pj ? ((S.pins || {}).rows || []).filter((x) => x.project === id).map((x) => x.key) : []) };
  });
  function begin(r) {
    const s = D.slot = document.createElement('div'); s.className = 'dslot';
    flip(() => {
      if (D.kind === 'ws') {
        const g = r.closest('.wsg'), n = g.nextElementSibling;
        g.classList.add('taken'); list().classList.add('wsdrag'); list().querySelectorAll('.chev').forEach((c) => c.classList.add('shut'));
        D.home = { in: '', before: n ? n.querySelector('.wsl').dataset.wsl : '', ws: '', d: 0, tip: n, box: null };
      } else if (D.kind === 'pin') {
        const g = r.closest('.wsg'), me = PINS.by(D.id) || {}, n = r.nextElementSibling, q = n && PINS.by(n.dataset.pin);
        r.classList.add('taken');
        D.home = { in: me.project || D.ws, before: q && q.project === me.project ? q.key : '', ws: D.ws, d: Number(r.dataset.d) || 0, tip: n, box: g };
      } else {
        const g = r.closest('.wsg'), its = new Set([D.id, ...D.subs]), all = [...g.querySelectorAll('.tlist > .trow')];
        for (const el of all) if (its.has(keyOf(el))) el.classList.add('taken');
        // Its old place: before the next one beside it, if there is one.
        const n = all[all.indexOf(r) + D.subs.length + 1], nt = n && (D.kind === 'project' ? projectBy(n.dataset.project) : taskBy(n.dataset.task)), t = taskBy(D.id), up = D.kind === 'project' ? D.ws : upOf(t);
        D.home = { in: up, before: nt && (D.kind === 'project' || (!nt.there && upOf(nt) === up)) ? nt.id : '', ws: D.ws, d: Number(r.dataset.d) || 0, tip: n || null, box: g };
      }
      D.d = D.home.d;
      s.style.marginLeft = `${(D.kind === 'ws' ? 8 : 0) + D.d * 16}px`;
      if (D.home.tip) D.home.tip.before(s); else (D.kind === 'ws' ? list() : D.home.box.querySelector('.tlist')).append(s);
    });
    requestAnimationFrame(roll);
  }
  // Everything here takes it, also where it can't go: a drag that's refused, macOS brings back slowly by itself.
  document.addEventListener('dragover', (e) => {
    if (!D || D.done) return;
    e.preventDefault(); e.dataTransfer.dropEffect = 'move';
    if (e.clientX === D.x && e.clientY === D.y && D.seen === S) return;
    D.x = e.clientX; D.y = e.clientY;
    // (The system begins a drag after 2px, which a hand that only clicks moves too: nothing shows before 4.)
    if (!D.slot && Math.hypot(D.x - D.px, D.y - D.py) >= FAR) begin(D.r);
    D.seen = D.slot ? S : null; look();
  });
  document.addEventListener('dragleave', (e) => { if (D && !D.done && !e.relatedTarget) { D.x = -1; look(); } });
  document.addEventListener('drop', (e) => { if (!D || D.done) return; e.preventDefault(); if (!D.slot) {
      if (Math.hypot(e.clientX - D.px, e.clientY - D.py) >= FAR || !hit) { over(); return; }
      D = null; down = false; hit.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true })); freshen(); return;
    } D.x = e.clientX; D.y = e.clientY; look(); put_(); });
  document.addEventListener('dragend', () => { down = false; if (D && !D.done) over(); else if (!D) freshen(); });
  // (From the press on, so that the row it begins on is still there when it does.)
  document.addEventListener('mousedown', (e) => { hit = e.target; down = e.button === 0 && !!(e.target.closest && e.target.closest('#tasks [draggable="true"]')); }, true);
  const up = () => { if (!down) return; down = false; setTimeout(freshen); };
  document.addEventListener('mouseup', up, true);
  document.addEventListener('mousemove', (e) => { if (!e.buttons) { up(); if (D && !D.done) over(); } });
  window.addEventListener('blur', () => { if (!D) up(); });
  function freshen() { if (late && !D && !down) { late = false; renderSide(); } }

  // Dropped: the copy goes into its place while Pylon moves it, then the list is drawn as it is now.
  async function put_() {
    const d = D, to = d.to, h = d.home;
    d.done = true; clearTimeout(d.wait);
    const still = !to || to.id === h.in || (!to.on && to.in === h.in && to.before === h.before && to.ws === h.ws);
    const at = to && to.on ? to.on : d.slot, box = at.getBoundingClientRect(), c = copy(d.r, d.kind), x = d.x + 12, y = d.y - 14;
    c.classList.add('going'); document.body.append(c);
    const left = box.left + (to && to.on && to.kind !== 'ws' ? 16 : 0), ms = length(Math.hypot(box.left - x, box.top - y)), go = c.animate([{ transform: `translate(${x}px, ${y}px)` }, { transform: `translate(${left}px, ${box.top}px)` }], { duration: ms, fill: 'both' });
    const seen = S, did = still ? Promise.resolve(false) : send(d, to).catch((err) => { sideToast(plainErr(err)); return false; });
    const [ok] = await Promise.all([did, go.finished.catch(() => {})]);
    // (What Pylon did comes with its next state: until then the row would stand where it was.)
    for (const t = Date.now(); ok && S === seen && Date.now() - t < 800;) await new Promise((r) => setTimeout(r, 8));
    c.remove();
    if (D !== d) return;
    if (ok && d.open && to.ws === d.open.id) fold(to.ws, false);
    over();
  }
  function send(d, to) {
    if (d.kind === 'pin') { const at = to.on ? to.id : to.in; return api.invoke('pin-put', { key: d.id, ws: to.ws, project: at === to.ws ? '' : at, before: to.before || '' }); }
    if (!to.on) return api.invoke('order-put', { kind: d.kind, id: d.id, before: to.before, ws: to.ws, ...(d.kind === 'agent' && to.in !== to.ws ? (projectBy(to.in) ? { project: to.in } : { parent: to.in }) : {}) });
    if (d.kind === 'project') return api.invoke('project-move', { id: d.id, ws: to.id });
    if (to.kind === 'project') return api.invoke('agent-project', { id: d.id, project: to.id });
    if (to.kind === 'agent') return api.invoke('agent-under', { id: d.id, parent: to.id });
    return to.id === d.ws ? api.invoke('agent-under', { id: d.id, parent: '' }) : api.invoke('agent-move', { id: d.id, ws: to.id });
  }
  // The list as it was, or as it is by now. What was carried along fades in.
  function over() {
    const d = D, back = new Set(d.subs);
    clearTimeout(d.wait);
    flip(() => {
      D = null; late = false; list().classList.remove('wsdrag');
      list()._h = ''; // (drawn anew also when nothing changed: the rows put aside come back)
      renderSide();
    });
    for (const el of rowsIn(list())) if (back.has(keyOf(el)) || (d.kind === 'ws' && el.matches('.trow'))) el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 100 });
  }
  return { held: () => { if (!D && !down) return false; late = true; return true; } };
})();

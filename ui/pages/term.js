'use strict';
// An SSH connection's terminal. You sign in here once (password, key, two-factor); that ssh holds
// the session Pylon keeps open, and agents run their commands over it.
const ID = params.get('id');
let term = null, fit = null, info = null;

function makeTerm() {
  if (term) return;
  term = new window.Terminal({
    fontFamily: 'ui-monospace, "JetBrains Mono", "SF Mono", Menlo, monospace', fontSize: 13, lineHeight: 1.35, cursorBlink: true,
    theme: { background: '#050506', foreground: '#D6D6DC', cursor: '#FF6B3D', selectionBackground: 'rgba(255,107,61,0.3)' },
  });
  fit = new window.FitAddon.FitAddon();
  term.loadAddon(fit);
  term.open($('term'));
  fit.fit();
  term.onData((d) => api.invoke('term-input', { id: ID, data: d }));
  new ResizeObserver(() => { try { fit.fit(); } catch (e) { /* hidden */ } }).observe($('term'));
}

function show() {
  const c = info.conn;
  document.title = c.name;
  const open = info.open;
  $('dot').className = 'dot ' + (open ? 'ok' : info.running ? 'wait' : '');
  $('state').textContent = open ? `Signed in · ${info.target}` : info.running ? `Signing in to ${info.target}…` : `Not signed in · ${info.target}`;
  $('hint').innerHTML = open ? 'Agents use this session until you close it.' : info.running ? 'Answer the prompts below.' : '';
  const idle = !open && !info.running && !info.buf;
  $('signin').hidden = open || info.running || idle; // the big button in the middle says it then
  $('close').hidden = !open;
  $('idle').hidden = !idle;
  $('term').hidden = idle;
  // Beside a task this bar is the panel's (docs/PANEL.md).
  Frame.set({ title: c.name, meta: open ? 'Signed in' : info.running ? 'Signing in…' : 'Not signed in', actions: [
    ...(!$('signin').hidden ? [{ id: 'signin', label: 'Sign in' }] : []), ...(open ? [{ id: 'close', label: 'Close session' }] : []),
  ] });
  if (idle) $('idleText').innerHTML = `Sign in to <code>${esc(info.target)}</code> once. Agents then use the session.`;
  else makeTerm();
}

async function load(connect) {
  const size = term ? { cols: term.cols, rows: term.rows } : { cols: Math.floor(($('term').clientWidth - 22) / 7.8) || 100, rows: Math.floor(($('term').clientHeight - 18) / 17.5) || 30 };
  info = await call('term-start', Object.assign({ id: ID, connect: !!connect }, size));
  const fresh = !term;
  show();
  if (fresh && term && info.buf) term.write(info.buf);
  if (term && (connect || info.running)) term.focus();
}

$('signin').addEventListener('click', () => load(true));
Frame.on((id) => { if (id === 'signin' || id === 'close') $(id).click(); });
$('idleGo').addEventListener('click', () => load(true));
$('close').addEventListener('click', async () => { await call('term-close', ID); await load(false); });
api.on('term', (m) => {
  if (!m || m.id !== ID) return;
  if (m.data !== undefined) { if (!term) { info.running = true; show(); } term.write(m.data); }
  if (m.exit !== undefined) setTimeout(() => load(false), 300);
});
// Signed in: Pylon's state says so.
api.on('pyl', (st) => { const c = st.conns.find((x) => x.id === ID); if (info && c && (c.state === 'ok') !== info.open) load(false); });
// While signing in, check now and then whether the session is up.
setInterval(() => { if (info && info.running && !info.open) load(false); }, 2000);
load(true); // opening the terminal means signing in: no second button to press

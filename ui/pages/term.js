'use strict';
// An SSH connection's terminal. You sign in here once (password, key, two-factor); that ssh holds
// the session Pylon keeps open, and agents run their commands over it.
const ID = params.get('id');
let term = null, fit = null, info = null;
// Light, with darker versions of the usual colors (on a gray a step darker than the app's, so it stands apart), or dark, with
// the terminal's own. minimumContrastRatio: every color, and a program's own white or pale text, reads at 4.5:1.
const DARK = matchMedia('(prefers-color-scheme: dark)');
const LOOKS = {
  light: { cursor: '#E8572B', cursorAccent: '#FFFFFF', selectionBackground: 'rgba(232,87,43,0.20)',
    black: '#24262B', red: '#B42318', green: '#22703D', yellow: '#855400', blue: '#1F5BC4', magenta: '#8E35A3', cyan: '#0B6B7A', white: '#5D6067',
    brightBlack: '#6C6F76', brightRed: '#C8371F', brightGreen: '#2F7D4A', brightYellow: '#946000', brightBlue: '#3A6FDB', brightMagenta: '#A445BA', brightCyan: '#147B8B', brightWhite: '#16171A' },
  dark: { cursor: '#FF6B3D', selectionBackground: 'rgba(255,107,61,0.3)' },
};
// Its ground and text are tokens (--term, --term-text), so they match what's around it.
const look = () => {
  const st = getComputedStyle(document.documentElement), v = (k) => st.getPropertyValue(k).trim();
  return { theme: Object.assign({ background: v('--term'), foreground: v('--term-text') }, DARK.matches ? LOOKS.dark : LOOKS.light), minimumContrastRatio: DARK.matches ? 1 : 4.5 };
};
DARK.addEventListener('change', () => { if (term) Object.assign(term.options, look()); });

function makeTerm() {
  if (term) return;
  term = new window.Terminal({
    fontFamily: 'ui-monospace, "JetBrains Mono", "SF Mono", Menlo, monospace', fontSize: 13, lineHeight: 1.35, cursorBlink: true,
    ...look(),
  });
  fit = new window.FitAddon.FitAddon();
  term.loadAddon(fit);
  term.open($('term'));
  fit.fit();
  term.onData((d) => api.invoke('term-input', { id: ID, data: d }));
  if (String(ID).startsWith('local:')) term.onResize(({ cols, rows }) => api.invoke('term-resize', { id: ID, cols, rows }));
  new ResizeObserver(() => { try { fit.fit(); } catch (e) { /* hidden */ } }).observe($('term'));
}

// A task's own terminal (id local:<task>): the user's shell in the task's folder, where the Run button
// on a command the agent suggested runs it.
const LOCAL = String(ID).startsWith('local:');
function showLocal() {
  document.title = 'Terminal';
  $('dot').className = 'ui-dot ' + (info.busy ? 'agent' : info.running ? 'ok' : 'off');
  $('state').textContent = 'Terminal';
  $('hint').textContent = info.cwd + (info.running ? '' : ' · ended');
  $('signin').hidden = true; $('close').hidden = true; $('idle').hidden = true; $('term').hidden = false;
  Frame.set({ title: 'Terminal', meta: info.running ? info.cwd : 'Ended', actions: info.running ? [] : [{ id: 'restart', label: 'Start again' }] });
  makeTerm();
}

function show() {
  if (LOCAL) return showLocal();
  const c = info.conn;
  document.title = c.name;
  const open = info.open;
  $('dot').className = 'ui-dot ' + (open ? 'ok' : info.running ? 'agent' : 'off');
  $('state').textContent = open ? `Signed in · ${info.target}` : info.running ? `Signing in to ${info.target}…` : `Not signed in · ${info.target}`;
  $('hint').innerHTML = open ? 'Agents use this session.' : info.running ? 'Answer the prompts below.' : '';
  const idle = !info.running && !info.buf; // (signed in before Pylon was opened anew: nothing was written here since)
  $('signin').hidden = open || info.running || idle; // the big button in the middle says it then
  $('close').hidden = !open;
  $('idle').hidden = !idle;
  $('term').hidden = idle;
  // Beside a task this bar is the panel's (docs/PANEL.md).
  Frame.set({ title: c.name, meta: open ? 'Signed in' : info.running ? 'Signing in…' : 'Not signed in', actions: [
    ...(!$('signin').hidden ? [{ id: 'signin', label: 'Sign in' }] : []), ...(open ? [{ id: 'close', label: 'Close session' }] : []),
  ] });
  if (idle) { $('idleText').innerHTML = open ? 'Nothing to do here. What agents run on this server is in their conversations.' : `Sign in to <code>${esc(info.target)}</code> so agents can use it.`; $('idleGo').hidden = open; }
  else makeTerm();
}

async function load(connect) {
  const size = term ? { cols: term.cols, rows: term.rows } : { cols: Math.floor(($('term').clientWidth - 22) / 7.8) || 100, rows: Math.floor(($('term').clientHeight - 18) / 17.5) || 30 };
  info = await call('term-start', Object.assign({ id: ID, connect: !!connect }, size));
  const fresh = !term;
  show();
  if (fresh && term && info.buf) term.write(info.buf);
  if (LOCAL && term) api.invoke('term-resize', { id: ID, cols: term.cols, rows: term.rows });
  if (term && (connect || info.running)) term.focus();
}

$('signin').addEventListener('click', () => load(true));
Frame.on((id) => { if (id === 'signin' || id === 'close') $(id).click(); if (id === 'restart') { term && term.reset(); load(true); } });
$('idleGo').addEventListener('click', () => load(true));
$('close').addEventListener('click', async () => { await call('term-close', ID); await load(false); });
api.on('term', (m) => {
  if (!m || m.id !== ID) return;
  if (m.data !== undefined) { if (!term) { info.running = true; show(); } term.write(m.data); }
  if (m.exit !== undefined) setTimeout(() => load(false), 300);
  if (LOCAL && m.data !== undefined && info && !info.running) load(false); // started again from the task
});
// Signed in: Pylon's state says so.
api.on('pyl', (st) => { if (LOCAL) return; const c = st.conns.find((x) => x.id === ID); if (info && c && (c.state === 'ok') !== info.open) load(false); });
// While signing in, check now and then whether the session is up.
setInterval(() => { if (!LOCAL && info && info.running && !info.open) load(false); }, 2000);
load(true); // opening the terminal means signing in: no second button to press

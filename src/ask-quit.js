'use strict';
// ⌘Q while agents work, or a guest is connected: a macOS alert that says what stops. Shown by a small program of its own
// (macOS's osascript): Electron's alert, with no window open to hang on, holds up all of Pylon until it's answered: every
// agent's command, the phone, the guests. If it can't be shown, Pylon quits, as asked.
const { spawn } = require('child_process');
const path = require('path');

// Keep running is the default, and Esc's too: a button with no size presses it (an alert's button has one key).
const ALERT = `ObjC.import('AppKit');
function run(a) {
  const app = $.NSApplication.sharedApplication;
  app.setActivationPolicy($.NSApplicationActivationPolicyAccessory);
  const al = $.NSAlert.alloc.init;
  al.messageText = a[0]; al.informativeText = a[1];
  al.icon = $.NSImage.alloc.initWithContentsOfFile(a[2]);
  const keep = al.addButtonWithTitle('Keep running');
  al.addButtonWithTitle('Quit').keyEquivalent = '';
  const esc = $.NSButton.alloc.initWithFrame($.NSMakeRect(0, 0, 0, 0));
  esc.bordered = false; esc.title = '';
  esc.keyEquivalent = String.fromCharCode(27); esc.target = keep; esc.action = 'performClick:';
  al.window.contentView.addSubview(esc);
  al.window.level = $.NSModalPanelWindowLevel;
  app.activateIgnoringOtherApps(true);
  return Number(al.runModal) === 1000 ? 'keep' : 'quit';
}`;

// agents: how many are at work; guests: the names of those connected. → { title, text }, or null: nothing to ask
function words(agents, guests) {
  if (!agents && !guests.length) return null;
  const n = guests.length, who = n < 3 ? guests.join(' and ') : `${guests[0]}, ${guests[1]} and ${n - 2} more`;
  const lost = n === 1 ? `${who}, a guest, loses the connection` : `${who}, guests, lose the connection`;
  if (!agents) return { title: `${who} ${n === 1 ? 'is' : 'are'} connected`, text: `${lost} when Pylon quits.` };
  return { title: agents === 1 ? '1 agent is working' : `${agents} agents are working`,
    text: `${agents === 1 ? 'It stops when Pylon quits, and goes on' : 'They stop when Pylon quits, and go on'} when you open it again.${n ? ` ${lost}.` : ''}` };
}
let kid = null;
// → true: quit. One at a time: asked again while it's open, that one's answer.
function ask(w) {
  if (kid) return kid.answer;
  const p = spawn('/usr/bin/osascript', ['-l', 'JavaScript', '-e', ALERT, w.title, w.text, path.join(__dirname, '..', 'assets', 'icon.png')], { stdio: ['ignore', 'pipe', 'pipe'] });
  let out = '', err = '';
  p.stdout.on('data', (d) => { out += d; });
  p.stderr.on('data', (d) => { err += d; });
  const answer = new Promise((done) => {
    p.on('error', (e) => { err = e.message; done(true); });
    p.on('close', () => done(out.trim() !== 'keep'));
  }).finally(() => { kid = null; if (err.trim()) console.error('Asking before it quits:', err.trim().slice(0, 300)); });
  kid = { p, answer };
  return answer;
}
const gone = () => { if (kid) kid.p.kill(); };

module.exports = { words, ask, gone, ALERT };

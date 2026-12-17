'use strict';
// An app's design, shown in Pylon (pyl designs write … --frame window|task): the artboard holds
// only the app's own page; Pylon draws its window around it when the artboard is shown, so a
// design always looks like the app living in Pylon, and the agent never draws Pylon itself.
//   window  the app opened from Apps: the side panel, its tab, its page
//   task    the app beside a task: the sidebar, the task's conversation, the panel with its bar
// The page is in a frame of its own (srcdoc), so its styles stay its own.
const KINDS = ['window', 'task'];
const W = { window: 1280, task: 1184 };
const H = 820;
const SIDE = 224, CHAT = 420, PANEL = 540;
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const COLORS = ['#7B4BA8', '#2F7A5A', '#B5562E', '#2F6DB5', '#A8455F', '#56708A', '#8A6A2F'];
const colorOf = (name) => COLORS[[...String(name)].reduce((a, c) => a + c.charCodeAt(0), 0) % COLORS.length];

const ico = (d) => `<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
const APPS = ico('<rect x="2.5" y="2.5" width="4.5" height="4.5" rx="1.2"/><rect x="9" y="2.5" width="4.5" height="4.5" rx="1.2"/><rect x="2.5" y="9" width="4.5" height="4.5" rx="1.2"/><rect x="9" y="9" width="4.5" height="4.5" rx="1.2"/>');
const PLUG = ico('<path d="M5.5 2v3.2M10.5 2v3.2M3.8 5.2h8.4v2.3a4.2 4.2 0 0 1-8.4 0zM8 11.7V14"/>');
const MIC = ico('<rect x="6" y="2" width="4" height="7.5" rx="2"/><path d="M3.8 7.5a4.2 4.2 0 0 0 8.4 0M8 11.7V14"/>');

// Pylon's side panel as it is now (ui/index.html): the workspace, Apps, Connections, the tasks.
// An app opened from Apps lights Apps; beside a task, the task's row.
function sidebar(app, kind) {
  const task = (name, on) => `<div class="r tk${on ? ' on' : ''}">${esc(name)}</div>`;
  return `<aside class="side"><div class="ws"><i style="background:#2F6DE0">P</i>Personal${ico('<path d="M5 6l3-3 3 3M5 10l3 3 3-3"/>')}</div>
<div class="r${kind === 'window' ? ' on' : ''}">${APPS}Apps</div><div class="r">${PLUG}Connections</div>
<div class="sh">Tasks<span>+</span></div>${kind === 'task' ? task(`A task with ${app.name}`, true) : ''}${task('Review open pull requests')}${task('Orders without tracking')}
<div class="foot">${MIC}Talk to Pylon</div></aside>`;
}

const CSS = `*{box-sizing:border-box}html,body{margin:0;height:100%}
body{font:13px -apple-system,BlinkMacSystemFont,"Inter","Segoe UI",sans-serif;color:#16171A;background:#fff;display:flex;overflow:hidden}
.side{width:${SIDE}px;flex:none;background:#F6F6F4;border-right:1px solid #E7E7E3;padding:44px 8px 8px;position:relative}
.side i{display:inline-flex;width:16px;height:16px;border-radius:4px;color:#fff;font:600 9px/16px sans-serif;justify-content:center;margin-right:10px;font-style:normal;vertical-align:-3px}
.ws{border:1px solid #E2E2DE;background:#fff;border-radius:6px;padding:6px 8px;font-weight:500;display:flex;align-items:center;margin-bottom:8px}.ws svg{margin-left:auto;color:#8A8C92}
.r{display:flex;align-items:center;height:28px;margin-bottom:1px;padding:0 10px;border-radius:6px;color:#16171A;white-space:nowrap;overflow:hidden}.r.on{background:#E5E5E0;font-weight:500}.r svg,.foot svg{flex:none;margin-right:10px;color:#5D6067}.r.tk{display:block;line-height:28px;text-overflow:ellipsis}
.sh{display:flex;font-size:12px;font-weight:500;color:#6C6F76;padding:16px 10px 6px}.sh span{margin-left:auto;font-size:16px;line-height:14px}
.foot{position:absolute;left:8px;right:8px;bottom:8px;padding:10px;border-top:1px solid #E7E7E3;display:flex;align-items:center}
.main{flex:1;display:flex;flex-direction:column;min-width:0}
.tabs{height:52px;flex:none;display:flex;align-items:center;padding:0 10px;gap:8px}
.tab{background:#fff;box-shadow:0 0 0 1px #E2E2DE,0 1px 2px rgba(0,0,0,.04);border-radius:6px;padding:6px 10px;width:200px;display:flex;align-items:center;font-weight:500}
.tab i,.chip i{display:inline-flex;width:16px;height:16px;border-radius:4px;color:#fff;font:600 9px/16px sans-serif;justify-content:center;margin-right:8px;font-style:normal}
.tab b{margin-left:auto;color:#8A8C92;font-weight:400}.plus{color:#5D6067;font-size:18px}
.page{flex:1;border:0;width:100%;background:#fff}
.chat{width:${CHAT}px;flex:none;border-right:1px solid #EDEDEA;display:flex;flex-direction:column;padding:16px 20px}
.chat .t{color:#5D6067;margin-bottom:24px}.chat .you{align-self:flex-end;background:#F2F2EF;border-radius:12px;padding:10px 14px;max-width:85%;margin-bottom:14px;line-height:1.5}
.chat .ag{line-height:1.6;margin-bottom:14px;color:#16171A}.chat .ran{color:#8A8C92;margin-bottom:14px}
.chat .box{margin-top:auto;border:1px solid #E2E2DE;border-radius:12px;padding:12px 14px;color:#8A8C92}
.panel{width:${PANEL}px;flex:none;display:flex;flex-direction:column}
.ptop{height:44px;display:flex;align-items:center;padding:0 10px;border-bottom:1px solid #EDEDEA}
.chip{background:#F2F2EF;border-radius:7px;padding:4px 8px;display:flex;align-items:center;font-weight:500}
.ptop .ic{margin-left:auto;color:#5D6067;letter-spacing:10px}
.bar{height:40px;display:flex;align-items:center;gap:8px;padding:0 14px;border-bottom:1px solid #EDEDEA}
.bar .ti{font-weight:600}.bar .me{color:#8A8C92}.bar .ac{margin-left:auto;display:flex;gap:6px}
.bar .ac span{border:1px solid #E2E2DE;border-radius:6px;padding:3px 9px}
`;

// The board as shown: the page (its own HTML) inside Pylon. o: { kind, app, title, meta, actions, ask }.
function framed(page, o) {
  const kind = KINDS.includes(o.kind) ? o.kind : 'window';
  const app = { name: String(o.app || 'App').slice(0, 40) };
  app.color = colorOf(app.name);
  const frame = `<iframe class="page" sandbox="" srcdoc="${esc(page)}"></iframe>`;
  let main;
  if (kind === 'window') {
    main = `<div class="main"><div class="tabs"><div class="tab"><i style="background:${app.color}">${esc(app.name[0])}</i>${esc(app.name)}<b>×</b></div><span class="plus">+</span></div>${frame}</div>`;
  } else {
    const acts = (o.actions || []).slice(0, 3).map((a) => `<span>${esc(a)}</span>`).join('');
    main = `<section class="chat"><div class="t">${esc(o.task || `A task with ${app.name}`)}</div>
<div class="you">${esc(o.ask || `Work on this in ${app.name}.`)}</div><div class="ag">On it: I'll do it in ${esc(app.name)} and show it here.</div><div class="ran">Ran 3 commands ›</div>
<div class="box">Ask a follow-up</div></section>
<div class="panel"><div class="ptop"><div class="chip"><i style="background:${app.color}">${esc(app.name[0])}</i>${esc(app.name)}</div><span class="ic">⤢ ▣</span></div>
<div class="bar"><span class="ti">${esc(o.title || app.name)}</span>${o.meta ? `<span class="me">${esc(o.meta)}</span>` : ''}${acts ? `<span class="ac">${acts}</span>` : ''}</div>${frame}</div>`;
  }
  return `<!doctype html><html><head><meta charset="utf-8"><style>${CSS}</style></head><body>${sidebar(app, kind)}${main}</body></html>`;
}

module.exports = { framed, KINDS, W, H, PAGE_W: { window: W.window - SIDE, task: PANEL } };

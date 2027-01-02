'use strict';
// What of a project is online, on its page (project.js; docs/CLOUD-PROJECT.md): its address and how it's doing, what it consists of,
// its versions there, and what its user does about it. All its words and figures come from src/cloud-project-view.js. Nothing of it
// shows while Pylon's cloud isn't set up.
// d: what it stands at (null: nothing of it); going: what was just clicked, until it's done; ask: the one whose removal is asked; all: whose versions show in full
const O = { d: null, was: '', n: 0, going: '', ask: '', all: new Set() };
const thin = (d, n) => `<svg width="${n || 16}" height="${n || 16}" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const OI = {
  website: '<circle cx="8" cy="8" r="5.6"/><path d="M2.4 8h11.2M8 2.4c3.6 3.6 3.6 7.6 0 11.2M8 2.4c-3.6 3.6-3.6 7.6 0 11.2"/>',
  program: '<rect x="4" y="4" width="8" height="8" rx="1.5"/><path d="M6.5 2v2M9.5 2v2M6.5 12v2M9.5 12v2M2 6.5h2M2 9.5h2M12 6.5h2M12 9.5h2"/>',
  database: '<ellipse cx="8" cy="4.2" rx="4.8" ry="1.9"/><path d="M3.2 4.2v7.6c0 1 2.2 1.9 4.8 1.9s4.8-.9 4.8-1.9V4.2M3.2 8c0 1 2.2 1.9 4.8 1.9s4.8-.9 4.8-1.9"/>',
  storage: '<rect x="2.5" y="3" width="11" height="10" rx="1.5"/><path d="M2.5 11l3-3 3 3 2-2 2.5 2.5"/>',
  box: '<path d="M8 2.200l5 2.900v5.800l-5 2.900-5-2.900V5.100zM3 5.100l5 2.900 5-2.900M8 8v5.800"/>',
};
const oIco = (k) => `<span class="lico">${k === 'going' ? '<span class="ui-caret"></span>' : thin(OI[k] || OI.box)}</span>`;
const livt = (s) => `<span class="livt ${s.look}">${s.look === 'going' ? '<span class="ui-caret"></span>' : '<i></i>'}${esc(s.word)}</span>`;
const oBtn = (what, name, label, cls, more) => `<button class="ui-button sm${cls ? ` ${cls}` : ''}" data-odo="${what}" data-oname="${esc(name)}"${more || ''}${O.going ? ' disabled' : ''}>${label}</button>`;
// name: its words, or what's in bold beside it; under: a second line
const oRow = (icon, name, under, mid, right, cls) => `<div class="pjrow still${under ? ' r2' : ''}${cls ? ` ${cls}` : ''}">${icon}<span class="nm">${name}${under ? `<small>${under}</small>` : ''}</span>${mid ? `<span class="ab">${mid}</span>` : ''}<span class="wh">${right}</span></div>`;

const onlineOf = (name) => (O.d ? O.d.list : []).find((x) => x.name === name) || null;
const hasOnline = () => !!O.d && O.d.list.length > 0;
// At the top of the page, and with several online beside each one's name.
const oActs = (x) => (x.can.pause ? oBtn('pause', x.name, 'Pause', 'quiet') : '') + (x.can.remove ? oBtn('ask', x.name, 'Remove', 'quiet') : '');
function onlineHead() {
  if (!O.d) return '';
  const l = O.d.list, put = O.d.put || (l.length === 1 && l[0].state.word === 'Removed') ? `<button class="ui-button sm" data-odo="put" data-oname="${l.length ? esc(l[0].name) : ''}">${thin(OI.website, 12)}Put online</button>` : '';
  return `<span class="ui-spacer"></span>${put}${l.length === 1 ? oActs(l[0]) : ''}`;
}
function addressRow(x) {
  const n = x.note, under = x.unseen ? esc(x.unseen) : n ? `${n.bad ? `<span class="badt">${esc(n.bad)}</span> ` : ''}${esc(n.say)}` : '';
  const open = x.url ? `<button class="ui-button sm${x.changes || x.trouble ? '' : ' primary'}" data-oopen="${esc(x.url)}">Open</button>` : '';
  return oRow(oIco(x.address ? 'website' : 'box'), x.address && x.url ? `<button class="olink" data-oopen="${esc(x.url)}">${esc(x.address)}</button>` : esc(x.address || x.title), under,
    x.also.length && !under && !x.changes ? `and ${esc(x.also.join(', '))}` : '', `${livt(x.state)}${x.can.on ? oBtn('go-on', x.name, 'Go on') : open}`);
}
// A domain that doesn't lead here yet: what to put in where it was bought, its name and its value, each to copy.
const domainRows = (d) => [oRow(oIco('website'), esc(d.domain), `${d.away ? 'It no longer leads here. ' : ''}${d.say ? `${esc(d.say)} ` : ''}Add ${d.records.length === 1 ? 'this line' : d.records.length === 2 ? 'these two lines' : 'these lines'} where you bought it.`, '', livt(d.away ? { look: 'bad', word: 'Leads elsewhere' } : { look: 'off', word: 'Waiting' })),
  ...d.records.map((r) => `<div class="pjrow still orec"><span class="ty">${esc(r.type)}</span>${[r.name, r.value].map((v, i) => `<span class="rv" title="${esc(v)}">${esc(v)}</span><button class="ui-button sm" data-ocopy="${esc(v)}" aria-label="Copy its ${i ? 'value' : 'name'}">Copy</button>`).join('')}</div>`)];
function onlineRows(x) {
  const t = x.trouble, c = x.changes;
  return [addressRow(x),
    O.ask === x.name ? oRow(oIco('box'), `Remove ${esc(x.title)}?`, `Offline now. ${x.until ? `No fee from ${esc(x.until)}. ` : ''}${x.copyDays ? `A copy of its data is kept for ${x.copyDays} days.` : 'A copy of its data is kept. Once it’s removed, you see until when.'}`, '', `<button class="ui-button sm quiet" data-odo="leave" data-oname="${esc(x.name)}">Cancel</button>${oBtn('remove', x.name, 'Remove', 'danger')}`) : '',
    t ? oRow(oIco(t.busy ? 'going' : 'box'), esc(t.title), esc(t.say), '', t.agent ? `<button class="ui-button sm" data-agent="${esc(t.agent.id)}">Open ${esc(t.agent.name)}</button>` : '') : '',
    c ? oRow(ico(I.version), c.n === 1 ? '1 change isn’t online yet' : `${c.n} changes aren’t online yet`, esc(c.names.join(', ')), '', oBtn('put', x.name, 'Put online', 'primary')) : '',
    ...x.domains.flatMap(domainRows)].filter(Boolean);
}
const insideSection = (x) => (x.parts.length ? section('', 'What’s inside', 0, `<span class="odim">${esc(x.tier)}</span>`, rowsOr(x.parts.map((p) => oRow(oIco(p.kind), esc(p.name), '', '', `${p.down ? livt({ look: 'bad', word: 'Down' }) : p.bar === null ? '' : `<span class="obar${p.bar >= 90 ? ' warn' : ''}"><i style="width:${p.bar}%"></i></span>`}${p.num || !p.down ? `<span class="num">${esc(p.num)}</span>` : ''}`)), '')) : '');
const VERS = 3; // shown before Show all
function versionsSection(x) {
  const l = x.versions, some = O.all.has(x.name) || l.length <= VERS + 1 ? l : l.slice(0, VERS);
  const rows = some.map((v) => oRow(ico(I.version), `Version ${v.version}`, '', esc(v.note), `${esc(dayTime(v.at))}<span class="oend">${v.down ? '<span class="badt">Down</span>' : v.now ? '<span class="okt">Online</span>' : x.can.back ? oBtn('back', x.name, 'Go back', '', ` data-oversion="${v.version}" aria-label="Go back to version ${v.version}"`) : ''}</span>`));
  return l.length ? section('', 'Versions', l.length, '', rowsOr(some.length < l.length ? rows.concat(`<button class="pjrow" data-oall="${esc(x.name)}"><span class="pjall">Show all ${l.length}</span><span class="wh"></span><span class="lico">${svg(I.right, 12)}</span></button>`) : rows, '')) : '';
}
const dayTime = (t) => (!t ? '' : isToday(t) ? `Today ${new Date(t).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}` : isToday(t + 864e5) ? 'Yesterday' : dayOf(t));
function onlineSections() {
  if (!hasOnline()) return '';
  const one = O.d.list.length === 1;
  return O.d.list.map((x) => section('pjonline', one ? 'Online' : esc(x.title), 0, one ? '' : oActs(x), rowsOr(onlineRows(x), ''))
    // What one looks for first: its versions, when there's something new or wrong.
    + (x.changes || x.trouble || (x.note && x.note.bad) ? versionsSection(x) + insideSection(x) : insideSection(x) + versionsSection(x))).join('');
}

async function loadOnline() {
  const n = ++O.n, d = await api.invoke('account-online', { id: ID }).catch(() => undefined);
  if (n !== O.n || d === undefined) return; // (asked again since; or it couldn't be got: what's there stays)
  const s = JSON.stringify(d);
  if (s === O.was) return;
  O.was = s; O.d = d; show();
}
async function onlineDo(a) {
  O.going = a.do; draw();
  try {
    let r = await call('account-online-do', { id: ID, ...a });
    // (A version from before may need more than what there's now.)
    if (r.fault && r.fault.word === 'needs_tier' && a.do === 'back') {
      const t = r.fault.needs || {}, fee = `$${(Number(t.month_micros) / 1e6).toFixed(2).replace(/\.00$/, '')} a month`;
      if (!(await ui.confirm(`Go back to version ${a.version} for ${fee}?`, `That version needs ${t.tier}.`, 'Go back'))) return;
      r = await call('account-online-do', { id: ID, ...a, tier: t.tier });
    }
    if (r.fault) toast(r.fault.say);
  } finally { O.going = ''; O.was = ''; await loadOnline(); draw(); }
}
// A click here. → whether it was for one of these.
async function onlineClick(e) {
  const q = (s) => e.target.closest(s);
  let b;
  if ((b = q('[data-oopen]'))) { await call('open', { url: b.dataset.oopen }); return true; }
  if ((b = q('[data-ocopy]'))) { await navigator.clipboard.writeText(b.dataset.ocopy); toast('Copied'); return true; }
  if ((b = q('[data-oall]'))) { O.all.add(b.dataset.oall); draw(); return true; }
  if (!(b = q('[data-odo]'))) return false;
  const name = b.dataset.oname, what = b.dataset.odo;
  if (what === 'ask' || what === 'leave') { O.ask = what === 'ask' ? name : ''; draw(); return true; }
  if (what === 'remove') O.ask = '';
  await onlineDo({ do: what, name, ...(what === 'back' && { version: Number(b.dataset.oversion) }) });
  return true;
}
const onlineLater = settle(loadOnline, 150, true);
// How it's doing changes by itself, out there: looked at again while it's on screen.
setInterval(() => { if (hasOnline() && document.visibilityState === 'visible') onlineLater(); }, 30000);

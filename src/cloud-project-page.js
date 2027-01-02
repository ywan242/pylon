'use strict';
// A project's page and what the user does there for what's online (docs/CLOUD-PROJECT.md). How it stands comes from cloud-project.js
// (Online), in words from cloud-project-view.js. Putting it online is its agent's work: the button only says so to it.
const { Refused } = require('./account');
const { facts } = require('./cloud-project-view');

const HOUR = 3600000;
const SAYS = 'Put this online.';

// o: { account, cloud, asks, online, projects: projects-main.js, conns, reply(task, text), open(task), busy(task), ofPylon(project), newAgent(project) }
function makePage(o) {
  const { cloud, asks, online } = o;
  let offer = { at: 0, has: false };
  // Whether Cloud puts projects online at all: asked once an hour, also by who isn't signed in.
  async function offered() {
    if (Date.now() - offer.at > HOUR) { try { offer = { at: Date.now(), has: ((await cloud.get('cloud', 'offers', {}, { open: true })).offers || []).some((x) => x.offer === 'project') }; } catch (e) { offer = { at: Date.now() - HOUR + 60000, has: offer.has }; } }
    return offer.has;
  }
  const agent = (id) => { const t = id && o.conns.task(id); return t && !t.archived ? { id: t.id, name: t.name || '', busy: !!o.busy(t) } : null; };
  const project = (id) => { const p = o.projects.projects().get(String(id || '')); return p && !p.archived && !o.ofPylon(p) ? p : null; };
  // → { put: the button shows, list: what's online (cloud-project-view.js) }, or null: nothing of it shows
  async function view(id) {
    const p = project(id);
    if (!p) return null;
    const [has, l] = await Promise.all([offered(), online.view(p.id)]);
    return has || l.length ? { put: has && !l.length, list: facts(l, { agent }) } : null;
  }
  // The agent that put it online, if it's on this project still, or the project's first one. → it, or null: there's none
  function asked(p, name) {
    const b = name && online.of(name), t = b && b.task && o.conns.task(b.task);
    return (t && !t.archived && o.projects.projectOf(t) === p && t) || o.projects.projectLead(p);
  }
  async function does(x) {
    const p = project(x.id), name = String(x.name || ''), who = { agent: 'You', name };
    if (!p) throw new Refused('misuse', 'This project isn’t here.');
    if (x.do === 'put') { const t = asked(p, name); if (t) { o.reply(t, SAYS); o.open(t.id); } else o.newAgent(p); return { asked: t ? t.name : '' }; }
    if (!online.names(p.id).includes(name)) throw new Refused('not_found', 'That’s no longer online.');
    switch (x.do) {
      case 'pause': return cloud.change('cloud', 'pause', { ...who, on: true });
      case 'go-on': return asks.buy('pause', { ...who, on: false }, {});
      // A version from before, again, as a new one. tier: the user said yes to the higher one it needs.
      // (Its user did it here: its agent isn't woken for it.)
      case 'back': {
        const r = await asks.buy('back', { ...who, version: Number(x.version), with_data: false, ...(x.tier && { tier: String(x.tier) }) }, {});
        online.keep(name, { failed: null, sent: { print: '', before: 0, at: '', by: '', here: true } }); // (only now: refused, what was on its way is still its agent's)
        return r;
      }
      case 'remove': return cloud.change('cloud', 'remove', { ...who, keep_copy: true });
      default: throw new Refused('misuse', `No ${x.do}.`);
    }
  }
  // What the page asks for. → its answer, or { fault: { word, say, needs } }. No agent can call this (operate.js).
  async function act(a) {
    const x = a || {};
    try {
      const r = await does(x);
      if (x.do !== 'put') await online.look(String(x.name), true);
      return r || {};
    } catch (e) {
      if (!(e instanceof Refused)) throw e;
      return { fault: { word: e.word, say: e.message, needs: e.needs || null } };
    }
  }
  return { view, act };
}

module.exports = { makePage, SAYS };

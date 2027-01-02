'use strict';
// A setup an agent asked for (pyl connect), in the conversation that asked: what it needs from the user is a card there too, its
// page opens beside it, and one row says how far it is. The setup's task keeps who asked (askers, the first one first) and what for
// (why); a conversation that asked keeps where (a step { kind: 'setup', task, name, at }). One the user began with “+” has no askers.
const { startOf } = require('./settingup');
const WHY_MOST = 48; // (about 40 is asked for: one line of a card)
// “to move the shop”, however it's written.
const whyOf = (s) => startOf(String(s || '').trim().replace(/^to\s+/i, '').replace(/[.\s]+$/, ''), WHY_MOST);

// cardsWait: asks-main. handsOf: layout-main. setUp: connections-main. The rest: ground, main.
module.exports = function setupAsks({ conns, settingUp, cardsWait, handsOf, setUp, taskName, sendPages, pushState }) {
  const askedBy = (t) => (t && t.setup ? t.askers || (t.from ? [t.from] : []) : []); // (from alone: begun before askers were kept)
  // Who sees its cards now. (Ready and told, it's over for them: what the user asks for later on the connection's page is theirs.)
  const askersOf = (t) => (t && !t.toldFrom && !t.archived ? askedBy(t).map((a) => conns.task(a.id)).filter((a) => a && !a.archived) : []);
  const setupsOf = (task) => conns.tasks.filter((t) => t.setup && askersOf(t).some((a) => a.id === task.id));
  // Every conversation one waits in, and which: { asker's id → the setup's }. One look through the tasks, for the left panel.
  const waitingAt = () => new Map(conns.tasks.filter((t) => t.setup && askersOf(t).length && cardsWait(t).length).flatMap((t) => askersOf(t).map((a) => [a.id, t.id])));
  // Its cards, for the conversation that asked.
  const cardsFor = (task) => setupsOf(task).flatMap((t) => cardsWait(t).map((c) => Object.assign(c, { task: t.id, name: taskName(t) })));
  // Its pages that need the user now, beside a conversation that asked: tab ids, and servers whose terminal asks.
  const tabsFor = (task) => new Set(setupsOf(task).flatMap((t) => [(handsOf(t) || {}).tab].concat(cardsWait(t).map((c) => c.tab))).filter(Boolean));
  const handsFor = (task) => setupsOf(task).map(handsOf).find(Boolean) || null;

  // The gray line of its cards, wherever they are: “For Builder, to move Pylon’s services”.
  function lineFor(t) {
    const a = askedBy(t)[0], x = a && conns.task(a.id), name = a && (x ? taskName(x) : a.name);
    return !a ? '' : `For ${!x || x.kind === 'agent' ? name : `“${startOf(name, 30)}”`}${t.why ? `, to ${t.why}` : ''}`;
  }

  // How one stands, for its row: also once its conversation is archived, or Pylon was restarted. name: what it was called then.
  function standing(id, name) {
    const t = conns.task(id), c = t && conns.get(t.connId), s = (c && c.setup && c.setup.task === id && c.setup) || {};
    const is = (state, words) => ({ task: id, conn: c ? c.id : '', name: t ? taskName(t) : name || '', state, words });
    if (!t) return is('stopped', 'No longer there');
    if (t.toldFrom) return is('ready', 'Ready');
    const card = t.archived ? null : cardsWait(t)[0];
    if (card) return is('needs', card.k === 'signin' ? 'Waits for you to sign in' : card.k === 'open' ? 'Waits for you on its page' : 'Waits for your answer');
    if (s.doneAt) return is('ready', 'Ready');
    const now = s.task ? settingUp.stateOf(c) : t.status;
    if (now === 'running' || now === 'needs') return is('running', s.now || '');
    return is('stopped', !c ? 'Removed' : s.short || (t.status === 'stopped' ? 'Stopped' : 'Not finished'));
  }
  const setupsIn = (task) => Object.fromEntries((task.steps || []).filter((s) => s.kind === 'setup').map((s) => [s.task, standing(s.task, s.name)]));

  // pyl connect, from the conversation `from` ('': a terminal). One being set up for another agent already: this one asks too.
  // → { id, busy: it was going on, joined: and this one hears of it }
  function connectTask(c, fromId, ws, said) {
    const state = settingUp.stateOf(c), from = conns.task(fromId), had = ['running', 'needs'].includes(state) && c.setup.task !== fromId ? conns.task(c.setup.task) : null;
    // (One that was ready and told everyone, and goes on for more since: it begins anew with whoever asks now.)
    const t = had || setUp(c, '', { ws, from, said }), anew = !had || !!t.toldFrom, by = anew ? [] : askedBy(t), joins = !!from && (anew || by.length > 0);
    if (anew && from) conns.updateTask(t.id, { why: whyOf(said.why), from: { id: from.id, name: taskName(from) }, toldFrom: false });
    if (joins && !by.some((a) => a.id === from.id)) {
      conns.updateTask(t.id, { askers: by.concat([{ id: from.id, name: taskName(from) }]) });
      conns.updateTask(from.id, { steps: conns.task(from.id).steps.concat([{ kind: 'setup', task: t.id, name: taskName(t), at: Date.now() }]) });
    }
    sendPages('tasks', null); pushState();
    return { id: t.id, busy: !!had, joined: !!had && joins };
  }

  return { askedBy, askersOf, setupsOf, waitingAt, cardsFor, tabsFor, handsFor, lineFor, standing, setupsIn, connectTask };
};

'use strict';
// Why someone else's agent waits, when it's its AI that can't go on (src/trouble.js): its owner's Mac says which kind, the AI's
// name and until when, nothing more (no account, no error, no numbers); the guest's Pylon makes the words, in their own time.
// Pure: guests-main.js sends it with the conversation, visit.js takes it in, state-main.js shows it.
const { day } = require('./trouble');
const KINDS = ['signedout', 'missing', 'limit', 'offline', 'crash'];

// What's said of agent t. view: its AI's trouble as its owner sees it (aiView), none while it's only tried again.
const saidOf = (t, name, view) => (t.status === 'waits' ? { kind: view ? view.kind : '', name, until: (view && view.until) || 0 } : null);
// What came. null: an older Pylon, which says nothing of it. here: a time of theirs, by this Mac's clock.
const takenIn = (x, here) => (x && typeof x === 'object' ? { kind: KINDS.includes(x.kind) ? x.kind : '', name: (typeof x.name === 'string' && x.name.slice(0, 40)) || 'AI', until: Number.isFinite(x.until) && x.until > 0 && x.until < 8e15 ? here(x.until) : 0 } : null);

// The words, as a conversation's own AI trouble has them (t.ai). from: whose it is; wrote: a message of the guest's waits there.
// null: nothing to say yet.
function words(ai, from, wrote, now) {
  const its = `${from}’s`, goes = wrote ? 'Your message goes' : 'It goes on', w = (name, line, short) => ({ kind: ai ? ai.kind : '', name, line, short, act: '', needs: false });
  if (!ai) return w(`${its} AI`, `${its} AI can’t go on right now.${wrote ? ' Your message goes once it can.' : ''}`, `${its} AI can’t go on`);
  const n = ai.name;
  switch (ai.kind) {
    case 'limit': return ai.until
      ? w(n, `${its} ${n} limit is used up until ${day(ai.until, now)}. ${goes} by itself then.`, `${n}: until ${day(ai.until, now)}`)
      : w(n, `${its} ${n} limit is used up. ${goes} by itself once it resets.`, `${n}: limit reached`);
    case 'signedout': return w(n, `${n} is signed out on ${its} Mac. ${goes} once ${from} signs in.`, `${n} is signed out`);
    case 'missing': return w(n, `${n} isn’t on ${its} Mac any more. ${goes} once ${from} installs it.`, `${n} isn’t installed`);
    case 'offline': return w(n, `${its} Mac can’t reach ${n}. ${goes} by itself once it can.`, `Can’t reach ${n}`);
    case 'crash': return w(n, `${n} stopped unexpectedly on ${its} Mac. ${goes} once ${from} starts it again.`, `${n} stopped`);
    default: return null;
  }
}

module.exports = { saidOf, takenIn, words };

'use strict';
// Whom an agent's commands were begun for (docs/ACCOUNT.md, Guests). Whose turn it is now isn't enough: a script a guest's turn left
// running would count as the user's once the user writes. So the key pyl sends (run-main.js, taskKey) is one for each person, an
// agent's program gets that of whoever it begins for, and what it started keeps it.
const guests = new Map(); // key → { id, name }; not here: the user's
const guest = (key) => guests.get(key) || null;
let came = () => {}; // told when a program begins for somebody else (app-seller.js)
const of = (key, who) => { if (who && who.id) { guests.set(key, { id: who.id, name: who.name || '' }); came(); } };
const same = (key, who) => ((guest(key) || {}).id || '') === ((who || {}).id || '');
// A command of task t with this key; r: t's program. → { guest: whose it was begun for, or null, mixed: the program itself was, and goes on in another's turn:
// which of its commands are whose can't be told. What's the user's alone stays shut to it then; the rest goes by the turn }
function by(key, t, r) {
  const g = guest(key);
  return { guest: g, mixed: !!g && !!r && r.busy && r.key === key && !same(key, t.turnOf) };
}
// Whose job what task t's command hands on is. scope: the command's (commands-main.js, pylDo)
const whose = (t, scope) => (scope && scope.task === t.id && scope.begun) || t.turnOf || null;

module.exports = { told: (f) => { came = f; }, guest, of, same, by, whose };

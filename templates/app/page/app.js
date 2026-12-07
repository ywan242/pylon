// What the app shows. pylon.call runs one of its functions; pylon.on hears its events.
const $ = (s) => document.querySelector(s);
let date = new Date().toLocaleDateString('en-CA'); // YYYY-MM-DD, here

async function load() {
  const d = await pylon.call('day', { date });
  pylon.frame.set({ title: document.title, meta: new Date(date + 'T12:00').toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' }) });
  const ul = $('#notes');
  ul.textContent = '';
  if (!d.notes.length) { const li = document.createElement('li'); li.className = 'empty'; li.textContent = 'No notes yet'; ul.append(li); }
  for (const n of d.notes) {
    const li = document.createElement('li');
    const t = document.createElement('span'); t.textContent = n.text;
    const by = document.createElement('span'); by.className = 'by'; by.textContent = n.by;
    li.append(t, by);
    ul.append(li);
  }
}
$('#add').addEventListener('submit', async (e) => {
  e.preventDefault();
  const text = $('#text').value.trim();
  if (!text) return;
  $('#text').value = '';
  await pylon.call('add', { text, date });
});
// Shown fresh whenever its data changes: a note added here or by an agent, or a file edited directly.
pylon.on('note.added', (e) => { if (e.date === date) load(); });
pylon.on('data.changed', ({ files }) => { if (files.includes(`days/${date}.json`)) load(); });
load();

'use strict';
// What a whole workspace takes along (src/moving-things.js, src/moving-comments.js): made-up notes, sheets, designs, files, an
// app, a calendar, comments and other folders go from one Pylon's folder to another's with Pylon's own apps on both sides, are
// changed here, there and in both, and come back: nothing is overwritten, and what's known of each comes too. By itself: node scripts/check-moving-things.js
const fs = require('fs'), os = require('os'), path = require('path');
const F = require('../src/moving-files'), T = require('../src/moving-things'), SAID = require('../src/moving-comments'), { Side, Trips, VERSION } = require('../src/moving');
const { Notes } = require('../src/notes'), { Sheets } = require('../src/sheets'), { Designs } = require('../src/designs'), { Calendar } = require('../src/calendar');
const { Files } = require('../src/files'), { Videos } = require('../src/videos'), { Dashboards } = require('../src/dashboards'), { Apps } = require('../src/apps'), { Comments } = require('../src/comments'), { Made } = require('../src/made');
const top = fs.mkdtempSync(path.join(os.tmpdir(), 'moving-things-'));
const bad = [], ok = (is, what) => { if (!is) bad.push(what); };

// A Pylon with one workspace, Shop, whose number is another in each.
function pylon(name, id) {
  const at = path.join(top, name), dir = path.join(at, 'Shop'), P = { name, id, dir, told: [] };
  const B = P.B = { id, dir, notes: new Notes(path.join(dir, 'Notes')), sheets: new Sheets(path.join(dir, 'Sheets')), designs: new Designs(path.join(dir, 'Designs')), calendar: new Calendar(path.join(dir, 'Calendar')), files: new Files(path.join(dir, 'Files'), {}),
    videos: new Videos(path.join(dir, 'Videos')), dashboards: new Dashboards(path.join(dir, 'Dashboards'), path.join(at, 'kept')), apps: new Apps(path.join(dir, 'Apps')), comments: new Comments(path.join(at, 'comments.json')) };
  P.made = new Made(path.join(at, 'made.json'));
  B.notes.on('event', (n, d) => P.told.push(`${n} ${d.rel}`));
  const o = { id, made: P.made, share: null, pins: 1, tasks: 0 }, more = () => ({ more: T.others(dir, ['Agents/Ann']) });
  let as = {};
  P.side = new Side(path.join(at, 'moving'), { changed() {}, busy: () => '', rest() {}, wake() {}, left() {}, fits: () => '', lacks: async () => false, lives: () => false, undone: async () => {}, place: async () => ({}), hold: async (man, fn) => { await T.settled(B); return fn(); },
    async gather(what, out) {
      await T.settled(B);
      const held = new Set(B.files.db.prepare('select rel from files where secret > 0').all().map((f) => 'Files/' + f.rel)), c = T.calendar(B.calendar);
      for (const [n, s] of Object.entries(c.text)) fs.writeFileSync(path.join(out, n), s);
      const s = await SAID.list(B, as);
      for (const [n, x] of Object.entries(s.text)) fs.writeFileSync(path.join(out, n), x);
      for (const [n, p] of Object.entries(s.pics)) fs.copyFileSync(p, path.join(out, n));
      return { parts: { 'have:shop': await T.list(dir, Object.assign(more(), { held })), 'cal:shop': { files: c.files, left: [] }, 'said:shop': { files: s.files, left: [] } }, things: Object.assign({ stays: T.stays(B, Object.assign({}, o, { more: SAID.stays(B) })), said: s }, T.about(B, o)), sum: {} };
    },
    roots: (man, out) => ({ 'have:shop': dir, 'cal:shop': out, 'said:shop': out }), here: () => ({ 'have:shop': dir }), places: () => ({ 'have:shop': dir }),
    looks: (k) => (k === 'have:shop' ? { list: (root) => T.list(root, more()), unit: T.unit, loose: T.loose, main: T.main } : null), now: async (man, r, k) => (k === 'cal:shop' ? T.calendar(B.calendar).files : k === 'said:shop' ? (await SAID.list(B, as)).files : null),
    placing: (man, r, plan) => T.expect(B, plan['have:shop']),
    live(man, r, rep, blob, plan) { rep.both = T.calendarIn(B.calendar, plan['cal:shop'], (p) => fs.readFileSync(blob(man.parts['cal:shop'].files[p].h), 'utf8'), r.peer.name); T.tell(B, o, plan['have:shop'], man.things, r.peer.name);
      const s = man.parts['said:shop'].files; as = SAID.names(as, plan['have:shop'], (p) => T.unit(p) || p); rep.said = SAID.put(B, plan['said:shop'], man.things.said, as, (p) => fs.readFileSync(blob(s[p].h), 'utf8'), (p) => blob(s[p].h)); rep.stays = man.things.stays; rep.left = man.parts['have:shop'].left; } });
  return P;
}
(async () => {
  const mac = pylon('Mac', 'shop'), srv = pylon('Server', 'shop-2'), read = (P, f) => { try { return fs.readFileSync(path.join(P.dir, f), 'utf8'); } catch (e) { return null; } };
  const write = (P, f, s) => { fs.mkdirSync(path.dirname(path.join(P.dir, f)), { recursive: true }); fs.writeFileSync(path.join(P.dir, f), s); };
  const trips = new Trips(mac.side, { pace: 10, name: () => 'Mac', closing: () => false, changed() {}, over() {}, far: async (p, a) => JSON.parse(JSON.stringify(await srv.side.answer({ id: 'm1', name: 'Mac' }, a))) });
  const go = async (dir) => { const t = trips.start(dir, { id: 's1', name: 'Server' }, { agents: [], projects: [], things: ['Shop'] }); await trips.go(t); if (t.state !== 'done') throw new Error(`${dir}: ${JSON.stringify(t)}`); return t.report; };
  const same = (x, y) => JSON.stringify(x) === JSON.stringify(y);
  // Here: one of each.
  const M = mac.B, S = srv.B;
  M.notes.write('Prices.md', '# Prices\nten', 'Claude Code', { task: 't1' }); mac.made.made('note|shop|Prices.md', 't1', 'Ann'); M.notes.write('Ideas/Both.md', '# Both\none');
  const old = Date.now() / 1000 - 9e5; fs.utimesSync(path.join(mac.dir, 'Notes/Prices.md'), old, old);
  await M.sheets.create('Stock', { rows: [['Tea', 3]], by: 'Claude Code' }); mac.made.made('sheet|shop|Stock.xlsx', 't1', 'Ann');
  for (const n of ['Home', 'Cart']) { write(mac, `Designs/${n}/design.json`, JSON.stringify({ title: n, boards: [{ id: 'a', title: 'A' }], version: 1 })); write(mac, `Designs/${n}/boards/a.html`, `<p>${n}`); }
  mac.made.made('design|shop|Home', 't1', 'Ann');
  write(mac, 'Files/Bills/may.txt', 'May: 12 euros'); write(mac, 'Files/Bills/.env', 'X=made-up'); write(mac, 'Files/plain.txt', '-----BEGIN PRIVATE KEY-----\nmade-up\n-----END PRIVATE KEY-----'); await M.files.scan(); M.files.setAbout('Bills', 'What was paid');
  write(mac, 'Apps/tally/app.json', '{"name":"Tally"}'); write(mac, 'Apps/tally/data/n.json', '1'); write(mac, 'Apps/tally/.pylon/local.json', '{"shop":"my-shop"}'); write(mac, 'Apps/tally/.pylon/items.json', '{"a":{"n":1}}');
  write(mac, 'Downloads/x.zip', 'x'); write(mac, 'Designs/.trash/Old/design.json', '{}');
  const fair = M.calendar.add({ title: 'Fair', cal: 'work', start: '2027-02-01' }), call = M.calendar.add({ title: 'Call', cal: 'work', start: '2027-02-02T10:00' }), off = M.calendar.add({ title: 'Day off', cal: 'personal', start: '2027-02-03' });
  M.calendar.setCal('work', { name: 'Shop work' });
  // There: a note and a design by the same names already, and an entry of its own.
  S.notes.write('Prices.md', '# Prices\nthere before'); write(srv, 'Designs/Cart/design.json', JSON.stringify({ title: 'Cart', boards: [], version: 9 }));
  S.calendar.add({ title: 'Server’s own', cal: 'personal', start: '2027-03-01' });
  // Other folders, loose files, a folder of an agent that's gone; comments on a design, a note and a sheet, and one not sent yet.
  write(mac, 'Photos/may/a.jpg', 'jpg'); write(mac, 'Photos/node_modules/x/i.js', 'x'); write(mac, 'Photos/.env', 'X=made-up'); write(mac, 'Photos/list.txt', 'token sk_live_madeupmadeupmadeup'); write(mac, 'Photos/.claude/own.md', 'own'); write(mac, 'Photos/x.tmp', 'tmp');
  write(mac, 'loose.txt', 'loose'); write(mac, 'Agents/Old/Memory.md', 'old'); write(mac, 'Agents/Ann/Memory.md', 'ann'); write(mac, 'Memory.md', 'shop'); write(mac, 'Agents/agents.json', '[]'); write(mac, '.pylon/workspace.json', '{}');
  write(srv, 'Photos/there.txt', 'there'); write(srv, 'loose.txt', 'loose there');
  const MC = M.comments, SC = S.comments, says = (C, key) => C.draftsOf(key).map((x) => x.text).join(), sent = (C, key, text, state) => { C.draft(key, { text }); const b = C.send(key, { title: 'x', to: 't1' }); C.edit(b.id, (x) => { x.state = state || 'done'; }); return b.id; };
  const book = (P) => `sheet:${path.join(P.dir, 'Sheets', 'Stock.xlsx')}`;
  const c1 = sent(MC, 'design:Cart', 'Bigger', 'done'), c2 = sent(MC, book(mac), 'Add a row'), c3 = sent(MC, 'design:Home', 'At it', 'working'), c4 = sent(SC, 'design:Cart', 'Theirs');
  const app = sent(MC, 'app:tally', 'Blue'); MC.edit(app, (x) => { x.edits = { files: true }; x.root = '/made-up'; });
  const pic = 'ab'.repeat(8); fs.mkdirSync(MC.picDir, { recursive: true }); fs.writeFileSync(path.join(MC.picDir, `${pic}.png`), 'png');
  const d1 = MC.draft('note:Ideas/Both.md', { text: 'Shorter', pic }); MC.pick('design:Home', 't1');
  await new Promise((r) => setTimeout(r, 600)); srv.told.length = 0;

  let r = await go('to');
  ok(read(srv, 'Notes/Prices.md').includes('there before') && read(srv, 'Notes/Prices (from Mac).md').includes('ten'), 'a note by the same name was written over');
  ok(Math.abs(fs.statSync(path.join(srv.dir, 'Notes/Prices (from Mac).md')).mtimeMs / 1000 - old) < 2, 'a note’s date');
  ok(S.notes.info('Prices (from Mac).md').lastAgent === 'Claude Code' && (srv.made.get('note|shop-2|Prices (from Mac).md') || {}).task === 't1' && !srv.made.get('note|shop-2|Prices.md'), 'who wrote a note');
  ok(read(srv, 'Notes/Ideas/Both.md') === read(mac, 'Notes/Ideas/Both.md'), 'a note in a folder');
  const cells = async (B) => [...(await B.sheets.get(B.sheets.resolve('Stock'))).sheets[0].cells.values()].map((c) => c.v).join();
  ok(await cells(S) === 'Tea,3', `a sheet: ${await cells(S)}`);
  ok(S.designs.list().map((d) => d.title).sort().join() === 'Cart,Cart (from Mac),Home' && read(srv, 'Designs/Cart (from Mac)/boards/a.html') === '<p>Cart' && read(srv, 'Designs/Cart/boards/a.html') === null, `designs: ${S.designs.list().map((d) => d.title)}`);
  ok((srv.made.get('design|shop-2|Home') || {}).task === 't1', 'who made a design');
  ok(read(srv, 'Files/Bills/may.txt') === 'May: 12 euros' && S.files.folderRow('Bills').about === 'What was paid', 'a file, and what its folder is for');
  ok(read(srv, 'Files/Bills/.env') === null && read(srv, 'Files/plain.txt') === null && r.left.filter((x) => x.why === 'key' && x.p.startsWith('Files/')).length === 2, `a file with a key went along, or wasn't named: ${JSON.stringify(r.left)}`);
  ok(same(S.apps.items('tally'), { a: { n: 1 } }) && read(srv, 'Apps/tally/data/n.json') === '1' && read(srv, 'Apps/tally/.pylon/local.json') === null, 'an app');
  ok(S.calendar.entries.map((e) => e.title).sort().join() === 'Call,Day off,Fair,Server’s own' && S.calendar.cal('work').name === 'Shop work', `the calendar: ${S.calendar.entries.map((e) => e.title)}`);
  // What would be lost if it were removed now: what came along isn't in it; a link to something elsewhere is, a dead one or one to the system isn't.
  const none = { links: [], comments: 0, tasks: 0, agents: 0, aside: [], held: [] }, root = path.join(top, 'Server'), had = S.comments.list; fs.mkdirSync(path.join(top, 'elsewhere'), { recursive: true });
  const bare = await T.look(S, T.others(srv.dir, []), root); ok(bare.anything && !bare.links.length && !T.lost(S, none).length, `nothing would be lost: ${bare.links} / ${T.lost(S, none)}`);
  for (const [n, to] of [['Linked', '../../elsewhere'], ['Dead', '../../nowhere'], ['System', '/usr/bin'], ['Inside', path.join(srv.dir, 'Notes')]]) fs.symlinkSync(to, path.join(srv.dir, n));
  write(srv, 'Downloads/y.zip', 'y'); S.comments.list = had.concat([{ id: 'c1', state: 'working' }]);
  const l = (await T.look(S, T.others(srv.dir, []), root)).links, lost = T.lost(S, { links: l, comments: S.comments.open().length, tasks: 2, agents: 1, aside: ['Site'], held: ['Shop'] });
  ok(same(lost, ['Downloads', 'what Linked leads to', 'a comment an agent is still at work on', '2 one-off jobs', 'an archived agent', 'what was set aside in Site', 'changes never joined in Shop']), `what would be lost: ${lost}`);
  // So is one in an agent's or a project's own folder, by its name; not in what's built again, nor in what's skipped. By itself it's nothing that goes.
  for (const [n, to] of [['Agents/Ann/Data', '../../../../elsewhere'], ['Agents/Ann/Notes', '../../Notes'], ['Projects/Site/Code/raw', path.join(top, 'elsewhere')], ['Projects/Site/Code/node_modules/x', path.join(top, 'elsewhere')], ['Projects/Site/Copies/raw', path.join(top, 'elsewhere')]]) { fs.mkdirSync(path.dirname(path.join(srv.dir, n)), { recursive: true }); fs.symlinkSync(to, path.join(srv.dir, n)); }
  const own = (d, name, skip) => ({ name, dir: path.join(srv.dir, d), skip }), deep = (await T.look(S, T.others(srv.dir, ['Agents/Ann', 'Projects/Site']), root, [own('Agents/Ann', 'Ann'), own('Projects/Site', 'Site', (rel) => rel === 'Copies'), own('Agents/Gone', 'Gone')])).links;
  ok(same(deep, ['Linked', 'Ann/Data', 'Site/Code/raw']), `links in an agent's and a project's folder: ${deep}`);
  for (const f of ['Agents/Ann', 'Projects/Site', 'Linked', 'Dead', 'System', 'Inside', 'Downloads']) fs.rmSync(path.join(srv.dir, f), { recursive: true }); S.comments.list = had;
  const empty = pylon('Empty', 'e'), any = async () => (await T.look(empty.B, T.others(empty.dir, []), path.join(top, 'Empty'))).anything;
  ok(!await any(), 'an empty workspace has something'); write(empty, 'Plans/.env', 'X=made-up'); ok(await any(), 'one with only a file that may hold a key has nothing'); fs.rmSync(path.join(empty.dir, 'Plans'), { recursive: true });
  empty.B.comments.list.push({ id: 'c1' }); ok(await any(), 'one with only a comment has nothing'); empty.B.comments.list.pop();
  ok(same(T.missed([...r.stays, 'Undo of what a comment changed in an app', '2 archived agents that changed this Pylon itself', 'A one-off job without an agent']), ['Downloads', 'A comment an agent is still at work on', 'A one-off job without an agent']), `what a person would miss: ${T.missed(r.stays)}`);
  empty.B.comments.draft('design:Home', { text: 'x' }); ok(await any(), 'one with only a comment not sent yet has nothing');
  ok(['Downloads', 'What’s pinned'].every((x) => r.stays.includes(x)) && r.stays.some((x) => /^Which connection/.test(x)), `what stays: ${r.stays}`);
  ok(read(srv, 'Downloads/x.zip') === null && read(srv, 'Designs/.trash/Old/design.json') === null, 'something went that stays');
  await new Promise((r) => setTimeout(r, 700));
  ok(!srv.told.length, `hooks were told of notes that came: ${srv.told}`);

  ok(read(srv, 'Photos/may/a.jpg') === 'jpg' && read(srv, 'Photos/there.txt') === 'there' && read(srv, 'Photos/.claude/own.md') === 'own' && read(srv, 'Photos/x.tmp') === 'tmp' && read(srv, 'Agents/Old/Memory.md') === 'old', 'another folder');
  ok(read(srv, 'loose.txt') === 'loose there' && read(srv, 'loose (from Mac).txt') === 'loose', 'a loose file by the same name');
  ok(read(srv, 'Agents/Ann/Memory.md') === null && read(srv, 'Agents/agents.json') === null && read(srv, 'Memory.md') === null && read(srv, '.pylon/workspace.json') === null, 'what goes another way, or is Pylon’s own, went');
  ok(read(srv, 'Photos/.env') === null && read(srv, 'Photos/list.txt') === null && read(srv, 'Photos/node_modules/x/i.js') === null && ['Photos/.env key', 'Photos/list.txt key', 'Photos/node_modules again'].every((x) => r.left.some((y) => `${y.p} ${y.why}` === x)), `keys and what’s fetched, in another folder: ${JSON.stringify(r.left)}`);
  ok((SC.get(c1) || {}).key === 'design:Cart (from Mac)' && SC.get(c4).key === 'design:Cart' && (SC.get(c2) || {}).key === book(srv), `what comments are on: ${SC.list.map((b) => b.key)}`);
  ok(!SC.get(c3) && says(SC, 'note:Ideas/Both.md') === 'Shorter' && fs.existsSync(path.join(SC.picDir, `${pic}.png`)) && SC.to['design:Home'].id === 't1' && SC.last[book(srv)] === 1, 'a draft, its picture, who was picked; one still worked on waits');
  ok(!SC.get(app).edits && r.stays.some((x) => /^Undo/.test(x)) && r.stays.some((x) => /^A comment an agent/.test(x)) && !r.stays.some((x) => /^(Comments|Other folders)/.test(x)), `what stays of comments: ${r.stays}`);

  // Nothing changed: nothing is there twice.
  r = await go('to');
  ok(!r.beside.length && !r.both.length, `the same again: ${JSON.stringify(r.beside)}`);

  // Changed there, here, in both; gone there.
  S.notes.write('Ideas/Both.md', '# Both\nthere'); M.notes.write('Ideas/Both.md', '# Both\nhere'); S.notes.write('New.md', '# New', 'Codex', { task: 't2' });
  write(srv, 'Designs/Home/boards/a.html', '<p>there'); write(srv, 'Designs/Home/boards/b.html', '<p>b'); write(mac, 'Designs/Home/boards/a.html', '<p>here');
  const sheet = S.sheets.resolve('Stock'); await S.sheets.change(sheet, 'Codex', 'x', (b) => b.sheets[0].cells.set(1, { v: 9 })); // (saved a moment later: the move waits for it)
  await M.sheets.get(M.sheets.resolve('Stock'));
  fs.rmSync(path.join(srv.dir, 'Files/Bills/may.txt')); write(srv, 'Files/Bills/June.txt', 'June'); await S.files.scan();
  S.calendar.change(fair.id, { title: 'Fair, there' }); M.calendar.change(fair.id, { title: 'Fair, here' }); S.calendar.change(call.id, { start: '2027-02-02T11:00' }); S.calendar.remove(off.id);
  MC.edit(c3, (x) => { x.state = 'done'; }); MC.edit(c1, (x) => { x.seen = true; }); SC.edit(c1, (x) => { x.undone = 5; }); SC.edit(app, (x) => { x.seen = true; });
  MC.draft('note:Ideas/Both.md', { id: d1.id, text: 'Shorter, here' }); SC.draft('note:Ideas/Both.md', { id: d1.id, text: 'Shorter, there' }); const c5 = sent(SC, 'design:Cart (from Mac)', 'On ours'), d2 = SC.draft('design:Home', { text: 'New there' });
  write(srv, 'Photos/may/a.jpg', 'changed there'); fs.rmSync(path.join(srv.dir, 'Photos/x.tmp')); write(mac, 'Photos/here.txt', 'here');
  r = await go('back');
  ok(MC.get(c1).key === 'design:Cart' && MC.get(c1).seen && MC.get(c1).undone === 5 && MC.get(c5).key === 'design:Cart' && MC.get(c4).key === 'design:Cart (from Server)', `comments, back: ${MC.list.map((b) => b.key)}`);
  ok(MC.get(app).seen && MC.get(app).edits.files && MC.get(app).root === '/made-up', 'Undo here after a comment came back');
  ok(MC.get(c3) && says(MC, 'note:Ideas/Both.md') === 'Shorter, here' && says(MC, 'note:Ideas/Both (from Server).md') === 'Shorter, there' && r.said.length === 1 && says(MC, 'design:Home (from Server)') === 'New there' && d2, `drafts, back: ${JSON.stringify(MC.drafts)}`);
  ok(read(mac, 'Photos/may/a.jpg') === 'changed there' && read(mac, 'Photos/x.tmp') === null && read(mac, 'Photos/here.txt') === 'here' && read(mac, 'Photos/.env') === 'X=made-up' && read(mac, 'Photos/node_modules/x/i.js') === 'x' && read(mac, 'loose.txt') === 'loose' && read(mac, 'loose (from Server).txt') === 'loose there', 'another folder, back');
  ok(read(mac, 'Notes/Ideas/Both.md').includes('here') && read(mac, 'Notes/Ideas/Both (from Server).md').includes('there') && read(mac, 'Notes/New.md') === '# New' && M.notes.info('New.md').by === 'Codex', 'notes, back');
  ok(read(mac, 'Designs/Home/boards/a.html') === '<p>here' && read(mac, 'Designs/Home/boards/b.html') === null && read(mac, 'Designs/Home (from Server)/boards/a.html') === '<p>there' && read(mac, 'Designs/Home (from Server)/boards/b.html') === '<p>b' && read(mac, 'Designs/Home (from Server)/design.json').includes('Home (from Server)'), 'a design changed in both');
  ok(await cells(M) === 'Tea,9', `a sheet changed there, open here: ${await cells(M)}`);
  ok(read(mac, 'Files/Bills/may.txt') === null && read(mac, 'Files/Bills/June.txt') === 'June' && read(mac, 'Files/Bills/.env') === 'X=made-up', 'files, back');
  ok(M.calendar.entries.map((e) => e.title).sort().join() === 'Call,Fair, here,Fair, there (from Server),Server’s own' && M.calendar.get(call.id).start === '2027-02-02T11:00' && r.both.join() === 'Fair, there (from Server)', `the calendar, back: ${M.calendar.entries.map((e) => e.title)}`);
  ok(read(mac, 'Notes/Prices.md').includes('ten') && read(mac, 'Notes/Prices (from Server).md').includes('there before'), `the one that was there before came over ours: ${fs.readdirSync(path.join(mac.dir, 'Notes'))}`);

  ok(S.designs.list().length === 3 && M.designs.list().some((d) => d.title === 'Cart' && read(mac, 'Designs/Cart/boards/a.html') === '<p>Cart'), 'a design that was there before came over ours');
  // And again and again: each keeps its own under its name and has the other's beside it, once.
  await go('to'); await go('back');
  const all = async (P) => Object.entries((await T.list(P.dir)).files).filter(([f]) => !/\.xlsx$/.test(f)).map(([f, x]) => `${f} ${x.h}`).sort().join('\n');
  const m1 = await all(mac), s1 = await all(srv), e1 = M.calendar.entries.length, talk = (C) => JSON.stringify([C.list, C.drafts, C.last]), c11 = talk(MC), c12 = talk(SC);
  ok(SC.get(c3) && MC.list.length === 6 && SC.list.length === 6 && says(SC, 'note:Ideas/Both.md') === 'Shorter, there' && says(SC, 'note:Ideas/Both (from Mac).md') === 'Shorter, here', `comments on both sides: ${MC.list.length}, ${SC.list.length}, ${says(SC, 'note:Ideas/Both.md')}`);
  ok(read(srv, 'Notes/Prices.md').includes('there before') && read(srv, 'Notes/Ideas/Both.md').includes('there') && read(srv, 'Notes/Ideas/Both (from Mac).md').includes('here') && read(mac, 'Notes/Ideas/Both.md').includes('here') && read(mac, 'Designs/Home/boards/a.html') === '<p>here' && read(srv, 'Designs/Home/boards/a.html') === '<p>there', 'one of the two came over the other later');
  for (const d of ['to', 'back', 'to']) { const x = await go(d); ok(!x.beside.length && !x.both.length, `${d} again, beside again: ${JSON.stringify(x.beside)} ${x.both}`); }
  ok(await all(mac) === m1 && await all(srv) === s1 && M.calendar.entries.length === e1 && talk(MC) === c11 && talk(SC) === c12, `nothing was changed, and still something moved: ${[await all(mac) === m1, await all(srv) === s1, M.calendar.entries.length === e1]}\n${c11}\n${talk(MC)}\n${c12}\n${talk(SC)}`);

  // Another Pylon that never had any of it: what's here isn't taken for gone.
  const two = pylon('Two', 'shop'), away = new Trips(mac.side, { pace: 10, name: () => 'Mac', closing: () => false, changed() {}, over() {}, far: async (p, a) => JSON.parse(JSON.stringify(await two.side.answer({ id: 'm1', name: 'Mac' }, a))) });
  const n = Object.keys((await T.list(mac.dir)).files).length, t = away.start('back', { id: 's2', name: 'Two' }, { agents: [], projects: [], things: ['Shop'] }); await away.go(t);
  ok(t.state === 'done' && Object.keys((await T.list(mac.dir)).files).length === n && M.calendar.entries.length === e1, 'an empty workspace elsewhere took something away here');

  // Names that are one on a Mac.
  const h = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, { h: v }])), p = (...a) => F.plan(...a).map((x) => `${x.do} ${x.to || x.p}`).join(', ');
  ok(p({}, h({ 'a.md': 1, 'A.md': 2 }), {}, [], 'X', { fold: true }) === 'put a.md, beside A (from X).md', 'two names that are one here');
  ok(p(h({ 'Home.md': 1, 'home.md': 1 }), h({ 'home.md': 1 }), h({ 'Home.md': 1 }), [], 'X', { fold: true }) === '', 'a name whose case changed');
  const twins = h({ 'a.md': 1, 'A.md': 2 }), one = h({ 'A.md': 2, 'a (from X).md': 1 }), three = h({ 'a.md': 1, 'A.md': 2, 'a (from X).md': 1 });
  ok(p(twins, one, twins, [], 'Y') === 'put a (from X).md', 'two names that are one there: both stay here');
  ok(p(h({ 'a.md': 2, 'A.md': 2, 'a (from X).md': 1 }), three, one, [], 'X', { fold: true }) === '', 'and back again: nothing more');
  ok(p(h({ 'a.md': 1 }), h({ 'A.md': 1 }), h({ 'a.md': 1 }), [], 'Y') === 'put A.md, gone a.md', 'a name whose case changed there');
  // That Pylon goes silent half way and is removed: nothing waits for it, and what rested here is awake again.
  {
    let asked = 0, woke = 0; mac.side.host.wake = () => { woke++; };
    const T2 = new Trips(mac.side, { pace: 10, name: () => 'Mac', closing: () => false, changed() {}, over() {}, far: async (p, a) => { if (a.op === 'hello') return { v: VERSION }; asked++; throw Object.assign(new Error('lost'), { lost: true }); } });
    const t = T2.start('to', { id: 's9', name: 'Gone' }, { agents: [], projects: [], things: ['Shop'] });
    for (let i = 0; i < 300 && !t.off; i++) await new Promise((r) => setTimeout(r, 10));
    T2.stop(t.id); T2.forget('another'); ok(t.off && t.state === 'on', 'forgotten with another one');
    T2.forget('s9'); await new Promise((r) => setTimeout(r, 50)); const n = asked; await new Promise((r) => setTimeout(r, 50));
    ok(t.state === 'off' && woke === 1 && mac.side.get(t.id).state === 'kept' && asked === n && !T2.open().length, `removed while silent: ${t.state} ${woke} ${mac.side.get(t.id).state} ${asked - n}`);
  }
  if (bad.length) { console.error(bad.join('\n')); process.exitCode = 1; } else console.log('What a workspace holds, there and back: all right.');
})().catch((e) => { console.error(e); process.exitCode = 1; }).finally(() => { fs.rmSync(top, { recursive: true, force: true }); process.exit(); });

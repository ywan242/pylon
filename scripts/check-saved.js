'use strict';
// npm run check: what another program makes for a place an agent can write in (saved.js) is made where no agent reaches, and
// then put there; and a file from another device, a phone's preview, another person's sheet, a sign-in's
// address and an install for Terminal never lie among the temporary files, on a Mac either.
const fs = require('fs');
const os = require('os');
const path = require('path');

const problems = [], ok = (v, what) => { if (!v) problems.push(what); };
(async () => {
  const src = path.join(__dirname, '..', 'src'), read = (f) => fs.readFileSync(path.join(src, f), 'utf8');
  for (const f of ['phone-view', 'theirs', 'home', 'signin', 'cloud-project-files', 'setup']) for (const l of read(f + '.js').split('\n')) ok(!/tmpdir\(\)/.test(l) || /\brm\(/.test(l), `src/${f}.js puts something among the temporary files, where agents read and change it: use PLACE.shut (maker-place.js): ${l.trim().slice(0, 120)}`);

  const T = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'check saved '))), data = `${T}/data`, work = `${T}/work`, closed = `${T}/closed`, kept = 'as it was';
  const left = () => fs.readdirSync(`${data}/maker`).join(', ');
  try {
    fs.mkdirSync(data); fs.mkdirSync(work); fs.writeFileSync(closed, kept);
    const PLACE = require('../src/maker-place'); PLACE.setUp(data);
    const { saved } = require('../src/saved'), inside = (f) => path.dirname(path.dirname(f)) === `${data}/maker`;
    let at = '';
    saved(`${work}/a.jpg`, (f) => { at = f; fs.writeFileSync(f, 'one'); });
    ok(inside(at) && at.endsWith('.jpg'), `A file is made at ${at}, not in Pylon's own folder`); ok(fs.readFileSync(`${work}/a.jpg`, 'utf8') === 'one', 'What was made isn’t in its place');
    await saved(`${work}/a.jpg`, async (f) => { await null; fs.writeFileSync(f, 'two'); });
    ok(fs.readFileSync(`${work}/a.jpg`, 'utf8') === 'two', 'What was made in a while isn’t in its place'); ok(!left(), `Something was left: ${left()}`);
    for (const make of [() => { throw new Error('no'); }, async () => { throw new Error('no'); }]) { let e = null; try { await saved(`${work}/a.jpg`, make); } catch (x) { e = x; } ok(e && e.message === 'no', 'One that couldn’t be made says nothing'); }
    ok(fs.readFileSync(`${work}/a.jpg`, 'utf8') === 'two' && !left(), 'One that couldn’t be made changed what was there, or was left');
    // A link put there while it's made, to a file that's closed and to one that isn't there.
    for (const to of [closed, `${T}/new`]) { const p = `${work}/l${path.basename(to)}.jpg`; let e = null; try { saved(p, (f) => { fs.writeFileSync(f, 'x'); fs.symlinkSync(to, p); }, true); } catch (x) { e = x; } ok(e && e.code === 'EEXIST', 'A new file went through a link put in its place'); }
    ok(fs.readFileSync(closed, 'utf8') === kept && !fs.existsSync(`${T}/new`) && !left(), 'A link took what was made to another place');

    // A design's picture, where a link to nothing waits.
    const load = require('module')._load; require('module')._load = function (n, ...a) { return n === 'electron' ? {} : load.call(this, n, ...a); }; // (not there without its window)
    const { Designs } = require('../src/designs'), d = Object.assign(Object.create(Designs.prototype), { full: () => `${work}/One` });
    fs.mkdirSync(`${work}/One/pictures`, { recursive: true });
    for (const ext of ['jpg', 'png', 'gif']) fs.symlinkSync(`${T}/new`, `${work}/One/pictures/hero.${ext}`);
    for (const pic of ['png', 'gif']) {
      fs.writeFileSync(`${T}/p.${pic}`, Buffer.from(pic === 'gif' ? 'R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7' : 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64'));
      const name = d.addPicture({}, `${T}/p.${pic}`, 'hero'); ok(/^hero-2\./.test(name) && fs.statSync(`${work}/One/pictures/${name}`).size > 20, `A design’s ${pic} isn’t there: ${name}`);
    }
    ok(!fs.existsSync(`${T}/new`) && !left(), 'A design’s picture went through a link, or something was left');
  } finally { fs.rmSync(T, { recursive: true, force: true, maxRetries: 3 }); }
})().catch((e) => problems.push(e.stack)).then(() => {
  if (problems.length) { console.error([...new Set(problems)].join('\n')); process.exit(1); }
  console.log('What’s made for an agent’s folder is made outside it, and no link takes it elsewhere.'); process.exit(0);
});

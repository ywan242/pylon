'use strict';
// npm run check: what another program makes for a place an agent can write in (convert.js, designs.js) is made where no agent reaches, and
// then put there; and a file from another device, a phone's preview, another person's sheet, a sign-in's
// address and an install for Terminal never lie among the temporary files, on a Mac either.
const fs = require('fs');
const os = require('os');
const path = require('path');

const problems = [], ok = (v, what) => { if (!v) problems.push(what); };
(async () => {
  const src = path.join(__dirname, '..', 'src'), read = (f) => fs.readFileSync(path.join(src, f), 'utf8');
  for (const f of ['phone-view', 'theirs', 'home', 'signin', 'cloud-project-files', 'setup']) for (const l of read(f + '.js').split('\n')) ok(!/tmpdir\(\)/.test(l) || /\brm\(/.test(l), `src/${f}.js puts something among the temporary files, where agents read and change it: use PLACE.folder (maker-place.js): ${l.trim().slice(0, 120)}`);

  const T = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'check saved '))), data = `${T}/data`, work = `${T}/work`, closed = `${T}/closed`, kept = 'as it was';
  const left = () => fs.readdirSync(`${data}/maker`).join(', ');
  try {
    fs.mkdirSync(`${data}/drawn`, { recursive: true }); fs.mkdirSync(work); fs.writeFileSync(closed, kept); fs.writeFileSync(`${data}/drawn/a.html`, 'left by one that was cut off');
    const PLACE = require('../src/maker-place'); PLACE.setUp(data); ok(!fs.existsSync(`${data}/drawn/a.html`), 'A page that was being drawn when Pylon was cut off stays');
    const AS = require('../src/convert'), PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
    const jpeg = (f) => fs.readFileSync(f).subarray(0, 2).toString('hex') === 'ffd8', to = `${work}/a.jpg`, o = { kind: 'jpeg', quality: 80 };
    fs.writeFileSync(`${work}/a.png`, PNG); fs.writeFileSync(`${work}/no.png`, 'not a picture');
    for (const how of ['make', 'makeNow']) {
      fs.writeFileSync(to, 'one'); let e = null; try { await AS[how](`${work}/no.png`, to, o); } catch (x) { e = x; }
      ok(e && fs.readFileSync(to, 'utf8') === 'one' && !left(), `${how}: one that couldn’t be made says nothing, changed what was there, or was left: ${left()}`);
      await AS[how](`${work}/a.png`, to, o); ok(jpeg(to) && !left(), `${how}: what was made isn’t in its place, or something was left: ${left()}`);
    }

    // A design's picture, where a link to nothing waits.
    const load = require('module')._load; require('module')._load = function (n, ...a) { return n === 'electron' ? {} : load.call(this, n, ...a); }; // (not there without its window)
    const { Designs } = require('../src/designs'), d = Object.assign(Object.create(Designs.prototype), { full: () => `${work}/One` });
    fs.mkdirSync(`${work}/One/pictures`, { recursive: true });
    for (const ext of ['jpg', 'png', 'gif']) fs.symlinkSync(`${T}/new`, `${work}/One/pictures/hero.${ext}`);
    for (const pic of ['png', 'gif']) {
      fs.writeFileSync(`${T}/p.${pic}`, Buffer.from(pic === 'gif' ? 'R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7' : 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64'));
      const name = d.addPicture({}, `${T}/p.${pic}`, 'hero'); ok(/^hero-2\./.test(name) && fs.statSync(`${work}/One/pictures/${name}`).size > 20, `A design’s ${pic} isn’t there: ${name}`);
    }
    // One put there while it's made: to a file that's closed, and to one that isn't there.
    const was = AS.makeNow;
    for (const [n, at] of [['x', closed], ['y', `${T}/new`]]) { let e = null; AS.makeNow = (...a) => { was(...a); fs.symlinkSync(at, `${work}/One/pictures/${n}.png`); fs.symlinkSync(at, `${work}/One/pictures/${n}.jpg`); }; try { d.addPicture({}, `${T}/p.png`, n); } catch (x) { e = x; } ok(e && e.code === 'EEXIST', 'A design’s new picture went through a link put in its place'); }
    AS.makeNow = was; ok(fs.readFileSync(closed, 'utf8') === kept, 'A closed file was written over');
    ok(!fs.existsSync(`${T}/new`) && !left(), 'A design’s picture went through a link, or something was left');
  } finally { fs.rmSync(T, { recursive: true, force: true, maxRetries: 3 }); }
})().catch((e) => problems.push(e.stack)).then(() => {
  if (problems.length) { console.error([...new Set(problems)].join('\n')); process.exit(1); }
  console.log('What’s made for an agent’s folder is made outside it, and no link takes it elsewhere.'); process.exit(0);
});

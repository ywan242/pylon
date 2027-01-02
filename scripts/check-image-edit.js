'use strict';
// npm run check: pyl image edit <picture> --in-place, when the new picture can't be made into the old one's kind: it's put
// beside it as it came, under a name that's free, never over another picture nor through a link, and the answer says that name.
const fs = require('fs');
const os = require('os');
const path = require('path');

const load = require('module')._load; require('module')._load = function (n, ...a) { return n === 'electron' ? {} : load.call(this, n, ...a); }; // (not there without its window)
const problems = [], ok = (v, what) => { if (!v) problems.push(what); };
(async () => {
  const T = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'check image edit '))), work = `${T}/work`, read = (n) => fs.readFileSync(`${work}/${n}`, 'utf8');
  try {
    fs.mkdirSync(`${T}/data`); fs.mkdirSync(work);
    require('../src/maker-place').setUp(`${T}/data`);
    const M = require('../src/media-main');
    M.take({ conns: { task: () => null }, pylon: { mayReach: () => {} }, images: { make: async (p, out) => { fs.writeFileSync(out, 'no picture'); return { file: out, name: 'Made up', ms: 1000 }; } } });
    const edit = async () => { fs.writeFileSync(`${work}/f.jpg`, 'the old one'); return M.imageCmd(['edit', 'f.jpg', 'bluer', '--in-place'], '', { cwd: work }); };
    const at = (r, n) => r.code === 1 && r.out.includes(`it's at ${work}/${n}.`) && read(n) === 'no picture' && read('f.jpg') === 'the old one';
    let r = await edit(); ok(at(r, 'f.png'), `With nothing beside it, it isn't at f.png: ${r.out}`);
    fs.writeFileSync(`${work}/f.png`, 'another picture'); fs.symlinkSync(`${T}/new`, `${work}/f-2.png`);
    r = await edit();
    ok(read('f.png') === 'another picture', 'It went over another picture'); ok(!fs.existsSync(`${T}/new`), 'It went through a link');
    ok(fs.existsSync(`${work}/f-3.png`) && at(r, 'f-3.png'), `It isn't at the next free name, or the answer doesn't say so: ${r.out}`);
  } finally { fs.rmSync(T, { recursive: true, force: true }); }
})().catch((e) => problems.push(e.stack)).then(() => {
  if (problems.length) { console.error(problems.join('\n')); process.exit(1); }
  console.log('A picture edited in place: all right.');
});

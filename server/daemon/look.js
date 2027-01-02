'use strict';
// How this machine and its Pylon are, for Cloud (docs/SERVER-CLOUD.md): numbers and fixed words. Never a name of an agent, a
// project, a file, a site or a device, nor anything people wrote.
const fs = require('fs');
const os = require('os');
const { execFile } = require('child_process');

const DIR = '/opt/pylon', OWN = '/home/pylon/.config/Pylon/server', BACKUP = '/var/lib/pylon-backup/last.json';
const MIN = 60000, DAY = 24 * 60 * MIN;
const run = (cmd, args, ms = 10000, input = '') => new Promise((done) => {
  const c = execFile(cmd, args, { timeout: ms, maxBuffer: 1e6 }, (e, out, err) => done({ ok: !e, code: e ? e.code : 0, out: String(out || '').trim(), err: String(err || '').trim() }));
  c.stdin.on('error', () => {}); c.stdin.end(input);
});
const text = (f) => { try { return fs.readFileSync(f, 'utf8').trim(); } catch (e) { return ''; } };
const json = (s) => { try { const v = JSON.parse(s); return v && typeof v === 'object' ? v : {}; } catch (e) { return {}; } };
// Pylon's folder is read as Pylon's user: a link or a pipe put there leads root nowhere.
// (setpriv, not runuser: that writes two lines in the system's log each time.)
const said = async (name) => (await run('setpriv', ['--reuid=pylon', '--regid=pylon', '--init-groups', '--', 'head', '-c', '2000', `${OWN}/${name}`], 5000)).out;
const iso = (t) => { const d = new Date(t || NaN); return isNaN(d) ? '' : d.toISOString(); };
const words = (s) => String(s || '').replace(/[^\x20-\x7e’“”…–]/g, ' ').slice(0, 300);

class Look {
  constructor() { this.since = {}; this.began = Date.now(); this.cpu = []; }
  // How busy the processors were over the last minute or so, 0 to 1: what they did between two looks.
  busy(now) {
    const c = os.cpus().map((x) => x.times), idle = c.reduce((n, t) => n + t.idle, 0), all = c.reduce((n, t) => n + t.user + t.nice + t.sys + t.irq + t.idle, 0);
    while (this.cpu.length > 1 && now - this.cpu[1].now >= MIN) this.cpu.shift();
    this.cpu.push({ now, idle, all });
    const from = this.cpu[0];
    return all > from.all ? 1 - (idle - from.idle) / (all - from.all) : 0;
  }
  // How long something has been so, in ms; 0 when it isn't.
  held(what, is, now) { if (!is) { delete this.since[what]; return 0; } this.since[what] = this.since[what] || now; return now - this.since[what] + 1; }

  // joined: when the machine joined. → { report, link, known (it has devices), last (one was here), added (the newest) }
  async all({ joined, doing = '', now = Date.now() }) {
    const [active, own, link] = await Promise.all([run('systemctl', ['show', 'pylon', '-p', 'ActiveState', '-p', 'ActiveEnterTimestamp']), said('state'), said('link')]);
    const unit = Object.fromEntries(active.out.split('\n').map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]));
    // (It says so each half minute: one that hangs doesn't.)
    const o = json(own), up = unit.ActiveState === 'active' && now - Number(o.at || 0) < 2 * MIN;
    const step = text(`${DIR}/step`), root = json(text(`${DIR}/state.json`)), last = json(text(BACKUP));
    const s = fs.statfsSync('/'), disk = 1 - s.bavail / s.blocks;
    const mem = Object.fromEntries(text('/proc/meminfo').split('\n').map((l) => l.split(/:\s+/)).map(([k, v]) => [k, parseInt(v, 10)]));
    const memory = 1 - mem.MemAvailable / mem.MemTotal, good = iso(last.good);
    const bad = text(`${DIR}/bad`).split('\n').includes(String(root.latest || '-'));
    const why = [];
    if (step) why.push('setting_up');
    else if (this.held('down', !up && !doing, now) > 3 * MIN) why.push('pylon_down');
    if (disk > 0.9) why.push('disk_full');
    if (this.held('memory', memory > 0.95, now) > 10 * MIN) why.push('memory_full');
    if (now - (Date.parse(good) || joined) > 2 * DAY) why.push('backup_late');
    if (bad) why.push('update_failed');
    const round = (n) => Math.round(n * 1000) / 1000;
    return {
      known: o.device === true, last: Number(o.last) || 0, added: Number(o.added) || 0,
      link: /^https?:\/\/\S+#\S+$/.test(link) ? link : '',
      report: {
        state: step ? 'setting_up' : doing || 'running', step: words(step), up,
        version: (fs.existsSync(`${DIR}/current`) && fs.realpathSync(`${DIR}/current`).split('/').pop()) || '', since: up ? iso(unit.ActiveEnterTimestamp) : '',
        disk: round(disk), memory: round(memory), load: round(os.loadavg()[0]), processor: round(this.busy(now)), processors: os.cpus().length,
        update: { ready: words(root.ready), error: words(root.error) },
        backup: { good, copy: words(last.good_id || (last.ok === true ? last.id : '')), error: last.ok === false ? words(last.why) : '', size: Number(last.size) || 0, key_with_user: Object.keys(json(text(`${DIR}/keys.json`))).length > 0 },
        why,
      },
    };
  }
}

module.exports = { Look, run, json, text };

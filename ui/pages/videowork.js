// A window nobody sees, where a video is drawn for its pictures and its file (src/video-main.js opens
// it and calls work). What it makes goes to Pylon as it comes, by the job's own address.
import { look, make } from './video-engine.js';

const send = async (job, q, body) => { const r = await fetch(`/out?job=${job}&${q}`, { method: 'POST', body }); if (!r.ok) throw new Error('stopped'); };
window.work = async (x) => {
  const url = (file) => x.media + encodeURIComponent(file);
  try {
    if (x.do === 'look') { await send(x.job, 'at=0', await look(x.P, url, x.times, x.o)); return {}; }
    let said = 0;
    return await make(x.P, url, x.said, Object.assign({}, x.o, {
      write: (c) => send(x.job, `at=${c.position}`, c.data),
      progress: (p) => { if (Date.now() - said > 500) { said = Date.now(); send(x.job, `p=${p.toFixed(3)}`, '').catch(() => {}); } },
    }));
  } catch (e) { return { error: String((e && e.message) || e) }; }
};
window.ready = true;

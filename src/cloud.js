'use strict';
// What Pylon asks Payment and Cloud, as the user's account (src/account.js; docs/ACCOUNT.md). No words for an agent here:
// those are in cloud-cmd.js, and opening a thing with a ticket is in cloud-open.js.
// Each change has an order number, the same one each time it's asked again. That of a new thing is kept in a file until its
// answer is there: the same command given again after an answer that was lost (no internet, Pylon closed) sends the same
// number, and nothing is rented twice. Only there: every other change says how a thing should be, so doing it twice does no
// harm, while an old number would get its old answer and change nothing, whatever happened to the thing since. (A restore done twice does: it's
// sent once, and cloud-backup-cmd.js looks before it's sent again.)
const crypto = require('crypto');
const KEEP = require('./keep');
const { Refused, place } = require('./account');

const KEPT = 7 * 86400000; // as long as an order could still be given again
const sha = (x) => crypto.createHash('sha256').update(x).digest('base64url');
const wait = (ms, signal) => new Promise((done, no) => {
  const over = () => { clearTimeout(t); no(new Refused('stopped', 'Stopped.')); };
  const t = setTimeout(() => { if (signal) signal.removeEventListener('abort', over); done(); }, ms);
  if (signal) { if (signal.aborted) over(); else signal.addEventListener('abort', over, { once: true }); }
});

class Cloud {
  // o: { account, file: the order numbers, fetch, pauses: how long it waits before it asks again (tests) }
  constructor(o) {
    this.o = o; this.account = o.account;
    this.pauses = o.pauses || [1000, 3000, 8000];
    this.sums = new Map(); // an upload's number → what's in it: the same files sent again get another number
    this.orders = KEEP.readJson(o.file, {}, (v) => !!v && typeof v === 'object' && !Array.isArray(v));
  }
  base(which) {
    const w = this.account.where();
    if (!w) throw new Refused('off', 'Pylon’s cloud isn’t set up here.');
    return which === 'cloud' ? { service: w.cloud, at: '/v1' } : { service: w.payment, at: '' };
  }
  number() { return `o_${crypto.randomBytes(15).toString('base64url')}`; }
  // Another try may do: no answer, or another change of the same thing is under way.
  again(e) { return !!(e.down || e.word === 'try_later' || e.word === 'busy' || (e.word === 'not_ready' && e.again)); }
  // Asked again a few times then. once: not by itself.
  async ask(which, method, path, json, { signal, open, once } = {}) {
    const { service, at } = this.base(which);
    for (let n = 0; ; n++) {
      try { return await this.account.call(service, method, `${at}/${path}`, json, signal, open); } catch (e) {
        if (once || n >= this.pauses.length || !this.again(e)) {
          if (e.down) e.message = `${which === 'cloud' ? 'Pylon’s cloud' : 'Pylon’s payment service'} doesn’t answer now. What runs keeps running. Try again in a few minutes.`;
          throw e;
        }
        await wait(this.pauses[n], signal);
      }
    }
  }
  get(which, path, query = {}, more) {
    const q = new URLSearchParams(Object.entries(query).filter(([, v]) => v !== undefined && v !== '')).toString();
    return this.ask(which, 'GET', path + (q ? `?${q}` : ''), undefined, more);
  }
  async change(which, path, content, more) {
    const { service } = this.base(which), me = this.account.in();
    const of = (x) => sha(JSON.stringify([me.iss, me.sub, service, x]));
    const files = path === 'new' && content.choices && content.choices.files, as = (x) => (files ? { ...content, choices: { ...content.choices, files: x } } : content);
    const inIt = (f) => (f && typeof f === 'object' ? Object.fromEntries(Object.entries(f).map(([part, x]) => [part, inIt(x)])) : this.sums.get(f) || f); // (a project has files for each part)
    const k = me && path === 'new' ? sha(JSON.stringify([me.iss, me.sub, service, path, as(inIt(files))])) : '';
    if (k && !this.orders[k]) { this.orders[k] = { order: this.number(), at: Date.now(), of: of(content.name), ...(files && { files }) }; this.save(); }
    const mine = this.orders[k];
    // (Removed, a thing by that name is a new one.)
    if (me && path === 'remove') for (const [y, x] of Object.entries(this.orders)) if (x.of === of(content.name)) this.done(y);
    try {
      const r = await this.ask(which, 'POST', path, { order: mine ? mine.order : me ? (more && more.order) || this.number() : undefined, ...(mine && mine.files ? as(mine.files) : content) }, more);
      this.done(k, mine);
      return r;
    } catch (e) {
      if (!e.down && !['stopped', 'try_later', 'signed_out', 'busy', 'no_payer'].includes(e.word)) this.done(k, mine); // (a refusal did nothing: the next one is a new order; after no_payer the same one goes again)
      throw e;
    }
  }
  done(k, x = this.orders[k]) { if (x && this.orders[k] === x) { delete this.orders[k]; this.save(); } }
  save() {
    for (const [k, x] of Object.entries(this.orders)) if (!(Date.now() - x.at < KEPT)) delete this.orders[k];
    KEEP.writeJson(this.o.file, this.orders, { mode: 0o600 });
  }
  // A change that costs money. The first time, Cloud asks who pays: Payment signs a note that says so, and the order goes
  // again. Only Payment at the address in the setting: Cloud can't send Pylon to another.
  async buy(path, content, more) {
    try { return await this.change('cloud', path, content, more); } catch (e) {
      if (e.word !== 'no_payer') throw e;
      await this.payer(e.needs && e.needs.payment, more);
      return this.change('cloud', path, content, more);
    }
  }
  async payer(payment, more) {
    const w = this.account.where(), asked = place(payment);
    if (!w || asked !== w.payment) throw new Refused('no_payer', `The cloud wants to be paid through ${asked || 'another service'}, which isn’t the one Pylon uses. Nothing was ordered.`);
    const { note } = await this.change('payment', 'payers', { service: w.cloud }, more);
    await this.change('cloud', 'payer', { note }, more);
  }
  // A file for a new thing (a website's .tar.gz) → its number for the order.
  async upload(body, agent, { signal } = {}) {
    const sha256 = crypto.createHash('sha256').update(body).digest('hex'), r = await this.change('cloud', 'upload', { agent, bytes: body.length, sha256 }, { signal });
    this.sums.set(r.upload, sha256);
    if (!place(String(r.put_to || '').split('?')[0])) throw new Refused('wrong_answer', 'The cloud gave no place for the files.');
    for (let n = 0; ; n++) {
      let status = 0;
      try { const t = AbortSignal.timeout(10 * 60000); status = (await this.o.fetch(r.put_to, { method: 'PUT', body, headers: { 'content-type': 'application/gzip' }, credentials: 'omit', redirect: 'error', signal: signal ? AbortSignal.any([signal, t]) : t })).status; } catch (e) { if (signal && signal.aborted) throw new Refused('stopped', 'Stopped.'); }
      if (status >= 200 && status < 300) return r.upload;
      if ((status && status < 500) || n >= this.pauses.length) throw new Refused('upload', `The files didn’t get there${status ? ` (${status})` : ''}. Nothing was ordered. Try again.`);
      await wait(this.pauses[n], signal);
    }
  }
}

module.exports = { Cloud, wait };

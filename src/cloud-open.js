'use strict';
// Opening what the account rents: a server, storage, a database (docs/ACCOUNT.md). Cloud gives a ticket for one thing, for an
// hour at most, and what opens it (open_with); both stay in memory here and in no answer, log or file. An agent says what it
// wants done. It gets a ticket to read first; one to write only when the thing itself says that's needed, and it has done nothing then.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { Refused, place } = require('./account');
const { size } = require('./cloud-words');
const { server, clip, LONGEST } = require('./cloud-server');

const BIGGEST = 500 * 1048576;
const hash = (x, as = 'base64url') => crypto.createHash('sha256').update(x).digest(as);

// A request to storage, signed as S3 wants it (Signature Version 4), at path-style addresses.
function s3Request(a, method, key, query, body, now = new Date()) {
  const enc = (s) => encodeURIComponent(s).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
  const u = new URL(a.endpoint), at = now.toISOString().replace(/[-:]|\.\d+/g, ''), day = at.slice(0, 8), region = a.region || 'auto';
  const where = `${u.pathname.replace(/\/+$/, '')}/${enc(a.bucket)}${key ? `/${key.split('/').map(enc).join('/')}` : ''}`;
  const q = Object.entries(query || {}).map(([k, v]) => `${enc(k)}=${enc(String(v))}`).sort().join('&');
  const headers = { host: u.host, 'x-amz-content-sha256': hash(body || '', 'hex'), 'x-amz-date': at, ...(a.session && { 'x-amz-security-token': a.session }) };
  const names = Object.keys(headers).sort(), list = names.join(';'), scope = `${day}/${region}/s3/aws4_request`;
  const what = [method, where, q, ...names.map((n) => `${n}:${headers[n]}`), '', list, headers['x-amz-content-sha256']].join('\n');
  const mac = (k, s) => crypto.createHmac('sha256', k).update(s).digest();
  const sign = mac(['aws4_request', 's3', region, day].reduceRight((k, s) => mac(k, s), `AWS4${a.secret}`), ['AWS4-HMAC-SHA256', at, scope, hash(what, 'hex')].join('\n')).toString('hex');
  delete headers.host; // (the request's own)
  return { url: `${u.origin}${where}${q ? `?${q}` : ''}`, method, body, headers: { ...headers, Authorization: `AWS4-HMAC-SHA256 Credential=${a.key}/${scope}, SignedHeaders=${list}, Signature=${sign}` } };
}

class Opener {
  // o: { cloud, account, fetch, reach(file, writing, ctx): its full path, if this agent may, file: where the servers' keys are kept, alarm(name, why): one has another key, or (damaged) the list of them couldn't be read }
  constructor(o) { this.o = o; this.tickets = new Map(); }
  async ticket(name, may, agent, { signal, fresh } = {}) {
    const me = this.o.account.in(), k = JSON.stringify([me && me.iss, me && me.sub, name, may, agent]), had = this.tickets.get(k);
    if (had && !fresh && had.until - Date.now() > 60000) return had;
    const t = await this.o.cloud.ask('cloud', 'POST', 'ticket', { agent, name, may }, { signal });
    if (!t.access || typeof t.access !== 'object') throw new Refused('wrong_answer', 'The cloud’s answer held nothing to open it with.');
    const x = { name, with: t.open_with, access: t.access, until: Date.parse(t.until) || 0 };
    this.tickets.set(k, x);
    return x;
  }
  forget(name) { for (const [k, x] of this.tickets) if (!name || x.name === name) this.tickets.delete(k); }

  // → { out, code }
  async run(name, words, { agent, signal, seconds, ctx }) {
    let may = 'read', fresh = false;
    for (let n = 0; ; n++) {
      const t = await this.ticket(name, may, agent, { signal, fresh });
      const how = { server, s3: this.storage, sql_login: this.sql, sql_ticket: this.sql }[t.with];
      if (!how) throw new Refused('newer', `This Pylon can’t open “${name}” yet (${String(t.with).slice(0, 40)}). A newer one may.`);
      if (!words.length) return { out: this.says(t), code: 0 };
      try { return await how.call(this, t, words, { signal, seconds, may, ctx }); } catch (e) {
        fresh = false;
        if (e.word === 'read_only' && may === 'read' && n < 3) may = 'write';
        // (No answer, with a ticket from before: paused since, which Cloud says, or at another address after a restart. At the same one it isn't sent again: it may have got there.)
        else if (e.word === 'down' && n < 2 && (await this.ticket(name, may, agent, { signal, fresh: true })).access.address !== t.access.address) continue;
        else if (e.word === 'invalid_ticket' && n < 2) fresh = true; // (cancelled, or the thing was made anew)
        else throw e;
      }
    }
  }
  says(t) {
    const go = `pyl cloud open ${t.name} --`;
    if (t.with === 'server') return `A server. Run a command on it: ${go} <command>   (one that doesn't end by itself: --for <seconds> before the --)`;
    if (t.with === 's3') return `Storage:\n  ${go} list [<start of the name>]\n  ${go} get <name> [<file>]\n  ${go} put <file> [<name>]\n  ${go} delete <name>`;
    return `A database, one question at a time: ${go} "<SQL>" [<a value for each ?>…]`;
  }
  // No answer's own words: what was sent could be in them.
  async send(url, init, signal) {
    if (!place(url.split('?')[0])) throw new Refused('wrong_answer', 'The cloud gave no address that can be used.');
    try { return await this.o.fetch(url, { credentials: 'omit', cache: 'no-store', redirect: 'error', ...init, signal }); } catch (e) {
      if (signal.aborted) throw new Refused('stopped', 'Stopped.');
      throw new Refused('down', 'It doesn’t answer now. Is it running? pyl cloud show says so.');
    }
  }
  // Signed with this Pylon's key, over the ticket and the content, so nobody in between can use or change it.
  async asked(t, url, json, signal) {
    const body = JSON.stringify(json), ticket = t.access.ticket;
    for (let nonce = ''; ;) {
      const proof = this.o.account.proof('POST', url, ticket, nonce, { content_sha256: hash(body) });
      const r = await this.send(url, { method: 'POST', body, headers: { 'content-type': 'application/json', Authorization: `Ticket ${ticket}`, DPoP: proof } }, signal);
      const want = r.headers.get('dpop-nonce');
      if (r.status === 401 && want && !nonce) { nonce = want; await r.text(); continue; }
      return { r, jti: JSON.parse(Buffer.from(proof.split('.')[1], 'base64url')).jti };
    }
  }

  /* ---------- Storage ---------- */
  async storage(t, [what, one, two], { signal, may, ctx }) {
    const late = AbortSignal.timeout(LONGEST), both = signal ? AbortSignal.any([signal, late]) : late;
    if (!['list', 'ls', 'get', 'put', 'delete', 'rm'].includes(what) || (!one && !/^(list|ls)$/.test(what))) return { out: this.says(t), code: 64 };
    if (/^(put|delete|rm)$/.test(what) && may === 'read') throw new Refused('read_only', '');
    const go = async (method, key, query, body) => {
      const q = s3Request(t.access, method, key, query, body), r = await this.send(q.url, { method, headers: q.headers, body }, both);
      if (r.ok) return r;
      const code = (/<Code>([\w.]+)<\/Code>/.exec(await r.text()) || [])[1] || '';
      if (/^(ExpiredToken|InvalidAccessKeyId|InvalidToken)$/.test(code)) throw new Refused('invalid_ticket', 'The storage doesn’t take Pylon’s ticket.');
      if (code === 'QuotaExceeded') throw new Refused('full', `${t.name} takes nothing new: its tier is full.`);
      throw new Refused('refused', code === 'NoSuchKey' || r.status === 404 ? `There’s no “${key}” in ${t.name}.` : `The storage refused (${code || r.status}).`);
    };
    if (/^(list|ls)$/.test(what)) {
      const un = (s) => s.replace(/&(?:#(\d+)|#x([\da-f]+)|(\w+));/gi, (m, d, h, n) => (d || h ? String.fromCodePoint(parseInt(d || h, d ? 10 : 16)) : { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }[n] || m));
      const all = []; let more = '';
      do {
        const text = await (await go('GET', '', { 'list-type': 2, ...(one && { prefix: one }), ...(more && { 'continuation-token': more }) })).text(), tag = (s, n) => un((new RegExp(`<${n}>([^<]*)</${n}>`).exec(s) || [])[1] || '');
        for (const m of text.matchAll(/<Contents>([\s\S]*?)<\/Contents>/g)) all.push(`${tag(m[1], 'Key')}  ${size(Number(tag(m[1], 'Size')))}`);
        more = tag(text, 'IsTruncated') === 'true' ? tag(text, 'NextContinuationToken') : '';
      } while (more && all.length < 5000);
      return { out: all.length ? all.join('\n') + (more ? '\n(More: list with the start of a name.)' : '') : 'Nothing there.', code: 0 };
    }
    if (what === 'get') {
      const file = this.o.reach(two || path.basename(one), true, ctx), r = await go('GET', one);
      if (!two && fs.existsSync(file)) { r.body.cancel().catch(() => {}); return { out: `${file} is there already. Say where it goes: … get ${one} <file>`, code: 64 }; }
      const b = Buffer.from(await r.arrayBuffer());
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, b);
      return { out: `${file} (${size(b.length)})`, code: 0 };
    }
    if (what === 'put') {
      const file = this.o.reach(one, false, ctx), st = fs.statSync(file, { throwIfNoEntry: false });
      if (!st || !st.isFile()) return { out: `No file at ${file}.`, code: 64 };
      if (st.size > BIGGEST) return { out: `It takes files up to ${size(BIGGEST)}.`, code: 64 };
      const key = two || path.basename(file);
      await go('PUT', key, null, fs.readFileSync(file));
      return { out: `In ${t.name}: ${key} (${size(st.size)})`, code: 0 };
    }
    await go('DELETE', one);
    return { out: `Deleted ${one} from ${t.name}.`, code: 0 };
  }

  /* ---------- A database ---------- */
  async sql(t, [sql, ...values], { signal }) {
    const a = t.access, late = AbortSignal.timeout(LONGEST), both = signal ? AbortSignal.any([signal, late]) : late;
    const q = { sql, values: values.map((v) => (v === 'null' ? null : /^-?(0|[1-9]\d{0,14})(\.\d+)?$/.test(v) ? Number(v) : v)) };
    const r = t.with === 'sql_ticket' ? (await this.asked(t, a.address, q, both)).r
      : await this.send(a.address, { method: 'POST', body: JSON.stringify(q), headers: { 'content-type': 'application/json', Authorization: `Basic ${Buffer.from(`${a.user}:${a.password}`).toString('base64')}` } }, both);
    let d; try { d = await r.json(); } catch (e) { throw new Refused('wrong_answer', 'The database’s answer couldn’t be read.'); }
    if (r.status === 401) throw new Refused('invalid_ticket', d.say || 'The database doesn’t take Pylon’s ticket.');
    if (!r.ok) throw new Refused(d.error || 'refused', d.say || `The database refused (${r.status}).`);
    const rows = d.rows || [], cell = (v) => (v === null ? 'NULL' : typeof v === 'object' ? JSON.stringify(v) : String(v)).replace(/[\t\n]/g, ' ');
    if (!(d.columns || []).length) return { out: `Done: ${d.changed || 0} ${d.changed === 1 ? 'row' : 'rows'} changed.`, code: 0 };
    return { out: clip([d.columns.join('\t'), ...rows.map((x) => x.map(cell).join('\t'))].join('\n')) + `\n(${rows.length} ${rows.length === 1 ? 'row' : 'rows'})`, code: 0 };
  }
}

module.exports = { Opener, s3Request };

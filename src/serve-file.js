'use strict';
// A file for a page, whole or the part it asks for (Range), read as it's wanted: a long video
// starts at once and can be moved about in, and a big one isn't read into memory.
const fs = require('fs');
const path = require('path');

const MEDIA = { mp4: 'video/mp4', m4v: 'video/mp4', mov: 'video/quicktime', webm: 'video/webm', ogv: 'video/ogg', mp3: 'audio/mpeg', wav: 'audio/wav', m4a: 'audio/mp4', aac: 'audio/aac', ogg: 'audio/ogg', flac: 'audio/flac' };
const mediaType = (f) => MEDIA[(/\.([a-z0-9]+)$/i.exec(f) || ['', ''])[1].toLowerCase()] || '';

// What a page's own files are, by their ending.
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp', '.ico': 'image/x-icon',
  '.avif': 'image/avif', '.bmp': 'image/bmp', '.pdf': 'application/pdf', '.xml': 'text/xml',
  '.wasm': 'application/wasm', '.glb': 'model/gltf-binary', '.gltf': 'model/gltf+json', '.bin': 'application/octet-stream', '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.ogg': 'audio/ogg',
  '.mp4': 'video/mp4', '.webm': 'video/webm', '.woff2': 'font/woff2', '.woff': 'font/woff', '.ttf': 'font/ttf', '.txt': 'text/plain; charset=utf-8', '.csv': 'text/csv; charset=utf-8', '.md': 'text/markdown; charset=utf-8' };

const typeOf = (f) => mediaType(f) || TYPES[path.extname(f).toLowerCase()] || 'application/octet-stream';

// "bytes=0-99", "bytes=100-", "bytes=-50" → [start, end]; null: all of it; false: not in the file.
function partOf(range, size) {
  const m = /^bytes=(\d*)-(\d*)$/.exec(String(range || '').trim());
  if (!m || (!m[1] && !m[2])) return null;
  const start = m[1] ? Number(m[1]) : Math.max(0, size - Number(m[2]));
  const end = m[1] && m[2] ? Math.min(Number(m[2]), size - 1) : size - 1;
  return start > end || start >= size ? false : [start, end];
}

async function serveFile(file, type, req, headers) {
  const fh = await fs.promises.open(file, 'r');
  let close = () => { close = () => {}; fh.close().catch(() => {}); };
  try {
    const size = (await fh.stat()).size;
    const part = partOf(req.headers.get('range'), size);
    const h = Object.assign({}, headers, { 'content-type': type, 'accept-ranges': 'bytes' });
    if (part === false) { close(); return new Response(null, { status: 416, headers: Object.assign(h, { 'content-range': `bytes */${size}` }) }); }
    const [start, end] = part || [0, size - 1];
    h['content-length'] = String(end - start + 1);
    if (part) h['content-range'] = `bytes ${start}-${end}/${size}`;
    let at = start;
    const body = new ReadableStream({
      async pull(c) {
        try {
          const n = Math.min(256 * 1024, end - at + 1);
          const r = n > 0 ? await fh.read(Buffer.allocUnsafe(n), 0, n, at) : { bytesRead: 0 };
          if (!r.bytesRead) { close(); c.close(); return; }
          at += r.bytesRead;
          c.enqueue(new Uint8Array(r.buffer.buffer, r.buffer.byteOffset, r.bytesRead));
        } catch (e) { close(); c.error(e); }
      },
      cancel() { close(); },
    });
    return new Response(body, { status: part ? 206 : 200, headers: h });
  } catch (e) { close(); throw e; }
}

module.exports = { TYPES, typeOf, serveFile, partOf, mediaType };

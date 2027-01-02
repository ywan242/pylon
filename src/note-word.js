'use strict';
// A note's pictures in its Word file: macOS's textutil, which makes the file, leaves them out. Their places are marked in
// the page it's made from, and each is put in there.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const NF = require('./note-files');

const WIDE = 600, HIGH = 800, EMU = 9525; // as large as it goes on a page, in px; Word's own unit
// What Word takes as it is; any other as a PNG of it. null: it can't be.
function ready(x) {
  const kind = NF.picKind(NF.headOf(x.file));
  if (['png', 'jpg', 'gif'].includes(kind)) return { ext: kind, data: fs.readFileSync(x.file), ...NF.look(x.file) };
  const t = kind && kind !== 'svg' ? NF.made(x.file, 'png', NF.SIDE) : '';
  if (!t) return null;
  try { return { ext: 'png', data: fs.readFileSync(t), ...NF.look(t) }; } finally { fs.rmSync(path.dirname(t), { recursive: true, force: true }); }
}
// has: what the note holds (held). → { mark(x): what stands for it in the page, '' when it can't be put in; into(file) }
function pictures() {
  const id = crypto.randomBytes(5).toString('hex'), pics = [];
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]).replace(/[\x00-\x1f]/g, ' ');
  return {
    mark(x) { let p = null; try { p = x && x.file && ready(x); } catch (e) { /* its name stands there */ } return p && p.w && p.h ? `pic${id}n${pics.push({ ...p, name: x.name }) - 1}.` : ''; },
    async into(file) {
      if (!pics.length) return;
      const zip = await require('jszip').loadAsync(fs.readFileSync(file)), read = (n) => zip.file(n).async('string');
      let doc = await read('word/document.xml'), rels = await read('word/_rels/document.xml.rels'), types = await read('[Content_Types].xml');
      pics.forEach((p, i) => {
        const k = Math.min(1, WIDE / p.w, HIGH / p.h), cx = Math.round(p.w * k * EMU), cy = Math.round(p.h * k * EMU), name = `pylon${i + 1}.${p.ext}`;
        const pic = `<w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${cx}" cy="${cy}"/><wp:docPr id="${i + 1}" name="Picture ${i + 1}" descr="${esc(p.name)}"/><a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:nvPicPr><pic:cNvPr id="${i + 1}" name="${name}"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="rIdPylon${i + 1}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing>`;
        const at = `pic${id}n${i}.`;
        if (!doc.includes(at)) return;
        // (In the middle of a run of words: that one ends, and goes on after it.)
        doc = doc.replace(at, () => `</w:t>${pic}<w:t xml:space="preserve">`);
        zip.file(`word/media/${name}`, p.data, { createFolders: false });
        rels = rels.replace('</Relationships>', () => `<Relationship Id="rIdPylon${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/${name}"/></Relationships>`);
        if (!types.includes(`Extension="${p.ext}"`)) types = types.replace(/<Types[^>]*>/, (m) => `${m}<Default Extension="${p.ext}" ContentType="${NF.MIME[p.ext]}"/>`);
      });
      zip.file('word/document.xml', doc); zip.file('word/_rels/document.xml.rels', rels); zip.file('[Content_Types].xml', types);
      fs.writeFileSync(file, await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' }));
    },
  };
}
module.exports = { pictures };

'use strict';
// An app's data/ files, as its app.json declares them (docs/APPS.md, Its data): which files there
// are, what each holds, and the shape a JSON one must have. The same check runs when its functions
// write a file and after anyone else (an agent, with any tool) edits one (pyl check-edits).
//   "data": {
//     "days/*.json": { "about": "One day's notes; the file's name is the day", "schema": { … } },
//     "settings.json": { "about": "…", "schema": "schemas/settings.json" },
//     "notes/**/*.md": { "about": "One note in Markdown" }
//   }
// A schema is JSON Schema, the part of it listed in KEYWORDS: inline, or a file in the app's folder.
const fs = require('fs');
const path = require('path');

const KEYWORDS = new Set(['type', 'enum', 'const', 'properties', 'required', 'additionalProperties', 'items', 'minItems', 'maxItems', 'uniqueItems',
  'minLength', 'maxLength', 'pattern', 'format', 'minimum', 'maximum', 'anyOf', 'oneOf', '$ref', '$defs', 'definitions', 'description', 'title', 'default', 'examples', '$schema', '$comment']);
const TYPES = ['string', 'number', 'integer', 'boolean', 'object', 'array', 'null'];
const FORMATS = {
  date: /^\d{4}-\d{2}-\d{2}$/,
  time: /^\d{2}:\d{2}(:\d{2})?$/,
  'date-time': /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?$/,
  email: /^[^\s@]+@[^\s@]+\.[^\s@]+$/,
  uri: /^[a-z][a-z0-9+.-]*:\S+$/i,
};
const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const typeOf = (v) => (v === null ? 'null' : Array.isArray(v) ? 'array' : typeof v);

// A pattern (a path in data/ with * for any name and **/ for any folders) as a RegExp.
function patternRe(p) {
  let s = '';
  for (let i = 0; i < p.length; i++) {
    const c = p[i];
    if (c === '*' && p[i + 1] === '*' && p[i + 2] === '/') { s += '(?:[^/]+/)*'; i += 2; }
    else if (c === '*' && p[i + 1] === '*') { s += '.*'; i++; }
    else if (c === '*') s += '[^/]*';
    else if (c === '?') s += '[^/]';
    else s += c.replace(/[.+^${}()|[\]\\]/g, '\\$&');
  }
  return new RegExp('^' + s + '$');
}

// The schema's keywords Pylon doesn't check, so an app doesn't count on them.
function schemaProblems(s, at, out) {
  if (typeof s === 'boolean') return out;
  if (!isObj(s)) { out.push(`${at} is a schema: an object like { "type": "string" }.`); return out; }
  for (const k of Object.keys(s)) if (!KEYWORDS.has(k)) out.push(`${at}: “${k}” isn't checked by Pylon (it checks ${[...KEYWORDS].filter((x) => !/^(\$schema|\$comment|title|default|examples|description|definitions)$/.test(x)).join(', ')}).`);
  const types = [].concat(s.type === undefined ? [] : s.type);
  for (const t of types) if (!TYPES.includes(t)) out.push(`${at}.type: “${t}” is one of ${TYPES.join(', ')}.`);
  if (s.format !== undefined && !FORMATS[s.format]) out.push(`${at}.format: “${s.format}” is one of ${Object.keys(FORMATS).join(', ')}.`);
  if (s.pattern !== undefined) { try { new RegExp(s.pattern); } catch (e) { out.push(`${at}.pattern isn't a regular expression (${e.message}).`); } }
  if (s.$ref !== undefined && !/^#\/(\$defs|definitions)\/[^/]+$/.test(s.$ref)) out.push(`${at}.$ref is "#/$defs/<name>".`);
  for (const [k, v] of Object.entries(isObj(s.properties) ? s.properties : {})) schemaProblems(v, `${at}.properties.${k}`, out);
  for (const d of ['$defs', 'definitions']) for (const [k, v] of Object.entries(isObj(s[d]) ? s[d] : {})) schemaProblems(v, `${at}.${d}.${k}`, out);
  if (s.items !== undefined) schemaProblems(s.items, `${at}.items`, out);
  if (isObj(s.additionalProperties)) schemaProblems(s.additionalProperties, `${at}.additionalProperties`, out);
  for (const k of ['anyOf', 'oneOf']) if (s[k] !== undefined) { if (!Array.isArray(s[k])) out.push(`${at}.${k} is a list of schemas.`); else s[k].forEach((x, i) => schemaProblems(x, `${at}.${k}[${i}]`, out)); }
  return out;
}

// What's wrong with a value, as lines an agent can act on: “notes[2].text is missing”.
function validate(v, s, root, at, out) {
  if (out.length >= 30 || s === true || s === undefined) return out;
  const where = at || 'the file';
  if (s === false) { out.push(`${where} isn't allowed.`); return out; }
  if (s.$ref) { const name = s.$ref.split('/').pop(); const d = (root.$defs || root.definitions || {})[name]; if (d) validate(v, d, root, at, out); }
  const t = typeOf(v);
  if (s.type !== undefined) {
    const want = [].concat(s.type);
    const ok = want.some((w) => w === t || (w === 'integer' && t === 'number' && Number.isInteger(v)) || (w === 'number' && t === 'number'));
    if (!ok) { out.push(`${where} is ${t === 'object' ? 'an object' : t === 'array' ? 'a list' : t === 'null' ? 'null' : `a ${t} (${JSON.stringify(v).slice(0, 40)})`}; it must be ${want.map((w) => (w === 'array' ? 'a list' : w === 'object' ? 'an object' : w === 'integer' ? 'a whole number' : w === 'null' ? 'null' : 'a ' + w)).join(' or ')}.`); return out; }
  }
  if (s.const !== undefined && JSON.stringify(v) !== JSON.stringify(s.const)) out.push(`${where} must be ${JSON.stringify(s.const)}.`);
  if (Array.isArray(s.enum) && !s.enum.some((e) => JSON.stringify(e) === JSON.stringify(v))) out.push(`${where} is ${JSON.stringify(v).slice(0, 40)}; it must be one of ${s.enum.map((e) => JSON.stringify(e)).join(', ')}.`);
  if (t === 'string') {
    if (s.minLength !== undefined && v.length < s.minLength) out.push(s.minLength === 1 ? `${where} is empty.` : `${where} is shorter than ${s.minLength} characters.`);
    if (s.maxLength !== undefined && v.length > s.maxLength) out.push(`${where} is longer than ${s.maxLength} characters.`);
    if (s.pattern !== undefined) { let re; try { re = new RegExp(s.pattern); } catch (e) { re = null; } if (re && !re.test(v)) out.push(`${where} (“${v.slice(0, 40)}”) doesn't match ${s.pattern}.`); }
    if (s.format && FORMATS[s.format] && !FORMATS[s.format].test(v)) out.push(`${where} (“${v.slice(0, 40)}”) isn't a ${s.format}${s.format === 'date' ? ' (YYYY-MM-DD)' : s.format === 'time' ? ' (HH:MM)' : ''}.`);
  }
  if (t === 'number') {
    if (s.minimum !== undefined && v < s.minimum) out.push(`${where} is ${v}; it must be at least ${s.minimum}.`);
    if (s.maximum !== undefined && v > s.maximum) out.push(`${where} is ${v}; it must be at most ${s.maximum}.`);
  }
  if (t === 'array') {
    if (s.minItems !== undefined && v.length < s.minItems) out.push(`${where} has ${v.length} item${v.length === 1 ? '' : 's'}; it needs at least ${s.minItems}.`);
    if (s.maxItems !== undefined && v.length > s.maxItems) out.push(`${where} has ${v.length} items; at most ${s.maxItems}.`);
    if (s.uniqueItems) { const seen = new Set(); v.forEach((x, i) => { const k = JSON.stringify(x); if (seen.has(k)) out.push(`${at}[${i}] is there twice.`); seen.add(k); }); }
    if (s.items !== undefined) v.forEach((x, i) => validate(x, s.items, root, `${at}[${i}]`, out));
  }
  if (t === 'object') {
    const props = isObj(s.properties) ? s.properties : {};
    const key = (k) => (at ? `${at}.${k}` : k);
    for (const r of Array.isArray(s.required) ? s.required : []) if (!(r in v)) out.push(`${key(r)} is missing.`);
    for (const [k, x] of Object.entries(v)) {
      if (props[k] !== undefined) validate(x, props[k], root, key(k), out);
      else if (s.additionalProperties === false) out.push(`${key(k)} isn't one of its fields (${Object.keys(props).join(', ')}).`);
      else if (isObj(s.additionalProperties)) validate(x, s.additionalProperties, root, key(k), out);
    }
  }
  for (const k of ['anyOf', 'oneOf']) {
    if (!Array.isArray(s[k])) continue;
    const fits = s[k].filter((x) => !validate(v, x, root, at, []).length).length;
    if (k === 'anyOf' ? !fits : fits !== 1) {
      const first = s[k].map((x) => validate(v, x, root, at, [])).sort((a, b) => a.length - b.length)[0] || [];
      out.push(fits > 1 ? `${where} fits more than one of its forms.` : `${where} isn't any of its forms${first.length ? ` (closest: ${first[0]})` : ''}.`);
    }
  }
  return out;
}

// app.json's "data", checked: { decl: [{ pattern, re, about, schema }], problems }.
function declOf(raw, dir) {
  const problems = [], decl = [];
  if (raw === undefined) return { decl: null, problems };
  if (!isObj(raw)) return { decl: null, problems: ['"data" is an object: { "<files in data/>": { "about": "what one holds", "schema": { … } } }.'] };
  for (const [p, d] of Object.entries(raw)) {
    if (!p || p.startsWith('/') || p.split('/').includes('..') || p.startsWith('data/')) { problems.push(`data: “${p}” is a path inside data/, like "days/*.json" (without "data/").`); continue; }
    if (!isObj(d)) { problems.push(`data["${p}"] is an object with "about" (what one file holds) and, for JSON, "schema".`); continue; }
    const about = String(d.about || '').trim();
    if (!about) problems.push(`data["${p}"].about is missing: what one of these files holds, so an agent can edit it without reading the code.`);
    let schema = d.schema;
    if (typeof schema === 'string') {
      const f = dir ? path.resolve(dir, schema) : '';
      if (!f || !f.startsWith(path.resolve(dir) + path.sep)) { problems.push(`data["${p}"].schema: “${schema}” is a file in the app's folder.`); schema = undefined; }
      else { try { schema = JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { problems.push(`data["${p}"].schema: ${schema} ${e.code === 'ENOENT' ? "isn't there" : `isn't valid JSON (${e.message})`}.`); schema = undefined; } }
    }
    if (schema !== undefined) {
      if (!/\.json$/i.test(p)) problems.push(`data["${p}"]: a schema is for .json files.`);
      schemaProblems(schema, `data["${p}"].schema`, problems);
    }
    decl.push({ pattern: p, re: patternRe(p), about, schema, schemaFile: typeof d.schema === 'string' ? d.schema : '' });
  }
  return { decl, problems };
}

const declFor = (decl, rel) => (decl || []).find((d) => d.re.test(rel)) || null;

// One value about to be a file in data/ (what a function writes): what's wrong with it.
function checkValue(decl, rel, value) {
  if (!decl) return [];
  const d = declFor(decl, rel);
  if (!d) return [`data/${rel} isn't one of its files: app.json's "data" lists them (${decl.map((x) => x.pattern).join(', ')}).`];
  if (d.schema === undefined) return [];
  return validate(value, d.schema, d.schema, '', []).map((m) => `data/${rel}: ${m}`);
}

// Files in data/ as they are on disk (rel paths): what's wrong with each.
function checkFiles(decl, dataDir, rels) {
  const out = [];
  for (const rel of rels) {
    const f = path.join(dataDir, rel);
    let text;
    try { text = fs.readFileSync(f, 'utf8'); } catch (e) { continue; } // removed: fine
    const d = declFor(decl, rel);
    if (decl && !d) { out.push(`data/${rel} isn't one of its files: app.json's "data" lists them (${decl.map((x) => x.pattern).join(', ')}).`); continue; }
    if (!/\.json$/i.test(rel)) continue;
    let v;
    try { v = JSON.parse(text); } catch (e) { out.push(`data/${rel} isn't valid JSON any more (${e.message.split('\n')[0]}): its functions can't read it.`); continue; }
    if (d && d.schema !== undefined) for (const m of validate(v, d.schema, d.schema, '', [])) out.push(`data/${rel}: ${m}`);
  }
  return out;
}

// What an agent reads before editing: each kind of file, what it holds and its shape.
function formatOf(decl) {
  if (!decl || !decl.length) return '';
  return decl.map((d) => `data/${d.pattern}\n  ${d.about}${d.schema !== undefined ? `\n  Shape (JSON Schema${d.schemaFile ? ', in ' + d.schemaFile : ''}): ${JSON.stringify(d.schema)}` : ''}`).join('\n');
}

module.exports = { declOf, checkValue, checkFiles, formatOf, validate, patternRe };

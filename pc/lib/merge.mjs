// R50 note scan, R54 second import, R56 ledger, G2 / G3 / G6 (docs/design-pc-import.md slice 1).
// The vault root is a parameter; every path is derived from it. Writes only notes and pictures under
// outputs/notlar/kitaplar/ (the report is written by the caller through report.mjs).
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { bookKey, compareByDateId, reconcileBooks } from '../../src/books.js';
import { isRealDate, picIds } from '../../src/format.js';
import { key } from '../../src/search.js';
import { slug } from '../../src/slug.js';
import { scopeBooks } from '../../src/zipexport.js';
import { savedAt } from '../../src/views.js';
import { toIsbn13 } from '../../src/isbn.js';
import { readNotal, SAFE_ID } from './unzip.mjs';
import { notalValue, renderBlock, renderNote, oneLine } from './render.mjs';

export const NOTES_DIR = 'outputs/notlar/kitaplar';
export const REPORTS_DIR = 'outputs/reports';
export const KEPT_DIR = 'resources/notal';
const DEVICE = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/;
const utf8 = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });

export const toPosix = (p) => p.split(path.sep).join('/');
export const md5 = (b) => createHash('md5').update(b).digest('hex');

export function localDay(d = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

// ---------- text helpers (newline, BOM, frontmatter) ----------

// [content, eol] pairs; eol is "\r\n", "\n" or "" (last line). A lone "\r" stays in the content.
export function splitLines(text) {
  const parts = text.split(/(\r\n|\n)/);
  const out = [];
  for (let i = 0; i < parts.length; i += 2) out.push([parts[i], parts[i + 1] ?? '']);
  return out;
}

const joinLines = (lines) => lines.map(([c, e]) => c + e).join('');

// The note as { bom, lines, close, eol } with `close` the index of the closing `---` line; null when the
// first line (after a BOM) is not `---` or no closing line exists (§5).
export function parseNote(text) {
  const bom = text.startsWith('﻿') ? '﻿' : '';
  const lines = splitLines(text.slice(bom.length));
  if (lines[0][0].trimEnd() !== '---') return null;
  let close = -1;
  for (let i = 1; i < lines.length; i++) if (lines[i][0].trimEnd() === '---') { close = i; break; }
  if (close < 0) return null;
  return { bom, lines, close, eol: lines[0][1] === '\r\n' ? '\r\n' : '\n' };
}

// G2: a property value double-quoted, single-quoted or bare, trimmed.
export function unquote(v) {
  const s = v.trim();
  if (s.length >= 2 && s.startsWith('"') && s.endsWith('"')) {
    try { return String(JSON.parse(s)).trim(); } catch { return s.slice(1, -1).trim(); }
  }
  if (s.length >= 2 && s.startsWith("'") && s.endsWith("'")) return s.slice(1, -1).replace(/''/g, "'").trim();
  return s;
}

// The index and value of the first frontmatter line `<name>:`; null when there is none.
export function fmField(note, name) {
  const re = new RegExp(`^${name}:(.*)$`);
  for (let i = 1; i < note.close; i++) {
    const m = re.exec(note.lines[i][0]);
    if (m) return { index: i, raw: m[1], value: unquote(m[1]) };
  }
  return null;
}

// G3: "", '' or nothing after the colon.
export const isEmptyValue = (raw) => ['', '""', "''"].includes(raw.trim());

// R54: the block ids of the note: lines that start at column 0 with `^q-`.
export function noteIds(text) {
  const ids = new Set();
  for (const line of lf(text).split('\n')) {
    const m = /^\^q-(\S+)/.exec(line);
    if (m) ids.add(m[1].toLowerCase());
  }
  return ids;
}

const lf = (s) => s.replace(/\r\n?/g, '\n');

// G9: the block as it now stands in the note: the non-blank lines right above its `^q-` line (after the
// blank line); null when the note has no such id.
export function noteBlock(text, id) {
  const lines = lf(text).split('\n');
  const want = id.toLowerCase();
  const at = lines.findIndex((l) => { const m = /^\^q-(\S+)/.exec(l); return m && m[1].toLowerCase() === want; });
  if (at < 0) return null;
  let i = at - 1;
  while (i >= 0 && lines[i].trim() === '') i--;
  const out = [];
  while (i >= 0 && lines[i].trim() !== '' && lines[i].trimEnd() !== '---') out.unshift(lines[i--]);
  return out.join('\n');
}

// G6 (as tightened by the review): the picture folder of an existing note. Only an embed whose folder is
// kitaplar/ or below it counts. The first `kapak.jpg` embed wins; else the first picture embed on a block
// line (`> ![[…/<picture id>.jpg]]`, the shape R52 writes); null otherwise (the caller takes the default).
export function embedFolder(text) {
  const re = /(?<!\\)!\[\[([^\]|#^]+?)(?:[|#][^\]]*)?\]\]/g;
  let picture = null;
  for (const line of lf(text).split('\n')) {
    for (const m of line.matchAll(re)) {
      const target = m[1].trim();
      if (!target.startsWith(NOTES_DIR + '/') || target.includes('\\')) continue;
      const parts = target.split('/');
      if (parts.some((s) => s === '..' || s === '.' || s === '')) continue;
      const name = parts.at(-1);
      const dir = parts.slice(0, -1).join('/');
      if (name === 'kapak.jpg') return dir;
      if (picture === null && line.startsWith('> ![[') && /^[0-9A-Za-z_-]{1,64}(-\d+)?\.jpg$/.test(name)) picture = dir;
    }
  }
  return picture;
}

// ---------- R50 note scan ----------

function walk(dir, out = []) {
  let list;
  try { list = fs.readdirSync(dir, { withFileTypes: true }); } catch { return out; }
  for (const d of list) {
    if (d.name.startsWith('.')) continue;
    const p = path.join(dir, d.name);
    if (d.isDirectory()) walk(p, out);
    else if (d.isFile() && /\.md$/i.test(d.name)) out.push(p);
  }
  return out;
}

// R50 / G2: every `.md` under kitaplar/ (any depth) with its `notal` value.
export function scanNotes(vault) {
  const out = [];
  for (const file of walk(path.join(vault, NOTES_DIR))) {
    let text;
    try { text = fs.readFileSync(file, 'utf8'); } catch { continue; }
    const note = parseNote(text);
    if (!note) continue;
    const f = fmField(note, 'notal');
    if (f) out.push({ file, value: key(f.value) });
  }
  return out;
}

// ---------- R56 ledger ----------

// Every zip directly in resources/notal/: its md5 and its quotes. A kept zip that cannot be read rejects
// the run (the ledger would be incomplete, and a deleted block could come back).
export function loadLedger(vault) {
  const dir = path.join(vault, KEPT_DIR);
  const ids = new Map();
  const md5s = new Set();
  let names = [];
  try { names = fs.readdirSync(dir, { withFileTypes: true }).filter((d) => d.isFile() && /\.zip$/i.test(d.name)).map((d) => d.name).sort(); } catch { /* none yet */ }
  for (const name of names) {
    const bytes = fs.readFileSync(path.join(dir, name));
    md5s.add(md5(bytes));
    const r = readNotal(bytes);
    if (!r.ok) return { ok: false, reason: `Kayıtlı zip okunamadı: ${KEPT_DIR}/${name}: ${r.reason}` };
    for (const q of r.quotes) {
      const lc = q.id.toLowerCase();
      const t = Date.parse(savedAt(q)) || 0;
      const prev = ids.get(lc);
      if (!prev || t >= prev.saved) ids.set(lc, { key: bookKey(q), title: q.title, author: q.author ?? '', saved: t, keys: new Set([...(prev ? prev.keys : []), bookKey(q)]) });
      else prev.keys.add(bookKey(q));
    }
  }
  return { ok: true, ids, md5s };
}

// ---------- files ----------

const exists = (p) => fs.existsSync(p);
const sameBytes = (a, b) => Buffer.compare(Buffer.from(a), Buffer.from(b)) === 0;

function sleep(ms) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

// The writer: real files, or a dry run that only remembers what it would write.
export function makeWriter({ dryRun = false, rename = fs.renameSync, link = fs.linkSync, wait = sleep } = {}) {
  const planned = new Map(); // absolute path → bytes (dry run) or true (written)
  return {
    dryRun,
    has: (p) => planned.has(path.resolve(p)) || exists(p),
    read: (p) => {
      const v = planned.get(path.resolve(p));
      if (v instanceof Uint8Array) return v;
      return fs.readFileSync(p);
    },
    writeFile(p, data) {
      planned.set(path.resolve(p), dryRun ? data : true);
      if (dryRun) return;
      fs.mkdirSync(path.dirname(p), { recursive: true });
      fs.writeFileSync(p, data, { flag: 'wx' });
    },
    reserve: (p) => planned.set(path.resolve(p), new Uint8Array(0)),
    rename,
    link,
    wait,
  };
}

// R54: a picture as `<base>.jpg`, else `<base>-2.jpg`, `-3`… when a file with other bytes is there; a file
// with the same bytes is used as it is. Returns { name, wrote, renamed } or null (no free name).
export function placePicture(w, dir, base, data) {
  for (let n = 1; n <= 99; n++) {
    const name = n === 1 ? `${base}.jpg` : `${base}-${n}.jpg`;
    const p = path.join(dir, name);
    if (!w.has(p)) {
      w.writeFile(p, data);
      return { name, wrote: true, renamed: n > 1 };
    }
    let old;
    try { old = w.read(p); } catch { continue; }
    if (sameBytes(old, data)) return { name, wrote: false, renamed: n > 1 };
  }
  return null;
}

// R54 write: read the note again, build, write `.notal-<file>.tmp` in the note's folder (G6), rename
// over the note; 3 tries. build(current text or null) → new text, or null for nothing to write.
// create: a new note — the temp file is hard-linked to the final name, which fails when a file is there,
// so a note made meanwhile is never replaced; that ends the tries at once.
export function writeNote(w, file, build, { create = false } = {}) {
  const tmp = path.join(path.dirname(file), `.notal-${path.basename(file)}.tmp`);
  let lastErr = null;
  for (let i = 0; i < 3; i++) {
    let next;
    try {
      const cur = exists(file) ? utf8.decode(fs.readFileSync(file)) : null;
      next = build(cur);
    } catch (err) {
      lastErr = err;
      if (i < 2) w.wait(200);
      continue;
    }
    if (next === null) return { ok: true, wrote: false };
    if (w.dryRun) return { ok: true, wrote: true };
    try {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(tmp, next);
      if (create) {
        w.link(tmp, file);
        fs.rmSync(tmp, { force: true });
      } else w.rename(tmp, file);
      return { ok: true, wrote: true };
    } catch (err) {
      lastErr = err;
      try { fs.rmSync(tmp, { force: true }); } catch { /* left for the next try */ }
      if (create && err && err.code === 'EEXIST') break;
      if (i < 2) w.wait(200);
    }
  }
  return { ok: false, error: lastErr };
}

// ---------- R54 frontmatter edits and append ----------

// G3: line-level edits inside the first `---` block. edits: [{ name, value, force }]: a line is replaced
// when `force` or its value is empty. Returns { text, kept: [{ name, note, phone }], missing: [names] }.
export function editFrontmatter(text, edits) {
  const note = parseNote(text);
  const kept = [];
  const missing = [];
  let changed = false;
  for (const e of edits) {
    const f = fmField(note, e.name);
    if (!f) { missing.push(e.name); continue; }
    const want = `${e.name}: ${e.value}`;
    if (e.force || isEmptyValue(f.raw)) {
      if (note.lines[f.index][0] !== want) { note.lines[f.index][0] = want; changed = true; }
    } else if (f.value !== e.value) kept.push({ name: e.name, note: f.value, phone: e.value });
  }
  return { text: changed ? note.bom + joinLines(note.lines) : text, changed, kept, missing };
}

// ISBN R71: properties inserted as lines before the closing `---`, in the note's own newline, the BOM kept. A
// property is absent when it has no line or an empty value (G3); an empty line is replaced where it stands,
// a missing one goes in before `---`. A non-empty value is never touched; a differing `isbn` (digits only) is
// returned in `kept`, as editFrontmatter does. props: [{ name, value, checkOnly }] with value the rendered
// YAML value; a `checkOnly` prop is never written, only compared.
// Returns { text, changed, wrote: [names], kept: [{ name, note, phone }] }.
export function insertProps(text, props) {
  const note = parseNote(text);
  const wrote = [];
  const kept = [];
  const add = [];
  for (const p of props) {
    const line = `${p.name}: ${p.value}`;
    const f = fmField(note, p.name);
    if (!p.checkOnly && !f) { add.push(line); wrote.push(p.name); continue; }
    if (!f) continue;
    // Lead fix 1: an empty value followed by an indented line (a YAML list or block) is not empty: kept.
    const next = f.index + 1 < note.close ? note.lines[f.index + 1][0] : '';
    const block = isEmptyValue(f.raw) && f.raw.trim() === '' && /^\s+\S/.test(next);
    if (block) { kept.push({ name: p.name, note: next.trim(), phone: unquote(p.value) }); continue; }
    if (!p.checkOnly && isEmptyValue(f.raw)) { note.lines[f.index][0] = line; wrote.push(p.name); continue; }
    if (isEmptyValue(f.raw)) continue;
    if (p.name === 'isbn' && f.value.replace(/\D/g, '') !== unquote(p.value)) kept.push({ name: 'isbn', note: f.value, phone: unquote(p.value) });
  }
  if (!wrote.length) return { text, changed: false, wrote, kept };
  if (add.length) note.lines.splice(note.close, 0, ...add.map((l) => [l, note.eol]));
  return { text: note.bom + joinLines(note.lines), changed: true, wrote, kept };
}

// R54: blocks (LF text) at the end of the note after one blank line, in the note's own newline.
export function appendBlocks(text, blocks, eol) {
  const add = blocks.join('\n\n').replace(/\n/g, eol) + eol;
  if (/\n[ \t]*\r?\n$/.test(text) || text === '') return text + add;
  if (/\n$/.test(text)) return text + eol + add;
  return text + eol + eol + add;
}

// ---------- one book ----------

function newSlug(w, dir, title) {
  let base = slug(title);
  if (DEVICE.test(base)) base += '-kitap';
  for (let n = 1; ; n++) {
    const s = n === 1 ? base : `${base}-${n}`;
    if (!w.has(path.join(dir, s + '.md')) && !w.has(path.join(dir, s))) return s;
  }
}

// R52 / G5: the pictures of a new quote, written into dir; returns the vault paths for its block.
function quotePictures(w, q, z, dirAbs, dirRel, seen, issues) {
  const out = [];
  for (const id of picIds(q)) {
    const tag = `^q-${q.id.toLowerCase()}`;
    if (!SAFE_ID.test(id) || DEVICE.test(id.toLowerCase())) { issues.push(`Görsel yazılmadı (geçersiz ad): ${id} — ${tag}`); continue; }
    const lc = id.toLowerCase();
    if (seen.has(lc) && seen.get(lc) !== id) { issues.push(`Görsel yazılmadı (yalnız büyük/küçük harfle ayrılan ad): ${id} — ${tag}`); continue; }
    seen.set(lc, id);
    if (!z.pics.has(id)) { issues.push(`Görsel zip'te yok: ${id} — ${tag}`); continue; }
    const data = z.pics.get(id);
    if (!data) { issues.push(`Görsel JPEG değil, yazılmadı: ${id} — ${tag}`); continue; }
    const r = placePicture(w, dirAbs, id, data);
    if (!r) { issues.push(`Görsel için boş ad bulunamadı: ${id} — ${tag}`); continue; }
    if (r.renamed) issues.push(`Görsel başka içerikle vardı; ${r.name} olarak yazıldı — ${tag}`);
    out.push(`${dirRel}/${r.name}`);
  }
  return out;
}

const bookLabel = (t, a) => (a ? `${t} — ${a}` : t);

// ISBN R71: a YAML double-quoted value that stays on one line. JSON.stringify escapes the C0 controls; the
// line breaks it leaves raw (U+0085, U+2028, U+2029) are escaped too.
const LINE_SEPS = new RegExp('[' + String.fromCharCode(0x85, 0x2028, 0x2029) + ']', 'g');
// Lead fixes 2 and 3: web text (BKM) as one line without C0/C1 controls, BOM or surrogate halves, trimmed and
// cut to `max` characters. The class is built from code points so the source holds no raw control.
const ch = (c) => String.fromCharCode(c);
const WEB_STRIP = new RegExp(`[${ch(0)}-${ch(0x1f)}${ch(0x7f)}-${ch(0x9f)}${ch(0xfeff)}${ch(0xd800)}-${ch(0xdfff)}]`, 'g');
export const WEB_MAX = 200;
export const webText = (s, max = WEB_MAX) => oneLine(s).replace(WEB_STRIP, '').trim().slice(0, max).trim();

export const propValue = (s) => JSON.stringify(oneLine(s).trim()).replace(LINE_SEPS, (c) => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0'));

// ISBN R71: the properties a book gets from its pre-pass info. Found: isbn and yayinevi (yayinevi only when
// BKM names a publisher); not found and the dry run: isbn; failure or no info: none.
export function isbnProps(info) {
  if (!info || info.status === 'fail') return [];
  const props = [{ name: 'isbn', value: `"${info.isbn}"` }];
  const publisher = info.status ? '' : webText(info.publisher);
  if (publisher) props.push({ name: 'yayinevi', value: propValue(publisher) });
  return props;
}

// ISBN R72: a found book whose BKM title or author differs (by key) from the phone's; an empty BKM value is
// not compared. Returns the report line or null.
export function isbnDifference(book, info) {
  if (!info || info.status) return null;
  const t = webText(info.title);
  const a = webText(info.author);
  const differs = (bkm, phone) => bkm !== '' && key(bkm) !== key(oneLine(phone).trim());
  if (!differs(t, book.title) && !differs(a, book.author)) return null;
  return `Telefonda: ${bookLabel(oneLine(book.title).trim(), oneLine(book.author).trim())} · BKM: ${bookLabel(t, a)}`;
}

function sortQuotes(list) {
  return [...list].sort((a, b) => compareByDateId({ date: String(a.date ?? ''), id: a.id }, { date: String(b.date ?? ''), id: b.id }));
}

// One book of the zip. Returns the book's result for the plan, the report and the summary line.
function importBook(ctx, sb, quotes, rejected) {
  const { vault, z, ledger, notes, w, today, books } = ctx;
  const entry = books.get(sb.key) ?? { status: 'reading', opened: '', closed: '' };
  const author = quotes[0]?.author ?? rejected[0]?.author ?? '';
  const book = { title: sb.title, author: typeof author === 'string' ? author : '', status: entry.status, opened: entry.opened, closed: entry.closed };
  const res = { title: book.title, author: book.author, label: bookLabel(oneLine(book.title).trim(), oneLine(book.author).trim()), action: 'none', note: null, added: 0, pictures: 0, cover: false, issues: [], changed: [], skip: null, props: [], isbn: null };
  for (const r of rejected) res.issues.push(`Alıntı alınmadı (${r.reason}): ${String(r.quote.id)}`);
  if (!quotes.length) return res;

  // ISBN R68–R72: the pre-pass result of this book (none when the book was not asked about).
  const info = ctx.isbnInfo.get(sb.key);
  if (info) res.isbn = info.status ?? 'found';
  const props = isbnProps(info);
  // R71: a phone ISBN not asked about (his note has one, or the lookup failed) is still compared with his.
  const phoneIsbn = typeof entry.isbn === 'string' && toIsbn13(entry.isbn) === entry.isbn ? entry.isbn : '';
  if (phoneIsbn && !props.length) props.push({ name: 'isbn', value: `"${phoneIsbn}"`, checkOnly: true });
  const diff = isbnDifference(book, info);
  if (diff) res.issues.push(diff);

  const value = notalValue(book.title, book.author);
  const sorted = sortQuotes(quotes);
  const notesDir = path.join(vault, NOTES_DIR);

  // R54 / F5: ids imported under another book key.
  const renamed = new Map();
  for (const q of sorted) {
    const k = ledger.ids.get(q.id.toLowerCase());
    if (k && k.key !== sb.key) renamed.set(k.key, bookLabel(k.title, k.author));
  }
  for (const old of renamed.values()) res.issues.push(`Kitap adı telefonda değişmiş: ${old} → ${res.label}`);

  const found = notes.filter((n) => n.value === value);
  if (found.length > 1) {
    res.action = 'skipped';
    res.skip = 'Birden fazla not bu kitabı gösteriyor: ' + found.map((n) => toPosix(path.relative(vault, n.file))).join(', ');
    return res;
  }

  if (found.length === 0) {
    if (sorted.some((q) => ledger.ids.has(q.id.toLowerCase()))) {
      res.action = 'skipped';
      res.skip = `Not bulunamadı: ${oneLine(book.title).trim()}`;
      return res;
    }
    // R50: a new note.
    const s = newSlug(w, notesDir, book.title);
    const file = path.join(notesDir, s + '.md');
    const dirAbs = path.join(notesDir, s);
    const dirRel = `${NOTES_DIR}/${s}`;
    w.reserve(file);
    res.note = `${NOTES_DIR}/${s}.md`;
    let cover = '';
    const c = ctx.coverOf(sb);
    if (c === null) res.issues.push('Kapak JPEG değil, yazılmadı');
    else if (c) {
      const r = placePicture(w, dirAbs, 'kapak', c);
      if (r && r.name === 'kapak.jpg') { cover = `${dirRel}/kapak.jpg`; res.cover = true; }
      else res.issues.push('Kapak yazılamadı: kapak.jpg başka içerikle var');
    }
    const seen = new Map();
    const blocks = [];
    for (const q of sorted) {
      const pics = quotePictures(w, q, z, dirAbs, dirRel, seen, res.issues);
      res.pictures += pics.length;
      blocks.push(renderBlock(q, pics));
    }
    const text = renderNote(book, today, { cover, blocks, props });
    const r = writeNote(w, file, (cur) => {
      if (cur !== null) throw new Error('note appeared');
      return text;
    }, { create: true });
    if (!r.ok) {
      res.action = 'skipped';
      res.skip = `Not yazılamadı: ${res.note}; Obsidian'da açık olabilir`;
      return res;
    }
    res.action = 'new';
    res.added = blocks.length;
    res.props = props.filter((p) => !p.checkOnly).map((p) => p.name);
    return res;
  }

  // R54: the note exists.
  const file = found[0].file;
  res.note = toPosix(path.relative(vault, file));
  let text;
  try { text = utf8.decode(fs.readFileSync(file)); } catch {
    res.action = 'skipped';
    res.skip = 'Not okunamadı (UTF-8 değil)';
    return res;
  }
  if (!parseNote(text)) {
    res.action = 'skipped';
    res.skip = 'Notun başında --- özellik bloğu yok';
    return res;
  }
  const have = noteIds(text);
  const fresh = [];
  for (const q of sorted) {
    const lc = q.id.toLowerCase();
    const kept = ledger.ids.get(lc);
    if (!have.has(lc) && !kept) { fresh.push(q); continue; }
    if (kept && (Date.parse(savedAt(q)) || 0) > kept.saved) {
      res.changed.push({ id: lc, phone: renderBlock(q), note: noteBlock(text, lc) });
    }
  }

  const rel = embedFolder(text);
  const noteRel = res.note.replace(/\.md$/i, '');
  const dirRel = rel ?? noteRel;
  const dirAbs = path.join(vault, ...dirRel.split('/'));

  // R54: the cover only when the folder has no kapak.jpg yet.
  if (!w.has(path.join(dirAbs, 'kapak.jpg'))) {
    const c = ctx.coverOf(sb);
    if (c === null) res.issues.push('Kapak JPEG değil, yazılmadı');
    else if (c) {
      placePicture(w, dirAbs, 'kapak', c);
      res.cover = true;
      if (!/!\[\[[^\]]*kapak\.jpg\]\]/.test(text)) res.issues.push(`Kapak yazıldı (${dirRel}/kapak.jpg); notta kapak satırı yok`);
    }
  }

  const seen = new Map();
  const blocks = [];
  for (const q of fresh) {
    const pics = quotePictures(w, q, z, dirAbs, dirRel, seen, res.issues);
    res.pictures += pics.length;
    blocks.push({ id: q.id.toLowerCase(), text: renderBlock(q, pics) });
  }

  const edits = [];
  if (isRealDate(book.opened)) edits.push({ name: 'baslangic', value: book.opened });
  if (book.status === 'done' && isRealDate(book.closed)) edits.push({ name: 'bitis', value: book.closed });

  let kept = [];
  let missing = [];
  let appended = 0;
  let wroteProps = [];
  const r = writeNote(w, file, (cur) => {
    if (cur === null) throw new Error('note gone');
    if (!parseNote(cur)) throw new Error('frontmatter gone');
    const now = noteIds(cur);
    const add = blocks.filter((b) => !now.has(b.id));
    // ISBN R71: guncelleme moves only when a block is appended, never for properties alone.
    const e = editFrontmatter(cur, add.length ? [...edits, { name: 'guncelleme', value: today, force: true }] : edits);
    // ISBN R71: the property check runs here, on the note as read again.
    const p = insertProps(e.text, props);
    kept = [...e.kept, ...p.kept];
    missing = e.missing.filter((n) => n !== 'guncelleme');
    appended = add.length;
    wroteProps = p.wrote;
    if (!add.length && !e.changed && !p.changed) return null;
    return add.length ? appendBlocks(p.text, add.map((b) => b.text), parseNote(cur).eol) : p.text;
  });
  if (!r.ok) {
    res.action = 'skipped';
    res.skip = `Not yazılamadı: ${res.note}; Obsidian'da açık olabilir`;
    return res;
  }
  for (const k of kept) res.issues.push(`Notta ${k.name}: ${k.note}, telefonda ${k.phone}; not korundu`);
  for (const n of missing) res.issues.push(`Notta ${n} satırı yok; eklenmedi`);
  res.added = appended;
  res.props = r.wrote ? wroteProps : [];
  res.action = appended ? 'grew' : r.wrote ? 'updated' : 'none';
  return res;
}

// ---------- the run ----------

// zipBytes: the zip; vault: the Felsefem root. Returns
//   { status: 'rejected', reason } | { status: 'duplicate' } |
//   { status: 'ok' | 'partial', books: [result], ignored, skippedQuotes }
// opts: { dryRun, today, rename, wait, isbnInfo } (rename / wait for tests; isbnInfo: planIsbn's map, ISBN R68).
export function runImport(zipBytes, vault, opts = {}) {
  const today = opts.today ?? localDay();
  const z = readNotal(zipBytes);
  if (!z.ok) return { status: 'rejected', reason: z.reason };
  const ledger = loadLedger(vault);
  if (!ledger.ok) return { status: 'rejected', reason: ledger.reason };
  if (ledger.md5s.has(md5(zipBytes))) return { status: 'duplicate' };

  const w = makeWriter(opts);
  const scope = scopeBooks(z.scopeQuotes);
  const books = new Map(reconcileBooks(z.scopeQuotes, z.books ?? [], isRealDate).map((b) => [b.key, b]));
  const byKey = new Map(scope.map((b) => [b.key, { quotes: [], rejected: [] }]));
  for (const q of z.quotes) byKey.get(bookKey(q))?.quotes.push(q);
  for (const r of z.rejected) {
    const g = byKey.get(bookKey(r.quote));
    if (g) g.rejected.push({ ...r, author: r.quote.author });
  }
  // D2: the cover's file name is the zip's scope-unique slug; undefined = no cover, null = not a JPEG.
  const coverOf = (sb) => (z.covers.has(sb.slug) ? z.covers.get(sb.slug) : undefined);
  const isbnInfo = opts.isbnInfo instanceof Map ? opts.isbnInfo : new Map(); // ISBN R68: planIsbn's map
  const ctx = { vault, z, ledger, notes: scanNotes(vault), w, today, books, coverOf, isbnInfo };

  const results = scope.map((sb) => importBook(ctx, sb, byKey.get(sb.key).quotes, byKey.get(sb.key).rejected));
  const skipped = results.some((r) => r.action === 'skipped');
  // ISBN R73: books whose lookup failed; never a skip, never a change of status.
  const isbnFailed = results.filter((r) => r.isbn === 'fail').length;
  return { status: skipped ? 'partial' : 'ok', books: results, ignored: z.ignored, skippedQuotes: z.skipped, today, dryRun: !!opts.dryRun, isbnFailed };
}

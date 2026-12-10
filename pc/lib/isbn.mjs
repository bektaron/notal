// docs/design-isbn.md slice 2: R68 pre-pass, R69 request, R70 found / not found / failure (PC only).
// The only network code of the importer. `fetch` is always passed in: without one no request is made, so the
// tests never reach the network. BKM's page is untrusted text: it is parsed as JSON only, never run.
import fs from 'node:fs';
import { bookKey, reconcileBooks } from '../../src/books.js';
import { isRealDate } from '../../src/format.js';
import { toIsbn13 } from '../../src/isbn.js';
import { scopeBooks } from '../../src/zipexport.js';
import { readNotal } from './unzip.mjs';
import { fmField, isEmptyValue, loadLedger, md5, parseNote, scanNotes } from './merge.mjs';
import { notalValue } from './render.mjs';

export const BKM = 'https://www.bkmkitap.com/arama?q=';
export const USER_AGENT = 'NotAl-al/1'; // R69: no address
export const TIMEOUT_MS = 15000; // R69
export const MAX_BODY = 2 * 1024 * 1024; // R69
export const GAP_MS = 1000; // R69: one book at a time, 1 s apart

const pause = (ms) => new Promise((r) => setTimeout(r, ms));
const str = (v) => (typeof v === 'string' ? v : '');
const digits = (v) => (typeof v === 'string' || typeof v === 'number' ? String(v).replace(/\D/g, '') : '');

// R70: `@type` is a string or an array that contains "Book".
const isBook = (o) => {
  const t = o['@type'];
  return t === 'Book' || (Array.isArray(t) && t.includes('Book'));
};

// The `name` of a person or organization value: an object, or the first of an array.
function nameOf(v) {
  const o = Array.isArray(v) ? v[0] : v;
  return o !== null && typeof o === 'object' ? str(o.name) : '';
}

// Every Book object anywhere in the parsed block (BKM nests it in @graph → ItemList → item), depth-capped.
function books(node, out = [], depth = 0) {
  if (depth > 12 || node === null || typeof node !== 'object') return out;
  if (Array.isArray(node)) { for (const x of node) books(x, out, depth + 1); return out; }
  if (isBook(node)) out.push(node);
  for (const v of Object.values(node)) books(v, out, depth + 1);
  return out;
}

const BLOCK = /<script\b[^>]*\btype\s*=\s*["']?application\/ld\+json["']?[^>]*>([\s\S]*?)<\/script\s*>/i;

// R70: the first `application/ld+json` block of the page. Returns
//   { status: 'found', title, author, publisher } | { status: 'notfound' } | { status: 'fail' }.
// Missing or unparseable block = failure; no Book whose isbn, digits only, equals `isbn` = not found.
export function parseBkm(html, isbn) {
  const m = BLOCK.exec(String(html ?? ''));
  if (!m) return { status: 'fail' };
  let data;
  try { data = JSON.parse(m[1]); } catch { return { status: 'fail' }; }
  const b = books(data).find((o) => digits(o.isbn) === isbn);
  if (!b) return { status: 'notfound' };
  return { status: 'found', title: str(b.name), author: nameOf(b.author), publisher: nameOf(b.publisher) };
}

// R69: the body as text, read up to `max` bytes (the rest is never read).
async function readCapped(res, max) {
  if (res.body && typeof res.body.getReader === 'function') {
    const reader = res.body.getReader();
    const parts = [];
    let n = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      const take = value.subarray(0, Math.max(0, max - n));
      parts.push(take);
      n += take.length;
      if (n >= max) { try { await reader.cancel(); } catch { /* already closed */ } break; }
    }
    const all = new Uint8Array(n);
    let at = 0;
    for (const p of parts) { all.set(p, at); at += p.length; }
    return new TextDecoder('utf-8').decode(all);
  }
  const buf = new Uint8Array(await res.arrayBuffer());
  return new TextDecoder('utf-8').decode(buf.subarray(0, max));
}

// R69 / R70: one GET to BKM for one ISBN. Returns parseBkm's result; a failure carries `network: true` when it
// is of the network kind (no connection, timeout, HTTP 429 or 5xx), which stops the run's later requests.
export async function askBkm(fetchFn, isbn, { timeout = TIMEOUT_MS, maxBody = MAX_BODY } = {}) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), timeout);
  try {
    let res;
    try {
      res = await fetchFn(BKM + isbn, { method: 'GET', headers: { 'User-Agent': USER_AGENT }, signal: ctl.signal, redirect: 'follow' });
    } catch {
      return { status: 'fail', network: true };
    }
    if (res.status === 429 || res.status >= 500) return { status: 'fail', network: true };
    if (res.status !== 200) return { status: 'fail', network: false };
    let html;
    try { html = await readCapped(res, maxBody); } catch { return { status: 'fail', network: true }; }
    return { ...parseBkm(html, isbn), network: false };
  } finally {
    clearTimeout(t);
  }
}

// The R54 / R50 note of a book, as importBook finds it: { file } (one note), 'many', or null (none).
function noteOf(notes, title, author) {
  const value = notalValue(title, author);
  const found = notes.filter((n) => n.value === value);
  return found.length === 1 ? found[0] : found.length ? 'many' : null;
}

// R71: a note "has an isbn" when its frontmatter holds an `isbn` line with a non-empty value.
export function noteHasIsbn(text) {
  const note = parseNote(text);
  if (!note) return false;
  const f = fmField(note, 'isbn');
  return !!f && !isEmptyValue(f.raw);
}

// R68: the books of the zip to ask about: a valid isbn on the entry, at least one importable quote, and a
// note that does not exist (and will be created) or has no non-empty `isbn` line. Returns
// { list: [{ key, isbn, title, author }] } or { list: [] } when the zip is rejected or already imported.
export function isbnBooks(zipBytes, vault) {
  const z = readNotal(zipBytes);
  if (!z.ok) return { list: [] };
  const ledger = loadLedger(vault);
  if (!ledger.ok || ledger.md5s.has(md5(zipBytes))) return { list: [] }; // R68: a zaten-aktarilmis zip asks nothing
  const entries = new Map(reconcileBooks(z.scopeQuotes, z.books ?? [], isRealDate).map((b) => [b.key, b]));
  const notes = scanNotes(vault);
  const list = [];
  for (const sb of scopeBooks(z.scopeQuotes)) {
    const e = entries.get(sb.key);
    const isbn = e && typeof e.isbn === 'string' ? e.isbn : '';
    if (!isbn || toIsbn13(isbn) !== isbn) continue;
    const quotes = z.quotes.filter((q) => bookKey(q) === sb.key);
    if (!quotes.length) continue;
    const author = str(quotes[0].author);
    const note = noteOf(notes, sb.title, author);
    if (note === 'many') continue; // the book is skipped by the import (R50 / G16)
    if (note === null) {
      if (quotes.some((q) => ledger.ids.has(q.id.toLowerCase()))) continue; // "Not bulunamadı": skipped
    } else {
      let text;
      try { text = fs.readFileSync(note.file, 'utf8'); } catch { continue; }
      if (noteHasIsbn(text)) continue;
    }
    list.push({ key: sb.key, isbn, title: sb.title, author });
  }
  return { list };
}

// R68 / R69 / R74: the pre-pass. Returns Map<bookKey, info>:
//   { isbn, publisher, title, author } (found) | { isbn, status: 'notfound' } | { isbn, status: 'fail' } |
//   { isbn, status: 'dry' } (dry run: no request).
// opts: { fetch, dryRun, wait (async ms → promise, tests), timeout, maxBody }. Without `fetch` (and not a dry
// run) no request is made and the map is empty: no lookup, never the real network by default.
export async function planIsbn(zipBytes, vault, { fetch: fetchFn, dryRun = false, wait = pause, timeout, maxBody } = {}) {
  const out = new Map();
  const { list } = isbnBooks(zipBytes, vault);
  if (dryRun) {
    for (const b of list) out.set(b.key, { isbn: b.isbn, status: 'dry' });
    return out;
  }
  if (typeof fetchFn !== 'function') return out;
  let stopped = false;
  let asked = 0;
  for (const b of list) {
    if (stopped) { out.set(b.key, { isbn: b.isbn, status: 'fail' }); continue; }
    if (asked++) await wait(GAP_MS);
    const r = await askBkm(fetchFn, b.isbn, { timeout, maxBody });
    if (r.status === 'found') out.set(b.key, { isbn: b.isbn, publisher: r.publisher, title: r.title, author: r.author });
    else out.set(b.key, { isbn: b.isbn, status: r.status });
    if (r.network) stopped = true;
  }
  return out;
}

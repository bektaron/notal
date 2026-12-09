// R41 zip export (design-pictures slice 4; R42, R43, B6, B9). The picture source is a parameter, so node
// tests run this with fakes. Nothing here writes localStorage or IndexedDB.
import { groupBooks, bookKey } from './books.js';
import { picIds } from './format.js';
import { toMarkdown, toJson } from './export.js';
import { uniqueSlugs } from './slug.js';
import { makeZip } from './zip.js';

export const ZIP_MAX_BYTES = 80 * 1024 * 1024; // B6 / B14: picture and cover bytes of one zip
export const TOO_BIG = 'Zip çok büyük; kitap kitap dışa aktar';

// A picture id becomes a file name; only the id shape makeId writes (and close kin) is used, so an imported
// id can never name a path outside `gorseller/`. Any other id counts as missing.
const SAFE_ID = /^[0-9A-Za-z_-]{1,64}$/;

// The scope's books in R8 order, each { key, title, slug } (R43 slugs, unique in the scope).
export function scopeBooks(quotes) {
  const groups = groupBooks(quotes);
  const slugs = uniqueSlugs(groups.map((g) => g.title));
  return groups.map((g, i) => ({ key: bookKey(g.quotes[0]), title: g.title, slug: slugs[i] }));
}

// The scope's picture ids in book order, then quote order, each once.
export function scopePics(quotes) {
  const out = [];
  const seen = new Set();
  for (const g of groupBooks(quotes)) for (const q of g.quotes) for (const id of picIds(q)) {
    if (!seen.has(id)) { seen.add(id); out.push(id); }
  }
  return out;
}

// R41: the "Zip" button shows when the scope has at least one picture or a book with a cover.
// coverKeys: the book keys of the scope known to have a cover (a Set, possibly empty).
export function zipWanted(quotes, coverKeys = new Set()) {
  if (quotes.some((q) => picIds(q).length > 0)) return true;
  return quotes.some((q) => coverKeys.has(bookKey(q)));
}

// R41: notal-<YYYY-MM-DD>.zip, or notal-<slug>-<YYYY-MM-DD>.zip when the scope is one book.
export function zipName(books, date) {
  return books.length === 1 ? `notal-${books[0].slug}-${date}.zip` : `notal-${date}.zip`;
}

async function bytesOf(blob) {
  return new Uint8Array(await blob.arrayBuffer());
}

// quotes: the scope; books: the store's book entries (for notal.json, R33); date: 'YYYY-MM-DD';
// source: { getFull(id) → { status, blob }, getCover(key) → { status, pic } } (src/picstore.js);
// max: the byte cap (B6). Returns
//   { ok:true, name, entries:[{ name, data:Uint8Array }], missing, pictures, covers } or
//   { ok:false, reason:'big', text: TOO_BIG }.
// `missing` counts referenced pictures and covers that could not be read (missing record, read error,
// unsafe id); they are left out of the zip and of notal.md.
export async function buildZipEntries({ quotes, books = [], date, source, max = ZIP_MAX_BYTES }) {
  const scope = scopeBooks(quotes);
  let missing = 0;
  let total = 0;

  const pics = [];
  for (const id of scopePics(quotes)) {
    const r = SAFE_ID.test(id) ? await source.getFull(id) : { status: 'missing' };
    if (r.status !== 'ok') { missing++; continue; }
    pics.push({ id, blob: r.blob });
    total += r.blob.size;
  }

  const covers = [];
  for (const b of scope) {
    const c = await source.getCover(b.key);
    if (c.status === 'missing') continue;
    const r = c.status === 'ok' && SAFE_ID.test(c.pic) ? await source.getFull(c.pic) : { status: 'error' };
    if (r.status !== 'ok') { missing++; continue; }
    covers.push({ key: b.key, slug: b.slug, blob: r.blob });
    total += r.blob.size;
  }

  // B6: refuse before any picture is read into memory.
  if (total > max) return { ok: false, reason: 'big', text: TOO_BIG };

  const enc = new TextEncoder();
  const md = toMarkdown(quotes, { zip: { covers: new Map(covers.map((c) => [c.key, c.slug])), pics: new Set(pics.map((p) => p.id)) } });
  const entries = [
    { name: 'notal.md', data: enc.encode(md) },
    { name: 'notal.json', data: enc.encode(toJson(quotes, books)) },
  ];
  for (const p of pics) entries.push({ name: `gorseller/${p.id}.jpg`, data: await bytesOf(p.blob) });
  for (const c of covers) entries.push({ name: `kapak/${c.slug}.jpg`, data: await bytesOf(c.blob) });
  return { ok: true, name: zipName(scope, date), entries, missing, pictures: pics.length, covers: covers.length };
}

// The zip bytes; `when` is the export moment, written as every file's time (R41).
export async function buildZip(args, when = new Date()) {
  const r = await buildZipEntries(args);
  if (!r.ok) return r;
  return { ...r, bytes: makeZip(r.entries, when) };
}

// R41 / R44 message line after a built zip.
export function readyText(missing) {
  return 'Zip hazır' + (missing > 0 ? `; ${missing} görsel bulunamadı` : '');
}

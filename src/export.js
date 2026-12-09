// R8 export. `quotes` is already the scope (filtered list or all).
import { groupBooks, compareByDateId, reconcileBooks, bookKey } from './books.js';
import { serializeStore, isRealDate, picIds } from './format.js';

// zip: undefined for the text export, else the zip mode of R42 (see toMarkdown).
function block(q, zip) {
  const lines = [];
  if (q.quote) for (const l of q.quote.split('\n')) lines.push(l === '' ? '>' : '> ' + l);
  let attr = '— ';
  const title = `*${q.title}*`;
  attr += q.author ? `${q.author}, ${title}` : title;
  if (q.page) attr += `, s. ${q.page}`;
  lines.push(attr);
  if (q.note) {
    const [first, ...rest] = q.note.split('\n');
    lines.push('Not: ' + first, ...rest.map((l) => '  ' + l));
  }
  if (q.tags && q.tags.length) lines.push(q.tags.map((t) => '#' + t).join(' '));
  // R42: after the tag line (or the last line when there are no tags). A malformed `pics` shows none (R35).
  const ids = picIds(q);
  if (zip) {
    for (const id of ids) if (!zip.pics || zip.pics.has(id)) lines.push(`![](gorseller/${id}.jpg)`);
  } else if (ids.length) lines.push(`[${ids.length} görsel]`);
  return lines.join('\n');
}

// R8 / R42. opts.zip turns on the zip mode used for `notal.md` inside the zip (R41):
//   opts.zip.covers  Map<bookKey, slug>: a book listed here gets `![kapak](kapak/<slug>.jpg)` as its own
//                    block before its first quote block;
//   opts.zip.pics    optional Set of picture ids in the zip; when given, only those get a picture line.
// Without opts.zip (Kopyala, Paylaş) a quote with pictures gets one line `[<n> görsel]` and no file names.
// A quote without pictures gives the same bytes in both modes.
export function toMarkdown(quotes, opts = {}) {
  const zip = opts.zip;
  const blocks = [];
  for (const book of groupBooks(quotes)) {
    const s = zip && zip.covers && zip.covers.get(bookKey(book.quotes[0]));
    if (s) blocks.push(`![kapak](kapak/${s}.jpg)`);
    for (const q of book.quotes) blocks.push(block(q, zip));
  }
  return blocks.length ? blocks.join('\n\n') + '\n' : '';
}

// 13.4: the JSON array is date ascending, then id ascending.
// R33: version 2, with the book entries of the quotes in scope (a book without an entry is written as reading).
export function toJson(quotes, books = []) {
  const list = [...quotes].sort(compareByDateId);
  return serializeStore(list, reconcileBooks(list, books, isRealDate));
}

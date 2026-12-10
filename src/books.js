// R20 book identity and the R8 / 13.4 ordering.
import { key } from './search.js';
import { cleanPublisher } from './isbn.js';

// The alphabet of R8, in its order.
const ALPHA = 'a b c ç d e f g ğ h ı i j k l m n o ö p q r s ş t u ü v w x y z'.split(' ');
const RANK = new Map();
RANK.set(' ', 0);
'0123456789'.split('').forEach((c, i) => RANK.set(c, 1 + i));
ALPHA.forEach((c, i) => RANK.set(c, 11 + i));

function rank(ch) {
  return RANK.has(ch) ? RANK.get(ch) : 1000 + ch.codePointAt(0);
}

// Character by character; a shorter string that is a prefix of a longer one sorts first.
export function compareKeys(a, b) {
  const x = [...a];
  const y = [...b];
  const n = Math.min(x.length, y.length);
  for (let i = 0; i < n; i++) {
    const d = rank(x[i]) - rank(y[i]);
    if (d !== 0) return d < 0 ? -1 : 1;
  }
  return x.length === y.length ? 0 : x.length < y.length ? -1 : 1;
}

export function bookKey(q) {
  const s = (v) => (typeof v === 'string' ? v : '');
  return key(s(q.title)) + '\u0000' + key(s(q.author));
}

// ISBN item 2, R83 v2: onto `e` (an entry that has a valid isbn), `isbnFrom` only as 'ol' and `yayinevi`
// (normalised, non-empty) only with isbnFrom 'ol', both from `src`. Keys are written only when present.
export function carryMeta(e, src) {
  if (!src || src.isbnFrom !== 'ol') return e;
  e.isbnFrom = 'ol';
  const y = cleanPublisher(src.yayinevi);
  if (y) e.yayinevi = y;
  return e;
}

// R26 / A4 / A8: the book entries that match `quotes`. Entries keep their order and the first entry of a key
// wins; an entry whose book has no quote is dropped; a book without an entry is added as reading, opened on the
// earliest real date of its quotes ("" if none). Pure: inputs are not changed. ISBN R65: an entry keeps a
// 13-digit string `isbn`; the key is written only when present. Item 2 R83 v2: with it, its meta (carryMeta).
export function reconcileBooks(quotes, books, isRealDate) {
  const earliest = new Map();
  for (const q of quotes) {
    const k = bookKey(q);
    const d = isRealDate(q.date) ? q.date : '';
    if (!earliest.has(k)) earliest.set(k, d);
    else if (d && (!earliest.get(k) || d < earliest.get(k))) earliest.set(k, d);
  }
  const out = [];
  const seen = new Set();
  for (const b of books ?? []) {
    if (seen.has(b.key) || !earliest.has(b.key)) continue;
    seen.add(b.key);
    const e = { key: b.key, status: b.status, opened: b.opened || earliest.get(b.key), closed: b.closed };
    if (typeof b.isbn === 'string' && /^\d{13}$/.test(b.isbn)) {
      e.isbn = b.isbn; // ISBN R65: only when present
      carryMeta(e, b); // item 2 R83 v2
    }
    out.push(e);
  }
  for (const [k, d] of earliest) {
    if (!seen.has(k)) out.push({ key: k, status: 'reading', opened: d, closed: '' });
  }
  return out;
}

export function doneKeys(books) {
  return new Set((books ?? []).filter((b) => b.status === 'done').map((b) => b.key));
}

// R30: quotes of done books are left out.
export function openQuotes(quotes, books) {
  const done = doneKeys(books);
  return quotes.filter((q) => !done.has(bookKey(q)));
}

export function compareByDateId(a, b) {
  if (a.date !== b.date) return a.date < b.date ? -1 : 1;
  return a.id === b.id ? 0 : a.id < b.id ? -1 : 1;
}

// Groups quotes into books, books sorted by key(title) then key(author), quotes by date then id.
// Each book: { title, author, label, quotes }. label is "Başlık (Yazar)" when the same title
// appears under more than one author.
export function groupBooks(quotes) {
  const map = new Map();
  for (const q of quotes) {
    const k = bookKey(q);
    if (!map.has(k)) map.set(k, { title: q.title, author: q.author ?? '', quotes: [] });
    map.get(k).quotes.push(q);
  }
  const books = [...map.values()];
  for (const b of books) b.quotes.sort(compareByDateId);
  books.sort(
    (a, b) => compareKeys(key(a.title), key(b.title)) || compareKeys(key(a.author), key(b.author)),
  );
  const perTitle = new Map();
  for (const b of books) perTitle.set(key(b.title), (perTitle.get(key(b.title)) ?? 0) + 1);
  for (const b of books) {
    b.label = perTitle.get(key(b.title)) > 1 && b.author ? `${b.title} (${b.author})` : b.title;
  }
  return books;
}

// R20 book identity and the R8 / 13.4 ordering.
import { key } from './search.js';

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
  return key(q.title) + '\u0000' + key(q.author ?? '');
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

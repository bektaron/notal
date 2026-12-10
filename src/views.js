// v2 screens as pure functions (docs/design-v2.md): R28 reading-book chips and prefill, R31 done books,
// R32 list views. Inputs are quotes (R1) and book entries (R26 / A4); nothing here reads storage.
import { bookKey, compareKeys, compareByDateId, groupBooks } from './books.js';
import { fold, key } from './search.js';
import { isRealDate } from './format.js';

export const MONTHS = ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık'];

// When a quote was last saved: its edit time, else the creation time in its id, else its date.
export function savedAt(q) {
  if (q.edited) return q.edited;
  const m = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z/.exec(q.id ?? '');
  if (m) return `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}Z`;
  return (q.date ?? '') + 'T00:00:00Z';
}

const newestFirst = (a, b) => {
  const x = savedAt(a);
  const y = savedAt(b);
  if (x !== y) return x < y ? 1 : -1;
  return a.id === b.id ? 0 : a.id < b.id ? 1 : -1;
};

// A4: per book key, the title and author of its most recently saved quote, its count and its newest save.
// ISBN item 2: with the entry's isbn, isbnFrom and yayinevi when present.
export function bookInfo(quotes, books) {
  const status = new Map((books ?? []).map((b) => [b.key, b]));
  const info = new Map();
  for (const q of [...quotes].sort(newestFirst)) {
    const k = bookKey(q);
    if (!info.has(k)) {
      const b = status.get(k);
      info.set(k, { key: k, title: q.title, author: q.author ?? '', count: 0, last: savedAt(q),
        status: b ? b.status : 'reading', opened: b ? b.opened : '', closed: b ? b.closed : '' });
      // ISBN item 2, R80 v2: the card line's three fields, copied only when present
      for (const f of ['isbn', 'isbnFrom', 'yayinevi']) if (b && b[f] !== undefined) info.get(k)[f] = b[f];
    }
    info.get(k).count++;
  }
  return info;
}

// R20 label: "Başlık (Yazar)" when another book in the same set has the same title key.
function label(list) {
  const per = new Map();
  for (const b of list) per.set(key(b.title), (per.get(key(b.title)) ?? 0) + 1);
  return list.map((b) => ({ ...b, label: per.get(key(b.title)) > 1 && b.author ? `${b.title} (${b.author})` : b.title }));
}

// R28 / A10: reading books with at least one quote, most recently saved first, at most `max`.
export function readingChips(quotes, books, max = 4) {
  const list = [...bookInfo(quotes, books).values()].filter((b) => b.status === 'reading');
  list.sort((a, b) => (a.last === b.last ? 0 : a.last < b.last ? 1 : -1));
  return label(list.slice(0, max));
}

// R28: the book a new form starts with: the book of the most recently saved quote, if it is still reading.
export function currentBook(quotes, books) {
  if (!quotes.length) return null;
  const q = [...quotes].sort(newestFirst)[0];
  const b = bookInfo(quotes, books).get(bookKey(q));
  return b && b.status === 'reading' ? { title: b.title, author: b.author } : null;
}

// R31: done books, most recently closed first.
export function doneBooks(quotes, books) {
  const list = [...bookInfo(quotes, books).values()].filter((b) => b.status === 'done');
  list.sort((a, b) => (a.closed === b.closed ? compareKeys(key(a.title), key(b.title)) : a.closed < b.closed ? 1 : -1));
  return label(list);
}

export function niceDate(s) {
  if (!isRealDate(s)) return typeof s === 'string' ? s : '';
  const [y, m, d] = s.split('-').map(Number);
  return `${d} ${MONTHS[m - 1]} ${y}`;
}

// R32 Notlar: newest first (date, then id, descending).
export function byNewest(list) {
  return [...list].sort((a, b) => -compareByDateId(a, b));
}

// R32 Kitap: groups in R8 order, quotes ascending; title and author from the newest quote (A4).
export function groupByBook(list, books) {
  const info = bookInfo(list, books);
  return groupBooks(list).map((g) => {
    const k = bookKey(g.quotes[0]);
    const i = info.get(k);
    return { key: k, title: i.title, author: i.author, label: g.label, quotes: g.quotes };
  });
}

// R32 Tarih / A11: months then days, newest first; quotes newest first; no real date → "Tarihsiz", last.
export function groupByDate(list) {
  const dated = byNewest(list.filter((q) => isRealDate(q.date)));
  const months = [];
  for (const q of dated) {
    const [y, m, d] = q.date.split('-').map(Number);
    const mk = `${MONTHS[m - 1]} ${y}`;
    let month = months[months.length - 1];
    if (!month || month.label !== mk) months.push((month = { label: mk, days: [] }));
    const dk = `${d} ${MONTHS[m - 1]}`;
    let day = month.days[month.days.length - 1];
    if (!day || day.label !== dk) month.days.push((day = { label: dk, quotes: [] }));
    day.quotes.push(q);
  }
  const undated = byNewest(list.filter((q) => !isRealDate(q.date)));
  if (undated.length) months.push({ label: 'Tarihsiz', days: [{ label: '', quotes: undated }] });
  return months;
}

// R32 Etiket / A11: a group per tag (fold-dedup), R8 order; header in the case of the tag's newest use;
// a quote with two tags is in both; "Etiketsiz" last. Quotes newest first.
export function groupByTag(list) {
  const groups = new Map();
  const none = [];
  for (const q of [...list].sort(newestFirst)) {
    const seen = new Set();
    for (const t of q.tags ?? []) {
      const k = fold(t);
      if (!k || seen.has(k)) continue;
      seen.add(k);
      if (!groups.has(k)) groups.set(k, { label: t, quotes: [] });
      groups.get(k).quotes.push(q);
    }
    if (!seen.size) none.push(q);
  }
  const out = [...groups.values()].sort((a, b) => compareKeys(key(a.label), key(b.label)));
  for (const g of out) g.quotes = byNewest(g.quotes);
  if (none.length) out.push({ label: 'Etiketsiz', quotes: byNewest(none) });
  return out;
}

// Each quote once, in the order the view shows them (R32: export takes what the view lists).
export function flatten(view, list, books) {
  if (view === 'kitap') return groupByBook(list, books).flatMap((g) => g.quotes);
  if (view === 'tarih') return groupByDate(list).flatMap((m) => m.days.flatMap((d) => d.quotes));
  if (view === 'etiket') {
    const seen = new Set();
    return groupByTag(list).flatMap((g) => g.quotes).filter((q) => !seen.has(q.id) && seen.add(q.id));
  }
  return byNewest(list);
}

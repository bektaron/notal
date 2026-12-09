// R43 slug of a book title for zip file names (design-pictures slice 4, B9). Pure; no locale calls.
import { key } from './search.js';

const MAP = { 'ş': 's', 'ğ': 'g', 'ü': 'u', 'ö': 'o', 'ç': 'c', 'â': 'a', 'î': 'i', 'û': 'u' };
export const SLUG_MAX = 40;

// key(title) (R20), Turkish letters to ASCII, every run outside a–z0–9 → one "-", cut to 40, then the
// leading and trailing "-" removed (B9: cut first, then trim); empty → "kitap".
export function slug(title) {
  const s = key(typeof title === 'string' ? title : '')
    .replace(/[şğüöçâîû]/g, (c) => MAP[c])
    .replace(/[^a-z0-9]+/g, '-')
    .slice(0, SLUG_MAX)
    .replace(/^-+|-+$/g, '');
  return s || 'kitap';
}

// R43 / B9: titles of the scope's books in R8 book order → one slug each, unique in the scope.
// The first book with a slug keeps it; a later one gets "-2", "-3"… raised until the result is neither
// another book's own slug nor one already given.
export function uniqueSlugs(titles) {
  const base = titles.map(slug);
  const own = new Set(base);
  const used = new Set();
  return base.map((b) => {
    let s = b;
    if (used.has(s)) {
      let n = 2;
      while (own.has(`${b}-${n}`) || used.has(`${b}-${n}`)) n++;
      s = `${b}-${n}`;
    }
    used.add(s);
    return s;
  });
}

// R16 suggestions; "used" and "distinct" as fixed by 13.4.
import { fold, key } from './search.js';

function usedAt(q) {
  return q.edited ? q.edited : q.date;
}

// Newest use first; ties broken by id descending.
function byRecent(a, b) {
  const x = usedAt(a);
  const y = usedAt(b);
  if (x !== y) return x < y ? 1 : -1;
  return a.id === b.id ? 0 : a.id < b.id ? 1 : -1;
}

// field: 'title' or 'author'. Up to 5 distinct values (by R20 key), most recent spelling shown.
export function suggest(quotes, field, typed) {
  const t = fold(typed);
  if (!t) return [];
  const seen = new Set();
  const out = [];
  for (const q of [...quotes].sort(byRecent)) {
    const v = q[field] ?? '';
    if (!v || !fold(v).startsWith(t)) continue;
    const k = key(v);
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(v);
    if (out.length === 5) break;
  }
  return out;
}

// Picking a title fills its most recent author.
export function authorForTitle(quotes, title) {
  const k = key(title);
  const q = [...quotes].sort(byRecent).find((x) => key(x.title) === k);
  return q ? q.author ?? '' : '';
}

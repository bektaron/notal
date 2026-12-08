// R6 fold, R20 key, search with two passes. No locale calls.
const MAP = { 'İ': 'i', 'I': 'ı' };

export function fold(s) {
  return String(s ?? '').replace(/[İI]/g, (c) => MAP[c]).toLowerCase();
}

// R20: fold, then every dotless i becomes i.
export function key(s) {
  return fold(s).replace(/ı/g, 'i');
}

function words(query) {
  return fold(query).split(/\s+/).filter(Boolean);
}

function haystack(q) {
  return [q.title, q.author, q.quote, q.note, ...(Array.isArray(q.tags) ? q.tags : [])];
}

function matches(q, ws, f) {
  const hs = haystack(q).map(f);
  return ws.every((w) => hs.some((h) => h.includes(w)));
}

export function hasTag(q, tag) {
  const t = fold(tag);
  return (Array.isArray(q.tags) ? q.tags : []).some((x) => fold(x) === t);
}

// Returns { quotes, similar }. Pass 2 runs only when pass 1 finds nothing.
// The tag filter (if any) is ANDed with the words in both passes.
export function searchQuotes(quotes, query = '', tag = '') {
  const pool = tag ? quotes.filter((q) => hasTag(q, tag)) : quotes;
  const ws = words(query);
  if (ws.length === 0) return { quotes: pool, similar: false };
  const p1 = pool.filter((q) => matches(q, ws, fold));
  if (p1.length > 0) return { quotes: p1, similar: false };
  const ws2 = ws.map((w) => w.replace(/ı/g, 'i'));
  const p2 = pool.filter((q) => matches(q, ws2, key));
  return { quotes: p2, similar: p2.length > 0 };
}

import { fold } from './search.js';

// R7: split on comma or whitespace, strip '#', drop duplicates by fold, keep typed case.
export function parseTags(input) {
  const out = [];
  const seen = new Set();
  for (const raw of String(input ?? '').split(/[,\s]+/)) {
    const t = raw.replace(/^#+/, '');
    if (!t) continue;
    const k = fold(t);
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(t);
  }
  return out;
}

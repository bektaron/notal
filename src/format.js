// R1 data contract, R5 validation, store parsing (R23, 13.1, 13.5).
export const KEYS = ['id', 'title', 'author', 'page', 'quote', 'note', 'tags', 'date', 'edited'];

export function cleanText(s) {
  return String(s ?? '').replace(/\r\n?/g, '\n').trim();
}

export function isRealDate(s) {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const [y, m, d] = s.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1, d));
  return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d;
}

// R5. Returns { ok:true, fields } or { ok:false, errors:[Turkish messages] }. Nothing repaired by guess.
export function validateInput(input) {
  const fields = {
    title: cleanText(input.title),
    author: cleanText(input.author),
    page: cleanText(input.page),
    quote: cleanText(input.quote),
    note: cleanText(input.note),
    tags: Array.isArray(input.tags) ? input.tags.map(String) : [],
    date: typeof input.date === 'string' ? input.date.trim() : '',
  };
  const errors = [];
  if (!fields.title) errors.push('Kitap adı gerekli.');
  if (!fields.quote && !fields.note) errors.push('Alıntı veya not gerekli.');
  if (!isRealDate(fields.date)) errors.push('Tarih geçerli değil.');
  return errors.length ? { ok: false, errors } : { ok: true, fields };
}

// R1 key order; unknown keys of `extra` follow `edited` in their original order.
export function makeQuote(fields, id, edited = '', extra = {}) {
  const base = {
    id,
    title: fields.title,
    author: fields.author,
    page: fields.page,
    quote: fields.quote,
    note: fields.note,
    tags: fields.tags,
    date: fields.date,
    edited,
  };
  for (const k of Object.keys(extra)) if (!KEYS.includes(k)) base[k] = extra[k];
  return base;
}

export function serializeStore(quotes) {
  return JSON.stringify({ version: 1, quotes }, null, 2) + '\n';
}

function validElement(q) {
  return (
    q !== null && typeof q === 'object' && !Array.isArray(q) &&
    typeof q.id === 'string' && typeof q.title === 'string' &&
    typeof q.quote === 'string' && typeof q.note === 'string' && Array.isArray(q.tags)
  );
}

// text: the raw stored value or null. Status:
//   ok      quotes = readable elements, skipped = count of unreadable ones (kept in `all`)
//   newer   version above 1: never written (13.1)
//   corrupt not JSON, no quotes array, or version missing/0/non-integer/string (13.1)
export function parseStore(text) {
  if (text === null || text === undefined) return { status: 'ok', quotes: [], all: [], skipped: 0 };
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    return { status: 'corrupt', quotes: [], all: [], skipped: 0 };
  }
  if (data === null || typeof data !== 'object' || !Array.isArray(data.quotes)) {
    return { status: 'corrupt', quotes: [], all: [], skipped: 0 };
  }
  const v = data.version;
  if (typeof v !== 'number' || !Number.isInteger(v) || v < 1) {
    return { status: 'corrupt', quotes: [], all: [], skipped: 0 };
  }
  if (v > 1) return { status: 'newer', quotes: [], all: data.quotes, skipped: 0 };
  const quotes = data.quotes.filter(validElement);
  return { status: 'ok', quotes, all: data.quotes, skipped: data.quotes.length - quotes.length };
}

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

// R34 / R35: a quote carries at most MAX_PICS picture ids in its optional key `pics`.
export const MAX_PICS = 4;

export function isPicList(v) {
  return Array.isArray(v) && v.every((x) => typeof x === 'string');
}

// B2: strings only, duplicates removed keeping the first, at most MAX_PICS.
export function cleanPics(v) {
  const out = [];
  if (!Array.isArray(v)) return out;
  for (const x of v) if (typeof x === 'string' && x && !out.includes(x)) out.push(x);
  return out.slice(0, MAX_PICS);
}

// R35: the pictures a quote shows; a malformed `pics` shows none (and is kept in the store).
export function picIds(q) {
  return q && isPicList(q.pics) ? cleanPics(q.pics) : [];
}

// R34 limit helper: the list with `id` added, or null when it is full or already holds `id`.
export function addPic(list, id) {
  if (typeof id !== 'string' || !id || list.length >= MAX_PICS || list.includes(id)) return null;
  return [...list, id];
}

// R5 (R34: a picture counts as content). Returns { ok:true, fields } or { ok:false, errors:[Turkish messages] }. Nothing repaired by guess.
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
  // B2: `pics` is taken only when the caller sends it; without it the stored value stays as it is.
  if (input.pics !== undefined) fields.pics = cleanPics(input.pics);
  const errors = [];
  if (!fields.title) errors.push('Kitap adı gerekli.');
  if (!fields.quote && !fields.note && !(fields.pics && fields.pics.length)) errors.push('Alıntı, not veya görsel gerekli.');
  if (!isRealDate(fields.date)) errors.push('Tarih geçerli değil.');
  return errors.length ? { ok: false, errors } : { ok: true, fields };
}

// R1 key order; unknown keys of `extra` follow `edited` in their original order.
// R35 / B2: when `fields` carries `pics`, it wins over the one of `extra`: a non-empty array is written
// right after `edited`, an empty array leaves the key out. Without `fields.pics`, `extra`'s value is kept as is.
export function makeQuote(fields, id, edited = '', extra = {}) {
  const own = fields.pics !== undefined;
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
  if (own && Array.isArray(fields.pics) && fields.pics.length) base.pics = [...fields.pics];
  for (const k of Object.keys(extra)) if (!KEYS.includes(k) && !(own && k === 'pics')) base[k] = extra[k];
  return base;
}

// R26 / A1: version 2 carries the books (status only, A4) and keeps unknown top-level keys after them.
export const STORE_VERSION = 2;
export const BOOK_KEYS = ['key', 'status', 'opened', 'closed'];
const TOP_KEYS = ['version', 'quotes', 'books'];

export function serializeStore(quotes, books = [], top = {}) {
  const data = { version: STORE_VERSION, quotes, books };
  for (const k of Object.keys(top)) if (!TOP_KEYS.includes(k)) data[k] = top[k];
  return JSON.stringify(data, null, 2) + '\n';
}

export function validBook(b) {
  return (
    b !== null && typeof b === 'object' && !Array.isArray(b) && typeof b.key === 'string' &&
    (b.status === 'reading' || b.status === 'done') && typeof b.opened === 'string' && typeof b.closed === 'string'
  );
}

export function validElement(q) {
  return (
    q !== null && typeof q === 'object' && !Array.isArray(q) &&
    typeof q.id === 'string' && typeof q.title === 'string' &&
    typeof q.quote === 'string' && typeof q.note === 'string' && Array.isArray(q.tags)
  );
}

// text: the raw stored value or null. Status:
//   ok      quotes = readable elements, skipped = count of unreadable ones (kept in `all`)
//   newer   version above 2: never written (13.1, R26)
//   corrupt not JSON, no quotes array, or version missing/0/non-integer/string (13.1)
// books: the readable book entries of a version 2 value, or null for version 1 (derived by the store, R26).
// top: the whole parsed object, so unknown top-level keys survive a write (A1).
export function parseStore(text) {
  if (text === null || text === undefined) return { status: 'ok', quotes: [], all: [], skipped: 0, books: [], top: {} };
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
  if (v > STORE_VERSION) return { status: 'newer', quotes: [], all: data.quotes, skipped: 0 };
  const quotes = data.quotes.filter(validElement);
  const books = v === 1 ? null : Array.isArray(data.books) ? data.books.filter(validBook) : [];
  return { status: 'ok', quotes, all: data.quotes, skipped: data.quotes.length - quotes.length, books, top: data };
}

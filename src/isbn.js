// docs/design-isbn.md slice 1: R60 ISBN entry, R61 the Open Library lookup, R62 filling, R64 the form value.
// The only network code of the app; it runs only when Bul is tapped (R61) and sends the ISBN only.

export const ISBN_MSG = {
  invalid: 'ISBN geçersiz',
  notfound: 'Bulunamadı, elle gir',
  offline: 'Bağlantı yok',
  found: 'Bulundu — harfleri kontrol et',
};

const OL = 'https://openlibrary.org';
const AUTHOR_KEY = /^\/authors\/OL\d+A$/;
export const TIMEOUT_MS = 8000;

// R60: spaces and hyphens are removed (a typed `x` counts as `X`).
export function cleanIsbn(s) {
  return String(s ?? '').replace(/[\s-]/g, '').toUpperCase();
}

function check13(d12) {
  let sum = 0;
  for (let i = 0; i < 12; i++) sum += Number(d12[i]) * (i % 2 ? 3 : 1);
  return String((10 - (sum % 10)) % 10);
}

function valid10(s) {
  if (!/^\d{9}[\dX]$/.test(s)) return false;
  let sum = 0;
  for (let i = 0; i < 10; i++) sum += (s[i] === 'X' ? 10 : Number(s[i])) * (10 - i);
  return sum % 11 === 0;
}

// R60: the 13 digits of a valid ISBN-10 (prefix 978) or ISBN-13 (978 / 979), else null.
export function toIsbn13(s) {
  const c = cleanIsbn(s);
  if (c.length === 10) {
    if (!valid10(c)) return null;
    const d12 = '978' + c.slice(0, 9);
    return d12 + check13(d12);
  }
  if (/^97[89]\d{10}$/.test(c) && check13(c.slice(0, 12)) === c[12]) return c;
  return null;
}

// R64: the form's value for the store: '' (empty field, removes the ISBN), 13 digits, or null (invalid).
export function isbnFromField(s) {
  return cleanIsbn(s) === '' ? '' : toIsbn13(s);
}

// R61: the edition JSON gives the title and the first author key; a key of any other shape is not followed.
export function parseEdition(data) {
  const o = data !== null && typeof data === 'object' ? data : {};
  const title = typeof o.title === 'string' ? o.title.trim() : '';
  const a = Array.isArray(o.authors) ? o.authors[0] : null;
  const k = a && typeof a.key === 'string' ? a.key : '';
  return { title, authorKey: AUTHOR_KEY.test(k) ? k : '' };
}

// ISBN item 2, R83 v2: the one normaliser of the phone's publisher (lookup and import). Control characters
// and whitespace runs become one space; bidi controls U+202A–202E and U+2066–2069 and lone surrogates are
// removed; trimmed; at most 100 code points. A value that is not a string gives ''.
export const PUBLISHER_MAX = 100;
export function cleanPublisher(v) {
  if (typeof v !== 'string') return '';
  const s = v
    .replace(/[‪-‮⁦-⁩]/g, '')
    .replace(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g, '')
    .replace(/[\u0000-\u001F\u007F-\u009F\s]+/g, ' ')
    .trim();
  return [...s].slice(0, PUBLISHER_MAX).join('').trimEnd();
}

// ISBN item 2, R83 v2 (F5): the edition's first publisher, normalised; '' when there is none.
// parseEdition stays as it is.
export function parsePublisher(data) {
  const p = data !== null && typeof data === 'object' && Array.isArray(data.publishers) ? data.publishers[0] : '';
  return cleanPublisher(p);
}

export function parseAuthor(data) {
  return data !== null && typeof data === 'object' && typeof data.name === 'string' ? data.name.trim() : '';
}

// One GET with the R61 options and its own 8 s timeout (the body is read inside it).
// Returns { status: 'ok', data } | { status: 'notfound' } | { status: 'offline' }.
async function getJson(fetchFn, url, ms) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), ms);
  try {
    const res = await fetchFn(url, { signal: ctl.signal, referrerPolicy: 'no-referrer', credentials: 'omit' });
    if (res.status === 404) return { status: 'notfound' };
    if (!res.ok) return { status: 'offline' };
    return { status: 'ok', data: await res.json() };
  } catch {
    return { status: 'offline' };
  } finally {
    clearTimeout(t);
  }
}

// R61: `isbn` is 13 digits from toIsbn13; `fetch` is passed in (tests give a fake, no network).
// A failed author request keeps the found title with an empty author (R62: a missing author fills nothing).
export async function lookupIsbn(isbn, { fetch: fetchFn, timeout = TIMEOUT_MS } = {}) {
  const ed = await getJson(fetchFn, `${OL}/isbn/${isbn}.json`, timeout);
  if (ed.status !== 'ok') return { status: ed.status, title: '', author: '' };
  const { title, authorKey } = parseEdition(ed.data);
  let author = '';
  if (authorKey) {
    const au = await getJson(fetchFn, `${OL}${authorKey}.json`, timeout);
    if (au.status === 'ok') author = parseAuthor(au.data);
  }
  if (!title && !author) return { status: 'notfound', title: '', author: '' }; // review: nothing to fill
  const publisher = parsePublisher(ed.data); // item 2 R83 v2: added only when non-empty
  return publisher ? { status: 'found', title, author, publisher } : { status: 'found', title, author };
}

// R64 (review): what Kaydet / Güncelle passes as opts.isbn, by the field's R63 source. 'own' → the field
// ('' removes); 'quote' → the field when it is not empty (the rename carry), else no change; 'entry' → no
// change, so a stale form never undoes an ISBN written meanwhile (an import). undefined = no change; null = invalid.
export function isbnForSave(value, src) {
  if (src === 'own') return isbnFromField(value);
  if (src === 'quote' && cleanIsbn(value) !== '') return isbnFromField(value);
  return undefined;
}

// R61: a newer Bul, a change of the ISBN field or a screen change makes every earlier answer stale.
export function createRequests() {
  let n = 0;
  return { start: () => ++n, cancel: () => { n++; }, live: (id) => id === n };
}

// R62: each empty one of Kitap and Yazar takes the found value; a found value that is empty fills nothing.
// chip: true when at least one of them was not empty.
export function fillPlan(form, found) {
  const empty = (v) => String(v ?? '').trim() === '';
  return {
    title: empty(form.title) && found.title ? found.title : form.title,
    author: empty(form.author) && found.author ? found.author : form.author,
    chip: !empty(form.title) || !empty(form.author),
  };
}

// R63 (v3): the ISBN field after the form's book key changed. The field remembers its source: 'entry' (copied
// from a book entry) or 'own' (typed by him or used by Bul). entry: the new key's book entry, or undefined.
// An entry with an isbn wins; otherwise an 'entry' value is emptied and an 'own' value stays.
// R63 v4 editing case: src 'quote' is an entry value from the edited quote's own book (ownBook: the new key is
// that book's key). While editing it stays on a key with no entry and is emptied on an entry without isbn.
// Returns { isbn, src }.
export function nextIsbn(current, src, entry, { editing = false, ownBook = false } = {}) {
  if (entry && entry.isbn) return { isbn: entry.isbn, src: editing && ownBook ? 'quote' : 'entry' };
  if (src === 'own') return { isbn: current, src: 'own' };
  if (editing && src === 'quote' && !entry) return { isbn: current, src: 'quote' };
  return { isbn: '', src: 'entry' };
}

export function chipText(found) {
  return `Kullan: ${found.title}${found.author ? ' — ' + found.author : ''}`;
}

// ISBN item 2, R82 v2: the meta of a book entry, as the form snapshots it (f.isbnMeta) when the field takes
// a value from that entry: { isbn, isbnFrom, yayinevi }; isbn is the value taken (case (b) compares it).
// null for an entry without isbn.
export function metaOf(entry) {
  if (!entry || !entry.isbn) return null;
  const ol = entry.isbnFrom === 'ol';
  return { isbn: entry.isbn, isbnFrom: ol ? 'ol' : '', yayinevi: ol ? cleanPublisher(entry.yayinevi) : '' };
}

// ISBN item 2, R82 v2: what Kaydet / Güncelle passes to the store, { isbn, from, yayinevi }.
// isbn: isbnForSave's answer (undefined = not written, '' = removed, else 13 digits; null is handled before).
// field: the field's value; found: f.found ({ isbn, publisher }) or null; snap: f.isbnMeta (metaOf) or null.
// (a) the ISBN equals the found one → from 'ol' and its publisher; (b) else it equals the ISBN the field took
// from an entry → that entry's meta; (c) else no meta (from '' removes it); (d) removed → the store removes
// all three. Nothing written: only in case (a) the meta alone goes to the current key's entry.
export function saveOpts(isbn, field, found, snap) {
  if (isbn === '') return { isbn: '' };
  const v = isbn === undefined ? toIsbn13(field) : isbn;
  if (v && found && found.isbn === v) {
    return found.publisher ? { isbn, from: 'ol', yayinevi: found.publisher } : { isbn, from: 'ol' };
  }
  if (isbn === undefined) return { isbn: undefined };
  if (snap && snap.isbn === v) {
    if (snap.isbnFrom !== 'ol') return { isbn, from: '' };
    return snap.yayinevi ? { isbn, from: 'ol', yayinevi: snap.yayinevi } : { isbn, from: 'ol' };
  }
  return { isbn, from: '' };
}

// ISBN item 2, R81 v2: the card line of a book entry, or null for a book without isbn.
// text: `ISBN <13>`, then ` · <yayinevi>` only with isbnFrom 'ol'; mark: true when ` · Open Library ✓`
// follows (the ✓ carries MARK_TITLE).
export const MARK_TITLE = "Open Library'de bulundu";
export const MARK_TEXT = 'Open Library ✓';
export function isbnLine(entry) {
  if (!entry || typeof entry.isbn !== 'string' || !/^\d{13}$/.test(entry.isbn)) return null;
  const ol = entry.isbnFrom === 'ol';
  const pub = ol ? cleanPublisher(entry.yayinevi) : '';
  return { text: `ISBN ${entry.isbn}` + (pub ? ` · ${pub}` : ''), mark: ol };
}

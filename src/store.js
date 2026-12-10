// Local store over a storage object (localStorage on the phone, a fake in tests).
// R22 edits, R23 failures, 13.1 versions, 13.5 unreadable elements and a gone edited id.
// v2 (docs/design-v2.md): R26 books with a status, R27 status changes, R33 / A9 import, A1 books survive writes.
// Every write first re-reads the store and applies its change to what it read (two tabs).
import { parseStore, makeQuote, serializeStore, isRealDate, validElement, isPicList } from './format.js';
import { makeId } from './ids.js';
import { bookKey, reconcileBooks, carryMeta } from './books.js';
import { isbnFromField, toIsbn13, cleanPublisher } from './isbn.js';

export const STORE_KEY = 'kitap-alintilari.v1';
export const BACKUP_KEY = 'kitap-alintilari.v1.yedek-surum1';

const FIELDS = ['title', 'author', 'page', 'quote', 'note', 'date'];

// B2: `pics` is compared only when the form sends it; a missing key equals []; a malformed stored value
// equals nothing, so a picture change over it is written.
function samePics(a, b) {
  const x = a === undefined ? [] : a;
  const y = b === undefined ? [] : b;
  return Array.isArray(x) && Array.isArray(y) && x.length === y.length && x.every((v, i) => v === y[i]);
}

export function sameFields(q, f) {
  return FIELDS.every((k) => q[k] === f[k]) && JSON.stringify(q.tags) === JSON.stringify(f.tags) &&
    (f.pics === undefined || samePics(q.pics, f.pics));
}

// B8: on the first start of a shell version, before any write, the store text is copied once to
// `<STORE_KEY>.yedek-s<version>`. Returns 'written' | 'present' | 'empty' | 'error'; never throws.
export function backupOnce(storage, version) {
  const k = `${STORE_KEY}.yedek-s${version}`;
  try {
    if (storage.getItem(k) !== null) return 'present';
    const text = storage.getItem(STORE_KEY);
    if (text === null) return 'empty';
    storage.setItem(k, text);
    return 'written';
  } catch {
    return 'error';
  }
}

function isoNow(clock) {
  return clock().toISOString().replace(/\.\d{3}Z$/, 'Z');
}

const readable = (list) => list.filter(validElement);
const fit = (list, books) => reconcileBooks(readable(list), books, isRealDate);

// ISBN R64: the ISBN travels beside the fields, never on a quote. undefined = not given (no change);
// '' removes it; else the 13 digits of toIsbn13. Returns undefined, '', a 13-digit string, or null (invalid).
function givenIsbn(opts) {
  if (!opts || opts.isbn === undefined) return undefined;
  return isbnFromField(opts.isbn);
}
// Item 2 R82 v2: the meta beside the ISBN. undefined = not given (no change); else { from: 'ol' | '',
// yayinevi } where from '' removes isbnFrom and yayinevi. Removing the ISBN (case (d)) removes the meta too.
function givenMeta(opts, isbn) {
  if (isbn === '') return { from: '', yayinevi: '' };
  if (!opts || opts.from === undefined) return undefined;
  const from = opts.from === 'ol' ? 'ol' : '';
  return { from, yayinevi: from ? cleanPublisher(opts.yayinevi) : '' };
}
// ISBN R64 / item 2 R82 v2: sets the three on entry b. A new ISBN without given meta drops the old meta (it
// belonged to the other ISBN). Meta is set only on an entry that has an isbn (R83: only together with it).
function setIsbn(b, isbn, meta) {
  if (isbn !== undefined) {
    if (isbn) {
      if (b.isbn !== isbn && meta === undefined) { delete b.isbnFrom; delete b.yayinevi; }
      b.isbn = isbn;
    } else {
      delete b.isbn; delete b.isbnFrom; delete b.yayinevi;
    }
  }
  if (meta === undefined || !b.isbn) return;
  if (meta.from === 'ol') {
    b.isbnFrom = 'ol';
    if (meta.yayinevi) b.yayinevi = meta.yayinevi;
    else delete b.yayinevi;
  } else {
    delete b.isbnFrom; delete b.yayinevi;
  }
}
// ISBN R64 / item 2 R82 v2: setting `isbn` and `meta` would change the entry of key `k` (isbn, isbnFrom or
// yayinevi; an entry that is not there has none).
const ISBN_KEYS = ['isbn', 'isbnFrom', 'yayinevi'];
function isbnChanged(books, k, isbn, meta) {
  if (isbn === undefined && meta === undefined) return false;
  const b = books.find((x) => x.key === k) ?? {};
  const c = {};
  for (const f of ISBN_KEYS) if (b[f] !== undefined) c[f] = b[f];
  setIsbn(c, isbn, meta);
  return ISBN_KEYS.some((f) => (b[f] ?? '') !== (c[f] ?? ''));
}

// R27: a new book starts reading; a done book is reopened. Returns true when it reopened.
// ISBN R64: `isbn` (see givenIsbn) is set on a new and on an existing entry; item 2: with `meta` (givenMeta).
function touchBook(books, q, isbn, meta) {
  const k = bookKey(q);
  const b = books.find((x) => x.key === k);
  if (!b) {
    const e = { key: k, status: 'reading', opened: isRealDate(q.date) ? q.date : '', closed: '' };
    setIsbn(e, isbn, meta);
    books.push(e);
    return false;
  }
  setIsbn(b, isbn, meta);
  if (b.status === 'done') {
    b.status = 'reading';
    b.closed = '';
    return true;
  }
  return false;
}

export function createStore(storage, { clock = () => new Date(), random } = {}) {
  const memory = { list: [], books: [], top: {} }; // held only in memory while the store cannot be written

  function read() {
    let text;
    try {
      text = storage.getItem(STORE_KEY);
    } catch {
      return { access: false, p: null, text: null };
    }
    return { access: true, p: parseStore(text), text };
  }

  // status: ok | newer | corrupt | memory (storage unreachable). books: reconciled with the readable quotes.
  function snapshot() {
    const r = read();
    if (!r.access) return { status: 'memory', quotes: readable(memory.list), books: fit(memory.list, memory.books), skipped: 0, text: null };
    const st = r.p.status;
    if (st !== 'ok') return { status: st, quotes: readable(memory.list), books: fit(memory.list, memory.books), skipped: 0, text: r.text };
    return { status: 'ok', quotes: r.p.quotes, books: fit(r.p.quotes, r.p.books ?? []), skipped: r.p.skipped, text: r.text };
  }

  // mutate(state) changes state.list and state.books in place and returns a result object.
  // Returns { ok, persisted, ...result }.
  function commit(mutate) {
    const r = read();
    if (!r.access || r.p.status !== 'ok') {
      memory.books = fit(memory.list, memory.books);
      const res = mutate(memory);
      memory.books = fit(memory.list, memory.books);
      return { ok: true, persisted: false, reason: r.access ? r.p.status : 'memory', ...res };
    }
    const state = { list: [...r.p.all], books: fit(r.p.all, r.p.books ?? []) };
    const res = mutate(state);
    // A2 (as changed by his word, FEL-11): before the first version 2 write, the version 1 text is copied
    // once to BACKUP_KEY on the phone itself, so a fault in the migration can be undone without his export.
    if (r.p.books === null && r.text !== null) {
      try {
        if (storage.getItem(BACKUP_KEY) === null) storage.setItem(BACKUP_KEY, r.text);
      } catch { /* the copy is a safety net; the write itself goes on */ }
    }
    try {
      storage.setItem(STORE_KEY, serializeStore(state.list, fit(state.list, state.books), r.p.top));
    } catch {
      return { ok: false, persisted: false, reason: 'full' };
    }
    return { ok: true, persisted: true, ...res };
  }

  function idsOf(list) {
    return new Set(list.map((q) => (q && typeof q.id === 'string' ? q.id : '')));
  }

  // ISBN R64: opts.isbn ('' removes, else an ISBN) goes to the entry of the quote's book; invalid writes nothing.
  // Item 2 R82 v2: opts.from ('ol' | '') and opts.yayinevi go with it (givenMeta).
  function add(fields, opts) {
    const isbn = givenIsbn(opts);
    if (isbn === null) return { ok: false, persisted: false, reason: 'isbn' };
    const meta = givenMeta(opts, isbn);
    return commit((s) => {
      const id = makeId({ clock, random }, idsOf(s.list));
      const quote = makeQuote(fields, id, '');
      s.list.push(quote);
      return { quote, reopened: touchBook(s.books, quote, isbn, meta) };
    });
  }

  // R22: an edit that changes nothing writes nothing. 13.5: a gone id is saved as a new entry with that id.
  // R27: the target book is touched; a source book left without quotes is dropped at the write (A4).
  // ISBN R64: opts.isbn goes to the entry of the new key; a change of only the ISBN is a change (the quote
  // itself is then left as it is, with no new `edited`).
  function update(id, fields, opts) {
    const isbn = givenIsbn(opts);
    if (isbn === null) return { ok: false, persisted: false, reason: 'isbn' };
    const meta = givenMeta(opts, isbn);
    const r = read();
    if (r.access && r.p.status === 'ok') {
      const cur = r.p.quotes.find((q) => q.id === id);
      if (cur && sameFields(cur, fields) && !isbnChanged(fit(r.p.quotes, r.p.books ?? []), bookKey(cur), isbn, meta)) {
        return { ok: true, persisted: true, unchanged: true, quote: cur };
      }
    }
    return commit((s) => {
      const i = s.list.findIndex((q) => q && q.id === id);
      if (i === -1) {
        const quote = makeQuote(fields, id, '');
        s.list.push(quote);
        return { quote, recreated: true, reopened: touchBook(s.books, quote, isbn, meta) };
      }
      if (sameFields(s.list[i], fields)) {
        if (!isbnChanged(s.books, bookKey(s.list[i]), isbn, meta)) return { quote: s.list[i], unchanged: true };
        // review: an ISBN-only change sets the entry's isbn and never reopens a done book; item 2: so does a
        // change of only the meta.
        const b = s.books.find((x) => x.key === bookKey(s.list[i]));
        if (b) setIsbn(b, isbn, meta);
        return { quote: s.list[i], reopened: false };
      }
      const quote = makeQuote(fields, id, isoNow(clock), s.list[i]);
      s.list[i] = quote;
      return { quote, reopened: touchBook(s.books, quote, isbn, meta) };
    });
  }

  // R29 / R31: set a book's status. date (YYYY-MM-DD, the phone's local day) is the closing day for "done".
  function setStatus(key, status, date) {
    if ((status !== 'reading' && status !== 'done') || (status === 'done' && !isRealDate(date))) {
      return { ok: false, persisted: false, reason: 'invalid' };
    }
    if (!snapshot().books.some((b) => b.key === key)) return { ok: false, persisted: false, reason: 'missing', missing: true };
    return commit((s) => {
      const b = s.books.find((x) => x.key === key);
      if (!b) return { missing: true };
      b.status = status;
      b.closed = status === 'done' ? date : '';
      return { book: { ...b } };
    });
  }

  // B3: an element with empty quote and note is accepted when its `pics` is a non-empty array of strings.
  // Import: every element is normalised to R1 (key order, strings, real date) before it is stored.
  // Elements that cannot be read, or whose date is not a real date, are counted in `rejected`; ids already
  // present are skipped. A9: a book entry of the file applies only when the store held no quote of that book
  // before the import; otherwise the store's status wins. Returns { added, rejected, inDone }.
  function importQuotes(incoming, incomingBooks = []) {
    return commit((s) => {
      const have = idsOf(s.list);
      const before = new Set(readable(s.list).map(bookKey));
      const fileBooks = new Map();
      for (const b of incomingBooks ?? []) {
        if (b && typeof b.key === 'string' && (b.status === 'reading' || b.status === 'done') && !fileBooks.has(b.key)) {
          fileBooks.set(b.key, b);
        }
      }
      let added = 0;
      let rejected = 0;
      const addedKeys = [];
      for (const q of incoming) {
        const str = (v) => (typeof v === 'string' ? v : '');
        if (!q || typeof q.id !== 'string' || typeof q.title !== 'string' || !q.title.trim() || !isRealDate(q.date) ||
            !(str(q.quote).trim() || str(q.note).trim() || (isPicList(q.pics) && q.pics.length > 0)) || !Array.isArray(q.tags)) {
          rejected++;
          continue;
        }
        if (have.has(q.id)) continue;
        const fields = {
          title: str(q.title), author: str(q.author), page: str(q.page), quote: str(q.quote), note: str(q.note),
          tags: q.tags.filter((t) => typeof t === 'string'), date: q.date,
        };
        const quote = makeQuote(fields, q.id, str(q.edited), q);
        s.list.push(quote);
        have.add(q.id);
        addedKeys.push(bookKey(quote));
        added++;
      }
      for (const k of new Set(addedKeys)) {
        if (before.has(k)) continue;
        s.books = s.books.filter((b) => b.key !== k);
        const fb = fileBooks.get(k);
        if (fb) {
          const e = { key: k, status: fb.status, opened: str2(fb.opened), closed: fb.status === 'done' ? str2(fb.closed) : '' };
          const isbn = toIsbn13(str2(fb.isbn)); // ISBN R65: a new entry takes a valid isbn
          if (isbn) carryMeta(Object.assign(e, { isbn }), fb); // item 2 R83 v2: the meta only with the isbn
          s.books.push(e);
        }
      }
      // ISBN R65: an existing entry without an isbn takes the file's valid one; one it has is never replaced.
      for (const b of s.books) {
        const fb = fileBooks.get(b.key);
        const isbn = fb ? toIsbn13(str2(fb.isbn)) : null;
        if (isbn && !(typeof b.isbn === 'string' && b.isbn)) {
          b.isbn = isbn;
          delete b.isbnFrom; delete b.yayinevi;
          carryMeta(b, fb); // item 2 R83 v2: filled only when the isbn is filled; an existing isbn keeps its own
        }
      }
      s.books = fit(s.list, s.books);
      const done = new Set(s.books.filter((b) => b.status === 'done').map((b) => b.key));
      const inDone = addedKeys.filter((k) => done.has(k)).length;
      return { added, rejected, inDone };
    });
  }

  // 13.1: in a newer or corrupt state, export gives the raw stored text plus the memory quotes as a store file.
  function rawExport() {
    const s = snapshot();
    return { raw: s.text, memory: serializeStore(readable(memory.list), fit(memory.list, memory.books)), status: s.status };
  }

  return { snapshot, add, update, setStatus, importQuotes, rawExport };
}

function str2(v) {
  return typeof v === 'string' ? v : '';
}

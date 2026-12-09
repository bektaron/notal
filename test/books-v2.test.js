// Slice 1 of docs/design-v2.md: store v2, books, status changes, import, migration.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createStore, STORE_KEY } from '../src/store.js';
import { parseStore } from '../src/format.js';
import { bookKey, reconcileBooks, openQuotes } from '../src/books.js';
import { isRealDate } from '../src/format.js';
import { toJson } from '../src/export.js';

function fake(initial = null, opts = {}) {
  const m = new Map();
  if (initial !== null) m.set(STORE_KEY, initial);
  return {
    m,
    getItem: (k) => { if (opts.throwGet) throw new Error('denied'); return m.has(k) ? m.get(k) : null; },
    setItem: (k, v) => { if (opts.full) throw new Error('quota'); m.set(k, v); },
  };
}
let n = 0;
const rnd = () => 'r' + String(++n).padStart(3, '0');
const mk = (st) => createStore(st, { clock: () => new Date('2026-12-09T10:00:00Z'), random: rnd });
const Q = (o) => ({ id: o.id, title: o.title ?? 'T', author: o.author ?? 'A', page: '', quote: 'q', note: '', tags: [], date: o.date ?? '2026-12-01', edited: '' });
const F = (o = {}) => ({ title: 'T', author: 'A', page: '', quote: 'q', note: '', tags: [], date: '2026-12-08', ...o });
const stored = (s) => JSON.parse(s.m.get(STORE_KEY));
const K = (title, author) => bookKey({ title, author });

test('R26 / A8: a v1 store derives one reading book per identity, opened on the earliest date', () => {
  const v1 = { version: 1, quotes: [Q({ id: 'a', date: '2026-12-05' }), Q({ id: 'b', date: '2026-12-01' }), Q({ id: 'c', title: 'Suç ve Ceza', author: '' })] };
  const s = fake(JSON.stringify(v1));
  const snap = mk(s).snapshot();
  assert.deepEqual(snap.books, [
    { key: K('T', 'A'), status: 'reading', opened: '2026-12-01', closed: '' },
    { key: K('Suç ve Ceza', ''), status: 'reading', opened: '2026-12-01', closed: '' },
  ]);
  assert.equal(stored(s).version, 1, 'migration is in memory until the next save');
});

test('A8: empty v1 store has no books; an unreadable element derives no book', () => {
  assert.deepEqual(mk(fake('{"version":1,"quotes":[]}')).snapshot().books, []);
  const s = fake(JSON.stringify({ version: 1, quotes: [Q({ id: 'a' }), { id: 'x', title: 'Bozuk' }] }));
  const snap = mk(s).snapshot();
  assert.deepEqual(snap.books.map((b) => b.key), [K('T', 'A')]);
});

test('R26 / A1: the first save writes v2; books and unknown keys survive add, edit and import', () => {
  const s = fake(JSON.stringify({ version: 1, quotes: [Q({ id: 'a' }), { id: 'x' }], extra: 'keep' }));
  const st = mk(s);
  st.add(F({ title: 'Yeni' }));
  let d = stored(s);
  assert.equal(d.version, 2);
  assert.equal(d.extra, 'keep');
  assert.equal(d.quotes.length, 3, 'the unreadable element is kept');
  assert.deepEqual(d.books.map((b) => b.key), [K('T', 'A'), K('Yeni', 'A')]);
  st.setStatus(K('T', 'A'), 'done', '2026-12-09');
  st.update('a', F({ quote: 'changed', title: 'T', author: 'A' }));
  d = stored(s);
  assert.equal(d.books.find((b) => b.key === K('Yeni', 'A')).status, 'reading');
  st.importQuotes([Q({ id: 'i1', title: 'Başka' })]);
  d = stored(s);
  assert.equal(d.extra, 'keep');
  assert.equal(d.books.length, 3);
});

test('A2: the first v2 write keeps the v1 text once under the backup key', async () => {
  const { BACKUP_KEY } = await import('../src/store.js');
  const v1 = JSON.stringify({ version: 1, quotes: [Q({ id: 'a' })] });
  const s = fake(v1);
  const st = mk(s);
  st.add(F());
  assert.equal(s.m.get(BACKUP_KEY), v1);
  st.add(F());
  assert.equal(s.m.get(BACKUP_KEY), v1, 'written once, never overwritten');
  const empty = fake();
  mk(empty).add(F());
  assert.equal(empty.m.has(BACKUP_KEY), false, 'nothing to keep for a new store');
});

test('R27 / A6: a new book starts reading; saving into a done book reopens it', () => {
  const s = fake();
  const st = mk(s);
  const r1 = st.add(F());
  assert.equal(r1.reopened, false);
  assert.deepEqual(stored(s).books, [{ key: K('T', 'A'), status: 'reading', opened: '2026-12-08', closed: '' }]);
  const c = st.setStatus(K('T', 'A'), 'done', '2026-12-09');
  assert.equal(c.book.status, 'done');
  assert.equal(c.book.closed, '2026-12-09');
  const r2 = st.add(F({ title: 't' })); // R20: same book, other case
  assert.equal(r2.reopened, true);
  assert.deepEqual(stored(s).books[0], { key: K('T', 'A'), status: 'reading', opened: '2026-12-08', closed: '' });
});

test('R27 / A4: editing a quote into another book moves it; the emptied book is dropped', () => {
  const s = fake();
  const st = mk(s);
  const { quote } = st.add(F({ title: 'Eski' }));
  st.add(F({ title: 'Hedef' }));
  st.setStatus(K('Hedef', 'A'), 'done', '2026-12-09');
  const r = st.update(quote.id, F({ title: 'Hedef' }));
  assert.equal(r.reopened, true);
  assert.deepEqual(stored(s).books.map((b) => [b.key, b.status]), [[K('Hedef', 'A'), 'reading']]);
});

test('R29: setStatus done then reading clears closed; a missing book writes nothing new', () => {
  const s = fake();
  const st = mk(s);
  st.add(F());
  st.setStatus(K('T', 'A'), 'done', '2026-12-09');
  st.setStatus(K('T', 'A'), 'reading', '2026-12-10');
  assert.deepEqual(stored(s).books[0], { key: K('T', 'A'), status: 'reading', opened: '2026-12-08', closed: '' });
  const before = s.m.get(STORE_KEY);
  const miss = st.setStatus('yok', 'done', '2026-12-09');
  assert.equal(miss.ok, false);
  assert.equal(miss.missing, true);
  assert.equal(st.setStatus(K('T', 'A'), 'done').ok, false, 'done needs a real date');
  assert.equal(st.setStatus(K('T', 'A'), 'paused', '2026-12-09').ok, false);
  assert.equal(s.m.get(STORE_KEY), before, 'refused calls write nothing');
});

test('review nits: a non-string author keys as empty; opened is refilled once a dated quote exists', () => {
  assert.equal(bookKey({ title: 'T', author: 5 }), bookKey({ title: 'T', author: '' }));
  const out = reconcileBooks([Q({ id: 'a', date: '2026-12-03' })], [{ key: K('T', 'A'), status: 'reading', opened: '', closed: '' }], isRealDate);
  assert.equal(out[0].opened, '2026-12-03');
});

test('R30: openQuotes leaves out quotes of done books', () => {
  const quotes = [Q({ id: 'a' }), Q({ id: 'b', title: 'Biten' })];
  const books = [{ key: K('Biten', 'A'), status: 'done', opened: '', closed: '2026-12-09' }];
  assert.deepEqual(openQuotes(quotes, books).map((q) => q.id), ['a']);
});

test('R33 / A9: imported book status applies only to books the store did not have', () => {
  const s = fake();
  const st = mk(s);
  st.add(F({ title: 'Var' }));
  const file = [Q({ id: 'i1', title: 'Var' }), Q({ id: 'i2', title: 'Yeni' }), Q({ id: 'i3', title: 'Açık' })];
  const fileBooks = [
    { key: K('Var', 'A'), status: 'done', opened: '2026-01-01', closed: '2026-02-01' },
    { key: K('Yeni', 'A'), status: 'done', opened: '2026-01-01', closed: '2026-02-01' },
  ];
  const r = st.importQuotes(file, fileBooks);
  assert.equal(r.added, 3);
  assert.equal(r.inDone, 1);
  const b = Object.fromEntries(stored(s).books.map((x) => [x.key, x]));
  assert.equal(b[K('Var', 'A')].status, 'reading', 'store status wins');
  assert.deepEqual(b[K('Yeni', 'A')], { key: K('Yeni', 'A'), status: 'done', opened: '2026-01-01', closed: '2026-02-01' });
  assert.equal(b[K('Açık', 'A')].status, 'reading');
});

test('R33: JSON export round-trips books through import into an empty store', () => {
  const quotes = [Q({ id: 'a', title: 'Biten' })];
  const books = [{ key: K('Biten', 'A'), status: 'done', opened: '2026-12-01', closed: '2026-12-09' }];
  const p = parseStore(toJson(quotes, books));
  assert.equal(p.status, 'ok');
  const s = fake();
  const r = mk(s).importQuotes(p.quotes, p.books);
  assert.equal(r.inDone, 1);
  assert.deepEqual(stored(s).books, books);
});

test('A2: version 3 is newer and never written; v2 is ok', () => {
  const s = fake('{"version":3,"quotes":[],"books":[]}');
  const st = mk(s);
  const r = st.add(F());
  assert.equal(r.persisted, false);
  assert.equal(s.m.get(STORE_KEY), '{"version":3,"quotes":[],"books":[]}');
  assert.equal(parseStore('{"version":2,"quotes":[]}').status, 'ok');
  assert.deepEqual(parseStore('{"version":2,"quotes":[]}').books, []);
});

test('memory mode keeps books with the quotes', () => {
  const st = mk(fake(null, { throwGet: true }));
  st.add(F());
  st.setStatus(K('T', 'A'), 'done', '2026-12-09');
  assert.equal(st.snapshot().books[0].status, 'done');
  assert.match(st.rawExport().memory, /"status": "done"/);
});

test('reconcileBooks: duplicate entries keep the first; invalid quote dates give opened ""', () => {
  const quotes = [Q({ id: 'a', date: 'bad' })];
  const out = reconcileBooks(quotes, [
    { key: K('T', 'A'), status: 'done', opened: 'x', closed: 'y' },
    { key: K('T', 'A'), status: 'reading', opened: '', closed: '' },
  ], isRealDate);
  assert.deepEqual(out, [{ key: K('T', 'A'), status: 'done', opened: 'x', closed: 'y' }]);
  assert.equal(reconcileBooks(quotes, [], isRealDate)[0].opened, '');
});

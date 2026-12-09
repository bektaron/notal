// Slices 2–3 of docs/design-v2.md: R28 chips and prefill, R31 done books, R32 views.
import test from 'node:test';
import assert from 'node:assert/strict';
import { bookKey } from '../src/books.js';
import { readingChips, currentBook, doneBooks, groupByBook, groupByDate, groupByTag, flatten, savedAt } from '../src/views.js';

const Q = (o) => ({ id: o.id, title: o.title ?? 'T', author: o.author ?? 'A', page: '', quote: 'q', note: '', tags: o.tags ?? [], date: o.date ?? '2026-12-01', edited: o.edited ?? '' });
const K = (title, author = 'A') => bookKey({ title, author });
const B = (title, status, closed = '', author = 'A') => ({ key: K(title, author), status, opened: '2026-12-01', closed });

test('savedAt reads the edit time, else the id stamp, else the date', () => {
  assert.equal(savedAt(Q({ id: '20261209T101500Z-aaaa' })), '2026-12-09T10:15:00Z');
  assert.equal(savedAt(Q({ id: '20261209T101500Z-aaaa', edited: '2026-12-10T08:00:00Z' })), '2026-12-10T08:00:00Z');
  assert.equal(savedAt(Q({ id: 'x', date: '2026-01-02' })), '2026-01-02T00:00:00Z');
});

test('R28 / A10: chips are reading books, newest save first, at most 4', () => {
  const quotes = ['A1', 'B2', 'C3', 'D4', 'E5'].map((t, i) => Q({ id: `2026120${i + 1}T100000Z-aaaa`, title: t }));
  quotes.push(Q({ id: '20261209T100000Z-bbbb', title: 'Biten' }));
  const chips = readingChips(quotes, [B('Biten', 'done', '2026-12-09')]);
  assert.deepEqual(chips.map((c) => c.title), ['E5', 'D4', 'C3', 'B2']);
});

test('R28: two reading books with one title show "Başlık (Yazar)"', () => {
  const quotes = [Q({ id: '20261201T100000Z-a', title: 'Ev', author: 'X' }), Q({ id: '20261202T100000Z-b', title: 'ev', author: 'Y' })];
  assert.deepEqual(readingChips(quotes, []).map((c) => c.label), ['ev (Y)', 'Ev (X)']);
});

test('R28: a new form starts with the newest book while it is reading', () => {
  const quotes = [Q({ id: '20261201T100000Z-a', title: 'Eski' }), Q({ id: '20261205T100000Z-b', title: 'Anlam Haritaları', author: 'Jordan B. Peterson' })];
  assert.deepEqual(currentBook(quotes, []), { title: 'Anlam Haritaları', author: 'Jordan B. Peterson' });
  assert.equal(currentBook(quotes, [B('Anlam Haritaları', 'done', '2026-12-09', 'Jordan B. Peterson')]), null);
  assert.equal(currentBook([], []), null);
});

test('A4: title and author come from the newest quote of the book', () => {
  const quotes = [Q({ id: '20261201T100000Z-a', title: 'suç ve ceza' }), Q({ id: '20261203T100000Z-b', title: 'Suç ve Ceza' })];
  assert.equal(readingChips(quotes, [])[0].title, 'Suç ve Ceza');
});

test('R31: done books, newest closed first, with counts', () => {
  const quotes = [Q({ id: '1', title: 'X' }), Q({ id: '2', title: 'X' }), Q({ id: '3', title: 'Y' }), Q({ id: '4', title: 'Z' })];
  const list = doneBooks(quotes, [B('X', 'done', '2026-11-01'), B('Y', 'done', '2026-12-01'), B('Z', 'reading')]);
  assert.deepEqual(list.map((b) => [b.title, b.count, b.closed]), [['Y', 1, '2026-12-01'], ['X', 2, '2026-11-01']]);
});

test('R32 Kitap: R8 order, quotes ascending', () => {
  const g = groupByBook([Q({ id: 'b', title: 'Şiir', date: '2026-12-02' }), Q({ id: 'a', title: 'Şiir', date: '2026-12-01' }), Q({ id: 'c', title: 'Sis' })], []);
  assert.deepEqual(g.map((x) => [x.title, x.quotes.map((q) => q.id)]), [['Sis', ['c']], ['Şiir', ['a', 'b']]]);
});

test('R32 Tarih: months and days newest first; no real date is "Tarihsiz", last', () => {
  const m = groupByDate([
    Q({ id: 'a', date: '2026-11-30' }), Q({ id: 'b', date: '2026-12-09' }), Q({ id: 'c', date: '2026-12-01' }),
    Q({ id: 'd', date: '2026-12-09' }), Q({ id: 'e', date: 'bozuk' }),
  ]);
  assert.deepEqual(m.map((x) => [x.label, x.days.map((d) => [d.label, d.quotes.map((q) => q.id)])]), [
    ['Aralık 2026', [['9 Aralık', ['d', 'b']], ['1 Aralık', ['c']]]],
    ['Kasım 2026', [['30 Kasım', ['a']]]],
    ['Tarihsiz', [['', ['e']]]],
  ]);
});

test('R32 Etiket: a two-tag quote shows under both; header case of the newest use; Etiketsiz last', () => {
  const g = groupByTag([
    Q({ id: '20261201T100000Z-a', tags: ['felsefe', 'Ahlak'] }),
    Q({ id: '20261202T100000Z-b', tags: ['Felsefe'] }),
    Q({ id: '20261203T100000Z-c' }),
  ]);
  assert.deepEqual(g.map((x) => [x.label, x.quotes.map((q) => q.id.slice(-1))]), [
    ['Ahlak', ['a']], ['Felsefe', ['b', 'a']], ['Etiketsiz', ['c']],
  ]);
});

test('R32: export takes each quote once, in view order', () => {
  const list = [Q({ id: 'a', tags: ['x', 'y'], date: '2026-12-01' }), Q({ id: 'b', tags: ['y'], date: '2026-12-02' })];
  assert.deepEqual(flatten('etiket', list, []).map((q) => q.id), ['a', 'b']);
  assert.deepEqual(flatten('notlar', list, []).map((q) => q.id), ['b', 'a']);
  assert.deepEqual(flatten('tarih', list, []).map((q) => q.id), ['b', 'a']);
  assert.deepEqual(flatten('kitap', list, []).map((q) => q.id), ['a', 'b']);
});

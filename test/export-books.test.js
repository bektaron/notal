import test from 'node:test';
import assert from 'node:assert/strict';
import { toMarkdown, toJson } from '../src/export.js';
import { groupBooks, compareKeys } from '../src/books.js';
import { key } from '../src/search.js';
import { suggest, authorForTitle } from '../src/suggest.js';

const q = (o) => ({ id: 'i' + (q.n = (q.n ?? 0) + 1), title: 'T', author: '', page: '', quote: 'x', note: '', tags: [], date: '2026-01-01', edited: '', ...o });

test('golden block 1', () => {
  const md = toMarkdown([q({ title: 'Suç ve Ceza', author: 'Dostoyevski', page: '112', quote: 'A\nB', note: 'N', tags: ['Felsefe', 'Ahlak'] })]);
  assert.equal(md, '> A\n> B\n— Dostoyevski, *Suç ve Ceza*, s. 112\nNot: N\n#Felsefe #Ahlak\n');
});

test('golden block 2: no author, no page, no note, no tags', () => {
  assert.equal(toMarkdown([q({ title: 'Siddhartha', quote: 'X' })]), '> X\n— *Siddhartha*\n');
});

test('golden block 3: note without quote keeps attribution, Not and tags', () => {
  assert.equal(toMarkdown([q({ title: 'Siddhartha', quote: '', note: 'Y', tags: ['Yol'] })]), '— *Siddhartha*\nNot: Y\n#Yol\n');
});

test('empty quote line is ">" with no trailing space; note continuation gets two spaces', () => {
  const md = toMarkdown([q({ quote: 'A\n\nB', note: 'n1\nn2' })]);
  assert.equal(md, '> A\n>\n> B\n— *T*\nNot: n1\n  n2\n');
});

test('13.4: empty author with a page gives "— *Title*, s. 112"', () => {
  assert.equal(toMarkdown([q({ title: 'T', page: '112' })]), '> x\n— *T*, s. 112\n');
});

test('blocks are separated by one blank line; books sorted; quotes by date then id', () => {
  const md = toMarkdown([
    q({ title: 'Zeki', quote: 'z' }),
    q({ title: 'Anna', quote: 'a2', date: '2026-02-01', id: 'b' }),
    q({ title: 'Anna', quote: 'a1', date: '2026-01-01', id: 'a' }),
  ]);
  assert.equal(md, '> a1\n— *Anna*\n\n> a2\n— *Anna*\n\n> z\n— *Zeki*\n');
});

test('order example: 2 Kuğu, Anna, Çay, Wittgenstein, Zeki', () => {
  const titles = ['Zeki', 'Wittgenstein', 'Çay', 'Anna', '2 Kuğu'];
  const sorted = groupBooks(titles.map((t) => q({ title: t }))).map((b) => b.title);
  assert.deepEqual(sorted, ['2 Kuğu', 'Anna', 'Çay', 'Wittgenstein', 'Zeki']);
});

test('R8 collation: space, digits, letters in the Turkish list; prefix first; others by code point', () => {
  assert.equal(compareKeys('a', 'ab'), -1);
  assert.equal(compareKeys('a b', 'ab'), -1);
  assert.equal(compareKeys('9', 'a'), -1);
  assert.equal(compareKeys('c', 'ç'), -1);
  assert.equal(compareKeys('ç', 'd'), -1);
  assert.equal(compareKeys('g', 'ğ'), -1);
  assert.equal(compareKeys('ğ', 'h'), -1);
  assert.equal(compareKeys('ı', 'i'), -1);
  assert.equal(compareKeys('z', '!'), -1);
  assert.equal(compareKeys('!', '?'), -1);
  assert.equal(compareKeys('x', 'x'), 0);
});

test('R20: Idea and idea by the same author are one book; empty author matches only empty', () => {
  const books = groupBooks([q({ title: 'Idea', author: 'A' }), q({ title: 'idea', author: 'a' }), q({ title: 'Idea', author: '' })]);
  assert.equal(books.length, 2);
  assert.equal(key('Idea'), key('idea'));
});

test('R20: same title by two authors is labelled "Başlık (Yazar)"', () => {
  const books = groupBooks([q({ title: 'Kuğu', author: 'Ali' }), q({ title: 'Kuğu', author: 'Veli' }), q({ title: 'Tek', author: 'Ali' })]);
  assert.deepEqual(books.map((b) => b.label), ['Kuğu (Ali)', 'Kuğu (Veli)', 'Tek']);
});

test('JSON export: date ascending then id ascending, R1 file', () => {
  const a = q({ id: 'b', date: '2026-02-01' });
  const b = q({ id: 'a', date: '2026-02-01' });
  const c = q({ id: 'z', date: '2026-01-01' });
  const out = JSON.parse(toJson([a, b, c]));
  assert.equal(out.version, 1);
  assert.deepEqual(out.quotes.map((x) => x.id), ['z', 'a', 'b']);
  assert.ok(toJson([]).endsWith('\n'));
});

test('empty scope gives an empty markdown string', () => {
  assert.equal(toMarkdown([]), '');
});

test('R16: "suç" offers "Suç ve Ceza"; recent first; distinct by key; max 5', () => {
  const list = [
    q({ title: 'Suç ve Ceza', author: 'Dostoyevski', date: '2026-01-01' }),
    q({ title: 'SUÇ VE CEZA', author: 'Dosto', date: '2026-03-01' }),
    q({ title: 'Suçlular', date: '2026-02-01' }),
    q({ title: 'Anna' }),
  ];
  assert.deepEqual(suggest(list, 'title', 'suç'), ['SUÇ VE CEZA', 'Suçlular']);
  assert.deepEqual(suggest(list, 'title', ''), []);
  assert.equal(authorForTitle(list, 'Suç ve Ceza'), 'Dosto');
  const many = ['a1', 'a2', 'a3', 'a4', 'a5', 'a6'].map((t, i) => q({ title: t, date: '2026-01-0' + (i + 1) }));
  assert.equal(suggest(many, 'title', 'a').length, 5);
  assert.equal(suggest(many, 'title', 'a')[0], 'a6');
});

test('R16 "used" is the latest edited, else date', () => {
  const l2 = [q({ title: 'Ab', date: '2026-01-01', edited: '2026-06-01T00:00:00Z' }), q({ title: 'Ac', date: '2026-03-01' })];
  assert.deepEqual(suggest(l2, 'title', 'a'), ['Ab', 'Ac']);
});

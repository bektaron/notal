import test from 'node:test';
import assert from 'node:assert/strict';
import { fold, key, searchQuotes } from '../src/search.js';
import { parseTags } from '../src/tags.js';

const q = (o) => ({ id: 'i' + Math.random(), title: '', author: '', quote: '', note: '', tags: [], date: '2026-01-01', ...o });

test('fold: İ and I by explicit map', () => {
  assert.equal(fold('İSTANBUL'), 'istanbul');
  assert.equal(fold('ISPARTA'), 'ısparta');
  assert.equal(key('ISPARTA'), 'isparta');
  assert.equal(fold('ĞÜŞİÖÇ'), 'ğüşiöç');
});

test('R6 pass 1: "ısparta" finds "Isparta"', () => {
  const r = searchQuotes([q({ title: 'Isparta' })], 'ısparta');
  assert.equal(r.quotes.length, 1);
  assert.equal(r.similar, false);
});

test('R6 pass 2: "idea" finds "Idea" only as similar', () => {
  const r = searchQuotes([q({ title: 'Idea' })], 'idea');
  assert.equal(r.quotes.length, 1);
  assert.equal(r.similar, true);
  const r2 = searchQuotes([q({ title: 'Idea' }), q({ title: 'idea' })], 'idea');
  assert.equal(r2.similar, false);
  assert.equal(r2.quotes.length, 1);
});

test('R6 AND of words across fields', () => {
  const list = [q({ title: 'Suç ve Ceza', author: 'Dostoyevski', note: 'ahlak' })];
  assert.equal(searchQuotes(list, 'ceza dosto').quotes.length, 1);
  assert.equal(searchQuotes(list, 'ceza kafka').quotes.length, 0);
});

test('R7 tags: "Felsefe, #Ahlak felsefe" -> Felsefe, Ahlak', () => {
  assert.deepEqual(parseTags('Felsefe, #Ahlak felsefe'), ['Felsefe', 'Ahlak']);
  assert.deepEqual(parseTags(''), []);
  assert.deepEqual(parseTags('#, ,##x'), ['x']);
  assert.deepEqual(parseTags('Işık ışık'), ['Işık']);
});

test('R7 tag filter ANDs with search', () => {
  const list = [q({ title: 'A', tags: ['Felsefe'] }), q({ title: 'B', tags: ['Felsefe'] }), q({ title: 'A', tags: ['Yol'] })];
  assert.equal(searchQuotes(list, '', 'felsefe').quotes.length, 2);
  const r = searchQuotes(list, 'a', 'felsefe');
  assert.equal(r.quotes.length, 1);
});

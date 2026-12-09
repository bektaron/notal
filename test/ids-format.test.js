import test from 'node:test';
import assert from 'node:assert/strict';
import { makeId } from '../src/ids.js';
import { cleanText, isRealDate, validateInput, makeQuote, parseStore, serializeStore, KEYS } from '../src/format.js';

test('id format: stamp, dash, 4 chars of 0-9a-z', () => {
  const id = makeId({ clock: () => new Date(Date.UTC(2026, 11, 8, 15, 45, 0)), random: () => 'k3x9' });
  assert.equal(id, '20261208T154500Z-k3x9');
  assert.match(makeId(), /^\d{8}T\d{6}Z-[0-9a-z]{4}$/);
});

test('1000 draws with a clock stepping one second are all different', () => {
  let t = Date.UTC(2026, 0, 1);
  const clock = () => new Date((t += 1000));
  const taken = new Set();
  for (let i = 0; i < 1000; i++) {
    const id = makeId({ clock, random: () => 'aaaa' }, taken);
    assert.ok(!taken.has(id));
    taken.add(id);
  }
  assert.equal(taken.size, 1000);
});

test('a random source that returns an existing id is redrawn', () => {
  const clock = () => new Date(Date.UTC(2026, 11, 8, 15, 45, 0));
  const seq = ['aaaa', 'aaaa', 'bbbb'];
  const id = makeId({ clock, random: () => seq.shift() }, new Set(['20261208T154500Z-aaaa']));
  assert.equal(id, '20261208T154500Z-bbbb');
  assert.deepEqual(seq, []);
});

test('R5 text: trim ends, CRLF to LF, nothing else', () => {
  assert.equal(cleanText('  A \r\n B '), 'A \n B');
});

test('R5 date: 2026-02-30 refused, 2028-02-29 accepted', () => {
  assert.equal(isRealDate('2026-02-30'), false);
  assert.equal(isRealDate('2028-02-29'), true);
  assert.equal(isRealDate('2026-2-3'), false);
});

const ok = { title: 'Suç ve Ceza', author: 'D', page: '1', quote: 'q', note: '', tags: [], date: '2026-12-08' };

test('R5 required: title, and quote or note', () => {
  assert.equal(validateInput({ ...ok, title: '   ' }).ok, false);
  assert.equal(validateInput({ ...ok, quote: ' \n ', note: '' }).ok, false);
  assert.equal(validateInput({ ...ok, quote: '', note: 'n' }).ok, true);
  assert.equal(validateInput({ ...ok, date: '2026-02-30' }).ok, false);
  assert.equal(validateInput({ ...ok, quote: '  A \r\n B ' }).fields.quote, 'A \n B');
});

test('R1 key order and unknown keys kept after edited', () => {
  const f = validateInput(ok).fields;
  const q = makeQuote(f, 'id1', '', { zzz: 1, title: 'x', aaa: 2 });
  assert.deepEqual(Object.keys(q), [...KEYS, 'zzz', 'aaa']);
  assert.equal(q.title, 'Suç ve Ceza');
});

test('R1 example file equals the export of the same object', () => {
  const obj = { id: '20261208T154500Z-k3x9', title: 'Suç ve Ceza', author: 'Dostoyevski', page: '112', quote: 'A\nB', note: 'N', tags: ['Felsefe', 'Ahlak'], date: '2026-12-08', edited: '' };
  const text = serializeStore([obj]);
  assert.ok(text.startsWith('{\n  "version": 2,\n  "quotes": [\n    {\n      "id": "20261208T154500Z-k3x9",'));
  assert.ok(text.endsWith('\n') && !text.includes('\r'));
  assert.deepEqual(JSON.parse(text), { version: 2, quotes: [obj], books: [] });
});

test('store: empty, newer, corrupt, skipped elements', () => {
  assert.deepEqual(parseStore(null).quotes, []);
  assert.equal(parseStore('{"version":3,"quotes":[]}').status, 'newer');
  for (const bad of ['not json', '{"quotes":[]}', '{"version":0,"quotes":[]}', '{"version":"1","quotes":[]}', '{"version":1.5,"quotes":[]}', '{"version":1}', '[]', 'null']) {
    assert.equal(parseStore(bad).status, 'corrupt', bad);
  }
  const good = { id: 'a', title: 't', quote: 'q', note: '', tags: [] };
  const r = parseStore(JSON.stringify({ version: 1, quotes: [good, { id: 1 }, 'x', { ...good, tags: 'no' }] }));
  assert.equal(r.status, 'ok');
  assert.equal(r.quotes.length, 1);
  assert.equal(r.skipped, 3);
  assert.equal(r.all.length, 4);
});

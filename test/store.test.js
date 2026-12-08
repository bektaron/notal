import test from 'node:test';
import assert from 'node:assert/strict';
import { createStore, STORE_KEY } from '../src/store.js';

function fake(initial = null, opts = {}) {
  const m = new Map();
  if (initial !== null) m.set(STORE_KEY, initial);
  return {
    m,
    getItem: (k) => {
      if (opts.throwGet) throw new Error('denied');
      return m.has(k) ? m.get(k) : null;
    },
    setItem: (k, v) => {
      if (opts.full) throw new Error('quota');
      m.set(k, v);
    },
  };
}

const F = { title: 'T', author: 'A', page: '1', quote: 'q', note: '', tags: ['x'], date: '2026-12-08' };
let n = 0;
const rnd = () => 'r' + String(++n).padStart(3, '0');
const clk = (iso) => () => new Date(iso);

test('add then read back; id format; version 1 envelope', () => {
  const s = fake();
  const st = createStore(s, { clock: clk('2026-12-08T15:45:00Z'), random: rnd });
  const r = st.add(F);
  assert.equal(r.ok, true);
  assert.equal(r.persisted, true);
  assert.match(r.quote.id, /^20261208T154500Z-r\d{3}$/);
  assert.equal(JSON.parse(s.m.get(STORE_KEY)).version, 1);
  assert.equal(st.snapshot().quotes.length, 1);
});

test('R22: an unchanged edit writes nothing and keeps edited', () => {
  const s = fake();
  const st = createStore(s, { clock: clk('2026-12-08T15:45:00Z'), random: rnd });
  const { quote } = st.add(F);
  const before = s.m.get(STORE_KEY);
  const r = st.update(quote.id, F);
  assert.equal(r.unchanged, true);
  assert.equal(s.m.get(STORE_KEY), before);
});

test('R22: a changed edit sets edited to now (ISO UTC with Z)', () => {
  const s = fake();
  const a = createStore(s, { clock: clk('2026-12-08T15:45:00Z'), random: rnd });
  const { quote } = a.add(F);
  const b = createStore(s, { clock: clk('2026-12-09T10:00:00.123Z') });
  const r = b.update(quote.id, { ...F, note: 'yeni' });
  assert.equal(r.quote.edited, '2026-12-09T10:00:00Z');
  assert.equal(r.quote.note, 'yeni');
  assert.equal(r.quote.id, quote.id);
});

test('two tabs: the second save keeps the first tab quote', () => {
  const s = fake();
  const t1 = createStore(s, { random: rnd });
  const t2 = createStore(s, { random: rnd });
  t1.add({ ...F, title: 'Bir' });
  t2.add({ ...F, title: 'İki' });
  assert.deepEqual(t1.snapshot().quotes.map((q) => q.title).sort(), ['Bir', 'İki']);
});

test('13.5: a gone edited id is saved as a new entry with that id', () => {
  const s = fake();
  const st = createStore(s, { random: rnd });
  const r = st.update('20260101T000000Z-gone', F);
  assert.equal(r.recreated, true);
  assert.equal(st.snapshot().quotes[0].id, '20260101T000000Z-gone');
});

test('13.5: unreadable elements are skipped on screen, kept in the stored array', () => {
  const good = { id: 'a', title: 't', author: '', page: '', quote: 'q', note: '', tags: [], date: '2026-01-01', edited: '' };
  const bad = { id: 5 };
  const s = fake(JSON.stringify({ version: 1, quotes: [bad, good] }));
  const st = createStore(s, { random: rnd });
  assert.equal(st.snapshot().skipped, 1);
  st.add(F);
  const stored = JSON.parse(s.m.get(STORE_KEY)).quotes;
  assert.equal(stored.length, 3);
  assert.deepEqual(stored[0], bad);
});

test('R23 / 13.1: corrupt and newer stores are never overwritten; new quote stays in memory', () => {
  for (const [text, status] of [['not json', 'corrupt'], ['{"version":2,"quotes":[]}', 'newer'], ['{"version":0,"quotes":[]}', 'corrupt']]) {
    const s = fake(text);
    const st = createStore(s, { random: rnd });
    assert.equal(st.snapshot().status, status);
    const r = st.add(F);
    assert.equal(r.ok, true);
    assert.equal(r.persisted, false);
    assert.equal(s.m.get(STORE_KEY), text);
    assert.equal(st.snapshot().quotes.length, 1);
    const ex = st.rawExport();
    assert.equal(ex.raw, text);
    assert.equal(JSON.parse(ex.memory).quotes.length, 1);
  }
});

test('R23: a failing write ("dolu") reports full and writes nothing', () => {
  const s = fake(null, { full: true });
  const st = createStore(s, { random: rnd });
  const r = st.add(F);
  assert.equal(r.ok, false);
  assert.equal(r.reason, 'full');
  assert.equal(s.m.size, 0);
});

test('R23: storage that throws on access runs memory-only', () => {
  const s = fake(null, { throwGet: true });
  const st = createStore(s, { random: rnd });
  assert.equal(st.snapshot().status, 'memory');
  const r = st.add(F);
  assert.equal(r.ok, true);
  assert.equal(r.persisted, false);
  assert.equal(st.snapshot().quotes.length, 1);
});

test('import adds only ids not present', () => {
  const s = fake();
  const st = createStore(s, { random: rnd });
  const { quote } = st.add(F);
  const r = st.importQuotes([quote, { ...quote, id: 'other', title: 'Y' }, { id: 7 }]);
  assert.equal(r.added, 1);
  assert.equal(st.snapshot().quotes.length, 2);
});

test('R14 and R18 texts are present in the app source', async () => {
  const { readFileSync } = await import('node:fs');
  const app = readFileSync(new URL('../app.js', import.meta.url), 'utf8');
  assert.ok(app.includes('Kayıtlar yalnız bu telefonda. Safari 7 gün hiç açılmazsa silebilir; dışa aktarıp yedekle.'));
  assert.ok(app.includes("Kameradan metin: klavyedeki simgeye bas. Simge yoksa Notlar'da tara, buraya yapıştır."));
});

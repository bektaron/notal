// Slice 2 of docs/design-pictures.md: quote pictures (R34, R35, R37, R39, R40, R45; B2, B3, B5, B6, B8).
// Invented fixtures only; no browser store is touched.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createStore, STORE_KEY, backupOnce, sameFields } from '../src/store.js';
import { validateInput, makeQuote, cleanPics, picIds, addPic, MAX_PICS } from '../src/format.js';
import { addWithRetry, withReopen, picResult, createPicStore, isConnectionError, DB_NAME, DB_VERSION } from '../src/picstore.js';
import { searchQuotes } from '../src/search.js';
import { openQuotes, bookKey } from '../src/books.js';
import { flatten, groupByBook } from '../src/views.js';
import { toJson } from '../src/export.js';
import { parseStore } from '../src/format.js';

function fake(initial = null) {
  const m = new Map();
  if (initial !== null) m.set(STORE_KEY, initial);
  return { m, getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => { m.set(k, v); } };
}
let n = 0;
const rnd = () => 'p' + String(++n).padStart(3, '0');
const mk = (s, iso = '2026-12-09T10:00:00Z') => createStore(s, { clock: () => new Date(iso), random: rnd });
const F = (o = {}) => ({ title: 'Kuşların Dili', author: 'Ada Örnek', page: '', quote: 'kanat', note: '', tags: ['gök'], date: '2026-12-08', ...o });
const stored = (s) => JSON.parse(s.m.get(STORE_KEY)).quotes;
const P1 = '20261209T100000Z-aaaa';
const P2 = '20261209T100001Z-bbbb';

// ---------- R34 validation ----------
test('R34: a picture-only quote passes; nothing at all fails with the new R5 text', () => {
  const ok = validateInput({ title: 'Kuşların Dili', quote: '', note: '', date: '2026-12-08', pics: [P1] });
  assert.equal(ok.ok, true);
  assert.deepEqual(ok.fields.pics, [P1]);
  const bad = validateInput({ title: 'Kuşların Dili', quote: ' ', note: '', date: '2026-12-08', pics: [] });
  assert.deepEqual(bad.errors, ['Alıntı, not veya görsel gerekli.']);
  const none = validateInput({ title: 'Kuşların Dili', quote: '', note: '', date: '2026-12-08' });
  assert.deepEqual(none.errors, ['Alıntı, not veya görsel gerekli.']);
  assert.equal('pics' in validateInput(F()).fields, false, 'no pics sent, no pics key');
});

test('R34: the limit helper refuses a fifth picture and a repeated one', () => {
  let list = [];
  for (const id of ['a', 'b', 'c', 'd']) list = addPic(list, id);
  assert.deepEqual(list, ['a', 'b', 'c', 'd']);
  assert.equal(MAX_PICS, 4);
  assert.equal(addPic(list, 'e'), null);
  assert.equal(addPic(['a'], 'a'), null);
});

test('B2: validateInput dedups first, keeps strings only, at most 4', () => {
  assert.deepEqual(cleanPics(['a', 'b', 'a', 5, 'c', '', 'd', 'e']), ['a', 'b', 'c', 'd']);
  const r = validateInput({ ...F(), pics: ['x', 'x', 'y'] });
  assert.deepEqual(r.fields.pics, ['x', 'y']);
});

test('R35: picIds shows a malformed value as no pictures', () => {
  assert.deepEqual(picIds({ pics: 'abc' }), []);
  assert.deepEqual(picIds({ pics: ['a', 3] }), []);
  assert.deepEqual(picIds({}), []);
  assert.deepEqual(picIds({ pics: ['a', 'a', 'b'] }), ['a', 'b']);
});

// ---------- R35 stored shape ----------
test('R35: key order puts pics after edited; an empty array writes no key', () => {
  const q = makeQuote({ ...F(), pics: [P1] }, 'id1', '', { zz: 1 });
  assert.deepEqual(Object.keys(q), ['id', 'title', 'author', 'page', 'quote', 'note', 'tags', 'date', 'edited', 'pics', 'zz']);
  const s = fake();
  const st = mk(s);
  st.add({ ...F(), pics: [] });
  assert.equal('pics' in stored(s)[0], false);
});

test('R35: pics survives an update of other fields, an unchanged edit and an import', () => {
  const s = fake();
  const st = mk(s);
  const { quote } = st.add({ ...F(), pics: [P1, P2] });
  assert.deepEqual(stored(s)[0].pics, [P1, P2]);
  const before = s.m.get(STORE_KEY);
  assert.equal(st.update(quote.id, F()).unchanged, true, 'form without pics, same text');
  assert.equal(st.update(quote.id, { ...F(), pics: [P1, P2] }).unchanged, true, 'same pics');
  assert.equal(s.m.get(STORE_KEY), before);
  st.update(quote.id, F({ note: 'yeni not' }));
  assert.deepEqual(stored(s)[0].pics, [P1, P2]);
  assert.deepEqual(Object.keys(stored(s)[0]).slice(-2), ['edited', 'pics']);
  const s2 = fake();
  const r = mk(s2).importQuotes(stored(s));
  assert.equal(r.added, 1);
  assert.deepEqual(stored(s2)[0].pics, [P1, P2]);
});

test('R35 / R22: a change of pictures alone is written and stamps edited; an empty array deletes the key', () => {
  const s = fake();
  const { quote } = mk(s).add({ ...F(), pics: [P1] });
  const r = mk(s, '2026-12-10T08:30:00Z').update(quote.id, { ...F(), pics: [P1, P2] });
  assert.equal(r.unchanged, undefined);
  assert.deepEqual(stored(s)[0].pics, [P1, P2]);
  assert.equal(stored(s)[0].edited, '2026-12-10T08:30:00Z');
  mk(s, '2026-12-11T08:30:00Z').update(quote.id, { ...F(), pics: [] });
  assert.equal('pics' in stored(s)[0], false);
  assert.equal(stored(s)[0].edited, '2026-12-11T08:30:00Z');
});

test('R35: a malformed pics is kept on a text-only change and replaced only when pictures change', () => {
  for (const bad of ['abc', ['a', 5]]) {
    const q = { ...makeQuote(F(), '20261201T000000Z-zzzz', ''), pics: bad };
    const s = fake(JSON.stringify({ version: 2, quotes: [q], books: [] }));
    const st = mk(s);
    st.update(q.id, F({ quote: 'değişti' }));
    assert.deepEqual(stored(s)[0].pics, bad);
    st.update(q.id, { ...F({ quote: 'değişti' }), pics: [P1] });
    assert.deepEqual(stored(s)[0].pics, [P1]);
  }
});

test('R35 / R22: a v2 quote without pics keeps its whole store text on a text-only edit with no pics sent', () => {
  const v2 = JSON.stringify({ version: 2, quotes: [
    { id: '20261201T080000Z-zzzz', title: 'Kuşların Dili', author: 'Ada Örnek', page: '3', quote: 'kanat', note: '', tags: ['gök'], date: '2026-12-01', edited: '' },
    { id: '20261202T080000Z-yyyy', title: 'İçimizdeki Şeytan', author: '', page: '', quote: 'ılık', note: 'n', tags: [], date: '2026-12-02', edited: '' },
  ], books: [] }, null, 2) + '\n';
  const s = fake(v2);
  const st = mk(s);
  const same = st.update('20261201T080000Z-zzzz', F({ page: '3', date: '2026-12-01' }));
  assert.equal(same.unchanged, true);
  assert.equal(s.m.get(STORE_KEY), v2, 'no write when nothing changed');
  st.update('20261201T080000Z-zzzz', F({ page: '4', date: '2026-12-01' }));
  const [a, b] = stored(s);
  assert.equal('pics' in a, false);
  assert.deepEqual(Object.keys(a), ['id', 'title', 'author', 'page', 'quote', 'note', 'tags', 'date', 'edited']);
  assert.deepEqual(b, JSON.parse(v2).quotes[1], 'the other quote is untouched');
});

test('B2: sameFields treats a missing key as [] and compares element by element', () => {
  const q = makeQuote(F(), 'x', '');
  assert.equal(sameFields(q, { ...F(), pics: [] }), true);
  assert.equal(sameFields({ ...q, pics: ['a', 'b'] }, { ...F(), pics: ['b', 'a'] }), false);
  assert.equal(sameFields({ ...q, pics: 'a' }, { ...F(), pics: [] }), false);
});

test('B5: two writers on one quote pics: the later save wins', () => {
  const s = fake();
  const { quote } = mk(s).add({ ...F(), pics: [P1] });
  const t1 = mk(s);
  const t2 = mk(s);
  t1.update(quote.id, { ...F(), pics: [P1, P2] });
  t2.update(quote.id, { ...F(), pics: [P2] });
  assert.deepEqual(stored(s)[0].pics, [P2]);
});

// ---------- B3 import ----------
test('B3: import accepts a picture-only quote; a pics of wrong type does not count', () => {
  const s = fake();
  const base = { title: 'Kuşların Dili', author: '', page: '', quote: '', note: '', tags: ['harita'], date: '2026-12-08', edited: '' };
  const r = mk(s).importQuotes([
    { ...base, id: 'i1', pics: [P1] },
    { ...base, id: 'i2', pics: [] },
    { ...base, id: 'i3', pics: [5] },
  ]);
  assert.equal(r.added, 1);
  assert.equal(r.rejected, 2);
  assert.deepEqual(stored(s)[0].pics, [P1]);
});

test('B3 / R33: import over an existing quote carrying pics keeps the store quote', () => {
  const s = fake();
  const { quote } = mk(s).add({ ...F(), pics: [P1] });
  const r = mk(s).importQuotes([{ ...quote, quote: 'başka', pics: [P2] }]);
  assert.equal(r.added, 0);
  assert.equal(stored(s)[0].quote, 'kanat');
  assert.deepEqual(stored(s)[0].pics, [P1]);
});

test('B9: a picture-only quote through JSON export, import and search (title and tag)', () => {
  const s = fake();
  mk(s).add({ title: 'Anlam Atlası', author: 'Can Deneme', page: '', quote: '', note: '', tags: ['harita'], date: '2026-12-08', pics: [P1] });
  const json = toJson(mk(s).snapshot().quotes);
  const p = parseStore(json);
  const s2 = fake();
  assert.equal(mk(s2).importQuotes(p.quotes, p.books).added, 1);
  const quotes = mk(s2).snapshot().quotes;
  assert.deepEqual(quotes[0].pics, [P1]);
  assert.equal(searchQuotes(quotes, 'atlası').quotes.length, 1);
  assert.equal(searchQuotes(quotes, 'harita').quotes.length, 1);
  assert.equal(searchQuotes(quotes, '', 'harita').quotes.length, 1);
});

test('R30: pictures of a done book are not in the list helpers', () => {
  const s = fake();
  const st = mk(s);
  st.add({ ...F({ title: 'Bitti Kitap' }), pics: [P1] });
  st.add({ ...F({ title: 'Açık Kitap' }), pics: [P2] });
  st.setStatus(bookKey({ title: 'Bitti Kitap', author: 'Ada Örnek' }), 'done', '2026-12-09');
  const snap = st.snapshot();
  const open = openQuotes(snap.quotes, snap.books);
  for (const view of ['notlar', 'kitap', 'tarih', 'etiket']) {
    assert.deepEqual(flatten(view, open, snap.books).flatMap(picIds), [P2], view);
  }
  assert.deepEqual(groupByBook(open, snap.books).flatMap((g) => g.quotes.flatMap(picIds)), [P2]);
});

// ---------- B8 backup ----------
test('B8: the store text is copied once to yedek-s6 and never overwritten', () => {
  const s = fake('{"version":2,"quotes":[],"books":[]}\n');
  assert.equal(backupOnce(s, 6), 'written');
  const k = STORE_KEY + '.yedek-s6';
  assert.equal(s.m.get(k), '{"version":2,"quotes":[],"books":[]}\n');
  mk(s).add(F());
  assert.equal(backupOnce(s, 6), 'present');
  assert.equal(s.m.get(k), '{"version":2,"quotes":[],"books":[]}\n');
  const empty = fake();
  assert.equal(backupOnce(empty, 6), 'empty');
  assert.equal(empty.m.size, 0);
  assert.equal(backupOnce({ getItem() { throw new Error('x'); } }, 6), 'error');
});

test('B8: app.js calls the backup before the store with the shell version', () => {
  const app = readFileSync(new URL('../app.js', import.meta.url), 'utf8');
  const shell = JSON.parse(readFileSync(new URL('../shell.json', import.meta.url), 'utf8'));
  const v = /const SHELL_VERSION = (\d+);/.exec(app);
  assert.ok(v);
  assert.equal(Number(v[1]), shell.version);
  assert.ok(app.indexOf('backupOnce(storage, SHELL_VERSION)') < app.indexOf('createStore(storage)'));
  assert.ok(shell.files.includes('./src/picstore.js'));
});

// ---------- picture store (fakes) ----------
const err = (name) => Object.assign(new Error(name), { name });

test('B5: a key collision draws a new id, at most 3 tries', async () => {
  const seen = [];
  let k = 0;
  const newId = (tried) => { const id = 'id' + (++k); assert.ok(!tried.has(id)); return id; };
  const r = await addWithRetry(async (id) => { seen.push(id); if (seen.length < 3) throw err('ConstraintError'); }, newId);
  assert.deepEqual(r, { ok: true, id: 'id3' });
  assert.deepEqual(seen, ['id1', 'id2', 'id3']);
  let calls = 0;
  const r2 = await addWithRetry(async () => { calls++; throw err('ConstraintError'); }, newId);
  assert.deepEqual(r2, { ok: false, reason: 'error' });
  assert.equal(calls, 3);
});

test('R40: a write that throws attaches nothing; quota is "full", others "error"', async () => {
  let calls = 0;
  const r = await addWithRetry(async () => { calls++; throw err('QuotaExceededError'); }, () => 'x');
  assert.deepEqual(r, { ok: false, reason: 'full' });
  assert.equal(calls, 1);
  assert.deepEqual(await addWithRetry(async () => { throw new Error('boom'); }, () => 'x'), { ok: false, reason: 'error' });
});

test('B6: a connection error reopens once, then fails; a request error does not reopen', async () => {
  let opens = 0;
  let resets = 0;
  const conn = { get: async () => ++opens, reset: () => { resets++; } };
  let runs = 0;
  assert.equal(await withReopen(conn, async (db) => { runs++; if (db === 1) throw err('InvalidStateError'); return 'ok'; }), 'ok');
  assert.equal(resets, 1);
  await assert.rejects(withReopen(conn, async () => { throw err('UnknownError'); }), { name: 'UnknownError' });
  assert.equal(resets, 2);
  await assert.rejects(withReopen(conn, async () => { throw err('ConstraintError'); }), { name: 'ConstraintError' });
  assert.equal(resets, 2);
  assert.equal(isConnectionError(err('QuotaExceededError')), false);
  void runs;
});

test('R39 / §5: a record whose blob is not a Blob is missing; thumb falls back to blob', () => {
  const b = new Blob(['x']);
  const t = new Blob(['t']);
  assert.deepEqual(picResult(undefined, 'thumb'), { status: 'missing' });
  assert.deepEqual(picResult({ id: 'a', blob: 'text' }, 'full'), { status: 'missing' });
  assert.equal(picResult({ blob: b, thumb: t }, 'thumb').blob, t);
  assert.equal(picResult({ blob: b, thumb: t }, 'full').blob, b);
  assert.equal(picResult({ blob: b }, 'thumb').blob, b);
});

function fakeBackend(opts = {}) {
  const recs = new Map();
  return {
    recs,
    ready: async () => { if (opts.down) throw new Error('down'); return true; },
    add: async (rec) => {
      if (opts.addThrows) throw err(opts.addThrows);
      if (recs.has(rec.id)) throw err('ConstraintError');
      recs.set(rec.id, rec);
    },
    get: async (id) => { if (opts.getThrows) throw new Error('read'); return recs.get(id); },
  };
}
const fakeShrink = async (file, max) => ({ blob: new Blob([`${max}`]), w: Math.min(max, 1600), h: 1200 });

test('R37 / R45: addPicture writes { id, blob, thumb, w, h, created } and asks persist once', async () => {
  const be = fakeBackend();
  let asked = 0;
  const ps = createPicStore({ backend: be, shrink: fakeShrink, clock: () => new Date('2026-12-09T14:12:06.500Z'), random: rnd, storage: { persist: async () => { asked++; return true; } } });
  assert.equal(await ps.available(), true);
  const a = await ps.addPicture(new Blob(['photo']));
  const b = await ps.addPicture(new Blob(['photo2']));
  assert.equal(a.ok && b.ok, true);
  assert.match(a.id, /^20261209T141206Z-p\d{3}$/);
  const rec = be.recs.get(a.id);
  assert.deepEqual(Object.keys(rec), ['id', 'blob', 'thumb', 'w', 'h', 'created']);
  assert.equal(rec.created, '2026-12-09T14:12:06Z');
  assert.equal(await rec.thumb.text(), '160');
  assert.equal(asked, 1);
  assert.equal((await ps.getFull(a.id)).status, 'ok');
  assert.equal((await ps.getThumb('20200101T000000Z-none')).status, 'missing');
});

test('B5: addPicture retries a colliding id with a new one', async () => {
  const be = fakeBackend();
  const ids = ['dup1', 'dup1', 'dup2'];
  be.recs.set('20261209T100000Z-dup1', {});
  const ps = createPicStore({ backend: be, shrink: fakeShrink, clock: () => new Date('2026-12-09T10:00:00Z'), random: () => ids.shift() });
  const r = await ps.addPicture(new Blob(['x']));
  assert.deepEqual(r, { ok: true, id: '20261209T100000Z-dup2' });
});

test('R40: store down, write failure, decode failure and read error', async () => {
  let asked = 0;
  const storage = { persist: async () => { asked++; } };
  assert.equal(await createPicStore({ backend: fakeBackend({ down: true }) }).available(), false);
  const full = createPicStore({ backend: fakeBackend({ addThrows: 'QuotaExceededError' }), shrink: fakeShrink, storage });
  assert.deepEqual(await full.addPicture(new Blob(['x'])), { ok: false, reason: 'full' });
  assert.equal(asked, 0, 'no persist without a successful write');
  const dec = createPicStore({ backend: fakeBackend(), shrink: async () => { throw new Error('Bu görsel açılamadı'); } });
  assert.deepEqual(await dec.addPicture(new Blob(['x'])), { ok: false, reason: 'decode' });
  const rd = createPicStore({ backend: fakeBackend({ getThrows: true }) });
  assert.deepEqual(await rd.getThumb('a'), { status: 'error' });
});

test('R40 / R45 / R34 texts and the picker in the app; the slice 1 probe is gone', () => {
  const app = readFileSync(new URL('../app.js', import.meta.url), 'utf8');
  const css = readFileSync(new URL('../style.css', import.meta.url), 'utf8');
  for (const t of ['Görsel ekle', 'Görseller bu tarayıcıda saklanamıyor', 'Görsel kaydedilemedi: yer yok; dışa aktar',
    'Bu görsel açılamadı', 'görsel yok', 'görsel okunamadı', 'Kalıcı depolama: ', "'Kaldır'", "'Kapat'"]) {
    assert.ok(app.includes(t), t);
  }
  assert.ok(app.includes("accept: 'image/*'"));
  assert.ok(!/capture['"]?\s*:/.test(app), 'no capture attribute');
  assert.ok(!/probe[A-Z]|PROBE_DB|Görsel denemesi|'deneme'/.test(app));
  // The only trace left of the probe: its test database is removed at start (B6).
  assert.deepEqual(app.match(/[^\n]*notal-deneme[^\n]*/g), ["try { if (typeof indexedDB !== 'undefined') indexedDB.deleteDatabase('notal-deneme'); } catch { /* slice 1 test data only (B6) */ }"]);
  assert.ok(!css.includes('.probe'));
  assert.equal(DB_NAME, 'notal-gorseller');
  assert.equal(DB_VERSION, 1);
  const src = readFileSync(new URL('../src/picstore.js', import.meta.url), 'utf8');
  assert.ok(src.includes("createObjectStore('pics', { keyPath: 'id' })"));
  assert.ok(src.includes("createObjectStore('covers', { keyPath: 'key' })"));
  assert.ok(src.includes('st.add(rec)'));
  // Slice 3: `put` and `delete` appear only on the `covers` store; a `pics` record is never replaced or deleted.
  for (const line of src.split('\n').filter((l) => /\.(put|delete)\(/.test(l))) assert.ok(line.includes("'covers'"), line);
});

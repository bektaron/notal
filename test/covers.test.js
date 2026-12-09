// Slice 3 of docs/design-pictures.md: covers (R36, R37 `covers`, R38 cover size, R40; B5, B7, B8).
// Invented fixtures only; no browser store is touched.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createPicStore } from '../src/picstore.js';
import { COVER_MAX, THUMB_MAX } from '../src/pics.js';
import { bookKey } from '../src/books.js';
import { backupOnce, STORE_KEY } from '../src/store.js';

const err = (name) => Object.assign(new Error(name), { name });

function fakeBackend(opts = {}) {
  const recs = new Map();
  const covers = new Map();
  const log = [];
  return {
    recs, covers, log,
    ready: async () => true,
    add: async (rec) => {
      log.push('add ' + rec.id);
      if (recs.has(rec.id)) throw err('ConstraintError');
      recs.set(rec.id, rec);
    },
    get: async (id) => recs.get(id),
    putCover: async (rec) => {
      log.push('put ' + rec.key);
      if (opts.putThrows) throw err(opts.putThrows);
      covers.set(rec.key, { ...rec });
    },
    getCover: async (key) => { if (opts.getCoverThrows) throw err('UnknownError'); return covers.get(key); },
    deleteCover: async (key) => { log.push('delete ' + key); if (opts.deleteThrows) throw err('UnknownError'); covers.delete(key); },
  };
}
const sizes = [];
const fakeShrink = async (file, max) => { sizes.push(max); return { blob: new Blob([`${max}`]), w: Math.min(max, 533), h: Math.min(max, 800) }; };
let n = 0;
const mk = (be, opts = {}) => createPicStore({ backend: be, shrink: fakeShrink, clock: () => new Date('2026-12-09T14:12:06Z'), random: () => 'c' + String(++n).padStart(3, '0'), ...opts });
const K = bookKey({ title: 'Kuşların Dili', author: 'Ada Örnek' });

test('R36 / B5: setCover writes the picture first, at cover size, then the covers record', async () => {
  const be = fakeBackend();
  sizes.length = 0;
  const r = await mk(be).setCover(K, new Blob(['photo']));
  assert.equal(r.ok, true);
  assert.deepEqual(be.log, ['add ' + r.id, 'put ' + K]);
  assert.deepEqual(sizes, [COVER_MAX, THUMB_MAX]);
  assert.deepEqual(Object.keys(be.recs.get(r.id)), ['id', 'blob', 'thumb', 'w', 'h', 'created']);
  assert.equal(await be.recs.get(r.id).blob.text(), '800');
  assert.deepEqual(be.covers.get(K), { key: K, pic: r.id });
  assert.deepEqual(await mk(be).getCover(K), { status: 'ok', pic: r.id });
});

test('B5 / R37: a second setCover replaces the link (later wins) and leaves the first picture record', async () => {
  const be = fakeBackend();
  const ps = mk(be);
  const a = await ps.setCover(K, new Blob(['one']));
  const b = await ps.setCover(K, new Blob(['two']));
  assert.notEqual(a.id, b.id);
  assert.deepEqual(await ps.getCover(K), { status: 'ok', pic: b.id });
  assert.ok(be.recs.has(a.id) && be.recs.has(b.id));
  assert.equal(be.covers.size, 1);
});

test('R37: removeCover deletes only the covers record', async () => {
  const be = fakeBackend();
  const ps = mk(be);
  const a = await ps.setCover(K, new Blob(['one']));
  const other = bookKey({ title: 'Başka Kitap', author: '' });
  await ps.setCover(other, new Blob(['two']));
  assert.deepEqual(await ps.removeCover(K), { ok: true });
  assert.deepEqual(await ps.getCover(K), { status: 'missing' });
  assert.equal((await ps.getCover(other)).status, 'ok');
  assert.ok(be.recs.has(a.id), 'the picture stays');
  assert.equal((await ps.getFull(a.id)).status, 'ok');
  assert.deepEqual(await mk(fakeBackend({ deleteThrows: true })).removeCover(K), { ok: false });
});

test('R40: a failing covers put reports failure and keeps the picture', async () => {
  for (const [name, reason] of [['UnknownError', 'error'], ['QuotaExceededError', 'full']]) {
    const be = fakeBackend({ putThrows: name });
    const r = await mk(be).setCover(K, new Blob(['x']));
    assert.deepEqual(r, { ok: false, reason });
    assert.equal(be.recs.size, 1, 'the picture record stays');
    assert.equal(be.covers.size, 0);
  }
});

test('R40: an undecodable cover writes nothing', async () => {
  const be = fakeBackend();
  const ps = createPicStore({ backend: be, shrink: async () => { throw new Error('Bu görsel açılamadı'); } });
  assert.deepEqual(await ps.setCover(K, new Blob(['x'])), { ok: false, reason: 'decode' });
  assert.equal(be.log.length, 0);
});

test('B7: getCover missing, malformed and read error', async () => {
  const be = fakeBackend();
  const ps = mk(be);
  assert.deepEqual(await ps.getCover(K), { status: 'missing' });
  be.covers.set(K, { key: K, pic: 5 });
  assert.deepEqual(await ps.getCover(K), { status: 'missing' });
  assert.deepEqual(await mk(fakeBackend({ getCoverThrows: true })).getCover(K), { status: 'error' });
  // A cover whose picture record is gone: the link reads, the picture is "görsel yok".
  be.covers.set(K, { key: K, pic: '20261209T000000Z-gone' });
  const c = await ps.getCover(K);
  assert.equal(c.status, 'ok');
  assert.deepEqual(await ps.getThumb(c.pic), { status: 'missing' });
});

test('R20 / R36: Turkish letters in the book key resolve to the same cover as their case variants', async () => {
  const be = fakeBackend();
  const ps = mk(be);
  const a = await ps.setCover(bookKey({ title: 'İçimizdeki Şeytan', author: '' }), new Blob(['x']));
  for (const t of ['içimizdeki şeytan', 'İÇİMİZDEKİ ŞEYTAN', 'IÇIMIZDEKI ŞEYTAN']) {
    assert.deepEqual(await ps.getCover(bookKey({ title: t, author: '' })), { status: 'ok', pic: a.id }, t);
  }
  const b = await ps.setCover(bookKey({ title: 'Ilık', author: 'Ada Örnek' }), new Blob(['y']));
  for (const t of ['ılık', 'ILIK', 'ilik', 'İLİK']) {
    assert.deepEqual(await ps.getCover(bookKey({ title: t, author: 'ADA ÖRNEK' })), { status: 'ok', pic: b.id }, t);
  }
  // R36: an edited title is a new key and shows no cover.
  assert.deepEqual(await ps.getCover(bookKey({ title: 'Ilık Rüzgâr', author: 'Ada Örnek' })), { status: 'missing' });
});

test('B8: shell version (7 or later) agrees in shell.json, sw.js and app.js; the store is copied to yedek-s7 once', () => {
  const read = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8');
  const v = JSON.parse(read('shell.json')).version; // slice 4 raised it to 8 (test/zipexport.test.js)
  assert.ok(v >= 7);
  assert.match(read('sw.js'), new RegExp(`const VERSION = ${v};`));
  assert.match(read('app.js'), new RegExp(`const SHELL_VERSION = ${v};`));
  const m = new Map([[STORE_KEY, '{"version":2,"quotes":[],"books":[]}\n']]);
  const s = { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => { m.set(k, v); } };
  assert.equal(backupOnce(s, 7), 'written');
  assert.equal(m.get(STORE_KEY + '.yedek-s7'), '{"version":2,"quotes":[],"books":[]}\n');
  m.set(STORE_KEY, 'changed');
  assert.equal(backupOnce(s, 7), 'present');
  assert.equal(m.get(STORE_KEY + '.yedek-s7'), '{"version":2,"quotes":[],"books":[]}\n');
});

test('R36 / R40 in the app: cover texts, picker without capture, slots only when the store opened', () => {
  const app = readFileSync(new URL('../app.js', import.meta.url), 'utf8');
  for (const t of ['+ Kapak', "'Değiştir'", "'Kaldır'", "'Kapat'", 'görsel yok', 'görsel okunamadı', 'Bu görsel açılamadı',
    'Görsel kaydedilemedi: yer yok; dışa aktar']) assert.ok(app.includes(t), t);
  assert.ok(!/capture['"]?\s*:/.test(app));
  assert.equal((app.match(/coverSlot\(/g) ?? []).length, 3, 'definition, Kitap header, Biten row');
  for (const line of app.split('\n').filter((l) => l.includes('coverSlot(') && !l.includes('function'))) {
    assert.ok(line.includes('S.picsOk ?'), line);
  }
  const yeni = app.slice(app.indexOf('function yeni('), app.indexOf('function save('));
  assert.ok(!yeni.includes('cover'), 'no cover in the Yeni chips');
});

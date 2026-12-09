// Slice 1 of docs/design-pc-import.md: the zip reader and the R58 / G5 / G15 checks. Invented data only;
// every zip is built here in memory, nothing on disk is read.
import test from 'node:test';
import assert from 'node:assert/strict';
import zlib from 'node:zlib';
import { makeZip, crc32 } from '../src/zip.js';
import { readZip, readNotal, isJpeg, MAX_INFLATED } from '../pc/lib/unzip.mjs';

const enc = new TextEncoder();
const crc = (b) => (zlib.crc32 ? zlib.crc32(b) >>> 0 : crc32(b));

// A hand-built zip: each entry { name, data, method = 0 | 8, flag, usize, crc } (overrides for bad cases).
function rawZip(entries, { count } = {}) {
  const items = entries.map((e) => {
    const method = e.method ?? 0;
    const body = method === 8 ? new Uint8Array(zlib.deflateRawSync(e.data)) : e.data;
    return { name: enc.encode(e.name), method, flag: e.flag ?? 0x0800, body, usize: e.usize ?? e.data.length, crc: e.crc ?? crc(e.data) };
  });
  let size = 22;
  for (const it of items) size += 30 + it.name.length + it.body.length + 46 + it.name.length;
  const out = new Uint8Array(size);
  const v = new DataView(out.buffer);
  let p = 0;
  const u16 = (x) => { v.setUint16(p, x, true); p += 2; };
  const u32 = (x) => { v.setUint32(p, x >>> 0, true); p += 4; };
  const put = (b) => { out.set(b, p); p += b.length; };
  for (const it of items) {
    it.off = p;
    u32(0x04034b50); u16(20); u16(it.flag); u16(it.method); u16(0); u16(0);
    u32(it.crc); u32(it.body.length); u32(it.usize); u16(it.name.length); u16(0);
    put(it.name); put(it.body);
  }
  const cd = p;
  for (const it of items) {
    u32(0x02014b50); u16(20); u16(20); u16(it.flag); u16(it.method); u16(0); u16(0);
    u32(it.crc); u32(it.body.length); u32(it.usize); u16(it.name.length); u16(0); u16(0); u16(0); u16(0); u32(0); u32(it.off);
    put(it.name);
  }
  const n = count ?? items.length;
  const cdSize = p - cd;
  u32(0x06054b50); u16(0); u16(0); u16(n); u16(n); u32(cdSize); u32(cd); u16(0);
  return out;
}

const q = (o) => ({ id: '20261201T100000Z-aaaa', title: 'Kuğu', author: 'İlkay Işık', page: '', quote: 'x', note: '', tags: [], date: '2026-12-01', edited: '', ...o });
const json = (quotes, version = 2) => enc.encode(JSON.stringify({ version, quotes, books: [] }));
const JPG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2]);

test('unzip: our own stored zip reads back', () => {
  const z = makeZip([{ name: 'notal.md', data: enc.encode('> x\n') }, { name: 'notal.json', data: json([q()]) }, { name: 'gorseller/p1.jpg', data: JPG }]);
  const r = readZip(z);
  assert.equal(r.ok, true);
  assert.deepEqual([...r.files.keys()], ['notal.md', 'notal.json', 'gorseller/p1.jpg']);
  assert.deepEqual([...r.files.get('gorseller/p1.jpg')], [...JPG]);
  assert.deepEqual(r.ignored, []);
});

test('unzip: a method-8 entry inflates; a data descriptor flag is accepted with central sizes', () => {
  const data = enc.encode('Şiir: ığüşöç '.repeat(50));
  const r = readZip(rawZip([{ name: 'notal.md', data, method: 8, flag: 0x0808 }]));
  assert.equal(r.ok, true);
  assert.equal(new TextDecoder().decode(r.files.get('notal.md')), 'Şiir: ığüşöç '.repeat(50));
});

test('unzip: bad names reject the zip', () => {
  for (const [name, why] of [['../x', '..'], ['gorseller/..x.jpg', '..'], ['gorseller\\a.jpg', 'Ters bölü'], ['/notal.json', 'Mutlak'], ['C:/notal.json', 'Mutlak']]) {
    const r = readZip(rawZip([{ name, data: enc.encode('x') }]));
    assert.equal(r.ok, false, name);
    assert.match(r.reason, new RegExp(why), name);
  }
  const dup = readZip(rawZip([{ name: 'notal.md', data: enc.encode('a') }, { name: 'notal.md', data: enc.encode('b') }]));
  assert.equal(dup.ok, false);
  assert.match(dup.reason, /Aynı ad/);
});

test('unzip: unknown entries and directory entries are ignored and listed, never read', () => {
  const r = readZip(rawZip([
    { name: 'gorseller/', data: new Uint8Array(0) },
    { name: 'oku-beni.txt', data: enc.encode('x') },
    { name: 'gorseller/alt/p.jpg', data: JPG },
    { name: 'gorseller/p.png', data: JPG },
    { name: 'notal.json', data: json([q()]) },
  ]));
  assert.equal(r.ok, true);
  assert.deepEqual(r.ignored, ['gorseller/', 'oku-beni.txt', 'gorseller/alt/p.jpg', 'gorseller/p.png']);
  assert.deepEqual([...r.files.keys()], ['notal.json']);
});

test('G15: an encrypted entry, an unknown method and more than 5000 entries reject the zip', () => {
  assert.match(readZip(rawZip([{ name: 'notal.md', data: enc.encode('x'), flag: 0x0801 }])).reason, /Şifreli/);
  assert.match(readZip(rawZip([{ name: 'notal.md', data: enc.encode('x'), method: 12 }])).reason, /sıkıştırma/);
  const many = Array.from({ length: 5001 }, (_, i) => ({ name: `x/${i}`, data: new Uint8Array(0) }));
  assert.match(readZip(rawZip(many)).reason, /5001/);
  const ok = Array.from({ length: 5000 }, (_, i) => ({ name: `x/${i}`, data: new Uint8Array(0) }));
  assert.equal(readZip(rawZip(ok)).ok, true);
});

test('unzip: a wrong CRC or size rejects the zip', () => {
  assert.match(readZip(rawZip([{ name: 'notal.md', data: enc.encode('abc'), crc: 1 }])).reason, /CRC/);
  assert.match(readZip(rawZip([{ name: 'notal.md', data: enc.encode('abc'), method: 8, usize: 2 }])).reason, /boyut/);
  assert.equal(readZip(enc.encode('not a zip at all, just text here')).ok, false);
});

test('R58: inflated bytes exactly 120 MB pass, one byte over stops the import', () => {
  const head = json([q()]);
  const big = Buffer.alloc(MAX_INFLATED - head.length);
  big[0] = 0xff; big[1] = 0xd8; big[2] = 0xff;
  const exact = readZip(rawZip([{ name: 'notal.json', data: head }, { name: 'gorseller/p.jpg', data: big, method: 8 }]));
  assert.equal(exact.ok, true);
  assert.equal(exact.inflated, MAX_INFLATED);
  const over = Buffer.alloc(MAX_INFLATED - head.length + 1);
  const r = readZip(rawZip([{ name: 'notal.json', data: head }, { name: 'gorseller/p.jpg', data: over, method: 8 }]));
  assert.equal(r.ok, false);
  assert.match(r.reason, /120 MB/);
  // the same limit for a stored entry
  assert.match(readZip(rawZip([{ name: 'notal.json', data: head }, { name: 'gorseller/q.jpg', data: enc.encode('xy') }]), { maxInflated: head.length + 1 }).reason, /120 MB/);
});

test('R58: notal.json must parse with version 1 or 2', () => {
  const zipOf = (bytes) => makeZip([{ name: 'notal.json', data: bytes }]);
  assert.equal(readNotal(zipOf(json([q()], 1))).ok, true);
  assert.equal(readNotal(zipOf(json([q()], 2))).ok, true);
  assert.match(readNotal(zipOf(json([q()], 3))).reason, /yeni/);
  assert.match(readNotal(zipOf(enc.encode('{"version":2,"quotes":[}'))).reason, /okunamadı/);
  assert.match(readNotal(makeZip([{ name: 'notal.md', data: enc.encode('x') }])).reason, /notal.json yok/);
});

test('R58 ids: valid, invalid (İ, space, ^, too long), duplicate in one zip', () => {
  const list = [
    q({ id: '20261201T100000Z-ab12' }),
    q({ id: '20261201T100000Z-abİ2' }),
    q({ id: '20261201T100000Z-ab 2' }),
    q({ id: '20261201T100000Z-ab^2' }),
    q({ id: '20261201T100000Z-ab123' }),
    q({ id: '20261201T100000Z-ab12', quote: 'ikinci' }),
    q({ id: '20261201t100000z-cd34' }),
  ];
  const r = readNotal(makeZip([{ name: 'notal.json', data: json(list) }]));
  assert.equal(r.ok, true);
  assert.deepEqual(r.quotes.map((x) => x.id), ['20261201T100000Z-ab12']);
  assert.deepEqual(r.rejected.map((x) => [x.quote.id, x.reason]), [
    ['20261201T100000Z-abİ2', 'geçersiz kimlik'],
    ['20261201T100000Z-ab 2', 'geçersiz kimlik'],
    ['20261201T100000Z-ab^2', 'geçersiz kimlik'],
    ['20261201T100000Z-ab123', 'geçersiz kimlik'],
    ['20261201T100000Z-ab12', 'aynı kimlik ikinci kez'],
    ['20261201t100000z-cd34', 'geçersiz kimlik'],
  ]);
  assert.equal(r.scopeQuotes.length, 7);
});

test('R58: a picture or cover that is not a JPEG is kept as null (treated as missing)', () => {
  const r = readNotal(makeZip([
    { name: 'notal.json', data: json([q()]) },
    { name: 'gorseller/good.jpg', data: JPG },
    { name: 'gorseller/bad.jpg', data: enc.encode('GIF89a') },
    { name: 'kapak/kugu.jpg', data: enc.encode('PNG') },
  ]));
  assert.deepEqual([...r.pics.get('good')], [...JPG]);
  assert.equal(r.pics.get('bad'), null);
  assert.equal(r.covers.get('kugu'), null);
  assert.equal(isJpeg(new Uint8Array([0xff, 0xd8])), false);
});

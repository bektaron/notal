// R41 zip writer (design-pictures slice 1). Invented entries only; the bytes are parsed back here.
import test from 'node:test';
import assert from 'node:assert/strict';
import { crc32, dosDateTime, makeZip } from '../src/zip.js';

const enc = new TextEncoder();
const dec = new TextDecoder('utf-8', { fatal: true });

function parse(zip) {
  const v = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
  const eocd = zip.length - 22;
  assert.equal(v.getUint32(eocd, true), 0x06054b50);
  const count = v.getUint16(eocd + 10, true);
  assert.equal(v.getUint16(eocd + 8, true), count);
  const cdSize = v.getUint32(eocd + 12, true);
  const cdOff = v.getUint32(eocd + 16, true);
  assert.equal(cdOff + cdSize, eocd, 'central directory ends where the end record starts');
  const out = [];
  let p = cdOff;
  let expectLocal = 0;
  for (let i = 0; i < count; i++) {
    assert.equal(v.getUint32(p, true), 0x02014b50);
    const flag = v.getUint16(p + 8, true);
    const method = v.getUint16(p + 10, true);
    const crc = v.getUint32(p + 16, true);
    const csize = v.getUint32(p + 20, true);
    const usize = v.getUint32(p + 24, true);
    const nlen = v.getUint16(p + 28, true);
    const off = v.getUint32(p + 42, true);
    const name = dec.decode(zip.subarray(p + 46, p + 46 + nlen));
    assert.equal(flag & 0x0800, 0x0800, 'UTF-8 flag');
    assert.equal(method, 0);
    assert.equal(off, expectLocal, 'local header offset');
    // local header agrees with the central entry
    assert.equal(v.getUint32(off, true), 0x04034b50);
    assert.equal(v.getUint16(off + 6, true) & 0x0800, 0x0800);
    assert.equal(v.getUint16(off + 8, true), 0);
    assert.equal(v.getUint32(off + 14, true), crc);
    assert.equal(v.getUint32(off + 18, true), csize);
    assert.equal(v.getUint32(off + 22, true), usize);
    const lnlen = v.getUint16(off + 26, true);
    const lxlen = v.getUint16(off + 28, true);
    assert.equal(dec.decode(zip.subarray(off + 30, off + 30 + lnlen)), name);
    const dataStart = off + 30 + lnlen + lxlen;
    const data = zip.subarray(dataStart, dataStart + csize);
    assert.equal(csize, usize);
    assert.equal(crc32(data), crc);
    out.push({ name, data, time: v.getUint16(off + 10, true), date: v.getUint16(off + 12, true) });
    expectLocal = dataStart + csize;
    p += 46 + nlen + v.getUint16(p + 30, true) + v.getUint16(p + 32, true);
  }
  assert.equal(expectLocal, cdOff, 'central directory follows the last file');
  assert.equal(p, eocd);
  return out;
}

test('R41 crc32: check value and empty input', () => {
  assert.equal(crc32(enc.encode('123456789')), 0xcbf43926);
  assert.equal(crc32(new Uint8Array(0)), 0);
});

test('R41 dosDateTime from local time', () => {
  const r = dosDateTime(new Date(2026, 11, 9, 14, 12, 6));
  assert.equal(r.date, 23945); // (46 << 9) | (12 << 5) | 9
  assert.equal(r.time, 29059); // (14 << 11) | (12 << 5) | (6 / 2)
});

test('R41 fixed header fields: version 20, no extra, no comment, zero attributes', () => {
  const z = makeZip([{ name: 'a.md', data: enc.encode('x') }], new Date(2026, 11, 9));
  const v = new DataView(z.buffer, z.byteOffset, z.byteLength);
  assert.equal(v.getUint16(4, true), 20); // local: version needed
  assert.equal(v.getUint16(6, true), 0x0800); // local: UTF-8 flag
  assert.equal(v.getUint16(28, true), 0); // local: extra length
  const c = 30 + 4 + 1; // central entry follows the one local entry
  assert.equal(v.getUint32(c, true), 0x02014b50);
  assert.equal(v.getUint16(c + 4, true), 20); // version made by
  assert.equal(v.getUint16(c + 6, true), 20); // version needed
  assert.equal(v.getUint16(c + 30, true), 0); // extra length
  assert.equal(v.getUint16(c + 32, true), 0); // comment length
  assert.equal(v.getUint16(c + 34, true), 0); // disk number
  assert.equal(v.getUint16(c + 36, true), 0); // internal attributes
  assert.equal(v.getUint32(c + 38, true), 0); // external attributes
  assert.equal(v.getUint32(c + 42, true), 0); // local header offset
});

test('R41 makeZip with 0 entries is a bare end record', () => {
  const z = makeZip([], new Date(2026, 11, 9));
  assert.equal(z.length, 22);
  assert.deepEqual(parse(z), []);
});

test('R41 makeZip with 1 and 3 entries round-trips names, data and time', () => {
  const when = new Date(2026, 11, 9, 14, 12, 6);
  const t = dosDateTime(when);
  const one = [{ name: 'deneme.md', data: enc.encode('![](deneme.jpg)\n') }];
  const r1 = parse(makeZip(one, when));
  assert.equal(r1.length, 1);
  assert.equal(r1[0].name, 'deneme.md');
  assert.equal(dec.decode(r1[0].data), '![](deneme.jpg)\n');
  assert.equal(r1[0].time, t.time);
  assert.equal(r1[0].date, t.date);

  const three = [
    { name: 'notal.md', data: enc.encode('# Kitap\n') },
    { name: 'gorseller/a.jpg', data: new Uint8Array([0xff, 0xd8, 0xff, 0, 1, 2, 3, 0xff, 0xd9]) },
    { name: 'bos.txt', data: new Uint8Array(0) },
  ];
  const r3 = parse(makeZip(three, when));
  assert.deepEqual(r3.map((e) => e.name), three.map((e) => e.name));
  r3.forEach((e, i) => assert.deepEqual([...e.data], [...three[i].data]));
});

test('R41 a Turkish name round-trips as UTF-8', () => {
  const name = 'şiir-ığ.md';
  const z = makeZip([{ name, data: enc.encode('x') }], new Date(2026, 11, 9));
  const r = parse(z);
  assert.equal(r[0].name, name);
  assert.equal(enc.encode(name).length > name.length, true);
});

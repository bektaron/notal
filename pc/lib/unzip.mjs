// R58 / G15 zip reader for the PC importer (docs/design-pc-import.md slice 1). Node only; no network.
// Reads the central directory, takes method 0 (stored) and 8 (deflate, via node:zlib), counts inflated bytes
// while inflating, and runs every check of R58 / G15 before the caller writes anything.
import { inflateRawSync } from 'node:zlib';
import { crc32 } from '../../src/zip.js';
import { parseStore } from '../../src/format.js';

export const MAX_INFLATED = 120 * 1024 * 1024; // R58
export const MAX_ENTRIES = 5000; // G15
export const QUOTE_ID = /^\d{8}T\d{6}Z-[0-9a-z]{4}$/; // R58
export const SAFE_ID = /^[0-9A-Za-z_-]{1,64}$/; // G5, the app's SAFE_ID

const dec = new TextDecoder('utf-8', { fatal: true });

export function isJpeg(b) {
  return !!b && b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff;
}

function reject(reason) {
  return { ok: false, reason };
}

// The end-of-central-directory record, searched backwards over a possible comment.
function findEnd(v, len) {
  const stop = Math.max(0, len - 22 - 0xffff);
  for (let p = len - 22; p >= stop; p--) if (v.getUint32(p, true) === 0x06054b50) return p;
  return -1;
}

// Which accepted name an entry has: 'md' | 'json' | 'pic' | 'cover' | null (ignored).
function kindOf(name) {
  if (name === 'notal.md') return 'md';
  if (name === 'notal.json') return 'json';
  if (/^gorseller\/[^/]+\.jpg$/.test(name)) return 'pic';
  if (/^kapak\/[^/]+\.jpg$/.test(name)) return 'cover';
  return null;
}

// bytes: the zip file. Returns
//   { ok:true, files: Map<name, Uint8Array>, ignored: [names] }  or  { ok:false, reason: Turkish text }.
// Only the accepted entries are inflated; ignored ones are listed and never read.
export function readZip(bytes, { maxInflated = MAX_INFLATED, maxEntries = MAX_ENTRIES } = {}) {
  const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const len = u8.length;
  if (len < 22) return reject('Zip değil: dosya çok kısa');
  const v = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  const end = findEnd(v, len);
  if (end < 0) return reject('Zip değil: son kayıt bulunamadı');
  const count = v.getUint16(end + 10, true);
  const cdSize = v.getUint32(end + 12, true);
  const cdOff = v.getUint32(end + 16, true);
  if (v.getUint16(end + 4, true) !== 0 || v.getUint16(end + 6, true) !== 0 || v.getUint16(end + 8, true) !== count) {
    return reject('Zip birden çok parçalı');
  }
  if (count === 0xffff || cdOff === 0xffffffff || cdSize === 0xffffffff) return reject('Zip64 desteklenmiyor');
  if (count > maxEntries) return reject(`Zip'te ${count} kayıt var; sınır ${maxEntries}`);
  if (cdOff + cdSize > end) return reject('Zip bozuk: merkez dizin taşıyor');

  const entries = [];
  const seen = new Set();
  let p = cdOff;
  for (let i = 0; i < count; i++) {
    if (p + 46 > end || v.getUint32(p, true) !== 0x02014b50) return reject('Zip bozuk: merkez dizin kaydı okunamadı');
    const flag = v.getUint16(p + 8, true);
    const method = v.getUint16(p + 10, true);
    const crc = v.getUint32(p + 16, true);
    const csize = v.getUint32(p + 20, true);
    const usize = v.getUint32(p + 24, true);
    const nlen = v.getUint16(p + 28, true);
    const xlen = v.getUint16(p + 30, true);
    const clen = v.getUint16(p + 32, true);
    const off = v.getUint32(p + 42, true);
    if (p + 46 + nlen > end) return reject('Zip bozuk: ad taşıyor');
    let name;
    try {
      name = dec.decode(u8.subarray(p + 46, p + 46 + nlen));
    } catch {
      return reject('Zip bozuk: bir kayıt adı UTF-8 değil');
    }
    p += 46 + nlen + xlen + clen;
    if (flag & 0x0001) return reject(`Şifreli kayıt: ${name}`);
    if (method !== 0 && method !== 8) return reject(`Desteklenmeyen sıkıştırma (${method}): ${name}`);
    if (csize === 0xffffffff || usize === 0xffffffff || off === 0xffffffff) return reject('Zip64 desteklenmiyor');
    if (name === '' || name.startsWith('/') || /^[A-Za-z]:/.test(name)) return reject(`Mutlak yol: ${name}`);
    if (name.includes('..')) return reject(`".." içeren ad: ${name}`);
    if (name.includes('\\')) return reject(`Ters bölü içeren ad: ${name}`);
    if (name.includes('\u0000')) return reject(`Geçersiz ad: ${name}`);
    if (seen.has(name)) return reject(`Aynı ad iki kez: ${name}`);
    seen.add(name);
    entries.push({ name, flag, method, crc, csize, usize, off });
  }

  const files = new Map();
  const ignored = [];
  let total = 0;
  for (const e of entries) {
    if (e.name.endsWith('/') || kindOf(e.name) === null) {
      ignored.push(e.name);
      continue;
    }
    if (e.off + 30 > len || v.getUint32(e.off, true) !== 0x04034b50) return reject(`Zip bozuk: yerel başlık yok: ${e.name}`);
    const start = e.off + 30 + v.getUint16(e.off + 26, true) + v.getUint16(e.off + 28, true);
    if (start + e.csize > len) return reject(`Zip bozuk: veri taşıyor: ${e.name}`);
    const raw = u8.subarray(start, start + e.csize);
    const room = maxInflated - total;
    let data;
    if (e.method === 0) {
      if (e.csize !== e.usize) return reject(`Zip bozuk: boyut tutmuyor: ${e.name}`);
      if (e.usize > room) return reject('Zip açılınca 120 MB sınırını aşıyor');
      data = raw;
    } else {
      try {
        // Counted while inflating: zlib stops at room + 1 bytes, so a bomb never fills memory.
        data = new Uint8Array(inflateRawSync(raw, { maxOutputLength: room + 1 }));
      } catch (err) {
        if (err && (err.code === 'ERR_BUFFER_TOO_LARGE' || err instanceof RangeError)) {
          return reject('Zip açılınca 120 MB sınırını aşıyor');
        }
        return reject(`Zip bozuk: açılamadı: ${e.name}`);
      }
      if (data.length > room) return reject('Zip açılınca 120 MB sınırını aşıyor');
    }
    total += data.length;
    if (data.length !== e.usize) return reject(`Zip bozuk: boyut tutmuyor: ${e.name}`);
    if (crc32(data) !== e.crc) return reject(`Zip bozuk: CRC tutmuyor: ${e.name}`);
    files.set(e.name, data);
  }
  return { ok: true, files, ignored, inflated: total };
}

// R58 on top of readZip: notal.json, quote ids, duplicates, pictures, covers. Returns
//   { ok:true, quotes, scopeQuotes, books, pics: Map<id, Uint8Array|null>, covers: Map<slug, Uint8Array|null>,
//     ignored, rejected: [{ quote, reason }], skipped }
// or { ok:false, reason }. `scopeQuotes` are all readable quotes (the phone's scope, for the D2 cover slug);
// `quotes` are those that pass R58 (valid id, first of its id). A picture or cover value is null when the
// entry is not a JPEG (R58: treated as missing).
export function readNotal(bytes, opts) {
  const z = readZip(bytes, opts);
  if (!z.ok) return z;
  const json = z.files.get('notal.json');
  if (!json) return reject('notal.json yok');
  let text;
  try {
    text = dec.decode(json);
  } catch {
    return reject('notal.json UTF-8 değil');
  }
  const s = parseStore(text.replace(/^﻿/, ''));
  if (s.status === 'newer') return reject('notal.json sürümü bu aktarıcıdan yeni');
  if (s.status !== 'ok') return reject('notal.json okunamadı');
  const version = s.top.version;
  if (version !== 1 && version !== 2) return reject(`notal.json sürümü ${version}`);

  const quotes = [];
  const rejected = [];
  const ids = new Set();
  for (const q of s.quotes) {
    if (!QUOTE_ID.test(q.id)) { rejected.push({ quote: q, reason: 'geçersiz kimlik' }); continue; }
    if (ids.has(q.id)) { rejected.push({ quote: q, reason: 'aynı kimlik ikinci kez' }); continue; }
    ids.add(q.id);
    quotes.push(q);
  }
  const pics = new Map();
  const covers = new Map();
  for (const [name, data] of z.files) {
    if (name.startsWith('gorseller/')) pics.set(name.slice(10, -4), isJpeg(data) ? data : null);
    else if (name.startsWith('kapak/')) covers.set(name.slice(6, -4), isJpeg(data) ? data : null);
  }
  return {
    ok: true, version, quotes, scopeQuotes: s.quotes, books: s.books ?? [], pics, covers,
    ignored: z.ignored, rejected, skipped: s.skipped,
  };
}

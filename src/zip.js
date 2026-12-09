// R41: a minimal zip writer. Method "stored" (no compression), UTF-8 names (flag bit 11). Pure; no network.
// No zip64: every size and offset is a 32-bit field, so the whole file must stay under 4 GB.
// The caller caps the picture bytes at 200 MB (B6), far below that limit.

let TABLE = null;
function table() {
  if (TABLE) return TABLE;
  TABLE = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    TABLE[n] = c >>> 0;
  }
  return TABLE;
}

export function crc32(bytes) {
  const t = table();
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = t[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

// MS-DOS date and time from local time; seconds are stored halved.
export function dosDateTime(d) {
  const year = Math.min(Math.max(d.getFullYear(), 1980), 2107);
  return {
    date: ((year - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate(),
    time: (d.getHours() << 11) | (d.getMinutes() << 5) | Math.floor(d.getSeconds() / 2),
  };
}

const FLAG_UTF8 = 0x0800;

// entries: [{ name: string, data: Uint8Array }]; when: Date used as every file's time.
export function makeZip(entries, when = new Date()) {
  const enc = new TextEncoder();
  const { date, time } = dosDateTime(when);
  const items = entries.map((e) => ({ name: enc.encode(e.name), data: e.data, crc: crc32(e.data) }));
  let localSize = 0;
  let centralSize = 0;
  for (const it of items) {
    localSize += 30 + it.name.length + it.data.length;
    centralSize += 46 + it.name.length;
  }
  const out = new Uint8Array(localSize + centralSize + 22);
  const v = new DataView(out.buffer);
  let p = 0;
  const u16 = (x) => { v.setUint16(p, x, true); p += 2; };
  const u32 = (x) => { v.setUint32(p, x >>> 0, true); p += 4; };
  const put = (b) => { out.set(b, p); p += b.length; };

  for (const it of items) {
    it.offset = p;
    u32(0x04034b50); u16(20); u16(FLAG_UTF8); u16(0); u16(time); u16(date);
    u32(it.crc); u32(it.data.length); u32(it.data.length);
    u16(it.name.length); u16(0);
    put(it.name); put(it.data);
  }
  const cdStart = p;
  for (const it of items) {
    u32(0x02014b50); u16(20); u16(20); u16(FLAG_UTF8); u16(0); u16(time); u16(date);
    u32(it.crc); u32(it.data.length); u32(it.data.length);
    u16(it.name.length); u16(0); u16(0); u16(0); u16(0); u32(0); u32(it.offset);
    put(it.name);
  }
  const cdSize = p - cdStart;
  u32(0x06054b50); u16(0); u16(0); u16(items.length); u16(items.length);
  u32(cdSize); u32(cdStart); u16(0);
  return out;
}

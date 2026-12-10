// docs/design-drive.md slice 1: R82 the Drive setting and key, R84 the send timeout and cap (used by slice 2),
// R85 the slice-1 status lines, R86 the Dene probe, and the A3 measurement. Pure: storage, fetch, random
// source and clock are passed in, so node tests run this with fakes. The only address it talks to is the one
// he saved: his own Apps Script web app.

export const DRIVE_KEY = 'notal.drive';
export const DRIVE_FLAG = 'notal.drive.kuruldu';
export const KEY_LEN = 24;
export const KEY_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
export const MB = 1024 * 1024;
// R84: the zip cap. A3 (his phone, Wi-Fi) passed 10 MB and failed 40 MB; 10 MB minus a quarter. The bridge
// holds the same number in MAX_BYTES.
export const DRIVE_MAX_BYTES = 7.5 * MB;
export const PROBE_TIMEOUT_MS = 15000;
// R80: the bridge's `why` values; any other answer is unreadable.
const WHY = ['anahtar', 'ad', 'tarih', 'zip', 'boyut', 'istek'];

export const DRIVE_MSG = {
  off: 'Drive yedeği kapalı',
  lost: 'Drive: ayar kayboldu, adresi ve anahtarı yeniden gir',
  ok: 'Bağlantı tamam',
  badUrl: 'Adres geçersiz: köprünün /exec ile biten adresini yapıştır',
  badKey: 'Anahtar geçersiz: 24 harf ve rakam olmalı',
  notSaved: 'Kaydedilemedi',
  offline: 'Bağlantı kurulamadı',
  timeout: 'Zaman aşımı',
  unreadable: 'Köprü yanıtı okunamadı',
  notBridge: 'Bu adres NotAl köprüsü değil',
  keyRefused: 'Anahtar reddedildi',
  noRandom: 'Bu tarayıcı güvenli anahtar üretemiyor; anahtar yapılamadı',
};

// R82: crypto.getRandomValues as the default source; rand(n) returns n random bytes, or null when the
// browser has no secure source (crypto exists only on https and localhost).
export function webRandom(n) {
  const c = globalThis.crypto;
  if (!c || typeof c.getRandomValues !== 'function') return null;
  return c.getRandomValues(new Uint8Array(n));
}

// R82: `len` characters of KEY_CHARS. A byte of 248 or more is dropped (248 = 4 × 62), so every character is
// equally likely. No secure source gives null (DRIVE_MSG.noRandom); there is no weaker fallback.
export function makeKey(rand = webRandom, len = KEY_LEN) {
  const limit = 256 - (256 % KEY_CHARS.length);
  let out = '';
  while (out.length < len) {
    const bytes = rand(len - out.length);
    if (!bytes) return null;
    for (const b of bytes) {
      if (b < limit && out.length < len) out += KEY_CHARS[b % KEY_CHARS.length];
    }
  }
  return out;
}

export function validKey(k) {
  return typeof k === 'string' && k.length === KEY_LEN && /^[A-Za-z0-9]+$/.test(k);
}

// R82: the trimmed address when it is an Apps Script web app address over https with no port, user,
// query or fragment; else null.
const EXEC_PATH = /^\/macros\/s\/[A-Za-z0-9_-]+\/exec$/;
export function validUrl(s) {
  if (typeof s !== 'string') return null;
  const t = s.trim();
  let u;
  try { u = new URL(t); } catch { return null; }
  if (u.protocol !== 'https:' || u.hostname !== 'script.google.com' || u.port || u.username || u.password) return null;
  if (u.search || u.hash || t.includes('?') || t.includes('#')) return null;
  if (!EXEC_PATH.test(u.pathname) || u.href !== t) return null;
  return t;
}

// R82 / R85: { status, url, key }. status: 'off' (no address; key may be set), 'on', 'lost' (flag set,
// setting gone, B8), 'bad' (a stored value that is not a valid setting; it is left as it is).
// Unreadable storage counts as off.
export function readSetting(storage) {
  const none = { url: '', key: '' };
  let raw;
  let flag;
  try {
    raw = storage.getItem(DRIVE_KEY);
    flag = storage.getItem(DRIVE_FLAG) === '1';
  } catch {
    return { status: 'off', ...none };
  }
  if (raw === null) return { status: flag ? 'lost' : 'off', ...none };
  let v;
  try { v = JSON.parse(raw); } catch { return { status: 'bad', ...none }; }
  if (v === null || typeof v !== 'object' || Array.isArray(v)) return { status: 'bad', ...none };
  if (!validKey(v.key) || typeof v.url !== 'string') return { status: 'bad', ...none };
  if (v.url === '') return { status: 'off', url: '', key: v.key };
  if (validUrl(v.url) !== v.url) return { status: 'bad', ...none };
  return { status: 'on', url: v.url, key: v.key };
}

// R82: writes { url, key }; an empty address is off. The flag is set with the first address and stays.
// Returns { ok: true } or { ok: false, text }; a refused value writes nothing.
export function writeSetting(storage, { url, key }) {
  const u = typeof url === 'string' && url.trim() === '' ? '' : validUrl(url);
  if (u === null) return { ok: false, text: DRIVE_MSG.badUrl };
  if (!validKey(key)) return { ok: false, text: DRIVE_MSG.badKey };
  try {
    storage.setItem(DRIVE_KEY, JSON.stringify({ url: u, key }));
    if (u) storage.setItem(DRIVE_FLAG, '1');
  } catch {
    return { ok: false, text: DRIVE_MSG.notSaved };
  }
  return { ok: true };
}

// R85, the lines of slice 1; '' when the address is set (Dene's answer is shown there instead).
export function statusText(setting) {
  if (setting.status === 'lost' || setting.status === 'bad') return DRIVE_MSG.lost;
  if (setting.status === 'on') return '';
  return DRIVE_MSG.off;
}

// R84: 60 s plus 10 s for each started MB, at most 300 s.
export function sendTimeoutMs(bytes) {
  return Math.min(300000, 60000 + 10000 * Math.ceil(bytes / MB));
}

// Base64 in chunks of a multiple of 3 bytes, so no call gets a huge argument list.
export function toBase64(bytes) {
  const CHUNK = 3 * 8192;
  const parts = [];
  for (let i = 0; i < bytes.length; i += CHUNK) {
    parts.push(btoa(String.fromCharCode.apply(null, bytes.subarray(i, i + CHUNK))));
  }
  return parts.join('');
}

// One request with its own timeout; the body is read inside it.
// Returns { status: 'ok', data } | 'http' (code) | 'unreadable' | 'offline' | 'timeout'.
async function request(fetchFn, url, init, ms) {
  const ctl = new AbortController();
  let timedOut = false;
  const t = setTimeout(() => { timedOut = true; ctl.abort(); }, ms);
  try {
    const res = await fetchFn(url, { ...init, credentials: 'omit', referrerPolicy: 'no-referrer', signal: ctl.signal });
    if (!res.ok) return { status: 'http', code: res.status };
    const text = await res.text();
    try { return { status: 'ok', data: JSON.parse(text) }; } catch { return { status: 'unreadable' }; }
  } catch {
    return { status: timedOut ? 'timeout' : 'offline' };
  } finally {
    clearTimeout(t);
  }
}

function failText(r) {
  if (r.status === 'http') return `Köprü hata verdi (HTTP ${r.code})`;
  if (r.status === 'timeout') return DRIVE_MSG.timeout;
  if (r.status === 'unreadable') return DRIVE_MSG.unreadable;
  return DRIVE_MSG.offline;
}

const isObj = (d) => d !== null && typeof d === 'object' && !Array.isArray(d);

// R86: a GET to the bridge; writes nothing. Returns { ok, text }.
export async function probe(url, { fetch: fetchFn, timeoutMs = PROBE_TIMEOUT_MS } = {}) {
  const u = validUrl(url);
  if (!u) return { ok: false, text: DRIVE_MSG.badUrl };
  const r = await request(fetchFn, u, { method: 'GET' }, timeoutMs);
  if (r.status !== 'ok') return { ok: false, text: failText(r) };
  if (isObj(r.data) && r.data.ok === true && r.data.notal === 1) return { ok: true, text: DRIVE_MSG.ok };
  return { ok: false, text: DRIVE_MSG.notBridge };
}

// A3: posts `size` zero bytes as { key, olcum } (R80); the bridge decodes and counts, writing nothing.
// Returns { ok: true, bytes, ms, roundTripMs } (ms: the bridge's own time) or { ok: false, text }.
export async function measure(url, key, size, { fetch: fetchFn, now = () => Date.now(), timeoutMs } = {}) {
  const u = validUrl(url);
  if (!u) return { ok: false, text: DRIVE_MSG.badUrl };
  if (!validKey(key)) return { ok: false, text: DRIVE_MSG.badKey };
  const body = JSON.stringify({ key, olcum: toBase64(new Uint8Array(size)) });
  const t0 = now();
  const r = await request(fetchFn, u, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body },
    timeoutMs ?? sendTimeoutMs(size));
  const roundTripMs = now() - t0;
  if (r.status !== 'ok') return { ok: false, text: failText(r) };
  const d = r.data;
  if (!isObj(d)) return { ok: false, text: DRIVE_MSG.unreadable };
  if (d.ok === false && WHY.includes(d.why)) return { ok: false, text: d.why === 'anahtar' ? DRIVE_MSG.keyRefused : `Köprü reddetti (${d.why})` };
  if (d.ok !== true || !Number.isInteger(d.bytes) || !Number.isFinite(d.ms)) return { ok: false, text: DRIVE_MSG.unreadable };
  if (d.bytes !== size) return { ok: false, text: `Köprü eksik saydı (${d.bytes} bayt)` };
  return { ok: true, bytes: d.bytes, ms: d.ms, roundTripMs };
}

// A3: the result line of one measurement button.
export function measureText(sizeMb, r) {
  if (!r.ok) return `${sizeMb} MB: ${r.text}`;
  const s = (r.roundTripMs / 1000).toFixed(1).replace('.', ',');
  return `${sizeMb} MB: köprü ${r.bytes} bayt saydı, köprüde ${r.ms} ms, toplam ${s} s`;
}

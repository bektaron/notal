// docs/design-drive.md slice 2: R83 (when the full zip goes to the bridge), R84 (what is sent) and R85 (the
// status lines). Storage, fetch, clock, timers, the data source and the zip builder are passed in, so node tests
// drive it with fakes. It reaches the network only through sendZip (src/drive.js), and only while the saved
// setting is 'on'; an empty, lost or bad setting sends nothing, sets no timer and writes nothing.
import { readSetting, statusText, sendZip, autoName, localDate, isoLocal, DRIVE_MAX_BYTES, MB } from './drive.js';
import { buildZip } from './zipexport.js';

// R83: lastChange, lastGoodSend (local ISO with offset) and the last result, kept so the start trigger
// survives a reload. Never part of an export (test/drivesync.test.js).
export const SYNC_KEY = 'notal.drive.gonderim';
export const CHANGE_DELAY_MS = 20000;
const MONTHS = ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık'];

// R85: '10 Aralık 14:32' in the phone's local time; '' for an unreadable value.
export function sendTimeText(iso) {
  const t = typeof iso === 'string' ? Date.parse(iso) : NaN;
  if (!Number.isFinite(t)) return '';
  const d = new Date(t);
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getDate()} ${MONTHS[d.getMonth()]} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

// The zip size for the status line: MB with one decimal, rounded up, decimal comma.
function mbText(bytes) {
  return (Math.ceil((bytes / MB) * 10) / 10).toFixed(1).replace('.', ',');
}

const UNREAD = 'Drive: kayıt okunamadı, gönderilmedi';
const RETRY = (why) => `Drive: gönderilemedi (${why}), sonra denenecek`;

// R85: the full list. setting: readSetting's result; st: the kept state; sending: a send is running.
export function syncText(setting, st, sending = false) {
  if (setting.status !== 'on') return statusText(setting);
  if (sending) return 'Drive: gönderiliyor…';
  const last = st && st.last;
  const k = last && last.kind;
  if (k === 'offline' || k === 'timeout') return RETRY('bağlantı yok');
  if (k === 'http') return RETRY(`HTTP ${last.code}`);
  if (k === 'unreadable') return RETRY('köprü yanıtı okunamadı');
  if (k === 'short') return RETRY('köprü eksik saydı');
  if (k === 'zip') return 'Drive: zip hazırlanamadı, sonra denenecek';
  if (k === 'key') return 'Drive: anahtar reddedildi';
  if (k === 'why') return `Drive: köprü reddetti (${last.why})`;
  if (k === 'big') return `Drive: zip çok büyük (${last.mb}${/MB/.test(last.mb) ? '' : ' MB'}), elle paylaş`;
  const when = sendTimeText(st && st.lastGoodSend);
  return when ? `Drive: son gönderim ${when}` : 'Drive: henüz gönderim yok';
}

function readState(storage) {
  try {
    const v = JSON.parse(storage.getItem(SYNC_KEY));
    if (v === null || typeof v !== 'object' || Array.isArray(v)) return {};
    const out = {};
    for (const k of ['lastChange', 'lastGoodSend']) if (typeof v[k] === 'string' && Number.isFinite(Date.parse(v[k]))) out[k] = v[k];
    if (v.last && typeof v.last === 'object' && typeof v.last.kind === 'string') out.last = v.last;
    return out;
  } catch {
    return {};
  }
}

// data(): { quotes, books, source } of the whole store (the same scope as Ayarlar's full export).
// zip(args, when): buildZip by default. onStatus(text): called whenever the status line changes.
// storeStatus(): the store's status (store.snapshot().status); a send happens only when it is 'ok', since a
// 'corrupt' or 'newer' record leaves data() a memory list that may be empty or partial, and sending that
// would replace the day's good file in Drive. Not given counts as not 'ok'.
// timeoutMs: only for tests; the send uses R84's size formula otherwise.
export function createDriveSync({
  storage, fetch: fetchFn, data, storeStatus, zip = buildZip, now = () => new Date(),
  setTimer = (fn, ms) => setTimeout(fn, ms), clearTimer = (t) => clearTimeout(t),
  onStatus = () => {}, delayMs = CHANGE_DELAY_MS, timeoutMs,
} = {}) {
  let st = readState(storage);
  let timer = null;
  let sendingAt = null; // ms of the running send's start, else null
  let again = false;
  let unread = false; // the last send attempt found the store not 'ok' (shown only, never kept)

  const on = () => readSetting(storage).status === 'on';
  const keep = () => { try { storage.setItem(SYNC_KEY, JSON.stringify(st)); } catch { /* kept for this visit only */ } };
  const status = () => {
    const setting = readSetting(storage);
    if (setting.status === 'on' && sendingAt === null && unread) return UNREAD;
    return syncText(setting, st, sendingAt !== null);
  };
  const tell = () => onStatus(status());
  const dropTimer = () => { if (timer !== null) { clearTimer(timer); timer = null; } };

  // A change newer than `since` (ms, or NaN for never).
  const newerThan = (since) => {
    const c = Date.parse(st.lastChange ?? '');
    return Number.isFinite(c) && (!Number.isFinite(since) || c > since);
  };

  // One send of the whole store, if the setting is on. Every change before its start is in it.
  async function once() {
    const setting = readSetting(storage);
    if (setting.status !== 'on') return;
    dropTimer();
    // Store not 'ok': no request, no state written, lastChange stays pending for a later good trigger.
    let ss;
    try { ss = typeof storeStatus === 'function' ? storeStatus() : undefined; } catch { ss = undefined; }
    unread = ss !== 'ok';
    if (unread) { again = false; return; }
    const start = now();
    sendingAt = start.getTime();
    tell();
    let result;
    try {
      const z = await zip({ ...data(), date: localDate(start), max: DRIVE_MAX_BYTES }, start);
      if (!z.ok) result = { kind: 'big', mb: `${mbText(DRIVE_MAX_BYTES)} MB üstü` };
      else if (z.bytes.length > DRIVE_MAX_BYTES) result = { kind: 'big', mb: mbText(z.bytes.length) };
      else {
        const r = await sendZip(setting.url, setting.key, z.bytes, autoName(start), { fetch: fetchFn, timeoutMs });
        result = r.ok ? { kind: 'ok' } : { kind: r.kind, ...(r.code ? { code: r.code } : {}), ...(r.why ? { why: r.why } : {}) };
      }
    } catch {
      result = { kind: 'zip' };
    }
    st = { ...st, last: result };
    if (result.kind === 'ok') st.lastGoodSend = isoLocal(start);
    keep();
  }

  async function run() {
    try {
      do { again = false; await once(); } while (again);
    } finally {
      sendingAt = null;
      tell();
    }
  }

  // Never two at once: a trigger during a send asks for exactly one more, and only when a change came after
  // that send started. Failures wait for the next trigger (no retry timer, no loop).
  function kick() {
    if (sendingAt !== null) {
      if (newerThan(sendingAt)) again = true;
      return;
    }
    if (!on()) return;
    sendingAt = now().getTime(); // taken now, so a second kick in the same tick waits
    run();
  }

  return {
    // R83: a quote saved or edited, a book closed or reopened, an import, a cover set or removed.
    change() {
      if (!on()) return;
      st = { ...st, lastChange: isoLocal(now()) };
      keep();
      dropTimer();
      timer = setTimer(() => { timer = null; kick(); }, delayMs);
    },
    // R83: app start and visibilitychange to visible.
    wake() {
      if (!on()) return;
      if (sendingAt !== null) { kick(); return; }
      if (!newerThan(Date.parse(st.lastGoodSend ?? ''))) return;
      dropTimer();
      kick();
    },
    status,
  };
}

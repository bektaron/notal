// Slice 2 of docs/design-drive.md, phone side: R83 (when it sends), R84 (what it sends), R85 (status lines).
// Invented fixtures only; every request goes to a fake fetch, every timer to a fake timer list, no test
// reaches the network.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  DRIVE_KEY, DRIVE_FLAG, MB, DRIVE_MAX_BYTES, WHY, sendTimeoutMs, sendZip, autoName, localDate, isoLocal,
} from '../src/drive.js';
import { SYNC_KEY, CHANGE_DELAY_MS, createDriveSync, syncText, sendTimeText } from '../src/drivesync.js';
import { createStore } from '../src/store.js';
import { toJson, toMarkdown } from '../src/export.js';
import { buildZip } from '../src/zipexport.js';
import { makeZip } from '../src/zip.js';
import { bookKey } from '../src/books.js';

const read = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const URL_OK = ['https:', '', 'script.google.com', 'macros', 's', 'AKfycbFAKEfakeFAKE0123456789_-x', 'exec'].join('/');
const KEY_OK = 'Ab3dEf6hIj9kLm2nOp5qRs8t';
const res = (status, body) => ({ ok: status >= 200 && status < 300, status, text: async () => body });

// The machine's zone is whatever it is; every date test runs in Istanbul and puts the zone back.
function inZone(tz, fn) {
  const old = process.env.TZ;
  process.env.TZ = tz;
  try { return fn(); } finally { if (old === undefined) delete process.env.TZ; else process.env.TZ = old; }
}
async function inZoneAsync(tz, fn) {
  const old = process.env.TZ;
  process.env.TZ = tz;
  try { return await fn(); } finally { if (old === undefined) delete process.env.TZ; else process.env.TZ = old; }
}

function fakeStorage(init = {}) {
  const m = new Map(Object.entries(init));
  return { m, getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => { m.set(k, String(v)); } };
}
const onSetting = (extra = {}) => ({ [DRIVE_KEY]: JSON.stringify({ url: URL_OK, key: KEY_OK }), [DRIVE_FLAG]: '1', ...extra });

// A fake timer list: set/clear like setTimeout; run() fires the ones that are due at `at`.
function fakeTimers() {
  let id = 0;
  const list = new Map();
  return {
    list,
    set: (fn, ms) => { id++; list.set(id, { fn, ms }); return id; },
    clear: (t) => { list.delete(t); },
    fireAll: () => { const all = [...list.entries()]; list.clear(); for (const [, t] of all) t.fn(); },
    count: () => list.size,
  };
}

// A clock that moves only when told.
function fakeClock(start = '2026-12-10T11:00:00Z') {
  let t = Date.parse(start);
  return { now: () => new Date(t), tick: (ms) => { t += ms; } };
}

// A bridge fake: answers { ok:true, bytes } for the decoded data unless `answer` says otherwise. `hold` makes
// each call wait for release(), so a test can act in the middle of a send.
function fakeBridge({ answer, hold = false } = {}) {
  const calls = [];
  const waiting = [];
  const fn = async (url, init) => {
    calls.push({ url, init, body: JSON.parse(init.body) });
    if (hold) await new Promise((r) => waiting.push(r));
    if (answer) return answer(init);
    const b = JSON.parse(init.body);
    return res(200, JSON.stringify({ ok: true, bytes: Buffer.from(b.data, 'base64').length }));
  };
  return { fn, calls, release: () => { while (waiting.length) waiting.shift()(); } };
}

const flush = async () => { for (let i = 0; i < 20; i++) await new Promise((r) => setImmediate(r)); };

function makeSync({ storage = fakeStorage(onSetting()), bridge = fakeBridge(), clock = fakeClock(), timers = fakeTimers(), zip, data, timeoutMs, storeStatus = () => 'ok' } = {}) {
  const statuses = [];
  const sync = createDriveSync({
    storage, fetch: bridge.fn, now: clock.now, setTimer: timers.set, clearTimer: timers.clear, storeStatus,
    data: data ?? (() => ({ quotes: [], books: [], source: { getFull: async () => ({ status: 'missing' }), getCover: async () => ({ status: 'missing' }) } })),
    zip, timeoutMs, onStatus: (t) => statuses.push(t),
  });
  return { sync, storage, bridge, clock, timers, statuses };
}
const state = (s) => JSON.parse(s.m.get(SYNC_KEY));

// ---------- R84 name and local date ----------
test('R84: the name is notal-oto-<local YYYY-MM-DD>.zip; Istanbul midnight decides the day, not UTC', () => {
  inZone('Europe/Istanbul', () => {
    assert.equal(autoName(new Date('2026-12-10T20:59:59Z')), 'notal-oto-2026-12-10.zip'); // 23:59:59 local
    assert.equal(autoName(new Date('2026-12-10T21:00:00Z')), 'notal-oto-2026-12-11.zip'); // 00:00 local
    assert.equal(autoName(new Date('2026-12-31T21:30:00Z')), 'notal-oto-2027-01-01.zip');
    assert.equal(localDate(new Date('2026-03-04T10:00:00Z')), '2026-03-04');
    assert.equal(isoLocal(new Date('2026-12-10T21:30:05.120Z')), '2026-12-11T00:30:05.120+03:00');
  });
  inZone('America/New_York', () => {
    assert.equal(isoLocal(new Date('2026-12-10T21:30:05.000Z')), '2026-12-10T16:30:05.000-05:00');
  });
  // Equal moments, whatever the zone.
  assert.equal(Date.parse(inZone('Europe/Istanbul', () => isoLocal(new Date('2026-12-10T21:30:05.120Z')))), Date.parse('2026-12-10T21:30:05.120Z'));
});

test('R85: son gönderim <d Ay HH:MM> in local time', () => {
  inZone('Europe/Istanbul', () => {
    assert.equal(sendTimeText('2026-12-10T14:32:09.000+03:00'), '10 Aralık 14:32');
    assert.equal(sendTimeText('2026-12-10T21:05:00.000Z'), '11 Aralık 00:05');
    assert.equal(sendTimeText('2026-01-02T09:07:00.000+03:00'), '2 Ocak 09:07');
    assert.equal(sendTimeText('bozuk'), '');
  });
});

// ---------- R84 the send ----------
test('R84: one POST {key, name, data} as text/plain, no cookies, no referrer, the size timeout; a fixture zip decodes byte-equal', async () => {
  const enc = new TextEncoder();
  const zip = makeZip([
    { name: 'notal.md', data: enc.encode('> Uydurma bir söz\n') },
    { name: 'notal.json', data: enc.encode('{"version":2,"quotes":[],"books":[]}') },
    { name: 'gorseller/20261210T090000Z-abcd.jpg', data: new Uint8Array(70001).map((_, i) => (i * 37 + 11) & 255) },
  ], new Date(2026, 11, 10, 9, 0, 0));
  const seenTimers = [];
  const realSet = globalThis.setTimeout;
  globalThis.setTimeout = (fn, ms) => { seenTimers.push(ms); return realSet(() => {}, 0); };
  const b = fakeBridge();
  let r;
  try { r = await sendZip(URL_OK, KEY_OK, zip, 'notal-oto-2026-12-10.zip', { fetch: b.fn }); } finally { globalThis.setTimeout = realSet; }
  assert.deepEqual(r, { ok: true });
  assert.equal(b.calls.length, 1);
  const { url, init, body } = b.calls[0];
  assert.equal(url, URL_OK);
  assert.equal(init.method, 'POST');
  assert.equal(init.credentials, 'omit');
  assert.equal(init.referrerPolicy, 'no-referrer');
  assert.deepEqual(init.headers, { 'Content-Type': 'text/plain;charset=utf-8' });
  assert.deepEqual(Object.keys(body).sort(), ['data', 'key', 'name']);
  assert.equal(body.key, KEY_OK);
  assert.equal(body.name, 'notal-oto-2026-12-10.zip');
  assert.ok(Buffer.from(body.data, 'base64').equals(Buffer.from(zip)));
  assert.ok(seenTimers.includes(sendTimeoutMs(zip.length)), String(seenTimers));
});

test('R85: every bridge why maps to its own result; anahtar is the key line', async () => {
  assert.deepEqual(WHY, ['anahtar', 'ad', 'tarih', 'zip', 'boyut', 'istek', 'mesgul', 'klasor']);
  const z = new Uint8Array([0x50, 0x4b, 3, 4]);
  const ans = (o) => ({ fetch: async () => res(200, JSON.stringify(o)) });
  assert.deepEqual(await sendZip(URL_OK, KEY_OK, z, 'n', ans({ ok: false, why: 'anahtar' })), { ok: false, kind: 'key' });
  for (const why of WHY.slice(1)) {
    const r = await sendZip(URL_OK, KEY_OK, z, 'n', ans({ ok: false, why }));
    assert.deepEqual(r, { ok: false, kind: 'why', why });
    assert.equal(syncText({ status: 'on' }, { last: r }), `Drive: köprü reddetti (${why})`);
  }
  assert.equal(syncText({ status: 'on' }, { last: { kind: 'key' } }), 'Drive: anahtar reddedildi');
  // Anything else the bridge might say is unreadable, never shown raw.
  assert.deepEqual(await sendZip(URL_OK, KEY_OK, z, 'n', ans({ ok: false, why: '<b>x</b>' })), { ok: false, kind: 'unreadable' });
  assert.deepEqual(await sendZip(URL_OK, KEY_OK, z, 'n', ans({ ok: true, bytes: 3 })), { ok: false, kind: 'short' });
  assert.deepEqual(await sendZip(URL_OK, KEY_OK, z, 'n', ans([1])), { ok: false, kind: 'unreadable' });
  assert.deepEqual(await sendZip(URL_OK, KEY_OK, z, 'n', { fetch: async () => res(500, 'x') }), { ok: false, kind: 'http', code: 500 });
  assert.deepEqual(await sendZip(URL_OK, KEY_OK, z, 'n', { fetch: async () => res(200, '<html>') }), { ok: false, kind: 'unreadable' });
});

test('R85: the full list of status lines', () => {
  const on = { status: 'on' };
  inZone('Europe/Istanbul', () => {
    assert.equal(syncText({ status: 'off' }, {}), 'Drive yedeği kapalı');
    assert.equal(syncText({ status: 'lost' }, {}), 'Drive: ayar kayboldu, adresi ve anahtarı yeniden gir');
    assert.equal(syncText({ status: 'bad' }, {}), 'Drive: ayar kayboldu, adresi ve anahtarı yeniden gir');
    assert.equal(syncText(on, {}), 'Drive: henüz gönderim yok');
    assert.equal(syncText(on, {}, true), 'Drive: gönderiliyor…');
    const good = '2026-12-10T14:32:00.000+03:00';
    assert.equal(syncText(on, { lastGoodSend: good, last: { kind: 'ok' } }), 'Drive: son gönderim 10 Aralık 14:32');
    assert.equal(syncText(on, { lastGoodSend: good }), 'Drive: son gönderim 10 Aralık 14:32');
    assert.equal(syncText(on, { last: { kind: 'offline' } }), 'Drive: gönderilemedi (bağlantı yok), sonra denenecek');
    assert.equal(syncText(on, { last: { kind: 'timeout' } }), 'Drive: gönderilemedi (bağlantı yok), sonra denenecek');
    assert.equal(syncText(on, { last: { kind: 'http', code: 502 } }), 'Drive: gönderilemedi (HTTP 502), sonra denenecek');
    assert.equal(syncText(on, { last: { kind: 'unreadable' } }), 'Drive: gönderilemedi (köprü yanıtı okunamadı), sonra denenecek');
    assert.equal(syncText(on, { last: { kind: 'short' } }), 'Drive: gönderilemedi (köprü eksik saydı), sonra denenecek');
    assert.equal(syncText(on, { last: { kind: 'zip' } }), 'Drive: zip hazırlanamadı, sonra denenecek');
    assert.equal(syncText(on, { last: { kind: 'big', mb: '8,2' } }), 'Drive: zip çok büyük (8,2 MB), elle paylaş');
    assert.equal(syncText(on, { last: { kind: 'big', mb: '7,5 MB üstü' } }), 'Drive: zip çok büyük (7,5 MB üstü), elle paylaş');
    // Off and lost win over a stored result.
    assert.equal(syncText({ status: 'off' }, { last: { kind: 'ok' }, lastGoodSend: good }), 'Drive yedeği kapalı');
  });
});

// ---------- R83 when it sends ----------
test('R83: three changes give one send, 20 s after the last; one timer at a time', async () => {
  const k = makeSync();
  assert.equal(CHANGE_DELAY_MS, 20000);
  k.sync.change(); k.clock.tick(5000);
  k.sync.change(); k.clock.tick(5000);
  k.sync.change();
  assert.equal(k.timers.count(), 1);
  assert.equal([...k.timers.list.values()][0].ms, 20000);
  assert.equal(k.bridge.calls.length, 0);
  k.timers.fireAll();
  await flush();
  assert.equal(k.bridge.calls.length, 1);
  assert.equal(k.timers.count(), 0);
  const st = state(k.storage);
  assert.equal(st.last.kind, 'ok');
  assert.ok(Date.parse(st.lastGoodSend) >= Date.parse(st.lastChange));
  // Nothing new: a wake sends nothing.
  k.sync.wake();
  await flush();
  assert.equal(k.bridge.calls.length, 1);
});

test('R83: a change during a send gives exactly one more send after it', async () => {
  const bridge = fakeBridge({ hold: true });
  const k = makeSync({ bridge });
  k.sync.change();
  k.timers.fireAll();
  await flush();
  assert.equal(bridge.calls.length, 1); // in flight
  k.clock.tick(1000);
  k.sync.change(); k.clock.tick(1000);
  k.sync.change();
  k.sync.wake(); // the foreground trigger in the middle does not start a second send at once
  k.timers.fireAll(); // the change's own timer fires while the first is still in flight
  await flush();
  assert.equal(bridge.calls.length, 1, 'never two at once');
  bridge.release();
  await flush();
  assert.equal(bridge.calls.length, 2);
  bridge.release();
  await flush();
  k.timers.fireAll();
  k.sync.wake();
  await flush();
  assert.equal(bridge.calls.length, 2, 'exactly one more');
  assert.equal(state(k.storage).last.kind, 'ok');
});

test('R83: a change during a send whose timer has not fired yet still gives exactly one more', async () => {
  const bridge = fakeBridge({ hold: true });
  const k = makeSync({ bridge });
  k.sync.change();
  k.timers.fireAll();
  await flush();
  k.clock.tick(1000);
  k.sync.change(); // its timer is pending
  bridge.release();
  await flush();
  assert.equal(bridge.calls.length, 1);
  assert.equal(k.timers.count(), 1);
  k.timers.fireAll();
  await flush();
  bridge.release();
  await flush();
  assert.equal(bridge.calls.length, 2);
  k.timers.fireAll(); k.sync.wake(); await flush();
  assert.equal(bridge.calls.length, 2);
});

test('R83: visibilitychange to visible with a pending change sends at once and drops the timer', async () => {
  const k = makeSync();
  k.sync.change();
  assert.equal(k.timers.count(), 1);
  k.clock.tick(3000);
  k.sync.wake();
  await flush();
  assert.equal(k.bridge.calls.length, 1);
  assert.equal(k.timers.count(), 0);
  k.timers.fireAll();
  await flush();
  assert.equal(k.bridge.calls.length, 1);
});

test('R83: on start, a stored lastChange newer than lastGoodSend sends; an older one does not', async () => {
  const newer = fakeStorage(onSetting({ [SYNC_KEY]: JSON.stringify({ lastChange: '2026-12-10T14:00:05.000+03:00', lastGoodSend: '2026-12-10T14:00:00.000+03:00' }) }));
  const a = makeSync({ storage: newer });
  a.sync.wake();
  await flush();
  assert.equal(a.bridge.calls.length, 1);
  const never = fakeStorage(onSetting({ [SYNC_KEY]: JSON.stringify({ lastChange: '2026-12-10T14:00:05.000+03:00' }) }));
  const b = makeSync({ storage: never });
  b.sync.wake();
  await flush();
  assert.equal(b.bridge.calls.length, 1, 'never sent before');
  // Same moment in another offset: not newer.
  const older = fakeStorage(onSetting({ [SYNC_KEY]: JSON.stringify({ lastChange: '2026-12-10T11:00:00.000Z', lastGoodSend: '2026-12-10T14:00:00.000+03:00' }) }));
  const c = makeSync({ storage: older });
  c.sync.wake();
  await flush();
  assert.equal(c.bridge.calls.length, 0);
  // No change ever: nothing.
  const d = makeSync();
  d.sync.wake();
  await flush();
  assert.equal(d.bridge.calls.length, 0);
  // A malformed stored value is read as empty.
  const e = makeSync({ storage: fakeStorage(onSetting({ [SYNC_KEY]: '{' })) });
  e.sync.wake();
  await flush();
  assert.equal(e.bridge.calls.length, 0);
});

test('R83 / R85: a store read as corrupt or newer sends nothing, writes no state, keeps the change pending', async () => {
  for (const bad of ['corrupt', 'newer']) {
    const kept = JSON.stringify({ lastChange: '2026-12-10T14:00:05.000+03:00', lastGoodSend: '2026-12-10T14:00:00.000+03:00', last: { kind: 'ok' } });
    const s = fakeStorage(onSetting({ [SYNC_KEY]: kept }));
    let status = bad;
    let reads = 0;
    const k = makeSync({ storage: s, storeStatus: () => status, data: () => { reads++; return { quotes: [], books: [], source: {} }; } });
    k.sync.wake(); // a pending change at start
    await flush();
    assert.equal(k.bridge.calls.length, 0, bad);
    assert.equal(reads, 0, `${bad}: the memory list is not read`);
    assert.equal(s.m.get(SYNC_KEY), kept, `${bad}: no state written, lastChange kept`);
    assert.equal(k.sync.status(), 'Drive: kayıt okunamadı, gönderilmedi');
    assert.equal(k.statuses.at(-1), 'Drive: kayıt okunamadı, gönderilmedi');
    // A later start with a good store still sends the pending change.
    status = 'ok';
    k.sync.wake();
    await flush();
    assert.equal(k.bridge.calls.length, 1, `${bad}: ok sends as before`);
    assert.match(k.sync.status(), /^Drive: son gönderim /);
  }
  // A real store with an unreadable record reads as corrupt through the app's wiring.
  const s = fakeStorage(onSetting({ 'kitap-alintilari.v1': '{bozuk' }));
  const st = createStore(s);
  assert.notEqual(st.snapshot().status, 'ok');
  assert.match(read('app.js'), /createDriveSync\(\{[^\n]*storeStatus: \(\) => store\.snapshot\(\)\.status/);
});

test('R83: lastChange and lastGoodSend are kept as local ISO with offset under notal.drive.*', async () => {
  await inZoneAsync('Europe/Istanbul', async () => {
    const k = makeSync();
    k.sync.change();
    k.timers.fireAll();
    await flush();
    assert.ok(SYNC_KEY.startsWith('notal.drive.'));
    const st = state(k.storage);
    assert.match(st.lastChange, /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}\+03:00$/);
    assert.match(st.lastGoodSend, /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}\+03:00$/);
    assert.equal(k.bridge.calls[0].body.name, 'notal-oto-2026-12-10.zip');
    assert.equal(k.sync.status(), 'Drive: son gönderim 10 Aralık 14:00');
    assert.ok(k.statuses.includes('Drive: gönderiliyor…'));
    assert.equal(k.statuses.at(-1), 'Drive: son gönderim 10 Aralık 14:00');
  });
});

test('R83 / R85: offline and timeout give the retry line and no loop; the next trigger retries', async () => {
  for (const [fail, kind] of [[async () => { throw new TypeError('Load failed'); }, 'offline'],
    [(u, init) => new Promise((_, rej) => init.signal.addEventListener('abort', () => rej(new Error('aborted')))), 'timeout']]) {
    let n = 0;
    const bridge = { calls: [], fn: async (u, init) => { n++; return fail(u, init); } };
    const timers = fakeTimers();
    // The real timeout would be 60 s; the zip fake is tiny and the clock is fake, so a short real timer stands in.
    const k = makeSync({ bridge, timers, timeoutMs: 20 });
    k.sync.change();
    timers.fireAll();
    await new Promise((r) => setTimeout(r, 80));
    await flush();
    assert.equal(n, 1, kind);
    assert.equal(state(k.storage).last.kind, kind);
    assert.equal(k.sync.status(), 'Drive: gönderilemedi (bağlantı yok), sonra denenecek');
    assert.equal(timers.count(), 0, 'no retry timer');
    await new Promise((r) => setTimeout(r, 50));
    assert.equal(n, 1, 'no loop');
    k.sync.wake(); // the next trigger
    await new Promise((r) => setTimeout(r, 80));
    await flush();
    assert.equal(n, 2);
  }
});

test('R84: over the cap is not sent and says so with the MB figure', async () => {
  const big = new Uint8Array(DRIVE_MAX_BYTES + 1);
  big.set([0x50, 0x4b, 3, 4]);
  const k = makeSync({ zip: async () => ({ ok: true, bytes: big }) });
  k.sync.change();
  k.timers.fireAll();
  await flush();
  assert.equal(k.bridge.calls.length, 0);
  assert.deepEqual(state(k.storage).last, { kind: 'big', mb: '7,6' });
  assert.equal(k.sync.status(), 'Drive: zip çok büyük (7,6 MB), elle paylaş');
  // Exactly at the cap is sent.
  const at = new Uint8Array(DRIVE_MAX_BYTES);
  const j = makeSync({ zip: async () => ({ ok: true, bytes: at }) });
  j.sync.change(); j.timers.fireAll(); await flush();
  assert.equal(j.bridge.calls.length, 1);
  // buildZip's own refusal (pictures over the cap, refused before they are read) is the same line.
  const seen = [];
  const r = makeSync({ zip: async (args) => { seen.push(args.max); return { ok: false, reason: 'big' }; } });
  r.sync.change(); r.timers.fireAll(); await flush();
  assert.equal(r.bridge.calls.length, 0);
  assert.deepEqual(seen, [DRIVE_MAX_BYTES]);
  assert.equal(r.sync.status(), 'Drive: zip çok büyük (7,5 MB üstü), elle paylaş');
  // A zip that cannot be built: the zip line, no send.
  const x = makeSync({ zip: async () => { throw new Error('idb'); } });
  x.sync.change(); x.timers.fireAll(); await flush();
  assert.equal(x.bridge.calls.length, 0);
  assert.equal(x.sync.status(), 'Drive: zip hazırlanamadı, sonra denenecek');
});

test('R82 / R83: an empty, lost or bad setting sends nothing, sets no timer and writes nothing', async () => {
  const settings = [
    {},
    { [DRIVE_KEY]: JSON.stringify({ url: '', key: KEY_OK }), [DRIVE_FLAG]: '1' },
    { [DRIVE_FLAG]: '1' },
    { [DRIVE_KEY]: '{', [DRIVE_FLAG]: '1' },
  ];
  for (const init of settings) {
    const storage = fakeStorage({ ...init, [SYNC_KEY]: JSON.stringify({ lastChange: '2026-12-10T14:00:05.000+03:00' }) });
    const before = new Map(storage.m);
    let called = 0;
    const bridge = { fn: async () => { called++; return res(200, '{}'); } };
    const k = makeSync({ storage, bridge });
    k.sync.change(); k.sync.change();
    k.sync.wake();
    assert.equal(k.timers.count(), 0, JSON.stringify(init));
    k.timers.fireAll();
    await flush();
    assert.equal(called, 0, JSON.stringify(init));
    assert.deepEqual(storage.m, before, JSON.stringify(init));
  }
  // The address cleared while a timer waits: the timer fires and sends nothing.
  const storage = fakeStorage(onSetting());
  const k = makeSync({ storage });
  k.sync.change();
  storage.m.set(DRIVE_KEY, JSON.stringify({ url: '', key: KEY_OK }));
  k.timers.fireAll();
  await flush();
  assert.equal(k.bridge.calls.length, 0);
  assert.equal(k.sync.status(), 'Drive yedeği kapalı');
});

test('R85: lost setting with the flag set gives the lost line from the sync status too', () => {
  const k = makeSync({ storage: fakeStorage({ [DRIVE_FLAG]: '1', [SYNC_KEY]: JSON.stringify({ last: { kind: 'ok' }, lastGoodSend: '2026-12-10T14:00:00.000+03:00' }) }) });
  assert.equal(k.sync.status(), 'Drive: ayar kayboldu, adresi ve anahtarı yeniden gir');
});

test('R84: the automatic zip is the full export: every quote and book, done books and covers included', async () => {
  const s = fakeStorage(onSetting());
  let n = 0;
  const st = createStore(s, { clock: () => new Date('2026-12-10T10:00:00Z'), random: () => 'r' + String(++n).padStart(3, '0') });
  const F = (o) => ({ author: 'Yazar', page: '1', quote: 'söz', note: '', tags: [], date: '2026-12-10', ...o });
  assert.equal(st.add(F({ title: 'Açık Kitap', quote: 'birinci' })).ok, true);
  assert.equal(st.add(F({ title: 'Biten Kitap', quote: 'ikinci' })).ok, true);
  const done = { key: bookKey({ title: 'Biten Kitap', author: 'Yazar' }) };
  assert.equal(st.setStatus(done.key, 'done', '2026-12-10').ok, true);
  const cover = new Blob([new Uint8Array([0xff, 0xd8, 1, 2, 3])]);
  const source = {
    getFull: async (id) => (id === 'cov1' ? { status: 'ok', blob: cover } : { status: 'missing' }),
    getCover: async (key) => (key === done.key ? { status: 'ok', pic: 'cov1' } : { status: 'missing' }),
  };
  const k = makeSync({ storage: s, data: () => ({ ...st.snapshot(), source }) });
  k.sync.change();
  k.timers.fireAll();
  await flush();
  assert.equal(k.bridge.calls.length, 1);
  const sent = Buffer.from(k.bridge.calls[0].body.data, 'base64');
  const text = sent.toString('latin1');
  for (const t of ['notal.md', 'notal.json', 'kapak/']) assert.ok(text.includes(t), t);
  const json = sent.toString('utf8');
  assert.ok(json.includes('birinci') && json.includes('ikinci'), 'done book quotes included');
  assert.match(json, /"status": ?"done"/);
});

test('R82: notal.drive.* keys (setting, flag, send state) never appear in toJson, the zip or the Markdown', async () => {
  const s = fakeStorage(onSetting({ [SYNC_KEY]: JSON.stringify({ lastChange: '2026-12-10T14:00:05.000+03:00', last: { kind: 'ok' } }) }));
  const st = createStore(s, { clock: () => new Date('2026-12-10T10:00:00Z'), random: () => 'r001' });
  assert.equal(st.add({ title: 'Kitap', author: 'Yazar', page: '1', quote: 'söz', note: '', tags: ['x'], date: '2026-12-10' }).ok, true);
  const k = makeSync({ storage: s, data: () => ({ ...st.snapshot(), source: { getFull: async () => ({ status: 'missing' }), getCover: async () => ({ status: 'missing' }) } }) });
  k.sync.change(); k.timers.fireAll(); await flush();
  const { quotes, books } = st.snapshot();
  const texts = [toJson(quotes, books), toMarkdown(quotes), Buffer.from(k.bridge.calls[0].body.data, 'base64').toString('latin1')];
  for (const t of texts) for (const bad of ['notal.drive', 'gonderim', 'lastGoodSend', 'lastChange', KEY_OK, 'script.google']) assert.ok(!t.includes(bad), bad);
  for (const f of ['src/export.js', 'src/zipexport.js', 'src/store.js', 'src/format.js']) assert.ok(!read(f).includes('notal.drive'), f);
});

// ---------- the network guard (design-drive §8 queued; R61 counts only the one fetch) ----------
test('network: the only entry points are lookupIsbn, probe and sendZip; the send runs only with a saved address', () => {
  const strip = (t) => t.replace(/^\s*\/\/.*$/gm, '').replace(/\s\/\/ .*$/gm, '');
  const app = strip(read('app.js'));
  assert.equal((app.match(/fetch\(/g) ?? []).length, 1);
  assert.ok(app.includes('const net = (url, init) => fetch(url, init);'));
  const uses = app.match(/[^\n]*\bnet\b[^\n]*/g).filter((l) => !l.includes('const net ='));
  const allowed = [/lookupIsbn\(v, \{ fetch: net \}\)/, /probe\(url\.value, \{ fetch: net \}\)/, /createDriveSync\(\{[^\n]*fetch: net\b/];
  assert.equal(uses.length, allowed.length, uses.join('\n'));
  for (const re of allowed) assert.equal(uses.filter((l) => re.test(l)).length, 1, String(re));
  for (const w of ['XMLHttpRequest', 'sendBeacon', 'WebSocket', 'EventSource']) assert.ok(!app.includes(w), w);
  // src/drive.js: fetch is called in request() only, and request() by probe and sendZip only.
  const drive = strip(read('src/drive.js'));
  assert.equal((drive.match(/fetchFn\(/g) ?? []).length, 1);
  assert.equal((drive.match(/\bfetch\(/g) ?? []).length, 0);
  assert.equal((drive.match(/await request\(/g) ?? []).length, 2);
  const fnOf = (src, i) => { const m = [...src.slice(0, i).matchAll(/export async function (\w+)/g)]; return m.at(-1)[1]; };
  const callers = [...drive.matchAll(/await request\(/g)].map((m) => fnOf(drive, m.index)).sort();
  assert.deepEqual(callers, ['probe', 'sendZip']);
  // src/drivesync.js reaches the network only through sendZip, after reading an 'on' setting.
  const sync = strip(read('src/drivesync.js'));
  assert.equal((sync.match(/\bfetch\(/g) ?? []).length, 0);
  assert.equal((sync.match(/\brequest\(/g) ?? []).length, 0);
  assert.equal((sync.match(/sendZip\(/g) ?? []).length, 1);
  const at = sync.indexOf('sendZip(');
  assert.ok(sync.lastIndexOf("status !== 'on'", at) > sync.lastIndexOf('async function', at), 'the on check is in the sending function');
  for (const f of ['src/drivesync.js', 'src/drive.js']) assert.ok(!/https?:\/\//.test(read(f)), f);
});

// ---------- the app wiring ----------
test('R83 in the app: every store mutation and cover change calls sync.change(); start and visible call wake()', () => {
  const app = read('app.js');
  const body = (name) => { const i = app.indexOf(name); return app.slice(i, app.indexOf('\n}\n', i)); };
  assert.match(body('function save('), /if \(!r\.unchanged\) sync\.change\(\);/);
  assert.match(body('function sheetView('), /store\.setStatus\(m\.key, 'done'[^]*sync\.change\(\);/);
  assert.match(body('function biten('), /store\.setStatus\(b\.key, 'reading'[^]*if \(r\.ok\) sync\.change\(\);/);
  assert.match(body('async function importFile('), /if \(r\.ok\) sync\.change\(\);/);
  assert.match(body('function pickCover('), /sync\.change\(\);/);
  assert.match(body('function coverView('), /sync\.change\(\);/);
  // every store write in app.js is one of those
  const writes = app.match(/store\.(add|update|setStatus|importQuotes)\(/g);
  assert.equal(writes.length, 5, writes.join());
  assert.match(app, /document\.addEventListener\('visibilitychange', \(\) => \{ if \(document\.visibilityState === 'visible'\) sync\.wake\(\); \}\);/);
  assert.match(app, /\nsync\.wake\(\); \/\/ R83: on start/);
  // the status line lives in the Drive section only, never on the main screens
  assert.ok(body('function driveSection').includes('sync.status()'));
  for (const f of ['function yeni(', 'function liste(', 'function biten(']) assert.ok(!body(f).includes('sync.status'), f);
});

test('R87: shell 13 in shell.json, sw.js and app.js; src/drivesync.js listed', () => {
  const shell = JSON.parse(read('shell.json'));
  assert.equal(shell.version, 13);
  assert.match(read('sw.js'), /const VERSION = 13;/);
  assert.match(read('app.js'), /const SHELL_VERSION = 13;/);
  assert.ok(shell.files.includes('./src/drivesync.js'));
  assert.ok(shell.files.includes('./src/drive.js'));
});

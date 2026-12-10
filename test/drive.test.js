// Slice 1 of docs/design-drive.md, phone side: R82 (key, setting, address), R84 (timeout formula, cap),
// R85 (slice-1 status lines), R86 (Dene probe), R87 (sw.js early return, shell 12) and the A3 measurement.
// Invented fixtures only; every request goes to a fake fetch, no test reaches the network.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import {
  DRIVE_KEY, DRIVE_FLAG, KEY_LEN, KEY_CHARS, MB, DRIVE_MAX_BYTES, DRIVE_MSG,
  makeKey, validKey, validUrl, readSetting, writeSetting, sendTimeoutMs, toBase64, probe, measure, measureText, statusText,
} from '../src/drive.js';
import { createStore } from '../src/store.js';
import { toJson, toMarkdown } from '../src/export.js';
import { buildZip } from '../src/zipexport.js';

const read = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8');
// An invented bridge address: the shape of a deployment, not a real one.
const URL_OK = ['https:', '', 'script.google.com', 'macros', 's', 'AKfycbFAKEfakeFAKE0123456789_-x', 'exec'].join('/');
const KEY_OK = 'Ab3dEf6hIj9kLm2nOp5qRs8t';

function fakeStorage(init = {}, opts = {}) {
  const m = new Map(Object.entries(init));
  return {
    m,
    getItem: (k) => { if (opts.throwGet) throw new Error('denied'); return m.has(k) ? m.get(k) : null; },
    setItem: (k, v) => { if (opts.full) throw new Error('quota'); m.set(k, String(v)); },
  };
}
const res = (status, body) => ({ ok: status >= 200 && status < 300, status, text: async () => body, json: async () => JSON.parse(body) });

// ---------- R82 key ----------
test('R82: a key is 24 characters of [A-Za-z0-9]', () => {
  assert.equal(KEY_LEN, 24);
  assert.equal(KEY_CHARS.length, 62);
  for (let i = 0; i < 50; i++) {
    const k = makeKey();
    assert.match(k, /^[A-Za-z0-9]{24}$/);
    assert.ok(validKey(k));
  }
});

test('R82: the key comes from the injected random source, without modulo bias (bytes 248-255 are dropped)', () => {
  let calls = 0;
  let next = 0;
  // Bytes 0..255 in order, over and over.
  const src = (n) => { calls++; const a = new Uint8Array(n); for (let i = 0; i < n; i++) a[i] = next++ % 256; return a; };
  const k = makeKey(src, 248);
  assert.ok(calls > 0);
  const count = new Map();
  for (const c of k) count.set(c, (count.get(c) ?? 0) + 1);
  assert.equal(count.size, 62);
  for (const [c, v] of count) assert.equal(v, 4, c); // 248 = 4 × 62: every character exactly four times
  // A source that only ever gives rejected bytes is asked again, not wrapped.
  let fed = 0;
  const high = (n) => { fed++; return new Uint8Array(n).fill(fed < 3 ? 250 : 1); };
  assert.equal(makeKey(high, 3), KEY_CHARS[1].repeat(3));
  assert.ok(fed >= 3);
});

test('R82 / §8 queued: no secure random source gives null, never a weaker key', () => {
  assert.equal(makeKey(() => null), null);
  assert.equal(makeKey(() => undefined), null);
  const desc = Object.getOwnPropertyDescriptor(globalThis, 'crypto');
  try {
    Object.defineProperty(globalThis, 'crypto', { value: undefined, configurable: true, writable: true });
    assert.equal(makeKey(), null);
    Object.defineProperty(globalThis, 'crypto', { value: {}, configurable: true, writable: true });
    assert.equal(makeKey(), null);
  } finally {
    Object.defineProperty(globalThis, 'crypto', desc);
  }
  assert.match(makeKey(), /^[A-Za-z0-9]{24}$/);
  assert.equal(DRIVE_MSG.noRandom, 'Bu tarayıcı güvenli anahtar üretemiyor; anahtar yapılamadı');
  // The app shows that line and offers no key of its own.
  const d = read('app.js');
  assert.ok(d.includes('DRIVE_MSG.noRandom'));
  assert.ok(!/Math\.random/.test(d) && !/Math\.random/.test(read('src/drive.js')));
});

test('R82: validKey rejects other lengths and characters', () => {
  for (const k of ['', KEY_OK.slice(1), KEY_OK + 'a', KEY_OK.slice(1) + '-', KEY_OK.slice(1) + 'ş', 42, null]) assert.equal(validKey(k), false, String(k));
});

// ---------- R82 address ----------
test('R82: only a script.google.com /macros/s/<id>/exec address over https is taken', () => {
  assert.equal(validUrl(URL_OK), URL_OK);
  assert.equal(validUrl('  ' + URL_OK + '\n'), URL_OK);
  const bad = [
    '', 'abc', URL_OK.replace('https:', 'http:'), URL_OK.replace('/exec', '/dev'), URL_OK + '/',
    URL_OK + '?x=1', URL_OK + '#a', URL_OK.replace('script.google.com', 'script.google.com.example.org'),
    URL_OK.replace('script.google.com', 'script.google.com:8443'), URL_OK.replace('//', '//u:p' + String.fromCharCode(64)),
    URL_OK.replace('/macros/s/', '/macros/s/a/b/'), URL_OK.replace('/s/', '/x/'), 42, null,
  ];
  for (const u of bad) assert.equal(validUrl(u), null, String(u));
});

// ---------- R82 setting ----------
test('R82: the setting round-trips; an empty address is off and sets no flag', () => {
  const s = fakeStorage();
  assert.deepEqual(readSetting(s), { status: 'off', url: '', key: '' });
  assert.deepEqual(writeSetting(s, { url: '', key: KEY_OK }), { ok: true });
  assert.deepEqual(readSetting(s), { status: 'off', url: '', key: KEY_OK });
  assert.equal(s.m.has(DRIVE_FLAG), false);
  assert.deepEqual(writeSetting(s, { url: ' ' + URL_OK, key: KEY_OK }), { ok: true });
  assert.deepEqual(JSON.parse(s.m.get(DRIVE_KEY)), { url: URL_OK, key: KEY_OK });
  assert.equal(s.m.get(DRIVE_FLAG), '1');
  assert.deepEqual(readSetting(s), { status: 'on', url: URL_OK, key: KEY_OK });
  // Clearing the address turns it off; the flag stays (the setting is not lost).
  writeSetting(s, { url: '', key: KEY_OK });
  assert.equal(readSetting(s).status, 'off');
});

test('R82: a bad address or key is refused and nothing is written', () => {
  const s = fakeStorage();
  const a = writeSetting(s, { url: 'abc', key: KEY_OK });
  assert.equal(a.ok, false);
  assert.equal(a.text, DRIVE_MSG.badUrl);
  const b = writeSetting(s, { url: URL_OK, key: 'kisa' });
  assert.equal(b.ok, false);
  assert.equal(b.text, DRIVE_MSG.badKey);
  assert.equal(s.m.size, 0);
  const full = writeSetting(fakeStorage({}, { full: true }), { url: URL_OK, key: KEY_OK });
  assert.deepEqual(full, { ok: false, text: DRIVE_MSG.notSaved });
});

test('R82: a malformed stored value is reported as bad and left as it is', () => {
  const cases = ['{', '[]', 'null', '"x"', JSON.stringify({ url: URL_OK }), JSON.stringify({ url: 'abc', key: KEY_OK }),
    JSON.stringify({ url: URL_OK, key: 'kisa' }), JSON.stringify({ url: 5, key: KEY_OK })];
  for (const raw of cases) {
    const s = fakeStorage({ [DRIVE_KEY]: raw });
    assert.deepEqual(readSetting(s), { status: 'bad', url: '', key: '' }, raw);
    assert.equal(s.m.get(DRIVE_KEY), raw, raw); // not repaired
  }
  // An unknown extra key is kept by a reader that does not write.
  const extra = JSON.stringify({ url: URL_OK, key: KEY_OK, x: 1 });
  assert.equal(readSetting(fakeStorage({ [DRIVE_KEY]: extra })).status, 'on');
});

test('R85 / B8: flag set and setting gone gives lost; unreadable storage gives off', () => {
  assert.equal(readSetting(fakeStorage({ [DRIVE_FLAG]: '1' })).status, 'lost');
  assert.equal(readSetting(fakeStorage({ [DRIVE_FLAG]: 'true' })).status, 'off'); // only '1' is the flag
  assert.deepEqual(readSetting(fakeStorage({}, { throwGet: true })), { status: 'off', url: '', key: '' });
});

test('R85 slice 1: the status line texts', () => {
  assert.equal(statusText({ status: 'off' }), 'Drive yedeği kapalı');
  assert.equal(statusText({ status: 'lost' }), 'Drive: ayar kayboldu, adresi ve anahtarı yeniden gir');
  assert.equal(statusText({ status: 'bad' }), 'Drive: ayar kayboldu, adresi ve anahtarı yeniden gir');
  assert.equal(statusText({ status: 'on' }), '');
});

test('R82: notal.drive never appears in toJson, the zip or the Markdown export', async () => {
  const s = fakeStorage({ [DRIVE_KEY]: JSON.stringify({ url: URL_OK, key: KEY_OK }), [DRIVE_FLAG]: '1' });
  const st = createStore(s, { clock: () => new Date('2026-12-10T10:00:00Z'), random: () => 'r001' });
  assert.equal(st.add({ title: 'Kitap', author: 'Yazar', page: '1', quote: 'söz', note: '', tags: ['x'], date: '2026-12-10' }).ok, true);
  const { quotes, books } = st.snapshot();
  const z = await buildZip({ quotes, books, date: '2026-12-10', source: { getFull: async () => ({ status: 'missing' }), getCover: async () => ({ status: 'missing' }) } });
  assert.equal(z.ok, true);
  const texts = [toJson(quotes, books), toMarkdown(quotes), Buffer.from(z.bytes).toString('latin1')];
  for (const t of texts) {
    for (const bad of ['notal.drive', 'kuruldu', KEY_OK, 'script.google']) assert.ok(!t.includes(bad), bad);
  }
  for (const f of ['src/export.js', 'src/zipexport.js', 'src/store.js', 'src/format.js']) assert.ok(!read(f).includes('notal.drive'), f);
});

// ---------- R84 formula and cap ----------
test('R84: timeout 60 s + 10 s per started MB, at most 300 s; cap 7.5 MB (A3)', () => {
  assert.equal(MB, 1024 * 1024);
  assert.equal(DRIVE_MAX_BYTES, 7.5 * MB);
  assert.equal(sendTimeoutMs(0), 60000);
  assert.equal(sendTimeoutMs(1), 70000);
  assert.equal(sendTimeoutMs(MB), 70000);
  assert.equal(sendTimeoutMs(MB + 1), 80000);
  assert.equal(sendTimeoutMs(10 * MB), 160000);
  assert.equal(sendTimeoutMs(24 * MB), 300000);
  assert.equal(sendTimeoutMs(40 * MB), 300000);
});

// ---------- base64 ----------
test('base64: equal to Node for odd lengths and for 10 MB, without a stack overflow', () => {
  for (const n of [0, 1, 2, 3, 4, 5, 24575, 24576, 24577, 65537]) {
    const b = new Uint8Array(n);
    for (let i = 0; i < n; i++) b[i] = (i * 131 + 7) & 255;
    assert.equal(toBase64(b), Buffer.from(b).toString('base64'), String(n));
  }
  const big = new Uint8Array(10 * MB);
  for (let i = 0; i < big.length; i += 4093) big[i] = i & 255;
  assert.equal(toBase64(big), Buffer.from(big).toString('base64'));
});

// ---------- R86 probe ----------
test('R86: Dene is one GET with no cookies and no referrer; the bridge answer gives Bağlantı tamam', async () => {
  const seen = [];
  const r = await probe(URL_OK, { fetch: async (u, init) => { seen.push([u, init]); return res(200, '{"ok":true,"notal":1}'); } });
  assert.deepEqual(r, { ok: true, text: 'Bağlantı tamam' });
  assert.equal(seen.length, 1);
  assert.equal(seen[0][0], URL_OK);
  assert.equal(seen[0][1].method, 'GET');
  assert.equal(seen[0][1].credentials, 'omit');
  assert.equal(seen[0][1].referrerPolicy, 'no-referrer');
  assert.ok(seen[0][1].signal);
  assert.equal(seen[0][1].body, undefined);
});

test('R86: Dene reasons: bad address (no fetch), HTTP error, unreadable JSON, not the bridge, no connection, timeout', async () => {
  let called = 0;
  const never = async () => { called++; return res(200, '{}'); };
  assert.deepEqual(await probe('abc', { fetch: never }), { ok: false, text: DRIVE_MSG.badUrl });
  assert.deepEqual(await probe('', { fetch: never }), { ok: false, text: DRIVE_MSG.badUrl });
  assert.equal(called, 0);
  assert.deepEqual(await probe(URL_OK, { fetch: async () => res(404, 'yok') }), { ok: false, text: 'Köprü hata verdi (HTTP 404)' });
  assert.deepEqual(await probe(URL_OK, { fetch: async () => res(200, '<html>giriş</html>') }), { ok: false, text: DRIVE_MSG.unreadable });
  assert.deepEqual(await probe(URL_OK, { fetch: async () => res(200, '{"ok":true}') }), { ok: false, text: DRIVE_MSG.notBridge });
  assert.deepEqual(await probe(URL_OK, { fetch: async () => { throw new TypeError('Load failed'); } }), { ok: false, text: DRIVE_MSG.offline });
  const hang = (u, init) => new Promise((_, rej) => init.signal.addEventListener('abort', () => rej(Object.assign(new Error('x'), { name: 'AbortError' }))));
  const t0 = Date.now();
  assert.deepEqual(await probe(URL_OK, { fetch: hang, timeoutMs: 30 }), { ok: false, text: DRIVE_MSG.timeout });
  assert.ok(Date.now() - t0 < 2000);
  // A body that hangs after the headers is also cut by the same timeout.
  const slowBody = (u, init) => Promise.resolve({ ok: true, status: 200, text: () => new Promise((_, rej) => init.signal.addEventListener('abort', () => rej(new Error('aborted')))) });
  assert.deepEqual(await probe(URL_OK, { fetch: slowBody, timeoutMs: 30 }), { ok: false, text: DRIVE_MSG.timeout });
});

// ---------- A3 measurement ----------
test('A3: measure posts {key, olcum} as text/plain with the R84 timeout and reads {ok, bytes, ms}', async () => {
  const seen = [];
  let clock = 1000;
  const fetchFn = async (u, init) => {
    seen.push([u, init]);
    clock += 2500;
    const body = JSON.parse(init.body);
    return res(200, JSON.stringify({ ok: true, bytes: Buffer.from(body.olcum, 'base64').length, ms: 812 }));
  };
  const r = await measure(URL_OK, KEY_OK, MB, { fetch: fetchFn, now: () => clock });
  assert.deepEqual(r, { ok: true, bytes: MB, ms: 812, roundTripMs: 2500 });
  const [u, init] = seen[0];
  assert.equal(u, URL_OK);
  assert.equal(init.method, 'POST');
  assert.equal(init.credentials, 'omit');
  assert.equal(init.referrerPolicy, 'no-referrer');
  assert.deepEqual(init.headers, { 'Content-Type': 'text/plain;charset=utf-8' });
  const body = JSON.parse(init.body);
  assert.deepEqual(Object.keys(body).sort(), ['key', 'olcum']);
  assert.equal(body.key, KEY_OK);
  assert.equal(Buffer.from(body.olcum, 'base64').length, MB);
});

test('A3: measure uses sendTimeoutMs of the size unless told otherwise', async () => {
  const seenTimers = [];
  const realSet = globalThis.setTimeout;
  globalThis.setTimeout = (fn, ms) => { seenTimers.push(ms); return realSet(() => {}, 0); };
  try {
    await measure(URL_OK, KEY_OK, 2 * MB, { fetch: async (u, i) => res(200, JSON.stringify({ ok: true, bytes: 2 * MB, ms: 1 })) });
  } finally { globalThis.setTimeout = realSet; }
  assert.ok(seenTimers.includes(sendTimeoutMs(2 * MB)), String(seenTimers));
});

test('A3: measure reasons: key refused, other refusal, short count, bad input, offline', async () => {
  const answer = (o) => async () => res(200, JSON.stringify(o));
  assert.deepEqual(await measure(URL_OK, KEY_OK, 10, { fetch: answer({ ok: false, why: 'anahtar' }) }), { ok: false, text: 'Anahtar reddedildi' });
  assert.deepEqual(await measure(URL_OK, KEY_OK, 10, { fetch: answer({ ok: false, why: 'istek' }) }), { ok: false, text: 'Köprü reddetti (istek)' });
  assert.deepEqual(await measure(URL_OK, KEY_OK, 10, { fetch: answer({ ok: false, why: '<b>x</b>' }) }), { ok: false, text: DRIVE_MSG.unreadable });
  assert.deepEqual(await measure(URL_OK, KEY_OK, 10, { fetch: answer({ ok: true, bytes: 9, ms: 1 }) }), { ok: false, text: 'Köprü eksik saydı (9 bayt)' });
  assert.deepEqual(await measure(URL_OK, KEY_OK, 10, { fetch: answer({ ok: true, bytes: 10, ms: 'x' }) }), { ok: false, text: DRIVE_MSG.unreadable });
  let called = 0;
  const count = async () => { called++; return res(200, '{}'); };
  assert.deepEqual(await measure('abc', KEY_OK, 10, { fetch: count }), { ok: false, text: DRIVE_MSG.badUrl });
  assert.deepEqual(await measure(URL_OK, 'kisa', 10, { fetch: count }), { ok: false, text: DRIVE_MSG.badKey });
  assert.equal(called, 0);
  assert.deepEqual(await measure(URL_OK, KEY_OK, 10, { fetch: async () => { throw new TypeError('x'); } }), { ok: false, text: DRIVE_MSG.offline });
});

test('A3: the result line', () => {
  assert.equal(measureText(10, { ok: true, bytes: 10 * MB, ms: 1234, roundTripMs: 5678 }), '10 MB: köprü 10485760 bayt saydı, köprüde 1234 ms, toplam 5,7 s');
  assert.equal(measureText(40, { ok: false, text: 'Zaman aşımı' }), '40 MB: Zaman aşımı');
});


// ---------- R87 sw.js and shell ----------
function loadSw() {
  const handlers = {};
  let responded = 0;
  const ctx = {
    URL,
    self: { location: { origin: 'https://app.test' }, addEventListener: (t, fn) => { handlers[t] = fn; } },
    caches: { match: async () => null },
    fetch: async () => 'net',
  };
  vm.runInNewContext(read('sw.js'), ctx);
  const fire = (method, url) => {
    responded = 0;
    handlers.fetch({ request: { method, url }, respondWith: () => { responded++; } });
    return responded;
  };
  return fire;
}

test('R87 / B10: sw.js leaves a request to another origin alone; same-origin GETs are still served', () => {
  const fire = loadSw();
  assert.equal(fire('GET', 'https://app.test/app.js'), 1);
  assert.equal(fire('GET', 'https://app.test/'), 1);
  assert.equal(fire('GET', URL_OK), 0);
  assert.equal(fire('GET', 'https://openlibrary.org/isbn/1.json'), 0);
  assert.equal(fire('GET', 'http://app.test/x'), 0); // another scheme is another origin
  assert.equal(fire('POST', URL_OK), 0);
});

test('R87: shell 12 in shell.json, sw.js and app.js; src/drive.js listed; README names the Drive network use', () => {
  const shell = JSON.parse(read('shell.json'));
  assert.equal(shell.version, 12);
  assert.match(read('sw.js'), /const VERSION = 12;/);
  assert.match(read('app.js'), /const SHELL_VERSION = 12;/);
  assert.ok(shell.files.includes('./src/drive.js'));
  const readme = read('README.md');
  assert.ok(readme.includes('Bul: openlibrary.org, ISBN only; Drive yedeği: his own Apps Script address, the full zip'));
});

test('R82 in the app: Ayarlar has the Drive yedeği section; the measurement row only with a saved address', () => {
  const app = read('app.js');
  assert.ok(app.includes("from './src/drive.js'"));
  const start = app.indexOf('function ayarlar');
  const body = app.slice(start, app.indexOf('\n}\n', start));
  assert.ok(body.includes('driveSection()'));
  const d = app.slice(app.indexOf('function driveSection'), app.indexOf('\n}\n', app.indexOf('function driveSection')));
  for (const t of ['Drive yedeği', 'Kopyala', 'Yeni anahtar', 'Dene', 'Kaydet', 'Ölçüm (geçici)', 'probe(', 'measure(', 'statusText(']) assert.ok(d.includes(t), t);
  assert.match(d, /st\.status === 'on' \?/); // the measurement row
  for (const n of ['1', '10', '40']) assert.ok(d.includes(n), n);
  assert.ok(!/https?:\/\//.test(read('src/drive.js')), 'no literal address in src/drive.js (R11 test)');
});

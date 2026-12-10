// Slice 1 of docs/design-drive.md, R80: bridge/Code.gs run in a Node vm with invented fakes for DriveApp,
// PropertiesService, ContentService and Utilities. Nothing reaches Google; every value here is invented.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import vm from 'node:vm';
import { makeZip } from '../src/zip.js';

const SRC = readFileSync(new URL('../bridge/Code.gs', import.meta.url), 'utf8');
const KEY = 'Zx9yWv8uTs7rQp6oNm5lKj4i';
const MB = 1024 * 1024;
const enc = new TextEncoder();
const md5 = (b) => createHash('md5').update(b).digest('hex');
const b64 = (b) => Buffer.from(b).toString('base64');
// A real zip made by the app's own writer, with invented contents.
const ZIP = makeZip([
  { name: 'notal.md', data: enc.encode('> Uydurma bir söz\n— Örnek Yazar, *Deneme Kitabı*\n') },
  { name: 'notal.json', data: enc.encode('{"version":2,"quotes":[],"books":[]}') },
  { name: 'gorseller/20261210T090000Z-abcd.jpg', data: new Uint8Array(3000).map((_, i) => (i * 37 + 200) & 255) },
], new Date(2026, 11, 10, 9, 0, 0));

// now: the fixed clock. 21:30 UTC on 10 Dec is 00:30 on 11 Dec in Istanbul (UTC+3), so a bridge that used
// UTC instead of the zone would get the days wrong.
// lockRefuse: the script lock cannot be taken (another post holds it past the wait). hooks.beforeCreateFile and
// hooks.beforeCreateFolder run inside the fakes, so a test can start a second post in the middle of the first.
function bridge({ now = '2026-12-10T21:30:00Z', key = KEY, folderProp = 'real', lockRefuse = false, trashedFolder = null } = {}) {
  const props = new Map();
  if (key !== null) props.set('NOTAL_KEY', key);
  if (folderProp !== null) props.set('NOTAL_FOLDER', folderProp);
  const log = { byId: [], created: [], byName: 0, decodes: 0, zones: [], waits: [], releases: 0, unlocked: 0 };
  const lock = { held: false };
  const hooks = {};
  // Every Drive call made while the script lock is not held is counted.
  const guard = () => { if (!lock.held) log.unlocked++; };
  let seq = 0;
  const folders = new Map();
  function makeFolder(id, name) {
    const files = [];
    const f = {
      files,
      getId: () => id,
      getName: () => name,
      // Drive hands back a trashed folder by id as if it were live; only isTrashed() tells.
      isTrashed: () => id === trashedFolder,
      createFile(blob) {
        guard();
        if (hooks.beforeCreateFile) { const h = hooks.beforeCreateFile; hooks.beforeCreateFile = null; h(); }
        const file = { id: 'file' + (++seq), name: blob.name, type: blob.type, bytes: blob.bytes, trashed: false };
        file.getId = () => file.id;
        file.getName = () => file.name;
        file.setTrashed = (v) => { guard(); file.trashed = v; return file; };
        files.push(file);
        return file;
      },
      getFilesByName(n) {
        guard();
        const list = files.filter((x) => x.name === n);
        let i = 0;
        return { hasNext: () => i < list.length, next: () => list[i++] };
      },
    };
    folders.set(id, f);
    return f;
  }
  makeFolder('real', 'NotAl');
  makeFolder('decoy', 'NotAl'); // a second folder of the same name elsewhere in his Drive
  const DriveApp = {
    getFolderById(id) { guard(); log.byId.push(id); const f = folders.get(id); if (!f) throw new Error('No item with the given ID'); return f; },
    createFolder(name) {
      guard();
      if (hooks.beforeCreateFolder) { const h = hooks.beforeCreateFolder; hooks.beforeCreateFolder = null; h(); }
      log.created.push(name);
      return makeFolder('new' + (++seq), name); },
    getFoldersByName() { log.byName++; return { hasNext: () => true, next: () => folders.get('decoy') }; },
    getFilesByName() { throw new Error('the bridge must not search his Drive'); },
  };
  // A script lock held by one post at a time. Node runs one post at a time, so a waitLock on a lock that is
  // already held (a second post started inside the first) cannot wait and throws, as a timeout does.
  const LockService = {
    getScriptLock: () => ({
      waitLock(ms) {
        log.waits.push(ms);
        if (lockRefuse || lock.held) throw new Error('Lock timeout: another process was holding the lock for too long.');
        lock.held = true;
      },
      releaseLock() { if (lock.held) { lock.held = false; log.releases++; } },
      hasLock: () => lock.held,
    }),
  };
  const PropertiesService = {
    getScriptProperties: () => ({
      getProperty: (k) => (props.has(k) ? props.get(k) : null),
      setProperty: (k, v) => { props.set(k, String(v)); },
    }),
  };
  const ContentService = {
    MimeType: { JSON: 'MIME_JSON' },
    createTextOutput: (s) => ({ content: s, mime: null, setMimeType(m) { this.mime = m; return this; } }),
  };
  const Utilities = {
    // Apps Script returns signed bytes (-128..127) and throws on text that is not base64.
    base64Decode(s) {
      if (typeof s !== 'string' || s.length % 4 !== 0 || !/^[A-Za-z0-9+/]*={0,2}$/.test(s)) throw new Error('Could not decode string.');
      log.decodes++;
      return Array.from(Buffer.from(s, 'base64'), (b) => (b > 127 ? b - 256 : b));
    },
    formatDate(d, zone, fmt) {
      assert.equal(fmt, 'yyyy-MM-dd');
      log.zones.push(zone);
      return new Intl.DateTimeFormat('en-CA', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
    },
    newBlob(bytes, type, name) { return { bytes: Buffer.from(bytes.map((b) => b & 255)), type, name }; },
  };
  const NOW = Date.parse(now);
  class FixedDate extends Date {
    constructor(...a) { if (a.length) super(...a); else super(NOW); }
    static now() { return NOW; }
  }
  const ctx = { DriveApp, LockService, PropertiesService, ContentService, Utilities, Date: FixedDate };
  vm.runInNewContext(SRC, ctx);
  const out = (o) => { assert.equal(o.mime, 'MIME_JSON'); return JSON.parse(o.content); };
  const raw = (contents) => out(ctx.doPost({ postData: { contents } }));
  const post = (obj) => raw(JSON.stringify(obj));
  return { ctx, props, log, lock, hooks, folders, post, raw, get: () => out(ctx.doGet({})) };
}

const NAME = 'notal-oto-2026-12-11.zip';

test('R80: the file holds no address, key, name or e-mail, and only the two entry points are global functions', () => {
  assert.ok(!/https?:\/\//.test(SRC));
  assert.ok(!SRC.includes(String.fromCharCode(64)));
  assert.ok(!/\b(import|export)\b/.test(SRC.replace(/\/\/.*$/gm, '')));
  const b = bridge();
  assert.equal(typeof b.ctx.doGet, 'function');
  assert.equal(typeof b.ctx.doPost, 'function');
  assert.equal(b.ctx.MAX_BYTES, 7.5 * MB); // A3: 10 MB measured, minus a quarter
});

test('R80: doGet answers {ok:true, notal:1} and writes nothing', () => {
  const b = bridge();
  assert.deepEqual(b.get(), { ok: true, notal: 1 });
  assert.equal(b.log.byId.length + b.log.created.length, 0);
});

test('R80: a malformed body answers istek', () => {
  const b = bridge();
  for (const c of ['', '{', 'null', '[]', '"x"', '42']) assert.deepEqual(b.raw(c), { ok: false, why: 'istek' }, c);
  for (const e of [{}, undefined, { postData: {} }, { postData: { contents: 5 } }]) {
    assert.deepEqual(JSON.parse(b.ctx.doPost(e).content), { ok: false, why: 'istek' });
  }
  assert.deepEqual(b.post({ key: KEY, name: NAME }), { ok: false, why: 'istek' }); // no data
  assert.equal(b.folders.get('real').files.length, 0);
});

test('R80: a wrong, missing or unset key answers anahtar before anything else is looked at', () => {
  const b = bridge();
  for (const k of [KEY.slice(0, -1) + 'j', KEY.slice(1), KEY + 'a', '', 42, undefined]) {
    assert.deepEqual(b.post({ key: k, name: NAME, data: b64(ZIP) }), { ok: false, why: 'anahtar' }, String(k));
  }
  assert.deepEqual(b.post({ key: 'x', olcum: 'AAAA' }), { ok: false, why: 'anahtar' });
  assert.equal(b.log.decodes, 0);
  const unset = bridge({ key: null });
  assert.deepEqual(unset.post({ key: '', name: NAME, data: b64(ZIP) }), { ok: false, why: 'anahtar' });
  assert.equal(b.folders.get('real').files.length, 0);
});

test('R80: the key compare runs over the whole stored key (constant time, no early exit)', () => {
  assert.match(SRC, /function sameKey_\(/);
  const body = SRC.slice(SRC.indexOf('function sameKey_('), SRC.indexOf('\n}\n', SRC.indexOf('function sameKey_(')));
  assert.ok(!/return false|break/.test(body), 'no early exit in sameKey_');
});

test('R80: a bad name answers ad; ../ and / never reach Drive', () => {
  const b = bridge();
  const bad = ['notal-2026-12-11.zip', 'notal-oto-2026-12-11.ZIP', 'notal-oto-2026-12-11.zip.exe', ' notal-oto-2026-12-11.zip',
    'notal-oto-2026-12-11.zip\n', '../notal-oto-2026-12-11.zip', 'a/notal-oto-2026-12-11.zip', 'notal-oto-2026-12-11/../x.zip',
    'notal-oto-2026-1-11.zip', 'notal-oto-٢٠٢٦-12-11.zip', '', 42, undefined];
  for (const n of bad) assert.deepEqual(b.post({ key: KEY, name: n, data: b64(ZIP) }), { ok: false, why: 'ad' }, String(n));
  assert.equal(b.folders.get('real').files.length, 0);
  assert.equal(b.log.decodes, 0);
});

test('R80 / B6: only today or yesterday in Europe/Istanbul; two days old and tomorrow answer tarih', () => {
  const b = bridge();
  const send = (d) => b.post({ key: KEY, name: `notal-oto-${d}.zip`, data: b64(ZIP) });
  assert.deepEqual(send('2026-12-09'), { ok: false, why: 'tarih' }); // two days old in Istanbul
  assert.deepEqual(send('2026-12-12'), { ok: false, why: 'tarih' }); // tomorrow
  assert.deepEqual(send('2025-12-11'), { ok: false, why: 'tarih' });
  assert.deepEqual(send('2026-12-11'), { ok: true, bytes: ZIP.length }); // today there, though still 10 Dec in UTC
  assert.deepEqual(send('2026-12-10'), { ok: true, bytes: ZIP.length }); // yesterday
  assert.ok(b.log.zones.length > 0 && b.log.zones.every((z) => z === 'Europe/Istanbul'));
});

test('R80 / B1: data that is not base64 or does not start with PK 03 04 answers zip', () => {
  const b = bridge();
  const send = (data) => b.post({ key: KEY, name: NAME, data });
  assert.deepEqual(send('not base64!'), { ok: false, why: 'zip' });
  assert.deepEqual(send(b64(enc.encode('PK but text'))), { ok: false, why: 'zip' });
  assert.deepEqual(send(b64(new Uint8Array([0x50, 0x4b, 0x05, 0x06, 0, 0]))), { ok: false, why: 'zip' }); // empty-zip end record
  assert.deepEqual(send(''), { ok: false, why: 'zip' });
  assert.deepEqual(send(b64(ZIP.subarray(1))), { ok: false, why: 'zip' });
  assert.deepEqual(send(42), { ok: false, why: 'istek' });
  assert.equal(b.folders.get('real').files.length, 0);
});

test('R80 / B2: over the cap answers boyut; a long text is refused before it is decoded', () => {
  const b = bridge();
  b.ctx.MAX_BYTES = 3000; // a small cap for the test; the real one is checked above
  const big = new Uint8Array(3001);
  big.set([0x50, 0x4b, 0x03, 0x04]);
  assert.deepEqual(b.post({ key: KEY, name: NAME, data: b64(big) }), { ok: false, why: 'boyut' });
  assert.deepEqual(b.post({ key: KEY, name: NAME, data: 'A'.repeat(4 * 1001 + 4) }), { ok: false, why: 'boyut' });
  assert.equal(b.log.decodes, 0);
  const atCap = big.subarray(0, 3000);
  assert.deepEqual(b.post({ key: KEY, name: NAME, data: b64(atCap) }), { ok: true, bytes: 3000 });
  // After decoding (text within the length bound but more bytes than the cap): still boyut.
  b.ctx.MAX_BYTES = 2999;
  assert.deepEqual(b.post({ key: KEY, name: NAME, data: b64(atCap) }), { ok: false, why: 'boyut' });
});

test('R80 / B1: a real zip is written as application/zip and its md5 is equal after the round trip', () => {
  const b = bridge();
  assert.deepEqual(b.post({ key: KEY, name: NAME, data: b64(ZIP) }), { ok: true, bytes: ZIP.length });
  const [file] = b.folders.get('real').files;
  assert.equal(file.name, NAME);
  assert.equal(file.type, 'application/zip');
  assert.equal(md5(file.bytes), md5(ZIP));
  assert.equal(file.trashed, false);
});

test('R80 / B1: a second write of the same name leaves one live file and trashes the old one', () => {
  const b = bridge();
  const other = makeZip([{ name: 'notal.md', data: enc.encode('ikinci\n') }], new Date(2026, 11, 10, 10, 0, 0));
  const keep = 'notal-oto-2026-12-10.zip';
  assert.equal(b.post({ key: KEY, name: keep, data: b64(ZIP) }).ok, true);
  assert.equal(b.post({ key: KEY, name: NAME, data: b64(ZIP) }).ok, true);
  assert.equal(b.post({ key: KEY, name: NAME, data: b64(other) }).ok, true);
  const files = b.folders.get('real').files;
  const live = files.filter((f) => f.name === NAME && !f.trashed);
  assert.equal(live.length, 1);
  assert.equal(md5(live[0].bytes), md5(other));
  assert.equal(files.filter((f) => f.name === NAME && f.trashed).length, 1);
  assert.equal(files.find((f) => f.name === keep).trashed, false); // another day's file is left alone
});

test('R80 / B7: the folder is opened by its stored id, never by name, even with a decoy NotAl elsewhere', () => {
  const b = bridge();
  b.post({ key: KEY, name: NAME, data: b64(ZIP) });
  assert.deepEqual(b.log.byId, ['real']);
  assert.equal(b.log.byName, 0);
  assert.equal(b.log.created.length, 0);
  assert.equal(b.folders.get('decoy').files.length, 0);
  assert.equal(b.folders.get('real').files.length, 1);
});

test('R80 / B7: on first use NotAl is created once and its id stored; later writes open it by id', () => {
  const b = bridge({ folderProp: null });
  assert.equal(b.post({ key: KEY, name: NAME, data: b64(ZIP) }).ok, true);
  assert.deepEqual(b.log.created, ['NotAl']);
  const id = b.props.get('NOTAL_FOLDER');
  assert.ok(id && id !== 'real' && id !== 'decoy');
  assert.equal(b.post({ key: KEY, name: NAME, data: b64(ZIP) }).ok, true);
  assert.deepEqual(b.log.created, ['NotAl']);
  assert.ok(b.log.byId.includes(id));
  assert.equal(b.log.byName, 0);
  assert.equal(b.folders.get(id).files.filter((f) => !f.trashed).length, 1);
});

test('R80 / A3: olcum decodes and counts, answers {ok, bytes, ms} and writes nothing', () => {
  const b = bridge({ folderProp: null });
  const r = b.post({ key: KEY, olcum: b64(new Uint8Array(MB)) });
  assert.deepEqual(r, { ok: true, bytes: MB, ms: 0 }); // the fake clock stands still
  assert.equal(b.log.decodes, 1);
  assert.equal(b.log.byId.length + b.log.created.length, 0);
  assert.equal(b.props.has('NOTAL_FOLDER'), false);
  assert.deepEqual(b.post({ key: KEY, olcum: 'no base64!' }), { ok: false, why: 'istek' });
  assert.deepEqual(b.post({ key: KEY, olcum: 5 }), { ok: false, why: 'istek' });
});

test('R80: the folder lookup and the write run under the script lock, released after; waitLock is 30 s', () => {
  const b = bridge();
  assert.deepEqual(b.post({ key: KEY, name: NAME, data: b64(ZIP) }), { ok: true, bytes: ZIP.length });
  assert.deepEqual(b.log.waits, [30000]);
  assert.equal(b.log.unlocked, 0);
  assert.equal(b.lock.held, false);
  assert.equal(b.log.releases, 1);
});

test('R80: a lock that cannot be taken answers mesgul and writes nothing', () => {
  const b = bridge({ lockRefuse: true, folderProp: null });
  assert.deepEqual(b.post({ key: KEY, name: NAME, data: b64(ZIP) }), { ok: false, why: 'mesgul' });
  assert.equal(b.folders.get('real').files.length, 0);
  assert.equal(b.log.created.length, 0);
  assert.equal(b.props.has('NOTAL_FOLDER'), false);
  // A refusal before the lock (key, name, ...) does not wait for it.
  assert.deepEqual(b.post({ key: 'x', name: NAME, data: b64(ZIP) }), { ok: false, why: 'anahtar' });
  assert.equal(b.log.waits.length, 1);
});

test('R80: the lock is released when a Drive call throws', () => {
  const b = bridge();
  b.hooks.beforeCreateFile = () => { throw new Error('Drive quota'); };
  assert.throws(() => b.post({ key: KEY, name: NAME, data: b64(ZIP) }), /Drive quota/);
  assert.equal(b.lock.held, false);
  assert.equal(b.log.releases, 1);
  assert.deepEqual(b.post({ key: KEY, name: NAME, data: b64(ZIP) }), { ok: true, bytes: ZIP.length });
});

test('R80: two posts of the same name at once leave one live file, never none', () => {
  const b = bridge();
  const other = makeZip([{ name: 'notal.md', data: enc.encode('ikinci\n') }], new Date(2026, 11, 10, 10, 0, 0));
  let second;
  b.hooks.beforeCreateFile = () => { second = b.post({ key: KEY, name: NAME, data: b64(other) }); };
  assert.deepEqual(b.post({ key: KEY, name: NAME, data: b64(ZIP) }), { ok: true, bytes: ZIP.length });
  assert.deepEqual(second, { ok: false, why: 'mesgul' });
  const live = b.folders.get('real').files.filter((f) => f.name === NAME && !f.trashed);
  assert.equal(live.length, 1);
  assert.equal(md5(live[0].bytes), md5(ZIP));
});

test('R80 / B7: two first-use posts at once create one NotAl folder', () => {
  const b = bridge({ folderProp: null });
  let second;
  b.hooks.beforeCreateFolder = () => { second = b.post({ key: KEY, name: NAME, data: b64(ZIP) }); };
  assert.equal(b.post({ key: KEY, name: NAME, data: b64(ZIP) }).ok, true);
  assert.deepEqual(second, { ok: false, why: 'mesgul' });
  assert.deepEqual(b.log.created, ['NotAl']);
  assert.equal(b.folders.get(b.props.get('NOTAL_FOLDER')).files.length, 1);
});

test('R80 / B7: a stored folder id that Drive no longer finds answers klasor, writes nothing, keeps the id', () => {
  const b = bridge({ folderProp: 'gone' });
  assert.deepEqual(b.post({ key: KEY, name: NAME, data: b64(ZIP) }), { ok: false, why: 'klasor' });
  assert.deepEqual(b.log.byId, ['gone']);
  assert.equal(b.log.created.length, 0);
  assert.equal(b.log.byName, 0);
  assert.equal(b.props.get('NOTAL_FOLDER'), 'gone');
  assert.equal(b.folders.get('real').files.length + b.folders.get('decoy').files.length, 0);
  assert.equal(b.lock.held, false);
});

test('R80 / B7: a stored folder that is in the trash answers klasor and writes nothing into it', () => {
  const b = bridge({ trashedFolder: 'real' });
  assert.deepEqual(b.post({ key: KEY, name: NAME, data: b64(ZIP) }), { ok: false, why: 'klasor' });
  assert.equal(b.folders.get('real').files.length, 0);
  assert.equal(b.folders.get('decoy').files.length, 0);
  assert.equal(b.log.created.length, 0);
  assert.equal(b.log.byName, 0);
  assert.equal(b.props.get('NOTAL_FOLDER'), 'real');
  assert.equal(b.lock.held, false);
});

test('R80 / B7: after he deletes NOTAL_FOLDER, the next send makes a new NotAl (the documented recovery)', () => {
  const b = bridge({ folderProp: 'gone' });
  assert.equal(b.post({ key: KEY, name: NAME, data: b64(ZIP) }).why, 'klasor');
  b.props.delete('NOTAL_FOLDER');
  assert.deepEqual(b.post({ key: KEY, name: NAME, data: b64(ZIP) }), { ok: true, bytes: ZIP.length });
  assert.deepEqual(b.log.created, ['NotAl']);
  assert.equal(b.folders.get(b.props.get('NOTAL_FOLDER')).files.length, 1);
});

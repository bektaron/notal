// R37 picture store (design-pictures slice 2, B5, B6): IndexedDB `notal-gorseller` version 1 with the
// object stores `pics` (key path `id`) and `covers` (key path `key`; slice 3, R36). One request per call.
// `pics` records are only added, never replaced or deleted (R37). A `covers` record is put by book key (the
// later choice wins, B5) and deleted by "Kaldır"; its picture stays in `pics`. The pure parts take their
// store as a parameter, so node tests run them with fakes; IndexedDB itself lives only in the browser.
import { makeId } from './ids.js';
import { shrink as realShrink, QUOTE_MAX, COVER_MAX, THUMB_MAX } from './pics.js';

export const DB_NAME = 'notal-gorseller';
export const DB_VERSION = 1;
export const ADD_TRIES = 3;

const isBlob = (v) => typeof Blob !== 'undefined' && v instanceof Blob;

// B5: write under a new id; a key collision draws another id, at most `tries` times in all.
// add(id) returns a promise; newId(tried) returns an id not in the Set `tried`.
export async function addWithRetry(add, newId, tries = ADD_TRIES) {
  const tried = new Set();
  for (let i = 0; i < tries; i++) {
    let id;
    try {
      id = newId(tried);
      tried.add(id);
      await add(id);
      return { ok: true, id };
    } catch (err) {
      if (err && err.name === 'ConstraintError') continue;
      return { ok: false, reason: err && err.name === 'QuotaExceededError' ? 'full' : 'error' };
    }
  }
  return { ok: false, reason: 'error' };
}

// Errors that belong to the request, not to the connection; every other error may be a lost connection.
const REQUEST_ERRORS = new Set(['ConstraintError', 'QuotaExceededError', 'DataError', 'DataCloneError']);
export const isConnectionError = (err) => !(err && REQUEST_ERRORS.has(err.name));

// B6: after a connection error the connection is dropped and the request runs once more on a new one.
// conn: { get(): Promise<db>, reset() }.
export async function withReopen(conn, run) {
  try {
    return await run(await conn.get());
  } catch (err) {
    if (!isConnectionError(err)) throw err;
    conn.reset();
    return run(await conn.get());
  }
}

// R39 / §5: a record whose `blob` is not a Blob counts as missing. part 'thumb' falls back to the full picture.
export function picResult(rec, part) {
  if (!rec || !isBlob(rec.blob)) return { status: 'missing' };
  if (part === 'thumb' && isBlob(rec.thumb)) return { status: 'ok', blob: rec.thumb };
  return { status: 'ok', blob: rec.blob };
}

const isoNow = (clock) => clock().toISOString().replace(/\.\d{3}Z$/, 'Z');

// backend: { ready(): Promise<true>, add(record): Promise, get(id): Promise<record|undefined>,
//   putCover({ key, pic }): Promise, getCover(key): Promise<record|undefined>, deleteCover(key): Promise }.
// storage: navigator.storage or a fake (R45). shrink: src/pics.js shrink or a fake.
export function createPicStore({ backend, shrink = realShrink, clock = () => new Date(), random, storage } = {}) {
  let asked = false;

  async function available() {
    try {
      await backend.ready();
      return true;
    } catch {
      return false;
    }
  }

  // R45: on the first successful picture write, ask once for persistent storage if the call exists.
  function askPersist() {
    if (asked) return;
    asked = true;
    try {
      if (storage && typeof storage.persist === 'function') Promise.resolve(storage.persist()).catch(() => {});
    } catch { /* R45 is decided for either answer */ }
  }

  // R38 / B6: the picture at most `max`, its thumbnail at most THUMB_MAX, drawn from the shrunk picture so
  // the photo is decoded once; written with `add` (B5). Returns { ok:true, id } or { ok:false, reason }.
  async function writePicture(file, max) {
    let pic;
    let thumb;
    try {
      pic = await shrink(file, max);
      thumb = await shrink(pic.blob, THUMB_MAX);
    } catch {
      return { ok: false, reason: 'decode' };
    }
    const created = isoNow(clock);
    const r = await addWithRetry(
      (id) => backend.add({ id, blob: pic.blob, thumb: thumb.blob, w: pic.w, h: pic.h, created }),
      (tried) => makeId({ clock, random }, tried),
    );
    if (r.ok) askPersist();
    return r;
  }

  // R34: a quote picture. Returns { ok:true, id } or { ok:false, reason:'decode'|'full'|'error' }.
  const addPicture = (file) => writePicture(file, QUOTE_MAX);

  // R36 / B5: a cover. The picture is added to `pics` first, then `covers/<key>` is put to point at it.
  // If that put fails the failure is reported and the picture record stays unreferenced (R37).
  async function setCover(key, file) {
    if (typeof key !== 'string') return { ok: false, reason: 'error' };
    const r = await writePicture(file, COVER_MAX);
    if (!r.ok) return r;
    try {
      await backend.putCover({ key, pic: r.id });
    } catch (err) {
      return { ok: false, reason: err && err.name === 'QuotaExceededError' ? 'full' : 'error' };
    }
    return r;
  }

  // { status:'ok', pic } | { status:'missing' } | { status:'error' }. A record without a picture id is missing.
  async function getCover(key) {
    if (typeof key !== 'string') return { status: 'missing' };
    let rec;
    try {
      rec = await backend.getCover(key);
    } catch {
      return { status: 'error' };
    }
    return rec && typeof rec.pic === 'string' && rec.pic ? { status: 'ok', pic: rec.pic } : { status: 'missing' };
  }

  // R37: "Kaldır" on a cover deletes the `covers` record only.
  async function removeCover(key) {
    if (typeof key !== 'string') return { ok: false };
    try {
      await backend.deleteCover(key);
      return { ok: true };
    } catch {
      return { ok: false };
    }
  }

  async function read(id, part) {
    if (typeof id !== 'string' || !id) return { status: 'missing' };
    try {
      return picResult(await backend.get(id), part);
    } catch {
      return { status: 'error' };
    }
  }

  return { available, addPicture, setCover, getCover, removeCover,
    getThumb: (id) => read(id, 'thumb'), getFull: (id) => read(id, 'full') };
}

// ---------- IndexedDB backend (browser only) ----------
function openDb(idb) {
  return new Promise((ok, bad) => {
    if (!idb || typeof idb.open !== 'function') return bad(new Error('no IndexedDB'));
    let rq;
    try {
      rq = idb.open(DB_NAME, DB_VERSION);
    } catch (err) {
      return bad(err);
    }
    // Both stores now, so slice 3 needs no version step.
    rq.onupgradeneeded = () => {
      const db = rq.result;
      if (!db.objectStoreNames.contains('pics')) db.createObjectStore('pics', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('covers')) db.createObjectStore('covers', { keyPath: 'key' });
    };
    rq.onsuccess = () => ok(rq.result);
    rq.onerror = () => bad(rq.error || new Error('open'));
  });
}

function request(db, name, mode, run) {
  return new Promise((ok, bad) => {
    let tx;
    let rq;
    try {
      tx = db.transaction(name, mode);
      rq = run(tx.objectStore(name));
    } catch (err) {
      return bad(err);
    }
    let val;
    let err = null;
    rq.onsuccess = () => { val = rq.result; };
    rq.onerror = () => { err = rq.error; };
    tx.oncomplete = () => ok(val);
    tx.onabort = () => bad(err || tx.error || new Error('abort'));
  });
}

export function idbBackend(idb = globalThis.indexedDB) {
  let dbp = null;
  const conn = {
    get() {
      if (!dbp) {
        const p = openDb(idb).then((db) => {
          db.onclose = () => { if (dbp === p) dbp = null; };
          db.onversionchange = () => { db.close(); if (dbp === p) dbp = null; };
          return db;
        });
        p.catch(() => { if (dbp === p) dbp = null; });
        dbp = p;
      }
      return dbp;
    },
    reset() {
      const p = dbp;
      dbp = null;
      if (p) p.then((db) => { try { db.close(); } catch { /* already closed */ } }, () => {});
    },
  };
  return {
    ready: () => withReopen(conn, () => true),
    add: (rec) => withReopen(conn, (db) => request(db, 'pics', 'readwrite', (st) => st.add(rec))),
    get: (id) => withReopen(conn, (db) => request(db, 'pics', 'readonly', (st) => st.get(id))),
    // R36 / B5: covers are put by book key; the later choice wins. Only `covers` records are deleted.
    putCover: (rec) => withReopen(conn, (db) => request(db, 'covers', 'readwrite', (st) => st.put(rec))),
    getCover: (key) => withReopen(conn, (db) => request(db, 'covers', 'readonly', (st) => st.get(key))),
    deleteCover: (key) => withReopen(conn, (db) => request(db, 'covers', 'readwrite', (st) => st.delete(key))),
  };
}

// NotAl Drive bridge (docs/design-drive.md R80). A Google Apps Script web app that he deploys in his own
// account ("execute as me", access "anyone"); setup in docs/kurulum-drive.md (R81).
// It writes only into one folder of his Drive, `NotAl`, found by the id stored in the script property
// NOTAL_FOLDER. It never reads, lists or deletes anything else; an older file of the same name is moved to
// Drive's trash, where it stays recoverable for 30 days.
// Script properties: NOTAL_KEY (the key the phone shows, set by him) and NOTAL_FOLDER (set on first use).
// No address, key or name of anyone is written in this file.

// R84: the cap on the decoded zip, in bytes: A3 passed 10 MB, minus a quarter. The phone holds the same number.
var MAX_BYTES = 7.5 * 1024 * 1024;
var ZONE = 'Europe/Istanbul';
var FOLDER_NAME = 'NotAl';
var NAME_RE = /^notal-oto-(\d{4}-\d{2}-\d{2})\.zip$/;
var DAY_MS = 24 * 60 * 60 * 1000;

// R86: the phone's Dene probe.
function doGet(e) {
  return answer_({ ok: true, notal: 1 });
}

// R80: { key, name, data } writes a zip; { key, olcum } only measures (A3).
function doPost(e) {
  var req = parse_(e);
  if (!req) return answer_({ ok: false, why: 'istek' });
  var stored = PropertiesService.getScriptProperties().getProperty('NOTAL_KEY');
  if (typeof req.key !== 'string' || !stored || !sameKey_(req.key, stored)) return answer_({ ok: false, why: 'anahtar' });

  if (req.olcum !== undefined) return measure_(req.olcum);

  var m = typeof req.name === 'string' ? NAME_RE.exec(req.name) : null;
  if (!m) return answer_({ ok: false, why: 'ad' });
  var today = Utilities.formatDate(new Date(), ZONE, 'yyyy-MM-dd');
  var yesterday = Utilities.formatDate(new Date(Date.now() - DAY_MS), ZONE, 'yyyy-MM-dd');
  if (m[1] !== today && m[1] !== yesterday) return answer_({ ok: false, why: 'tarih' });

  if (typeof req.data !== 'string') return answer_({ ok: false, why: 'istek' });
  // A text longer than any base64 of MAX_BYTES is refused before it is decoded.
  if (req.data.length > Math.ceil(MAX_BYTES / 3) * 4) return answer_({ ok: false, why: 'boyut' });
  var bytes = decode_(req.data);
  if (!bytes) return answer_({ ok: false, why: 'zip' });
  if (bytes.length > MAX_BYTES) return answer_({ ok: false, why: 'boyut' });
  if (!isZip_(bytes)) return answer_({ ok: false, why: 'zip' });

  // One post at a time from here on: two posts of the same name would each trash the other's file, and two
  // first-use posts would each create a NotAl folder.
  var lock = LockService.getScriptLock();
  try {
    lock.waitLock(30000);
  } catch (err) {
    return answer_({ ok: false, why: 'mesgul' });
  }
  try {
    return write_(req.name, bytes);
  } finally {
    lock.releaseLock();
  }
}

// Under the script lock: the new file is created, then every other file of that name is trashed.
function write_(name, bytes) {
  var folder = folder_();
  if (!folder) return answer_({ ok: false, why: 'klasor' });
  var file = folder.createFile(Utilities.newBlob(bytes, 'application/zip', name));
  var newId = file.getId();
  var same = folder.getFilesByName(name);
  while (same.hasNext()) {
    var old = same.next();
    if (old.getId() !== newId) old.setTrashed(true);
  }
  return answer_({ ok: true, bytes: bytes.length });
}

// A3: decodes and counts; writes nothing.
function measure_(text) {
  if (typeof text !== 'string') return answer_({ ok: false, why: 'istek' });
  var t0 = Date.now();
  var bytes = decode_(text);
  if (!bytes) return answer_({ ok: false, why: 'istek' });
  return answer_({ ok: true, bytes: bytes.length, ms: Date.now() - t0 });
}

// The request body as a plain object, or null.
function parse_(e) {
  if (!e || !e.postData || typeof e.postData.contents !== 'string') return null;
  var v;
  try {
    v = JSON.parse(e.postData.contents);
  } catch (err) {
    return null;
  }
  if (v === null || typeof v !== 'object' || Array.isArray(v)) return null;
  return v;
}

// Constant time: every character of the stored key is compared, whatever the given key is.
function sameKey_(given, stored) {
  var diff = given.length ^ stored.length;
  for (var i = 0; i < stored.length; i++) {
    var g = i < given.length ? given.charCodeAt(i) : 0;
    diff |= g ^ stored.charCodeAt(i);
  }
  return diff === 0;
}

// Signed bytes (Apps Script), or null when the text is not base64.
function decode_(text) {
  try {
    return Utilities.base64Decode(text);
  } catch (err) {
    return null;
  }
}

// A zip starts with a local file header: P K 03 04.
function isZip_(bytes) {
  return bytes.length >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04;
}

// R80 / B7: created in his Drive root on first use, then opened only by its stored id. A stored id that Drive
// no longer finds, or a folder in the trash, gives null: the bridge never looks for NotAl by name and never
// replaces the id itself; he deletes NOTAL_FOLDER to get a new folder (docs/kurulum-drive.md).
function folder_() {
  var props = PropertiesService.getScriptProperties();
  var id = props.getProperty('NOTAL_FOLDER');
  if (id) {
    var found;
    try {
      found = DriveApp.getFolderById(id);
    } catch (err) {
      return null;
    }
    return found.isTrashed() ? null : found;
  }
  var folder = DriveApp.createFolder(FOLDER_NAME);
  props.setProperty('NOTAL_FOLDER', folder.getId());
  return folder;
}

function answer_(x) {
  return ContentService.createTextOutput(JSON.stringify(x)).setMimeType(ContentService.MimeType.JSON);
}

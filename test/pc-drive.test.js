// Slice 3 of docs/design-drive.md, PC side (R88): the Drive picker `pc/notal-drive.mjs` on scratch folders,
// the importer's dry run on a truncated `oto` zip, and §7's two-day case (rename, delete, edit; B4).
// Invented books only; every Drive folder and vault is a fresh temp folder removed afterwards.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { makeZip } from '../src/zip.js';
import { buildZip } from '../src/zipexport.js';
import { bookKey } from '../src/books.js';
import { md5 } from '../pc/lib/merge.mjs';
import { OTO_NAME, STABLE_MS, listOto, pickNewest, runDrive } from '../pc/lib/drivepick.mjs';
import { main as importer } from '../pc/notal-al.mjs';

const enc = new TextEncoder();
const NOW = Date.UTC(2026, 11, 10, 12, 0, 0);
const AGO = (s) => (NOW - s * 1000) / 1000; // seconds, for utimesSync

function mkDir(t, prefix) {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  t.after(() => fs.rmSync(d, { recursive: true, force: true }));
  return d;
}
const P = (d, rel) => path.join(d, ...rel.split('/'));
function put(d, rel, data, ageS = 600) {
  const p = P(d, rel);
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, data);
  fs.utimesSync(p, AGO(ageS), AGO(ageS));
  return p;
}
// Every file under a folder with its md5 and mtime: a listing that shows any write.
function snapshot(d) {
  if (!fs.existsSync(d)) return null;
  return fs.readdirSync(d, { recursive: true }).sort().map((f) => {
    const s = fs.statSync(path.join(d, f));
    return s.isFile() ? `${f} ${md5(fs.readFileSync(path.join(d, f)))} ${s.mtimeMs}` : `${f}/`;
  });
}
const summary = (r) => {
  const last = r.lines.at(-1);
  assert.ok(last.startsWith('NOTAL-DRIVE '), last);
  return JSON.parse(last.slice('NOTAL-DRIVE '.length));
};
const drive = (dir, vault, args = [], o = {}) => runDrive([dir, ...args], { vault, now: NOW, ...o });

let stamp = 0;
const zipBytes = (tag) => makeZip([{ name: 'notal.json', data: enc.encode(`{"tag":"${tag}"}`) }], new Date(2026, 11, 9, 10, 0, 2 * ++stamp));

// ---------- choice ----------

test('R88: the name pattern is exact', () => {
  for (const ok of ['notal-oto-2026-12-10.zip']) assert.match(ok, OTO_NAME);
  for (const no of ['notal-oto-2026-12-10.zip.tmp', 'notal-2026-12-10.zip', 'notal-oto-2026-12-1.zip', 'notal-oto-2026-12-10 (1).zip', 'x-notal-oto-2026-12-10.zip', 'notal-oto-2026-12-10.ZIP', 'notal-oto-20261210.zip']) {
    assert.doesNotMatch(no, OTO_NAME, no);
  }
});

test('R88: newest by the date in the name, then by mtime; other names ignored', (t) => {
  const d = mkDir(t, 'notal-drive-');
  put(d, 'notal-oto-2026-12-08.zip', zipBytes('a'), 100); // newest mtime, oldest date
  put(d, 'notal-oto-2026-12-10.zip', zipBytes('b'), 900);
  put(d, 'notal-oto-2026-12-09.zip', zipBytes('c'), 200);
  put(d, 'notal-oto-2026-12-11.zip.tmp', zipBytes('d'), 100);
  put(d, 'notal-2026-12-12.zip', zipBytes('e'), 100);
  put(d, 'notal-oto-2026-12-13 (1).zip', zipBytes('f'), 100);
  fs.mkdirSync(P(d, 'notal-oto-2026-12-14.zip')); // a folder with the name is not a file
  assert.deepEqual(listOto(d).map((f) => f.name).sort(), ['notal-oto-2026-12-08.zip', 'notal-oto-2026-12-09.zip', 'notal-oto-2026-12-10.zip']);
  assert.equal(pickNewest(listOto(d)).name, 'notal-oto-2026-12-10.zip');
  // same date (only reachable through the list): the later mtime wins
  assert.equal(pickNewest([{ name: 'x', date: '2026-12-10', mtimeMs: 5 }, { name: 'y', date: '2026-12-10', mtimeMs: 9 }, { name: 'z', date: '2026-12-09', mtimeMs: 99 }]).name, 'y');
  assert.equal(pickNewest([]), null);

  const v = mkDir(t, 'notal-vault-');
  const r = drive(d, v);
  assert.equal(r.code, 0);
  const s = summary(r);
  assert.equal(s.durum, 'aday');
  assert.equal(s.dosya, 'notal-oto-2026-12-10.zip');
  assert.equal(s.md5, md5(fs.readFileSync(P(d, 'notal-oto-2026-12-10.zip'))));
  assert.equal(s.hedef, 'inbox/notal-oto-2026-12-10.zip');
});

test('R88: no oto file → yok, exit 0', (t) => {
  const d = mkDir(t, 'notal-drive-');
  put(d, 'notal-2026-12-10.zip', zipBytes('x'));
  const r = drive(d, mkDir(t, 'notal-vault-'), ['--copy']);
  assert.equal(r.code, 0);
  assert.equal(summary(r).durum, 'yok');
});

test('R88: missing Drive folder → klasor-yok, exit 1; wrong arguments exit 1', (t) => {
  const v = mkDir(t, 'notal-vault-');
  const r = drive(path.join(v, 'yok-boyle-klasor'), v);
  assert.equal(r.code, 1);
  assert.equal(summary(r).durum, 'klasor-yok');
  assert.equal(runDrive([], { vault: v, now: NOW }).code, 1);
  assert.equal(runDrive(['a', 'b'], { vault: v, now: NOW }).code, 1);
  assert.equal(runDrive(['a', '--move'], { vault: v, now: NOW }).code, 1);
});

// ---------- stability, skip ----------

test('R88: a file written 30 s ago → bekle; nothing copied even with --copy', (t) => {
  const d = mkDir(t, 'notal-drive-');
  const v = mkDir(t, 'notal-vault-');
  put(d, 'notal-oto-2026-12-10.zip', zipBytes('a'), 30);
  const before = snapshot(v);
  const r = drive(d, v, ['--copy']);
  assert.equal(r.code, 0);
  const s = summary(r);
  assert.equal(s.durum, 'bekle');
  assert.equal(s.dosya, 'notal-oto-2026-12-10.zip');
  assert.deepEqual(snapshot(v), before);
  assert.equal(STABLE_MS, 60000);
  // exactly 60 s is stable
  fs.utimesSync(P(d, 'notal-oto-2026-12-10.zip'), AGO(60), AGO(60));
  assert.equal(summary(drive(d, v)).durum, 'aday');
  // a time in the future (clock skew) is not stable
  fs.utimesSync(P(d, 'notal-oto-2026-12-10.zip'), AGO(-120), AGO(-120));
  assert.equal(summary(drive(d, v)).durum, 'bekle');
});

test('R88: md5 already in inbox/ or resources/notal/ → zaten-var, nothing copied', (t) => {
  for (const where of ['inbox/eski-ad.zip', 'resources/notal/k1.zip']) {
    const d = mkDir(t, 'notal-drive-');
    const v = mkDir(t, 'notal-vault-');
    const z = zipBytes('a');
    put(d, 'notal-oto-2026-12-10.zip', z);
    put(v, where, z);
    put(v, 'inbox/baska.zip', zipBytes('b'));
    const before = snapshot(v);
    const r = drive(d, v, ['--copy']);
    assert.equal(r.code, 0, where);
    const s = summary(r);
    assert.equal(s.durum, 'zaten-var', where);
    assert.equal(s.md5, md5(z));
    assert.ok(r.lines.some((l) => l.includes(where)), where);
    assert.deepEqual(snapshot(v), before, where);
  }
});

// ---------- copy ----------

test('R88: --copy lands in inbox/ with an equal md5; the Drive folder is untouched', (t) => {
  const d = mkDir(t, 'notal-drive-');
  const v = mkDir(t, 'notal-vault-');
  const z = zipBytes('a');
  const src = put(d, 'notal-oto-2026-12-10.zip', z);
  put(d, 'notal-oto-2026-12-09.zip', zipBytes('old'));
  const srcStat = fs.statSync(src);
  const driveBefore = snapshot(d);
  const r = drive(d, v, ['--copy']);
  assert.equal(r.code, 0);
  const s = summary(r);
  assert.deepEqual(s, { durum: 'kopyalandi', deneme: false, dosya: 'notal-oto-2026-12-10.zip', md5: md5(z), hedef: 'inbox/notal-oto-2026-12-10.zip' });
  assert.equal(md5(fs.readFileSync(P(v, 'inbox/notal-oto-2026-12-10.zip'))), md5(z));
  assert.deepEqual(fs.readdirSync(P(v, 'inbox')), ['notal-oto-2026-12-10.zip'], 'no temp file left');
  assert.deepEqual(snapshot(d), driveBefore);
  assert.equal(fs.statSync(src).mtimeMs, srcStat.mtimeMs);
  assert.equal(md5(fs.readFileSync(src)), md5(z));
  // a second run finds it in inbox/
  assert.equal(summary(drive(d, v, ['--copy'])).durum, 'zaten-var');
});

test('R88: a taken name gets -2, then -3', (t) => {
  const d = mkDir(t, 'notal-drive-');
  const v = mkDir(t, 'notal-vault-');
  put(v, 'inbox/notal-oto-2026-12-10.zip', zipBytes('other'));
  const z = zipBytes('a');
  put(d, 'notal-oto-2026-12-10.zip', z);
  const r = drive(d, v); // plan names the free name
  assert.equal(summary(r).hedef, 'inbox/notal-oto-2026-12-10-2.zip');
  const r2 = drive(d, v, ['--copy']);
  assert.equal(summary(r2).hedef, 'inbox/notal-oto-2026-12-10-2.zip');
  assert.equal(md5(fs.readFileSync(P(v, 'inbox/notal-oto-2026-12-10-2.zip'))), md5(z));
  fs.writeFileSync(P(d, 'notal-oto-2026-12-10.zip'), zipBytes('b'));
  fs.utimesSync(P(d, 'notal-oto-2026-12-10.zip'), AGO(600), AGO(600));
  assert.equal(summary(drive(d, v, ['--copy'])).hedef, 'inbox/notal-oto-2026-12-10-3.zip');
});

test('R88: a copy read back with another md5 → kopya-bozuk, exit 1, only its own copy removed', (t) => {
  const d = mkDir(t, 'notal-drive-');
  const v = mkDir(t, 'notal-vault-');
  const z = zipBytes('a');
  put(d, 'notal-oto-2026-12-10.zip', z);
  put(v, 'inbox/onceki.zip', zipBytes('his'));
  const driveBefore = snapshot(d);
  const bad = (p, data) => { const b = Buffer.from(data); b[b.length - 1] ^= 1; fs.writeFileSync(p, b, { flag: 'wx' }); };
  const r = drive(d, v, ['--copy'], { writeFile: bad });
  assert.equal(r.code, 1);
  assert.equal(summary(r).durum, 'kopya-bozuk');
  assert.deepEqual(fs.readdirSync(P(v, 'inbox')), ['onceki.zip']);
  assert.deepEqual(snapshot(d), driveBefore);
});

test('R88: a plan-only run writes nothing anywhere', (t) => {
  const d = mkDir(t, 'notal-drive-');
  const v = mkDir(t, 'notal-vault-');
  put(d, 'notal-oto-2026-12-10.zip', zipBytes('a'));
  put(v, 'resources/notal/k.zip', zipBytes('k'));
  const vb = snapshot(v);
  const db = snapshot(d);
  const r = drive(d, v);
  assert.equal(r.code, 0);
  assert.equal(summary(r).deneme, true);
  assert.deepEqual(snapshot(v), vb);
  assert.ok(!fs.existsSync(P(v, 'inbox')), 'inbox/ not created');
  assert.deepEqual(snapshot(d), db);
});

// ---------- the skill's order: the importer's dry run first ----------

test('R88 / B5: the importer --dry-run rejects a truncated oto zip and writes nothing', (t) => {
  const d = mkDir(t, 'notal-drive-');
  const scratch = mkDir(t, 'notal-scratch-');
  const q = { id: '20261209T100000Z-a001', title: 'Kuğu', author: 'Ada', page: '', quote: 'söz', note: '', tags: [], date: '2026-12-09', edited: '' };
  const full = makeZip([{ name: 'notal.json', data: enc.encode(JSON.stringify({ format: 'notal', version: 1, quotes: [q] })) }], new Date(2026, 11, 9));
  const file = put(d, 'notal-oto-2026-12-10.zip', full.subarray(0, Math.floor(full.length / 2)));
  const r = importer([file, scratch, '--dry-run'], { today: '2026-12-10', wait: () => {} });
  assert.equal(r.code, 1);
  assert.equal(JSON.parse(r.lines.at(-1).slice('NOTAL-OZET '.length)).durum, 'reddedildi');
  assert.deepEqual(fs.readdirSync(scratch), []);
});

// ---------- §7: two daily full zips (B4) ----------

test('§7 / B4: rename, phone delete, note delete and edit across two daily oto zips', async (t) => {
  const v = mkDir(t, 'notal-vault-');
  const none = { getFull: async () => ({ status: 'missing' }), getCover: async () => ({ status: 'missing' }) };
  const books = (qs) => [...new Map(qs.map((x) => [bookKey(x), { key: bookKey(x), status: 'reading', opened: x.date, closed: '' }])).values()];
  const oto = async (qs, when) => (await buildZip({ quotes: qs, books: books(qs), date: '2026-12-10', source: none }, when)).bytes;
  const base = { author: 'Ada', page: '', note: '', tags: [], date: '2026-12-09', edited: '' };
  const q1 = { ...base, id: '20261209T100000Z-b001', title: 'Eski Ad', quote: 'bir' };
  const q2 = { ...base, id: '20261209T100000Z-b002', title: 'Kuğu', quote: 'telefonda silinecek' };
  const q3 = { ...base, id: '20261209T100000Z-b003', title: 'Kuğu', quote: 'eski hali' };
  const q4 = { ...base, id: '20261209T100000Z-b004', title: 'Kuğu', quote: 'notta silinecek' };
  const opts = { today: '2026-12-10', wait: () => {} };

  // day 1: copied into inbox/, imported, kept
  const z1 = await oto([q1, q2, q3, q4], new Date(2026, 11, 10, 21, 0, 0));
  const in1 = put(v, 'inbox/notal-oto-2026-12-10.zip', z1);
  assert.equal(importer([in1, v], opts).code, 0);
  fs.mkdirSync(P(v, 'resources/notal'), { recursive: true });
  fs.renameSync(in1, P(v, 'resources/notal/notal-oto-2026-12-10.zip'));
  const kugu = P(v, 'outputs/notlar/kitaplar/kugu.md');
  // he deletes q4's block from his note
  const blk4 = `> notta silinecek\n> — 9 Aralık 2026\n\n^q-${q4.id.toLowerCase()}\n`;
  const text1 = fs.readFileSync(kugu, 'utf8');
  assert.ok(text1.includes(blk4));
  fs.writeFileSync(kugu, text1.replace('\n' + blk4, ''));
  const before = fs.readFileSync(kugu, 'utf8');

  // day 2: book renamed, q2 deleted on the phone, q3 edited; q4 still in the full zip
  const later = '2026-12-11T08:00:00.000Z';
  const z2 = await oto([{ ...q1, title: 'Yeni Ad' }, { ...q3, quote: 'yeni hali', edited: later }, q4], new Date(2026, 11, 11, 21, 0, 0));
  assert.notEqual(md5(z1), md5(z2));
  const in2 = put(v, 'inbox/notal-oto-2026-12-11.zip', z2);
  const r = importer([in2, v], { ...opts, today: '2026-12-11' });
  assert.equal(r.code, 2);
  const s = JSON.parse(r.lines.at(-1).slice('NOTAL-OZET '.length));
  assert.equal(s.durum, 'kismi');
  assert.equal(s.alinti, 0);
  assert.ok(r.lines.includes('Atlandı: Yeni Ad — Ada — Not bulunamadı: Yeni Ad'), r.lines.join('\n'));
  assert.equal(fs.readFileSync(kugu, 'utf8'), before, 'q4 not re-added, q2 kept, q3 not rewritten');
  const rep = fs.readFileSync(P(v, s.rapor), 'utf8');
  assert.equal(rep.split('### Telefonda değişen alıntı').length - 1, 1);
  assert.ok(rep.includes(`### Telefonda değişen alıntı \`^q-${q3.id.toLowerCase()}\``));
  assert.ok(rep.includes('Kitap adı telefonda değişmiş: Eski Ad — Ada → Yeni Ad — Ada'));
});

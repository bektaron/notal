// Slice 1 of docs/design-pc-import.md: the importer on temporary vaults (R50–R58, G2–G15). Invented books
// only; every vault is a fresh temp folder removed afterwards. Expected note texts are written from the page.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { makeZip } from '../src/zip.js';
import { toJson, toMarkdown } from '../src/export.js';
import { bookKey } from '../src/books.js';
import { runImport } from '../pc/lib/merge.mjs';
import { main } from '../pc/notal-al.mjs';

const enc = new TextEncoder();
const noWait = () => {};
const jpg = (k) => new Uint8Array([0xff, 0xd8, 0xff, 0xe0, k]);
let stamp = 0;

function mkVault(t) {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'notal-vault-'));
  t.after(() => fs.rmSync(d, { recursive: true, force: true }));
  return d;
}

let n = 0;
const q = (o) => ({ id: `20261209T100000Z-${String(++n).padStart(4, '0')}`, title: 'Kuğu', author: 'Ada', page: '', quote: 'söz', note: '', tags: [], date: '2026-12-09', edited: '', ...o });
const entry = (qq, o) => ({ key: bookKey(qq), status: 'reading', opened: qq.date, closed: '', ...o });

// A NotAl zip as the phone builds it; each call gets another file time, so two zips never share an md5.
function zipOf(quotes, { books = [], pics = {}, covers = {} } = {}) {
  const entries = [
    { name: 'notal.md', data: enc.encode(toMarkdown(quotes)) },
    { name: 'notal.json', data: enc.encode(toJson(quotes, books)) },
  ];
  for (const [id, d] of Object.entries(pics)) entries.push({ name: `gorseller/${id}.jpg`, data: d });
  for (const [s, d] of Object.entries(covers)) entries.push({ name: `kapak/${s}.jpg`, data: d });
  return makeZip(entries, new Date(2026, 11, 9, 10, 0, 2 * ++stamp));
}

const P = (v, rel) => path.join(v, ...rel.split('/'));
const read = (v, rel) => fs.readFileSync(P(v, rel), 'utf8');
const write = (v, rel, text) => { fs.mkdirSync(path.dirname(P(v, rel)), { recursive: true }); fs.writeFileSync(P(v, rel), text); };
const keep = (v, zip, name = `k${++stamp}.zip`) => write(v, `resources/notal/${name}`, zip);
const run = (v, zip, o = {}) => runImport(zip, v, { today: '2026-12-10', wait: noWait, ...o });
function cli(v, zip, args = [], o = {}) {
  const z = P(v, `inbox/notal-${++stamp}.zip`);
  fs.mkdirSync(path.dirname(z), { recursive: true });
  fs.writeFileSync(z, zip);
  return main([z, v, ...args], { today: '2026-12-10', wait: noWait, ...o });
}
const K = 'outputs/notlar/kitaplar';
const listAll = (dir) => (fs.existsSync(dir) ? fs.readdirSync(dir, { recursive: true }).map((f) => f.split(path.sep).join('/')).sort() : []);

// ---------- R51 / R52 exact text, through the CLI ----------

test('R51 / R52 / G1 / G3: exact note text — full quote, picture-only quote, cover, escaped title, done book, reserved name', (t) => {
  const v = mkVault(t);
  const a1 = { id: '20261209T093305Z-vvyw', title: 'Anlam Haritaları', author: 'Jordan B. Peterson', page: '115', quote: 'Birinci satır\nİkinci satır', note: 'Not bir\nNot iki', tags: ['ahlak', 'Şema'], date: '2026-12-09', edited: '' };
  const a2 = { ...a1, id: '20261210T101010Z-abcd', page: '', quote: '', note: '', tags: [], date: '2026-12-10', pics: ['P1', 'p2', 'yok', 'bozuk'] };
  const b1 = { id: '20261201T080000Z-b001', title: 'Ahlak: "İyi" #Kötü *1*', author: 'Ş. Işıl', page: '', quote: 'Söz', note: '', tags: [], date: '2026-12-01', edited: '' };
  const c1 = { id: '20261202T080000Z-c001', title: 'Con', author: '', page: '', quote: 'Kısa', note: '', tags: [], date: '2026-12-02', edited: '' };
  const zip = zipOf([a1, a2, b1, c1], {
    books: [entry(a1, { opened: '2026-12-09' }), entry(b1, { status: 'done', opened: '2026-11-01', closed: '2026-12-05' })],
    pics: { P1: jpg(1), p2: jpg(2), bozuk: enc.encode('GIF89a') },
    covers: { 'anlam-haritalari': jpg(9) },
  });
  const r = cli(v, zip);
  assert.equal(r.code, 0, r.lines.join('\n'));

  assert.equal(read(v, `${K}/anlam-haritalari.md`),
    '---\n' +
    'tip: kart\n' +
    'surum: "1.0"\n' +
    'guncelleme: 2026-12-10\n' +
    'tags:\n' +
    '  - tip/kart\n' +
    '  - kaynak/uretim-kullanici\n' +
    'notal: "anlam haritalari / jordan b. peterson"\n' +
    'yazar: "Jordan B. Peterson"\n' +
    'baslangic: 2026-12-09\n' +
    'bitis: ""\n' +
    'aciklama: >\n' +
    "  NotAl'dan aktarılan okuma notları.\n" +
    '---\n' +
    '**Anlam Haritaları** — Jordan B. Peterson\n' +
    '\n' +
    '![[outputs/notlar/kitaplar/anlam-haritalari/kapak.jpg]]\n' +
    '\n' +
    '> Birinci satır\n' +
    '> İkinci satır\n' +
    '> — s. 115 · 9 Aralık 2026\n' +
    '> Not: Not bir\n' +
    '>   Not iki\n' +
    '> Etiketler: ahlak, Şema\n' +
    '\n' +
    '^q-20261209t093305z-vvyw\n' +
    '\n' +
    '> — 10 Aralık 2026\n' +
    '> ![[outputs/notlar/kitaplar/anlam-haritalari/P1.jpg]]\n' +
    '> ![[outputs/notlar/kitaplar/anlam-haritalari/p2.jpg]]\n' +
    '\n' +
    '^q-20261210t101010z-abcd\n');
  assert.deepEqual(listAll(P(v, `${K}/anlam-haritalari`)), ['P1.jpg', 'kapak.jpg', 'p2.jpg']);
  assert.deepEqual([...fs.readFileSync(P(v, `${K}/anlam-haritalari/kapak.jpg`))], [...jpg(9)]);

  assert.equal(read(v, `${K}/ahlak-iyi-kotu-1.md`),
    '---\n' +
    'tip: kart\n' +
    'surum: "1.0"\n' +
    'guncelleme: 2026-12-10\n' +
    'tags:\n' +
    '  - tip/kart\n' +
    '  - kaynak/uretim-kullanici\n' +
    'notal: "ahlak: \\"iyi\\" #kötü *1* / ş. işil"\n' +
    'yazar: "Ş. Işıl"\n' +
    'baslangic: 2026-11-01\n' +
    'bitis: 2026-12-05\n' +
    'aciklama: >\n' +
    "  NotAl'dan aktarılan okuma notları.\n" +
    '---\n' +
    '**Ahlak: "İyi" \\#Kötü \\*1\\*** — Ş. Işıl\n' +
    '\n' +
    '> Söz\n' +
    '> — 1 Aralık 2026\n' +
    '\n' +
    '^q-20261201t080000z-b001\n');
  assert.ok(!fs.existsSync(P(v, `${K}/ahlak-iyi-kotu-1`)), 'no picture folder without pictures');

  // R50 / F10: a reserved device name gets -kitap; no author → title alone
  assert.ok(read(v, `${K}/con-kitap.md`).includes('---\n**Con**\n\n> Kısa\n'));

  // R57: missing and non-JPEG pictures are reported; the summary line counts
  const rep = read(v, 'outputs/reports/notal-aktarim-2026-12-10.md');
  assert.ok(rep.startsWith('---\ntip: rapor\nsurum: "1.0"\nguncelleme: 2026-12-10\n'));
  assert.ok(rep.includes("- Görsel zip'te yok: yok — ^q-20261210t101010z-abcd"));
  assert.ok(rep.includes('- Görsel JPEG değil, yazılmadı: bozuk — ^q-20261210t101010z-abcd'));
  assert.ok(rep.includes('## Anlam Haritaları — Jordan B. Peterson'));
  const sum = JSON.parse(r.lines.at(-1).replace(/^NOTAL-OZET /, ''));
  assert.deepEqual(sum, { durum: 'tamam', deneme: false, yeni_not: 3, buyuyen_not: 0, alinti: 4, gorsel: 2, atlanan_kitap: 0, rapor: 'outputs/reports/notal-aktarim-2026-12-10.md', isbn_yazilan: 0, isbn_alinamayan: 0 });
  assert.ok(r.lines.includes('Yeni not: outputs/notlar/kitaplar/anlam-haritalari.md — 2 alıntı, 2 görsel, kapak'));
});

test('R52 / G11: a non-JPEG cover is reported and gets no line; v1 JSON books open on the earliest date', (t) => {
  const v = mkVault(t);
  const a = q({ title: 'Ilık Su', author: '', date: '2026-12-03' });
  const b = q({ title: 'Ilık Su', author: '', date: '2026-12-01' });
  const zip = makeZip([{ name: 'notal.json', data: enc.encode(JSON.stringify({ version: 1, quotes: [a, b] })) }, { name: 'kapak/ilik-su.jpg', data: enc.encode('PNG') }]);
  const r = run(v, zip);
  assert.equal(r.status, 'ok');
  const text = read(v, `${K}/ilik-su.md`);
  assert.ok(text.includes('\nbaslangic: 2026-12-01\nbitis: ""\n'));
  assert.ok(text.includes('---\n**Ilık Su**\n\n> söz\n'));
  assert.deepEqual(r.books[0].issues, ['Kapak JPEG değil, yazılmadı']);
});

// ---------- R50 ----------

test('R50: -2 by file and by folder, both skipped in turn', (t) => {
  const v = mkVault(t);
  write(v, `${K}/kugu.md`, '---\nnotal: "baska / kitap"\n---\n');
  fs.mkdirSync(P(v, `${K}/kugu-2`), { recursive: true });
  const r = run(v, zipOf([q({})]));
  assert.equal(r.books[0].note, `${K}/kugu-3.md`);
  assert.equal(read(v, `${K}/kugu.md`), '---\nnotal: "baska / kitap"\n---\n');
});

test('R50 / G2 / G6: a note moved into a sub-folder is still found, İ/ı fold, quoted or bare notal line', (t) => {
  const v = mkVault(t);
  const q1 = q({ title: 'Işık Yolu', author: 'İlhan', pics: ['r1'] });
  const z1 = zipOf([q1], { pics: { r1: jpg(1) } });
  assert.equal(run(v, z1).books[0].note, `${K}/isik-yolu.md`);
  keep(v, z1);
  fs.mkdirSync(P(v, `${K}/okunan`));
  fs.renameSync(P(v, `${K}/isik-yolu.md`), P(v, `${K}/okunan/isik-yolu.md`));

  const forms = ["notal: 'işik yolu / ilhan'", 'notal: Işık Yolu / İlhan  ', 'notal:   "işik yolu / ilhan"'];
  for (const [i, form] of forms.entries()) {
    const file = `${K}/okunan/isik-yolu.md`;
    write(v, file, read(v, file).replace(/^notal:.*$/m, form));
    const qn = q({ title: i % 2 ? 'IŞIK YOLU' : 'ışık yolu', author: 'ilhan', pics: [`s${i}`] });
    const r = run(v, zipOf([q1, qn], { pics: { r1: jpg(1), [`s${i}`]: jpg(2) } }));
    assert.equal(r.books[0].action, 'grew', form);
    assert.equal(r.books[0].note, file);
    // G6: the pictures go to the folder the note's embeds already point to
    assert.ok(fs.existsSync(P(v, `${K}/isik-yolu/s${i}.jpg`)));
    assert.ok(read(v, file).includes(`> ![[outputs/notlar/kitaplar/isik-yolu/s${i}.jpg]]\n\n^q-${qn.id.toLowerCase()}\n`));
    assert.ok(read(v, file).includes(form));
  }
  assert.ok(!fs.existsSync(P(v, `${K}/isik-yolu.md`)));
});

test('R50: a note deleted after import → "Not bulunamadı", nothing written, exit 2', (t) => {
  const v = mkVault(t);
  const q1 = q({ title: 'Şiir Defteri', author: 'Ğ' });
  const z1 = zipOf([q1]);
  run(v, z1);
  keep(v, z1);
  fs.rmSync(P(v, `${K}/siir-defteri.md`));
  const r = cli(v, zipOf([q1, q({ title: 'Şiir Defteri', author: 'Ğ' })]));
  assert.equal(r.code, 2);
  assert.ok(r.lines.includes('Atlandı: Şiir Defteri — Ğ — Not bulunamadı: Şiir Defteri'));
  assert.deepEqual(listAll(P(v, K)), []);
  assert.ok(read(v, 'outputs/reports/notal-aktarim-2026-12-10.md').includes('- Atlandı: Not bulunamadı: Şiir Defteri'));
});

test('R43 / G5: 40-character slug cut; a 64-character picture id is valid, 65 is not; case-twin ids', (t) => {
  const v = mkVault(t);
  const id64 = 'A'.repeat(64);
  const id65 = 'b'.repeat(65);
  const a = q({ title: 'Çiçeklerin Sessiz Dili Üzerine Bir Deneme Kitabı', author: '', pics: [id64, id65, 'Ab', 'aB'] });
  const r = run(v, zipOf([a], { pics: { [id64]: jpg(1), [id65]: jpg(2), Ab: jpg(3), aB: jpg(4) } }));
  const b = r.books[0];
  assert.equal(b.note, `${K}/ciceklerin-sessiz-dili-uzerine-bir-denem.md`);
  assert.deepEqual(listAll(P(v, `${K}/ciceklerin-sessiz-dili-uzerine-bir-denem`)), [`${id64}.jpg`, 'Ab.jpg']);
  assert.ok(b.issues.includes(`Görsel yazılmadı (geçersiz ad): ${id65} — ^q-${a.id.toLowerCase()}`));
  assert.ok(b.issues.includes(`Görsel yazılmadı (yalnız büyük/küçük harfle ayrılan ad): aB — ^q-${a.id.toLowerCase()}`));
});

// ---------- R54 ----------

function firstImport(t, quotes, opts) {
  const v = mkVault(t);
  const z = zipOf(quotes, opts);
  const r = run(v, z);
  keep(v, z);
  return { v, r, file: r.books[0].note };
}

test('R54: a second run appends only new ids; a deleted block stays gone; his lines kept byte for byte', (t) => {
  const q1 = q({ title: 'Kuğu', quote: 'bir' });
  const q2 = q({ title: 'Kuğu', quote: 'iki', date: '2026-12-08' });
  const { v, file } = firstImport(t, [q1, q2]);
  const before = read(v, file);
  const mine = before
    .replace('**Kuğu** — Ada\n', '**Kuğu** — Ada\n\nBenim düşüncem: [[Kant]] #etik  \n')
    .replace(`> iki\n> — 8 Aralık 2026\n\n^q-${q2.id.toLowerCase()}\n\n`, '');
  assert.notEqual(mine, before);
  write(v, file, mine);
  const q3 = q({ title: 'Kuğu', quote: 'üç', date: '2026-12-10' });
  const r = run(v, zipOf([q1, q2, q3]), { today: '2026-12-11' });
  assert.equal(r.books[0].action, 'grew');
  assert.equal(r.books[0].added, 1);
  assert.equal(read(v, file),
    mine.replace('guncelleme: 2026-12-10', 'guncelleme: 2026-12-11') +
    '\n> üç\n> — 10 Aralık 2026\n\n^q-' + q3.id.toLowerCase() + '\n');
});

test('R54 / G9: a quote changed on the phone is reported with both sides, never written', (t) => {
  const q1 = q({ title: 'Kuğu', quote: 'eski söz' });
  const q2 = q({ title: 'Kuğu', quote: 'silinen' });
  const { v, file } = firstImport(t, [q1, q2]);
  write(v, file, read(v, file).replace(`> silinen\n> — 9 Aralık 2026\n\n^q-${q2.id.toLowerCase()}\n`, ''));
  const before = read(v, file);
  const later = '2026-12-10T08:00:00.000Z';
  const r = cli(v, zipOf([{ ...q1, quote: 'yeni söz', edited: later }, { ...q2, quote: 'silinen 2', edited: later }]));
  assert.equal(r.code, 0);
  assert.equal(read(v, file), before);
  const rep = read(v, 'outputs/reports/notal-aktarim-2026-12-10.md');
  assert.ok(rep.includes(`### Telefonda değişen alıntı \`^q-${q1.id.toLowerCase()}\`\n\nTelefonda:\n\n\`\`\`text\n> yeni söz\n> — 9 Aralık 2026\n\n^q-${q1.id.toLowerCase()}\n\`\`\`\n\nNotta:\n\n\`\`\`text\n> eski söz\n> — 9 Aralık 2026\n\`\`\``));
  assert.ok(rep.includes(`### Telefonda değişen alıntı \`^q-${q2.id.toLowerCase()}\`\n\nTelefonda:\n\n\`\`\`text\n> silinen 2\n`));
  assert.ok(rep.includes('Notta:\n\nnotta yok'));
});

test('R54 / F5: a book renamed on the phone is reported; after he fixes the notal line the new quote lands', (t) => {
  const q1 = q({ title: 'Eski Ad', author: 'Yazar' });
  const { v, file } = firstImport(t, [q1]);
  const q2 = q({ title: 'Yeni Ad', author: 'Yazar' });
  const z2 = zipOf([{ ...q1, title: 'Yeni Ad' }, q2]);
  const r = run(v, z2);
  assert.equal(r.status, 'partial');
  assert.equal(r.books[0].skip, 'Not bulunamadı: Yeni Ad');
  assert.deepEqual(r.books[0].issues, ['Kitap adı telefonda değişmiş: Eski Ad — Yazar → Yeni Ad — Yazar']);
  assert.deepEqual(listAll(P(v, K)), ['eski-ad.md']);
  write(v, file, read(v, file).replace('notal: "eski ad / yazar"', 'notal: "yeni ad / yazar"'));
  const r2 = run(v, z2);
  assert.equal(r2.books[0].action, 'grew');
  assert.equal(r2.books[0].added, 1);
  assert.ok(read(v, file).endsWith(`^q-${q1.id.toLowerCase()}\n\n> söz\n> — 9 Aralık 2026\n\n^q-${q2.id.toLowerCase()}\n`));
});

test('R54 / G3: bitis filled only from an empty value; another bitis is kept and reported', (t) => {
  for (const [form, expect, kept] of [['bitis: ""', 'bitis: 2026-12-20', false], ["bitis: ''", 'bitis: 2026-12-20', false], ['bitis:', 'bitis: 2026-12-20', false], ['bitis: 2026-12-15', 'bitis: 2026-12-15', true]]) {
    const q1 = q({ title: 'Kuğu' });
    const { v, file } = firstImport(t, [q1]);
    write(v, file, read(v, file).replace('bitis: ""', form));
    const r = run(v, zipOf([q1], { books: [entry(q1, { status: 'done', closed: '2026-12-20' })] }), { today: '2026-12-21' });
    const text = read(v, file);
    assert.ok(text.includes(`\n${expect}\n`), form);
    assert.ok(text.includes('\nguncelleme: 2026-12-10\n'), 'no block appended → guncelleme stays');
    assert.equal(r.books[0].action, kept ? 'none' : 'updated');
    assert.deepEqual(r.books[0].issues, kept ? ['Notta bitis: 2026-12-15, telefonda 2026-12-20; not korundu'] : []);
  }
});

test('R54: a CRLF note gets CRLF blocks; a BOM is kept', (t) => {
  const q1 = q({ title: 'Kuğu' });
  const { v, file } = firstImport(t, [q1]);
  const crlf = '﻿' + read(v, file).replace(/\n/g, '\r\n');
  write(v, file, crlf);
  const q2 = q({ title: 'Kuğu', quote: 'iki\nsatır', note: 'n' });
  run(v, zipOf([q1, q2]), { today: '2026-12-11' });
  const raw = fs.readFileSync(P(v, file));
  assert.deepEqual([...raw.subarray(0, 3)], [0xef, 0xbb, 0xbf]);
  const text = raw.toString('utf8');
  assert.ok(!/[^\r]\n/.test(text), 'every newline is CRLF');
  assert.equal(text, crlf.replace('guncelleme: 2026-12-10', 'guncelleme: 2026-12-11') +
    `\r\n> iki\r\n> satır\r\n> — 9 Aralık 2026\r\n> Not: n\r\n\r\n^q-${q2.id.toLowerCase()}\r\n`);
});

test('R54: nothing new → no write and no report', (t) => {
  const q1 = q({ title: 'Kuğu' });
  const { v, file } = firstImport(t, [q1]);
  fs.rmSync(P(v, 'outputs/reports'), { recursive: true, force: true });
  const old = new Date(2020, 0, 1);
  fs.utimesSync(P(v, file), old, old);
  const r = cli(v, zipOf([q1]));
  assert.equal(r.code, 0);
  assert.ok(r.lines.includes('Yeni bir şey yok: Kuğu — Ada'));
  assert.equal(fs.statSync(P(v, file)).mtimeMs, old.getTime());
  assert.ok(!fs.existsSync(P(v, 'outputs/reports')));
});

test('R54 / §6: a rename failure leaves the old note intact, no temp file, the book skipped', (t) => {
  const q1 = q({ title: 'Kuğu' });
  const { v, file } = firstImport(t, [q1]);
  const before = read(v, file);
  let tries = 0;
  const rename = () => { tries++; const e = new Error('busy'); e.code = 'EBUSY'; throw e; };
  const r = cli(v, zipOf([q1, q({ title: 'Kuğu' })]), [], { rename });
  assert.equal(r.code, 2);
  assert.equal(tries, 3);
  assert.equal(read(v, file), before);
  assert.deepEqual(listAll(P(v, K)).filter((f) => f.includes('.tmp')), []);
  assert.ok(r.lines.includes(`Atlandı: Kuğu — Ada — Not yazılamadı: ${file}; Obsidian'da açık olabilir`));
});

test('R54: a picture name taken by other bytes gets -2; the cover lands only when the folder has none', (t) => {
  const q1 = q({ title: 'Kuğu', pics: ['P1'] });
  const { v, file } = firstImport(t, [q1], { pics: { P1: jpg(1) } });
  const q2 = q({ title: 'Kuğu', pics: ['P1'] });
  const r = run(v, zipOf([q1, q2], { pics: { P1: jpg(7) }, covers: { kugu: jpg(9) } }));
  const b = r.books[0];
  assert.ok(read(v, file).endsWith(`> ![[outputs/notlar/kitaplar/kugu/P1-2.jpg]]\n\n^q-${q2.id.toLowerCase()}\n`));
  assert.deepEqual([...fs.readFileSync(P(v, `${K}/kugu/P1.jpg`))], [...jpg(1)]);
  assert.deepEqual([...fs.readFileSync(P(v, `${K}/kugu/kapak.jpg`))], [...jpg(9)]);
  assert.ok(!read(v, file).includes('kapak.jpg'), 'the body above new quotes is his');
  assert.deepEqual(b.issues, [
    'Kapak yazıldı (outputs/notlar/kitaplar/kugu/kapak.jpg); notta kapak satırı yok',
    `Görsel başka içerikle vardı; P1-2.jpg olarak yazıldı — ^q-${q2.id.toLowerCase()}`,
  ]);
  // a later zip with another cover leaves kapak.jpg alone
  run(v, zipOf([q1, q2], { pics: { P1: jpg(7) }, covers: { kugu: jpg(8) } }));
  assert.deepEqual([...fs.readFileSync(P(v, `${K}/kugu/kapak.jpg`))], [...jpg(9)]);
});

test('§5: a found note without a --- frontmatter first block is skipped', (t) => {
  const q1 = q({ title: 'Kuğu' });
  const { v, file } = firstImport(t, [q1]);
  // a note whose first line is not `---` has no frontmatter, so the scan cannot see its notal line
  const broken = 'Önsöz\n' + read(v, file);
  write(v, file, broken);
  const r = run(v, zipOf([q1, q({ title: 'Kuğu' })]));
  assert.equal(r.books[0].skip, 'Not bulunamadı: Kuğu');
  assert.equal(read(v, file), broken);
});

// ---------- R55 / R56 ----------

test('R55 / R56: a skipped book keeps the zip out of the ledger; a rerun completes it', (t) => {
  const a1 = q({ title: 'Ağaç', author: 'A' });
  const b1 = q({ title: 'Bulut', author: 'B' });
  const { v } = firstImport(t, [a1, b1]);
  const a2 = q({ title: 'Ağaç', author: 'A' });
  const b2 = q({ title: 'Bulut', author: 'B' });
  const z = zipOf([a1, b1, a2, b2]);
  const lockA = (from, to) => { if (path.basename(to) === 'agac.md') throw Object.assign(new Error('locked'), { code: 'EPERM' }); fs.renameSync(from, to); };
  const r1 = cli(v, z, [], { rename: lockA });
  assert.equal(r1.code, 2);
  assert.ok(!read(v, `${K}/agac.md`).includes(a2.id.toLowerCase()));
  assert.ok(read(v, `${K}/bulut.md`).includes(b2.id.toLowerCase()));
  assert.deepEqual(listAll(P(v, 'resources/notal')).length, 1, 'the importer never moves a zip');
  const r2 = cli(v, z);
  assert.equal(r2.code, 0);
  assert.ok(r2.lines.includes('Büyüyen not: outputs/notlar/kitaplar/agac.md — 1 alıntı, 0 görsel'));
  assert.ok(r2.lines.includes('Yeni bir şey yok: Bulut — B'));
  assert.equal(read(v, `${K}/bulut.md`).split(`^q-${b2.id.toLowerCase()}`).length, 2, 'no second copy');
});

test('R55: the same zip as a kept one (md5) writes nothing', (t) => {
  const q1 = q({ title: 'Kuğu' });
  const v = mkVault(t);
  const z = zipOf([q1]);
  keep(v, z);
  const r = cli(v, z);
  assert.equal(r.code, 0);
  assert.ok(r.lines.some((l) => l.includes('zaten var')));
  assert.ok(!fs.existsSync(P(v, 'outputs')));
});

test('R56: three kept zips with overlapping ids; only a never-seen id is new; newest kept edit decides "changed"', (t) => {
  const v = mkVault(t);
  const [q1, q2, q3, q4, q5] = [1, 2, 3, 4, 5].map((i) => q({ title: 'Kuğu', quote: `s${i}`, date: `2026-12-0${i}` }));
  const q3b = { ...q3, quote: 's3 düzeltildi', edited: '2026-12-08T10:00:00Z' };
  const zips = [zipOf([q1, q2]), zipOf([q2, q3]), zipOf([q3b, q4])];
  for (const z of zips) { run(v, z); keep(v, z); }
  const file = `${K}/kugu.md`;
  const ids = (text) => [...text.matchAll(/^\^q-(\S+)$/gm)].map((m) => m[1]);
  assert.deepEqual(ids(read(v, file)), [q1, q2, q3, q4].map((x) => x.id.toLowerCase()));
  // he deletes the q2 and q3 blocks
  write(v, file, read(v, file).replace(/> s2\n.*\n\n\^q-\S+\n\n/, '').replace(/> s3\n.*\n\n\^q-\S+\n\n/, ''));
  const q2b = { ...q2, quote: 's2 yeni', edited: '2026-12-11T10:00:00Z' };
  const r = run(v, zipOf([q1, q2b, q3b, q4, q5]));
  assert.deepEqual(ids(read(v, file)), [q1, q4, q5].map((x) => x.id.toLowerCase()));
  assert.deepEqual(r.books[0].changed.map((c) => [c.id, c.note]), [[q2.id.toLowerCase(), null]]);
});

// ---------- R57, R58 through the CLI, dry run ----------

test('R57: a second report the same day gets -2', (t) => {
  const v = mkVault(t);
  const bad = q({ title: 'Kuğu', pics: ['yok'] });
  cli(v, zipOf([bad]));
  const r = cli(v, zipOf([q({ title: 'Kuğu', pics: ['yok2'] })]));
  assert.ok(r.lines.includes('Rapor: outputs/reports/notal-aktarim-2026-12-10-2.md'));
  assert.deepEqual(listAll(P(v, 'outputs/reports')), ['notal-aktarim-2026-12-10-2.md', 'notal-aktarim-2026-12-10.md']);
});

test('R58: a rejected zip writes nothing and exits 1; ignored entries and rejected ids are reported', (t) => {
  const v = mkVault(t);
  const evil = makeZip([{ name: '../x.md', data: enc.encode('x') }, { name: 'notal.json', data: enc.encode('{}') }]);
  const r = cli(v, evil);
  assert.equal(r.code, 1);
  assert.ok(r.lines.some((l) => l.startsWith('Zip reddedildi: ".." içeren ad')));
  assert.ok(!fs.existsSync(P(v, 'outputs')));

  const good = q({ title: 'Kuğu' });
  const badId = { ...q({ title: 'Kuğu' }), id: '20261209T100000Z-İİİİ' };
  const z = makeZip([
    { name: 'notal.json', data: enc.encode(toJson([good, badId], [])) },
    { name: 'beni-oku.txt', data: enc.encode('x') },
  ]);
  const r2 = cli(v, z);
  assert.equal(r2.code, 0);
  const rep = read(v, 'outputs/reports/notal-aktarim-2026-12-10.md');
  assert.ok(rep.includes('## Zip\n\n- Yok sayılan kayıt: beni-oku.txt'));
  assert.ok(rep.includes('- Alıntı alınmadı (geçersiz kimlik): 20261209T100000Z-İİİİ'));
});

test('R55 step 3: --dry-run writes nothing and prints the plan', (t) => {
  const v = mkVault(t);
  const a = q({ title: 'Kuğu', pics: ['p', 'yok'] });
  const r = cli(v, zipOf([a, q({ title: 'Kuğu' })], { pics: { p: jpg(1) }, covers: { kugu: jpg(2) } }), ['--dry-run']);
  assert.equal(r.code, 0);
  assert.ok(!fs.existsSync(P(v, 'outputs')));
  assert.ok(r.lines.includes('Yazılacak yeni not: outputs/notlar/kitaplar/kugu.md — 2 alıntı, 1 görsel, kapak'));
  assert.ok(r.lines.includes('Yazılacak rapor: outputs/reports/notal-aktarim-2026-12-10.md'));
  assert.equal(JSON.parse(r.lines.at(-1).slice(11)).deneme, true);
});

test('CLI: wrong arguments exit 1', () => {
  assert.equal(main([]).code, 1);
  assert.equal(main(['a.zip']).code, 1);
  assert.equal(main(['a.zip', path.join(os.tmpdir(), 'no-such-vault-notal')]).code, 1);
});

// ---------- review fixes ----------

test('review 1: his own embed outside kitaplar/ never sets the picture folder', (t) => {
  const q1 = q({ title: 'Kuğu' });
  const { v, file } = firstImport(t, [q1]);
  write(v, file, read(v, file) + '\nBenim: ![[resources/mine/x.jpg]]\n');
  const q2 = q({ title: 'Kuğu', pics: ['x1'] });
  run(v, zipOf([q1, q2], { pics: { x1: jpg(1) } }));
  assert.ok(!fs.existsSync(P(v, 'resources/mine')));
  assert.ok(fs.existsSync(P(v, `${K}/kugu/x1.jpg`)));
});

test('review 4: a picture id equal to a device name is missing and reported', (t) => {
  const v = mkVault(t);
  const a = q({ title: 'Kuğu', pics: ['CON', 'lpt3', 'ok'] });
  const r = run(v, zipOf([a], { pics: { CON: jpg(1), lpt3: jpg(2), ok: jpg(3) } }));
  assert.deepEqual(listAll(P(v, `${K}/kugu`)), ['ok.jpg']);
  assert.ok(r.books[0].issues.includes(`Görsel yazılmadı (geçersiz ad): CON — ^q-${a.id.toLowerCase()}`));
  assert.ok(r.books[0].issues.includes(`Görsel yazılmadı (geçersiz ad): lpt3 — ^q-${a.id.toLowerCase()}`));
});

test('review 5: zip data in the report is single-line and G4-escaped', (t) => {
  const v = mkVault(t);
  const badId = { ...q({ title: 'Kuğu' }), id: '[[x]]\n#etiket' };
  const a = q({ title: 'Kuğu', pics: ['%%a'] });
  const z = makeZip([
    { name: 'notal.json', data: enc.encode(toJson([a, badId], [])) },
    { name: 'yok/[[link]] #tag.txt', data: enc.encode('x') },
  ]);
  cli(v, z);
  const rep = read(v, 'outputs/reports/notal-aktarim-2026-12-10.md');
  assert.ok(rep.includes('- Yok sayılan kayıt: yok/\\[\\[link\\]\\] \\#tag.txt'));
  assert.ok(rep.includes('- Alıntı alınmadı (geçersiz kimlik): \\[\\[x\\]\\] \\#etiket'));
  assert.ok(rep.includes('- Görsel yazılmadı (geçersiz ad): \\%%a'));
  assert.ok(!/(^|[^\\])\[\[/m.test(rep) && !/(^|[^\\])#[^\s#]/m.test(rep));
});

test('review 6: a new note created meanwhile is never replaced', (t) => {
  const v = mkVault(t);
  const link = (from, to) => { fs.writeFileSync(to, 'onun notu\n'); fs.linkSync(from, to); };
  const r = run(v, zipOf([q({ title: 'Kuğu' })]), { link });
  assert.equal(read(v, `${K}/kugu.md`), 'onun notu\n');
  assert.equal(r.books[0].action, 'skipped');
  assert.deepEqual(listAll(P(v, K)).filter((f) => f.includes('.tmp')), []);
});

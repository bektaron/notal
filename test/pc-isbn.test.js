// Slice 2 of docs/design-isbn.md: the PC pre-pass and the properties (R68–R74). No test reaches the network:
// every fetch is a fake that counts its calls and answers from the saved BKM pages in test/fixtures/bkm/
// (cut to their ld+json block) or from inline strings. Invented books besides the four measured ISBNs.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { makeZip } from '../src/zip.js';
import { toJson, toMarkdown } from '../src/export.js';
import { bookKey } from '../src/books.js';
import { askBkm, parseBkm, planIsbn, BKM, USER_AGENT } from '../pc/lib/isbn.mjs';
import { fmField, insertProps, parseNote } from '../pc/lib/merge.mjs';
import { main, mainAsync } from '../pc/notal-al.mjs';

const enc = new TextEncoder();
const FIX = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures', 'bkm');
const page = (name) => fs.readFileSync(path.join(FIX, name), 'utf8');
const noWait = () => {};
const K = 'outputs/notlar/kitaplar';
let stamp = 0;
let n = 0;

function mkVault(t) {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'notal-isbn-'));
  t.after(() => fs.rmSync(d, { recursive: true, force: true }));
  return d;
}
const P = (v, rel) => path.join(v, ...rel.split('/'));
const read = (v, rel) => fs.readFileSync(P(v, rel), 'utf8');
const write = (v, rel, text) => { fs.mkdirSync(path.dirname(P(v, rel)), { recursive: true }); fs.writeFileSync(P(v, rel), text); };

const q = (o) => ({ id: `20261209T110000Z-${String(++n).padStart(4, '0')}`, title: 'Kuğu', author: 'Ada', page: '', quote: 'söz', note: '', tags: [], date: '2026-12-09', edited: '', ...o });
const entry = (qq, o) => ({ key: bookKey(qq), status: 'reading', opened: qq.date, closed: '', ...o });
function zipOf(quotes, books = []) {
  return makeZip([
    { name: 'notal.md', data: enc.encode(toMarkdown(quotes)) },
    { name: 'notal.json', data: enc.encode(toJson(quotes, books)) },
  ], new Date(2026, 11, 9, 11, 0, 2 * ++stamp));
}
function inbox(v, zip) {
  const z = P(v, `inbox/notal-${++stamp}.zip`);
  fs.mkdirSync(path.dirname(z), { recursive: true });
  fs.writeFileSync(z, zip);
  return z;
}
const keep = (v, zip) => write(v, `resources/notal/k${++stamp}.zip`, zip);

// A fake fetch: answers(url, init) → Response | throws; records every call.
function fakeFetch(answer) {
  const calls = [];
  const f = async (url, init) => { calls.push({ url, init }); return answer(url, init, calls.length); };
  f.calls = calls;
  return f;
}
const byIsbn = (pages) => fakeFetch((url) => {
  const isbn = url.slice(BKM.length);
  return pages[isbn] ? new Response(pages[isbn], { status: 200 }) : new Response('<html></html>', { status: 200 });
});
const fixtures = {
  9786254104107: page('bkm-9786254104107.html'),
  9786254491849: page('bkm-9786254491849.html'),
  9786051711706: page('bkm-9786051711706.html'),
  9786254495625: page('bkm-9786254495625.html'),
};
const run = (v, zip, fetch, args = [], o = {}) => mainAsync([inbox(v, zip), v, ...args], { today: '2026-12-10', wait: noWait, isbnWait: async () => {}, fetch, ...o });
const summary = (r) => JSON.parse(r.lines.at(-1).replace(/^NOTAL-OZET /, ''));

// ---------- R70 parse ----------

test('R70: the four saved BKM pages parse to the measured title, author and publisher', () => {
  assert.deepEqual(parseBkm(fixtures[9786254104107], '9786254104107'), { status: 'found', title: 'Anlam Haritaları: İnancın Mimarisi', author: 'Jordan B. Peterson', publisher: 'Pegasus Yayınları' });
  assert.deepEqual(parseBkm(fixtures[9786254491849], '9786254491849'), { status: 'found', title: 'Gödel Kanıtlaması', author: 'Ernest Nagel', publisher: 'Alfa Yayınları' });
  assert.deepEqual(parseBkm(fixtures[9786051711706], '9786051711706'), { status: 'found', title: 'Ben Bir Garip Döngüyüm', author: 'Douglas R. Hofstadter', publisher: 'Alfa Yayınları' });
  assert.deepEqual(parseBkm(fixtures[9786254495625], '9786254495625'), { status: 'found', title: 'Gödel, Escher, Bach: Bir Ebedi Gökçe Belik', author: 'Douglas R. Hofstadter', publisher: 'Alfa Yayınları' });
});

test('R70: an ISBN mismatch is not found; a missing or broken block is a failure; only the first block counts', () => {
  assert.deepEqual(parseBkm(fixtures[9786254104107], '9786254491849'), { status: 'notfound' });
  assert.deepEqual(parseBkm('<html><body>Ürün bulunamadı</body></html>', '9786254491849'), { status: 'fail' });
  assert.deepEqual(parseBkm('<script type="application/ld+json">{"@graph": [</script>', '9786254491849'), { status: 'fail' });
  assert.deepEqual(parseBkm('<script type="application/ld+json">{"@type":"WebSite"}</script>', '9786254491849'), { status: 'notfound' });
  // @type as a plain string; isbn compared digits only
  assert.equal(parseBkm('<script type="application/ld+json">{"@type":"Book","name":"A","isbn":"978-625-449-184-9"}</script>', '9786254491849').status, 'found');
  // the first block decides, even when a later one holds the book
  const two = '<script type="application/ld+json">{"@type":"WebSite"}</script><script type="application/ld+json">{"@type":"Book","isbn":"9786254491849"}</script>';
  assert.equal(parseBkm(two, '9786254491849').status, 'notfound');
  // a Product that is not a Book is passed over
  assert.equal(parseBkm('<script type="application/ld+json">{"@type":["Product"],"isbn":"9786254491849"}</script>', '9786254491849').status, 'notfound');
});

test('R70: the hostile page: the Book with the matching ISBN wins over an earlier one', () => {
  const r = parseBkm(page('bkm-kotu.html'), '9786254491849');
  assert.equal(r.status, 'found');
  assert.ok(r.title.startsWith('Kötü\n---\n'));
  assert.deepEqual(parseBkm(page('bkm-kotu.html'), '9786051711706'), { status: 'found', title: 'Başka Kitap', author: 'Başka Yazar', publisher: 'Başka Yayınevi' });
});

// ---------- R69 request ----------

test('R69: GET to the BKM search, User-Agent NotAl-al/1, no address', async () => {
  const f = byIsbn(fixtures);
  const r = await askBkm(f, '9786254491849');
  assert.equal(r.status, 'found');
  assert.equal(f.calls.length, 1);
  assert.equal(f.calls[0].url, 'https://www.bkmkitap.com/arama?q=9786254491849');
  assert.equal(f.calls[0].init.method, 'GET');
  assert.deepEqual(f.calls[0].init.headers, { 'User-Agent': 'NotAl-al/1' });
  assert.equal(USER_AGENT, 'NotAl-al/1');
});

test('R69 / R70: network-kind failures (no connection, timeout, 429, 5xx) versus other failures', async () => {
  const st = (s) => fakeFetch(() => new Response('x', { status: s }));
  assert.deepEqual(await askBkm(st(429), '9786254491849'), { status: 'fail', network: true });
  assert.deepEqual(await askBkm(st(503), '9786254491849'), { status: 'fail', network: true });
  assert.deepEqual(await askBkm(st(404), '9786254491849'), { status: 'fail', network: false });
  assert.deepEqual(await askBkm(st(200), '9786254491849'), { status: 'fail', network: false }); // no block
  assert.deepEqual(await askBkm(fakeFetch(() => { throw new TypeError('fetch failed'); }), '9786254491849'), { status: 'fail', network: true });
  const hang = fakeFetch((url, init) => new Promise((_, rej) => init.signal.addEventListener('abort', () => rej(new Error('aborted')))));
  assert.deepEqual(await askBkm(hang, '9786254491849', { timeout: 20 }), { status: 'fail', network: true });
});

test('R69: the body is read up to the cap only', async () => {
  const block = fixtures[9786254491849];
  const pad = 'x'.repeat(3000);
  const late = fakeFetch(() => new Response(pad + block, { status: 200 }));
  assert.equal((await askBkm(late, '9786254491849', { maxBody: 2000 })).status, 'fail');
  const early = fakeFetch(() => new Response(block + pad, { status: 200 }));
  assert.equal((await askBkm(early, '9786254491849', { maxBody: block.length + 10 })).status, 'found');
});

test('R68 / R69: one book at a time, 1 s apart; after the first network failure no further request', async (t) => {
  const v = mkVault(t);
  const books = [['A', '9786254104107'], ['B', '9786254491849'], ['C', '9786051711706']].map(([title, isbn]) => {
    const qq = q({ title });
    return { qq, e: entry(qq, { isbn }) };
  });
  const zip = zipOf(books.map((b) => b.qq), books.map((b) => b.e));
  const waits = [];
  const ok = byIsbn(fixtures);
  const m = await planIsbn(zip, v, { fetch: ok, wait: async (ms) => { waits.push(ms); } });
  assert.equal(ok.calls.length, 3);
  assert.deepEqual(waits, [1000, 1000]);
  assert.equal(m.get(books[0].e.key).publisher, 'Pegasus Yayınları');

  const down = fakeFetch(() => new Response('', { status: 503 }));
  const m2 = await planIsbn(zip, v, { fetch: down, wait: async () => {} });
  assert.equal(down.calls.length, 1);
  assert.deepEqual([...m2.values()].map((x) => x.status), ['fail', 'fail', 'fail']);

  // a non-network failure does not stop the run
  const nf = fakeFetch(() => new Response('', { status: 404 }));
  await planIsbn(zip, v, { fetch: nf, wait: async () => {} });
  assert.equal(nf.calls.length, 3);
});

test('R68: without a fetch no request and no lookup; an invalid check digit is never asked', async (t) => {
  const v = mkVault(t);
  const a = q({ title: 'Kuğu' });
  const b = q({ title: 'Sığırcık' });
  const zip = zipOf([a, b], [entry(a, { isbn: '9786254491849' }), entry(b, { isbn: '9786254491848' })]);
  assert.equal((await planIsbn(zip, v, {})).size, 0);
  const f = byIsbn(fixtures);
  const m = await planIsbn(zip, v, { fetch: f, wait: async () => {} });
  assert.equal(f.calls.length, 1);
  assert.deepEqual([...m.keys()], [bookKey(a)]);
  // the CLI entry without fetch: no request, no property
  const r = await mainAsync([inbox(v, zip), v], { today: '2026-12-10', wait: noWait });
  assert.equal(r.code, 0);
  assert.ok(!read(v, `${K}/kugu.md`).includes('isbn'));
  assert.equal(summary(r).isbn_yazilan, 0);
});

// ---------- R71 writing ----------

test('R71 / R73: a new note gets isbn and yayinevi in its frontmatter; summary keys after rapor', async (t) => {
  const v = mkVault(t);
  const a = q({ title: 'Gödel Kanıtlaması', author: 'Ernest Nagel' });
  const f = byIsbn(fixtures);
  const r = await run(v, zipOf([a], [entry(a, { isbn: '9786254491849' })]), f);
  assert.equal(r.code, 0, r.lines.join('\n'));
  assert.equal(f.calls.length, 1);
  const text = read(v, `${K}/godel-kanitlamasi.md`);
  assert.ok(text.includes("aciklama: >\n  NotAl'dan aktarılan okuma notları.\nisbn: \"9786254491849\"\nyayinevi: \"Alfa Yayınları\"\n---\n**Gödel Kanıtlaması** — Ernest Nagel\n"), text);
  assert.ok(r.lines.includes('Yeni not: outputs/notlar/kitaplar/godel-kanitlamasi.md — 1 alıntı, 0 görsel, isbn, yayinevi'));
  const s = summary(r);
  assert.deepEqual(Object.keys(s), ['durum', 'deneme', 'yeni_not', 'buyuyen_not', 'alinti', 'gorsel', 'atlanan_kitap', 'rapor', 'isbn_yazilan', 'isbn_alinamayan']);
  assert.equal(s.isbn_yazilan, 1);
  assert.equal(s.isbn_alinamayan, 0);
  assert.equal(s.rapor, null, 'same title and author: no difference line, no report');
});

test('R71: an existing CRLF note with a BOM gets the lines before ---; guncelleme stays; counted only as isbn_yazilan', async (t) => {
  const v = mkVault(t);
  const a = q({ title: 'Ben Bir Garip Döngüyüm', author: 'Douglas R. Hofstadter' });
  const z1 = zipOf([a]);
  main([inbox(v, z1), v], { today: '2026-12-09', wait: noWait });
  keep(v, z1);
  const file = `${K}/ben-bir-garip-donguyum.md`;
  const crlf = String.fromCharCode(0xfeff) + read(v, file).replace(/\n/g, '\r\n');
  write(v, file, crlf);
  const f = byIsbn(fixtures);
  const r = await run(v, zipOf([a], [entry(a, { isbn: '9786051711706' })]), f);
  assert.equal(r.code, 0);
  const raw = fs.readFileSync(P(v, file));
  assert.deepEqual([...raw.subarray(0, 3)], [0xef, 0xbb, 0xbf]);
  assert.equal(raw.toString('utf8'), crlf.replace("notları.\r\n---\r\n", "notları.\r\nisbn: \"9786051711706\"\r\nyayinevi: \"Alfa Yayınları\"\r\n---\r\n"));
  assert.ok(raw.toString('utf8').includes('guncelleme: 2026-12-09\r\n'));
  assert.ok(r.lines.includes(`Özellikleri güncellenen not: ${file} — 0 alıntı, 0 görsel, isbn, yayinevi`));
  const s = summary(r);
  assert.deepEqual([s.yeni_not, s.buyuyen_not, s.isbn_yazilan], [0, 0, 1]);

  // R68: a re-run on the note that now has an isbn makes no request and changes nothing
  const before = fs.readFileSync(P(v, file));
  const f2 = byIsbn(fixtures);
  const r2 = await run(v, zipOf([a, q({ title: a.title, author: a.author, date: '2026-12-10' })], [entry(a, { isbn: '9786051711706' })]), f2, [], { today: '2026-12-11' });
  assert.equal(f2.calls.length, 0);
  assert.equal(summary(r2).isbn_yazilan, 0);
  assert.equal(summary(r2).buyuyen_not, 1);
  assert.ok(fs.readFileSync(P(v, file)).toString('utf8').startsWith(before.toString('utf8').split('---')[0]));
});

test('R71: not found → isbn only; an empty isbn line is filled where it stands; his own isbn is kept and reported', async (t) => {
  const v = mkVault(t);
  const a = q({ title: 'Kuğu' });
  const b = q({ title: 'Martı' });
  const z1 = zipOf([a, b]);
  main([inbox(v, z1), v], { today: '2026-12-09', wait: noWait });
  keep(v, z1);
  write(v, `${K}/kugu.md`, read(v, `${K}/kugu.md`).replace('bitis: ""\n', 'bitis: ""\nisbn: ""\n'));
  write(v, `${K}/marti.md`, read(v, `${K}/marti.md`).replace('bitis: ""\n', 'bitis: ""\nisbn: 978-605-171-170-6\n'));
  const f = byIsbn({});
  const r = await run(v, zipOf([a, b], [entry(a, { isbn: '9786254491849' }), entry(b, { isbn: '9786254104107' })]), f);
  assert.equal(f.calls.length, 1, 'Martı has a non-empty isbn: not asked');
  // a page with no block is a failure; give one with a block but no match → not found
  const f2 = fakeFetch(() => new Response(fixtures[9786254104107], { status: 200 }));
  const r2 = await run(v, zipOf([a, b], [entry(a, { isbn: '9786254491849' }), entry(b, { isbn: '9786254104107' })]), f2);
  assert.equal(f2.calls.length, 1);
  const kugu = read(v, `${K}/kugu.md`);
  assert.ok(kugu.includes('bitis: ""\nisbn: "9786254491849"\naciklama'), kugu);
  assert.ok(!kugu.includes('yayinevi'));
  assert.equal(summary(r2).isbn_yazilan, 1);
  // Martı: his isbn differs from the phone's → kept and reported (as `kept` is)
  assert.ok(read(v, `${K}/marti.md`).includes('isbn: 978-605-171-170-6\n'));
  const rep = read(v, summary(r2).rapor);
  assert.ok(rep.includes('- Notta isbn: 978-605-171-170-6, telefonda 9786254104107; not korundu'));
  // the first run (no block = failure) wrote nothing and said so once
  assert.equal(summary(r).isbn_alinamayan, 1);
  assert.equal(summary(r).durum, 'tamam');
  assert.equal(r.code, 0);
});

test('R71 / R72: the hostile page stays one quoted line; the difference line is escaped', async (t) => {
  const v = mkVault(t);
  const a = q({ title: 'Gödel Kanıtlaması', author: 'Ernest Nagel' });
  const f = fakeFetch(() => new Response(page('bkm-kotu.html'), { status: 200 }));
  const r = await run(v, zipOf([a], [entry(a, { isbn: '9786254491849' })]), f);
  assert.equal(r.code, 0);
  const text = read(v, `${K}/godel-kanitlamasi.md`);
  const note = parseNote(text);
  // the frontmatter still closes at the same place: no injected --- and no new property
  const fm = note.lines.slice(1, note.close).map((l) => l[0]);
  assert.deepEqual(fm.map((l) => /^([a-z]+):/.exec(l)?.[1] ?? l), ['tip', 'surum', 'guncelleme', 'tags', '  - tip/kart', '  - kaynak/uretim-kullanici', 'notal', 'yazar', 'baslangic', 'bitis', 'aciklama', "  NotAl'dan aktarılan okuma notları.", 'isbn', 'yayinevi']);
  assert.equal(fm.at(-1), 'yayinevi: "Yayın --- tags: [[x]] #y %%z%% \\"tırnak\\""');
  assert.equal(fmField(note, 'yayinevi').value, 'Yayın --- tags: [[x]] #y %%z%% "tırnak"');
  // R72: one escaped report line
  const rep = read(v, summary(r).rapor);
  const line = rep.split('\n').find((l) => l.startsWith('- Telefonda:'));
  assert.equal(line, '- Telefonda: Gödel Kanıtlaması — Ernest Nagel · BKM: Kötü --- baslik: \\[\\[Ele\\]\\] \\#gecirme \\%%gizli\\%% — Yazar \\#etiket \\[\\[bağ\\]\\]');
  assert.ok(!/(^|[^\\])\[\[/m.test(rep) && !/(^|[^\\])#[^\s#]/m.test(rep));
});

test('R72: a BKM title that differs from the phone\'s is reported side by side; the note is not changed by it', async (t) => {
  const v = mkVault(t);
  const a = q({ title: 'Anlam Haritaları', author: 'Jordan B. Peterson' });
  const r = await run(v, zipOf([a], [entry(a, { isbn: '9786254104107' })]), byIsbn(fixtures));
  const rep = read(v, summary(r).rapor);
  assert.ok(rep.includes('- Telefonda: Anlam Haritaları — Jordan B. Peterson · BKM: Anlam Haritaları: İnancın Mimarisi — Jordan B. Peterson'));
  const text = read(v, `${K}/anlam-haritalari.md`);
  assert.ok(text.includes('notal: "anlam haritalari / jordan b. peterson"'));
  assert.ok(text.includes('**Anlam Haritaları** — Jordan B. Peterson'));
  assert.ok(text.includes('yayinevi: "Pegasus Yayınları"'));
});

// ---------- R73 / R68 / R74 ----------

test('R73: a failed lookup gives one report line, never a change of durum or exit code', async (t) => {
  const v = mkVault(t);
  const a = q({ title: 'Kuğu' });
  const b = q({ title: 'Martı' });
  const f = fakeFetch(() => { throw new TypeError('fetch failed'); });
  const r = await run(v, zipOf([a, b], [entry(a, { isbn: '9786254491849' }), entry(b, { isbn: '9786254104107' })]), f);
  assert.equal(f.calls.length, 1, 'stopped after the first network failure');
  assert.equal(r.code, 0);
  const s = summary(r);
  assert.deepEqual([s.durum, s.yeni_not, s.isbn_yazilan, s.isbn_alinamayan], ['tamam', 2, 0, 2]);
  assert.ok(r.lines.includes('ISBN bilgisi alınamadı: 2 kitap'));
  const rep = read(v, s.rapor);
  assert.equal(rep.split('\n').filter((l) => l.includes('ISBN bilgisi alınamadı')).length, 1);
  assert.ok(rep.includes('## ISBN\n\n- ISBN bilgisi alınamadı: 2 kitap'));
  assert.ok(!read(v, `${K}/kugu.md`).includes('isbn'));
});

test('R68: a zaten-aktarilmis zip makes no request', async (t) => {
  const v = mkVault(t);
  const a = q({ title: 'Kuğu' });
  const z = zipOf([a], [entry(a, { isbn: '9786254491849' })]);
  keep(v, z);
  const f = byIsbn(fixtures);
  const r = await run(v, z, f);
  assert.equal(f.calls.length, 0);
  assert.equal(summary(r).durum, 'zaten-aktarilmis');
});

test('R74: a dry run asks nothing, names each book and the notes that would get properties', async (t) => {
  const v = mkVault(t);
  const a = q({ title: 'Kuğu' });
  const b = q({ title: 'Martı' });
  const f = byIsbn(fixtures);
  const r = await run(v, zipOf([a, b], [entry(a, { isbn: '9786254491849' })]), f, ['--dry-run']);
  assert.equal(f.calls.length, 0);
  assert.equal(r.code, 0);
  assert.ok(!fs.existsSync(P(v, 'outputs')));
  assert.ok(r.lines.includes('ISBN sorgusu atlandı (deneme): Kuğu — Ada'));
  assert.ok(!r.lines.some((l) => l.includes('ISBN sorgusu atlandı (deneme): Martı')));
  assert.ok(r.lines.includes('Yazılacak yeni not: outputs/notlar/kitaplar/kugu.md — 1 alıntı, 0 görsel, isbn'));
  assert.ok(r.lines.includes('Yazılacak yeni not: outputs/notlar/kitaplar/marti.md — 1 alıntı, 0 görsel'));
  const s = summary(r);
  assert.deepEqual([s.deneme, s.isbn_yazilan, s.isbn_alinamayan], [true, 1, 0]);
});

test('R71: insertProps — absent line goes before ---, empty line filled in place, non-empty kept', () => {
  const props = [{ name: 'isbn', value: '"9786254491849"' }, { name: 'yayinevi', value: '"Alfa"' }];
  assert.equal(insertProps('---\na: 1\n---\nbody\n', props).text, '---\na: 1\nisbn: "9786254491849"\nyayinevi: "Alfa"\n---\nbody\n');
  assert.equal(insertProps("---\nisbn: ''\n---\n", props).text, '---\nisbn: "9786254491849"\nyayinevi: "Alfa"\n---\n');
  const kept = insertProps('---\nisbn: "9786254491849"\nyayinevi: Benim\n---\n', props);
  assert.equal(kept.changed, false);
  assert.deepEqual(kept.kept, []);
  assert.deepEqual(insertProps('---\nisbn: 123\n---\n', props.slice(0, 1)).kept, [{ name: 'isbn', note: '123', phone: '9786254491849' }]);
});

test('lead fix 1: an empty key followed by an indented line is a value of his: kept byte-identical', async (t) => {
  const block = '---\na: 1\nyayinevi:\n  - X\nisbn:\n  - 978\n---\nbody\n';
  const r = insertProps(block, [{ name: 'isbn', value: '"9786254491849"' }, { name: 'yayinevi', value: '"Alfa"' }]);
  assert.equal(r.text, block);
  assert.equal(r.changed, false);
  assert.deepEqual(r.kept.map((k) => k.name), ['isbn', 'yayinevi']);
  // through the importer: the note keeps its list value
  const v = mkVault(t);
  const a = q({ title: 'Kuğu' });
  const z1 = zipOf([a]);
  main([inbox(v, z1), v], { today: '2026-12-09', wait: noWait });
  keep(v, z1);
  const listed = read(v, `${K}/kugu.md`).replace('bitis: ""\n', 'bitis: ""\nyayinevi:\n  - X\n');
  write(v, `${K}/kugu.md`, listed);
  const r2 = await run(v, zipOf([a], [entry(a, { isbn: '9786254491849' })]), byIsbn(fixtures));
  assert.ok(read(v, `${K}/kugu.md`).includes('yayinevi:\n  - X\n'));
  assert.equal(read(v, `${K}/kugu.md`).split('yayinevi').length, 2, 'no second yayinevi line');
  assert.ok(read(v, `${K}/kugu.md`).includes('isbn: "9786254491849"\n---\n'));
  assert.equal(summary(r2).isbn_yazilan, 1);
});

// A C0/C1 control, DEL, a BOM or a surrogate half (checked by code unit, so the source holds no raw one).
function hasBad(s) {
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c < 0x20 || (c >= 0x7f && c <= 0x9f) || c === 0xfeff || (c >= 0xd800 && c <= 0xdfff)) return true;
  }
  return false;
}

test('lead fixes 2 and 3: controls, BOM and surrogate halves are stripped; web text is cut to 200 characters', async (t) => {
  const v = mkVault(t);
  const a = q({ title: 'Gödel Kanıtlaması', author: 'Ernest Nagel' });
  const f = fakeFetch(() => new Response(page('bkm-kontrol.html'), { status: 200 }));
  const r = await run(v, zipOf([a], [entry(a, { isbn: '9786254491849' })]), f);
  assert.equal(r.code, 0);
  const note = parseNote(read(v, `${K}/godel-kanitlamasi.md`));
  const pub = fmField(note, 'yayinevi').value;
  assert.equal(pub, ('Kontrol Yayınları Evi ' + 'x'.repeat(300)).slice(0, 200));
  assert.equal(pub.length, 200);
  assert.ok(!hasBad(pub), 'no control, BOM or surrogate left');
  const rep = read(v, summary(r).rapor);
  const line = rep.split('\n').find((l) => l.startsWith('- Telefonda:'));
  assert.ok(line, 'the BKM title differs: one difference line');
  const bkm = line.split(' · BKM: ')[1];
  const [title, author] = bkm.split(' — ');
  assert.equal(title, ('Gödel[31m Kanıtlaması ' + 'y'.repeat(300)).slice(0, 200));
  assert.equal(author, 'Ernest Nagel');
  assert.ok(!hasBad(line));
});

// ---------- item 2 R84 (design-isbn.md §9a): the PC ignores the phone's meta ----------

test('item 2 R84: a zip whose book entry has isbnFrom and yayinevi imports exactly as one without them', async (t) => {
  const a = q({ title: 'Gödel Kanıtlaması', author: 'Ernest Nagel' });
  const out = [];
  for (const extra of [{}, { isbnFrom: 'ol', yayinevi: 'Alfa Yayinlari' }]) {
    const v = mkVault(t);
    const f = byIsbn(fixtures);
    const r = await run(v, zipOf([a], [entry(a, { isbn: '9786254491849', ...extra })]), f);
    assert.equal(r.code, 0, r.lines.join('\n'));
    out.push({ calls: f.calls.length, note: read(v, `${K}/godel-kanitlamasi.md`), summary: summary(r), lines: r.lines.slice(1, -1) }); // line 0 names the inbox file
  }
  assert.deepEqual(out[1], out[0]);
  assert.ok(out[1].note.includes('yayinevi: "Alfa Yayınları"'), 'BKM stays the vault source of yayinevi');
});

// Slice 4 of docs/design-pictures.md: zip export (R41, R42, R43, R44; B4, B6, B8, B9).
// Invented fixtures only; the picture source is a fake, no browser store is touched.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { slug, uniqueSlugs } from '../src/slug.js';
import { toMarkdown } from '../src/export.js';
import { buildZip, buildZipEntries, zipWanted, zipName, scopeBooks, readyText, ZIP_MAX_BYTES, TOO_BIG } from '../src/zipexport.js';
import { bookKey, openQuotes } from '../src/books.js';
import { backupOnce, STORE_KEY } from '../src/store.js';

const read = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const dec = new TextDecoder();
let n = 0;
const q = (o) => ({ id: '20261201T100000Z-' + String(++n).padStart(4, '0'), title: 'T', author: '', page: '', quote: 'x', note: '', tags: [], date: '2026-12-01', edited: '', ...o });

// ---------- R43 slug ----------
test('R43: slug examples', () => {
  assert.equal(slug('İçimizdeki Şeytan'), 'icimizdeki-seytan');
  assert.equal(slug('Anlam Haritaları'), 'anlam-haritalari');
  assert.equal(slug('ILIK'), 'ilik');
  assert.equal(slug('Ağaç Üstü Çöp'), 'agac-ustu-cop');
  assert.equal(slug('1984'), '1984');
  assert.equal(slug('???'), 'kitap');
  assert.equal(slug(''), 'kitap');
  assert.equal(slug('  Kâr ve Îmân, Ûmit!  '), 'kar-ve-iman-umit');
});

test('R43 / B9: a 60-letter title is cut to 40, then trimmed, so no trailing "-"', () => {
  const t = 'Uzun '.repeat(12);
  assert.equal(t.length, 60);
  const s = slug(t);
  assert.equal(s, 'uzun-uzun-uzun-uzun-uzun-uzun-uzun-uzun');
  assert.ok(s.length <= 40 && !s.endsWith('-') && !s.startsWith('-'));
  assert.equal(slug('Çiçeklerin Sessiz Dili Üzerine Bir Deneme Kitabı'), 'ciceklerin-sessiz-dili-uzerine-bir-denem');
});

test('R43 / B9: two books with one slug get -2, -3 in book order; a -2 suffix skips a real slug', () => {
  assert.deepEqual(uniqueSlugs(['Kuğu', 'KUĞU', 'kuğu']), ['kugu', 'kugu-2', 'kugu-3']);
  assert.deepEqual(uniqueSlugs(['Kuğu', 'Kuğu', 'Kuğu 2']), ['kugu', 'kugu-3', 'kugu-2']);
  assert.deepEqual(uniqueSlugs(['???', '!!!']), ['kitap', 'kitap-2']);
});

test('R43: same title by two authors in one scope, in R8 order', () => {
  const list = [q({ title: 'Kuğu', author: 'Veli' }), q({ title: 'Kuğu', author: 'Ali' }), q({ title: 'Anna' })];
  assert.deepEqual(scopeBooks(list).map((b) => [b.title, b.slug]), [['Anna', 'anna'], ['Kuğu', 'kugu'], ['Kuğu', 'kugu-2']]);
  assert.equal(scopeBooks(list)[1].key, bookKey({ title: 'Kuğu', author: 'Ali' }));
});

// ---------- R42 Markdown ----------
const map = q({ title: 'Anlam Haritaları', author: 'Ada Örnek', page: '115', quote: '', tags: ['harita'], pics: ['20261209T141200Z-k3f9'] });
const two = q({ title: 'Anlam Haritaları', author: 'Ada Örnek', quote: 'Söz', tags: ['şema'], date: '2026-12-02', pics: ['20261209T141300Z-aaaa', '20261209T141400Z-bbbb'] });
const plain = q({ title: 'Suç ve Ceza', author: 'Dostoyevski', quote: 'A\nB', note: 'N', tags: ['Ahlak'] });

test('R42: text export adds [n görsel] after the tag line and no file names', () => {
  assert.equal(toMarkdown([map]), '— Ada Örnek, *Anlam Haritaları*, s. 115\n#harita\n[1 görsel]\n');
  const md = toMarkdown([two]);
  assert.equal(md, '> Söz\n— Ada Örnek, *Anlam Haritaları*\n#şema\n[2 görsel]\n');
  assert.ok(!md.includes('.jpg'));
  // no tag line: the count follows the last line
  assert.equal(toMarkdown([q({ title: 'X', quote: 'y', pics: ['p1'] })]), '> y\n— *X*\n[1 görsel]\n');
  // a malformed pics shows no pictures (R35)
  assert.equal(toMarkdown([q({ title: 'X', quote: 'y', pics: 'p1' })]), '> y\n— *X*\n');
});

test('R42: output without pictures is unchanged in both modes', () => {
  const want = '> A\n> B\n— Dostoyevski, *Suç ve Ceza*, s. 112\nNot: N\n#Ahlak\n';
  const p = { ...plain, page: '112' };
  assert.equal(toMarkdown([p]), want);
  assert.equal(toMarkdown([p], { zip: { covers: new Map() } }), want);
  assert.equal(toMarkdown([q({ title: 'Z', pics: [] })]), '> x\n— *Z*\n');
});

test('R42: zip Markdown with a cover and two pictures, and without a cover', () => {
  const K = bookKey(two);
  const withCover = toMarkdown([two, map], { zip: { covers: new Map([[K, 'anlam-haritalari']]) } });
  assert.equal(withCover,
    '![kapak](kapak/anlam-haritalari.jpg)\n\n' +
    '— Ada Örnek, *Anlam Haritaları*, s. 115\n#harita\n![](gorseller/20261209T141200Z-k3f9.jpg)\n\n' +
    '> Söz\n— Ada Örnek, *Anlam Haritaları*\n#şema\n![](gorseller/20261209T141300Z-aaaa.jpg)\n![](gorseller/20261209T141400Z-bbbb.jpg)\n');
  const noCover = toMarkdown([two], { zip: { covers: new Map() } });
  assert.equal(noCover, '> Söz\n— Ada Örnek, *Anlam Haritaları*\n#şema\n![](gorseller/20261209T141300Z-aaaa.jpg)\n![](gorseller/20261209T141400Z-bbbb.jpg)\n');
  assert.ok(!noCover.includes('görsel]'));
  // pics: only the pictures in the zip get a line
  const some = toMarkdown([two], { zip: { covers: new Map(), pics: new Set(['20261209T141400Z-bbbb']) } });
  assert.ok(!some.includes('aaaa') && some.includes('bbbb'));
});

// ---------- R41 builder ----------
function source({ pics = {}, covers = {}, failRead = [] } = {}) {
  const calls = [];
  return {
    calls,
    getFull: async (id) => {
      calls.push(id);
      if (failRead.includes(id)) return { status: 'error' };
      return pics[id] ? { status: 'ok', blob: new Blob([pics[id]]) } : { status: 'missing' };
    },
    getCover: async (key) => (covers[key] ? { status: 'ok', pic: covers[key] } : { status: 'missing' }),
  };
}
const names = (r) => r.entries.map((e) => e.name);
const text = (r, name) => dec.decode(r.entries.find((e) => e.name === name).data);

test('R41: one book with 3 pictures and a cover → 2 + 3 + 1 files, named for the book', async () => {
  const a = q({ title: 'Anlam Haritaları', author: 'Ada Örnek', pics: ['p1', 'p2'] });
  const b = q({ title: 'Anlam Haritaları', author: 'Ada Örnek', pics: ['p3'], date: '2026-12-02' });
  const c = q({ title: 'Anlam Haritaları', author: 'Ada Örnek', date: '2026-12-03' });
  const src = source({ pics: { p1: 'one', p2: 'two', p3: 'three', cv: 'cover' }, covers: { [bookKey(a)]: 'cv' } });
  const r = await buildZipEntries({ quotes: [c, b, a], books: [], date: '2026-12-09', source: src });
  assert.equal(r.ok, true);
  assert.equal(r.name, 'notal-anlam-haritalari-2026-12-09.zip');
  assert.deepEqual(names(r), ['notal.md', 'notal.json', 'gorseller/p1.jpg', 'gorseller/p2.jpg', 'gorseller/p3.jpg', 'kapak/anlam-haritalari.jpg']);
  assert.equal(dec.decode(r.entries[2].data), 'one');
  assert.equal(dec.decode(r.entries[5].data), 'cover');
  assert.equal(r.missing, 0);
  assert.equal(readyText(r.missing), 'Zip hazır');
  assert.ok(text(r, 'notal.md').startsWith('![kapak](kapak/anlam-haritalari.jpg)\n\n'));
  const json = JSON.parse(text(r, 'notal.json'));
  assert.equal(json.version, 2);
  assert.deepEqual(json.quotes.map((x) => x.pics), [['p1', 'p2'], ['p3'], undefined]); // R33: quotes keep pics
});

test('R41: many books → notal-<date>.zip; slugs of covers are unique', async () => {
  const a = q({ title: 'Kuğu', author: 'Ali' });
  const b = q({ title: 'Kuğu', author: 'Veli' });
  const src = source({ pics: { c1: 'a', c2: 'b' }, covers: { [bookKey(a)]: 'c1', [bookKey(b)]: 'c2' } });
  const r = await buildZipEntries({ quotes: [a, b], date: '2026-12-09', source: src });
  assert.equal(r.name, 'notal-2026-12-09.zip');
  assert.deepEqual(names(r), ['notal.md', 'notal.json', 'kapak/kugu.jpg', 'kapak/kugu-2.jpg']);
  assert.equal(zipName([{ slug: 'x' }], '2026-12-09'), 'notal-x-2026-12-09.zip');
  assert.equal(zipName([], '2026-12-09'), 'notal-2026-12-09.zip');
});

test('R41 / B7: a missing or unreadable picture is counted and left out of the zip and notal.md', async () => {
  const a = q({ title: 'Suç ve Ceza', pics: ['p1', 'gone', 'bad'] });
  const r = await buildZipEntries({ quotes: [a], date: '2026-12-09', source: source({ pics: { p1: 'x', bad: 'y' }, failRead: ['bad'] }) });
  assert.deepEqual(names(r), ['notal.md', 'notal.json', 'gorseller/p1.jpg']);
  assert.equal(r.missing, 2);
  assert.equal(readyText(r.missing), 'Zip hazır; 2 görsel bulunamadı');
  assert.ok(!text(r, 'notal.md').includes('gone'));
  assert.deepEqual(JSON.parse(text(r, 'notal.json')).quotes[0].pics, ['p1', 'gone', 'bad']);
});

test('R41: an id that is not a safe file name is never read and counts as missing', async () => {
  const a = q({ title: 'X', pics: ['../../evil', 'ok1'] });
  const src = source({ pics: { '../../evil': 'x', ok1: 'y' } });
  const r = await buildZipEntries({ quotes: [a], date: '2026-12-09', source: src });
  assert.deepEqual(names(r), ['notal.md', 'notal.json', 'gorseller/ok1.jpg']);
  assert.equal(r.missing, 1);
  assert.deepEqual(src.calls, ['ok1']);
});

test('R30 / R41: a done book\'s pictures are in the Ayarlar full zip, not in the open list', async () => {
  const open = q({ title: 'Açık', pics: ['o1'] });
  const done = q({ title: 'Biten Kitap', pics: ['d1'] });
  const books = [{ key: bookKey(done), status: 'done', opened: '2026-12-01', closed: '2026-12-05' }];
  assert.deepEqual(openQuotes([open, done], books).map((x) => x.title), ['Açık']);
  const r = await buildZipEntries({ quotes: [open, done], books, date: '2026-12-09', source: source({ pics: { o1: 'a', d1: 'b' } }) });
  assert.deepEqual(names(r), ['notal.md', 'notal.json', 'gorseller/o1.jpg', 'gorseller/d1.jpg']);
  assert.equal(JSON.parse(text(r, 'notal.json')).books.find((b) => b.status === 'done').key, bookKey(done));
});

test('B6: picture bytes over the cap → refused with the message, nothing read', async () => {
  assert.equal(ZIP_MAX_BYTES, 80 * 1024 * 1024); // B14
  const a = q({ title: 'Büyük', pics: ['p1', 'p2'] });
  let reads = 0;
  const big = { size: 150 * 1024 * 1024, arrayBuffer: async () => { reads++; return new ArrayBuffer(0); } };
  const src = { getFull: async () => ({ status: 'ok', blob: big }), getCover: async () => ({ status: 'missing' }) };
  const r = await buildZip({ quotes: [a], date: '2026-12-09', source: src });
  assert.deepEqual(r, { ok: false, reason: 'big', text: TOO_BIG });
  assert.equal(TOO_BIG, 'Zip çok büyük; kitap kitap dışa aktar');
  assert.equal(reads, 0);
  // under a higher cap the same scope is built
  const ok = await buildZipEntries({ quotes: [a], date: '2026-12-09', source: src, max: 300 * 1024 * 1024 });
  assert.equal(ok.ok, true);
});

test('B9: exporting twice gives identical entries; the bytes differ only by the time', async () => {
  const a = q({ title: 'Anlam Haritaları', pics: ['p1'] });
  const mk = () => source({ pics: { p1: 'x', cv: 'c' }, covers: { [bookKey(a)]: 'cv' } });
  const args = () => ({ quotes: [a], books: [], date: '2026-12-09', source: mk() });
  const r1 = await buildZip(args(), new Date(2026, 11, 9, 14, 12, 6));
  const r2 = await buildZip(args(), new Date(2026, 11, 9, 14, 12, 6));
  const r3 = await buildZip(args(), new Date(2026, 11, 9, 15, 0, 0));
  assert.deepEqual(r1.entries, r2.entries);
  assert.deepEqual([...r1.bytes], [...r2.bytes]);
  assert.equal(r1.bytes.length, r3.bytes.length);
  const diff = [];
  r1.bytes.forEach((b, i) => { if (b !== r3.bytes[i]) diff.push(i); });
  const v = new DataView(r1.bytes.buffer);
  // every differing byte lies in a time field: local header +10..+13, central header +12..+15
  for (const i of diff) {
    let ok = false;
    for (let p = 0; p < r1.bytes.length - 4; p++) {
      const sig = v.getUint32(p, true);
      if (sig === 0x04034b50 && i >= p + 10 && i <= p + 13) ok = true;
      if (sig === 0x02014b50 && i >= p + 12 && i <= p + 15) ok = true;
    }
    assert.ok(ok, 'byte ' + i);
  }
  assert.ok(diff.length > 0);
});

test('R41 / B9: the Zip button predicate — empty scope, text only, a picture, a cover', () => {
  const a = q({ title: 'Kuğu' });
  assert.equal(zipWanted([]), false);
  assert.equal(zipWanted([a]), false);
  assert.equal(zipWanted([a], new Set(['other'])), false);
  assert.equal(zipWanted([a], new Set([bookKey(a)])), true);
  assert.equal(zipWanted([q({ pics: ['p1'] })]), true);
  assert.equal(zipWanted([q({ pics: 'p1' })]), false); // malformed pics count as none
});

// ---------- app wiring and B8 ----------
test('R41 / R44 / B4 in the app: texts, two taps, revoke after 60 s', () => {
  const app = read('app.js');
  for (const t of ["'Zip'", 'Zip hazırlanıyor…', "'Paylaş'", "'İndir'", "Paylaşılamadı; İndir'i dene", 'Zip verilemedi; görseller bu telefonda kalır',
    'AbortError', 'canShare({ files: [file] })', 'setTimeout(() => URL.revokeObjectURL(u), 60000)']) assert.ok(app.includes(t), t);
  // the Zip check runs after the window is drawn, so opening the window does not wait for covers
  const open = app.slice(app.indexOf('function openExport('), app.indexOf('async function checkZip('));
  assert.ok(open.indexOf('render();') < open.indexOf('checkZip(S.modal)'));
  // share is called in its own tap, not after the build's awaits
  const draw = app.slice(app.indexOf('function drawZip('), app.indexOf('function modalView('));
  assert.ok(draw.indexOf('navigator.share({ files: [z.file] })') > draw.indexOf('const share = () =>'));
});

test('B8: shell version (8 or later) in shell.json, sw.js and app.js; new src files listed; the store is copied to yedek-s8 once', () => {
  const shell = JSON.parse(read('shell.json'));
  const v = shell.version; // ISBN R67 raised it to 9 (test/isbn.test.js)
  assert.ok(v >= 8);
  assert.match(read('sw.js'), new RegExp(`const VERSION = ${v};`));
  assert.match(read('app.js'), new RegExp(`const SHELL_VERSION = ${v};`));
  for (const f of ['./src/slug.js', './src/zipexport.js']) assert.ok(shell.files.includes(f), f);
  const m = new Map([[STORE_KEY, '{"version":2,"quotes":[],"books":[]}\n']]);
  const s = { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => { m.set(k, v); } };
  assert.equal(backupOnce(s, 8), 'written');
  m.set(STORE_KEY, 'changed');
  assert.equal(backupOnce(s, 8), 'present');
  assert.equal(m.get(STORE_KEY + '.yedek-s8'), '{"version":2,"quotes":[],"books":[]}\n');
});

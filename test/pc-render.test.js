// Slice 1 of docs/design-pc-import.md: R51 / R52 / G1 / G3 / G4 rendering and the note-text helpers of
// R54 / G2 / G6 / G9. Pure; invented books only. Expected strings are written from the page.
import test from 'node:test';
import assert from 'node:assert/strict';
import { escapeText, escapeTitle, titleLine, notalValue, renderBlock, frontmatter } from '../pc/lib/render.mjs';
import { noteIds, noteBlock, embedFolder, unquote, parseNote, editFrontmatter, appendBlocks } from '../pc/lib/merge.mjs';

const q = (o) => ({ id: '20261209T093305Z-vvyw', title: 'T', author: '', page: '', quote: '', note: '', tags: [], date: '2026-12-09', edited: '', ...o });

test('G4: the page example and each escaped form', () => {
  // the page's example `\[[Kant\]]` is tightened by the review: every bracket of the run is escaped
  assert.equal(escapeText('bkz. [[Kant]] #ahlak'), 'bkz. \\[\\[Kant\\]\\] \\#ahlak');
  assert.equal(escapeText('%%gizli%%'), '\\%%gizli\\%%');
  assert.equal(escapeText('#İyi #ılık #şey #1 a#b'), '\\#İyi \\#ılık \\#şey \\#1 a\\#b');
  assert.equal(escapeText('tek [ ve ] kalır'), 'tek [ ve ] kalır');
});

test('R52 / G4: title line escapes * _ ` [ ] and # before a letter; no author → title alone', () => {
  assert.equal(titleLine('Ahlak: "İyi" #Kötü *1*_[x]`y`', 'Ş. Işıl'), '**Ahlak: "İyi" \\#Kötü \\*1\\*\\_\\[x\\]\\`y\\`** — Ş. Işıl');
  assert.equal(titleLine('Kuğu', ''), '**Kuğu**');
  assert.equal(titleLine('Satır\r\nkırık', 'Yazar\nadı'), '**Satır kırık** — Yazar adı');
  assert.equal(escapeTitle('[[Kant]]'), '\\[\\[Kant\\]\\]');
});

test('R51: notal value is key(title) / key(author); İ and I fold the R20 way', () => {
  assert.equal(notalValue('Anlam Haritaları', 'Jordan B. Peterson'), 'anlam haritalari / jordan b. peterson');
  assert.equal(notalValue('IŞIK YOLU', 'İlhan'), notalValue('Işık Yolu', 'ilhan'));
  assert.equal(notalValue('Işık Yolu', 'İlhan'), 'işik yolu / ilhan');
});

test('R51 / G3: frontmatter for a reading book and a done book, with : # " in names', () => {
  assert.equal(frontmatter({ title: 'Ahlak: "İyi" #1', author: 'Ş. "Işıl"', status: 'done', opened: '2026-11-02', closed: '2026-12-20' }, '2026-12-21'),
    '---\n' +
    'tip: kart\n' +
    'surum: "1.0"\n' +
    'guncelleme: 2026-12-21\n' +
    'tags:\n' +
    '  - tip/kart\n' +
    '  - kaynak/uretim-kullanici\n' +
    'notal: "ahlak: \\"iyi\\" #1 / ş. \\"işil\\""\n' +
    'yazar: "Ş. \\"Işıl\\""\n' +
    'baslangic: 2026-11-02\n' +
    'bitis: 2026-12-20\n' +
    'aciklama: >\n' +
    "  NotAl'dan aktarılan okuma notları.\n" +
    '---');
  const reading = frontmatter({ title: 'X', author: '', status: 'reading', opened: '', closed: '2026-12-20' }, '2026-12-21');
  assert.ok(reading.includes('\nbaslangic: ""\nbitis: ""\n'));
  assert.ok(reading.includes('\nnotal: "x / "\nyazar: ""\n'));
});

test('R52 / G1: a full block — multi-line quote and note, page, tags, two pictures', () => {
  const b = renderBlock(q({ page: '115', quote: 'Birinci satır\n\nÜçüncü satır', note: 'Not bir\nNot iki\n\nNot dört', tags: ['ahlak', 'Şema'] }),
    ['outputs/notlar/kitaplar/t/a.jpg', 'outputs/notlar/kitaplar/t/b.jpg']);
  assert.equal(b,
    '> Birinci satır\n' +
    '>\n' +
    '> Üçüncü satır\n' +
    '> — s. 115 · 9 Aralık 2026\n' +
    '> Not: Not bir\n' +
    '>   Not iki\n' +
    '>\n' +
    '>   Not dört\n' +
    '> Etiketler: ahlak, Şema\n' +
    '> ![[outputs/notlar/kitaplar/t/a.jpg]]\n' +
    '> ![[outputs/notlar/kitaplar/t/b.jpg]]\n' +
    '\n' +
    '^q-20261209t093305z-vvyw');
});

test('R52: lines without a value are left out (no page, no quote, picture only, no date)', () => {
  assert.equal(renderBlock(q({ quote: 'Söz' })), '> Söz\n> — 9 Aralık 2026\n\n^q-20261209t093305z-vvyw');
  assert.equal(renderBlock(q({ date: '', page: '7', quote: 'Söz' })), '> Söz\n> — s. 7\n\n^q-20261209t093305z-vvyw');
  assert.equal(renderBlock(q({}), ['v/p.jpg']), '> — 9 Aralık 2026\n> ![[v/p.jpg]]\n\n^q-20261209t093305z-vvyw');
});

test('G4: quote and note lines starting with ^ get a backslash; CR and CRLF become LF; tags single-line', () => {
  const b = renderBlock(q({ quote: '^q-20261209t093305z-zzzz\r\nikinci\rüçüncü', note: '^başta\n^q-20261209t093305z-yyyy', tags: ['a\nb', '#c'], page: '1\n2' }));
  assert.equal(b,
    '> \\^q-20261209t093305z-zzzz\n' +
    '> ikinci\n' +
    '> üçüncü\n' +
    '> — s. 1 2 · 9 Aralık 2026\n' +
    '> Not: \\^başta\n' +
    '>   \\^q-20261209t093305z-yyyy\n' +
    '> Etiketler: a b, \\#c\n' +
    '\n' +
    '^q-20261209t093305z-vvyw');
  // only the column-0 line is a block id; the escaped quote line and the indented note line are not
  assert.deepEqual([...noteIds(b)], ['20261209t093305z-vvyw']);
  assert.deepEqual([...noteIds('> ^q-a\n  ^q-b\n^q-C\n')], ['c']);
});

test('G2: unquote double-quoted, single-quoted and bare values', () => {
  assert.equal(unquote(' "a: \\"b\\" / c" '), 'a: "b" / c');
  assert.equal(unquote(" 'it''s / x' "), "it's / x");
  assert.equal(unquote('  bare / x  '), 'bare / x');
});

test('G9: the block as it stands in the note; G6: the folder of the first jpg embed', () => {
  const text = '---\na: 1\n---\n**T**\n\n> eski\n> — 1 Ocak 2026\n\n^q-x1\n\nkendi satırım\n> b\n\n^q-x2\n';
  assert.equal(noteBlock(text, 'X1'), '> eski\n> — 1 Ocak 2026');
  assert.equal(noteBlock(text, 'x2'), 'kendi satırım\n> b');
  assert.equal(noteBlock(text, 'x3'), null);
  assert.equal(embedFolder('\\![[a/b.jpg]]\n![[c.jpg]]\n![[../d/e.jpg]]\n![[f/g.png]]\n> ![[outputs/notlar/kitaplar/kugu/p.jpg|200]]'), 'outputs/notlar/kitaplar/kugu');
  assert.equal(embedFolder('no embeds'), null);
});

test('G3: frontmatter edits are line-level; empty is "", \'\' or nothing; other bytes kept', () => {
  const t = '\uFEFF---\r\nguncelleme: 2026-01-01\r\nbaslangic: \'\'\r\nbitis:\r\nnotal: x\r\n---\r\nbitis: gövde\r\n';
  const e = editFrontmatter(t, [{ name: 'baslangic', value: '2026-12-01' }, { name: 'bitis', value: '2026-12-20' }, { name: 'guncelleme', value: '2026-12-21', force: true }]);
  assert.equal(e.text, '\uFEFF---\r\nguncelleme: 2026-12-21\r\nbaslangic: 2026-12-01\r\nbitis: 2026-12-20\r\nnotal: x\r\n---\r\nbitis: gövde\r\n');
  const k = editFrontmatter('---\nbitis: "2026-12-15"\n---\n', [{ name: 'bitis', value: '2026-12-20' }]);
  assert.equal(k.changed, false);
  assert.deepEqual(k.kept, [{ name: 'bitis', note: '2026-12-15', phone: '2026-12-20' }]);
  assert.equal(parseNote('# başlık\n---\n'), null);
  assert.equal(parseNote('---\nyarım\n'), null);
});

test('R54: append after one blank line in the note\'s own newline', () => {
  assert.equal(appendBlocks('a\n', ['> b\n\n^q-1'], '\n'), 'a\n\n> b\n\n^q-1\n');
  assert.equal(appendBlocks('a', ['> b\n\n^q-1'], '\n'), 'a\n\n> b\n\n^q-1\n');
  assert.equal(appendBlocks('a\n\n', ['> b\n\n^q-1'], '\n'), 'a\n\n> b\n\n^q-1\n');
  assert.equal(appendBlocks('a\r\n', ['> b\n\n^q-1', '> c\n\n^q-2'], '\r\n'), 'a\r\n\r\n> b\r\n\r\n^q-1\r\n\r\n> c\r\n\r\n^q-2\r\n');
});

// ---------- review fixes ----------

test('review 2: every bracket in a run of two or more is escaped, and ! before such a run', () => {
  assert.equal(escapeText('[[[x]]]'), '\\[\\[\\[x\\]\\]\\]');
  assert.equal(escapeText('bkz. [[Kant]]'), 'bkz. \\[\\[Kant\\]\\]');
  assert.equal(escapeText('![[x.jpg]]'), '\\!\\[\\[x.jpg\\]\\]');
  assert.equal(escapeText('tek [a] ve !resim'), 'tek [a] ve !resim');
});

test('review 3: # before any non-space, non-# character is escaped; <!-- is neutralised', () => {
  assert.equal(escapeText('#2nd #_x #-x #1a # boş ##b'), '\\#2nd \\#_x \\#-x \\#1a # boş #\\#b');
  assert.equal(escapeText('a <!-- gizli -->'), 'a \\<!-- gizli -->');
});

test('review 1: embedFolder takes only kitaplar/ folders, kapak.jpg first, then a block picture', () => {
  assert.equal(embedFolder('![[resources/mine/x.jpg]]\n'), null);
  assert.equal(embedFolder('![[outputs/notlar/kitaplarX/a/kapak.jpg]]\n'), null);
  assert.equal(embedFolder('Kendi: ![[outputs/notlar/kitaplar/baska/foto.jpg]]\n> ![[outputs/notlar/kitaplar/kugu/P1.jpg]]\n\n^q-a\n'), 'outputs/notlar/kitaplar/kugu');
  assert.equal(embedFolder('> ![[outputs/notlar/kitaplar/kugu/P1.jpg]]\n\n^q-a\n![[outputs/notlar/kitaplar/kapaklar/kapak.jpg]]\n'), 'outputs/notlar/kitaplar/kapaklar');
});

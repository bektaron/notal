// Item 2 of docs/design-isbn.md (§9, as amended by §9a): the ISBN on the book card. R80 v2 where, R81 v2 text,
// R82 v2 what is stored, R83 v2 carrying, R84 export, R85 the existing book; shell 10 is in test/isbn.test.js.
// No test reaches the network: every lookup gets a fake fetch.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  cleanPublisher, parsePublisher, parseEdition, lookupIsbn, isbnLine, saveOpts, metaOf, isbnForSave, nextIsbn,
  MARK_TITLE,
} from '../src/isbn.js';
import { createStore, STORE_KEY } from '../src/store.js';
import { bookKey, reconcileBooks } from '../src/books.js';
import { isRealDate } from '../src/format.js';
import { toJson } from '../src/export.js';
import { bookInfo, doneBooks } from '../src/views.js';

const read = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8');
function fake(initial = null) {
  const m = new Map();
  if (initial !== null) m.set(STORE_KEY, initial);
  return { m, getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => { m.set(k, v); } };
}
let n = 0;
const mk = (st) => createStore(st, { clock: () => new Date('2026-12-10T10:00:00Z'), random: () => 'c' + String(++n).padStart(3, '0') });
const F = (o = {}) => ({ title: 'T', author: 'A', page: '', quote: 'q', note: '', tags: [], date: '2026-12-08', ...o });
const stored = (s) => JSON.parse(s.m.get(STORE_KEY));
const K = (title, author) => bookKey({ title, author });
const entry = (s, k) => stored(s).books.find((b) => b.key === k);
const meta = (e) => [e.isbn, e.isbnFrom, e.yayinevi];
const X = '9786254491849';
const Y = '9786254104107';
const Q = (o = {}) => ({ id: 'i' + ++n, title: 'T', author: 'A', page: '', quote: 'q', note: '', tags: [], date: '2026-12-01', edited: '', ...o });

// ---------- R83 v2: reconcileBooks first (F1: a missing carry would erase the meta on the next write) ----------
test('R83 v2 (F1): reconcileBooks keeps isbnFrom and yayinevi with a valid isbn', () => {
  const q = [{ id: 'a', title: 'T', author: 'A', date: '2026-12-01' }];
  const out = reconcileBooks(q, [{ key: K('T', 'A'), status: 'reading', opened: '', closed: '', isbn: X, isbnFrom: 'ol', yayinevi: 'Alfa Yayinlari' }], isRealDate);
  assert.deepEqual(out, [{ key: K('T', 'A'), status: 'reading', opened: '2026-12-01', closed: '', isbn: X, isbnFrom: 'ol', yayinevi: 'Alfa Yayinlari' }]);
});

test('R83 v2: isbnFrom only as ol, yayinevi only with it, neither without a valid isbn; keys only when present', () => {
  const q = ['a', 'b', 'c', 'd', 'e'].map((t) => ({ id: t, title: t, author: 'A', date: '2026-12-01' }));
  const e = (t, o) => ({ key: K(t, 'A'), status: 'reading', opened: '', closed: '', ...o });
  const out = reconcileBooks(q, [
    e('a', { isbn: X, isbnFrom: 'bkm', yayinevi: 'P' }),
    e('b', { isbn: X, yayinevi: 'P' }),
    e('c', { isbn: '123', isbnFrom: 'ol', yayinevi: 'P' }),
    e('d', { isbnFrom: 'ol', yayinevi: 'P' }),
    e('e', { isbn: X, isbnFrom: 'ol', yayinevi: '  ' }),
  ], isRealDate);
  for (const b of out.slice(0, 2)) assert.deepEqual(Object.keys(b), ['key', 'status', 'opened', 'closed', 'isbn']);
  for (const b of out.slice(2, 4)) assert.deepEqual(Object.keys(b), ['key', 'status', 'opened', 'closed']);
  assert.deepEqual(Object.keys(out[4]), ['key', 'status', 'opened', 'closed', 'isbn', 'isbnFrom']);
});

test('R83 v2: an entry without meta stays four keys plus isbn through a store write', () => {
  const s = fake();
  const st = mk(s);
  st.add(F(), { isbn: X });
  assert.deepEqual(entry(s, K('T', 'A')), { key: K('T', 'A'), status: 'reading', opened: '2026-12-08', closed: '', isbn: X });
});

// ---------- R83 v2: the one normaliser; R82 v2 parsePublisher (F5) ----------
test('R83 v2: the publisher normaliser', () => {
  assert.equal(cleanPublisher('  Alfa\tYay\u0000\u0085ınları \n\n '), 'Alfa Yay ınları');
  assert.equal(cleanPublisher('‮Alfa‬ ⁦Yayın⁩'), 'Alfa Yayın');
  assert.equal(cleanPublisher('A\uD800B\uDC00C😀'), 'ABC😀', 'a surrogate pair stays');
  assert.equal(cleanPublisher(42), '');
  assert.equal(cleanPublisher(undefined), '');
  const long = '😀'.repeat(120);
  assert.equal([...cleanPublisher(long)].length, 100, '100 code points, not UTF-16 units');
  assert.equal(cleanPublisher('a'.repeat(99) + ' b'), 'a'.repeat(99), 'a space at the cut is trimmed');
});

test('R82 v2 / F5: parsePublisher reads publishers[0]; parseEdition is unchanged', () => {
  assert.equal(parsePublisher({ publishers: ['Alfa Yayinlari', 'Other'] }), 'Alfa Yayinlari');
  assert.equal(parsePublisher({ publishers: [] }), '');
  assert.equal(parsePublisher({ publishers: 'Alfa' }), '');
  assert.equal(parsePublisher({ publishers: [7] }), '');
  assert.equal(parsePublisher(null), '');
  assert.deepEqual(parseEdition({ title: 'T', publishers: ['P'] }), { title: 'T', authorKey: '' });
});

function res(status, body) {
  return { status, ok: status >= 200 && status < 300, json: async () => body };
}
const fetchOf = (routes) => async (url) => (routes[url] ? routes[url] : res(404, {}));
const ED = `https://openlibrary.org/isbn/${X}.json`;

test('R82 v2 / F5: lookupIsbn adds publisher only when non-empty', async () => {
  let r = await lookupIsbn(X, { fetch: fetchOf({ [ED]: res(200, { title: 'T', publishers: [' Alfa\nYayinlari '] }) }) });
  assert.deepEqual(r, { status: 'found', title: 'T', author: '', publisher: 'Alfa Yayinlari' });
  r = await lookupIsbn(X, { fetch: fetchOf({ [ED]: res(200, { title: 'T', publishers: ['  '] }) }) });
  assert.deepEqual(r, { status: 'found', title: 'T', author: '' });
  r = await lookupIsbn(X, { fetch: fetchOf({ [ED]: res(200, { publishers: ['P'] }) }) });
  assert.deepEqual(r, { status: 'notfound', title: '', author: '' }, 'a publisher alone is nothing to fill');
});

// ---------- R81 v2 text ----------
const full = (l) => l && l.text + (l.mark ? ' · Open Library ✓' : '');
test('R81 v2: the card line for found, found without publisher, hand / older entries, no isbn', () => {
  assert.equal(full(isbnLine({ isbn: X, isbnFrom: 'ol', yayinevi: 'Alfa Yayinlari' })), `ISBN ${X} · Alfa Yayinlari · Open Library ✓`);
  assert.equal(full(isbnLine({ isbn: X, isbnFrom: 'ol' })), `ISBN ${X} · Open Library ✓`);
  assert.equal(full(isbnLine({ isbn: Y })), `ISBN ${Y}`, 'R85: Anlam Haritaları shows the ISBN only');
  assert.equal(full(isbnLine({ isbn: Y, yayinevi: 'P' })), `ISBN ${Y}`, 'yayinevi only with isbnFrom ol');
  assert.equal(isbnLine({ key: 'k' }), null);
  assert.equal(isbnLine(undefined), null);
  assert.equal(MARK_TITLE, "Open Library'de bulundu");
});

// ---------- R82 v2 save cases ----------
test('R82 v2: saveOpts (a)-(d) and the nothing-written cases', () => {
  const found = { isbn: X, publisher: 'Alfa Yayinlari' };
  const snapOl = { isbn: Y, isbnFrom: 'ol', yayinevi: 'Pegasus' };
  // (a) the written ISBN equals the found one
  assert.deepEqual(saveOpts(X, X, found, null), { isbn: X, from: 'ol', yayinevi: 'Alfa Yayinlari' });
  assert.deepEqual(saveOpts(X, X, { isbn: X, publisher: '' }, null), { isbn: X, from: 'ol' });
  // (b) else it equals the ISBN the field took from an entry: that snapshot's meta (rename carry)
  assert.deepEqual(saveOpts(Y, Y, found, snapOl), { isbn: Y, from: 'ol', yayinevi: 'Pegasus' });
  assert.deepEqual(saveOpts(Y, Y, null, { isbn: Y, isbnFrom: '', yayinevi: '' }), { isbn: Y, from: '' });
  // (c) a different ISBN: no meta
  assert.deepEqual(saveOpts(Y, Y, found, null), { isbn: Y, from: '' });
  assert.deepEqual(saveOpts(Y, Y, found, { isbn: X, isbnFrom: 'ol', yayinevi: 'P' }), { isbn: Y, from: '' });
  // (d) removed
  assert.deepEqual(saveOpts('', '', found, snapOl), { isbn: '' });
  // nothing written: the meta alone in case (a), else nothing
  assert.deepEqual(saveOpts(undefined, X, found, { isbn: X, isbnFrom: '', yayinevi: '' }), { isbn: undefined, from: 'ol', yayinevi: 'Alfa Yayinlari' });
  assert.deepEqual(saveOpts(undefined, Y, found, snapOl), { isbn: undefined });
  assert.deepEqual(saveOpts(undefined, '', null, null), { isbn: undefined });
});

test('R82 v2: metaOf snapshots an entry', () => {
  assert.deepEqual(metaOf({ isbn: X, isbnFrom: 'ol', yayinevi: 'P' }), { isbn: X, isbnFrom: 'ol', yayinevi: 'P' });
  assert.deepEqual(metaOf({ isbn: X }), { isbn: X, isbnFrom: '', yayinevi: '' });
  assert.equal(metaOf({ key: 'k' }), null);
  assert.equal(metaOf(undefined), null);
});

// A form replay as app.js does it: withIsbn, syncIsbn, Bul (found), typing, save.
function formSim(books, edit = null) {
  const find = (k) => books().find((b) => b.key === k);
  const f = { title: edit ? edit.title : '', author: edit ? edit.author : '' };
  f.isbnKey = bookKey(f);
  f.editKey = edit ? f.isbnKey : undefined;
  const e0 = find(f.isbnKey);
  const n0 = nextIsbn('', 'entry', e0, { editing: !!edit, ownBook: true });
  f.isbn = n0.isbn; f.isbnSrc = n0.src; f.found = null; f.isbnMeta = n0.isbn ? metaOf(e0) : null;
  const sync = () => {
    const k = bookKey(f);
    if (k === f.isbnKey) return;
    f.isbnKey = k;
    const e = find(k);
    const r = nextIsbn(f.isbn, f.isbnSrc, e, { editing: !!edit, ownBook: k === f.editKey });
    f.isbnSrc = r.src;
    if (e && e.isbn) f.isbnMeta = metaOf(e);
    else if (!r.isbn) f.isbnMeta = null;
    f.isbn = r.isbn;
  };
  return {
    f,
    type: (v) => { f.isbn = v; f.isbnSrc = 'own'; },
    setBook: (t, a, own = false) => { if (own) f.isbnSrc = 'own'; f.title = t; f.author = a; sync(); },
    bul: (isbn, publisher, title, author) => { f.found = { isbn, publisher }; f.isbnSrc = 'own'; f.title = title ?? f.title; f.author = author ?? f.author; sync(); },
    opts: () => saveOpts(isbnForSave(f.isbn, f.isbnSrc), f.isbn, f.found, f.isbnMeta),
  };
}

test('R82 v2: found then saved sets the mark; found then retyped drops it; removed drops all', () => {
  const s = fake();
  const st = mk(s);
  let sim = formSim(() => st.snapshot().books);
  sim.type(X);
  sim.bul(X, 'Alfa Yayinlari', 'T', 'A');
  st.add(F(), sim.opts());
  assert.deepEqual(meta(entry(s, K('T', 'A'))), [X, 'ol', 'Alfa Yayinlari']);
  // edit: the field holds the book's ISBN; he retypes another one → (c)
  const id = stored(s).quotes[0].id;
  sim = formSim(() => st.snapshot().books, { title: 'T', author: 'A' });
  sim.type(Y);
  assert.ok(!st.update(id, F(), sim.opts()).unchanged);
  assert.deepEqual(meta(entry(s, K('T', 'A'))), [Y, undefined, undefined]);
  // Bul again, then clear the field → (d)
  sim = formSim(() => st.snapshot().books, { title: 'T', author: 'A' });
  sim.bul(Y, 'Pegasus');
  st.update(id, F(), sim.opts());
  assert.deepEqual(meta(entry(s, K('T', 'A'))), [Y, 'ol', 'Pegasus']);
  sim = formSim(() => st.snapshot().books, { title: 'T', author: 'A' });
  sim.type('');
  st.update(id, F(), sim.opts());
  assert.deepEqual(meta(entry(s, K('T', 'A'))), [undefined, undefined, undefined]);
});

test('R82 v2: an entry-sourced field passes nothing and the meta stays untouched', () => {
  const s = fake();
  const st = mk(s);
  st.add(F(), { isbn: X, from: 'ol', yayinevi: 'Alfa Yayinlari' });
  const sim = formSim(() => st.snapshot().books);
  sim.setBook('T', 'A');
  assert.deepEqual([sim.f.isbn, sim.f.isbnSrc], [X, 'entry']);
  assert.deepEqual(sim.opts(), { isbn: undefined });
  st.add(F({ quote: 'iki' }), sim.opts());
  assert.deepEqual(meta(entry(s, K('T', 'A'))), [X, 'ol', 'Alfa Yayinlari']);
});

test('R82 v2 (b): a rename while editing carries the ISBN and its meta to the new key', () => {
  const s = fake();
  const st = mk(s);
  const id = st.add(F({ title: 'Sasirtici' }), { isbn: X, from: 'ol', yayinevi: 'Alfa Yayinlari' }).quote.id;
  const sim = formSim(() => st.snapshot().books, { title: 'Sasirtici', author: 'A' });
  sim.setBook('Şaşırtıcı', 'A');
  assert.deepEqual([sim.f.isbn, sim.f.isbnSrc], [X, 'quote']);
  st.update(id, F({ title: 'Şaşırtıcı' }), sim.opts());
  assert.deepEqual(stored(s).books.map((b) => [b.key, ...meta(b)]), [[K('Şaşırtıcı', 'A'), X, 'ol', 'Alfa Yayinlari']]);
});

test('R82 v2 / R85 (F1): Bul + Güncelle on an unchanged ISBN sets the mark, is a write, keeps a done book done', () => {
  const s = fake();
  const st = mk(s);
  const id = st.add(F({ title: 'Anlam' }), { isbn: Y }).quote.id;
  st.setStatus(K('Anlam', 'A'), 'done', '2026-12-09');
  // the meta alone (nothing written: the field is entry-sourced and equals the found ISBN)
  let r = st.update(id, F({ title: 'Anlam' }), { isbn: undefined, from: 'ol', yayinevi: 'Pegasus' });
  assert.ok(r.ok && !r.unchanged && r.reopened === false);
  let e = entry(s, K('Anlam', 'A'));
  assert.deepEqual([e.status, e.closed, ...meta(e)], ['done', '2026-12-09', Y, 'ol', 'Pegasus']);
  assert.equal(st.update(id, F({ title: 'Anlam' }), { isbn: undefined, from: 'ol', yayinevi: 'Pegasus' }).unchanged, true, 'the same meta is unchanged');
  // through the form: Bul fills nothing new (title set), the field is own and equals the found ISBN → (a)
  r = st.update(id, F({ title: 'Anlam' }), { isbn: Y, from: '' });
  assert.equal(entry(s, K('Anlam', 'A')).isbnFrom, undefined);
  const sim = formSim(() => st.snapshot().books, { title: 'Anlam', author: 'A' });
  sim.bul(Y, '');
  r = st.update(id, F({ title: 'Anlam' }), sim.opts());
  assert.ok(r.ok && !r.unchanged && r.reopened === false);
  e = entry(s, K('Anlam', 'A'));
  assert.deepEqual([e.status, ...meta(e)], ['done', Y, 'ol', undefined]);
});

test('R82 v2: the meta alone is never set on an entry without isbn; a new ISBN without meta drops the old meta', () => {
  const s = fake();
  const st = mk(s);
  const id = st.add(F()).quote.id;
  assert.equal(st.update(id, F(), { isbn: undefined, from: 'ol', yayinevi: 'P' }).unchanged, true);
  assert.ok(!('isbnFrom' in entry(s, K('T', 'A'))));
  st.update(id, F(), { isbn: X, from: 'ol', yayinevi: 'P' });
  st.update(id, F(), { isbn: Y }); // a caller that gives no meta
  assert.deepEqual(meta(entry(s, K('T', 'A'))), [Y, undefined, undefined]);
  st.update(id, F(), { isbn: Y, from: 'ol', yayinevi: ' a‮b ' });
  assert.equal(entry(s, K('T', 'A')).yayinevi, 'ab', 'the store normalises');
});

// ---------- R83 v2 importQuotes ----------
test('R83 v2: importQuotes carries the meta on a new entry and fills it only with a filled isbn', () => {
  const s = fake();
  const st = mk(s);
  st.add(F({ title: 'Var' }), { isbn: Y });
  st.add(F({ title: 'Bos' }));
  const fb = (t, o) => ({ key: K(t, 'A'), status: 'reading', opened: '', closed: '', ...o });
  st.importQuotes(
    [Q({ title: 'Yeni' }), Q({ title: 'Var' }), Q({ title: 'Bos' }), Q({ title: 'Kotu' }), Q({ title: 'Garip' })],
    [
      fb('Yeni', { isbn: X, isbnFrom: 'ol', yayinevi: ' Alfa⁦ ' }),
      fb('Var', { isbn: X, isbnFrom: 'ol', yayinevi: 'P' }),
      fb('Bos', { isbn: X, isbnFrom: 'ol', yayinevi: 'Q' }),
      fb('Kotu', { isbnFrom: 'ol', yayinevi: 'P' }),
      fb('Garip', { isbn: X, isbnFrom: 'bkm', yayinevi: 'P' }),
    ]);
  assert.deepEqual(meta(entry(s, K('Yeni', 'A'))), [X, 'ol', 'Alfa']);
  assert.deepEqual(meta(entry(s, K('Var', 'A'))), [Y, undefined, undefined], 'an existing ISBN keeps its own source');
  assert.deepEqual(meta(entry(s, K('Bos', 'A'))), [X, 'ol', 'Q']);
  assert.deepEqual(Object.keys(entry(s, K('Kotu', 'A'))), ['key', 'status', 'opened', 'closed']);
  assert.deepEqual(meta(entry(s, K('Garip', 'A'))), [X, undefined, undefined]);
});

// ---------- R84 ----------
test('R84: notal.json carries isbnFrom and yayinevi on the book entry', () => {
  const quotes = [{ id: 'a', title: 'T', author: 'A', page: '', quote: 'q', note: '', tags: [], date: '2026-12-01', edited: '' }];
  const d = JSON.parse(toJson(quotes, [{ key: K('T', 'A'), status: 'reading', opened: '', closed: '', isbn: X, isbnFrom: 'ol', yayinevi: 'P' }]));
  assert.deepEqual(meta(d.books[0]), [X, 'ol', 'P']);
});

// ---------- R80 v2 ----------
test('R80 v2: bookInfo copies isbn, isbnFrom and yayinevi; doneBooks keeps them', () => {
  const quotes = [{ id: '20261201T100000Z-0001', title: 'T', author: 'A', date: '2026-12-01', tags: [] }, { id: '20261201T100000Z-0002', title: 'U', author: 'A', date: '2026-12-01', tags: [] }];
  const books = [
    { key: K('T', 'A'), status: 'done', opened: '', closed: '2026-12-02', isbn: X, isbnFrom: 'ol', yayinevi: 'P' },
    { key: K('U', 'A'), status: 'reading', opened: '', closed: '' },
  ];
  const info = bookInfo(quotes, books);
  assert.deepEqual(meta(info.get(K('T', 'A'))), [X, 'ol', 'P']);
  assert.ok(!('isbn' in info.get(K('U', 'A'))));
  assert.deepEqual(meta(doneBooks(quotes, books)[0]), [X, 'ol', 'P']);
});

test('R80 v2 / R81 v2 / R82 v2 in the app: placement, text nodes only, the found snapshot', () => {
  const app = read('app.js');
  const row = app.slice(app.indexOf('function isbnRow('), app.indexOf('function card('));
  assert.ok(row.includes("h('div', { class: 'meta isbnline' }, l.text"), 'a .meta line through h()');
  assert.ok(row.includes("h('span', { title: MARK_TITLE }, '✓')"), 'the ✓ carries its title');
  assert.ok(!/innerHTML|insertAdjacentHTML/.test(app));
  // Kitap view: a sibling right after the .grp row (not inside it), the entry by its key
  const kitap = app.slice(app.indexOf("else if (S.view === 'kitap')"), app.indexOf("else if (S.view === 'tarih')"));
  assert.ok(kitap.indexOf("'Bitti')),") < kitap.indexOf('isbnRow(s.books.find((b) => b.key === g.key))'));
  assert.ok(kitap.indexOf('isbnRow(') < kitap.indexOf('...g.quotes.map(card)'));
  // Biten kitaplar: a second .meta inside .grow
  const biten = app.slice(app.indexOf('function biten('), app.indexOf('function failText('));
  assert.ok(/h\('div', \{ class: 'grow' \},[^]*?class: 'meta' \}[^]*?isbnRow\(b\)\)\)/.test(biten));
  // f.found: set after the liveness check, only on found; withIsbn (blank and edit) clears it
  const find = app.slice(app.indexOf('const find = async'), app.indexOf('tags.addEventListener'));
  const at = find.indexOf('f.found = { isbn: v, publisher: r.publisher || \'\' }');
  assert.ok(at > find.indexOf('lookups.live(id)') && at > find.indexOf("if (r.status !== 'found')"));
  const w = app.slice(app.indexOf('function withIsbn('), app.indexOf('const blank'));
  assert.ok(w.includes('f.found = null;') && w.includes('f.isbnMeta = n.isbn ? metaOf(e) : null;'));
  assert.ok(app.includes('if (e && e.isbn) f.isbnMeta = metaOf(e);'), 'syncIsbn snapshot');
  assert.ok(/\.isbnline\{margin:-2px 0 6px;overflow-wrap:anywhere\}/.test(read('style.css')));
});

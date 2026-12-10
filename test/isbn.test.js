// Slice 1 of docs/design-isbn.md: R60-R67 (phone lookup, the form field, storing, carrying, shell 9; item 2: 10).
// No test reaches the network: every lookup gets a fake fetch.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  ISBN_MSG, cleanIsbn, toIsbn13, isbnFromField, parseEdition, parseAuthor, lookupIsbn, createRequests, fillPlan,
  chipText, nextIsbn, isbnForSave,
} from '../src/isbn.js';
import { createStore, STORE_KEY } from '../src/store.js';
import { bookKey, reconcileBooks } from '../src/books.js';
import { isRealDate } from '../src/format.js';
import { toJson } from '../src/export.js';

const read = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8');

// ---------- R60 ----------
test('R60: the four measured ISBN-13 are valid; one changed digit is not', () => {
  for (const s of ['9786254104107', '9786254491849', '9786051711706', '9786254495625']) assert.equal(toIsbn13(s), s, s);
  assert.equal(toIsbn13('9786254491848'), null);
  assert.equal(toIsbn13('9786254104117'), null);
});

test('R60: spaces and hyphens are removed', () => {
  assert.equal(cleanIsbn(' 978-605-375-993-5 '), '9786053759935');
  assert.equal(toIsbn13('978-625-449-184-9'), '9786254491849');
  assert.equal(toIsbn13('978 625 449 184 9'), '9786254491849');
});

test('R60: ISBN-10 is checked and made 13 with prefix 978; X is allowed as the last character', () => {
  assert.equal(toIsbn13('0-306-40615-2'), '9780306406157');
  assert.equal(toIsbn13('080442957X'), '9780804429573');
  assert.equal(toIsbn13('080442957x'), '9780804429573');
  assert.equal(toIsbn13('0804429579'), null, 'bad ISBN-10 check digit');
  assert.equal(toIsbn13('08044X9575'), null, 'X only last');
});

test('R60: 979 is accepted as 13 only; other prefixes and lengths are invalid', () => {
  assert.equal(toIsbn13('9791032305690'), '9791032305690');
  assert.equal(toIsbn13('9771234567003'), null);
  assert.equal(toIsbn13('97862544918'), null);
  assert.equal(toIsbn13('97862544918490'), null);
  assert.equal(toIsbn13('978625449184X'), null);
  assert.equal(toIsbn13(''), null);
});

test('R64: the form value: empty is "", valid is 13 digits, else null', () => {
  assert.equal(isbnFromField(''), '');
  assert.equal(isbnFromField('  - '), '');
  assert.equal(isbnFromField('0-306-40615-2'), '9780306406157');
  assert.equal(isbnFromField('12345'), null);
});

// ---------- R61 ----------
test('R61: edition parse takes title and the first author key; other key shapes are dropped', () => {
  assert.deepEqual(parseEdition({ title: ' Deneme Kitabi ', authors: [{ key: '/authors/OL123A' }, { key: '/authors/OL9A' }] }),
    { title: 'Deneme Kitabi', authorKey: '/authors/OL123A' });
  for (const k of ['/authors/OL123', '/authors/../x', 'https://x/authors/OL1A', '/authors/OL1A?x', '/works/OL1W', 7]) {
    assert.equal(parseEdition({ title: 'T', authors: [{ key: k }] }).authorKey, '', String(k));
  }
  assert.deepEqual(parseEdition(null), { title: '', authorKey: '' });
  assert.deepEqual(parseEdition({ title: 5, authors: 'x' }), { title: '', authorKey: '' });
  assert.equal(parseAuthor({ name: ' Ada Örnek ' }), 'Ada Örnek');
  assert.equal(parseAuthor({}), '');
});

const res = (status, data) => ({ status, ok: status >= 200 && status < 300, json: async () => (data instanceof Error ? Promise.reject(data) : data) });
function fakeFetch(routes) {
  const calls = [];
  const fn = async (url, init) => {
    calls.push({ url, init });
    const r = routes[url];
    if (typeof r === 'function') return r(init);
    if (!r) throw new TypeError('Failed to fetch');
    return r;
  };
  return { fn, calls };
}
const ED = 'https://openlibrary.org/isbn/9786254491849.json';
const AU = 'https://openlibrary.org/authors/OL1A.json';

test('R61: found: two requests, no referrer, no credentials, a signal; title and author come back', async () => {
  const f = fakeFetch({ [ED]: res(200, { title: 'Deneme Kanitlamasi', authors: [{ key: '/authors/OL1A' }] }), [AU]: res(200, { name: 'Ada Örnek' }) });
  const r = await lookupIsbn('9786254491849', { fetch: f.fn });
  assert.deepEqual(r, { status: 'found', title: 'Deneme Kanitlamasi', author: 'Ada Örnek' });
  assert.deepEqual(f.calls.map((c) => c.url), [ED, AU]);
  for (const c of f.calls) {
    assert.equal(c.init.referrerPolicy, 'no-referrer');
    assert.equal(c.init.credentials, 'omit');
    assert.ok(c.init.signal);
  }
});

test('R61: no author request for a key of another shape; a failed author request leaves the author empty', async () => {
  let f = fakeFetch({ [ED]: res(200, { title: 'T', authors: [{ key: '/authors/OL1' }] }) });
  assert.deepEqual(await lookupIsbn('9786254491849', { fetch: f.fn }), { status: 'found', title: 'T', author: '' });
  assert.equal(f.calls.length, 1);
  f = fakeFetch({ [ED]: res(200, { title: 'T', authors: [{ key: '/authors/OL1A' }] }), [AU]: res(500, {}) });
  assert.deepEqual(await lookupIsbn('9786254491849', { fetch: f.fn }), { status: 'found', title: 'T', author: '' });
});

test('R61: 404 is not found; offline, other status, unreadable JSON and timeout are Bağlantı yok', async () => {
  const st = async (routes, opts = {}) => (await lookupIsbn('9786254491849', { fetch: fakeFetch(routes).fn, ...opts })).status;
  assert.equal(await st({ [ED]: res(404, {}) }), 'notfound');
  assert.equal(await st({}), 'offline');
  assert.equal(await st({ [ED]: res(500, {}) }), 'offline');
  assert.equal(await st({ [ED]: res(429, {}) }), 'offline');
  assert.equal(await st({ [ED]: res(200, new SyntaxError('bad')) }), 'offline');
  const hang = (init) => new Promise((_, rej) => init.signal.addEventListener('abort', () => rej(new Error('aborted'))));
  assert.equal(await st({ [ED]: hang }, { timeout: 20 }), 'offline');
});

test('review: found with neither title nor author is Bulunamadı (no chip)', async () => {
  const f = fakeFetch({ [ED]: res(200, { authors: [{ key: '/authors/OL1A' }] }), [AU]: res(200, {}) });
  assert.deepEqual(await lookupIsbn('9786254491849', { fetch: f.fn }), { status: 'notfound', title: '', author: '' });
});

test('review: a dropped or cancelled lookup clears Aranıyor… only while it is shown and no newer Bul runs', () => {
  const app = read('app.js');
  assert.ok(app.includes("const SEARCHING = 'Aranıyor…';"));
  assert.ok(/clearSearching = \(\) => \{ if \(refs\.msg && refs\.msg\.textContent === SEARCHING\) noteMsg\(''\); \}/.test(app));
  assert.ok(/f\.isbnSrc = 'own'; lookups\.cancel\(\); clearSearching\(\);/.test(app), 'typing');
  assert.ok(app.includes('if (lastBul === id) clearSearching();'), 'dropped answer');
});

test('R61 messages are the page\'s exact words', () => {
  assert.deepEqual(ISBN_MSG, { invalid: 'ISBN geçersiz', notfound: 'Bulunamadı, elle gir', offline: 'Bağlantı yok', found: 'Bulundu — harfleri kontrol et' });
});

test('R61: a stale answer is dropped after a newer Bul or a cancel', () => {
  const q = createRequests();
  const a = q.start();
  const b = q.start();
  assert.equal(q.live(a), false);
  assert.equal(q.live(b), true);
  q.cancel(); // a change of the ISBN field or a screen change
  assert.equal(q.live(b), false);
});

// ---------- R62 ----------
test('R62: empty fields are filled; a filled one stays and the chip appears; a missing author fills nothing', () => {
  const found = { title: 'Deneme Kanitlamasi', author: 'Ada Örnek' };
  assert.deepEqual(fillPlan({ title: '', author: '' }, found), { title: 'Deneme Kanitlamasi', author: 'Ada Örnek', chip: false });
  assert.deepEqual(fillPlan({ title: 'Kendi', author: '' }, found), { title: 'Kendi', author: 'Ada Örnek', chip: true });
  assert.deepEqual(fillPlan({ title: ' ', author: 'Biri' }, found), { title: 'Deneme Kanitlamasi', author: 'Biri', chip: true });
  assert.deepEqual(fillPlan({ title: '', author: '' }, { title: 'T', author: '' }), { title: 'T', author: '', chip: false });
  assert.equal(chipText(found), 'Kullan: Deneme Kanitlamasi — Ada Örnek');
});

// ---------- R63 / R64 form ----------
// R63 v3: replays the form's key changes through nextIsbn, as app.js syncIsbn does.
// edit: { title, author } of a quote being edited (as app.js edit() / withIsbn), else a blank form.
function formSim(books, edit = null) {
  const find = (k) => books.find((b) => b.key === k);
  const f = { title: edit ? edit.title : '', author: edit ? edit.author : '', isbn: '', isbnSrc: 'entry' };
  f.isbnKey = bookKey(f);
  f.editKey = edit ? f.isbnKey : undefined;
  const start = nextIsbn('', 'entry', find(f.isbnKey), { editing: !!edit, ownBook: true });
  f.isbn = start.isbn; f.isbnSrc = start.src;
  const sync = () => {
    const k = bookKey(f);
    if (k === f.isbnKey) return;
    f.isbnKey = k;
    const n = nextIsbn(f.isbn, f.isbnSrc, find(k), { editing: !!edit, ownBook: k === f.editKey });
    f.isbn = n.isbn; f.isbnSrc = n.src;
  };
  return {
    f,
    type: (v) => { f.isbn = v; f.isbnSrc = 'own'; },
    setBook: (t, a, own = false) => { if (own) f.isbnSrc = 'own'; f.title = t; f.author = a; sync(); },
  };
}

test('R63 v3: an entry isbn is taken; an entry value is emptied; an own value stays', () => {
  const e = { key: 'k', isbn: '9786254104107' };
  assert.deepEqual(nextIsbn('9786254491849', 'own', e), { isbn: '9786254104107', src: 'entry' });
  assert.deepEqual(nextIsbn('9786254491849', 'entry', { key: 'k' }), { isbn: '', src: 'entry' });
  assert.deepEqual(nextIsbn('9786254491849', 'entry', undefined), { isbn: '', src: 'entry' });
  assert.deepEqual(nextIsbn('9786254491849', 'own', { key: 'k' }), { isbn: '9786254491849', src: 'own' });
  assert.deepEqual(nextIsbn('9786254491849', 'own', undefined), { isbn: '9786254491849', src: 'own' });
});

test('R63 v3: Bul on a new book, then fixing ş and ö in the title, keeps the ISBN', () => {
  const s = formSim([]);
  s.type('9786254491849');
  s.setBook('Sasirtici Dongu', 'Ada Ornek', true); // the R62 fill
  s.setBook('Şaşırtıcı Döngü', 'Ada Ornek');
  s.setBook('Şaşırtıcı Döngü', 'Ada Örnek');
  assert.equal(s.f.isbn, '9786254491849');
});

test('R63 v3: a chip switch from a book with an isbn to a book without one empties the field', () => {
  const s = formSim([{ key: K('Bir', 'A'), isbn: '9786254104107' }, { key: K('Iki', 'A') }]);
  s.setBook('Bir', 'A');
  assert.deepEqual([s.f.isbn, s.f.isbnSrc], ['9786254104107', 'entry']);
  s.setBook('Iki', 'A');
  assert.equal(s.f.isbn, '');
  s.setBook('Bir', 'A');
  s.setBook('Yeni bir kitap', 'A'); // also to a key with no entry
  assert.equal(s.f.isbn, '');
});

test('R63 v4: editing the last quote of a book with an isbn, a letter fix keeps it and Güncelle stores it on the new key', () => {
  const s = fake();
  const st = mk(s);
  const id = st.add(F({ title: 'Sasirtici Dongu' }), { isbn: '9786254491849' }).quote.id;
  const sim = formSim(st.snapshot().books, { title: 'Sasirtici Dongu', author: 'A' });
  assert.deepEqual([sim.f.isbn, sim.f.isbnSrc], ['9786254491849', 'quote']);
  sim.setBook('Şasirtici Dongu', 'A');
  sim.setBook('Şaşırtıcı Döngü', 'A');
  assert.equal(sim.f.isbn, '9786254491849');
  st.update(id, F({ title: 'Şaşırtıcı Döngü' }), { isbn: sim.f.isbn });
  assert.deepEqual(stored(s).books.map((b) => [b.key, b.isbn]), [[K('Şaşırtıcı Döngü', 'A'), '9786254491849']]);
});

test('R63 v4: editing and a chip switch to an existing book without isbn empties the field', () => {
  const books = [{ key: K('Bir', 'A'), isbn: '9786254104107' }, { key: K('Iki', 'A') }, { key: K('Uc', 'A'), isbn: '9786254495625' }];
  let sim = formSim(books, { title: 'Bir', author: 'A' });
  sim.setBook('Iki', 'A');
  assert.equal(sim.f.isbn, '');
  sim.setBook('Yeni', 'A');
  assert.equal(sim.f.isbn, '', 'once emptied it stays empty');
  // another book's isbn, taken while editing, is not the quote's own: it does not travel to a new key
  sim = formSim(books, { title: 'Bir', author: 'A' });
  sim.setBook('Uc', 'A');
  assert.deepEqual([sim.f.isbn, sim.f.isbnSrc], ['9786254495625', 'entry']);
  sim.setBook('Yeni', 'A');
  assert.equal(sim.f.isbn, '');
  // back on the quote's own book, its isbn is again the quote's
  sim.setBook('Bir', 'A');
  sim.setBook('Bir!', 'A');
  assert.equal(sim.f.isbn, '9786254104107');
});

test('R63 v4: outside editing, an entry value is still emptied on a key with no entry', () => {
  const sim = formSim([{ key: K('Bir', 'A'), isbn: '9786254104107' }]);
  sim.setBook('Bir', 'A');
  sim.setBook('Bir!', 'A');
  assert.equal(sim.f.isbn, '');
});

test('R63 v3: an ISBN typed for an existing book without isbn stays when the key changes', () => {
  const s = formSim([{ key: K('Iki', 'A') }, { key: K('Uc', 'A') }]);
  s.setBook('Iki', 'A');
  s.type('9786051711706');
  s.setBook('Uc', 'A');
  assert.equal(s.f.isbn, '9786051711706');
  s.setBook('Baska', 'B');
  assert.equal(s.f.isbn, '9786051711706');
});

test('R60-R64 in the app: field, Bul, the R63 sync on every key change, the ISBN beside the fields', () => {
  const app = read('app.js');
  const yeni = app.slice(app.indexOf('function yeni('), app.indexOf('function save('));
  assert.ok(yeni.includes("inputmode: 'text'"));
  assert.ok(yeni.includes("'Bul'") && yeni.includes("field('ISBN'"));
  assert.ok(yeni.indexOf("field('Yazar'") < yeni.indexOf("field('ISBN'"), 'under Kitap and Yazar');
  assert.ok(yeni.includes('syncIsbn()'), 'typing and the suggestion chips');
  assert.ok(/setBook\(b\.title, b\.author\)/.test(yeni), 'reading chips');
  assert.ok(yeni.includes('setBook(p.title, p.author, true)'), 'R62 fill');
  assert.ok(yeni.includes('lookups.live(id)'), 'R61 counter');
  assert.ok(yeni.includes("f.isbnSrc = 'own'"), 'R63 v3 source');
  // item 2 R82 v2: the entry is read once, for nextIsbn and the meta snapshot
  assert.ok(yeni.includes('const e = bookEntry(k);') && yeni.includes('nextIsbn(f.isbn, f.isbnSrc, e, { editing: !!S.editId, ownBook: k === f.editKey })'), 'R63 v4');
  assert.ok(app.includes('picsTouched: false }, bookKey(q))'), 'edit() passes the quote\'s own key');
  assert.ok(app.includes('withIsbn({ quote: q.quote'), 'edit()');
  assert.ok(/const blank = \(\) => \{[^]*?withIsbn\(/.test(app), 'blank()');
  const save = app.slice(app.indexOf('function save('), app.indexOf('function card('));
  // item 2 R82 v2: the ISBN goes with its meta in one opts object (saveOpts)
  assert.ok(save.includes('const opts = saveOpts(isbn, f.isbn, f.found, f.isbnMeta);'));
  assert.ok(save.includes('store.update(S.editId, res.fields, opts)') && save.includes('store.add(res.fields, opts)'));
  assert.ok(save.includes('ISBN_MSG.invalid') && save.includes('isbnForSave(f.isbn, f.isbnSrc)'));
  // R61: the app calls fetch only through lookupIsbn.
  assert.equal((app.match(/fetch\(/g) ?? []).length, 1);
  assert.ok(!/fetch\(/.test(read('src/store.js')));
});

// ---------- store (R64, R65, R66) ----------
function fake(initial = null) {
  const m = new Map();
  if (initial !== null) m.set(STORE_KEY, initial);
  return { m, getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => { m.set(k, v); } };
}
let n = 0;
const mk = (st) => createStore(st, { clock: () => new Date('2026-12-10T10:00:00Z'), random: () => 'r' + String(++n).padStart(3, '0') });
const F = (o = {}) => ({ title: 'T', author: 'A', page: '', quote: 'q', note: '', tags: [], date: '2026-12-08', ...o });
const stored = (s) => JSON.parse(s.m.get(STORE_KEY));
const K = (title, author) => bookKey({ title, author });
const entry = (s, k) => stored(s).books.find((b) => b.key === k);

test('R65: reconcileBooks keeps a 13-digit isbn and writes no key when absent or malformed', () => {
  const q = [{ id: 'a', title: 'T', author: 'A', date: '2026-12-01' }, { id: 'b', title: 'U', author: '', date: '2026-12-01' }];
  const out = reconcileBooks(q, [
    { key: K('T', 'A'), status: 'reading', opened: '', closed: '', isbn: '9786254491849' },
    { key: K('U', ''), status: 'reading', opened: '', closed: '', isbn: '978-625' },
  ], isRealDate);
  assert.deepEqual(out[0], { key: K('T', 'A'), status: 'reading', opened: '2026-12-01', closed: '', isbn: '9786254491849' });
  assert.ok(!('isbn' in out[1]));
});

test('R64: add with an ISBN stores it on the entry, never on the quote; invalid writes nothing', () => {
  const s = fake();
  const st = mk(s);
  const r = st.add(F(), { isbn: '978-625-449-184-9' });
  assert.ok(r.ok);
  assert.equal(entry(s, K('T', 'A')).isbn, '9786254491849');
  assert.ok(!('isbn' in stored(s).quotes[0]));
  const bad = st.add(F({ title: 'U' }), { isbn: '9786254491848' });
  assert.deepEqual(bad, { ok: false, persisted: false, reason: 'isbn' });
  assert.equal(stored(s).quotes.length, 1);
  st.add(F());
  assert.equal(entry(s, K('T', 'A')).isbn, '9786254491849', 'no isbn given: the entry keeps its own');
});

test('R64: an ISBN-only update is a change; the same ISBN is unchanged; empty removes it', () => {
  const s = fake();
  const st = mk(s);
  const id = st.add(F()).quote.id;
  const before = stored(s).quotes[0];
  let r = st.update(id, F(), { isbn: '9786254104107' });
  assert.ok(r.ok && !r.unchanged);
  assert.equal(entry(s, K('T', 'A')).isbn, '9786254104107');
  assert.deepEqual(stored(s).quotes[0], before, 'the quote itself is not touched');
  r = st.update(id, F(), { isbn: '978 6254104107' });
  assert.equal(r.unchanged, true);
  r = st.update(id, F(), { isbn: '' });
  assert.ok(!r.unchanged);
  assert.ok(!('isbn' in entry(s, K('T', 'A'))));
  assert.equal(st.update(id, F(), { isbn: '' }).unchanged, true);
  assert.equal(st.update(id, F(), { isbn: 'x' }).reason, 'isbn');
});

test('R64: update moving a quote to an existing book sets that book\'s ISBN from the field', () => {
  const s = fake();
  const st = mk(s);
  st.add(F({ title: 'Hedef' }), { isbn: '9786254491849' });
  const id = st.add(F({ title: 'Kaynak' })).quote.id;
  st.add(F({ title: 'Kaynak' }));
  st.update(id, F({ title: 'Hedef' }), { isbn: '9786051711706' });
  assert.equal(entry(s, K('Hedef', 'A')).isbn, '9786051711706');
});

test('R64: a rename of the last quote of a book carries the field\'s ISBN to the new key', () => {
  const s = fake();
  const st = mk(s);
  const id = st.add(F({ title: 'Eski' }), { isbn: '9786254495625' }).quote.id;
  st.update(id, F({ title: 'Yeni' }), { isbn: '9786254495625' });
  assert.deepEqual(stored(s).books.map((b) => [b.key, b.isbn]), [[K('Yeni', 'A'), '9786254495625']]);
});

test('R65: importQuotes takes a valid isbn for a new entry, fills a missing one, never replaces one', () => {
  const s = fake();
  const st = mk(s);
  st.add(F({ title: 'Var' }), { isbn: '9786254491849' });
  st.add(F({ title: 'Bos' }));
  const Q = (id, title) => ({ id, title, author: 'A', page: '', quote: 'q', note: '', tags: [], date: '2026-12-01', edited: '' });
  st.importQuotes([Q('i1', 'Var'), Q('i2', 'Bos'), Q('i3', 'Yeni'), Q('i4', 'Kotu')], [
    { key: K('Var', 'A'), status: 'reading', opened: '', closed: '', isbn: '9786254104107' },
    { key: K('Bos', 'A'), status: 'reading', opened: '', closed: '', isbn: '9786051711706' },
    { key: K('Yeni', 'A'), status: 'reading', opened: '', closed: '', isbn: '9786254495625' },
    { key: K('Kotu', 'A'), status: 'reading', opened: '', closed: '', isbn: '9786254495626' },
  ]);
  assert.equal(entry(s, K('Var', 'A')).isbn, '9786254491849');
  assert.equal(entry(s, K('Bos', 'A')).isbn, '9786051711706');
  assert.equal(entry(s, K('Yeni', 'A')).isbn, '9786254495625');
  assert.ok(!('isbn' in entry(s, K('Kotu', 'A'))));
});

test('review: an ISBN-only update of a done book keeps it done and closed', () => {
  const s = fake();
  const st = mk(s);
  const id = st.add(F()).quote.id;
  st.setStatus(K('T', 'A'), 'done', '2026-12-09');
  const r = st.update(id, F(), { isbn: '9786254491849' });
  assert.ok(r.ok && !r.unchanged && !r.reopened);
  const e = entry(s, K('T', 'A'));
  assert.deepEqual([e.status, e.closed, e.isbn], ['done', '2026-12-09', '9786254491849']);
  st.update(id, F(), { isbn: '' });
  assert.equal(entry(s, K('T', 'A')).status, 'done');
});

test('review: save passes the ISBN by its source; a stale entry-sourced "" does not undo an imported ISBN', () => {
  assert.equal(isbnForSave('', 'own'), '');
  assert.equal(isbnForSave('978-625-449-184-9', 'own'), '9786254491849');
  assert.equal(isbnForSave('12', 'own'), null);
  assert.equal(isbnForSave('9786254491849', 'quote'), '9786254491849');
  assert.equal(isbnForSave('', 'quote'), undefined);
  assert.equal(isbnForSave('9786254491849', 'entry'), undefined);
  assert.equal(isbnForSave('', 'entry'), undefined);
  const s = fake();
  const st = mk(s);
  st.add(F());
  const sim = formSim(st.snapshot().books); // the form opens on the book: no isbn yet, source entry
  sim.setBook('T', 'A');
  assert.deepEqual([sim.f.isbn, sim.f.isbnSrc], ['', 'entry']);
  st.importQuotes([{ id: 'i1', title: 'T', author: 'A', page: '', quote: 'q', note: '', tags: [], date: '2026-12-01', edited: '' }],
    [{ key: K('T', 'A'), status: 'reading', opened: '', closed: '', isbn: '9786254104107' }]);
  st.add(F(), { isbn: isbnForSave(sim.f.isbn, sim.f.isbnSrc) });
  assert.equal(entry(s, K('T', 'A')).isbn, '9786254104107');
});

test('R66: notal.json carries isbn on the book entry', () => {
  const quotes = [{ id: 'a', title: 'T', author: 'A', page: '', quote: 'q', note: '', tags: [], date: '2026-12-01', edited: '' }];
  const d = JSON.parse(toJson(quotes, [{ key: K('T', 'A'), status: 'reading', opened: '', closed: '', isbn: '9786254491849' }]));
  assert.equal(d.version, 2);
  assert.equal(d.books[0].isbn, '9786254491849');
  assert.ok(!('isbn' in d.quotes[0]));
});

// ---------- R67 ----------
// Item 2 (design-isbn.md §9a) raised the shell from 9 to 10; the app-version row raised it to 11; design-drive
// R87 to 12 (test/drive.test.js pins 12, so this one only requires 11 or later).
test('R67 / item 2: shell 11 or later in shell.json, sw.js and app.js; src/isbn.js listed; README names the Bul network use', () => {
  const shell = JSON.parse(read('shell.json'));
  assert.ok(shell.version >= 11);
  assert.match(read('sw.js'), new RegExp(`const VERSION = ${shell.version};`));
  assert.match(read('app.js'), new RegExp(`const SHELL_VERSION = ${shell.version};`));
  assert.ok(shell.files.includes('./src/isbn.js'));
  assert.ok(read('README.md').includes('only on Bul: openlibrary.org, ISBN only'));
});

test('ayarlar: the info set shows "Uygulama sürümü: " with SHELL_VERSION, right after "Kayıt sürümü: 2"', () => {
  const app = read('app.js');
  const start = app.indexOf('function ayarlar');
  assert.ok(start >= 0);
  const body = app.slice(start, app.indexOf('\n}\n', start));
  const row = "h('div', { class: 'row' }, `Uygulama sürümü: ${SHELL_VERSION}`)";
  assert.ok(body.includes("h('div', { class: 'row' }, 'Kayıt sürümü: 2'), " + row));
});

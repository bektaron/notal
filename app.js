// UI of the local app (slice 2b). All text is set with textContent; no third-party code. Network only on Bul
// (ISBN R61, src/isbn.js): openlibrary.org, ISBN only; and Drive yedeği (design-drive R82, R86, src/drive.js):
// his own Apps Script address: Dene on his tap, and the automatic send of the full zip (src/drivesync.js, R83).
import { createStore, backupOnce } from './src/store.js';
import { validateInput, parseStore, picIds, addPic, MAX_PICS } from './src/format.js';
import { parseTags } from './src/tags.js';
import { searchQuotes, fold } from './src/search.js';
import { toMarkdown, toJson } from './src/export.js';
import { suggest, authorForTitle } from './src/suggest.js';
import { joinLines } from './src/lines.js';
import { bookKey, openQuotes } from './src/books.js';
import { readingChips, currentBook, doneBooks, groupByBook, groupByDate, groupByTag, flatten } from './src/views.js';
import { createPicStore, idbBackend } from './src/picstore.js';
import { buildZip, zipWanted, scopeBooks, readyText } from './src/zipexport.js';
import { ISBN_MSG, isbnForSave, toIsbn13, lookupIsbn, createRequests, fillPlan, chipText, nextIsbn, metaOf, saveOpts, isbnLine, MARK_TITLE } from './src/isbn.js';
import { DRIVE_MSG, readSetting, writeSetting, makeKey, probe } from './src/drive.js';
import { createDriveSync } from './src/drivesync.js';

const NOTICE_R14 = 'Kayıtlar yalnız bu telefonda. Safari 7 gün hiç açılmazsa silebilir; dışa aktarıp yedekle.';
const HINT_R18 = "Kameradan metin: klavyedeki simgeye bas. Simge yoksa Notlar'da tara, buraya yapıştır.";
// B8: the shell version of this code; a test keeps it equal to shell.json.
const SHELL_VERSION = 13;
const MONTHS = ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık'];

let storage;
try {
  storage = window.localStorage;
  storage.getItem('kitap-alintilari.probe');
} catch {
  storage = { getItem() { throw new Error('no storage'); }, setItem() { throw new Error('no storage'); } };
}
backupOnce(storage, SHELL_VERSION); // B8: before any write
try { if (typeof indexedDB !== 'undefined') indexedDB.deleteDatabase('notal-deneme'); } catch { /* slice 1 test data only (B6) */ }
const store = createStore(storage);
const lookups = createRequests(); // ISBN R61
const SEARCHING = 'Aranıyor…';
// The app's one call of fetch: Bul (src/isbn.js) and Drive yedeği (src/drive.js) both go through it.
const net = (url, init) => fetch(url, init);
let lastBul = 0; // the id of the newest Bul, so a dropped older answer leaves the newer note alone
const picstore = createPicStore({ backend: idbBackend(), storage: typeof navigator !== 'undefined' ? navigator.storage : undefined });
// design-drive R83-R85: the automatic send of the full zip (every quote and book, as Ayarlar's full export);
// it sends only while an address is saved. Its status line is written into the Drive section when it is shown.
const sync = createDriveSync({ storage, fetch: net, data: () => ({ ...store.snapshot(), source: picstore }), storeStatus: () => store.snapshot().status,
  onStatus: (t) => { if (refs.driveAuto && refs.driveAuto.isConnected) refs.driveAuto.textContent = t; } });

function today() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}
function niceDate(s) {
  if (typeof s !== 'string') return '';
  const [y, m, d] = s.split('-').map(Number);
  return m >= 1 && m <= 12 ? `${d} ${MONTHS[m - 1]} ${y}` : s;
}
// ISBN R63: the book entry of key k, or undefined.
function bookEntry(k) {
  return store.snapshot().books.find((x) => x.key === k);
}
// ISBN R63: a new form takes its book's ISBN ('' when the entry has none); isbnKey is the key it was set for,
// isbnSrc where the value came from ('entry', 'own', or 'quote' for the edited quote's own book, R63 v4).
// editKey: the edited quote's book key (edit() only).
// Item 2 R82 v2: f.found (the last found lookup) starts empty; f.isbnMeta is the meta snapshot of the entry
// the field took its value from (metaOf), else null.
function withIsbn(f, editKey) {
  f.isbnKey = bookKey(f);
  f.editKey = editKey;
  const e = bookEntry(f.isbnKey);
  const n = nextIsbn('', 'entry', e, { editing: !!editKey, ownBook: true });
  f.isbn = n.isbn; f.isbnSrc = n.src;
  f.found = null;
  f.isbnMeta = n.isbn ? metaOf(e) : null;
  return f;
}
// R28: a new form starts with the book of the most recently saved quote while that book is reading.
const blank = () => {
  const s = store.snapshot();
  const b = currentBook(s.quotes, s.books);
  return withIsbn({ quote: '', title: b ? b.title : '', author: b ? b.author : '', page: '', note: '', tagsText: '', date: today(), pics: [], picsTouched: false });
};

// R32: the list view is kept outside the data; unreadable or unwritable → Notlar (A11).
const VIEWS = [['notlar', 'Notlar'], ['kitap', 'Kitap'], ['tarih', 'Tarih'], ['etiket', 'Etiket']];
function loadView() {
  try {
    const v = window.localStorage.getItem('notal.view');
    return VIEWS.some(([k]) => k === v) ? v : 'notlar';
  } catch { return 'notlar'; }
}
function saveView(v) {
  try { window.localStorage.setItem('notal.view', v); } catch { /* stays for this visit only */ }
}

// picsOk: null while the picture store is being opened, then true or false (R40). full: { id, form } (R38).
const S = { screen: 'yeni', form: blank(), editId: null, q: '', tag: '', modal: null, sheet: null, msg: '', undo: null, field: 'title', view: loadView(), picsOk: null, full: null };

function h(tag, attrs = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') el.className = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (v === true) el.setAttribute(k, '');
    else if (v !== false && v != null) el.setAttribute(k, v);
  }
  for (const c of kids.flat()) if (c != null && c !== false) el.append(c.nodeType ? c : document.createTextNode(c));
  return el;
}
const tap = (attrs, ...kids) => h('button', { type: 'button', 'data-tap': '', ...attrs }, ...kids);

const root = document.getElementById('app');
let refs = {};

// R30: every screen except the full export and Biten kitaplar sees only quotes of books that are not done.
function allQuotes() {
  const s = store.snapshot();
  return openQuotes(s.quotes, s.books);
}
function visible() {
  const r = searchQuotes(allQuotes(), S.q, S.tag);
  return { list: flatten(S.view, r.quotes, store.snapshot().books), raw: r.quotes, similar: r.similar };
}

function statusLines() {
  const s = store.snapshot();
  const out = [];
  if (s.status === 'memory') out.push('Kalıcı kayıt kapalı');
  if (s.status === 'corrupt') out.push('Kayıt dosyası bozuk');
  if (s.status === 'newer') out.push('Kayıt sürümü yeni; uygulamayı güncelle');
  if (s.skipped > 0) out.push(`${s.skipped} bozuk kayıt atlandı`);
  return out;
}

function setMsg(text) {
  S.msg = text;
  if (refs.msg) { refs.msg.textContent = text; refs.msg.classList.add('err'); refs.msg.hidden = false; }
}
// A progress line that is not an error (picture being prepared).
function noteMsg(text) {
  if (refs.msg) { refs.msg.textContent = text; refs.msg.classList.remove('err'); refs.msg.hidden = !text; }
}

// ---------- screens ----------
function render() {
  refs = {};
  dropUrls();
  root.replaceChildren();
  const top = h('div', { class: 'top' }, { yeni: S.editId ? 'Alıntıyı düzenle' : 'Yeni alıntı', liste: 'Liste', ayarlar: 'Ayarlar', biten: 'Biten kitaplar' }[S.screen]);
  const body = h('div', { class: 'body' });
  const dock = h('div', { class: 'dock' });
  if (S.screen === 'yeni') yeni(body, dock);
  else if (S.screen === 'liste') liste(body, dock);
  else if (S.screen === 'biten') biten(body, dock);
  else ayarlar(body, dock);
  const navOn = S.screen === 'biten' ? 'ayarlar' : S.screen;
  const nav = h('nav', { class: 'nav' }, ...['yeni', 'liste', 'ayarlar'].map((k) =>
    tap({ class: navOn === k ? 'on' : '', 'data-action': k === 'yeni' ? 'yeni' : null, onclick: () => go(k) }, { yeni: 'Yeni', liste: 'Liste', ayarlar: 'Ayarlar' }[k])));
  root.append(top, body, dock.childNodes.length ? dock : '', nav);
  if (S.sheet) root.append(sheetView());
  if (S.modal) root.append(modalView());
  if (S.full) root.append(fullView());
  if (typeof fit === 'function') fit(); // a re-render can drop the focused field without a focusout
}

function go(screen) {
  lookups.cancel(); // ISBN R61: a screen change drops a pending answer
  if (S.editId) { S.editId = null; S.form = blank(); } // leaving or re-tapping the edit screen cancels the edit
  S.screen = screen;
  S.msg = '';
  S.full = null;
  render();
}

// ---------- pictures (R34, R38, R39, R40; B6, B7) ----------
// Object URLs live until their screen re-renders; a result that arrives after that is dropped.
const URLS = { gen: 0, list: [] };
function dropUrls() {
  for (const u of URLS.list) URL.revokeObjectURL(u);
  URLS.list = [];
  URLS.gen++;
}
// part 'thumb' or 'full'. A missing record shows "görsel yok", a read error "görsel okunamadı".
function fillPic(el, id, part, gen = URLS.gen) {
  (part === 'full' ? picstore.getFull(id) : picstore.getThumb(id)).then((r) => {
    if (gen !== URLS.gen) return;
    if (r.status === 'ok') {
      const u = URL.createObjectURL(r.blob);
      URLS.list.push(u);
      el.classList.remove('none');
      el.replaceChildren(h('img', { src: u, alt: '' }));
    } else {
      el.classList.add('none');
      el.textContent = r.status === 'missing' ? 'görsel yok' : 'görsel okunamadı';
    }
  });
}
function picEl(id, part, cls, onTap) {
  const el = onTap ? tap({ class: cls, onclick: onTap }) : h('div', { class: cls });
  fillPic(el, id, part);
  return el;
}

// ---------- covers (R36; B5, B7) ----------
// A 40×60 slot per book key: "+ Kapak" opens the picker, a cover opens the full view. `readonly` (Biten
// kitaplar) leaves out "Kaldır". Shown only when the picture store has opened (R40).
function coverSlot(k, readonly) {
  const el = tap({ class: 'cover', 'aria-label': 'Kapak' });
  if (!refs.covers) refs.covers = new Map();
  refs.covers.set(k, { el, readonly });
  fillCover(el, k, readonly);
  return el;
}
function fillCover(el, k, readonly) {
  const gen = URLS.gen;
  el.onclick = null;
  picstore.getCover(k).then((c) => {
    if (gen !== URLS.gen) return;
    el.classList.remove('none', 'empty');
    if (c.status === 'missing') {
      el.classList.add('empty');
      el.replaceChildren('+ Kapak');
      el.onclick = () => pickCover(k);
      return;
    }
    el.onclick = () => { S.full = { cover: { key: k, pic: c.status === 'ok' ? c.pic : null, readonly } }; render(); };
    if (c.status === 'error') { el.classList.add('none'); el.replaceChildren('görsel okunamadı'); return; }
    el.replaceChildren();
    fillPic(el, c.pic, 'thumb', gen);
  });
}
// After a cover change, only that book's slot is drawn again, so a field keeps its focus.
function refreshCover(k) {
  const s = refs.covers && refs.covers.get(k);
  if (s && s.el.isConnected) fillCover(s.el, k, s.readonly);
}
// R36 / R40: the picker with no `capture`; a failed or undecodable picture sets no cover.
function pickCover(k) {
  const input = h('input', { type: 'file', accept: 'image/*', class: 'file', onchange: async () => {
    const file = input.files && input.files[0];
    input.remove();
    if (!file) return;
    noteMsg('Kapak hazırlanıyor…');
    const r = await picstore.setCover(k, file);
    if (!r.ok) return setMsg(r.reason === 'decode' ? 'Bu görsel açılamadı' : 'Görsel kaydedilemedi: yer yok; dışa aktar');
    sync.change(); // design-drive R83: the cover is in the zip
    S.msg = '';
    noteMsg('');
    if (S.full && S.full.cover && S.full.cover.key === k) { S.full.cover.pic = r.id; render(); }
    else refreshCover(k);
  } });
  root.append(input);
  input.click();
}
// R38 at cover size: "Değiştir" (picker), "Kaldır" (the covers record only, R37), "Kapat".
function coverView(c) {
  const close = () => { S.full = null; render(); };
  const remove = async () => {
    const r = await picstore.removeCover(c.key);
    if (!r.ok) return setMsg('Kapak kaldırılamadı');
    sync.change(); // design-drive R83: the cover is in the zip
    close();
  };
  const pic = c.pic ? picEl(c.pic, 'full', 'fullpic') : h('div', { class: 'fullpic none' }, 'görsel okunamadı');
  refs.msg = h('div', { class: 'msg', hidden: true });
  return h('div', { class: 'modal' },
    h('div', { class: 'top' }, 'Kapak'),
    h('div', { class: 'body' }, pic),
    h('div', { class: 'dock' }, refs.msg,
      tap({ class: 'btn sec', onclick: () => pickCover(c.key) }, 'Değiştir'),
      c.readonly ? '' : tap({ class: 'btn sec', onclick: remove }, 'Kaldır'),
      tap({ class: 'btn', onclick: close }, 'Kapat')));
}
function thumbRow(ids, form, cls = 'thumbs') {
  return h('div', { class: cls }, ...ids.map((id) => picEl(id, 'thumb', 'thumb', () => { S.full = { id, form }; render(); })));
}
// R40: a failed or undecodable picture is not attached; the text of the form is untouched.
async function pickPicture(e, f) {
  const file = e.target.files && e.target.files[0];
  e.target.value = '';
  if (!file) return;
  if (refs.msg) { refs.msg.textContent = 'Görsel hazırlanıyor…'; refs.msg.classList.remove('err'); }
  f.picking = (f.picking || 0) + 1; // save() waits for it (review slice 2, finding 1)
  let r;
  try { r = await picstore.addPicture(file); } finally { f.picking -= 1; }
  if (S.form !== f) return; // left meanwhile: the record stays unreferenced (R37)
  if (!r.ok) return setMsg(r.reason === 'decode' ? 'Bu görsel açılamadı' : 'Görsel kaydedilemedi: yer yok; dışa aktar');
  const next = addPic(f.pics, r.id);
  if (!next) return setMsg('En çok 4 görsel eklenir');
  f.pics = next; f.picsTouched = true;
  S.msg = '';
  if (S.screen === 'yeni' && !S.full) render();
}
// R38: the full picture fitted to the width; "Kaldır" only from the form (it unlinks, never deletes).
function fullView() {
  const m = S.full;
  if (m.cover) return coverView(m.cover);
  const close = () => { S.full = null; render(); };
  const remove = () => {
    const f = S.form;
    f.pics = f.pics.filter((x) => x !== m.id);
    f.picsTouched = true;
    close();
  };
  return h('div', { class: 'modal' },
    h('div', { class: 'top' }, 'Görsel'),
    h('div', { class: 'body' }, picEl(m.id, 'full', 'fullpic')),
    h('div', { class: 'dock' },
      m.form ? tap({ class: 'btn sec', onclick: remove }, 'Kaldır') : '',
      tap({ class: 'btn', onclick: close }, 'Kapat')));
}

function field(label, el) {
  return h('div', {}, h('label', {}, label), el);
}

function yeni(body, dock) {
  const f = S.form;
  const bind = (el, key) => { el.value = f[key]; el.addEventListener('input', () => { f[key] = el.value; }); return el; };
  const quote = bind(h('textarea', { class: 'f q', rows: 6, 'data-tap': '', autocomplete: 'off' }), 'quote');
  refs.quote = quote;
  const title = bind(h('input', { class: 'f', type: 'text', 'data-tap': '', autocomplete: 'off' }), 'title');
  const author = bind(h('input', { class: 'f', type: 'text', 'data-tap': '', autocomplete: 'off' }), 'author');
  const page = bind(h('input', { class: 'f', type: 'text', 'data-tap': '', inputmode: 'numeric', autocomplete: 'off' }), 'page');
  const note = bind(h('textarea', { class: 'f', rows: 3, 'data-tap': '' }), 'note');
  const tags = bind(h('input', { class: 'f', type: 'text', 'data-tap': '', autocomplete: 'off', autocapitalize: 'off' }), 'tagsText');
  const date = bind(h('input', { class: 'f', type: 'date', 'data-tap': '' }), 'date');
  refs.title = title; refs.author = author;
  // ISBN R60: a text field (so X can be typed) and Bul under Kitap and Yazar; R62's chip under them.
  const isbn = h('input', { class: 'f grow', type: 'text', 'data-tap': '', inputmode: 'text', autocomplete: 'off', autocapitalize: 'characters', 'aria-label': 'ISBN' });
  isbn.value = f.isbn;
  const isbnChip = h('div', { class: 'chips' });
  // ISBN R61: his typing makes a pending answer stale and its chip goes.
  // ISBN R63: a typed value is his own.
  // review: a dropped or cancelled lookup takes its progress note away (only while that note is shown).
  const clearSearching = () => { if (refs.msg && refs.msg.textContent === SEARCHING) noteMsg(''); };
  isbn.addEventListener('input', () => { f.isbn = isbn.value; f.isbnSrc = 'own'; lookups.cancel(); clearSearching(); isbnChip.replaceChildren(); });
  // ISBN R63 (v3): whenever the form's book key changes, an entry's isbn is taken; else an `entry` value is
  // emptied and an `own` value stays; v4: while editing, the quote's own ISBN stays on a key with no entry.
  const syncIsbn = () => {
    const k = bookKey(f);
    if (k === f.isbnKey) return;
    f.isbnKey = k;
    const e = bookEntry(k);
    const n = nextIsbn(f.isbn, f.isbnSrc, e, { editing: !!S.editId, ownBook: k === f.editKey }); // v4
    f.isbnSrc = n.src;
    // item 2 R82 v2: a value from an entry brings its meta snapshot; an emptied value drops it
    if (e && e.isbn) f.isbnMeta = metaOf(e);
    else if (!n.isbn) f.isbnMeta = null;
    if (n.isbn === f.isbn) return;
    f.isbn = n.isbn; isbn.value = n.isbn;
    lookups.cancel(); clearSearching(); isbnChip.replaceChildren();
  };
  // own: the ISBN in the field was used by Bul (an R62 fill or the Kullan chip), so it is his own.
  const setBook = (t, a, own = false) => {
    if (own) f.isbnSrc = 'own';
    title.value = t; f.title = t; author.value = a; f.author = a;
    syncIsbn();
  };
  const tagChips = h('div', { class: 'chips' });
  const sugg = h('div', { class: 'chips' });
  refs.sugg = sugg;
  const drawTags = () => tagChips.replaceChildren(...parseTags(tags.value).map((t) => h('span', { class: 'chip tag' }, '#' + t)));
  const drawSugg = () => {
    const fld = S.field;
    const el = fld === 'author' ? author : title;
    sugg.replaceChildren(...suggest(allQuotes(), fld, el.value).map((v) =>
      tap({ class: 'chip', onclick: () => {
        el.value = v; f[fld] = v;
        if (fld === 'title' && !author.value) { author.value = authorForTitle(allQuotes(), v); f.author = author.value; }
        syncIsbn();
        drawSugg();
        drawBooks();
      } }, v)));
  };
  // ISBN R61 / R62: only on Bul. An answer is used only while it is the newest and the form is still on screen.
  const find = async () => {
    const v = toIsbn13(isbn.value);
    isbnChip.replaceChildren();
    if (!v) { lookups.cancel(); return setMsg(ISBN_MSG.invalid); }
    const id = lookups.start();
    lastBul = id;
    noteMsg(SEARCHING);
    const r = await lookupIsbn(v, { fetch: net });
    if (!lookups.live(id) || S.form !== f || S.screen !== 'yeni' || !isbn.isConnected) {
      if (lastBul === id) clearSearching(); // a newer Bul keeps its own note
      return;
    }
    if (r.status !== 'found') return setMsg(r.status === 'notfound' ? ISBN_MSG.notfound : ISBN_MSG.offline);
    f.found = { isbn: v, publisher: r.publisher || '' }; // item 2 R82 v2: after the liveness check, only on found
    const p = fillPlan(f, r);
    setBook(p.title, p.author, true);
    if (p.chip) {
      isbnChip.replaceChildren(tap({ class: 'chip', onclick: () => {
        setBook(r.title || f.title, r.author || f.author, true);
        isbnChip.replaceChildren();
        drawSugg();
        drawBooks();
      } }, chipText(r)));
    }
    S.msg = '';
    noteMsg(ISBN_MSG.found);
    drawSugg();
    drawBooks();
  };
  tags.addEventListener('input', drawTags);
  // R28 / A10: reading-book chips above Kaydet; suggestions (R16) only while title or author has focus.
  const books = h('div', { class: 'chips bookchips' });
  const drawBooks = () => {
    const s = store.snapshot();
    const cur = bookKey({ title: title.value, author: author.value });
    books.replaceChildren(...readingChips(openQuotes(s.quotes, s.books), s.books).map((b) =>
      tap({ class: 'chip' + (b.key === cur ? ' on' : ''), onclick: () => {
        setBook(b.title, b.author);
        drawBooks();
      } }, b.label)));
  };
  for (const [el, fld] of [[title, 'title'], [author, 'author']]) {
    el.addEventListener('focus', () => { S.field = fld; drawSugg(); });
    el.addEventListener('input', () => { S.field = fld; syncIsbn(); drawSugg(); drawBooks(); });
    el.addEventListener('blur', () => setTimeout(() => {
      if (document.activeElement !== title && document.activeElement !== author) sugg.replaceChildren();
    }, 250));
  }
  // R34: thumbnails and "Görsel ekle" under Not; no `capture`, so iOS offers camera, library and files.
  const picInput = h('input', { type: 'file', accept: 'image/*', class: 'file', onchange: (e) => pickPicture(e, f) });
  const pics = thumbRow(f.pics, true);
  refs.addPic = () => { if (f.pics.length < MAX_PICS) pics.append(tap({ class: 'chip', onclick: () => picInput.click() }, 'Görsel ekle'), picInput); };
  if (S.picsOk) refs.addPic();
  const undoBtn = tap({ class: 'chip tag', onclick: () => { if (S.undo !== null) { quote.value = S.undo; f.quote = S.undo; S.undo = null; } } }, 'Geri al');
  body.append(
    store.snapshot().quotes.length === 0 ? h('div', { class: 'notice' }, NOTICE_R14) : '', // R14: first open, empty store
    field('Alıntı', quote),
    h('div', { class: 'hint' }, HINT_R18),
    h('div', { class: 'row2' },
      tap({ class: 'chip grow', onclick: () => { S.undo = quote.value; quote.value = joinLines(quote.value); f.quote = quote.value; } }, 'Satırları birleştir'), undoBtn),
    field('Kitap', title), field('Yazar', author),
    field('ISBN', h('div', { class: 'row2' }, isbn, tap({ class: 'chip', 'data-action': 'bul', onclick: find }, 'Bul'))), isbnChip,
    field('Sayfa', page),
    field('Not', note), pics, field('Etiketler', tags), tagChips, field('Tarih', date),
    S.editId ? tap({ class: 'btn sec', onclick: () => { S.editId = null; S.form = blank(); S.screen = 'liste'; render(); } }, 'Vazgeç') : '',
  );
  drawTags();
  drawBooks();
  refs.msg = h('div', { class: 'msg' }, S.msg);
  dock.append(refs.msg, sugg, books, tap({ class: 'btn', 'data-action': 'kaydet', onclick: save }, S.editId ? 'Güncelle' : 'Kaydet'));
}

function save() {
  const f = S.form;
  if (f.picking) return setMsg('Görsel hazırlanıyor; bitince kaydet');
  const res = validateInput({ ...f, tags: parseTags(f.tagsText), pics: f.pics });
  if (!res.ok) return setMsg(res.errors.join(' '));
  // ISBN R64: what is passed depends on the field's R63 source (isbnForSave); an invalid value blocks the save.
  const isbn = isbnForSave(f.isbn, f.isbnSrc);
  if (isbn === null) return setMsg(ISBN_MSG.invalid);
  // B2: the stored `pics`, malformed or not, stays. A quote gone from the store (13.5) keeps the form's pictures.
  const gone = S.editId && !store.snapshot().quotes.some((q) => q.id === S.editId);
  if (!f.picsTouched && !gone) delete res.fields.pics;
  const opts = saveOpts(isbn, f.isbn, f.found, f.isbnMeta); // item 2 R82 v2: { isbn, from, yayinevi }
  const r = S.editId ? store.update(S.editId, res.fields, opts) : store.add(res.fields, opts);
  if (!r.ok) return setMsg(r.reason === 'isbn' ? ISBN_MSG.invalid : 'Kaydedilemedi: yer yok; dışa aktar');
  if (!r.unchanged) sync.change(); // design-drive R83
  lookups.cancel();
  const wasEdit = !!S.editId;
  S.editId = null; S.form = blank(); S.undo = null;
  S.msg = (r.persisted ? (r.unchanged ? 'Değişiklik yok' : 'Kaydedildi') : 'Bellekte tutuldu; dışa aktar') +
    (r.reopened ? ` · Kitap yeniden açıldı: ${r.quote.title}` : ''); // R27
  S.screen = wasEdit ? 'liste' : 'yeni';
  render();
}

// ISBN item 2, R80 v2 / R81 v2: the small line of a book with an isbn, text nodes only; '' without isbn.
function isbnRow(entry) {
  const l = isbnLine(entry);
  if (!l) return '';
  return h('div', { class: 'meta isbnline' }, l.text, ...(l.mark ? [' · Open Library ', h('span', { title: MARK_TITLE }, '✓')] : []));
}

function card(q) {
  const meta = [q.title, q.author, q.page ? 's. ' + q.page : ''].filter(Boolean).join(' · ');
  return h('div', { class: 'card' },
    tap({ class: 'cardbtn', onclick: () => edit(q) },
      q.quote ? h('div', { class: 'qt' }, q.quote) : '',
      q.note ? h('div', { class: 'note' }, 'Not: ' + q.note) : '',
      h('div', { class: 'a' }, meta)),
    picIds(q).length ? thumbRow(picIds(q), false, 'thumbs small') : '', // R39
    h('div', { class: 'chips' }, ...q.tags.map((t) => tap({ class: 'chip tag', onclick: () => { S.tag = S.tag && fold(S.tag) === fold(t) ? '' : t; render(); } }, '#' + t))),
    h('div', { class: 'meta' }, niceDate(q.date) + (q.edited ? ' · düzenlendi' : '')));
}

function edit(q) {
  lookups.cancel();
  S.editId = q.id;
  S.form = withIsbn({ quote: q.quote, title: q.title, author: q.author ?? '', page: q.page ?? '', note: q.note, tagsText: q.tags.join(' '), date: q.date, pics: picIds(q), picsTouched: false }, bookKey(q));
  S.screen = 'yeni'; S.msg = ''; S.full = null;
  render();
}

function liste(body, dock) {
  const all = allQuotes();
  const seen = new Set();
  const tags = [];
  for (const q of all) for (const t of q.tags) if (!seen.has(fold(t))) { seen.add(fold(t)); tags.push(t); }
  // A tag that no open quote carries any more (its book was closed) cannot stay as an invisible filter.
  if (S.tag && !tags.some((t) => fold(t) === fold(S.tag))) S.tag = '';
  const listBox = h('div', { class: 'listbox' });
  const count = h('div', { class: 'hint' });
  const emptyText = () => (all.length ? 'Sonuç yok' : store.snapshot().quotes.length ? "Okunan kitap yok; bitenler Ayarlar'da." : NOTICE_R14);
  // R32: the view groups what search (R6) and the tag filter (R7) left.
  const draw = () => {
    dropUrls(); // B6: the list's thumbnails are made again
    refs.covers = new Map();
    const { list, raw, similar } = visible();
    let nodes;
    if (!list.length) nodes = [h('div', { class: 'notice' }, emptyText())];
    else if (S.view === 'kitap') {
      const s = store.snapshot();
      const total = new Map();
      for (const q of openQuotes(s.quotes, s.books)) total.set(bookKey(q), (total.get(bookKey(q)) ?? 0) + 1);
      nodes = groupByBook(raw, s.books).flatMap((g) => [
        h('div', { class: 'grp' },
          S.picsOk ? coverSlot(g.key, false) : '', // R36 / R40
          h('span', { class: 't' }, `${g.label}${g.author && g.label === g.title ? ' — ' + g.author : ''} · ${g.quotes.length}`),
          tap({ class: 'chip', onclick: () => { S.sheet = { key: g.key, title: g.title, count: total.get(g.key) ?? g.quotes.length }; render(); } }, 'Bitti')),
        isbnRow(s.books.find((b) => b.key === g.key)), // item 2 R80 v2: a sibling right after the .grp row
        ...g.quotes.map(card)]);
    } else if (S.view === 'tarih') {
      nodes = groupByDate(raw).flatMap((m) => [h('div', { class: 'grp' }, m.label),
        ...m.days.flatMap((d) => [d.label ? h('div', { class: 'sub' }, d.label) : '', ...d.quotes.map(card)])]);
    } else if (S.view === 'etiket') {
      nodes = groupByTag(raw).flatMap((g) => [h('div', { class: 'grp' }, g.label === 'Etiketsiz' ? g.label : '#' + g.label), ...g.quotes.map(card)]);
    } else nodes = list.map(card);
    listBox.replaceChildren(...nodes.filter(Boolean));
    count.textContent = (similar ? 'benzer sonuçlar · ' : '') + `${list.length} alıntı`;
  };
  const views = h('div', { class: 'chips' }, ...VIEWS.map(([k, t]) =>
    tap({ class: 'chip' + (S.view === k ? ' on' : ''), onclick: () => { S.view = k; saveView(k); render(); } }, t)));
  refs.msg = h('div', { class: 'msg', hidden: !S.msg }, S.msg);
  refs.drawList = draw; // R40: covers join the Kitap view once the picture store has opened
  body.append(
    ...statusLines().map((l) => h('div', { class: 'notice' }, l)),
    refs.msg,
    h('div', { class: 'chips' }, ...tags.map((t) => tap({ class: 'chip tag' + (S.tag && fold(S.tag) === fold(t) ? ' on' : ''), onclick: () => { S.tag = S.tag && fold(S.tag) === fold(t) ? '' : t; render(); } }, '#' + t))),
    listBox);
  const search = h('input', { class: 'f', type: 'search', placeholder: 'Ara…', 'data-tap': '', 'data-action': 'ara', autocomplete: 'off' });
  search.value = S.q;
  search.addEventListener('input', () => { S.q = search.value; draw(); });
  dock.append(views, search, count, tap({ class: 'btn sec', 'data-action': 'disa', onclick: () => openExport(visible().list) }, 'Dışa aktar'));
  draw();
}

function ayarlar(body) {
  const file = h('input', { type: 'file', accept: 'application/json,.json', class: 'file', 'data-tap': '', onchange: importFile });
  const s = store.snapshot();
  body.append(
    h('div', { class: 'notice' }, NOTICE_R14),
    ...statusLines().map((l) => h('div', { class: 'notice' }, l)),
    h('div', { class: 'msg' }, S.msg),
    h('div', { class: 'set' },
      tap({ class: 'row', onclick: () => { S.screen = 'biten'; S.msg = ''; render(); } }, `Biten kitaplar (${doneBooks(s.quotes, s.books).length})`)),
    h('div', { class: 'set' },
      // A3: the full backup includes the quotes of done books.
      tap({ class: 'row', onclick: () => openExport(s.quotes, 'md') }, 'Tüm kayıtları Markdown olarak dışa aktar'),
      tap({ class: 'row', onclick: () => openExport(s.quotes, 'json') }, 'Tüm kayıtları JSON olarak dışa aktar'),
      (s.status === 'corrupt' || s.status === 'newer') ? tap({ class: 'row', onclick: openRaw }, 'Ham kaydı dışa aktar') : '',
      h('label', { class: 'row', 'data-tap': '' }, 'İçe aktar (JSON)', file)),
    driveSection(),
    h('div', { class: 'set' }, h('div', { class: 'row' }, `Kayıt sayısı: ${s.quotes.length}`), h('div', { class: 'row' }, 'Kayıt sürümü: 2'), h('div', { class: 'row' }, `Uygulama sürümü: ${SHELL_VERSION}`),
      S.picsOk === false ? h('div', { class: 'row' }, 'Görseller bu tarayıcıda saklanamıyor') : '', // R40
      persistRow()));
}

// design-drive R82 (address, key, Kaydet), R85 (status line), R86 (Dene). The logic is in src/drive.js; every
// request runs in the background and its answer is written into this section. `said`: a note shown after a rebuild (Kaydet).
function driveSection(said = '') {
  let st = readSetting(storage);
  if (st.status === 'off' && !st.key) {
    // R81: a fresh phone keeps its key from the first look, so it stays the same while he sets up the bridge.
    const k = makeKey();
    if (k !== null) st = writeSetting(storage, { url: '', key: k }).ok ? readSetting(storage) : { ...st, key: k };
  }
  const plain = { 'data-tap': '', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false' };
  const url = h('input', { class: 'f', type: 'url', inputmode: 'url', placeholder: '…/macros/s/…/exec', 'aria-label': 'Köprü adresi', ...plain });
  url.value = st.url;
  const key = h('input', { class: 'f grow', type: 'text', 'aria-label': 'Anahtar', ...plain });
  key.value = st.key || makeKey() || ''; // lost or unreadable setting: a new key is offered, stored only by Kaydet
  // R85: the automatic send's line (off, lost, last send, failures); `line` below is Dene's answer.
  const auto = h('div', { class: 'row' }, sync.status());
  refs.driveAuto = auto;
  const line = h('div', { class: 'msg' });
  const say = (t) => { line.textContent = t; line.hidden = !t; };
  say('');
  // No secure random source (§8 queued): the line says so and no key is offered.
  const note = h('div', { class: 'hint' }, key.value ? said : DRIVE_MSG.noRandom);
  let busy = false;
  const copy = async () => {
    try { await navigator.clipboard.writeText(key.value); note.textContent = 'Anahtar kopyalandı'; } catch { key.focus(); key.select(); note.textContent = 'Kopyalanamadı; anahtar seçili, elle kopyala'; }
  };
  const save = () => {
    const r = writeSetting(storage, { url: url.value, key: key.value.trim() });
    if (!r.ok) { note.textContent = r.text; return; }
    box.replaceWith(driveSection('Kaydedildi'));
  };
  const dene = async () => {
    if (busy) return;
    busy = true;
    say('Deneniyor…');
    try { say((await probe(url.value, { fetch: net })).text); } finally { busy = false; }
  };
  const box = h('div', { class: 'set' },
    h('div', { class: 'row' }, 'Drive yedeği'),
    auto,
    h('div', { class: 'row' }, h('div', { class: 'grow' },
      field('Köprü adresi', url),
      field('Anahtar', h('div', { class: 'row2' }, key, tap({ class: 'chip', onclick: copy }, 'Kopyala'))),
      h('div', { class: 'row2' },
        tap({ class: 'chip grow', onclick: () => { const k = makeKey(); if (k === null) { note.textContent = DRIVE_MSG.noRandom; return; } key.value = k; note.textContent = "Yeni anahtar: Kaydet'e bas, köprüdeki NOTAL_KEY'i de değiştir"; } }, 'Yeni anahtar'),
        tap({ class: 'chip grow', onclick: save }, 'Kaydet'),
        tap({ class: 'chip grow', onclick: dene }, 'Dene')),
      line, note)));
  return box;
}

// R45: "Kalıcı depolama: açık/kapalı" from persisted(); nothing when the call does not exist.
function persistRow() {
  const st = typeof navigator !== 'undefined' ? navigator.storage : undefined;
  if (!st || typeof st.persisted !== 'function') return '';
  const row = h('div', { class: 'row' }, 'Kalıcı depolama: …');
  Promise.resolve().then(() => st.persisted()).then((v) => { row.textContent = 'Kalıcı depolama: ' + (v ? 'açık' : 'kapalı'); }, () => row.remove());
  return row;
}

// R31: done books, each with export and reopen; nothing here deletes.
function biten(body, dock) {
  const s = store.snapshot();
  const list = doneBooks(s.quotes, s.books);
  const quotesOf = (k) => s.quotes.filter((q) => bookKey(q) === k);
  refs.msg = h('div', { class: 'msg' }, S.msg);
  body.append(
    refs.msg,
    ...(list.length ? list.map((b) => h('div', { class: 'card' },
      h('div', { class: 'bookrow' },
        S.picsOk ? coverSlot(b.key, true) : '', // R36: read-only except "Değiştir"; R40
        h('div', { class: 'grow' },
          h('div', { class: 'note' }, b.label + (b.author && b.label === b.title ? ' — ' + b.author : '')),
          h('div', { class: 'meta' }, `${b.count} not · ${niceDate(b.closed)}`),
          isbnRow(b))), // item 2 R80 v2: a second .meta inside .grow
      h('div', { class: 'row2' },
        tap({ class: 'chip grow', onclick: () => openExport(quotesOf(b.key), 'md') }, 'Dışa aktar'),
        tap({ class: 'chip grow', onclick: () => {
          const r = store.setStatus(b.key, 'reading', today());
          if (r.ok) sync.change(); // design-drive R83
          S.msg = r.ok ? `Yeniden açıldı: ${b.title}` : failText(r);
          render();
        } }, 'Yeniden aç'))))
      : [h('div', { class: 'notice' }, 'Biten kitap yok')]));
  dock.append(tap({ class: 'btn sec', onclick: () => { S.screen = 'ayarlar'; S.msg = ''; render(); } }, 'Geri'));
}

function failText(r) {
  if (r.reason === 'full') return 'Kaydedilemedi: yer yok; dışa aktar';
  if (r.missing) return 'Kitap bulunamadı';
  return 'Kaydedilemedi';
}

// R29: closing a book asks once, then opens the export of that book's quotes.
function sheetView() {
  const m = S.sheet;
  const close = () => { S.sheet = null; render(); };
  return h('div', { class: 'sheet' },
    h('div', { class: 'panel' },
      h('div', { class: 'note' }, `${m.title} bitti olarak işaretlensin mi? Notları telefondaki listeden kalkar, silinmez. (${m.count} not)`),
      tap({ class: 'btn', onclick: () => {
        const quotes = store.snapshot().quotes.filter((q) => bookKey(q) === m.key);
        const r = store.setStatus(m.key, 'done', today());
        S.sheet = null;
        if (!r.ok) { S.msg = failText(r); render(); return; }
        sync.change(); // design-drive R83
        if (!S.editId) S.form = blank(); // R28: the closed book no longer prefills the form
        openExport(quotes, 'md');
      } }, 'Bitti, dışa aktar'),
      tap({ class: 'btn sec', onclick: close }, 'Vazgeç')));
}

async function importFile(e) {
  const f = e.target.files[0];
  if (!f) return;
  const p = parseStore(await f.text());
  if (p.status !== 'ok') S.msg = 'İçe aktarılamadı';
  else {
    const r = store.importQuotes(p.quotes, p.books ?? []);
    if (r.ok) sync.change(); // design-drive R83: an import can add quotes and books
    S.msg = r.ok
      ? `${r.added} alıntı eklendi` + (r.inDone ? `; ${r.inDone} tanesi biten kitaplarda` : '') + (r.rejected ? `, ${r.rejected} okunamadı` : '')
      : 'Kaydedilemedi: yer yok; dışa aktar';
  }
  render();
}

// ---------- export modal ----------
function openExport(list, fmt = 'md') {
  if (!list.length) { S.msg = 'Dışa aktarılacak alıntı yok'; if (refs.msg) refs.msg.textContent = S.msg; return flash(S.msg); }
  // zip (R41, R44, B4): wanted null while the covers are being checked, then true/false; file once built.
  S.modal = { list, fmt, raw: null, zip: { wanted: null, building: false, file: null, share: false, link: false } };
  render();
  checkZip(S.modal);
}
// R41: "Zip" only when the scope has a picture or a cover. Covers are read asynchronously, so the window
// opens at once and the button joins it when the answer arrives (never when the picture store is closed, R40).
async function checkZip(m) {
  const z = m.zip;
  if (!(await picstore.available())) { z.wanted = false; return; }
  let wanted = zipWanted(m.list);
  if (!wanted) {
    for (const b of scopeBooks(m.list)) {
      if ((await picstore.getCover(b.key)).status === 'ok') { wanted = true; break; }
    }
  }
  z.wanted = wanted;
  if (wanted && S.modal === m && refs.zipBox) drawZip(m, refs.zipBox, refs.exportMsg);
}
// B4: "Zip" builds the file; then "Paylaş" and "İndir" each call the platform inside their own tap.
function drawZip(m, box, say) {
  const z = m.zip;
  if (!z.wanted) return box.replaceChildren();
  if (!z.file) {
    box.replaceChildren(tap({ class: 'btn sec', onclick: async () => {
      if (z.building) return;
      z.building = true;
      say.textContent = 'Zip hazırlanıyor…';
      let r;
      try {
        r = await buildZip({ quotes: m.list, books: store.snapshot().books, date: today(), source: picstore });
      } catch {
        r = { ok: false, text: 'Zip verilemedi; görseller bu telefonda kalır' };
      } finally { z.building = false; }
      if (S.modal !== m) return;
      // A re-render meanwhile (Markdown/JSON chip) drew a new window: write into the one on screen.
      if (refs.zipBox && refs.exportMsg) { box = refs.zipBox; say = refs.exportMsg; }
      if (!r.ok) { say.textContent = r.text; return; }
      let file = null;
      try {
        file = new File([r.bytes], r.name, { type: 'application/zip' });
        z.share = typeof navigator.share === 'function' && !!(navigator.canShare && navigator.canShare({ files: [file] }));
      } catch { z.share = false; }
      z.link = !!file && typeof URL.createObjectURL === 'function';
      if (!z.share && !z.link) { say.textContent = 'Zip verilemedi; görseller bu telefonda kalır'; return; }
      z.file = file;
      say.textContent = readyText(r.missing);
      drawZip(m, box, say);
    } }, 'Zip'));
    return;
  }
  const share = () => {
    const fail = (err) => {
      if (err && err.name === 'AbortError') return; // R44: a cancelled share shows nothing
      say.textContent = z.link ? "Paylaşılamadı; İndir'i dene" : 'Zip verilemedi; görseller bu telefonda kalır';
    };
    try { navigator.share({ files: [z.file] }).catch(fail); } catch (err) { fail(err); }
  };
  const download = () => {
    try {
      const u = URL.createObjectURL(z.file);
      const a = h('a', { href: u, download: z.file.name });
      document.body.append(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(u), 60000);
    } catch { say.textContent = 'Zip verilemedi; görseller bu telefonda kalır'; }
  };
  box.replaceChildren(
    h('div', { class: 'hint' }, z.file.name), // tells the zip's "Paylaş" from the text's
    z.share ? tap({ class: 'btn', onclick: share }, 'Paylaş') : '',
    z.link ? tap({ class: 'btn sec', onclick: download }, 'İndir') : '');
}
function openRaw() {
  const r = store.rawExport();
  S.modal = { raw: `${r.raw ?? ''}\n\n--- bellekteki alıntılar ---\n${r.memory}`, fmt: 'raw' };
  render();
}
function flash(text) {
  const t = h('div', { class: 'toast' }, text);
  root.append(t); // inside #app, so it stays above the keyboard
  setTimeout(() => t.remove(), 2200);
}
function modalView() {
  const m = S.modal;
  const text = m.raw ?? (m.fmt === 'json' ? toJson(m.list, store.snapshot().books) : toMarkdown(m.list));
  const area = h('textarea', { class: 'f exp', readonly: true, 'data-tap': '' });
  area.value = text;
  const err = h('div', { class: 'msg' });
  const copy = tap({ class: 'btn', onclick: async () => {
    try { await navigator.clipboard.writeText(text); err.textContent = 'Kopyalandı'; } catch { err.textContent = 'Kopyalanamadı'; area.focus(); area.select(); }
  } }, 'Kopyala');
  const fmtBtns = m.raw ? [] : [
    tap({ class: 'chip' + (m.fmt === 'md' ? ' on' : ''), onclick: () => { m.fmt = 'md'; render(); } }, 'Markdown'),
    tap({ class: 'chip' + (m.fmt === 'json' ? ' on' : ''), onclick: () => { m.fmt = 'json'; render(); } }, 'JSON')];
  const share = typeof navigator.share === 'function'
    ? tap({ class: 'btn sec', onclick: async () => { try { await navigator.share({ text }); } catch { /* cancelled: nothing */ } } }, 'Paylaş') : '';
  // R41: the zip row stays empty until checkZip finds a picture or a cover in the scope.
  const zipBox = h('div', { class: 'zipbox' });
  if (m.zip) { refs.zipBox = zipBox; refs.exportMsg = err; drawZip(m, zipBox, err); }
  return h('div', { class: 'modal' },
    h('div', { class: 'top' }, 'Dışa aktar'),
    h('div', { class: 'body' }, h('div', { class: 'chips' }, ...fmtBtns), area),
    h('div', { class: 'dock' }, err, copy, share, zipBox, tap({ class: 'btn sec', onclick: () => { S.modal = null; render(); } }, 'Kapat')));
}

// ---------- start ----------
// iOS keeps the layout viewport when the keyboard opens and pans the page instead.
// The app is pinned to the visible part (--vvt, --vvh). While a text field has the
// keyboard, the tab bar, title and notice step aside so the field and Kaydet keep the room.
const isText = (el) => !!el && (el.tagName === 'TEXTAREA' || (el.tagName === 'INPUT' && el.type !== 'file'));
function fit() {
  const vv = window.visualViewport;
  const hgt = vv ? vv.height : window.innerHeight;
  const doc = document.documentElement;
  doc.style.setProperty('--vvh', hgt + 'px');
  doc.style.setProperty('--vvt', (vv ? vv.offsetTop : 0) + 'px');
  const kb = isText(document.activeElement) && hgt < window.innerHeight - 120 && (!vv || vv.scale <= 1.01);
  if (doc.classList.contains('kb') !== kb) {
    doc.classList.toggle('kb', kb);
    if (kb) document.activeElement.scrollIntoView({ block: 'nearest' });
  }
}
fit();
if (window.visualViewport) {
  window.visualViewport.addEventListener('resize', fit);
  window.visualViewport.addEventListener('scroll', fit);
}
window.addEventListener('resize', fit);
document.addEventListener('focusin', () => setTimeout(fit, 50));
document.addEventListener('focusout', () => setTimeout(fit, 50));
render();
// R40: "Görsel ekle" appears only once the picture store has opened.
picstore.available().then((ok) => {
  S.picsOk = ok;
  if (S.modal || S.sheet || S.full) return; // drawn with the next render
  if (!ok && S.screen === 'ayarlar') render();
  else if (ok && S.screen === 'yeni' && refs.addPic) refs.addPic(); // no re-render: a field he types in keeps its focus
  else if (ok && S.screen === 'liste' && S.view === 'kitap' && refs.drawList) refs.drawList(); // the search field stays
  else if (ok && S.screen === 'biten') render(); // no text field on this screen
});

sync.wake(); // R83: on start, a change newer than the last good send is sent now
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') sync.wake(); });

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('./sw.js').then((r) => r.update()).catch(() => {});
}

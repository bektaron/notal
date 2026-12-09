// UI of the local app (slice 2b). All text is set with textContent; no network, no third-party code.
import { createStore } from './src/store.js';
import { validateInput, parseStore } from './src/format.js';
import { parseTags } from './src/tags.js';
import { searchQuotes, fold } from './src/search.js';
import { toMarkdown, toJson } from './src/export.js';
import { suggest, authorForTitle } from './src/suggest.js';
import { joinLines } from './src/lines.js';
import { bookKey, openQuotes } from './src/books.js';
import { readingChips, currentBook, doneBooks, groupByBook, groupByDate, groupByTag, flatten } from './src/views.js';
import { shrink, QUOTE_MAX, THUMB_MAX } from './src/pics.js';
import { makeZip } from './src/zip.js';

const NOTICE_R14 = 'Kayıtlar yalnız bu telefonda. Safari 7 gün hiç açılmazsa silebilir; dışa aktarıp yedekle.';
const HINT_R18 = "Kameradan metin: klavyedeki simgeye bas. Simge yoksa Notlar'da tara, buraya yapıştır.";
const MONTHS = ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık'];

let storage;
try {
  storage = window.localStorage;
  storage.getItem('kitap-alintilari.probe');
} catch {
  storage = { getItem() { throw new Error('no storage'); }, setItem() { throw new Error('no storage'); } };
}
const store = createStore(storage);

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
// R28: a new form starts with the book of the most recently saved quote while that book is reading.
const blank = () => {
  const s = store.snapshot();
  const b = currentBook(s.quotes, s.books);
  return { quote: '', title: b ? b.title : '', author: b ? b.author : '', page: '', note: '', tagsText: '', date: today() };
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

const S = { screen: 'yeni', form: blank(), editId: null, q: '', tag: '', modal: null, sheet: null, msg: '', undo: null, field: 'title', view: loadView() };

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
  if (refs.msg) { refs.msg.textContent = text; refs.msg.classList.add('err'); }
}

// ---------- screens ----------
function render() {
  refs = {};
  root.replaceChildren();
  const top = h('div', { class: 'top' }, { yeni: S.editId ? 'Alıntıyı düzenle' : 'Yeni alıntı', liste: 'Liste', ayarlar: 'Ayarlar', biten: 'Biten kitaplar', deneme: 'Görsel denemesi' }[S.screen]);
  const body = h('div', { class: 'body' });
  const dock = h('div', { class: 'dock' });
  if (S.screen === 'yeni') yeni(body, dock);
  else if (S.screen === 'liste') liste(body, dock);
  else if (S.screen === 'biten') biten(body, dock);
  else if (S.screen === 'deneme') probeView(body, dock);
  else ayarlar(body, dock);
  if (S.screen !== 'deneme') probeLeave();
  const navOn = S.screen === 'biten' || S.screen === 'deneme' ? 'ayarlar' : S.screen;
  const nav = h('nav', { class: 'nav' }, ...['yeni', 'liste', 'ayarlar'].map((k) =>
    tap({ class: navOn === k ? 'on' : '', 'data-action': k === 'yeni' ? 'yeni' : null, onclick: () => go(k) }, { yeni: 'Yeni', liste: 'Liste', ayarlar: 'Ayarlar' }[k])));
  root.append(top, body, dock.childNodes.length ? dock : '', nav);
  if (S.sheet) root.append(sheetView());
  if (S.modal) root.append(modalView());
  if (typeof fit === 'function') fit(); // a re-render can drop the focused field without a focusout
}

function go(screen) {
  if (S.editId) { S.editId = null; S.form = blank(); } // leaving or re-tapping the edit screen cancels the edit
  S.screen = screen;
  S.msg = '';
  render();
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
        drawSugg();
        drawBooks();
      } }, v)));
  };
  tags.addEventListener('input', drawTags);
  // R28 / A10: reading-book chips above Kaydet; suggestions (R16) only while title or author has focus.
  const books = h('div', { class: 'chips bookchips' });
  const drawBooks = () => {
    const s = store.snapshot();
    const cur = bookKey({ title: title.value, author: author.value });
    books.replaceChildren(...readingChips(openQuotes(s.quotes, s.books), s.books).map((b) =>
      tap({ class: 'chip' + (b.key === cur ? ' on' : ''), onclick: () => {
        title.value = b.title; f.title = b.title; author.value = b.author; f.author = b.author;
        drawBooks();
      } }, b.label)));
  };
  for (const [el, fld] of [[title, 'title'], [author, 'author']]) {
    el.addEventListener('focus', () => { S.field = fld; drawSugg(); });
    el.addEventListener('input', () => { S.field = fld; drawSugg(); drawBooks(); });
    el.addEventListener('blur', () => setTimeout(() => {
      if (document.activeElement !== title && document.activeElement !== author) sugg.replaceChildren();
    }, 250));
  }
  const undoBtn = tap({ class: 'chip tag', onclick: () => { if (S.undo !== null) { quote.value = S.undo; f.quote = S.undo; S.undo = null; } } }, 'Geri al');
  body.append(
    store.snapshot().quotes.length === 0 ? h('div', { class: 'notice' }, NOTICE_R14) : '', // R14: first open, empty store
    field('Alıntı', quote),
    h('div', { class: 'hint' }, HINT_R18),
    h('div', { class: 'row2' },
      tap({ class: 'chip grow', onclick: () => { S.undo = quote.value; quote.value = joinLines(quote.value); f.quote = quote.value; } }, 'Satırları birleştir'), undoBtn),
    field('Kitap', title), field('Yazar', author), field('Sayfa', page),
    field('Not', note), field('Etiketler', tags), tagChips, field('Tarih', date),
    S.editId ? tap({ class: 'btn sec', onclick: () => { S.editId = null; S.form = blank(); S.screen = 'liste'; render(); } }, 'Vazgeç') : '',
  );
  drawTags();
  drawBooks();
  refs.msg = h('div', { class: 'msg' }, S.msg);
  dock.append(refs.msg, sugg, books, tap({ class: 'btn', 'data-action': 'kaydet', onclick: save }, S.editId ? 'Güncelle' : 'Kaydet'));
}

function save() {
  const f = S.form;
  const res = validateInput({ ...f, tags: parseTags(f.tagsText) });
  if (!res.ok) return setMsg(res.errors.join(' '));
  const r = S.editId ? store.update(S.editId, res.fields) : store.add(res.fields);
  if (!r.ok) return setMsg('Kaydedilemedi: yer yok; dışa aktar');
  const wasEdit = !!S.editId;
  S.editId = null; S.form = blank(); S.undo = null;
  S.msg = (r.persisted ? (r.unchanged ? 'Değişiklik yok' : 'Kaydedildi') : 'Bellekte tutuldu; dışa aktar') +
    (r.reopened ? ` · Kitap yeniden açıldı: ${r.quote.title}` : ''); // R27
  S.screen = wasEdit ? 'liste' : 'yeni';
  render();
}

function card(q) {
  const meta = [q.title, q.author, q.page ? 's. ' + q.page : ''].filter(Boolean).join(' · ');
  return h('div', { class: 'card' },
    tap({ class: 'cardbtn', onclick: () => edit(q) },
      q.quote ? h('div', { class: 'qt' }, q.quote) : '',
      q.note ? h('div', { class: 'note' }, 'Not: ' + q.note) : '',
      h('div', { class: 'a' }, meta)),
    h('div', { class: 'chips' }, ...q.tags.map((t) => tap({ class: 'chip tag', onclick: () => { S.tag = S.tag && fold(S.tag) === fold(t) ? '' : t; render(); } }, '#' + t))),
    h('div', { class: 'meta' }, niceDate(q.date) + (q.edited ? ' · düzenlendi' : '')));
}

function edit(q) {
  S.editId = q.id;
  S.form = { quote: q.quote, title: q.title, author: q.author ?? '', page: q.page ?? '', note: q.note, tagsText: q.tags.join(' '), date: q.date };
  S.screen = 'yeni'; S.msg = '';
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
    const { list, raw, similar } = visible();
    let nodes;
    if (!list.length) nodes = [h('div', { class: 'notice' }, emptyText())];
    else if (S.view === 'kitap') {
      const s = store.snapshot();
      const total = new Map();
      for (const q of openQuotes(s.quotes, s.books)) total.set(bookKey(q), (total.get(bookKey(q)) ?? 0) + 1);
      nodes = groupByBook(raw, s.books).flatMap((g) => [
        h('div', { class: 'grp' },
          h('span', { class: 't' }, `${g.label}${g.author && g.label === g.title ? ' — ' + g.author : ''} · ${g.quotes.length}`),
          tap({ class: 'chip', onclick: () => { S.sheet = { key: g.key, title: g.title, count: total.get(g.key) ?? g.quotes.length }; render(); } }, 'Bitti')),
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
  body.append(
    ...statusLines().map((l) => h('div', { class: 'notice' }, l)),
    S.msg ? h('div', { class: 'msg' }, S.msg) : '',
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
      tap({ class: 'row', onclick: () => { S.screen = 'biten'; S.msg = ''; render(); } }, `Biten kitaplar (${doneBooks(s.quotes, s.books).length})`),
      tap({ class: 'row', onclick: () => { S.screen = 'deneme'; S.msg = ''; render(); } }, 'Görsel denemesi')),
    h('div', { class: 'set' },
      // A3: the full backup includes the quotes of done books.
      tap({ class: 'row', onclick: () => openExport(s.quotes, 'md') }, 'Tüm kayıtları Markdown olarak dışa aktar'),
      tap({ class: 'row', onclick: () => openExport(s.quotes, 'json') }, 'Tüm kayıtları JSON olarak dışa aktar'),
      (s.status === 'corrupt' || s.status === 'newer') ? tap({ class: 'row', onclick: openRaw }, 'Ham kaydı dışa aktar') : '',
      h('label', { class: 'row', 'data-tap': '' }, 'İçe aktar (JSON)', file)),
    h('div', { class: 'set' }, h('div', { class: 'row' }, `Kayıt sayısı: ${s.quotes.length}`), h('div', { class: 'row' }, 'Kayıt sürümü: 2')));
}

// ---------- slice 1 probe (design-pictures §8.1, B4, B6) ----------
// Measures share, download, orientation, HEIC and IndexedDB on his phone. It never touches the
// quote store; its only database is notal-deneme. Removed in slice 2.
const PROBE_DB = 'notal-deneme';
const P = { pic: null, thumb: null, zip: null, read: null, msg: '', persisted: null, urls: [], gen: 0, src: '' };
const kb = (n) => `${Math.round(n / 1024)} KB`;

function probeLeave() {
  for (const u of P.urls) URL.revokeObjectURL(u);
  P.urls = [];
  P.pic = null; P.thumb = null; P.zip = null; P.read = null; P.msg = ''; P.persisted = null; P.src = '';
  P.gen++; // an async result that arrives after leaving is dropped
}
function probeUrl(blob) {
  const u = URL.createObjectURL(blob);
  P.urls.push(u);
  return u;
}
function probeSay(text) {
  P.msg = text;
  if (S.screen === 'deneme') render();
}
const errName = (err) => (err && err.name ? err.name : 'hata');

function probeOpen() {
  return new Promise((ok, bad) => {
    const rq = indexedDB.open(PROBE_DB, 1);
    rq.onupgradeneeded = () => { if (!rq.result.objectStoreNames.contains('pics')) rq.result.createObjectStore('pics', { keyPath: 'id' }); };
    rq.onsuccess = () => ok(rq.result);
    rq.onerror = () => bad(rq.error);
  });
}
async function probeTx(mode, run) {
  const db = await probeOpen();
  try {
    return await new Promise((ok, bad) => {
      const tx = db.transaction('pics', mode);
      const rq = run(tx.objectStore('pics'));
      let val;
      rq.onsuccess = () => { val = rq.result; };
      tx.oncomplete = () => ok(val);
      tx.onerror = () => bad(tx.error || rq.error);
      tx.onabort = () => bad(tx.error || new Error('abort'));
    });
  } finally { db.close(); }
}

async function probePick(e) {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file) return;
  const gen = P.gen;
  P.zip = null;
  P.src = `Seçilen dosya: ${file.type || 'türü yok'} · ${kb(file.size)}`; // U4: shows whether HEIC arrives as is
  probeSay('Küçültülüyor…');
  try {
    const pic = await shrink(file, QUOTE_MAX);
    const thumb = await shrink(file, THUMB_MAX);
    if (gen !== P.gen) return;
    P.pic = pic; P.thumb = thumb;
    probeSay('');
  } catch {
    if (gen !== P.gen) return;
    P.pic = null; P.thumb = null;
    probeSay('Bu görsel açılamadı');
  }
}

async function probeZip() {
  if (!P.pic) return;
  P.zip = null;
  probeSay('Zip hazırlanıyor…');
  try {
    const jpg = new Uint8Array(await P.pic.blob.arrayBuffer());
    const md = new TextEncoder().encode('![](deneme.jpg)\n');
    P.zip = makeZip([{ name: 'deneme.jpg', data: jpg }, { name: 'deneme.md', data: md }], new Date());
    probeSay(`Zip hazır · ${kb(P.zip.length)}`);
  } catch (err) {
    probeSay('Zip hazırlanamadı: ' + errName(err));
  }
}

function probeDownload() {
  const u = URL.createObjectURL(new Blob([P.zip], { type: 'application/zip' }));
  const a = h('a', { href: u, download: 'notal-deneme.zip' });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(u), 60000);
}

async function probeWrite() {
  if (typeof indexedDB === 'undefined') return probeSay('IndexedDB yok');
  if (!P.pic) return;
  try {
    const { blob, w, h: ht } = P.pic;
    await probeTx('readwrite', (st) => st.put({ id: 'deneme', blob, w, h: ht, created: new Date().toISOString() }));
    probeSay("Yazıldı; uygulamayı kapatıp aç, sonra 'Geri oku'ya bas");
  } catch (err) {
    probeSay('Yazılamadı: ' + errName(err));
  }
}
async function probeRead() {
  if (typeof indexedDB === 'undefined') return probeSay('IndexedDB yok');
  P.read = null;
  try {
    const rec = await probeTx('readonly', (st) => st.get('deneme'));
    if (rec && rec.blob instanceof Blob) { P.read = rec.blob; probeSay(`Okundu · ${kb(rec.blob.size)}`); }
    else probeSay('Kayıt yok');
  } catch (err) {
    probeSay('Okunamadı: ' + errName(err));
  }
}
function probeClear() {
  if (typeof indexedDB === 'undefined') return probeSay('IndexedDB yok');
  P.read = null;
  let rq;
  try { rq = indexedDB.deleteDatabase(PROBE_DB); } catch (err) { return probeSay('Temizlenemedi: ' + errName(err)); }
  rq.onsuccess = () => probeSay('Temizlendi');
  rq.onerror = () => probeSay('Temizlenemedi: ' + errName(rq.error));
  rq.onblocked = () => probeSay('Temizleme bekliyor: başka bir sekme açık');
}
async function probePersisted() {
  try { P.persisted = await navigator.storage.persisted(); } catch { P.persisted = false; }
  if (S.screen === 'deneme') render();
}

function probeView(body, dock) {
  for (const u of P.urls) URL.revokeObjectURL(u); // B6: object URLs are revoked when the screen re-renders
  P.urls = [];
  const input = h('input', { type: 'file', accept: 'image/*', class: 'file', onchange: probePick });
  const line = (label, r) => `${label}${r.srcW}×${r.srcH} → ${r.w}×${r.h} · ${kb(r.blob.size)}`;
  const hasStorage = !!(navigator.storage && typeof navigator.storage.persisted === 'function');
  if (hasStorage && P.persisted === null) { P.persisted = undefined; probePersisted(); }
  const standalone = typeof matchMedia === 'function' && matchMedia('(display-mode: standalone)').matches;
  body.append(
    h('div', { class: 'notice' }, 'Deneme: kayıtlarına dokunmaz.'),
    h('div', { class: 'msg' }, P.msg),
    h('div', { class: 'probe' },
      P.src ? h('div', { class: 'hint' }, P.src) : '',
      P.pic ? h('img', { src: probeUrl(P.pic.blob), alt: '' }) : '',
      P.pic ? h('div', { class: 'hint' }, line('Kaynak ', P.pic)) : '',
      P.thumb ? h('img', { class: 'th', src: probeUrl(P.thumb.blob), alt: '' }) : '',
      P.thumb ? h('div', { class: 'hint' }, line('Küçük resim: kaynak ', P.thumb)) : '',
      P.read ? h('div', { class: 'hint' }, 'Geri okunan görsel:') : '',
      P.read ? h('img', { src: probeUrl(P.read), alt: '' }) : ''),
    h('div', { class: 'set' },
      tap({ class: 'row', onclick: () => input.click() }, 'Fotoğraf seç'), input,
      P.pic ? tap({ class: 'row', onclick: probeZip }, 'Zip hazırla') : '',
      P.pic ? tap({ class: 'row', onclick: probeWrite }, 'Kalıcılık denemesi') : '',
      tap({ class: 'row', onclick: probeRead }, 'Geri oku'),
      tap({ class: 'row', onclick: probeClear }, 'Denemeyi temizle')),
    hasStorage ? h('div', { class: 'set' },
      h('div', { class: 'row' }, 'Kalıcı depolama: ' + (P.persisted === true ? 'açık' : P.persisted === false ? 'kapalı' : '…')),
      tap({ class: 'row', onclick: async () => {
        try { await navigator.storage.persist(); } catch { /* the line above shows the answer */ }
        probePersisted();
      } }, 'Kalıcı depolama iste')) : '',
    h('div', { class: 'hint' }, 'Ana ekran uygulaması: ' + (standalone ? 'evet' : 'hayır')),
    h('div', { class: 'hint' }, navigator.userAgent));
  if (P.zip) {
    let file = null;
    let canShare = false;
    try {
      file = new File([P.zip], 'notal-deneme.zip', { type: 'application/zip' });
      canShare = !!(navigator.canShare && navigator.canShare({ files: [file] }));
    } catch { canShare = false; }
    // B4: each button calls the platform inside its own tap, so the tap's user activation holds.
    if (canShare) dock.append(tap({ class: 'btn', onclick: () => {
      navigator.share({ files: [file] }).catch((err) => {
        if (err && err.name === 'AbortError') return;
        probeSay("Paylaşılamadı; İndir'i dene");
      });
    } }, 'Paylaş'));
    if (typeof URL.createObjectURL === 'function') dock.append(tap({ class: 'btn sec', onclick: probeDownload }, 'İndir'));
  }
  dock.append(tap({ class: 'btn sec', onclick: () => { S.screen = 'ayarlar'; S.msg = ''; render(); } }, 'Geri'));
}

// R31: done books, each with export and reopen; nothing here deletes.
function biten(body, dock) {
  const s = store.snapshot();
  const list = doneBooks(s.quotes, s.books);
  const quotesOf = (k) => s.quotes.filter((q) => bookKey(q) === k);
  body.append(
    h('div', { class: 'msg' }, S.msg),
    ...(list.length ? list.map((b) => h('div', { class: 'card' },
      h('div', { class: 'note' }, b.label + (b.author && b.label === b.title ? ' — ' + b.author : '')),
      h('div', { class: 'meta' }, `${b.count} not · ${niceDate(b.closed)}`),
      h('div', { class: 'row2' },
        tap({ class: 'chip grow', onclick: () => openExport(quotesOf(b.key), 'md') }, 'Dışa aktar'),
        tap({ class: 'chip grow', onclick: () => {
          const r = store.setStatus(b.key, 'reading', today());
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
    S.msg = r.ok
      ? `${r.added} alıntı eklendi` + (r.inDone ? `; ${r.inDone} tanesi biten kitaplarda` : '') + (r.rejected ? `, ${r.rejected} okunamadı` : '')
      : 'Kaydedilemedi: yer yok; dışa aktar';
  }
  render();
}

// ---------- export modal ----------
function openExport(list, fmt = 'md') {
  if (!list.length) { S.msg = 'Dışa aktarılacak alıntı yok'; if (refs.msg) refs.msg.textContent = S.msg; return flash(S.msg); }
  S.modal = { list, fmt, raw: null };
  render();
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
  return h('div', { class: 'modal' },
    h('div', { class: 'top' }, 'Dışa aktar'),
    h('div', { class: 'body' }, h('div', { class: 'chips' }, ...fmtBtns), area),
    h('div', { class: 'dock' }, err, copy, share, tap({ class: 'btn sec', onclick: () => { S.modal = null; render(); } }, 'Kapat')));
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

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('./sw.js').then((r) => r.update()).catch(() => {});
}

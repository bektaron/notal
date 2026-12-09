// UI of the local app (slice 2b). All text is set with textContent; no network, no third-party code.
import { createStore } from './src/store.js';
import { validateInput, parseStore } from './src/format.js';
import { parseTags } from './src/tags.js';
import { searchQuotes, fold } from './src/search.js';
import { toMarkdown, toJson } from './src/export.js';
import { suggest, authorForTitle } from './src/suggest.js';
import { joinLines } from './src/lines.js';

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
const blank = () => ({ quote: '', title: '', author: '', page: '', note: '', tagsText: '', date: today() });

const S = { screen: 'yeni', form: blank(), editId: null, q: '', tag: '', modal: null, msg: '', undo: null, field: 'title' };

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

function allQuotes() {
  return store.snapshot().quotes;
}
function visible() {
  const r = searchQuotes(allQuotes(), S.q, S.tag);
  const list = [...r.quotes].sort((a, b) => (a.date !== b.date ? (a.date < b.date ? 1 : -1) : a.id < b.id ? 1 : -1));
  return { list, similar: r.similar };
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
  const top = h('div', { class: 'top' }, { yeni: S.editId ? 'Alıntıyı düzenle' : 'Yeni alıntı', liste: 'Liste', ayarlar: 'Ayarlar' }[S.screen]);
  const body = h('div', { class: 'body' });
  const dock = h('div', { class: 'dock' });
  if (S.screen === 'yeni') yeni(body, dock);
  else if (S.screen === 'liste') liste(body, dock);
  else ayarlar(body, dock);
  const nav = h('nav', { class: 'nav' }, ...['yeni', 'liste', 'ayarlar'].map((k) =>
    tap({ class: S.screen === k ? 'on' : '', 'data-action': k === 'yeni' ? 'yeni' : null, onclick: () => go(k) }, { yeni: 'Yeni', liste: 'Liste', ayarlar: 'Ayarlar' }[k])));
  root.append(top, body, dock.childNodes.length ? dock : '', nav);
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
      } }, v)));
  };
  tags.addEventListener('input', drawTags);
  for (const [el, fld] of [[title, 'title'], [author, 'author']]) {
    el.addEventListener('focus', () => { S.field = fld; drawSugg(); });
    el.addEventListener('input', () => { S.field = fld; drawSugg(); });
  }
  const undoBtn = tap({ class: 'chip tag', onclick: () => { if (S.undo !== null) { quote.value = S.undo; f.quote = S.undo; S.undo = null; } } }, 'Geri al');
  body.append(
    allQuotes().length === 0 ? h('div', { class: 'notice' }, NOTICE_R14) : '', // R14: first open, empty store
    field('Alıntı', quote),
    h('div', { class: 'hint' }, HINT_R18),
    h('div', { class: 'row2' },
      tap({ class: 'chip grow', onclick: () => { S.undo = quote.value; quote.value = joinLines(quote.value); f.quote = quote.value; } }, 'Satırları birleştir'), undoBtn),
    field('Kitap', title), field('Yazar', author), field('Sayfa', page),
    field('Not', note), field('Etiketler', tags), tagChips, field('Tarih', date),
    S.editId ? tap({ class: 'btn sec', onclick: () => { S.editId = null; S.form = blank(); S.screen = 'liste'; render(); } }, 'Vazgeç') : '',
  );
  drawTags();
  refs.msg = h('div', { class: 'msg' }, S.msg);
  dock.append(refs.msg, sugg, tap({ class: 'btn', 'data-action': 'kaydet', onclick: save }, S.editId ? 'Güncelle' : 'Kaydet'));
}

function save() {
  const f = S.form;
  const res = validateInput({ ...f, tags: parseTags(f.tagsText) });
  if (!res.ok) return setMsg(res.errors.join(' '));
  const r = S.editId ? store.update(S.editId, res.fields) : store.add(res.fields);
  if (!r.ok) return setMsg('Kaydedilemedi: yer yok; dışa aktar');
  const wasEdit = !!S.editId;
  S.editId = null; S.form = blank(); S.undo = null;
  S.msg = r.persisted ? (r.unchanged ? 'Değişiklik yok' : 'Kaydedildi') : 'Bellekte tutuldu; dışa aktar';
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
  const listBox = h('div', { class: 'listbox' });
  const count = h('div', { class: 'hint' });
  const draw = () => {
    const { list, similar } = visible();
    listBox.replaceChildren(...(list.length ? list.map(card) : [h('div', { class: 'notice' }, all.length ? 'Sonuç yok' : NOTICE_R14)]));
    count.textContent = (similar ? 'benzer sonuçlar · ' : '') + `${list.length} alıntı`;
  };
  body.append(
    ...statusLines().map((l) => h('div', { class: 'notice' }, l)),
    h('div', { class: 'chips' }, ...tags.map((t) => tap({ class: 'chip tag' + (S.tag && fold(S.tag) === fold(t) ? ' on' : ''), onclick: () => { S.tag = S.tag && fold(S.tag) === fold(t) ? '' : t; render(); } }, '#' + t))),
    listBox);
  const search = h('input', { class: 'f', type: 'search', placeholder: 'Ara…', 'data-tap': '', 'data-action': 'ara', autocomplete: 'off' });
  search.value = S.q;
  search.addEventListener('input', () => { S.q = search.value; draw(); });
  dock.append(search, count, tap({ class: 'btn sec', 'data-action': 'disa', onclick: () => openExport(visible().list) }, 'Dışa aktar'));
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
      tap({ class: 'row', onclick: () => openExport(allQuotes(), 'md') }, 'Hepsini Markdown olarak dışa aktar'),
      tap({ class: 'row', onclick: () => openExport(allQuotes(), 'json') }, 'Hepsini JSON olarak dışa aktar'),
      (s.status === 'corrupt' || s.status === 'newer') ? tap({ class: 'row', onclick: openRaw }, 'Ham kaydı dışa aktar') : '',
      h('label', { class: 'row', 'data-tap': '' }, 'İçe aktar (JSON)', file)),
    h('div', { class: 'set' }, h('div', { class: 'row' }, `Kayıt sayısı: ${s.quotes.length}`), h('div', { class: 'row' }, 'Kayıt sürümü: 1')));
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

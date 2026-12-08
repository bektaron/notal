// Local store over a storage object (localStorage on the phone, a fake in tests).
// R22 edits, R23 failures, 13.1 versions, 13.5 unreadable elements and a gone edited id.
// Every write first re-reads the store and applies its change to what it read (two tabs).
import { parseStore, makeQuote, serializeStore, isRealDate } from './format.js';
import { makeId } from './ids.js';

export const STORE_KEY = 'kitap-alintilari.v1';

const FIELDS = ['title', 'author', 'page', 'quote', 'note', 'date'];

function sameFields(q, f) {
  return FIELDS.every((k) => q[k] === f[k]) && JSON.stringify(q.tags) === JSON.stringify(f.tags);
}

function isoNow(clock) {
  return clock().toISOString().replace(/\.\d{3}Z$/, 'Z');
}

export function createStore(storage, { clock = () => new Date(), random } = {}) {
  let memory = []; // quotes held only in memory while the store cannot be written

  function read() {
    let text;
    try {
      text = storage.getItem(STORE_KEY);
    } catch {
      return { access: false, p: null, text: null };
    }
    return { access: true, p: parseStore(text), text };
  }

  // status: ok | newer | corrupt | memory (storage unreachable)
  function snapshot() {
    const r = read();
    if (!r.access) return { status: 'memory', quotes: [...memory], skipped: 0, text: null };
    const st = r.p.status;
    if (st !== 'ok') return { status: st, quotes: [...memory], skipped: 0, text: r.text };
    return { status: 'ok', quotes: r.p.quotes, skipped: r.p.skipped, text: r.text };
  }

  // mutate(list) changes `list` in place and returns a result object. Returns { ok, persisted, ...result }.
  function commit(mutate) {
    const r = read();
    if (!r.access || r.p.status !== 'ok') {
      const res = mutate(memory);
      return { ok: true, persisted: false, reason: r.access ? r.p.status : 'memory', ...res };
    }
    const list = [...r.p.all];
    const res = mutate(list);
    try {
      storage.setItem(STORE_KEY, serializeStore(list));
    } catch {
      return { ok: false, persisted: false, reason: 'full' };
    }
    return { ok: true, persisted: true, ...res };
  }

  function idsOf(list) {
    return new Set(list.map((q) => (q && typeof q.id === 'string' ? q.id : '')));
  }

  function add(fields) {
    return commit((list) => {
      const id = makeId({ clock, random }, idsOf(list));
      const quote = makeQuote(fields, id, '');
      list.push(quote);
      return { quote };
    });
  }

  // R22: an edit that changes nothing writes nothing. 13.5: a gone id is saved as a new entry with that id.
  function update(id, fields) {
    const r = read();
    if (r.access && r.p.status === 'ok') {
      const cur = r.p.quotes.find((q) => q.id === id);
      if (cur && sameFields(cur, fields)) return { ok: true, persisted: true, unchanged: true, quote: cur };
    }
    return commit((list) => {
      const i = list.findIndex((q) => q && q.id === id);
      if (i === -1) {
        const quote = makeQuote(fields, id, '');
        list.push(quote);
        return { quote, recreated: true };
      }
      if (sameFields(list[i], fields)) return { quote: list[i], unchanged: true };
      const quote = makeQuote(fields, id, isoNow(clock), list[i]);
      list[i] = quote;
      return { quote };
    });
  }

  // Import: every element is normalised to R1 (key order, strings, real date) before it is stored.
  // Elements that cannot be read, or whose date is not a real date, are counted in `rejected`; ids already
  // present are skipped. Returns { added, rejected }.
  function importQuotes(incoming) {
    return commit((list) => {
      const have = idsOf(list);
      let added = 0;
      let rejected = 0;
      for (const q of incoming) {
        const s = (v) => (typeof v === 'string' ? v : '');
        if (!q || typeof q.id !== 'string' || typeof q.title !== 'string' || !q.title.trim() || !isRealDate(q.date) ||
            !(s(q.quote).trim() || s(q.note).trim()) || !Array.isArray(q.tags)) {
          rejected++;
          continue;
        }
        if (have.has(q.id)) continue;
        const fields = {
          title: s(q.title), author: s(q.author), page: s(q.page), quote: s(q.quote), note: s(q.note),
          tags: q.tags.filter((t) => typeof t === 'string'), date: q.date,
        };
        list.push(makeQuote(fields, q.id, s(q.edited), q));
        have.add(q.id);
        added++;
      }
      return { added, rejected };
    });
  }

  // 13.1: in a newer or corrupt state, export gives the raw stored text plus the memory quotes as an R1 file.
  function rawExport() {
    const s = snapshot();
    return { raw: s.text, memory: serializeStore(memory), status: s.status };
  }

  return { snapshot, add, update, importQuotes, rawExport };
}

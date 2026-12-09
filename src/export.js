// R8 export. `quotes` is already the scope (filtered list or all).
import { groupBooks, compareByDateId, reconcileBooks } from './books.js';
import { serializeStore, isRealDate } from './format.js';

function block(q) {
  const lines = [];
  if (q.quote) for (const l of q.quote.split('\n')) lines.push(l === '' ? '>' : '> ' + l);
  let attr = '— ';
  const title = `*${q.title}*`;
  attr += q.author ? `${q.author}, ${title}` : title;
  if (q.page) attr += `, s. ${q.page}`;
  lines.push(attr);
  if (q.note) {
    const [first, ...rest] = q.note.split('\n');
    lines.push('Not: ' + first, ...rest.map((l) => '  ' + l));
  }
  if (q.tags && q.tags.length) lines.push(q.tags.map((t) => '#' + t).join(' '));
  return lines.join('\n');
}

export function toMarkdown(quotes) {
  const blocks = [];
  for (const book of groupBooks(quotes)) for (const q of book.quotes) blocks.push(block(q));
  return blocks.length ? blocks.join('\n\n') + '\n' : '';
}

// 13.4: the JSON array is date ascending, then id ascending.
// R33: version 2, with the book entries of the quotes in scope (a book without an entry is written as reading).
export function toJson(quotes, books = []) {
  const list = [...quotes].sort(compareByDateId);
  return serializeStore(list, reconcileBooks(list, books, isRealDate));
}

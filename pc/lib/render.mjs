// R51 frontmatter, R52 / G1 blocks, G3 dates, G4 sanitising (docs/design-pc-import.md slice 1). Pure.
import { niceDate } from '../../src/views.js';
import { key } from '../../src/search.js';
import { isRealDate, picIds } from '../../src/format.js';

// G4: \r\n and \r become \n.
export function lf(s) {
  return String(s ?? '').replace(/\r\n?/g, '\n');
}

// G4: a single-line field (title, author, page, tag) has its newlines replaced by a space.
export function oneLine(s) {
  return lf(s).replace(/\n/g, ' ');
}

// G4 (as tightened by the review): `#` before any character other than a space or `#` → `\#`; every bracket
// of a run of two or more `[` or `]` gets a backslash, and so does a `!` right before such a run; `%%` and
// `<!--` get a backslash before their first character.
export function escapeText(s) {
  return s
    .replace(/#(?=[^\s#])/g, '\\#')
    .replace(/!?\[{2,}|\]{2,}/g, (m) => m.replace(/[![\]]/g, '\\$&'))
    .replace(/%%/g, '\\%%')
    .replace(/<!--/g, '\\<!--');
}

// R52: the title line escapes `*`, `_`, `` ` ``, `[`, `]` by a backslash; G4 on top.
export function escapeTitle(s) {
  return escapeText(oneLine(s).trim().replace(/[*_`[\]]/g, '\\$&'));
}

// G4: a line of quote or note text that starts with `^` gets a backslash.
function textLine(s) {
  const e = escapeText(s);
  return e.startsWith('^') ? '\\' + e : e;
}

// R51: key(title) + " / " + key(author).
export function notalValue(title, author) {
  return key(oneLine(title).trim()) + ' / ' + key(oneLine(author).trim());
}

// G3: a date property is bare YYYY-MM-DD, or "" when empty.
export function dateValue(d) {
  return isRealDate(d) ? d : '""';
}

// R51 + G3. book: { title, author, opened, closed, status }; today: 'YYYY-MM-DD'. LF lines, ends with "---".
// ISBN R71: props ([{ name, value }], values already rendered) go last, before the closing `---`, where the
// importer inserts them into an existing note; a `checkOnly` prop is not written.
export function frontmatter(book, today, props = []) {
  const bitis = book.status === 'done' ? book.closed : '';
  const extra = props.filter((p) => !p.checkOnly).map((p) => `${p.name}: ${p.value}`);
  return [
    '---',
    'tip: kart',
    'surum: "1.0"',
    `guncelleme: ${today}`,
    'tags:',
    '  - tip/kart',
    '  - kaynak/uretim-kullanici',
    `notal: ${JSON.stringify(notalValue(book.title, book.author))}`,
    `yazar: ${JSON.stringify(oneLine(book.author).trim())}`,
    `baslangic: ${dateValue(book.opened)}`,
    `bitis: ${dateValue(bitis)}`,
    'aciklama: >',
    "  NotAl'dan aktarılan okuma notları.",
    ...extra,
    '---',
  ].join('\n');
}

// R52: `**<title>** — <author>`, or `**<title>**` when there is no author.
export function titleLine(title, author) {
  const a = oneLine(author).trim();
  return `**${escapeTitle(title)}**` + (a ? ` — ${escapeTitle(a)}` : '');
}

export function embed(vaultPath) {
  return `![[${vaultPath}]]`;
}

// The lines inside the G1 blockquote, without the "> " prefix: quote lines, the "— s. …" line, the note,
// the tags and the picture embeds (pictures: vault paths of the files actually written).
export function blockBody(q, pictures = []) {
  const lines = [];
  const quote = lf(q.quote);
  if (quote) for (const l of quote.split('\n')) lines.push(textLine(l));
  const page = escapeText(oneLine(q.page).trim());
  const date = escapeText(oneLine(niceDate(q.date)).trim());
  const attr = [page ? `s. ${page}` : '', date].filter(Boolean).join(' · ');
  if (attr) lines.push('— ' + attr);
  const note = lf(q.note);
  if (note) {
    const [first, ...rest] = note.split('\n');
    lines.push('Not: ' + textLine(first), ...rest.map((l) => (l === '' ? '' : '  ' + textLine(l))));
  }
  const tags = (Array.isArray(q.tags) ? q.tags : []).map((t) => escapeText(oneLine(t).trim())).filter(Boolean);
  if (tags.length) lines.push('Etiketler: ' + tags.join(', '));
  for (const p of pictures) lines.push(embed(p));
  return lines;
}

// G1: every line inside one blockquote ("> " prefix, ">" for an empty line), one blank line, `^q-<id>`
// alone. LF text without a trailing newline.
export function renderBlock(q, pictures = []) {
  const body = blockBody(q, pictures).map((l) => (l === '' ? '>' : '> ' + l));
  return [...body, '', `^q-${String(q.id).toLowerCase()}`].join('\n');
}

// A new note (R51, R52): frontmatter, title line, the cover line when given, the blocks; each part
// separated by one blank line; LF; ends with one newline.
export function renderNote(book, today, { cover = '', blocks = [], props = [] } = {}) {
  const parts = [frontmatter(book, today, props), titleLine(book.title, book.author)];
  if (cover) parts[1] += '\n\n' + embed(cover);
  return parts[0] + '\n' + parts[1] + '\n\n' + blocks.join('\n\n') + '\n';
}

export { niceDate, picIds };

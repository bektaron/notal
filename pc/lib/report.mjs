// R57 report and G9 sides (docs/design-pc-import.md slice 1). Turkish; written only when there is
// something to report, as outputs/reports/notal-aktarim-<YYYY-MM-DD>.md, then -2, -3… the same day.
import fs from 'node:fs';
import path from 'node:path';
import { niceDate } from '../../src/views.js';
import { escapeTitle, escapeText, oneLine } from './render.mjs';
import { REPORTS_DIR } from './merge.mjs';

// Review fix 5: zip data written into the report is single-line and G4-escaped.
const safe = (s) => escapeText(oneLine(s));

export const isbnFailLine = (n) => `ISBN bilgisi alınamadı: ${n} kitap`;

export function hasReport(run) {
  if (run.status !== 'ok' && run.status !== 'partial') return false;
  return run.ignored.length > 0 || run.skippedQuotes > 0 || run.isbnFailed > 0 ||
    run.books.some((b) => b.skip || b.issues.length || b.changed.length);
}

// A fence longer than any backtick run inside, so a quote can never close it.
function fenced(text) {
  const longest = Math.max(2, ...[...text.matchAll(/`+/g)].map((m) => m[0].length));
  const f = '`'.repeat(longest + 1);
  return `${f}text\n${text}\n${f}`;
}

// The report text (LF). zipName: the zip's file name.
export function renderReport(run, zipName) {
  const out = [
    '---',
    'tip: rapor',
    'surum: "1.0"',
    `guncelleme: ${run.today}`,
    'tags:',
    '  - tip/rapor',
    '  - kaynak/uretim-claude',
    'aciklama: >',
    `  NotAl aktarımının raporu (${zipName.replace(/[\r\n]/g, ' ')}): değişen alıntılar, atlanan`,
    '  kitaplar, yazılmayan görseller ve alınmayan alıntılar.',
    '---',
    '',
    `**NotAl aktarım raporu — ${niceDate(run.today)}**`,
    '',
    `Zip: \`${zipName.replace(/`/g, '')}\``,
  ];
  if (run.ignored.length || run.skippedQuotes) {
    out.push('', '## Zip', '');
    for (const n of run.ignored) out.push(`- Yok sayılan kayıt: ${safe(n)}`);
    if (run.skippedQuotes) out.push(`- Okunamayan alıntı: ${run.skippedQuotes}`);
  }
  // ISBN R73: one line for every failed lookup, not one per book.
  if (run.isbnFailed > 0) out.push('', '## ISBN', '', `- ${isbnFailLine(run.isbnFailed)}`);
  for (const b of run.books) {
    if (!b.skip && !b.issues.length && !b.changed.length) continue;
    out.push('', `## ${escapeTitle(b.title)}${b.author ? ' — ' + escapeTitle(b.author) : ''}`, '');
    if (b.note) out.push(`Dosya: \`${b.note}\``, '');
    // Skip reasons and issues carry zip data (titles, quote and picture ids): one line, G4-escaped.
    if (b.skip) out.push(`- Atlandı: ${safe(b.skip)}`);
    for (const i of b.issues) out.push(`- ${safe(i)}`);
    for (const c of b.changed) {
      // The quote and note texts stay inside a fence, where Obsidian makes no link, tag or embed.
      out.push('', `### Telefonda değişen alıntı \`^q-${safe(c.id)}\``, '', 'Telefonda:', '', fenced(c.phone), '', 'Notta:', '');
      out.push(c.note === null ? 'notta yok' : fenced(c.note));
    }
  }
  return out.join('\n') + '\n';
}

// The report's vault path for that day: notal-aktarim-<day>.md, else -2, -3…
export function reportPath(vault, day) {
  const dir = path.join(vault, REPORTS_DIR);
  for (let n = 1; ; n++) {
    const name = n === 1 ? `notal-aktarim-${day}.md` : `notal-aktarim-${day}-${n}.md`;
    if (!fs.existsSync(path.join(dir, name))) return `${REPORTS_DIR}/${name}`;
  }
}

export function writeReport(vault, rel, text) {
  const file = path.join(vault, ...rel.split('/'));
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text, { flag: 'wx' });
}

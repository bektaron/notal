#!/usr/bin/env node
// NotAl PC importer (docs/design-pc-import.md slice 1): node pc/notal-al.mjs <zip> <vault> [--dry-run]
// Writes the book notes, their pictures and the R57 report under <vault>. It never moves a zip and never
// writes the Order Keeper log (R55 steps 2, 5, 6 belong to the Claude routine).
// Exit code: 0 ok (or the zip was already imported), 1 zip rejected, 2 some books skipped.
// docs/design-isbn.md slice 2: before the import, one BKM request per book with an ISBN whose note has none
// (R68–R70); the `isbn` / `yayinevi` properties (R71); an ISBN failure never changes the exit code (R73).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { runImport } from './lib/merge.mjs';
import { planIsbn } from './lib/isbn.mjs';
import { hasReport, isbnFailLine, renderReport, reportPath, writeReport } from './lib/report.mjs';

const USAGE = 'Kullanım: node pc/notal-al.mjs <zip> <kasa> [--dry-run]';

function summary(o) {
  return 'NOTAL-OZET ' + JSON.stringify(o);
}

// Returns { code, lines }. opts as for runImport (today, rename, wait for tests).
export function main(argv, opts = {}) {
  const args = argv.filter((a) => a !== '--dry-run');
  const dryRun = argv.includes('--dry-run');
  const lines = [];
  if (args.length !== 2 || args.some((a) => a.startsWith('--'))) {
    return { code: 1, lines: [USAGE, summary({ durum: 'reddedildi', neden: 'kullanım' })] };
  }
  const [zipPath, vault] = args;
  if (!fs.existsSync(vault) || !fs.statSync(vault).isDirectory()) {
    return { code: 1, lines: [`Kasa klasörü yok: ${vault}`, summary({ durum: 'reddedildi', neden: 'kasa yok' })] };
  }
  let bytes;
  try {
    bytes = fs.readFileSync(zipPath);
  } catch {
    return { code: 1, lines: [`Zip okunamadı: ${zipPath}`, summary({ durum: 'reddedildi', neden: 'zip okunamadı' })] };
  }
  const zipName = path.basename(zipPath);
  const run = runImport(bytes, vault, { ...opts, dryRun });
  lines.push(`NotAl aktarımı: ${zipName}${dryRun ? ' (deneme: hiçbir şey yazılmadı)' : ''}`);

  if (run.status === 'rejected') {
    lines.push(`Zip reddedildi: ${run.reason}`);
    lines.push(summary({ durum: 'reddedildi', neden: run.reason }));
    return { code: 1, lines };
  }
  if (run.status === 'duplicate') {
    lines.push('Bu zip resources/notal/ içinde zaten var; hiçbir şey yazılmadı.');
    lines.push(summary({ durum: 'zaten-aktarilmis' }));
    return { code: 0, lines };
  }

  const verb = dryRun
    ? { new: 'Yazılacak yeni not', grew: 'Büyüyecek not', updated: 'Özellikleri güncellenecek not' }
    : { new: 'Yeni not', grew: 'Büyüyen not', updated: 'Özellikleri güncellenen not' };
  let quotes = 0;
  let pictures = 0;
  for (const b of run.books) {
    if (b.action === 'skipped') { lines.push(`Atlandı: ${b.label} — ${b.skip}`); continue; }
    if (b.action === 'none') { lines.push(`Yeni bir şey yok: ${b.label}`); continue; }
    quotes += b.added;
    pictures += b.pictures;
    const parts = [`${b.added} alıntı`, `${b.pictures} görsel`];
    if (b.cover) parts.push('kapak');
    parts.push(...b.props); // ISBN R71 / R74: the properties written (or, on a dry run, to be written)
    lines.push(`${verb[b.action]}: ${b.note} — ${parts.join(', ')}`);
  }
  // ISBN R74: a dry run asks nothing; each book that would be asked is named.
  for (const b of run.books) if (b.isbn === 'dry') lines.push(`ISBN sorgusu atlandı (deneme): ${b.label}`);
  // ISBN R73: one line for all failed lookups; never a change of durum or exit code.
  if (run.isbnFailed) lines.push(isbnFailLine(run.isbnFailed));
  let report = null;
  if (hasReport(run)) {
    report = reportPath(vault, run.today);
    if (!dryRun) writeReport(vault, report, renderReport(run, zipName));
    lines.push(`${dryRun ? 'Yazılacak rapor' : 'Rapor'}: ${report}`);
  }
  const skipped = run.books.filter((b) => b.action === 'skipped').length;
  lines.push(summary({
    durum: skipped ? 'kismi' : 'tamam',
    deneme: dryRun,
    yeni_not: run.books.filter((b) => b.action === 'new').length,
    buyuyen_not: run.books.filter((b) => b.action === 'grew').length,
    alinti: quotes,
    gorsel: pictures,
    atlanan_kitap: skipped,
    rapor: report,
    isbn_yazilan: run.books.filter((b) => b.props.length > 0).length, // ISBN R73: notes that got properties
    isbn_alinamayan: run.isbnFailed,
  }));
  return { code: skipped ? 2 : 0, lines };
}

// ISBN R68: the CLI entry. Runs planIsbn (the BKM pre-pass) and hands its map to the synchronous main.
// opts as for main, plus { fetch, isbnWait }: without `fetch` no request is made (the tests pass none or a
// fake); the CLI below passes the real one. A dry run never asks (R74).
export async function mainAsync(argv, opts = {}) {
  const { fetch: fetchFn, isbnWait, ...rest } = opts;
  const args = argv.filter((a) => a !== '--dry-run');
  const dryRun = argv.includes('--dry-run');
  if (args.length !== 2 || args.some((a) => a.startsWith('--'))) return main(argv, rest);
  const [zipPath, vault] = args;
  let bytes;
  try {
    if (!fs.statSync(vault).isDirectory()) return main(argv, rest);
    bytes = fs.readFileSync(zipPath);
  } catch {
    return main(argv, rest);
  }
  const isbnInfo = await planIsbn(bytes, vault, { fetch: fetchFn, dryRun, ...(isbnWait ? { wait: isbnWait } : {}) });
  return main(argv, { ...rest, isbnInfo });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const r = await mainAsync(process.argv.slice(2), { fetch: globalThis.fetch });
  process.stdout.write(r.lines.join('\n') + '\n');
  process.exitCode = r.code;
}

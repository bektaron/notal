#!/usr/bin/env node
// NotAl PC importer (docs/design-pc-import.md slice 1): node pc/notal-al.mjs <zip> <vault> [--dry-run]
// Writes the book notes, their pictures and the R57 report under <vault>. It never moves a zip and never
// writes the Order Keeper log (R55 steps 2, 5, 6 belong to the Claude routine).
// Exit code: 0 ok (or the zip was already imported), 1 zip rejected, 2 some books skipped.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { runImport } from './lib/merge.mjs';
import { hasReport, renderReport, reportPath, writeReport } from './lib/report.mjs';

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
    lines.push(`${verb[b.action]}: ${b.note} — ${parts.join(', ')}`);
  }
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
  }));
  return { code: skipped ? 2 : 0, lines };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const r = main(process.argv.slice(2));
  process.stdout.write(r.lines.join('\n') + '\n');
  process.exitCode = r.code;
}

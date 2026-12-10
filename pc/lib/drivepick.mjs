// docs/design-drive.md R88, slice 3: pick the newest `notal-oto-YYYY-MM-DD.zip` in his Drive folder and copy it
// into the vault's inbox/. Reads the Drive folder only: never writes, moves or deletes there (a move out of a
// sync folder deletes the file from Drive, B5). The zip check stays the importer's (`notal-al.mjs --dry-run`),
// which the skill runs on the Drive file in place before `--copy`.
import fs from 'node:fs';
import path from 'node:path';
import { KEPT_DIR, md5, toPosix } from './merge.mjs';

export const OTO_NAME = /^notal-oto-(\d{4}-\d{2}-\d{2})\.zip$/;
export const STABLE_MS = 60 * 1000; // R88: unchanged for 60 s
export const INBOX_DIR = 'inbox';
const USAGE = 'Kullanım: node kitap-alintilari/pc/notal-drive.mjs <drive klasörü> [--copy]';

// Every regular file in `dir` whose name matches OTO_NAME exactly: { name, date, mtimeMs, size }.
export function listOto(dir) {
  const out = [];
  for (const d of fs.readdirSync(dir, { withFileTypes: true })) {
    const m = OTO_NAME.exec(d.name);
    if (!m || !d.isFile()) continue;
    const s = fs.statSync(path.join(dir, d.name));
    out.push({ name: d.name, date: m[1], mtimeMs: s.mtimeMs, size: s.size });
  }
  return out;
}

// Newest by the date in the name, then by mtime; null for none.
export function pickNewest(files) {
  let best = null;
  for (const f of files) {
    if (!best || f.date > best.date || (f.date === best.date && f.mtimeMs > best.mtimeMs)) best = f;
  }
  return best;
}

// md5 → vault-relative path of every file directly in inbox/ and resources/notal/.
function knownMd5s(vault) {
  const seen = new Map();
  for (const rel of [INBOX_DIR, KEPT_DIR]) {
    let names = [];
    try { names = fs.readdirSync(path.join(vault, rel), { withFileTypes: true }).filter((d) => d.isFile()).map((d) => d.name).sort(); } catch { /* none yet */ }
    for (const n of names) {
      const h = md5(fs.readFileSync(path.join(vault, rel, n)));
      if (!seen.has(h)) seen.set(h, `${rel}/${n}`);
    }
  }
  return seen;
}

// `name`, else `<base>-2.zip`, `-3`… — the first name not taken in inbox/.
function freeName(inbox, name) {
  const base = name.replace(/\.zip$/, '');
  for (let n = 1; n <= 99; n++) {
    const cand = n === 1 ? name : `${base}-${n}.zip`;
    if (!fs.existsSync(path.join(inbox, cand))) return cand;
  }
  return null;
}

const summary = (o) => 'NOTAL-DRIVE ' + JSON.stringify(o);
const removeOwn = (p) => { try { fs.rmSync(p, { force: true }); } catch { /* reported by the caller */ } };

// argv: [<driveFolder>] or [<driveFolder>, '--copy']. opts: { vault (default cwd), now (ms), writeFile }.
// Returns { code, lines }; the last line is the NOTAL-DRIVE summary.
export function runDrive(argv, opts = {}) {
  const vault = opts.vault ?? process.cwd();
  const now = opts.now ?? Date.now();
  const writeFile = opts.writeFile ?? ((p, data) => fs.writeFileSync(p, data, { flag: 'wx' }));
  const copy = argv.includes('--copy');
  const args = argv.filter((a) => a !== '--copy');
  const out = (code, lines, o) => ({ code, lines: [...lines, summary({ deneme: !copy, ...o })] });
  if (args.length !== 1 || args[0].startsWith('--')) {
    return { code: 1, lines: [USAGE, summary({ durum: 'reddedildi', neden: 'kullanım' })] };
  }
  const dir = args[0];
  let files;
  try {
    if (!fs.statSync(dir).isDirectory()) throw new Error('not a folder');
    files = listOto(dir);
  } catch {
    return out(1, [`Drive klasörü yok ya da okunamadı: ${dir}`], { durum: 'klasor-yok', dosya: null, md5: null, hedef: null });
  }
  const pick = pickNewest(files);
  if (!pick) return out(0, [`Drive klasöründe notal-oto-*.zip yok: ${dir}`], { durum: 'yok', dosya: null, md5: null, hedef: null });

  const src = path.join(dir, pick.name);
  const age = now - pick.mtimeMs;
  if (!(age >= STABLE_MS)) {
    const sec = Math.max(0, Math.round(age / 1000));
    return out(0, [`En yeni dosya ${sec} sn önce değişmiş; Drive hâlâ yazıyor olabilir, bir dakika sonra yeniden dene: ${pick.name}`],
      { durum: 'bekle', dosya: pick.name, md5: null, hedef: null });
  }

  const bytes = fs.readFileSync(src);
  const hash = md5(bytes);
  const known = knownMd5s(vault).get(hash);
  if (known) return out(0, [`Bu zip zaten var (${known}); kopyalanmadı: ${pick.name}`], { durum: 'zaten-var', dosya: pick.name, md5: hash, hedef: null });

  const inbox = path.join(vault, INBOX_DIR);
  const target = freeName(inbox, pick.name);
  if (!target) return out(1, [`inbox/ içinde boş ad bulunamadı: ${pick.name}`], { durum: 'kopya-bozuk', dosya: pick.name, md5: hash, hedef: null });
  const hedef = toPosix(path.join(INBOX_DIR, target));
  if (!copy) {
    return out(0, [`Kopyalanacak: ${pick.name} → ${hedef} (deneme: hiçbir şey yazılmadı)`], { durum: 'aday', dosya: pick.name, md5: hash, hedef });
  }

  // Copy: temp file in inbox/, rename to the free name, read back and compare md5.
  fs.mkdirSync(inbox, { recursive: true });
  const tmp = path.join(inbox, `.${target}.${process.pid}.kopya`);
  const final = path.join(inbox, target);
  const broken = (why, ownFinal = false) => {
    removeOwn(tmp);
    if (ownFinal) removeOwn(final); // only a file this run renamed into place
    return out(1, [`Kopya bozuk (${why}); kendi kopyası silindi, Drive'daki dosyaya dokunulmadı: ${pick.name}`],
      { durum: 'kopya-bozuk', dosya: pick.name, md5: hash, hedef: null });
  };
  try {
    writeFile(tmp, bytes);
  } catch (e) {
    return broken(`yazılamadı: ${e.code || e.message}`);
  }
  if (fs.existsSync(final)) { removeOwn(tmp); return out(1, [`Hedef ad bu arada alındı: ${hedef}`], { durum: 'kopya-bozuk', dosya: pick.name, md5: hash, hedef: null }); }
  try {
    fs.renameSync(tmp, final);
  } catch (e) {
    return broken(`ad verilemedi: ${e.code || e.message}`);
  }
  if (md5(fs.readFileSync(final)) !== hash) return broken('md5 farklı', true);
  return out(0, [`Kopyalandı: ${pick.name} → ${hedef}; md5 eşit. Drive'daki dosya yerinde kaldı.`], { durum: 'kopyalandi', dosya: pick.name, md5: hash, hedef });
}

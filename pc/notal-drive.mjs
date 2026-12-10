#!/usr/bin/env node
// NotAl Drive picker (docs/design-drive.md R88, slice 3), run from the vault root:
//   node kitap-alintilari/pc/notal-drive.mjs <driveFolder> [--copy]
// Without --copy it prints the plan only. With --copy it copies the newest stable notal-oto-*.zip into inbox/
// (never moves, never deletes, never writes in the Drive folder). Logic: lib/drivepick.mjs.
// Exit code: 0 yok · bekle · zaten-var · aday · kopyalandi; 1 klasor-yok · kopya-bozuk · usage.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { runDrive } from './lib/drivepick.mjs';

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const r = runDrive(process.argv.slice(2));
  process.stdout.write(r.lines.join('\n') + '\n');
  process.exitCode = r.code;
}

# NotAl (kitap-alintilari)

Book-quote app (job A-local): local logic and a PWA; network only on Bul: openlibrary.org, ISBN only; Drive yedeği: his own Apps Script address, the full zip (`docs/design-isbn.md` R61, R67; `docs/design-drive.md` R87). Design page: job O181, `tasarim.md` (v6 with the section 13 amendments).

## Setup (once per clone)

1. `git config core.hooksPath scripts/hooks`
2. Make the term list (one term per line, outside this repository) and run `git config kitap.termlist <path to that file>`. Without it the hooks and the privacy test FAIL.
3. `git config user.name local` and `git config user.email <the fixed local address>` (the hooks accept only that author; see `AUTHOR` in `scripts/privacy-scan.mjs`).

## Run and test

- Test: `node --test`
- Serve (from slice 2 on): `node scripts/serve.mjs` then open `http://localhost:8080`

## Layout

`src/` pure logic (ids, format, search, tags, books, export, suggest) · `scripts/` serve and privacy scan · `scripts/hooks/` git hooks · `test/` Node tests with invented data.

`pc/notal-drive.mjs <driveFolder> [--copy]`, run from the vault root: copies the newest stable `notal-oto-*.zip` from the Drive folder into `inbox/`, never moving or deleting there (`docs/design-drive.md` R88).

# kitap-alintilari

Book-quote app (job A-local): local logic and a PWA, no network. Design page: job O181, `tasarim.md` (v6 with the section 13 amendments).

## Setup (once per clone)

1. `git config core.hooksPath scripts/hooks`
2. Make the term list (one term per line, outside this repository) and run `git config kitap.termlist <path to that file>`. Without it the hooks and the privacy test FAIL.
3. `git config kitap.identity "<author name> <author address>"` and set `user.name` / `user.email` to the same pair. The hooks refuse a commit by any other author.

## Run and test

- Test: `node --test`
- Serve (from slice 2 on): `node scripts/serve.mjs` then open `http://localhost:8080`

## Layout

`src/` pure logic (ids, format, search, tags, books, export, suggest) · `scripts/` serve and privacy scan · `scripts/hooks/` git hooks · `test/` Node tests with invented data.

# Design page — NotAl PC side: the zip becomes Felsefem notes (v2)

> **Türkçe özet.** Telefondan gelen NotAl zip'i, PC'de Felsefem'in içinde her kitap için tek bir Obsidian notu olur: `outputs/notlar/kitaplar/<kitap>.md`. Notun içinde kapak, alıntılar, sayfa, tarih, notların ve görseller var. Görseller notun yanındaki klasörde durur ve Obsidian'ın kendi bağlantı biçimiyle gömülür.
> Sen "notal al" dersin. Claude İndirilenler'deki `notal-*.zip` dosyalarını alır, notları yazar ve zip'in aslını `resources/notal/` klasörüne kaldırır.
> İkinci aktarma yalnız yeni alıntıları notun sonuna ekler. Senin Obsidian'da yazdığın ya da sildiğin hiçbir şey ezilmez, geri de gelmez. Telefonda sonradan değişen bir alıntı nota yazılmaz; raporda iki hâli yan yana gösterilir.

Owner's words (FEL-11, 2026-12-09): *"Kitap kapandıktan sonra o kitaba ait notların görünmesine gerek yok, PC de yaşarlar"* · next work, asked in chat: *"PC tarafı (Önerilen)"* · *"obsidian için hazırlayacağız değil mi?"* · properties, asked in chat: *"Dördü de olsun (Önerilen)"* · Downloads, asked in chat: *"Evet, notal-*.zip'leri al (Önerilen)"*.

Path: full (code-procedure §1.7: writes into his vault). Estimate: about 5 hours, 3 slices.
Base commits: `kitap-alintilari` `main` after pictures slice 4 (shell 8); `felsefem` repository `07b7f10` (local git, separate from `kitap-alintilari`).
Files read (§4.1): `src/zip.js`, `src/zipexport.js` (`scopeBooks`, `uniqueSlugs` use), `src/export.js`, `src/slug.js`, `src/books.js`, `src/format.js`, `src/ids.js`, `src/views.js`, `docs/design-pictures.md` (R41–R43, B13); Felsefem `CLAUDE.md`, `system/taxonomy.md`, `outputs/duzen-gunlugu.md`, `outputs/notlar/varolus-hiyerarsisi.md`, `.claude/skills/`; `shared-references/protocol.md` §0, §1a–§1d, §10; `makine.md` §1; root page `system/jobs/O181-kitap-alintilari/tasarim.md` (R1, Job B).
Job B on the root page is "translation, grouping, linking by Felsefem's own Claude". This page builds the import only; the rest is Job C.

v2 answers the first audit (§11) in place; its findings are cited as F1–F16.

## 1. Goal

On his word "notal al", each NotAl zip becomes one Felsefem note per book with its pictures beside it. He opens Obsidian and sees `outputs/notlar/kitaplar/anlam-haritalari.md`: the cover, then each quote with page, date, note, phone tags and pictures.

## 2. Not in scope

- Translation, topic grouping, links between notes, `#konu/` tags (Job C).
- Any watcher; nothing runs without his word.
- Writing back to the phone.
- Changing or deleting a quote block already in a note; rebuilding a deleted note.
- A note per quote; a book index page.

## 3. Data, with measured source

Measured 2026-12-09:

- D1. Zip contents (R41, `src/zipexport.js`): `notal.md`, `notal.json`, `gorseller/<id>.jpg`, `kapak/<zip-slug>.jpg`; stored, UTF-8 names. His real file `notal-anlam-haritalari-2026-12-09.zip`, read with Python `zipfile`: CRC good, entries `notal.md`, `notal.json`, `kapak/anlam-haritalari.jpg`; JSON version 2; one quote, id `20261209T093305Z-vvyw`, page `115`, date `2026-12-09`, quote and note present, no tags, no pictures; one book, status reading, opened `2026-12-09`.
- D2. The cover's file name is the zip's scope-unique slug: `scopeBooks` and `uniqueSlugs` in `src/zipexport.js` / `src/slug.js` over the books of the scope in R8 order. `notal.json` does not carry it; the importer recomputes it with the same two functions (F6).
- D3. Quote id format made by `src/ids.js`: `YYYYMMDDTHHMMSSZ-` + 4 of `0-9a-z`. `validElement` (`src/format.js`) checks only that `id` is a string, so an imported id may be anything (F7).
- D4. Felsefem: reading notes in `outputs/notlar/` (K-005); outside sources in `resources/`, untouched; entry only by `inbox/` (protocol §0 rule 7, §1b, §1c); both empty today. Folder names: English by §0 rule 10; `notlar/` is grandfathered, and `kitaplar/` follows its sibling's language as a sub-folder of a grandfathered folder (F16).
- D5. Frontmatter (§10a): `tip`, `surum`, `guncelleme`, `tags`, `aciklama`; tags `#tip/`, `#kaynak/`, Felsefem `#konu/` closed (`taxonomy.md` §2). No status field or tag (§10b). A new property needs his approval and a taxonomy line (§10c, F1). His approval for `notal`, `yazar`, `baslangic`, `bitis` is recorded above.
- D6. Order Keeper log format `tarih · eski yol → yeni yol · gerekçe`, append-only (`outputs/duzen-gunlugu.md`).
- D7. Node v24.14.0; `node:zlib` `inflateRawSync`; no YAML parser and none will be added (F12).
- D8. Downloads `C:\Users\user\Downloads` (`makine.md` §1). §1b lets a project take only the file it produced; his word above is the departure for `notal-*.zip` (R55, F2).
- D9. Felsefem has no Routine Board table in a file of its own and only the skills `s1`, `s3` (`.claude/skills/`); a new routine needs a skill to be found in a new session (F13).
- D10. One note per book is his own shape: his words name "o kitaba ait notlar" (§4.8 measurement from his words; replaces A1 of v1, F-A1).
- D11. Obsidian resolves a wikilink embed `![[<vault path>]]` whatever the "use Markdown links" setting is (the vault is `obsidian: acik`, wikilinks are live, `CLAUDE.md` §2). Replaces U1 of v1 (F-U1): R52 uses full-path wikilink embeds, so no probe is needed.

No unknown or assumed fact remains.

## 4. Rules

**R50 One note per book.** A book is found by scanning every `.md` under `outputs/notlar/kitaplar/` (any depth) for a frontmatter line `notal: "<value>"` equal to the book's R51 value (F4). Found → that note, wherever he moved it inside `kitaplar/`. Not found and none of the book's quote ids is in a kept zip (R56) → a new note `outputs/notlar/kitaplar/<slug>.md`, slug by R43 of the title, with `-2`, `-3` when the file or folder exists. Not found but some ids are in a kept zip → the note was deleted or moved out: nothing is written for that book, the report says "Not bulunamadı: <Başlık>" (F4). A slug equal to a Windows device name (`con`, `prn`, `aux`, `nul`, `com1`–`com9`, `lpt1`–`lpt9`) gets `-kitap` (F10).
Example: "Anlam Haritaları — Jordan B. Peterson" → `outputs/notlar/kitaplar/anlam-haritalari.md`, pictures in `outputs/notlar/kitaplar/anlam-haritalari/`; a book titled "Con" → `con-kitap.md`.

**R51 Frontmatter, written once at creation.**
```
---
tip: kart
surum: "1.0"
guncelleme: 2026-12-09
tags:
  - tip/kart
  - kaynak/uretim-kullanici
notal: "anlam haritalari / jordan b. peterson"
yazar: "Jordan B. Peterson"
baslangic: "2026-12-09"
bitis: ""
aciklama: >
  NotAl'dan aktarılan okuma notları.
---
```
Every string value is written as a JSON string (`JSON.stringify`), which is valid YAML double-quoted, so `:`, `#` and `"` in a name are safe (F8). `notal` = `key(title) + " / " + key(author)`; two books whose rendered values are equal are treated as one book (a title containing " / " can collide; accepted, reported never) (F8). `baslangic` and `bitis` are dates, open values, properties under §10 ("open values (date…) are properties"); they are not a status field: no value labels a state, and Job C may read them (F1). Slice 1 adds four rows to `taxonomy.md` §3 with his approval cited.

**R52 Body.** At creation: the line `**<title>** — <author>` with `*`, `_`, `` ` ``, `[`, `]` escaped by a backslash (F8); then, if the zip has the cover, `![[outputs/notlar/kitaplar/<slug>/kapak.jpg]]`; then the quote blocks. A block, in date then id order (R8), blocks separated by one blank line:
```
> <quote line>            (each line, "> " prefix; empty line ">")
— s. <page> · <9 Aralık 2026>
Not: <first note line>
  <further note lines, two spaces>
Etiketler: <tag>, <tag>
![[outputs/notlar/kitaplar/<slug>/<picture file>]]
^q-<id lowercased>
```
A line without a value is left out (`— 9 Aralık 2026` without a page; no `>` lines without quote text). A picture whose file was not written (missing, not a JPEG) has no line and is reported (F9). Example from his data:
```
> <his quote text>
— s. 115 · 9 Aralık 2026
Not: <his note>
^q-20261209t093305z-vvyw
```

**R53 Phone tags.** `Etiketler: a, b` as text in their saved case; never `#` tags; the `#konu/` axis stays closed.

**R54 Second import (two writers: the importer and him).**
- A quote is **new** when its id is in no line `^q-<id lowercased>` that starts at column 0 of the note, and in no kept zip (R56). New quotes are appended at the end of the note, after one blank line; nothing above them changes.
- A quote that is not new is never rewritten. If its `edited` is later than in the newest kept zip holding it, the report shows "Telefonda:" and "Notta:" (F-R57). Its pictures are not written (F11).
- An id that was imported under another book key (the book was renamed on the phone) is not new; the report says "Kitap adı telefonda değişmiş: <eski> → <yeni>" (F5).
- Frontmatter edits are line-level: only the lines `bitis:`, `baslangic:` and `guncelleme:` inside the first `---` block may be replaced, each only when its value is `""` (`guncelleme` always moves to the import day when a block was appended); every other byte is kept (F12). A different non-empty `bitis` or `baslangic` is kept and reported (F11).
- Pictures: written only for new quotes, as `<id lowercased>.jpg`; the cover only when the note has no `kapak.jpg` file yet, then reported if the note has no cover line (the body above new quotes is his). An existing file with other bytes: the new one is `<name>-2.jpg` (then `-3`), the block links the name actually written, reported.
- Newlines: the note's own newline (CRLF if its first line ends with CRLF, else LF); a BOM is kept (F12). Import day: the PC's local date (§6.6.9).
- Write: read the note again, build the new text, write it to `outputs/notlar/kitaplar/.notal-<slug>.tmp` (a dot file, which Obsidian does not index), rename over the note; 3 tries, then "Not yazılamadı: <yol>; Obsidian'da açık olabilir" and that book is skipped (F12).
Example: a later zip of "Anlam Haritaları" with the old quote and 2 new ones → 2 blocks appended; the old block and his lines untouched.

**R55 Word and flow.** On "notal al" the Felsefem Claude:
1. lists `C:\Users\user\Downloads\notal-*.zip`; a file whose md5 equals a zip already in `inbox/` or `resources/notal/` is skipped (F2, F14); nothing else in Downloads is touched (D8, his word);
2. moves each into `inbox/` (`mv -n`, md5 equal before and after; name taken → `-2`);
3. runs `node kitap-alintilari/pc/notal-al.mjs <zip> <vault> --dry-run` and reads the plan;
4. runs it for real;
5. if every book of the zip was written or had nothing new, moves the zip to `resources/notal/` (`mv -n`, md5); if any book was skipped (unparsable note, locked note, note not found), the zip stays in `inbox/` and is named in the reply (F3); a rerun processes it again and writes only what is still new;
6. logs every move in `outputs/duzen-gunlugu.md` (D6);
7. tells him in Turkish which notes were made or grew, counts of quotes and pictures, the report path.

**R56 Kept zips are the ledger.** `resources/notal/` holds every fully imported zip, untouched. Their ids (with their book keys) decide R54. A zip still in `inbox/` is not a kept zip (F3).

**R57 Report.** Only when there is something to report: `outputs/reports/notal-aktarim-<YYYY-MM-DD>.md` (`tip: rapor`, Turkish), one section per book: changed quotes (both versions with block id), renamed book, skipped book and why, kept `bitis`/`baslangic`, renamed or missing pictures, a cover without a line, rejected ids. A second report that day gets `-2`.

**R58 Zip checks (F7, F9).** Before writing anything:
- entries are method 0 or 8; inflated bytes are counted while inflating and the import stops above 120 MB in total;
- no entry name is absolute, contains `..` or a backslash; duplicate names reject the zip; directory entries and names other than `notal.md`, `notal.json`, `gorseller/*`, `kapak/*` are ignored and reported;
- `notal.json` parses with `parseStore` status ok, version 1 or 2;
- a quote id must match `^\d{8}T\d{6}Z-[0-9a-z]{4}$`; one that does not is skipped and reported; a duplicate id in one zip: the first wins, the rest reported;
- a picture file must start with the JPEG bytes `FF D8 FF`, else it is treated as missing (R52).
A rejected zip stays in `inbox/` with the reason given.

## 5. Storage

- Writes: notes and picture folders under `outputs/notlar/kitaplar/`; `outputs/reports/notal-aktarim-*.md`; moves into `inbox/` and `resources/notal/`; appends to `outputs/duzen-gunlugu.md`; four rows in `system/taxonomy.md` §3 (slice 1); the skill of slice 3.
- Other writer: him in Obsidian (R54). Nothing else.
- Missing folders are created. A note whose first block is not a `---` frontmatter is skipped and reported.
- Vault root is a parameter; tests use temporary folders (§6.2.7).

## 6. Failure behaviour

No network. Rejected zip (R58), locked or unparsable note (R54, §5), missing note (R50): reported in Turkish, zip stays in `inbox/`. Per book, pictures are written before the note; a stop leaves at most picture files the rerun finds present. Each note is written whole or not at all.

## 7. Test plan

Node tests, temporary folders, invented books (titles and authors with İ, ı, ğ, ş, `:`, `#`, `"`, `*`):
- unzip: our own zip, a method-8 zip, `../x`, backslash, absolute name, duplicate name, unknown entry, directory entry, inflated size exactly 120 MB and one byte over, version 3, corrupt JSON.
- ids: valid, invalid (`İ`, space, `^`), duplicate in one zip; a quote text line `^q-…` and a note line `^q-…` (indented) are not taken as block ids.
- R50: new note, `-2` by file and by folder, reserved name `con`, note moved into a sub-folder still found, note deleted after import → "Not bulunamadı", İ/ı case in `notal` comparison.
- R51/R52 exact text: full quote, picture-only quote, multi-line quote and note, no page, two pictures, missing picture, non-JPEG picture, cover, escaped title.
- R54: second run appends only new ids; deleted block not re-added; changed quote reported; renamed book reported; `bitis` filled only from `""`; other `bitis` kept and reported; his own lines kept byte for byte; CRLF note gets CRLF blocks; BOM kept; nothing new → no write, no report; rename failure leaves the old note intact.
- R55/R56: a skipped book keeps the zip out of the ledger and a rerun completes it; the same zip twice (md5) skipped; three kept zips with overlapping ids.
- R43 boundaries: 40-character slug cut; 64-character id is invalid by R58.
- R57 content and `-2` name.

## 8. Slices

1. **Importer core.** `kitap-alintilari`: `pc/notal-al.mjs` (CLI `node pc/notal-al.mjs <zip> <vault> [--dry-run]`), `pc/lib/*.mjs` (unzip, checks, render, merge), reusing `src/format.js`, `src/books.js`, `src/slug.js`, `src/zipexport.js`, `src/views.js`; tests `test/pc-*.test.js`. `felsefem`: four rows in `system/taxonomy.md` §3 citing his approval, its own commit. Old way: nothing imports today. Rollback: `git revert` in each repository (two repositories, two reverts, F13).
2. **First real import.** R55 on `notal-anlam-haritalari-2026-12-09.zip`. He opens the note in Obsidian. Old way: the phone keeps everything; the note is a copy. Rollback: the new note and folder move to `outputs/archive/notal-geri-<date>/`, the zip moves back to Downloads, each move logged as its own row (the log is append-only, F13).
3. **The routine.** `felsefem/.claude/skills/notal-al/SKILL.md` holding R55 as steps, and one pointer line in `system/memory.md` §3 (F13). Until it exists, the word works only in this session; a new session reads this page through that pointer. Rollback: remove both by `git revert` in `felsefem`.

## 9. Rollback

As in each slice. Before slice 2: md5 of `outputs/duzen-gunlugu.md` and `system/taxonomy.md` recorded in the session log. The zips are never changed (R56).

## 10. Objections (lead's)

1. **A note is a copy.** A phone edit after import is reported, not written, because the note may hold his edits. Changes R54, R57. Adopted.
2. **Phone tags are not Obsidian tags.** The `#konu/` vocabulary is closed. Changes R53. Adopted.
3. **A deleted note or block stays gone.** The kept zips remember what was imported; the report names a missing note so he can put it back. Changes R50 ("Not bulunamadı") and R54. Adopted.

## 10b. Next items (after this job)

- **ISBN lookup** (FEL-11, 2026-12-09). His question: *"ISBN den kitap bilgilerini alabilioy rmusun? mesela 978-605-375-993-5"*; measured by hand the same day: Open Library returned "Biz", İthaki Yayınları, 2019, 248 pages, author in Cyrillic; Google Books refused (HTTP 429). Lead's objections: the phone would send data off the machine for the first time (the ISBN only; his word is needed); coverage of Turkish editions is unknown. First step: 3–5 of his ISBNs tried by hand to measure the hit rate, then a design page. His word on the order: *"Evet, sıraya al"*.
  - **Hit-rate measurement (2026-12-10).** Four of his ISBNs; ground truth from the D&R product pages (barcode equals the ISBN on each).

    | ISBN | D&R (truth) | Open Library `isbn/<n>.json` | Google Books |
    |---|---|---|---|
    | 9786254104107 | Anlam Haritaları: İnancın Mimarisi · Jordan B. Peterson · Pegasus · 824 p · 2024 | 404 | 429 |
    | 9786254491849 | Gödel Kanıtlaması · Ernest Nagel · Alfa · 136 p · 2020 | title "Gödel Kanitlamasi" (ı lost) · Alfa · 136 p · author only as key · cover | 429 |
    | 9786051711706 | Ben Bir Garip Döngüyüm · Douglas Hofstadter · Alfa · 2015 | title correct · Alfa · 510 p · translator İlkay A. Demir · author only as key · cover | 429 |
    | 9786254495625 | Gödel Escher Bach · Douglas R. Hofstadter · Alfa · 896 p · 2023 | 404 | 429 |

    Result: Open Library 2 of 4 (3 of 5 counting "Biz"), recent Turkish editions missing; the author name needs a second request (`/authors/<key>.json`); Turkish letters may be stripped. Google Books answered HTTP 429 to every request, from the agent and from this machine with curl: unusable without an API key. `search.json?isbn=` returns the English work, not the Turkish edition, so it is not a source for title or publisher. D&R had all four but is a shop page, not an API.
  - **Shop sources (2026-12-10, his word: *"başka kaynaklara bak, bkm kitap, idefix, amazon vs"*).** Same four ISBNs, curl from this machine with `Origin: https://bektaron.github.io`.

    | Source | Hits | Data quality | Phone can read it (CORS) |
    |---|---|---|---|
    | BKM Kitap `arama?q=<isbn>` | 4/4 | structured `"name"` fields: title, publisher, author, all with Turkish letters | no header → no |
    | D&R `search?q=<isbn>` | 4/4 | redirects to the product page; barcode matches | no |
    | Amazon.com.tr `s?k=<isbn>` | 2/4 (one HTTP 503) | search page | no |
    | idefix | 0/4 | page is rendered by script; the raw HTML holds no result | no |
    | Kitapyurdu | 0/4 | "ürün bulunamadı" | no |
    | Open Library | 2/4 | see above | yes (`*`) |
    | Google Books | — (429) | — | yes (own origin) |

    Consequence: the phone, a page on github.io, can read only Open Library and Google Books. Shops send no CORS header, so a browser blocks the answer. A shop lookup is possible on the PC (no CORS there) or through a proxy server (new infrastructure outside the machine).

## 11. Audit results

- First read (sonnet, 2026-12-09): **fail**, 16 findings plus the A1 and U1 lines. All are answered above, cited F1–F16, F-A1, F-U1. Objections 3 to 5 of v1 were marked as changing nothing; v1's 3 is now the recorded answer "Evet, notal-*.zip'leri al", v1's 4 is merged into objection 3 above, v1's 5 is gone with A1.
- Second read (sonnet, 2026-12-09): **pass with changes**, 15 findings; 2–6 must be fixed before slice 1, 1, 7, 8, 9 need a decision line, 10–15 nits. Answered in §12, cited G1–G15. No new rule, slice or datum beyond what the findings ask.

## 12. Amendments after the second read (binding, each also a test)

- **G1 Two assumptions, tested in slice 2.** A1 assumed: Obsidian resolves `![[<full vault path>]]` with his settings (`.obsidian/app.json` sets no link option, so the default holds; not measured). A2 assumed: a block id placed as Obsidian documents for quotes resolves. Decided block shape (replaces R52's layout, same lines): **every line of a block is inside one blockquote** (`> ` prefix on the quote lines, the `— s. …` line, `Not:` lines, `Etiketler:` and picture lines; `>` for an empty line), then one blank line, then `^q-<id>` alone, then the blank separator. His opening the note in slice 2 is the test of A1 and A2; if either fails, only the link or id form changes, under a page diff read (§5.12), before slice 3. No data depends on the form.
- **G2 R50 matcher.** The `notal` line matches with the value double-quoted, single-quoted or bare, compared after trimming. Test: Obsidian-style rewrites of each form.
- **G3 R54 frontmatter.** A value counts as empty when it is `""`, `''` or nothing after the colon. `baslangic` comes from the book's `opened`, `bitis` from its `closed`; a note created for a done book is written with `bitis` set. `guncelleme` is replaced with the import day whenever a block was appended, whatever its value; `baslangic` and `bitis` are replaced only when empty. `guncelleme`, `baslangic` and `bitis` are all written as bare `YYYY-MM-DD` (or `""` when empty), so Obsidian reads them as dates (G13).
- **G4 Sanitising.** Before rendering: `\r\n` and `\r` become `\n`; single-line fields (title, author, page, tags) have newlines replaced by a space; in every rendered text `#` before a letter becomes `\#`, and `[[`, `]]`, `![[`, `%%` get a backslash before their first character; a line of quote or note text that starts with `^` gets a backslash. Example: note `bkz. [[Kant]] #ahlak` → `bkz. \[[Kant\]] \#ahlak`. Tests for each.
- **G5 Picture ids.** A picture id from `pics` must match `^[0-9A-Za-z_-]{1,64}$` (the app's `SAFE_ID`), else missing and reported. Picture files are written as `<picture id>.jpg` **without lowercasing**; two ids that differ only in case within one book: the second is reported as missing. Block ids use the lowercased quote id (R58 regex), a separate rule. The test line "64-character id invalid by R58" reads: a 64-character picture id is valid, a 65-character one is not; a quote id longer than its regex is invalid.
- **G6 Picture folder.** For an existing note the folder is the one its existing embeds point to (first `![[…/kapak.jpg]]` or picture embed); with none, `<note's folder>/<note's file name without .md>/`. The temp file is `.notal-<note file name>.tmp` in the note's own folder.
- **G7 Route.** This work is done by Felsefem's own Claude (session FEL-11, opened in Felsefem with `s1`); `kitap-alintilari` is inside Felsefem by his word *"Felsefem içine yaz"*. No cross-project write. Commits in `felsefem` add paths by name only, because `system/memory.md` and other files carry this session's own uncommitted opening edits.
- **G8 Downloads word.** His answer is standing for `notal-*.zip` under "notal al". Slice 1 records it as a row in Felsefem `system/decisions.md` (next K number) quoting his words; the skill of slice 3 points to that row. R55 step 1 also runs the R58 checks on the file read in place in Downloads; a file that fails is not moved and is named in the reply.
- **G9 Report sides.** "Telefonda:" is the quote from the new zip; "Notta:" is the block as it now stands in the note (found by its `^q-` id), or "notta yok" when he deleted it.
- **G10 Accepted risk.** If he removes a zip from `resources/notal/`, blocks he deleted that only that zip remembered can come back at a later import. Accepted: the ledger has no other home without a `system/data/` file, which needs his approval for no gain he asked for.
- **G11** A cover missing from the zip or not a JPEG is reported like a picture.
- **G12** `pc/` is not listed in `shell.json` or `sw.js` and is never served by the app; Pages publishes the repository files, so `pc/` is readable there like the rest of the public code and holds no data. The repository's own `.md` files are visible in Obsidian as they are today.
- **G14** Slice 2 rollback moves the note with any edits he made; nothing is deleted.
- **G16 (slice 1 writer, lead's decisions).** Blank lines separate title, cover and first block. `![[` is rendered `\!\[[`; an empty note line in a block is a bare `>`. A book with no cover entry is not reported; a non-JPEG cover is. An unreadable kept zip rejects the run (exit 1); only `*.zip` directly in `resources/notal/` are kept zips. Two notes with one `notal` value: the book is skipped and reported. The note's `notal` value is compared after `key()`. `baslangic`/`bitis` are filled from empty even when no block is added (then `guncelleme` stays); a missing line is reported, not added. "Changed on the phone" compares `edited` (else the id's time) with the newest kept copy. Rejected: bad CRC or size, zip64, multi-part, non-UTF-8 names, `..` anywhere in a name. A note that is not UTF-8 is skipped. No report on a dry run or a rejected zip. A zip whose md5 equals a kept zip writes nothing and exits 0. A renamed book is skipped and reported (its note is found by the old `notal`); the reply tells him to change the note's `notal` line to the new key, or to say that the old note stays as it is; until one of the two, the zip stays in `inbox/` (R55 step 5). The same holds for "Not bulunamadı". Accepted risk: a note whose frontmatter he breaks is no longer found, so a zip that was never kept would make a second note `-2`; the reply names it.
- **Slice 2 result (2026-12-09).** His zip imported into the vault: 1 quote, cover; a second run said "zaten-aktarilmis" and left the note byte-identical. He opened the note in Obsidian: *"ikisi de çalışıyor"* — the cover embed shows (A1) and `![[anlam-haritalari#^q-20261209t093305z-vvyw]]` embeds the quote (A2). No form changes.
- **G15** R58 also rejects a zip with an encrypted entry (flag bit 0) or more than 5000 entries; a data descriptor (flag bit 3) is accepted when the central directory carries the sizes.

# Design page — ISBN: book data from the ISBN, phone and PC (v2)

> **Türkçe özet.** Telefonda Kitap ve Yazar'ın altında bir ISBN alanı ve "Bul" düğmesi olur. Basınca uygulama Open Library'ye sorar. Bulursa boş alanları doldurur, dolu olanları ezmez, bulduğunu "Kullan: …" olarak önerir. Bulamazsa elle girersin. Hiçbir şey kendiliğinden sorulmaz. ISBN alanı her zaman ekrandaki kitaba aittir: başka kitaba geçince o kitabın ISBN'i gelir, yoksa boşalır. Alanı boşaltıp kaydedersen ISBN silinir. ISBN kitapla birlikte saklanır ve zip'e girer.
> PC'de "notal al", ISBN'i olan ama notunda henüz ISBN bulunmayan her kitap için bir kez BKM Kitap'a sorar. Nota `isbn` ve `yayinevi` özelliklerini ekler, senin yazdığını ezmez. Başlık ya da yazar BKM'dekinden farklıysa raporda yan yana gösterir, notu değiştirmez. İnternet yoksa aktarma yine tamamlanır, yalnız özet "ISBN bilgisi alınamadı" der.
> Senden istenen iki söz: ISBN'in dışarı (Open Library, BKM) gitmesi ve iki yeni özellik (`isbn`, `yayinevi`).

Owner's words (FEL-11): *"ISBN den kitap bilgilerini alabilioy rmusun? mesela 978-605-375-993-5"* (2026-12-09) · *"Evet, sıraya al"* · *"ISBN'e geç"* · *"başka kaynaklara bak, bkm kitap, idefix, amazon vs"* · *"Tamam, ikili yolla tasarım sayfasını yaz"* (2026-12-10) · asked for both words (data to Open Library and BKM; properties `isbn`, `yayinevi`): *"İkisine de onay"* (2026-12-10).

Path: full (code-procedure §1.7: data leaves the machine; writes into his vault). Estimate: about 6 hours, 3 slices.
Base commits: `kitap-alintilari` `main` `664354f` (shell 8); `felsefem` `ffbf838`.
Files read (§4.1): `src/store.js`, `src/books.js`, `src/format.js`, `src/export.js`, `src/zipexport.js`, `src/suggest.js`, `app.js`, `sw.js`, `pc/notal-al.mjs`, `pc/lib/merge.mjs`, `pc/lib/render.mjs`, `pc/lib/report.mjs`, `docs/design-pc-import.md` §10b (the measurements).
v2 answers the audit (§8) in place; its findings are cited as A1–A16.

## 1. Goal

He starts a new book on the phone by typing its ISBN and tapping one button; title and author are filled when Open Library knows the book. On the PC, each imported book with an ISBN gets its ISBN and publisher written once into the note's properties, from BKM Kitap.

## 2. Not in scope

- Barcode scanning with the camera (next item; `BarcodeDetector` on his phone is unmeasured).
- A cover from the web.
- Any lookup the phone makes without his tap; any phone lookup other than Open Library.
- D&R, Amazon, idefix, Kitapyurdu, Google Books (`design-pc-import.md` §10b: no CORS, script-rendered, 0 hits or HTTP 429).
- Changing a note's name, its `notal` or `yazar` property, or any quote block from shop data.
- Page count, translator, year as properties.
- A proxy server.
- Re-asking BKM for a zip already imported (`--isbn-only` rerun: next item, A13).
- Merging two book entries when a rename moves a quote onto another book.

## 3. Data, with measured source

Measured 2026-12-10 (`design-pc-import.md` §10b) and read in code:

- D1. Open Library `GET https://openlibrary.org/isbn/<13 digits>.json`: 302 to the edition JSON; `access-control-allow-origin: *`. Found 2 of 4 (3 of 5 with "Biz"). Edition fields: `title` (Turkish letters may be lost: "Gödel Kanitlamasi"), `publishers`, `authors: [{key}]`. Author name: `GET https://openlibrary.org<key>.json` → `name`. Not found: HTTP 404.
- D2. BKM Kitap `GET https://www.bkmkitap.com/arama?q=<13 digits>`: HTTP 200, no CORS header. Found 4 of 4. One `<script type="application/ld+json">` with `@graph`; an object whose `@type` (string or array) contains `"Book"` carries `name`, `isbn` (equal to the query on all four), `publisher.name`, `author.name`, `numberOfPages`. Example: `Gödel Kanıtlaması` · `Alfa Yayınları` · `Ernest Nagel`. A no-result page is unmeasured.
- D3. Book identity is `bookKey` = `key(title) + NUL + key(author)` (`src/books.js`). `validBook` (`src/format.js:93`) checks only key, status, opened, closed and keeps other fields. The fields are lost in `reconcileBooks` (`src/books.js:48`, rebuilds from four fields) and in `importQuotes` (`src/store.js:204`) (A1).
- D4. `notal.json` = `serializeStore(list, reconcileBooks(...))` (`src/export.js` `toJson`).
- D5. The form changes book by typing, by the suggestion chips (`app.js:297`) and by the reading chips (`app.js:311`); editing a quote and changing Kitap moves it to another book (`store.update` → `touchBook`, `src/store.js:145`). `update` returns `unchanged` when `sameFields` holds (`src/store.js:131`) (A1, A2).
- D6. `editFrontmatter` (`pc/lib/merge.mjs:454`) rewrites only a line that exists and is empty, or is forced; an absent property is reported as missing, not added. New-note frontmatter is a fixed list in `render.mjs` `frontmatter` (A11).
- D7. The importer is synchronous: `main()` and `runImport`, waiting with `Atomics.wait`; tests call `main()` directly and expect `{code, lines}` (A10).
- D8. A `tamam` zip moves to `resources/notal/` and is then `zaten-aktarilmis` on a second run (ledger in `merge.mjs`; skill `notal-al`) (A13).
- D9. `sw.js` answers every GET from the cache or the network; a cross-origin GET passes through and is not cached. No CSP in `index.html`. No `fetch` in `app.js` or `src/`; README says "no network" (A8).

## 4. Rules

### Phone (decider: lead)

- **R60 Entry.** Under Kitap and Yazar: a text field `ISBN` (`inputmode="text"`, so `X` can be typed) and a button `Bul`. Spaces and hyphens are removed. 10 characters (last may be `X`): checked with the ISBN-10 digit, then made 13 with prefix `978`. 13 digits starting `978` or `979`: checked with the ISBN-13 digit. Anything else, or a bad check digit: `ISBN geçersiz`, nothing is sent.
- **R61 Lookup.** Only on `Bul`. Request D1 with `referrerPolicy: 'no-referrer'` and `credentials: 'omit'`; on success, one request for `authors[0].key` only if it matches `^/authors/OL\d+A$`. Timeout 8 s each (AbortController). Messages: `Bulunamadı, elle gir` (404) · `Bağlantı yok` (offline, timeout, any other status, unreadable JSON) · `Bulundu — harfleri kontrol et`. A request counter drops any answer that arrives after a newer `Bul`, a change of the ISBN field or a screen change.
- **R62 Filling.** Each of Kitap and Yazar that is empty is filled with the found value (a missing author fills nothing). If at least one of them was not empty, a chip `Kullan: <başlık> — <yazar>` also appears; a tap fills both. A fill sets the form state and redraws chips and suggestions, as the existing chip handlers do. Example: both empty, ISBN 9786254491849 → Kitap `Gödel Kanitlamasi`, Yazar `Ernest Nagel`, message `Bulundu — harfleri kontrol et`.
- **R63 The field belongs to the book on screen (A1, A5; v3 after slice 1).** The field remembers where its value came from: `entry` (copied from a book entry) or `own` (typed by him or used by `Bul`). Whenever the form's `bookKey` changes (typing, any chip, `edit()`, `blank()`, a fill from R62): if the new key's entry has an `isbn`, the field takes it (`entry`); otherwise a value from `entry` is emptied and an `own` value stays. So a letter fix after `Bul` keeps the ISBN, and a chip switch never carries another book's ISBN. `blank()` with no book starts empty. **Editing case (v4):** while a quote is being edited, a value from `entry` that came from the edited quote's own book stays on a key with **no entry** (a rename or a typo fix keeps the ISBN) and is emptied on a key whose entry has no `isbn` (moving the quote to another existing book). Accepted risk: retitling a quote, while editing, to a different book that has no entry yet carries the ISBN; he can clear it.
- **R64 Storing (A2).** On Kaydet and Güncelle, the field's value is applied to the entry of the saved quote's `bookKey` (the new key, on Güncelle): a valid ISBN is stored as `isbn` (13 digits); an empty field removes `isbn`; an invalid value blocks the save with `ISBN geçersiz`. The ISBN travels beside the fields (`store.add(fields, {isbn})`, `store.update(id, fields, {isbn})`) and is never put on a quote. `touchBook` sets it on a new and on an existing entry. A change of only the ISBN is a change: `update` compares it with the entry before answering `unchanged`. A rename of the last quote of a book drops the old entry; the field carries the ISBN to the new key by R63's editing case.
- **R65 Carrying (A3, A9).** `reconcileBooks` carries `isbn` when it is a string of 13 digits; `importQuotes` takes a valid `isbn` for a new entry and fills it into an existing entry that has none, never replacing one. The key `isbn` is written only when present. Store version stays 2. An older app reading the store ignores and later drops `isbn`; the backups `v1` and `yedek-s8` hold none. Accepted.
- **R66 Export.** `notal.json` carries `isbn` on the book entry (follows from R65 and D4). `notal.md` is unchanged.
- **R67 Shell.** `src/isbn.js` is added to `shell.json`; shell version 9 in `shell.json`, `sw.js` `VERSION` and `app.js` `SHELL_VERSION`. `sw.js` logic is unchanged. README's "no network" line becomes "only on Bul: openlibrary.org, ISBN only".

### PC (`pc/notal-al.mjs`)

- **R68 Pre-pass (A10).** A new `async planIsbn(zip, vault, {fetch})` runs after the duplicate check (a `zaten-aktarilmis` zip makes no request). It lists the books with a valid `isbn` whose note does not exist or has no non-empty `isbn` line, asks BKM for each, and returns `Map<bookKey, {isbn, publisher, title, author} | {isbn, status:'notfound'} | {isbn, status:'fail'}>`. The map goes into the synchronous `runImport` as `opts.isbnInfo`. `main` stays synchronous; a new `mainAsync` is the CLI entry. `fetch` is injected; tests pass none and `npm test` makes no network call.
- **R69 Request.** `GET` D2, User-Agent `NotAl-al/1` (no address), one book at a time, 1 s apart, timeout 15 s, body read up to 2 MB. After the first failure of the network kind (no connection, timeout, HTTP 429 or 5xx) no further request is made in that run.
- **R70 Found / not found / failure (A14).** HTTP 200 and a parseable first `application/ld+json` block: a `Book` object whose `isbn`, digits only, equals the book's ISBN = found; no such object = not found. Non-200, timeout, a missing or unparseable block = failure.
- **R71 Writing (A11, A12).** Found: properties `isbn` (`"<13>"`) and `yayinevi` (`JSON.stringify(oneLine(publisher).trim())`). Not found: only `isbn`. Failure: nothing. A new function inserts an absent line before the closing `---` in the note's own newline style, keeping the BOM; "absent" = no line or an empty value. A non-empty value of his stays; if his `isbn` differs from the phone's, the report says so as `kept` does today. A new note gets the lines through `renderNote`'s frontmatter. The note is re-read inside the `writeNote` callback and the check is done there again. A properties-only change does not touch `guncelleme`.
- **R72 Difference report.** When `key(name)` ≠ `key(note title)` or `key(author.name)` ≠ `key(yazar)`: one report line `Telefonda: <başlık> — <yazar> · BKM: <başlık> — <yazar>`, every value through the report's existing escaping. The note is not changed.
- **R73 Summary (A13, A15, A16).** `NOTAL-OZET` gains `isbn_yazilan` and `isbn_alinamayan` (after `rapor`). Failures give one report line `ISBN bilgisi alınamadı: <n> kitap`, not one per book. An ISBN failure never changes `durum` or the exit code. The skill `notal-al` tells him when `isbn_alinamayan` > 0 that this zip will not ask again. A note that only got properties is counted in neither `yeni_not` nor `buyuyen_not`; the summary says `isbn_yazilan`.
- **R74 Dry run.** `--dry-run` makes no request and reports per book `ISBN sorgusu atlandı (deneme)` and which notes would get properties.
- **R75 Properties (decider: the owner).** `isbn` and `yayinevi` are added to Felsefem `system/taxonomy.md` §3 with his words before slice 3 lands.

## 5. Objections

1. **Data leaves the machine for the first time.** Open Library and BKM learn which ISBNs he looks up, so they learn what he reads. Only with his word (tier 3). Alternative: PC only; the phone then fills nothing.
2. **Open Library finds half.** Measured 2/4; `Bul` will often say `Bulunamadı`. Kept: one tap, and the PC fills the rest. Cut considered: no phone side.
3. **BKM is a shop page, not an API.** Its markup can change, its terms and rate limits are unmeasured. Bounded by R69 (one request per book, ever; stop on 429), R70 (ISBN must match) and R73 (failure never breaks the import).
4. **Untrusted web text enters his vault.** `yayinevi` and the report line come from a web page; R71 and R72 quote and escape them.
5. **A wrong ISBN on a book** would write the wrong publisher into the note. R63 ties the field to the book on screen; he can clear it (R64); a non-empty `isbn` in the note is never overwritten, so a wrong one there is his to fix by hand.
6. **Open Library titles can lose Turkish letters.** R61's message asks him to check; R72 shows BKM's spelling.

## 6. Slices

1. **Phone lookup and storing** (R60–R67): `src/isbn.js`, `src/books.js`, `src/store.js`, `app.js`, `shell.json`, `sw.js`, README. Shell 9.
2. **PC pre-pass and writing** (R68–R74): `pc/lib/isbn.mjs`, `pc/notal-al.mjs`, `pc/lib/merge.mjs`, `pc/lib/render.mjs`, `pc/lib/report.mjs`; skill `notal-al` (felsefem).
3. **Taxonomy and real run** (R75): Felsefem `system/taxonomy.md`; his real zip with an ISBN, `--dry-run` then real.

## 7. Test

- Unit, phone: check digits (his four valid; one changed digit invalid), ISBN-10 → 13 with `X`, 979 accepted as 13 only, hyphens; OL edition parse; author-key filter; stale answer dropped.
- Unit, store: `reconcileBooks` keeps a valid `isbn` and writes no key when absent (existing `deepEqual` tests unchanged); `add` with ISBN; ISBN-only `update` is a change; `update` moving a quote to an existing book sets that book's ISBN from the field; empty field removes; `importQuotes` fills a missing `isbn`, never replaces.
- Form: chip switch to a book with and without ISBN; edit-with-rename keeps the field.
- Unit, PC: JSON-LD parse on the four saved BKM pages (fixtures cut to the script block); ISBN mismatch → not found; missing block → failure; malicious fixture (newline, `---`, `[[`, `#`, `%%` in names) stays one quoted line; CRLF note with BOM; new note with properties; stop after first network failure (injected fetch counts calls); no request on a duplicate zip; `npm test` with no network.
- Real: his zip after he adds an ISBN on the phone; second run makes no request.
- Phone: he types 9786254491849 and 9786254104107 (one found, one not) and confirms the messages.

## 8. Audit results

- **Design audit 1** (2026-12-10, sonnet, independent, read-only): *pass with changes*; 6 blockers, 9 changes, 1 note, A1–A16. All taken into v2: A1 → R63; A2 → R64; A3, A9 → R65; A4 → R64 rename; A5 → R64 empty removes; A6 → R61 counter, R62; A7 → R60; A8 → R61, R67; A10 → R68; A11 → R71; A12 → R71, R72, R69 body cap; A13 → R73, §2; A14 → R70; A15 → R69 stop, R73 one line; A16 → R73, R74. Objections 4 and 5 added from its §4. HTTP 429 handled in R69. `guncelleme` decided: not touched.
- **Slice 1** (2026-12-10): writer opus, reviewer sonnet. R63 refined twice during the slice (v3: value source `entry`/`own`; v4: editing case). Code review: *pass with fixes*, no blocker; fixed: an ISBN-only update reopened a done book (now sets the entry directly); a stale form could erase an imported ISBN (`isbnForSave`: `entry` passes nothing, `quote` only non-empty, `own` as typed); `Aranıyor…` left on screen; an empty found result showed a chip. Re-check: pass. Tests 206 → 238, all pass. Shell 9. Open notes: app wiring tests are source-text checks, not DOM; `yedek-s9` adds one more store copy.
- **Slice 1 on the phone** (2026-12-10): his word *"Telefonda denedim, çalışıyor; PC parçasına geç"*.
- **Slice 2** (2026-12-10): writer opus, reviewer sonnet. Review: *pass with fixes*, no blocker; fixed: an empty key with an indented continuation is left untouched (kept); BKM text capped at 200 characters and stripped of control characters, BOM and surrogates. Re-check: pass. Tests 238 → 257. Live lookup from this machine (`askBkm`, no vault write): the four ISBNs all `found` with title, author, publisher matching D&R; an unknown valid ISBN `9786050000009` → `notfound`. Measured oddity: the placeholder ISBN `9780000000002` matches a real BKM record whose `isbn` field holds that value, so a fake ISBN can find a wrong book; a real ISBN cannot collide this way. Accepted.
- **Slice 3, real run** (2026-12-10): his zip `notal-anlam-haritalari-2026-12-10.zip` (ISBN added on the phone). Dry run: properties-only, no request. Real run: one BKM request; the note gained exactly two lines, `isbn: "9786254104107"` and `yayinevi: "Pegasus Yayınları"`, nothing else changed; report line `Telefonda: Anlam Haritaları — Jordan B. Peterson · BKM: Anlam Haritaları: İnancın Mimarisi — Jordan B. Peterson`. Zip kept in `resources/notal/`.

## 9. Item 2 — the ISBN on the book card (v1)

> **Türkçe özet.** Kitap görünümündeki kitap başlığının altında ve Biten kitaplar kartında küçük, gri bir satır olur: `ISBN 9786254491849 · Alfa Yayıncılık · Open Library ✓`. Yayınevi ve ✓ yalnız ISBN "Bul" ile bulunup kullanıldıysa gelir; elle yazılan ISBN `ISBN 9786254104107 · elle girildi` görünür. BKM'nin bilgisi telefona gelemez (telefon BKM'yi okuyamaz, PC'den telefona yol yok); o bilgi Obsidian'da.

Owner's words (FEL-11, 2026-12-10): *"Telefonda nerede göreceğim"* · *"Kitap kartında da ISBN görünsün ve ISBN nin okunduğuna dair, kitabevi, vs de olsun küçük bir şekilde"*.
Lead's reading: "kitap kartı" = the book heading of the Kitap view (cover, title, `Bitti`) and the card of Biten kitaplar; "okunduğuna dair" = a mark that the ISBN was found by a lookup; "kitabevi" = the publisher, and the source of the data.
Path: full (new behaviour, over one hour). Estimate: about 2 hours, 1 slice. Shell 10.
Files read: `app.js` 484–566 (Kitap view, `biten`), `style.css` (`.meta`, `.grp`), `src/isbn.js` (`parseEdition`).

**Not built:** BKM data on the phone (no CORS, `design-pc-import.md` §10b; no PC→phone path) · hyphenated ISBN display (needs the ISBN range table) · the ISBN in the Liste, Tarih, Etiket views · page count, year · the PC using the phone's publisher.

**Data.** D10. The OL edition JSON has `publishers` (array of strings): measured `Alfa Yayinlari` for 9786254491849, `Alfa Yayincilik` for 9786051711706 (Turkish letters lost, as titles). D11. `.meta` = 13 px, muted colour; the Kitap heading is a flex row `.grp`.

- **R80 Where.** A line in `.meta` style: in the Kitap view directly under the book heading (not inside the flex row), and in Biten kitaplar as a second meta line under `<n> not · <date>`. Nothing is drawn for a book without `isbn`.
- **R81 Text.** `ISBN <13 digits>`, then ` · <yayinevi>` when the entry has one, then ` · Open Library ✓` when `isbnFrom` is `ol`, else ` · elle girildi`. Examples: `ISBN 9786254491849 · Alfa Yayinlari · Open Library ✓` · `ISBN 9786254104107 · elle girildi`.
- **R82 What is stored.** The form remembers the last found lookup: `{isbn, publisher}` (publisher = `publishers[0]`, one line, trimmed, at most 100 characters; empty if none). On Kaydet/Güncelle, when an ISBN is written (R64) and it equals that lookup's ISBN, the entry gets `isbnFrom: 'ol'` and `yayinevi` (only if non-empty). When an ISBN is written that differs from it, or the ISBN is removed, `isbnFrom` and `yayinevi` are removed. When no ISBN is written (`isbnForSave` passes nothing), both stay. A lookup that found nothing is not remembered.
- **R83 Carrying.** `reconcileBooks` and `importQuotes` carry `isbnFrom` (only the value `ol`) and `yayinevi` (string ≤ 100) only together with a valid `isbn`; the keys are written only when present. `importQuotes` fills them only when it fills the `isbn` (an existing ISBN keeps its own source).
- **R84 Export and PC.** `notal.json` carries them (follows R83). The PC importer ignores both; BKM stays the vault's source of `yayinevi`.
- **R85 Existing book.** Anlam Haritaları shows `ISBN 9786254104107 · elle girildi` (Open Library does not have it). A later `Bul` that finds the book, followed by Güncelle, sets the mark.

**Objections.** 1. *"Kitabevi"* cannot be BKM on the phone: the phone cannot read BKM, and nothing travels from the PC to the phone. The phone shows Open Library's publisher, so for half the books there is none, and its letters may be wrong (`Alfa Yayinlari`). Alternative: a hand-typed Yayınevi field — not proposed, it adds a field to every quote screen. 2. The line costs one row of height per book in the Kitap view. Accepted as he asked for it small.

**Test.** Unit: R81 text for found / hand / no publisher; R82 save cases (found then saved, found then retyped, removed, entry-sourced untouched); R83 carry and drop; `importQuotes` fill-only. Phone: he looks at the Kitap view and Biten kitaplar, then taps Bul on 9786254491849 for a test book.

### 9a. Item 2 amendments after design audit 2 (v2; these override R80–R85 where they differ)

Audit 2 (2026-12-10, sonnet, independent, read-only): *pass with changes*, F1–F9, all taken in.

- **R81 v2 (F8).** Without `isbnFrom` the line is only `ISBN <13>` (no "elle girildi": the app does not know the origin of older entries). With `isbnFrom: 'ol'`: `ISBN <13> · <yayinevi> · Open Library ✓` (publisher part only when present); the `✓` carries `title="Open Library'de bulundu"`. Anlam Haritaları therefore shows `ISBN 9786254104107`.
- **R82 v2 (F1, F2, F3).** The lookup is remembered on the form object only: `f.found = {isbn (13 digits), publisher}`, set in `find()` after the liveness check and only on `status === 'found'`; `blank()` and `edit()` clear it. Snapshot on the form when `withIsbn`/`nextIsbn` give the field a value from an entry: `f.isbnMeta = {isbnFrom, yayinevi}` of that entry. At save the app computes the meta and passes it explicitly: `opts = {isbn, from, yayinevi}`:
  - (a) written ISBN (13-digit form) equals `f.found.isbn` → `from: 'ol'`, `yayinevi: f.found.publisher` (if non-empty);
  - (b) else it equals the ISBN the field took from an entry (sources `entry` or `quote`) → that snapshot's meta (carried on rename);
  - (c) else (a different ISBN) → no meta (keys removed);
  - (d) the field removes the ISBN → ISBN and meta removed;
  - nothing written (`isbnForSave` passes nothing) → in case (a) the meta alone is still written for the current key's entry (so `Bul` + Güncelle on an unchanged ISBN sets the mark); otherwise nothing changes.
  The store compares and sets all three (`isbnChanged`, `setIsbn`, both call sites in `update` and the `touchBook` calls in `add`, `update`, recreate): a change of only the meta is a write with `reopened: false`.
- **R83 v2 (F6, F7).** `reconcileBooks` and both `importQuotes` spots carry `isbnFrom` only as `'ol'` and only with a valid `isbn`; `yayinevi` only with `isbnFrom === 'ol'`. Keys written only when present. One normaliser for the phone publisher (lookup and import): control characters and whitespace runs → one space, bidi controls U+202A–202E and U+2066–2069 removed, lone surrogates removed, trimmed, truncated to 100 code points. `parseEdition` stays as it is; a separate `parsePublisher` reads `publishers[0]`, and `lookupIsbn` adds `publisher` to its answer only when non-empty, so the existing exact tests stay green (F5).
- **R80 v2 (F4, F9).** Kitap view: app.js finds the entry by `s.books.find(b => b.key === g.key)`; the line is a sibling right after the `.grp` row. Biten kitaplar: `bookInfo` in `src/views.js` copies `isbn`, `isbnFrom`, `yayinevi`; the line is a second `.meta` inside `.grow`. CSS `.isbnline{margin:-2px 0 6px;overflow-wrap:anywhere}`. Text only through `h()` (text nodes).
- **Objection 3 (F3).** The mark follows the ISBN, not the title: after a `Bul` fill he can change the title, and the mark and publisher go to that book. Same accepted risk as R63.
- **Tests added (F1, F5, F7).** First: `reconcileBooks` keeps the meta (a missing carry would erase it on the next write); a meta-only Güncelle writes and keeps `done`; entries without meta stay four-plus-isbn keys (books-v2 deepEqual green); shell 10 in all places and the shell-9 assertions in `test/isbn.test.js` updated; PC: a zip with `isbnFrom`/`yayinevi` imports unchanged.
- **Item 2 code** (2026-12-10): writer opus, reviewer sonnet. Review: *pass*, no blocker; tests 257 → 276, all pass; shell 10. Low notes left open, recorded here: a meta-only write does not re-check that the entry's ISBN equals the found one (reachable only through a stale form after an import in another tab); `cleanPublisher` keeps U+200B–U+200F and U+FEFF (cosmetic, text nodes only).
- **Update notice** (2026-12-10): he saw no version 11 after reopening; live site measured at 11 (`shell.json`, `sw.js`, `app.js`). Cause: cache-first shell, the new worker takes over only on the next full start, and Android keeps the app alive in the background. Proposed a "Yeni sürüm hazır — Yenile" chip (no automatic reload: it could lose a quote being typed). His answer: *"Şimdilik gerek yok"*. Not built.
- **Version 11 on the phone** (2026-12-10): after a full close and reopen, his word *"Telefonda denedim, sürüm 11 görünüyor"*.
- **Phone scope closed** (2026-12-10): his word *"Bu kadar yeter devam edelim, telefonda sadece not alacağım diğer işleri PC de yapacağım, sırada ne var"*. Phone items parked, not built: barcode scanning, update notice, orphan-picture cleanup, collections by group. The PC side carries the rest (Job C: translation, grouping, linking in Felsefem).

# Design page — NotAl pictures: book covers and pictures from inside a book

> **Türkçe özet.** Her kitaba bir kapak fotoğrafı, her alıntıya en çok 4 görsel eklenir. Fotoğraf telefonda çekilir ya da arşivden seçilir, telefonda küçültülür ve telefonun içinde saklanır; internetten hiçbir şey çekilmez.
> Görseller Markdown metnine sığmaz; PC'ye geçişin köprüsü bir zip dosyasıdır (metin + JSON + görseller). Zip'i senin telefonunun paylaşabildiği ya da indirebildiği önce ölçülür: ilk parça yalnız bir denemedir ve hiçbir kayda dokunmaz.
> Bir görseli kaldırmak onu alıntıdan ayırır, telefondan silmez. Kayıt sürümü 2'de kalır.

Owner's words (FEL-11, 2026-12-09): *"Kitabın kapak resmi iyi"* · (on the photo approach) *"olur"* · *"ayrıca kitabın içinden görselleri resim olarak koyarım"*.

Path: full (code-procedure §1.7: stored data gains a new key and a second store). Estimate: about 5 hours in total, 4 slices.
Base: `docs/design-v2.md` (R26–R33, A1–A11) and root O181 page v6 (R1–R25). They stay in force except where a rule below names a part it replaces.
Base commit: `56bd44f` (live, shell version 4).
Files read for this page (§4.1): `src/format.js`, `src/store.js`, `src/books.js`, `src/export.js`, `src/search.js`, `app.js` (form, Liste, export modal, keyboard fit), `shell.json`, `docs/design-v2.md`.

## 1. Goal

He can put a cover photo on a book and attach photos of pages or figures to a quote, see them in the lists, and carry them to the PC in one zip file. When it works he sees: a "Görsel ekle" button on Yeni, small pictures on list cards, a cover beside each book header in the Kitap view, and a "Zip" button in the export window.

## 2. Not in scope

- No picture from the internet; no cover lookup by title (R11).
- No crop, rotate, caption or drawing on a picture.
- No text recognition. iOS Live Text already copies text from the camera into a field; that is a tip for him, not code.
- No deletion of a picture's data from the phone (objection 3).
- No PC importer for the zip (Job B of the root page, separate).
- No picture on a book other than its one cover; no gallery per book.
- No cover in the Yeni book chips.

## 3. Data, with measured source

Measured 2026-12-09 by reading the code at `56bd44f`:

- D1. A quote keeps keys it does not know: `makeQuote(fields, id, edited, extra)` copies every non-R1 key of `extra` (`src/format.js` 34–47); `update` passes the old quote as `extra` (`src/store.js` 119), import passes the incoming quote (`src/store.js` 169). So a cached v2 app that edits a quote keeps a `pics` key.
- D2. A book entry does not keep keys it does not know: `reconcileBooks` rebuilds each entry from four keys (`src/books.js` 47). A cover stored on the book entry would be dropped by the live v2 code; so covers do not go there (R36).
- D3. `update` skips the write when `sameFields` is true; `sameFields` compares title, author, page, quote, note, date and tags only (`src/store.js` 10–12, 105–106). A change of pictures alone would therefore not be saved; R35 changes that.
- D4. The export window shares text only: `navigator.share({ text })` (`app.js` 375).
- D5. `fold` maps İ→i and I→ı then lowercases; `key` also maps ı→i (`src/search.js` 4–11).
- D6. The store lives in localStorage key `kitap-alintilari.v1`, version 2 (`src/store.js` 8, `src/format.js` 52).

Unknown facts (§4.5):

- U1 unknown: whether his iPhone, in the home-screen app, offers a zip file in the share sheet (`navigator.canShare({ files })` true and the share completing). Probe: slice 1 on his phone.
- U2 unknown: whether a blob download (`<a download>`) of a zip works in the home-screen app on his iPhone. Probe: slice 1.
- U3 unknown: whether a photo drawn to a canvas keeps its upright orientation on his phone. Probe: slice 1.
- U4 unknown: whether a HEIC photo from his library decodes in the app. Probe: slice 1.
- U5 unknown: how much IndexedDB space Safari gives the app. No probe: R40 decides the result for every value (a failed write is shown, nothing is attached).
- U6 unknown: the byte size of a shrunk photo. No probe: no rule depends on it; slice 1 reports it.
- A1 assumed: *"kitabın içinden görselleri resim olarak koyarım"* means a photo attached to a quote (a page, a figure), not a gallery of the book. No probe: the owner's words do not settle it; the page tells him it is assumed (§5.13). R34 rests on it.

## 4. Rules

**R34 Pictures on a quote (rests on A1).** A quote may carry up to 4 pictures. Yeni and the edit form show, under Not, a row of square thumbnails (56 px) and a "Görsel ekle" button; the button hides at 4. Tapping it opens the phone's picker with no `capture` attribute, so iOS offers camera, photo library and files. A quote may be saved with a picture and no quote or note text: R5's "Alıntı veya not gerekli." becomes "Alıntı, not veya görsel gerekli." (departure from R5, named). Title stays required.
Example: he photographs the map figure on page 115 of "Anlam Haritaları", adds the tag `harita`, writes nothing else, saves.

**R35 Stored shape of a quote's pictures.** The quote gets one optional key `pics`, an array of picture ids in display order, written after `edited` (R1 key order, unknown keys after it). A quote with no pictures has no `pics` key. `sameFields` also compares `pics`, so a change of pictures alone is saved and stamps `edited` (R22). The store version stays 2: by D1 a cached v2 app keeps the key on edit and import (departure from code-procedure §6.6.6, named: the format gains an optional key without a version step, because every reader that can write it already keeps unknown quote keys). A `pics` value that is not an array of strings is kept as it is (§6.6.1), shown as no pictures, and not counted for the limit; saving the quote from the form then writes the form's pictures in its place only if he added or removed one.
Example: `{"id":"…","title":"Anlam Haritaları",…,"edited":"","pics":["20261209T1412-k3f9"]}`.

**R36 Covers.** A cover belongs to a book's R20 key and lives only in the picture store (R37), never in the localStorage store (D2). In the Kitap view each book header gets a 40×60 slot left of the title: "+ Kapak" when none, else the cover. Tapping an empty slot opens the picker; tapping a cover opens the full view (R38) with "Değiştir", "Kaldır", "Kapat". Biten kitaplar rows show the cover the same way, read-only except "Değiştir". A book whose title or author is edited gets a new key and shows no cover until one is set; the old link stays unused (objection 4).
Example: the "Anlam Haritaları — Jordan B. Peterson" header shows its cover photo; "Suç ve Ceza" shows "+ Kapak".

**R37 Picture store.** IndexedDB database `notal-gorseller`, version 1, two object stores:
- `pics`, key path `id`: `{ id, blob, w, h, created }`; `blob` is a JPEG Blob, `created` an ISO timestamp with Z.
- `covers`, key path `key`: `{ key, pic }`, `pic` = a picture id in `pics`.
A picture id is made by `makeId` (`src/ids.js`) against the ids already in `pics`. The picture is written to `pics` when he picks it, before the quote is saved; the quote references it only after the quote write succeeds. Nothing in this job deletes a record of `pics`. "Kaldır" on a quote picture removes the id from the form; "Kaldır" on a cover deletes the `covers` record only.
Example: picking a photo writes `pics/20261209T1412-k3f9`; leaving the form unsaved leaves that record unreferenced on the phone.

**R38 Shrinking and viewing.** A picked image is decoded, drawn to a canvas and saved as JPEG quality 0.82. Its longest side is at most 1600 px for a quote picture and 800 px for a cover; a smaller image keeps its size and is never enlarged; the aspect ratio is kept, sides rounded to whole pixels. Every output is JPEG, a PNG screenshot included. Tapping a thumbnail opens a full view over the screen: the picture fitted to the width, "Kaldır" (only in the form) and "Kapat"; pinch zoom is the browser's own.
Example: 4032×3024 → 1600×1200; 3024×4032 → 1200×1600; 900×700 stays 900×700; a 2000×3000 cover → 533×800.

**R39 Pictures in the lists.** A list card shows its quote's pictures as a thumbnail row (48 px) under the text; tapping one opens R38's full view without "Kaldır". A picture id with no record in `pics` (for example after a JSON import from another phone) shows a grey square with "görsel yok". Search (R6) does not look at pictures. R30 holds: pictures of done books are hidden with their quotes.

**R40 Failure of the picture store.** If IndexedDB cannot be opened, "Görsel ekle" and the cover slots are not shown and Ayarlar shows "Görseller bu tarayıcıda saklanamıyor". If a picture write fails (space or any error) the picture is not attached and the message line says "Görsel kaydedilemedi: yer yok; dışa aktar" (decided for every value of U5). If a picture cannot be decoded the message says "Bu görsel açılamadı". The quote itself is saved or not by R23 alone; a picture error never blocks saving the text.

**R41 Zip export.** The export window (R8, R29, Biten kitaplar, Ayarlar full export) gets a "Zip" button when its scope has at least one picture or cover; with none the window is as today. The zip holds, with the method "stored" (no compression), UTF-8 names flag set, the export moment as the file time:
- `notal.md` — the Markdown of the scope with picture lines (R42),
- `notal.json` — the JSON of the scope (R33, quotes keep `pics`),
- `gorseller/<picture id>.jpg` — every picture the scope's quotes reference and the store holds,
- `kapak/<slug>.jpg` — the cover of every book in the scope that has one.
File name: `notal-<YYYY-MM-DD>.zip`, or `notal-<slug>-<YYYY-MM-DD>.zip` when the scope is one book. A referenced picture missing from the store is left out and counted on the message line: "Zip hazır; 1 görsel bulunamadı".
Example: closing "Anlam Haritaları" with 12 quotes, 3 pictures and a cover gives `notal-anlam-haritalari-2026-12-09.zip` with 2 + 3 + 1 files.

**R42 Markdown with pictures.** Inside the zip, `notal.md` writes, per book, the cover line `![kapak](kapak/<slug>.jpg)` before the book's first block when it has a cover, and after a quote's tag line one line per picture `![](gorseller/<id>.jpg)`. The text export (Kopyala, Paylaş) adds, for a quote with pictures, one line `[<n> görsel]` after its tag line and no file names.
Example: text export of the map quote ends with `#harita` then `[1 görsel]`.

**R43 Slug.** `key(title)` (D5), then ş→s, ğ→g, ü→u, ö→o, ç→c, â→a, î→i, û→u; every run of characters outside `a–z0–9` becomes one `-`; leading and trailing `-` removed; cut to 40 characters; empty → `kitap`. Two books of one scope with the same slug get `-2`, `-3` in book order (R8).
Example: "İçimizdeki Şeytan" → `icimizdeki-seytan`; "Anlam Haritaları" → `anlam-haritalari`; "1984" → `1984`; "???" → `kitap`.

**R44 Giving the zip to him (decided for every value of U1 and U2).** If `navigator.canShare({ files: [zip] })` is true, "Zip" opens the share sheet with the file. Else, if the page can make a blob link, "Zip" downloads it with `<a download>`. If both fail, or the share call throws anything but a cancel, the message line says "Zip verilemedi; görseller bu telefonda kalır" and the text export stays usable. A cancelled share shows nothing.

**R45 Persistent storage.** On the first picture write the app calls `navigator.storage.persist()` once if it exists. Ayarlar shows "Kalıcı depolama: açık" or "Kalıcı depolama: kapalı" from `navigator.storage.persisted()`, and nothing when the call does not exist. R14's notice stays.

## 5. Storage

- localStorage `kitap-alintilari.v1`: version 2, quotes gain the optional `pics` key (R35). Written by this app only. Missing, corrupt or newer: R23, unchanged.
- IndexedDB `notal-gorseller` (R37): written by this app only, one record per put, so two tabs never overwrite each other's change (a put replaces one record by id). Missing (first use): created at version 1. Cannot open: R40. A record whose `blob` is not a Blob is treated as missing (R39).
- `notal.view` (A11): unchanged.
- No migration: an existing quote without `pics` has no pictures.

## 6. Failure behaviour

No network is used. Picture store unavailable or full, undecodable image: R40. Zip not deliverable: R44. A failed quote write keeps today's R23 messages; its picked pictures stay in `pics` unreferenced.

## 7. Test plan

Unit (`node --test test/*.test.js`), logic kept out of the DOM:
- R38 size: 4032×3024, 3024×4032, 900×700, 1600×1600, 1601×1, a 2000×3000 cover.
- R35: `pics` survives update with other fields, import, the unchanged-edit path; a change of pictures alone is written and stamps `edited`; no `pics` key when empty; a malformed `pics` (string, array with a number) is kept untouched when only text changes; key order (after `edited`).
- R34: validation with picture only passes; nothing at all fails with the new text; a fifth picture is refused by the limit helper.
- R41 zip: CRC-32 of `123456789` is `cbf43926`; local header, central directory and end record offsets agree for 0, 1 and 3 files; the UTF-8 flag bit 11 is set; a name with `ş` round-trips as UTF-8; a DOS date of 2026-12-09 14:12:06.
- R42: Markdown with and without cover, with two pictures; text export `[2 görsel]`.
- R43: İçimizdeki Şeytan, Anlam Haritaları, ILIK (→ `ilik`), Ağaç Üstü Çöp, 1984, ???, a 60-letter title, two books with one slug.
- R39/R41: a picture id missing from a fake picture store → placeholder in the list helper and the count on the zip line.
- R30: a done book's pictures are not in list helpers and are in the Ayarlar full zip.
- R40: a fake store whose put throws → message, nothing attached.
Phone (his, after each slice): pick from camera and library (HEIC), portrait and landscape, a screenshot; share or download the zip; open it on the PC.

## 8. Slices

1. **Probe, no data touched (riskiest part, U1–U4).** Ayarlar gets "Görsel denemesi": pick a photo, show the shrunk result with its size in pixels and KB, then "Zip hazırla" builds a zip with that picture and a one-line `deneme.md`, delivered by B4's two taps. Never writes localStorage; its only IndexedDB writes go to the separate test database `notal-deneme` (B6, U8), which "Denemeyi temizle" removes. The connection-reopen rule of B6 belongs to slice 2's wrapper. Files: `app.js`, new `src/pics.js` (R38 size math, canvas shrink), new `src/zip.js` (R41 writer), `shell.json` + `sw.js` version 5, tests `test/pics.test.js`, `test/zip.test.js`. Old way still running: everything else, unchanged. Rollback: revert the commit and push. His four answers (share, download, upright, HEIC) are written on this page; an answer that changes a rule sends the page back to audit (§5.12) before slice 2.
2. **Quote pictures.** R34, R35, R37 (`pics` only), R38 full view, R39, R40, R45. Files: `src/format.js` (validation text), `src/store.js` (`sameFields`, `pics` passing), new `src/picstore.js` (IndexedDB wrapper, one put/get per call), `app.js`, `style.css`, `shell.json` + `sw.js` version 6, tests. Removes the slice 1 button `Görsel denemesi` and its function `probeView`. Old way still running: export is text-only; a quote with pictures exports its text with `[n görsel]` lines missing until slice 4, which loses no stored data. Rollback: revert; quotes keep their `pics` keys (D1), pictures stay in IndexedDB.
3. **Covers.** R36 and the `covers` store. Files: `src/picstore.js`, `app.js`, `style.css`, shell version 7, tests. Old way: export still without covers, safe for the same reason. Rollback: revert; cover records stay unused.
4. **Zip export.** R41, R42, R43, R44 in every export window and at Bitti. Files: `src/export.js`, `src/zip.js`, new `src/slug.js`, `app.js`, shell version 8, tests. Rollback: revert; nothing stored changes in this slice.

Each slice is pushed live after its tests pass, an independent code review on another model passes, and an in-app browser check at phone size.

## 9. Rollback

Base commit `56bd44f`. Before each slice goes live (§9.1): the localStorage store is already copied once by A2's backup key; slices 2–4 never rewrite existing quote fields except `pics` and `edited` on a quote he edits. IndexedDB records are only added (R37), so a revert leaves them unused, not lost.

## 10. Objections (lead's)

1. **Pictures do not travel as text.** Markdown and the share text carry no image; the bridge to the PC is the zip (R41). Risk: his phone may give neither share nor download of a zip in the home-screen app. Changed on the page: slice 1 is a probe that measures exactly that before any stored data changes. Adopted.
2. **Space and Safari wiping.** Pictures are the first data big enough to matter (a few hundred KB each, U6). Safari may still clear the app's storage (R14). Changed: R45 asks for persistent storage and shows the answer; the zip at Bitti is the backup. Adopted.
3. **"Kaldır" does not delete.** Removing a picture only unlinks it; its bytes stay on the phone. Alternative rejected: an automatic clean-up of unreferenced pictures could delete a real one through a bug, and deletion is his word. Cost: space only. A clean-up screen that shows what it would delete is a later item. Adopted.
4. **A cover follows the book's name.** Editing a title or author moves the book to a new key and the cover does not follow. Alternative rejected: moving covers on edit adds a second write path for a rare case. Adopted; named in R36.
5. **A1 is assumed.** If he meant a gallery per book rather than pictures on a quote, R34 changes. Kept: a picture-only quote with a tag already works as a gallery entry of that book.

## 11. Audit result

Independent design audit (sonnet, 2026-12-09): **pass with changes**. `[OPEN` count 0; D1–D6 confirmed against the code. 11 findings: 1, 2, 3, 8 must be fixed on the page; 4, 5, 6 need a decision line; 7, 9, 10 nits; 11 found no unnamed departure beyond R35's. Objections 3 and 5 were marked as changing nothing; 5 now carries B1. All findings are answered in §12.

## 12. Amendments after the audit (binding, each also a test)

- **B1 (finding 1) A1 decided under both readings.** R34 adds: a quote with a title, a picture and no text is a gallery entry of its book; in the Kitap view such quotes sit under their book like any other, so "pictures of a book" needs no other structure. Whichever reading he meant, the result on screen is this.
- **B2 (finding 2) How `pics` is written.** `validateInput` takes `input.pics` into `fields.pics`: an array of strings, duplicates removed keeping the first, at most 4. The form sends `pics` only when he added or removed a picture in it (`picsTouched`); otherwise `fields` has no `pics` and the stored value, malformed or not, is kept by `makeQuote`'s `extra`. When the form sends `pics`: a non-empty array sets the key, an empty array deletes the key from the stored quote. `sameFields` treats a missing key and `[]` as equal and compares arrays element by element. Files: `src/format.js` (`validateInput`, R5 text), `src/store.js` (`add`, `update`, `sameFields`).
- **B3 (finding 3) Import accepts picture-only quotes.** The import check accepts an element with empty quote and note when its `pics` is a non-empty array of strings. A reverted app (slice 1 code or older) shows a picture-only quote and exports it as a block without text, but refuses to save it from the edit form ("Alıntı veya not gerekli."); nothing is lost.
- **B4 (finding 4) Zip delivery in two taps.** "Zip" first builds the file ("Zip hazırlanıyor…"), then shows "Paylaş" and, if the page can make a blob link, "İndir"; each calls the platform inside its own tap, so the tap's user activation holds. Any share failure other than a cancel shows "Paylaşılamadı; İndir'i dene" and leaves "İndir" on screen. U7 unknown: whether "İndir" in the home-screen app leaves the app stuck on the file view. Probe: slice 1, same two-tap path as slice 4. If it strands the app, "İndir" is not offered in the home-screen app (only in the browser) and the page returns to audit before slice 4.
- **B5 (finding 5) No silent replace.** Picture records are written with IndexedDB `add`, not `put`; a key collision makes a new id and tries again, at most 3 times, then R40's message. Two tabs changing one quote's pictures: the later save wins for the whole `pics` array, as for every other field of a quote (the store re-reads before each write). Covers use `put` by book key; the later choice wins.
- **B6 (finding 6) Platform facts.**
  - U8 unknown: whether a Blob written to IndexedDB in the home-screen app reads back after the app was closed and reopened. Probe: slice 1 writes one picture to a separate database `notal-deneme`, he closes and reopens the app, the probe reads it back and then removes that test database. The wrapper reopens the database once after any connection error before giving R40's message.
  - The canvas is always the target size (at most 1600×1600), never the photo's size, so the iOS canvas pixel limit is not reached. U9 unknown: whether a very large photo (a panorama) decodes at all. Probe: slice 1 with a panorama; a failure is R40's "Bu görsel açılamadı" for every value.
  - Thumbnails: each `pics` record also stores `thumb`, a JPEG of at most 160 px longest side. Lists and the form show `thumb`; only the full view loads `blob`. Object URLs are revoked when their screen re-renders.
  - Zip size: when the scope's picture bytes exceed 200 MB, "Zip" shows "Zip çok büyük; kitap kitap dışa aktar" and builds nothing.
  - `persist()`: R45 is decided for either answer.
- **B7 (finding 7)** A read error of a picture shows "görsel okunamadı"; a missing record shows "görsel yok".
- **B8 (finding 8) Backup before each slice.** On the first start of shell versions 6, 7 and 8 the app copies the store text to `kitap-alintilari.v1.yedek-s<version>` once, if that key is absent, before any write. Slice 1 writes nothing to the store, so it needs none.
- **B9 (finding 9) Tests added.** Two tabs on one quote's `pics` (later wins); a zip exported twice gives identical entries except time; `persist` called once; the id collision retry with a fake store; duplicate ids in `pics`; import over an existing quote that carries `pics` (the store's quote stays, R33); a picture-only quote through Markdown, JSON export, import and search (search finds it by title and tag); empty scope shows no "Zip". R43 is cut first, then trimmed, so no trailing `-`; a `-2` suffix is raised until the slug is unused in the scope. R38: 1×5000 → 1×1600 (sides never below 1).
- **Probe result (slice 1, his phone, 2026-12-09).** His words: *"Telefonda denedim, hepsi çalışıyor"*. Read as: the photo is upright (U3), his library photo decodes (U4, U9), the share sheet takes the zip (U1), "İndir" does not strand the home-screen app (U2, U7), and the picture written to `notal-deneme` reads back after the app was closed (U8). The answer of `persist()` was not reported; R45 is decided for either value. No rule changes, so slice 2 starts without a new audit (§5.12).
- **B11 (slice 2 writer, lead's decisions).** The thumbnail is shrunk from the already-shrunk picture (one decode of a large photo). The form always passes its pictures to validation, so a picture-only quote edited without touching its pictures still passes; the saved fields carry `pics` only when he changed them (B2). A stored `pics` with more than 4 ids (only possible by import) shows its first 4; if he removes one in the form, the form's list (at most 4) is written and the ids beyond 4 are unlinked; their pictures stay in the store (R37). "Görsel ekle" is added to an open form when the picture store has opened, without a re-render, so a field keeps its focus.
- **B12 (slice 3 writer, lead's decisions).** A failed "Kaldır" on a cover says "Kapak kaldırılamadı" and changes nothing. A cover slot that could not be read opens the full view with "görsel okunamadı" and still offers "Değiştir" and "Kaldır". A `covers` record whose `pic` is not a string counts as no cover ("+ Kapak"); setting a cover replaces it. In Biten kitaplar the full view offers "Değiştir" and "Kapat" only.
- **B13 (slice 4 writer, lead's decisions).** A picture missing from the store (or unreadable, or a cover whose picture is gone) is left out of both the zip and `notal.md`, so the Markdown never links to an absent file, and is counted in "n görsel bulunamadı"; `notal.json` keeps the full `pics`. A picture id that is not a safe file name (letters, digits, `_`, `-`, at most 64 characters) is not read and counts as missing, so an imported id cannot become a path in the zip. No Zip button when the picture store cannot be opened (R40). The zip's file name is shown above its own Paylaş/İndir buttons, apart from the text export's Paylaş. R43's order is B9's: cut to 40, then trim.
- **B14 (slice 4 review, finding 3).** The zip holds every picture's bytes and then a second buffer of the same size, so B6's 200 MB cap meant about 400 MB of memory on the phone, enough for iOS to stop the app. The cap is 80 MB of picture and cover bytes (about 250 shrunk photos); above it the message of B6 stands. A synchronous throw from `navigator.share` takes the same failure path as a rejected share.
- **B10 (finding 10)** Slice 2's rollback also says: a reverted app exports a picture-only quote as an attribution line with no quote text.

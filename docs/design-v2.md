# Design page — NotAl v2: reading books, closing a book, list views

> **Türkçe özet.** Kitaplar artık bir durum taşıyor. İlk alıntıyla kitap "okunuyor" durumuna geçer, sen "Bitti" deyince "bitti" olur.
> Yeni ekranında okuduğun kitaplar tek dokunuşluk düğmeler olarak çıkar; son kullandığın kitap formda hazır gelir.
> Biten kitabın notları telefon listesinden kalkar ama silinmez. Bitti anında o kitabın notları dışa aktarılır, PC'ye sen gönderirsin.
> Liste dört görünüm alır: Notlar, Kitap, Tarih, Etiket. Kayıt biçimi sürüm 2'ye geçer, eski alıntılar olduğu gibi kalır.

Owner's words (FEL-11, 2026-12-09):
*"bazen 2-3 kitap aynı anda okuyorum, bunlar arasından kolayca seçim yapabilmeliyim not alırken"* ·
*"İlk notla kitap okuma statüsüne geçer, ben tamamlandı diyene kadar not alımı için açık kalır, tamamlandı dersem, kitap okundu statüsünü alır"* ·
*"Liste kısmında bir kaç farklı görünüm olmalı, biri böyle notlara göre kırılır, kitaba göre kırılır, tarihe göre (ay ve gün) kırılır, gruba göre kırılır vs vs"* ·
*"Kitap kapandıktan sonra o kitaba ait notların görünmesine gerek yok, PC de yaşarlar"*.

Path: full (code-procedure §1.7: stored file format change). Estimate: about 4 hours in total, 3 slices.
Base: design page v6 of root O181 (`C:\Claude Projeler\system\jobs\O181-kitap-alintilari\tasarim.md`), rules R1–R25 stay in force except where a rule below replaces a part, named.

## 1. Built

1. A book list in the store, with a status per book.
2. Reading-book chips on Yeni and a prefilled current book.
3. A "Bitti" action per book, with an export of that book's quotes at the same moment.
4. Four list views.
5. A "Biten kitaplar" screen in Ayarlar with export and reopen.

## 2. Not built

- No automatic transfer to the PC. The bridge is the export at closing (share sheet or copy). The PC importer is Job B of the root's page, a separate job.
- No deletion of a closed book's quotes from the phone. Hiding only.
- No book cover, rating, reading progress or page count.
- No other grouping than tag for "gruba göre" (see objection 2).

## 3. Data, with measured source

- Quote object: R1, unchanged, measured in `src/format.js` `KEYS` and the store test fixtures.
- Store today: `{"version":1,"quotes":[...]}` in `localStorage` key `kitap-alintilari.v1` (measured in `src/store.js`). His phone holds at least one quote (his screenshot, 2026-12-09 12:41: "Anlam Haritaları · Jordan B. Peterson · s. 115").
- Book identity: R20 `key(title)` + `key(author)`, measured in `src/books.js` `bookKey`.

## 4. Rules

**R26 Store v2.** Stored value `{"version":2,"quotes":[...],"books":[...]}` under the same key. A book: `{"title","author","status","opened","closed"}` in this key order; `status` is `"reading"` or `"done"`; `opened` and `closed` are `YYYY-MM-DD` (`closed` is `""` while reading). One book per R20 identity; title and author kept as last saved. Reading version 1: books are derived, one per distinct identity, status `reading`, `opened` = earliest quote date of that book; the next write stores version 2. A version above 2 is "newer" (R1 behaviour, R23 text). Replaces the version number of R1 and R23 only.
Example: v1 store with 3 quotes of 2 books → v2 with the same 3 quotes and 2 books, both reading.

**R27 Status changes.** Saving a quote whose book is new adds the book as `reading`, `opened` = the quote's date. Saving a quote into a `done` book reopens it (`reading`, `closed` `""`) and the message line says "Kitap yeniden açıldı: <Başlık>". Editing a quote's title or author to another book follows the same rule for the target book; the source book stays even with zero quotes and is not shown while it has none.

**R28 Picking the book on Yeni.** Under the form, directly above Kaydet, a chip row lists every `reading` book that has at least one quote, most recently saved first, label = title (R20 "Başlık (Yazar)" when two reading books share a title). Tapping a chip fills title and author. The chip of the book in the form is highlighted. A new form starts with the book of the last saved quote if that book is still reading, else empty. The row is hidden while the keyboard is open (title/author suggestions R16 take that place). Replaces nothing; R17 (c) and (e) hold.
Example: he saved into "Anlam Haritaları"; the next new form already reads "Anlam Haritaları / Jordan B. Peterson"; tapping "Suç ve Ceza" switches both fields.

**R29 Closing a book.** In the Kitap view, each reading book's header has a "Bitti" button. It opens a bottom sheet: "<Başlık> bitti olarak işaretlensin mi? Notları telefondaki listeden kalkar, silinmez." with "Bitti, dışa aktar" and "Vazgeç" (both bottom buttons, R17 f). "Bitti, dışa aktar" sets `done`, `closed` = today, then opens the export modal scoped to that book's quotes (Markdown default, JSON available).

**R30 What a done book hides.** Quotes of done books are not in any list view, not in search results, not counted in "n alıntı", not in R28 chips and not in R16 suggestions. They stay in the store and in the raw export.

**R31 Biten kitaplar.** Ayarlar gets the row "Biten kitaplar (n)". It opens a screen listing done books, most recently closed first: "<Başlık> — <Yazar> · <n> not · <closed as 9 Aralık 2026>", each with "Dışa aktar" (export modal scoped to that book) and "Yeniden aç" (status reading). Nothing on it deletes.

**R32 List views.** A chip row in the Liste dock: "Notlar · Kitap · Tarih · Etiket". The choice is kept in `localStorage` key `notal.view` (not part of the data). Search (R6) and tag filter (R7) apply first, then the view groups what is left.
- Notlar: one list, newest first (date, then id, descending). Today's behaviour.
- Kitap: a header per book in R8 order: "<Başlık> — <Yazar> · <n>" plus "Bitti"; its quotes by date then id, ascending.
- Tarih: a header per month "Aralık 2026", inside it a subheader per day "9 Aralık"; newest month and day first; quotes newest first.
- Etiket: a header per tag (fold-dedup, R8 order); a quote with two tags shows under both; quotes without tags under "Etiketsiz", last.
Export (R8) takes the quotes the view lists, each once.

**R33 JSON export and import.** JSON export writes version 2 with the quotes in scope and the books those quotes belong to. Import reads version 1 or 2 files: quotes as today (R1 normalisation), books of the file applied only for identities the store does not have yet; a book the store already has keeps its status.

## 5. Failure behaviour

R23 stays. A failed write while closing a book leaves the status unchanged and shows "Kaydedilemedi: yer yok; dışa aktar". An older cached app (v1 code) meeting a v2 store shows "Kayıt sürümü yeni; uygulamayı güncelle" and writes nothing (R1), so data is safe during a service-worker update.

## 6. Tests

Unit (node --test): v1→v2 derivation; R27 new/reopen/move; R28 chip order and prefill choice; R30 filters; R32 grouping for each view including a two-tag quote, an untagged quote and two days of one month; R33 import keeps an existing book's status; newer-version guard at 3. UI on his phone after each slice: pick a book by chip, close a book, see it in Biten kitaplar, reopen.

## 7. Slices

1. Data: store v2, books module, migration, R27, R30, R33, tests. No visible change except that nothing breaks.
2. Yeni: R28 chips and prefill; R27 message.
3. Liste and Ayarlar: R32 views, R29 closing, R31 screen.

## 8. Rollback

Each slice is one or more commits; `git revert` and a push restore the previous site. Data: before slice 1 goes live he exports JSON once (Ayarlar → Dışa aktar). A reverted v1 app meets the v2 store and refuses to write (R1); the fix then is a v1 build that reads v2 by dropping `books`, kept as a one-line branch of `parseStore`.

## 9. Objections (lead's)

1. "PC'de yaşarlar" has no automatic path: the phone app has no server and must not get one (R11). Cut: the export at closing is the bridge; the PC side is Job B. Risk: if he skips the share at closing, the notes live only hidden in Safari storage, which R14 says can be wiped. The closing sheet therefore always opens the export.
2. "gruba göre" is read as tag (etiket), the only grouping the data has. If he means a collection of books (for example "felsefe okumaları"), that is a new field and a later item.
3. "vs vs" is not built: four views are listed; another view is a later item.
4. Hiding instead of deleting: chosen because deletion needs his word each time (§9) and the data is small.

## 9b. Late wishes (next items, not in slices 1–3)

- **Slice 4 — pictures** (his words: *"Kitabın kapak resmi iyi"*, *"ayrıca kitabın içinden görselleri resim olarak koyarım"*). A cover photo per book and pictures attached to a quote, taken with the phone camera, shrunk on the phone, stored in IndexedDB (localStorage is too small), never fetched from the internet (R11). Lead's objection: pictures do not travel in Markdown or the share text; moving them to the PC needs a file share (`navigator.share({files})`) or a zip, measured on the phone first. Needs its own design page before work.

## 10. Audit result

Independent design audit (sonnet, 2026-12-09): **pass with changes**. 11 findings; 1–3 and 9 must be fixed on the page, 4–8 need a decision line. All are answered in §11.

## 11. Amendments after the audit (binding, each also a test)

- **A1 (finding 1) Books survive every write.** The store carries `{quotes, books}` through every commit; `serializeStore(quotes, books)` writes version 2; save, edit, import and the unchanged-edit path keep `books` and any unknown top-level key. Test for each path.
- **A2 (finding 2) Rollback gate.** Slice 1 is not pushed before he has exported JSON once from Ayarlar on the phone and said so. A revert loses the status data only; quotes stay in storage and the reverted v1 app refuses to write a v2 store (R1), so the export plus a fresh import is the restore. Test: v1-shaped reader on a v2 value returns "newer".
- **A2, changed by his word** (*"sen al yedeği bunlarla uğraştırma beni"*, FEL-11): the manual export gate is dropped. Instead the store copies the version 1 text once to `kitap-alintilari.v1.yedek-surum1` on the phone before its first version 2 write, and never overwrites that copy. It guards against a fault in the migration code, not against Safari wiping storage (R14 stays).
- **A3 (finding 3) Full backup includes done books.** Ayarlar gets "Tüm kayıtları dışa aktar" (JSON and Markdown, every quote and every book, done included). Liste "Dışa aktar" stays scoped to what the view shows. R14's backup advice points at the Ayarlar export.
- **A4 (finding 4) The books array holds status only.** A book entry is `{"key","status","opened","closed"}` with `key` = R20 key of title and author joined by `\u0000`; title and author shown are those of the book's most recently saved quote. A book with zero quotes is never shown and is dropped at the next write. Replaces the book shape of R26.
- **A5 (finding 5)** A book with zero quotes has no header, so "Bitti" on an empty book cannot occur.
- **A6 (finding 6)** Saving into a done book through a typed title reopens it with the message line of R27. Accepted on purpose; tested.
- **A7 (finding 7)** Hiding the chip row while the keyboard is open is a phone check, not a unit test. Without `visualViewport` the row is always shown.
- **A8 (finding 8)** An empty v1 store migrates to `books: []`. A v1 element skipped as unreadable derives no book. Migration happens in memory; the store is written as v2 only at the next save.
- **A9 (finding 9) Import and status.** An imported book's status applies only when the store held no quote of that identity before the import; otherwise the store's status wins. The result line reads "<n> alıntı eklendi" and, when some went into done books, "; <m> tanesi biten kitaplarda".
- **A10 (finding 10) Chips.** At most 4 reading-book chips, most recently saved first, wrapping (no horizontal scroll, R17 d). R16 suggestion chips show only while title or author has focus, so the two rows never compete.
- **A11 (finding 11)** A quote without a real date groups under "Tarihsiz", last. An Etiket header uses the case of the tag's most recent use. If `notal.view` cannot be read or written the view is Notlar. The "benzer sonuçlar" label of R6 pass 2 shows above any view. In the Kitap view the header count is the matching quotes; "Bitti" always closes the whole book and its sheet names the full count.

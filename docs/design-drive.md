# Design page — NotAl uploads its zip to his Google Drive by itself (v2)

> **Türkçe özet.** Telefonda bir alıntı kaydettiğinde, düzenlediğinde ya da bir kitabı kapattığında
> uygulama, bütün kayıtlarının zip'ini kendiliğinden senin Google Drive'ındaki `NotAl` klasörüne
> yollar. Arada senin Google hesabında çalışan küçük bir köprü durur (Apps Script); telefonda
> Google girişi yoktur. Köprüyü bir kez sen kurarsın: hazır kodu yapıştırıp yayınlarsın, verdiği
> adresi telefonda Ayarlar'a yapıştırırsın, telefonun gösterdiği anahtarı köprüye yazarsın.
> Drive'da gün başına tek dosya kalır (`notal-oto-2026-12-10.zip`); aynı gün yenisi gelince eskisi
> Drive çöpüne gider (30 gün orada durur). Ayarlar'da "Drive: son gönderim …" satırı görünür;
> internet yoksa ya da telefon kilitlenirse uygulama bir sonraki açılışta yeniden dener. PC'de
> Google Drive masaüstü uygulaması klasörü indirir; "notal al" en yeni zip'i kopyalayarak alır,
> Drive'dan hiçbir şey silmez. Elle paylaşım olduğu gibi kalır.

Owner's words (FEL-12, 2026-12-10): *"Ben sürekli zip paylaşmak istmeiyorum , önce zip i telefona kaydeet sonra pc ye gönder bunlar uzun"* · offered A (one tap) and B (automatic): *"B: Tam otomatik"* · after the OneDrive measurement: *"Drive a koyalım"* · offered a bridge (Apps Script) or direct Drive with a tap about every hour: *"1: Apps Script köprüsü"*. Decision K-014.

Path: full path (code-procedure §1.6 v1.8: more than three files; data leaves the machine, by his word above). Size: 3 slices; no duration is stated (conduct §3 v1.93, his word FEL-12).
Base commits: `kitap-alintilari` `main` `3bb8540`; `felsefem` `8222f5d`.
Files read: `app.js` (export modal 632–738, `ayarlar` 539–566, `save` 436), `src/zipexport.js`, `sw.js`, `shell.json`, `README.md`, `docs/design-v2.md` R11/§83, `docs/design-isbn.md` R61/R67, `.claude/skills/notal-al/SKILL.md`, `pc/lib/merge.mjs` (ledger 157–176, re-import 490–498).
v2 answers the design audit (§8); its findings are cited as B1–B14.

## 1. Goal

He writes quotes on the phone and does nothing else; at the PC, "notal al" finds them. No share sheet, no save-to-phone step, no sign-in on the phone.

## 2. Not in scope

- Any lookup or upload other than the bridge; any Google sign-in on the phone.
- Deleting files from Drive or from `resources/notal/` (his, by hand; a pruning plan is a later item, B3).
- Downloading from Drive to the phone, or two-way sync.
- Removing the manual export (stays as it is, the fallback).
- Background upload while the app is closed (iOS gives a home-screen app no background run).
- Job C (paused).

## 3. Data, with measured source

- D1. The zip: `buildZip` (`src/zipexport.js` 94) with all quotes and books, the same as Ayarlar's full export; its contents are what `notal-al.mjs` already reads (design-pc-import D1). One real zip with one quote and one cover: 114 734 bytes (`resources/notal/`). `makeZip` stamps the export time in every entry, so equal data gives a new md5 each time (B3): sends happen only on change (R83).
- D2. Re-import (`pc/lib/merge.mjs`): a full zip imported again appends only quote ids the note lacks; a deleted quote's id stays in the ledger (420) and is not re-added; an edited quote appears once in the change report (494); a renamed book gives `kismi`, the zip stays in `inbox/`, and every later full zip hits the same case until the note's `notal` line is fixed (B4; skill step 7 already says what to tell him). The ledger reads every kept zip on every run (157–176), so `resources/notal/` grows by one full library per import run (B3).
- D3. Network today: only `Bul` to openlibrary.org (README; design-isbn R61, R67). `index.html` has no Content-Security-Policy. `sw.js` 33–40 handles every GET, cross-origin ones included (B10).
- D4. Bridge platform (Google Apps Script web app, "execute as me", "anyone"): `doPost(e)` gets the body in `e.postData.contents`; it answers through a 302 to `script.googleusercontent.com`. A `fetch` POST with `Content-Type: text/plain` and no custom header is a CORS simple request. `DriveApp.File.setContent` is text-only and would corrupt a zip (B1), so no file is updated in place. **Unmeasured** (A1, A3): that the answer is readable from his home-screen app; the POST size ceiling and the bridge's time for a large body. General figures only: about 50 MB per POST, 6 minutes per run.
- D5. PC: Google Drive for desktop is installed (`C:/Program Files/Google/Drive File Stream`, 134.0.1.0) but not running and not mounted today (no drive letter, no process; measured 2026-12-10). Its folder path is measured once he has signed in (A2). **A2 measured (2026-12-10):** Drive for desktop mounts as `G:` ("Google Drive") and the folder is `G:/My Drive/NotAl/`, holding `notal-oto-2026-12-10.zip` (753 531 bytes).
- D6. OneDrive was dropped: a personal Microsoft account can no longer register an app without a directory (Microsoft breaking-changes page, June 2024).

## 4. Rules

- R80. **Bridge.** `bridge/Code.gs` in this repo, with no URL, key or name of his (the privacy scan runs on it; fixtures use fake values, B11). `doPost` takes JSON `{ key, name, data }` or `{ key, olcum: data }`:
  - key compared in constant time with the script property `NOTAL_KEY`; wrong → `{ ok: false, why: 'anahtar' }`.
  - `name` must match `^notal-oto-(\d{4}-\d{2}-\d{2})\.zip$` and its date must be today or yesterday in the script's time zone (Europe/Istanbul) (B6).
  - `data` is base64; decoded bytes must start with `PK\x03\x04` and be at most the cap of R84 (B1).
  - Folder: on first use the bridge creates `NotAl` in his Drive root and stores its id in the script property `NOTAL_FOLDER`; afterwards it opens it only by that id, never by name (B7). If that id is not found or the folder is in the trash, it answers `klasor` and writes nothing; it never re-finds or re-creates the folder itself, the stored id stays, and recovery is his (delete `NOTAL_FOLDER`, `docs/kurulum-drive.md`).
  - Write: create the new file, then move any older file of the same name in that folder to Drive's trash (kept 30 days: the earlier version stays recoverable, B1, B6). The folder step and the write run under the script lock (`waitLock(30000)`), so two posts at once never leave no live file or two folders; a lock not taken in time answers `mesgul` and writes nothing.
  - Answer `{ ok: true, bytes }`, or `{ ok: false, why }` with `why` in `anahtar` · `ad` · `tarih` · `zip` · `boyut` · `istek` (a body that is not a JSON object, or a field of the wrong type) · `mesgul` · `klasor`.
  - `olcum` (A3): decodes and counts, writes nothing, answers `{ ok: true, bytes, ms }`.
  - `doGet` answers `{ ok: true, notal: 1 }`.
  - The script touches nothing in his Drive except that folder.
- R81. **Setup, his steps, once.** script.google.com → new project → paste `Code.gs` → Project settings → Script properties → `NOTAL_KEY` = the key the phone shows (R82) → Deploy as web app, execute as me, access anyone → allow his own script on Google's "unverified app" screen → copy the `/exec` address into the phone. Written in Turkish in `docs/kurulum-drive.md`. The key also lives in the script's properties, so after a lost phone setting he copies it back from there (B8).
- R82. **Settings on the phone.** Ayarlar gets a "Drive yedeği" section: address field, key line with a copy button, `Dene`, status line. The key is made on the phone (24 characters from `[A-Za-z0-9]`, `crypto.getRandomValues`), shown for copying, stored with the address in `localStorage` under `notal.drive`, plus a flag `notal.drive.kuruldu`. Neither appears in any export, zip or JSON. Empty address = off, nothing is ever sent.
- R83. **When it sends.** A change = a quote saved, edited or deleted; a book closed or reopened. 20 s after the last change (one timer). Also when the app opens or comes back to the foreground (`visibilitychange` to visible), if a change is newer than the last good send: a frozen timer or a send cut off by locking is caught here (B9). Never two sends at once; a change during a send gives exactly one more send after it.
- R84. **What it sends.** The full zip (D1) named `notal-oto-<local YYYY-MM-DD>.zip`, base64, in one POST, `credentials: 'omit'`, `referrerPolicy: 'no-referrer'`. Timeout 60 s plus 10 s per MB, at most 300 s. Cap: 30 MB of zip until A3 measures the ceiling, then the measured value minus a quarter; the number lives in one constant. Over the cap: not sent (B2).
- R85. **Status line**, the full list (B12): `Drive yedeği kapalı` · `Drive: son gönderim 10 Aralık 14:32` · `Drive: gönderildi (doğrulanamadı)` (only if A1 fails, Objection 4) · `Drive: gönderilemedi (bağlantı yok), sonra denenecek` · `Drive: anahtar reddedildi` · `Drive: köprü reddetti (<why>)` (any `why` of R80 but `anahtar`: `ad` · `tarih` · `zip` · `boyut` · `istek` · `mesgul` · `klasor`) · `Drive: zip çok büyük (<n> MB), elle paylaş` · `Drive: ayar kayboldu, adresi ve anahtarı yeniden gir` (flag set, setting gone, B8). Failures retry only on the next R83 trigger; no loop. Nothing on the main screens.
  - `Drive: kayıt okunamadı, gönderilmedi`: the store reads as `corrupt` or `newer` (not `ok`), so no request is made and no state is written; the pending change stays pending for a later good trigger.
- R86. **Dene.** A GET probe; shows `Bağlantı tamam` or the reason. Writes nothing.
- R87. **Shell.** `sw.js`: a request to another origin is not intercepted (early return, B10). Shell version 12 in `shell.json`, `sw.js`, `app.js`; README's network line becomes "Bul: openlibrary.org, ISBN only; Drive yedeği: his own Apps Script address, the full zip".
- R88. **PC, "notal al".** A second source next to Downloads: `<Drive folder>/NotAl/notal-oto-*.zip`, its path recorded in `shared-references/makine.md` by the root once measured (A2); until then the skill names it as missing in one line.
  - Only the **newest** `notal-oto-*` file is taken per run: each is a full copy, so older ones add nothing (B3, B4).
  - It must be unchanged in size and time for 60 s and pass `--dry-run` read in place, before it is **copied** (never moved: a move out of a sync folder deletes it from Drive) into `inbox/` (B5).
  - A file whose md5 is already in `inbox/` or `resources/notal/` is skipped. A file that fails the dry run is not copied and is named in the reply.
  - The rest of the skill is unchanged; the dry run's quote counts are shown as today, so a drop or a stranger's quotes are visible before the real run (B6).

Named departures: design-v2 R11 ("no server") and the phone freeze of K-012 are lifted for this one feature by K-014. The bridge is his own script in his own account, not a server of this app.

## 5. Objections (lead's)

1. **Gain is small against what is added.** One tap saved; added: a key on the phone, a script in his account, a status to watch. He chose it knowing this (K-014).
2. **A leaked address and key let someone write a forged zip** for today or yesterday into that folder, which "notal al" would import as quotes (B6). Limits: nothing can be read or deleted through the bridge; the replaced file stays in Drive's trash; the dry run shows counts before the real run; the key is changed by writing a new one on the phone and in the script.
3. **Storage grows.** Drive: one file per active day, about 0.1 MB now, more with pictures. `resources/notal/`: one full library per "notal al" run, and the ledger reads all of them each run. Accepted now; a pruning item later, with his word.
4. **A1 may fail.** If the home-screen app cannot read the bridge's answer, the send falls back to `mode: 'no-cors'` and the status says `gönderildi (doğrulanamadı)`; the PC import is then the only check.
5. **Large libraries.** A library over the cap never uploads; the status says so and the manual export stays. Cellular sends of many MB may time out; they retry at the next trigger.
6. **Google may change Apps Script terms**; the manual export stays as the fallback.

## 6. Slices

1. **Bridge, probe and measurement.** `bridge/Code.gs`, `docs/kurulum-drive.md`, Ayarlar section with address, key, `Dene`, and the `sw.js` early return (R80–R82, R86, R87). He installs the bridge. On his phone: `Dene` says `Bağlantı tamam` (A1); a hidden measurement row sends `olcum` bodies of 1, 10 and 40 MB, on Wi-Fi and on cellular, and the results are recorded here (A3). R84's cap is set from them. Old way: everything else unchanged.
2. **Automatic send** (R83–R85). On his phone: save a quote, wait 20 s, the Drive file appears; save, lock the phone at once, unlock: the send happens; airplane mode gives the retry status; a second send the same day leaves one file and one in the trash.
3. **PC side** (R88). He signs in to Google Drive for desktop (A2, his step); the root records the path in `makine.md`; "notal al" copies and imports a real `notal-oto-*` zip.

Rollback: each slice is one commit in `kitap-alintilari`, reverted alone; slice 3 also one commit in `felsefem` (skill). On the phone, clearing the address turns the feature off without an update. The bridge is removed by him in script.google.com.

## 7. Test

- Node, phone side: name and local date; key length and alphabet; `notal.drive` never in `toJson`, the zip or the Markdown; base64 round-trip of a fixture zip; three changes give one send; a change during a send gives exactly one more; `visibilitychange` with a pending change sends; offline and timeout give the retry status and no loop; over the cap is not sent and says so; empty address sends nothing (fetch fake never called); lost setting with the flag set gives the R85 line; the timeout formula; `sw.js` leaves a cross-origin request alone.
- Bridge (`Code.gs` run in Node with fakes for `DriveApp`, `PropertiesService`, `ContentService`, `Utilities`): wrong key; bad name; `../` and `/` in the name; a date two days old or tomorrow; data not starting with `PK`; over the cap; a real fixture zip written and its md5 equal after the round trip; second write of the same name leaves one file and trashes the old; folder found by stored id, not by name, with a decoy `NotAl` elsewhere; `olcum` writes nothing.
- PC: newest-only choice among three `oto` files; a file changing size within 60 s is not copied; a truncated zip fails the dry run and is not copied; md5 skip; a renamed book, a deleted quote and an edited quote across two daily zips (B4).
- Privacy scan passes with `bridge/` and the fixtures; full suite stays green (277 before).
- On his phone: A1 and A3 in slice 1, the send in slice 2. On the PC: A2 and a real import in slice 3.

## 8. Audit results

Design audit, separate agent (Sonnet), 2026-12-10, read-only, verdict "pass with fixes" (B1 and B2 to settle before slice 2). Apps Script and iOS facts in it came from general knowledge, unmeasured, and are carried as assumptions A1 and A3. All fourteen taken into v2: B1 no in-place update; new file plus trash; `PK` and size checks; md5 round-trip test · B2 measurement in slice 1; cap from it; over-cap status · B3 growth stated, newest-only on the PC, sends only on change · B4 rename, delete and edit tested; newest-only · B5 60 s stability and dry run before copy · B6 date window, trash keeps the old file, dry-run counts, constant-time compare; Objection 2 rewritten · B7 folder by stored id · B8 lost-setting status, key recoverable from the script · B9 foreground trigger; lock test; timeout by size · B10 `sw.js` early return · B11 fake fixture values · B12 full status list · B13 large-body time in A3 · B14 key and probe kept, both cheap.

**Slice 1 code review.** Writer Opus, five commits `52b0308`..`c4048a3`, suite 277 → 312. Reader 1 (Sonnet), range `8aee4eb..c4048a3`: PASS, nine low findings. Fixed before he installs the bridge (a later bridge change means a reinstall): 7 concurrency → script lock, `mesgul` (`623eec3`); 8 missing or trashed folder → `klasor` (`48bdbe7`); suite 320. Reader 2 (Sonnet), fix range `e0e492a..48bdbe7`: PASS, five low (orphan folder if the property write fails; HTML page if the trash step throws; `isTrashed` of a folder under a trashed parent; `getScriptLock` outside the try; phone `WHY` list).
Queued for slice 2 (low, §8.14): the R61 test in `test/isbn.test.js` counts the one `net` fetch in `app.js`, so a new send through `net` passes unnoticed; give the send its own guard test · `src/drive.js` `WHY` list lacks `mesgul` and `klasor` · `driveSection` UI is tested by source matching only · `makeKey` throws if `crypto` is missing (not on https) · the 40 MB measurement may use about 250 MB on the phone; it runs only on his tap · `validUrl` refuses Workspace-style addresses (personal account assumed).

**A1 measured (2026-12-10, FEL-12).** On his first install the deployed version had no code ("doGet" not found) and the phone said `Bağlantı kurulamadı`; after a new version was deployed, the address in a private PC window answered `{"ok":true,"notal":1}` and his home-screen app's `Dene` said `Bağlantı tamam`. His words: *"{"ok":true,"notal":1} görünüyor, telefonda bağlantı tamam"*. A1 holds: the bridge's answer is readable from the home-screen app; Objection 4's no-cors fallback is not needed.

**A3 measured (2026-12-10, FEL-12, his phone, `olcum`, round trip).** Wi-Fi: 1 MB 6.3 s · 10 MB 48.0 s · 40 MB `Bağlantı kurulamadı` (about 53 MB of base64; over the web-app request limit, most likely). Cellular: 1 MB 8.4 s · 10 MB `Bağlantı kurulamadı` (a network failure, not the timeout, which would read `Zaman aşımı`). His words: *"10 MB 48,0sn, 40 MB bağlantı kurulamadı yazdı"* · *"Hücreselde 1 MB 8,4 sn, 10 MB kurulamadı :O"*. Decision by R84: highest measured success 10 MB minus a quarter, **cap 7.5 MB of zip** (`7.5 * 1024 * 1024` bytes, one constant). A send of several MB on cellular may fail; it retries at the next R83 trigger, and on Wi-Fi it passes. Today's zip is about 0.1 MB. The measurement row has done its job and leaves in slice 2.

**Slice 2 code review.** Writer Opus, commits `a5a9f06`..`c223b40`, suite 320 → 337. Reader (Sonnet), range `2700070..c223b40`: PASS, six low. Fixed before going live: a store read as `corrupt` or `newer` could upload an empty or partial zip over the day's good file → send only when the store is `ok` (`6689a6b`, suite 338); fresh reader (Sonnet), range `c223b40..6689a6b`: PASS. Left low (§8.14): a phone east of Istanbul just after midnight gets `tarih` for a few hours · two open tabs may both send (bridge answers `mesgul`, retried) · each send reads all pictures before the size check · `HTTP undefined` on a hand-edited state · `backupOnce` adds one store copy per shell version (older than this job) · the `okunamadı` line stays until the next attempt.

**Slice 2 live (2026-12-10, FEL-12).** Shell 13 pushed and served. On his phone the setting read `kapalı`: the address field was empty in the home-screen app; he typed it and saved. Saving an address records no change, so the first send came after his next save (R83 as written). Status `son gönderim 10.12.26 13:18`; Drive holds `notal-oto-2026-12-10.zip`, 753 503 bytes, created 10:18:37 UTC, in the `NotAl` folder (read with the Drive connector). His words: *"son gönderim 10.12.26 13:18"*. Not yet seen: the lock test, a same-day second send leaving one file plus one in the trash.

**Slice 2 phone tests seen (2026-12-10).** Edit, Güncelle, phone locked at once: status `13:22` after unlock (his words: *"güncelledim, kilitledim, saat 13:22 oldu"*). Drive (connector): one live `notal-oto-2026-12-10.zip`, 753 531 bytes, created 10:21:04 UTC; the 10:18 file is in the trash (trashed 10:21:05). One live file per day plus the old one in the trash: R80 holds on Google. Airplane-mode retry line not tried.

**Slice 3 code review.** Writer Opus, commits `d0bd796` (tool `pc/notal-drive.mjs`, logic `pc/lib/drivepick.mjs`, `test/pc-drive.test.js`) and `b5e3c6c` (A2, README); felsefem `8abb44e` (skill `notal-al` step 0). Suite 338 → 350. Reader (Sonnet, FEL-13), ranges `47ed58f..b5e3c6c` and felsefem `8222f5d..8abb44e`: PASS WITH NOTES, 350 of 350 pass; none of the five fail criteria met (Drive read only; copy md5-checked, own temp copy removed on mismatch; newest only, anchored name; 60 s rule; md5 skip against `inbox/` and `resources/notal/`). Writer departures accepted: `NOTAL-DRIVE {json}` line · state `aday` for a plan run · `kopya-bozuk` also for a failed write, rename or no free name · step 0 skipped for "notal al <dosya>".
Queued (§8.14), not fixed: **medium** the date in the name is matched, not validated, so a stray `notal-oto-2026-99-99.zip` wins the pick (reader reproduced it; the dry run is the only guard) · **medium** stability is mtime age only, size is never re-read, though R88 says size and time; on the Drive mount mtime can be the cloud time, so a file still hydrating can look old (dry run and md5 are the net) · low: `readFileSync` and `mkdirSync` outside a try, so an unreadable Drive file ends with no `NOTAL-DRIVE` line · low: the skill names `kopya-bozuk` only for the `--copy` run, though the plan run can return it (no free name), and says nothing of a missing summary line · low: `renameSync` overwrites a final name taken in the window after `existsSync` (then md5-checked) · a killed copy leaves a hidden `.kopya` file in `inbox/`, which the importer ignores.

**Slice 3 real run (2026-12-10, FEL-13).** Drive `G:/My Drive/NotAl` held one file, `notal-oto-2026-12-10.zip`, 753 531 bytes, md5 `cb2787c0319faa2e7a915c4345b7ff64`. Plan: `aday`. Importer `--dry-run` on the Drive file in place into an empty scratch folder: `tamam`, 3 quotes, 1 picture. `--copy`: `kopyalandi`, `inbox/` md5 equal, the Drive file still in place (listing after). Vault dry run and real run: `tamam`, `buyuyen_not` 1, 2 quotes and 1 picture added to `outputs/notlar/kitaplar/anlam-haritalari.md` (md5 `be7971cf…` → `72d02f3a…`, 1 quote → 3); the third quote was already there. Zip kept as `resources/notal/notal-oto-2026-12-10.zip`, md5 equal; two keeper log rows, the first says `kopya`. R88 holds end to end on his machine.

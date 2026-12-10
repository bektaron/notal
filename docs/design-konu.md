# Design page — Job C, part 1: `#konu/` tags on book quotes (v2)

> **Türkçe özet.** Kitap notundaki her alıntının kutusunun son satırına bir konu satırı eklenir:
> `Konu: #konu/zihin` gibi, en çok iki değer. Değerler Felsefem'in kapalı konu sözlüğünden gelir
> (zihin, algı, bellek, bilgi, varlık, etik, estetik). Konuyu Claude seçer, her seçimi cevapta
> kitap, sayfa ve alıntının ilk kelimeleriyle sayar; sen "s. 115 bellek olsun" dersen değişir.
> Hiçbir değere uymayan alıntı etiketsiz kalır ve yeni bir değer önerisiyle sana sorulur; sözlüğe
> yeni değer yalnız senin onayınla girer. Alıntı metni, notun, görseller, sayfa satırı ve özellikler
> değişmez. Gruplama Obsidian'ın kendi aramasıyla yapılır: `tag:#konu/bellek`. "notal al" yeni
> eklediği alıntıları aynı turda etiketler; "notal konu" bütün kitap notlarındaki etiketsiz
> alıntıları etiketler. Çeviri ve notlar arası bağlantı bu işte yok.

Owner's words (FEL-12, 2026-12-10): *"S1 : NotAl PC tarafı devam edecek"* · asked "#konu/ etiketleri mi, vikilinkler mi": *"#konu/ etiketleri"*.

Status: paused before slice 1 by his word, FEL-12, 2026-12-10: *"Şimdilik bekle"*. Nothing built.

Path: full path (code-procedure §1.6 v1.8: more than three files). Size: 2 slices; no duration is stated (conduct §3 v1.93, his word FEL-12). Nothing leaves the machine; no deletion; no money.
Base commits: `kitap-alintilari` `main` `3bb8540`; `felsefem` `8222f5d`. Base note md5: `outputs/notlar/kitaplar/anlam-haritalari.md` = `be7971cfe7f64a542fefe5b00d249664`.
Files read: `pc/lib/render.mjs` (block shape), `pc/lib/merge.mjs` lines 78–103 and 485–500 (block ids, re-import), `.claude/skills/notal-al/SKILL.md`, `system/taxonomy.md` §2–§3, `outputs/notlar/kitaplar/anlam-haritalari.md`, both zips in `resources/notal/` (JSON read).

## 1. Goal

He opens Obsidian, searches `tag:#konu/bellek` and sees every book quote filed under memory, across books. Each quote block in a book note carries its topic as a real Obsidian tag, and an embed of the quote shows it.

## 2. Not in scope

- Translation (Job C's first word). Undefined: the only quote is Turkish. Open question O1, §5.
- Wikilinks between quotes and his thought notes (Job C, part 2, after concept notes exist).
- Generated index pages per topic (search does it; next item if he wants a page).
- Tags in the note's frontmatter `tags:` (one home per tag: the block).
- Any change on the phone (frozen, K-012).
- Changing the vocabulary without his word.

## 3. Data, with measured source

- D1. Block shape (`pc/lib/render.mjs` `renderBlock`, design-pc-import G1): every line of a quote is inside one blockquote (`> `), then one blank line, then `^q-<id>` alone. Lines in order: quote, `— s. <page> · <date>`, `Not: …`, `Etiketler: …` (phone tags), picture embeds.
- D2. Vocabulary: `system/taxonomy.md` §2, closed, seven values `konu/zihin` · `konu/algi` · `konu/bellek` · `konu/bilgi` · `konu/varlik` · `konu/etik` · `konu/estetik`; ASCII only.
- D3. Real data on disk today: one book note, one block, id `20261209t093305z-vvyw`, page 115, note `deneme notu`, phone tags none. Both kept zips hold this same single quote.
- D4. Re-import (`pc/lib/merge.mjs` 490–498): a quote whose id is already in the note is never rewritten; it is reported as changed only when its phone edit time is newer than the ledger's. So a line added on the PC survives every later "notal al"; the change report shows the note's block (with the Konu line) beside the phone's render.
- D5. `noteBlock` (merge.mjs 92) takes the non-blank lines above `^q-`; a Konu line inside the blockquote is part of the block it reads.

## 4. Rules

- R0. **Block** (audit 6). The block of id X = the contiguous run of lines that start with `>`, directly above the single blank line above the column-0 line `^q-X`. Anything else there (no blank line, a non-`>` line inside the run) = block not in D1 shape: the tool refuses it and names it.
- R1. **Line.** One line, the last line of the block: `> Konu: #konu/<v>` or `> Konu: #konu/<v> #konu/<w>`; it matches exactly `^> Konu: #konu/[a-z]+( #konu/[a-z]+)?$`. At most two values, no duplicates; the tool writes them in the row order of `taxonomy.md` §2, whatever order it was given (input `bellek zihin` is written `zihin bellek`). Only a final block line matching that pattern counts as a Konu line; a `Konu:` text anywhere else is quote content, left alone by `--set` and reported by `--check`.
- R2. **Vocabulary** (audit 4, 5). The tool reads the values at run time from the table of `system/taxonomy.md` §2 (rows `` | `konu/<v>` | ``); unreadable file or zero rows → exit 1, no write. Arguments are the short form `zihin`, compared byte for byte against those strings: no case folding, no Unicode normalisation (Turkish `İ`/`ı` fold wrongly, fleet lesson). A quote that fits none stays untagged and is named in the reply with one proposed new value; a new value enters only with his yes and a row in `taxonomy.md` §2 in the same turn.
- R3. **Who decides.** Claude chooses the values from the quote, his `Not:` and his phone tags (a hint only, never mapped by code; phone text cannot carry a live tag, `escapeText` writes `\#`). The reply lists every assignment: book, page, the first eight words, values. His correction by word replaces the line.
- R4. **What is never touched.** The quote text, `— s.` line, `Not:` line, `Etiketler:` line, embeds, the `^q-` line, the frontmatter, other blocks, line endings. The tool's write changes the file by exactly one inserted, replaced or removed line.
- R5. **Already tagged.** A block with a Konu line is skipped by "notal konu"; only his word names a block to re-tag.
- R6. **Words** (audit 1, 3). "notal al": the skill runs `--list` before the real run (step 5b) and again after it; the ids present after and absent before are the new blocks. Step 8b tags those, before step 9's reply, which carries the R3 list. Only on `durum` `tamam` or `kismi` (the books that grew); never on a dry run, `zaten-aktarilmis` or `reddedildi`. "notal konu": every untagged block in `outputs/notlar/kitaplar/*.md`. "notal konu <kitap>": that note only. No change to `notal-al.mjs`.
- R7. **Tool** `pc/notal-konu.mjs`, run from the vault root:
  - `--list [note]` read-only: one JSON line per block: `note`, `id`, `page`, `konu` (array, empty when untagged), `quote`, `not`, `etiketler`; a block not in R0 shape is listed with `fault`.
  - `--set <note> <id> <v> [<w>]`: validates R0–R2, inserts or replaces the Konu line, prints md5 before and after. Exit 1 and no write on any fault.
  - `--clear <note> <id>`: removes the Konu line of that block (rollback, his correction "konusuz kalsın").
  - `--check`: every book note; faults: a value outside R2, more than two, duplicate, wrong order, a `Konu:` line not in R1's place, a block not in R0 shape, the same id in two notes; exit 1 with the faults listed. Same validator as `--set`.
- R8. **Log.** A tag write is not a file move: no keeper-log row. The session log records count and md5s.

**Named departures** (audit 2, 10):
- `notal-al` SKILL.md line "Never: edit or delete a quote block in a note" becomes: "Never: edit or delete a quote block in a note, except its Konu line through `notal-konu.mjs` (K-013)."
- `design-pc-import.md` R53/G1 and its "not in scope" line said the `#konu/` axis stays closed to the importer. It still does: the importer writes no Konu line. The line comes from this tool only. An amendment line is added there pointing here.
- `guncelleme` is not moved by a tag write (render.mjs 58, merge.mjs 539 move it when a block is appended). Reason: a topic is filing, not new content; the date keeps meaning "last quote added".
- K-013 records these departures with his answer.
- Accepted (audit 8): for a tagged quote later edited on the phone, the import report shows the note's block with its Konu line beside the phone's render without it. Report only; nothing is written. A test pins it.

## 4b. Storage and failure

- Storage: the line lives in the book note only. No ledger, no sidecar file.
- Reuse from `pc/lib/merge.mjs`: `splitLines` (per-line EOL kept, mixed CRLF/LF safe), `parseNote`, `noteIds`, `scanNotes`, `makeWriter` and `writeNote` (temp file plus rename, three tries when Obsidian holds the file).
- Failures, each exit 1 with the file unchanged: note not UTF-8 (fatal decode) · note without frontmatter · id not in the note · same id twice in one note · block not in R0 shape · locked note after three tries · a `.notal-*.tmp` left behind is not touched and is named. A BOM is kept as it is.
- What still runs the old way: everything. "notal al" without step 5b/8b is unchanged; a note never tagged is valid.

Example he will see in the note:

```
> Bu gözlem, temel bir kavrayış için zemin hazırlar: …
> — s. 115 · 9 Aralık 2026
> Not: deneme notu
> Konu: #konu/zihin

^q-20261209t093305z-vvyw
```

## 5. Objections (lead's)

1. **Data is one test quote.** The rules cannot be tried on a real spread of topics. Cut: build the tool now (small), tag real quotes as they arrive; no index pages until there are enough to need them.
2. **A topic is a reading.** Claude filing his quote is an interpretation of his text. Risk: wrong filing hides a quote from a search. Alternative weighed: ask him per quote — rejected, it makes every import a form. Kept: Claude decides, lists each choice (R3), and he corrects by word.
3. **Seven values may be too coarse** (the one quote is psychology of fear; `zihin` is the nearest). Risk: pressure to tag loosely. Rule R2 says no tag beats a wrong tag, and a new value is his.
- O1. **Translation** stays undefined until he says what it means (foreign-language books? an English gloss?).

## 6. Slices

1. `pc/notal-konu.mjs` with `--list`, `--set`, `--clear`, `--check` and tests in `test/pc-konu.test.js`; read-only `--list` and `--check` on his real vault; record output.
2. Skill: `notal-al` steps 5b and 8b (R6), the new "Never" line, the word "notal konu" in the same skill, Routine Board row, amendment line in `design-pc-import.md`, `taxonomy.md` §2 note that the values are also used on book quote blocks. Real run: the one quote gets its line. **Probe first (audit 9):** he opens the note in Obsidian and checks A1 (`tag:#konu/zihin` search and the tag pane find it) and A2 (an embed `![[anlam-haritalari#^q-20261209t093305z-vvyw]]` shows the Konu line). If either fails, only the line form changes (for example the tag without the `Konu:` label), under a page diff read, before any other quote is tagged; one quote is affected.

Rollback: slice 1 = revert the commit in `kitap-alintilari`. Slice 2 = revert the skill commit; `--clear` returns the note to md5 `be7971cfe7f64a542fefe5b00d249664` (checked).

## 7. Test

- Fixture notes with LF and CRLF; blocks with and without `Not:`, `Etiketler:`, embeds.
- `--set` inserts after the last block line; replace keeps one line; second identical `--set` is byte-identical; other bytes unchanged (compare file minus the one line).
- Refusals: unknown id, `psikoloji`, three values, duplicate, `Zihin`, `konu/zihin` (long form), `algı` (dotless), NFD `algı`, `İ`-cased value, block not in R0 shape, vocabulary file missing or empty — each exit 1, file md5 unchanged.
- Order: `bellek zihin` is written `zihin bellek`. A value added to a test copy of `taxonomy.md` is accepted without code change.
- Shapes: indented `Not:` continuation (`>   …`), a block with no page/date line, a quote whose own text contains `Konu:` (left alone), mixed CRLF/LF, BOM, the same id twice.
- `--clear` after `--set` restores the original md5.
- Change report: a tagged quote with a newer phone edit time appears in `changed` with the Konu line on the note side; nothing written.
- Re-import after tagging: the importer on the same zip says `zaten-aktarilmis`, note byte-identical; a zip with one new quote appends after the tagged block and leaves its Konu line.
- `--check` on a hand-broken line reports it.
- Full suite stays green (277 before).

## 8. Audit results

Design audit, separate agent (Sonnet), 2026-12-10, read-only, verdict "pass with fixes". Verified true: md5, base commits, D4, D5; a Konu line cannot break id detection, `embedFolder` or `appendBlocks`. Twelve findings, all taken into v2: 1 new-block detection (R6 before/after `--list`) · 2 silent overrides named (departures) · 3 step 8b before the reply · 4 vocabulary read from `taxonomy.md` · 5 byte-exact ASCII, short form, order sorted · 6 R0 block definition, exact pattern · 7 §4b storage and failures, helper reuse · 8 report noise accepted and tested · 9 Obsidian probe first in slice 2 · 10 `guncelleme` departure named · 11 `--clear` · 12 `--check` shares the `--set` validator.

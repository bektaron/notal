// R25 (added at FEL-11 by his word "Ekle"): the "Satırları birleştir" button of the capture screen.
// Pure text function; the UI shows the result in the field and offers "Geri al" (the old text).
// Rules, in order:
//   1. CRLF and CR become LF.
//   2. A line ending in a letter + "-" followed by a lowercase letter on the next line joins without
//      hyphen and space ("ya-\nzar" -> "yazar"). A hyphen before an uppercase letter stays.
//   3. A single line break becomes one space. A blank line (paragraph break) stays as one blank line.
//   4. Runs of spaces and tabs inside a line become one space; the ends are trimmed.
export function joinLines(text) {
  const t = String(text ?? '').replace(/\r\n?/g, '\n');
  const joined = t.replace(/(\p{L})-[ \t]*\n[ \t]*(?=\p{Ll})/gu, '$1');
  return joined
    .split(/\n[ \t]*\n+/)
    .map((p) => p.replace(/[ \t]*\n[ \t]*/g, ' ').replace(/[ \t]+/g, ' ').trim())
    .filter((p) => p !== '')
    .join('\n\n');
}

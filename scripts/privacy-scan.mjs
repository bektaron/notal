// R10 / 13.3: privacy scan for the app repo. Used by the git hooks and by test/privacy.test.js.
// Fails on an e-mail address, on any term of the list, and on a wrong commit author.
// The term list path comes from `git config kitap.termlist`; a missing list is a FAIL.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { fold } from '../src/search.js';

// 13.3 pattern, with CSS at-rules (@media, @import ...) let through: they are followed by a space, "(" or "{".
export const EMAIL_RE = /[^\s@]+@(?!(?:media|import|font-face|keyframes|supports|charset|page|layer|container|namespace|property)(?:[\s({]|$))[^\s@]+\.[a-z]{2,}/i;

function git(args, opts = {}) {
  return execFileSync('git', args, { encoding: 'utf8', ...opts });
}

export function termListPath() {
  try {
    return git(['config', 'kitap.termlist']).trim();
  } catch {
    return '';
  }
}

export function loadTerms(path) {
  if (!path || !existsSync(path)) throw new Error('term list missing: ' + (path || '(kitap.termlist not set)'));
  return readFileSync(path, 'utf8').split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
}

// Returns a list of finding strings; empty means clean.
export function scanText(text, terms, label = 'text') {
  const found = [];
  if (EMAIL_RE.test(text)) found.push(`${label}: e-mail address`);
  const f = fold(text);
  for (const t of terms) if (f.includes(fold(t))) found.push(`${label}: listed term`);
  return found;
}

// 13.3: the commit author is fixed. Built from parts so no tracked file holds an address.
export const AUTHOR = 'local <' + 'root' + String.fromCharCode(64) + 'localhost.invalid>';

export function checkAuthor() {
  const got = git(['var', 'GIT_AUTHOR_IDENT']).trim();
  return got.startsWith(AUTHOR + ' ') ? [] : ['commit author is not the fixed local identity'];
}

// A NUL byte never hides a file: the text is scanned with NULs removed and, for UTF-16 files, decoded as UTF-16.
// Only .png files (the app icons) are skipped.
export function scanBuffer(buf, terms, label) {
  if (label.endsWith('.png')) return [];
  const views = [buf.toString('utf8').replace(/\0/g, '')];
  if (buf.includes(0)) views.push(buf.toString('utf16le'), buf.subarray(1).toString('utf16le'));
  const out = new Set();
  for (const v of views) for (const f of scanText(v, terms, label)) out.add(f);
  return [...out];
}

function scanFiles(files, terms, readStaged) {
  const findings = [];
  for (const f of files) {
    const buf = readStaged ? execFileSync('git', ['show', ':' + f], { maxBuffer: 1 << 26 }) : readFileSync(f);
    findings.push(...scanBuffer(buf, terms, f));
  }
  return findings;
}

export function scanStaged(terms) {
  const files = git(['diff', '--cached', '--name-only', '--diff-filter=ACMRT']).split('\n').filter(Boolean);
  return scanFiles(files, terms, true);
}

export function scanTracked(terms) {
  const files = git(['ls-files']).split('\n').filter(Boolean);
  return scanFiles(files, terms, false);
}

export function scanMessageFile(path, terms) {
  const text = readFileSync(path, 'utf8')
    .split('\n')
    .filter((l) => !l.startsWith('#'))
    .join('\n');
  return scanText(text, terms, 'commit message');
}

function main(argv) {
  const mode = argv[0];
  let terms;
  try {
    terms = loadTerms(termListPath());
  } catch (e) {
    console.error('privacy-scan FAIL: ' + e.message);
    return 1;
  }
  let findings = [];
  if (mode === '--staged') findings = [...checkAuthor(), ...scanStaged(terms)];
  else if (mode === '--message') findings = [...checkAuthor(), ...scanMessageFile(argv[1], terms)];
  else if (mode === '--all') findings = scanTracked(terms);
  else {
    console.error('usage: privacy-scan.mjs --staged | --message FILE | --all');
    return 2;
  }
  for (const f of findings) console.error('privacy-scan FAIL: ' + f);
  return findings.length ? 1 : 0;
}

import { fileURLToPath } from 'node:url';
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  process.exit(main(process.argv.slice(2)));
}

// R10 / 13.3: privacy scan for the app repo. Used by the git hooks and by test/privacy.test.js.
// Fails on an e-mail address, on any term of the list, and on a wrong commit author.
// The term list path comes from `git config kitap.termlist`; a missing list is a FAIL.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { fold } from '../src/search.js';

export const EMAIL_RE = /[^\s@]+@[^\s@]+\.[a-z]{2,}/i;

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

export function checkAuthor() {
  let want;
  try {
    want = git(['config', 'kitap.identity']).trim();
  } catch {
    return ['commit identity not configured (kitap.identity)'];
  }
  const got = git(['var', 'GIT_AUTHOR_IDENT']).trim();
  return got.startsWith(want + ' ') ? [] : ['commit author differs from kitap.identity'];
}

function isBinary(buf) {
  return buf.includes(0);
}

function scanFiles(files, terms, readStaged) {
  const findings = [];
  for (const f of files) {
    const buf = readStaged ? execFileSync('git', ['show', ':' + f], { maxBuffer: 1 << 26 }) : readFileSync(f);
    if (isBinary(buf)) continue;
    findings.push(...scanText(buf.toString('utf8'), terms, f));
  }
  return findings;
}

export function scanStaged(terms) {
  const files = git(['diff', '--cached', '--name-only', '--diff-filter=ACM']).split('\n').filter(Boolean);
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

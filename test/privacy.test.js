import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { scanText, loadTerms, termListPath, scanTracked, checkAuthor, EMAIL_RE } from '../scripts/privacy-scan.mjs';

// Planted strings are assembled at run time so no tracked file holds them.
const addr = ['someone', '@', 'example', '.com'].join('');

test('planted address and planted term are found; clean text passes', () => {
  assert.equal(scanText('hello ' + addr, []).length, 1);
  assert.equal(scanText('Bir ZEBRA var', ['zebra']).length, 1);
  assert.equal(scanText('@media (max-width: 1px) { a { b: c } }', ['zebra']).length, 0);
  assert.ok(EMAIL_RE.test(addr));
});

test('term match folds Turkish case', () => {
  assert.equal(scanText('IŞIK', ['ışık']).length, 1);
});

test('a missing term list FAILS (loader and CLI)', () => {
  assert.throws(() => loadTerms(join(tmpdir(), 'no-such-term-list.txt')));
  assert.throws(() => loadTerms(''));
});

test('the hook scan of a scratch repo with a planted address exits 1', () => {
  const dir = mkdtempSync(join(tmpdir(), 'kitap-hook-'));
  const sh = (args) => execFileSync('git', args, { cwd: dir, encoding: 'utf8' });
  sh(['init', '-q']);
  const list = join(dir, 'terms.txt');
  writeFileSync(list, 'zebra\n');
  sh(['config', 'kitap.termlist', list]);
  sh(['config', 'user.name', 'local']);
  sh(['config', 'user.email', ['root', String.fromCharCode(64), 'localhost.invalid'].join('')]);
  writeFileSync(join(dir, 'a.txt'), 'fine\n');
  sh(['add', 'a.txt']);
  const script = join(process.cwd(), 'scripts', 'privacy-scan.mjs');
  const run = () => spawnSync('node', [script, '--staged'], { cwd: dir, encoding: 'utf8' });
  assert.equal(run().status, 0, run().stderr);
  writeFileSync(join(dir, 'b.txt'), 'x ' + addr + '\n');
  sh(['add', 'b.txt']);
  assert.equal(run().status, 1);
  sh(['rm', '-q', '--cached', 'b.txt']);
  writeFileSync(join(dir, 'c.txt'), 'a Zebra\n');
  sh(['add', 'c.txt']);
  assert.equal(run().status, 1);
  // missing term list: FAIL
  sh(['config', 'kitap.termlist', join(dir, 'gone.txt')]);
  assert.equal(run().status, 1);
});

test('the author check compares with kitap.identity', () => {
  assert.deepEqual(checkAuthor(), []);
});

test('R10: all tracked files of this repo are clean (list required)', () => {
  const terms = loadTerms(termListPath());
  assert.deepEqual(scanTracked(terms), []);
});

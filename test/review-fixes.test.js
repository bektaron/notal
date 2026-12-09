// Tests added after the independent code review (FEL-11).
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { scanBuffer, scanText, EMAIL_RE, AUTHOR, checkAuthor } from '../scripts/privacy-scan.mjs';
import { joinLines } from '../src/lines.js';
import { searchQuotes } from '../src/search.js';
import { toJson } from '../src/export.js';
import { createStore, STORE_KEY } from '../src/store.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const AT = String.fromCharCode(64);

function scratch(termText = 'zebra\n') {
  const dir = mkdtempSync(join(tmpdir(), 'kitap-rev-'));
  const sh = (args) => execFileSync('git', args, { cwd: dir, encoding: 'utf8' });
  sh(['init', '-q']);
  writeFileSync(join(dir, 'terms.txt'), termText);
  sh(['config', 'kitap.termlist', join(dir, 'terms.txt')]);
  sh(['config', 'user.name', 'local']);
  sh(['config', 'user.email', 'root' + AT + 'localhost.invalid']);
  sh(['config', 'core.autocrlf', 'false']);
  const run = () => spawnSync('node', [join(ROOT, 'scripts', 'privacy-scan.mjs'), '--staged'], { cwd: dir, encoding: 'utf8' });
  return { dir, sh, run };
}

test('a renamed file whose content gains a listed term is caught', () => {
  const { dir, sh, run } = scratch();
  writeFileSync(join(dir, 'a.txt'), 'some long enough text for rename detection\nline two\nline three\nline four\n');
  sh(['add', 'a.txt']);
  sh(['-c', 'core.hooksPath=none', 'commit', '-q', '-m', 'x']);
  sh(['mv', 'a.txt', 'b.txt']);
  writeFileSync(join(dir, 'b.txt'), 'some long enough text for rename detection\nline two\nline three\nline four\nzebra\n');
  sh(['add', '-A']);
  assert.match(sh(['diff', '--cached', '--name-status']), /^R/m);
  assert.equal(run().status, 1);
});

test('a NUL byte or UTF-16 does not hide a listed term', () => {
  assert.equal(scanBuffer(Buffer.from('x\0 zebra', 'utf8'), ['zebra'], 'f.txt').length, 1);
  assert.equal(scanBuffer(Buffer.from('﻿a zebra b', 'utf16le'), ['zebra'], 'f.txt').length, 1);
  assert.equal(scanBuffer(Buffer.from('clean\0text', 'utf8'), ['zebra'], 'f.txt').length, 0);
  assert.equal(scanBuffer(Buffer.from('zebra', 'utf8'), ['zebra'], 'icon.png').length, 0);
});

test('13.3 e-mail pattern: @media in minified CSS passes, real addresses fail', () => {
  assert.ok(!EMAIL_RE.test('a{b:c}' + AT + 'media(prefers-color-scheme:dark){.top{x:y}}'));
  assert.ok(!EMAIL_RE.test('.a{b:c}' + AT + 'import url(x);'));
  assert.ok(EMAIL_RE.test('x' + AT + 'media.com'));
  assert.equal(scanText('mail user' + AT + 'host.org now', []).length, 1);
});

test('13.3 the author is the fixed identity, not a config value', () => {
  assert.deepEqual(checkAuthor(), []);
  const { dir, sh, run } = scratch();
  sh(['config', 'user.name', 'someone else']);
  writeFileSync(join(dir, 'a.txt'), 'fine\n');
  sh(['add', 'a.txt']);
  assert.equal(run().status, 1);
  sh(['config', 'user.name', 'local']);
  assert.equal(run().status, 0);
  assert.ok(AUTHOR.startsWith('local <'));
});

test('commit-msg mode scans the message and ignores # comment lines', () => {
  const { dir, run } = scratch();
  void run;
  const msg = join(dir, 'MSG');
  const go = (text) => {
    writeFileSync(msg, text);
    return spawnSync('node', [join(ROOT, 'scripts', 'privacy-scan.mjs'), '--message', msg], { cwd: dir, encoding: 'utf8' }).status;
  };
  assert.equal(go('fine message\n'), 0);
  assert.equal(go('a Zebra here\n'), 1);
  assert.equal(go('ok\n# zebra in a comment line\n'), 0);
  assert.equal(go('Co-Authored-By: X <x' + AT + 'y.com>\n'), 1);
});

test('13.2: sw.js VERSION equals shell.json version (the browser sees a changed sw.js)', () => {
  const sw = readFileSync(join(ROOT, 'sw.js'), 'utf8');
  const v = /const VERSION = (\d+);/.exec(sw);
  assert.ok(v);
  assert.equal(Number(v[1]), JSON.parse(readFileSync(join(ROOT, 'shell.json'), 'utf8')).version);
});

test('R11: no protocol-relative URL and no url() to another origin', () => {
  for (const f of ['index.html', 'app.js', 'style.css', 'sw.js']) {
    const t = readFileSync(join(ROOT, f), 'utf8');
    assert.ok(!/(?:["'(=\s])\/\/[a-z0-9-]+\.[a-z]{2,}/i.test(t), f);
    assert.ok(!/url\(\s*['"]?(?:https?:)?\/\//i.test(t), f);
  }
});

test('lines rule 2 tolerates spaces around the break', () => {
  assert.equal(joinLines('ya- \nzar'), 'yazar');
  assert.equal(joinLines('ya-\n  zar'), 'yazar');
  assert.equal(joinLines('ya-\n\nzar'), 'ya-\n\nzar');
});

test('R6: ISPARTA finds Isparta and ısparta; Turkish letters through search', () => {
  const mk = (title) => ({ id: title, title, author: '', quote: '', note: '', tags: [], date: '2026-01-01' });
  const list = [mk('Isparta'), mk('ısparta'), mk('Çağrı şöyle üzgün ğ')];
  assert.equal(searchQuotes(list, 'ISPARTA').quotes.length, 2);
  assert.equal(searchQuotes(list, 'ÇAĞRI ŞÖYLE ÜZGÜN Ğ').quotes.length, 1);
});

test('R1: toJson of the example equals the full 2-space file', () => {
  const q = { id: '20261208T154500Z-k3x9', title: 'Suç ve Ceza', author: 'Dostoyevski', page: '112', quote: 'A\nB', note: 'N', tags: ['Felsefe', 'Ahlak'], date: '2026-12-08', edited: '' };
  const expected = `{
  "version": 2,
  "quotes": [
    {
      "id": "20261208T154500Z-k3x9",
      "title": "Suç ve Ceza",
      "author": "Dostoyevski",
      "page": "112",
      "quote": "A\\nB",
      "note": "N",
      "tags": [
        "Felsefe",
        "Ahlak"
      ],
      "date": "2026-12-08",
      "edited": ""
    }
  ],
  "books": [
    {
      "key": "suç ve ceza\\u0000dostoyevski",
      "status": "reading",
      "opened": "2026-12-08",
      "closed": ""
    }
  ]
}
`;
  assert.equal(toJson([q]), expected);
});

test('import normalises to R1 and rejects unreadable elements and bad dates', () => {
  const m = new Map();
  const st = createStore({ getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, v) });
  const r = st.importQuotes([
    { id: 'x', title: 't', quote: 'q', note: '', tags: [] }, // no date: rejected
    { id: 'y', title: 't', quote: 'q', note: '', tags: ['a', 5], date: '2026-02-30' }, // bad date
    { id: 'z', title: 't', quote: 'q', note: '', tags: ['a', 5], date: '2026-02-03', extra: 1 },
    { id: 'w', title: ' ', quote: 'q', note: '', tags: [], date: '2026-02-03' }, // empty title
  ]);
  assert.equal(r.added, 1);
  assert.equal(r.rejected, 3);
  const stored = JSON.parse(m.get(STORE_KEY)).quotes[0];
  assert.deepEqual(Object.keys(stored), ['id', 'title', 'author', 'page', 'quote', 'note', 'tags', 'date', 'edited', 'extra']);
  assert.deepEqual(stored.tags, ['a']);
  assert.equal(stored.author, '');
});

test('keyboard layout: app pinned to the visual viewport, tab bar steps aside while typing', () => {
  const css = readFileSync(join(ROOT, 'style.css'), 'utf8');
  const js = readFileSync(join(ROOT, 'app.js'), 'utf8');
  assert.match(css, /#app\{position:fixed;[^}]*top:var\(--vvt/);
  assert.match(css, /\.kb \.nav[^{]*\{display:none\}/);
  assert.match(js, /--vvt', \(vv \? vv\.offsetTop/);
  assert.match(js, /visualViewport\.addEventListener\('scroll', fit\)/);
});

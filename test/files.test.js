import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const read = (p) => readFileSync(join(ROOT, p), 'utf8');
const shell = JSON.parse(read('shell.json'));
const toPath = (f) => (f === './' ? 'index.html' : f.replace(/^\.\//, ''));
const listed = new Set(shell.files.map(toPath));

test('shell.json: version is a number and every listed file exists', () => {
  assert.equal(typeof shell.version, 'number');
  for (const f of shell.files) assert.ok(existsSync(join(ROOT, toPath(f))), f);
});

test('every file the page loads is in shell.json', () => {
  const html = read('index.html');
  const refs = [...html.matchAll(/(?:href|src)="([^"]+)"/g)].map((m) => m[1]);
  const need = new Set(refs.map(toPath));
  const walk = (file) => {
    const dir = file.includes('/') ? file.slice(0, file.lastIndexOf('/') + 1) : '';
    for (const m of read(file).matchAll(/from\s+'(\.[^']+)'/g)) {
      const p = join(dir, m[1]).replace(/\\/g, '/');
      if (!need.has(p)) { need.add(p); walk(p); }
    }
  };
  walk('app.js');
  for (const m of read('manifest.webmanifest').matchAll(/"src":\s*"([^"]+)"/g)) need.add(toPath(m[1]));
  for (const p of need) assert.ok(listed.has(p), 'missing from shell.json: ' + p);
});

test('13.2: no href, src or start_url starts with a slash', () => {
  for (const f of ['index.html', 'manifest.webmanifest', 'shell.json']) {
    const t = read(f);
    assert.ok(!/(?:href|src|start_url)"?\s*[=:]\s*"\//.test(t), f);
  }
  for (const f of shell.files) assert.ok(!f.startsWith('/'), f);
});

// ISBN R61 / R67: the one exception is src/isbn.js, and there only the Open Library origin, once.
test('R11: no URL outside the own origin in any shipped file', () => {
  for (const f of [...shell.files.map(toPath), 'sw.js', 'shell.json']) {
    if (f.endsWith('.png')) continue;
    const t = f === 'src/isbn.js' ? read(f).replace("'https://openlibrary.org'", "''") : read(f);
    assert.ok(!/https?:\/\//i.test(t), f);
  }
  assert.equal(read('src/isbn.js').split('https://').length, 2, 'one origin in src/isbn.js');
});

test('R24 manifest fields', () => {
  const m = JSON.parse(read('manifest.webmanifest'));
  assert.ok(m.name && m.start_url === './' && m.display === 'standalone');
  assert.ok(m.icons.some((i) => i.sizes === '192x192') && m.icons.some((i) => i.sizes === '512x512'));
});

test('13.2 service worker rules', () => {
  const sw = read('sw.js');
  assert.ok(sw.includes("'kitap-'") && sw.includes('skipWaiting') && sw.includes('clients.claim'));
  assert.ok(sw.includes('caches.delete') && sw.includes("startsWith(PREFIX)"));
  assert.ok(read('app.js').includes('r.update()'));
});

test('src files are all listed (no module is left out)', () => {
  for (const f of readdirSync(join(ROOT, 'src'))) assert.ok(listed.has('src/' + f), f);
});

test('R12: UTF-8 with LF endings in shipped text files', () => {
  for (const f of [...shell.files.map(toPath), 'sw.js', 'shell.json']) {
    if (f.endsWith('.png')) continue;
    assert.ok(!read(f).includes('\r'), f);
  }
});

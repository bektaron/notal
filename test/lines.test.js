import test from 'node:test';
import assert from 'node:assert/strict';
import { joinLines } from '../src/lines.js';

test('single breaks become one space', () => {
  assert.equal(joinLines('Suç bir\nhastalık değildir;\nceza onun ilacı.'), 'Suç bir hastalık değildir; ceza onun ilacı.');
});

test('hyphen at line end before a lowercase letter joins the word', () => {
  assert.equal(joinLines('ya-\nzar'), 'yazar');
  assert.equal(joinLines('bu ya-\nzar işte'), 'bu yazar işte');
});

test('hyphen before an uppercase letter stays', () => {
  assert.equal(joinLines('Türk-\nİslam'), 'Türk- İslam');
});

test('blank line stays as one paragraph break', () => {
  assert.equal(joinLines('A\nB\n\n\nC\nD'), 'A B\n\nC D');
  assert.equal(joinLines('A\n \nB'), 'A\n\nB');
});

test('CRLF, repeated spaces and the ends', () => {
  assert.equal(joinLines('  A  b\r\nc\td  '), 'A b c d');
});

test('Turkish letters survive', () => {
  assert.equal(joinLines('çok-\nışık\nİSTANBUL'), 'çokışık İSTANBUL');
});

test('empty input and idempotence', () => {
  assert.equal(joinLines(''), '');
  assert.equal(joinLines(null), '');
  const once = joinLines('A\nB\n\nC');
  assert.equal(joinLines(once), once);
});

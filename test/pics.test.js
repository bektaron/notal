// R38 size math (design-pictures slice 1). Invented sizes only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { fitSize, QUOTE_MAX, COVER_MAX, THUMB_MAX, JPEG_Q } from '../src/pics.js';

test('R38 constants', () => {
  assert.equal(QUOTE_MAX, 1600);
  assert.equal(COVER_MAX, 800);
  assert.equal(THUMB_MAX, 160);
  assert.equal(JPEG_Q, 0.82);
});

test('R38 fitSize: longest side capped, aspect kept, never enlarged, sides at least 1', () => {
  const cases = [
    [4032, 3024, 1600, 1600, 1200],
    [3024, 4032, 1600, 1200, 1600],
    [900, 700, 1600, 900, 700],
    [1600, 1600, 1600, 1600, 1600],
    [1601, 1, 1600, 1600, 1],
    [1, 5000, 1600, 1, 1600],
    [2000, 3000, 800, 533, 800],
    [4032, 3024, 160, 160, 120],
  ];
  for (const [w, h, max, ew, eh] of cases) {
    assert.deepEqual(fitSize(w, h, max), { w: ew, h: eh }, `${w}x${h}@${max}`);
  }
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { rasterBytes } from './raster.js';
import { Writer } from './receipt.js';

const contains = (bytes, part) => bytes.join(',').includes(part.join(','));

test('raster packs dark opaque pixels MSB first, with the GS v 0 header', () => {
  const px = (v, a = 255) => [v, v, v, a];
  const rgba = [...px(0), ...px(255), ...px(0, 0), ...px(0), ...px(255), ...px(255), ...px(255), ...px(255), ...px(0)];
  assert.deepEqual(rasterBytes(rgba, 9, 1), [0x1d, 0x76, 0x30, 0, 2, 0, 1, 0, 0b10010000, 0b10000000]);
});

test('Devanagari, Arabic and accented Latin lines are drawn, not replaced with question marks', () => {
  for (const name of ['पनीर टिक्का', 'شاورما', 'Crème brûlée']) {
    const seen = [];
    const w = new Writer(32, { render: (o) => (seen.push(o), [0xaa, 0xbb]) });
    w.row(`1 x ${name}`, '120.00');
    assert.equal(seen[0].left, `1 x ${name}`);
    assert.equal(seen[0].right, '120.00');
    assert.ok(contains(w.bytes, [0xaa, 0xbb]));
    assert.ok(!w.bytes.includes(0x3f));
  }
});

test('plain ASCII stays as text, and accents degrade to the base letter when nothing can draw', () => {
  const w = new Writer(32, { render: () => null });
  w.text('Caf\u00e9 S\u00e3o Jos\u00e9');
  assert.ok(contains(w.bytes, [...Buffer.from('Cafe Sao Jose')]));
});

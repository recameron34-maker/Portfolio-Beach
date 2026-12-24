/* eslint-disable @typescript-eslint/explicit-module-boundary-types -- shared by the area's tests */
// Reads a QR code off the drawing in a page, for the tests: what a camera would make of it. It
// shares nothing with the code that draws one (team/qr.mjs), and knows the sizes used here only.
import assert from 'node:assert/strict';

/** By version: correction bytes of a block, blocks, bytes in all, the last line of the marks. */
const SIZES = {
  7: [18, 4, 196, [6, 22, 38]],
  8: [22, 4, 242, [6, 24, 42]],
  9: [22, 5, 292, [6, 26, 46]],
};
const MASKS = [
  (y, x) => (y + x) % 2 === 0,
  (y) => y % 2 === 0,
  (_, x) => x % 3 === 0,
  (y, x) => (y + x) % 3 === 0,
  (y, x) => (Math.floor(y / 2) + Math.floor(x / 3)) % 2 === 0,
  (y, x) => ((y * x) % 2) + ((y * x) % 3) === 0,
  (y, x) => (((y * x) % 2) + ((y * x) % 3)) % 2 === 0,
  (y, x) => (((y + x) % 2) + ((y * x) % 3)) % 2 === 0,
];

export function readQr(drawing) {
  const box = Number(/viewBox="0 0 (\d+) \1"/.exec(drawing)[1]);
  const size = box - 8;
  const cells = Array.from({ length: size }, () => Array(size).fill(false));
  for (const [, x, y, run] of drawing.matchAll(/M(\d+) (\d+)h(\d+)v1h-\3z/g))
    for (let i = 0; i < Number(run); i += 1) cells[y - 4][Number(x) - 4 + i] = true;
  const version = (size - 17) / 4;
  const [each, blocks, all, marks] = SIZES[version] ?? assert.fail(`version ${version}`);
  // The level of correction and the mask, as they stand beside the first corner.
  const beside = [0, 1, 2, 3, 4, 5, 7, 8].map((x) => cells[8][x]);
  const format = beside.slice(0, 5).map((dark, i) => Number(dark) ^ Number('10101'[i]));
  assert.deepEqual(format.slice(0, 2), [0, 0], 'error correction M');
  const mask = MASKS[parseInt(format.slice(2).join(''), 2)];
  const taken = (y, x) =>
    x === 6 ||
    y === 6 ||
    (x < 9 && y < 9) ||
    (x < 9 && y >= size - 8) ||
    (y < 9 && x >= size - 8) ||
    (x < 6 && y >= size - 11) ||
    (y < 6 && x >= size - 11) ||
    marks.some((my) =>
      marks.some(
        (mx) =>
          !(mx === 6 && my !== marks[1]) &&
          !(my === 6 && mx !== marks[1]) &&
          Math.abs(mx - x) < 3 &&
          Math.abs(my - y) < 3,
      ),
    );
  const bits = [];
  let up = true;
  for (let right = size - 1; right > 0; right -= 2, up = !up) {
    if (right === 6) right -= 1;
    for (let step = 0; step < size; step += 1)
      for (const x of [right, right - 1]) {
        const y = up ? size - 1 - step : step;
        if (!taken(y, x)) bits.push(Number(cells[y][x] !== mask(y, x)));
      }
  }
  const bytes = Array.from({ length: all }, (_, i) =>
    parseInt(bits.slice(i * 8, i * 8 + 8).join(''), 2),
  );
  // The blocks were drawn in turn, the later ones a byte longer.
  const room = all - each * blocks;
  const short = Math.floor(room / blocks);
  const rows = Array.from({ length: blocks }, () => []);
  bytes.slice(0, room).forEach((byte, i) => {
    const row = i < short * blocks ? i % blocks : blocks - (room % blocks) + (i - short * blocks);
    rows[row].push(byte);
  });
  const text = rows
    .flat()
    .map((byte) => byte.toString(2).padStart(8, '0'))
    .join('');
  assert.equal(text.slice(0, 4), '0100', 'bytes');
  const length = parseInt(text.slice(4, 12), 2);
  return new TextDecoder().decode(
    Uint8Array.from({ length }, (_, i) => parseInt(text.slice(12 + i * 8, 20 + i * 8), 2)),
  );
}

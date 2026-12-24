/* eslint-disable @typescript-eslint/explicit-module-boundary-types -- Worker and Node share this picture maker. */
// A QR code (ISO/IEC 18004) as a drawing in the page, so an authenticator app reads the setup key
// with the phone's camera and nobody types it. It is drawn here: no other site is asked, which
// would be told the key. Bytes only, error correction M, up to 180 bytes: an address to pair with.

/** For each version (1 to 9): correction bytes of a block, blocks, bytes in all, alignment marks. */
const VERSIONS = [
  [10, 1, 26, []],
  [16, 1, 44, [6, 18]],
  [26, 1, 70, [6, 22]],
  [18, 2, 100, [6, 26]],
  [24, 2, 134, [6, 30]],
  [16, 4, 172, [6, 34]],
  [18, 4, 196, [6, 22, 38]],
  [22, 4, 242, [6, 24, 42]],
  [22, 5, 292, [6, 26, 46]],
];

/** Multiplies in the field of 256 elements the correction bytes are worked out in. */
function times(a, b) {
  let product = 0;
  for (let bit = 7; bit >= 0; bit -= 1) {
    product = (product << 1) ^ ((product >>> 7) * 0x11d);
    product ^= ((b >>> bit) & 1) * a;
  }
  return product;
}

/** The correction bytes of one block (Reed-Solomon). */
function correction(data, count) {
  const divisor = Array(count).fill(0);
  divisor[count - 1] = 1;
  let root = 1;
  for (let i = 0; i < count; i += 1) {
    for (let j = 0; j < count; j += 1) divisor[j] = times(divisor[j], root) ^ (divisor[j + 1] ?? 0);
    root = times(root, 2);
  }
  const rest = Array(count).fill(0);
  for (const byte of data) {
    const factor = byte ^ rest.shift();
    rest.push(0);
    divisor.forEach((value, i) => {
      rest[i] ^= times(value, factor);
    });
  }
  return rest;
}

/** The bytes of the text with their correction, in the order they are drawn. */
function codewords(bytes, [each, blocks, all]) {
  const room = all - each * blocks;
  const bits = [];
  const put = (value, length) => {
    for (let i = length - 1; i >= 0; i -= 1) bits.push((value >>> i) & 1);
  };
  put(4, 4);
  put(bytes.length, 8);
  for (const byte of bytes) put(byte, 8);
  put(0, Math.min(4, room * 8 - bits.length));
  put(0, (8 - (bits.length % 8)) % 8);
  const data = [];
  for (let i = 0; i < bits.length; i += 8) data.push(parseInt(bits.slice(i, i + 8).join(''), 2));
  for (let pad = 0xec; data.length < room; pad ^= 0xec ^ 0x11) data.push(pad);
  // The later blocks are a byte longer where the bytes do not divide evenly.
  const short = Math.floor(room / blocks);
  const longer = room % blocks;
  const parts = [];
  for (let i = 0, from = 0; i < blocks; i += 1) {
    const size = short + (i >= blocks - longer ? 1 : 0);
    parts.push(data.slice(from, from + size));
    from += size;
  }
  const checks = parts.map((part) => correction(part, each));
  const inTurn = (rows, length) =>
    Array.from({ length }, (_, i) => rows.map((row) => row[i]))
      .flat()
      .filter((byte) => byte !== undefined);
  return [...inTurn(parts, short + 1), ...inTurn(checks, each)];
}

const MASKS = [
  (x, y) => (x + y) % 2,
  (x, y) => y % 2,
  (x) => x % 3,
  (x, y) => (x + y) % 3,
  (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2,
  (x, y) => ((x * y) % 2) + ((x * y) % 3),
  (x, y) => (((x * y) % 2) + ((x * y) % 3)) % 2,
  (x, y) => (((x + y) % 2) + ((x * y) % 3)) % 2,
];

/** How hard a drawing is to read (the four rules of the standard): the mask with the least wins. */
function hardness(cells) {
  const size = cells.length;
  let score = 0;
  let dark = 0;
  for (let i = 0; i < size; i += 1)
    for (const down of [false, true]) {
      let run = 0;
      let last = 0;
      let before;
      for (let j = 0; j < size; j += 1) {
        const cell = down ? cells[j][i] : cells[i][j];
        run = cell === before ? run + 1 : 1;
        before = cell;
        if (run >= 5) score += run === 5 ? 3 : 1;
        // The last eleven squares of the line as a number: 10111010000 and 00001011101.
        last = ((last << 1) | cell) & 0x7ff;
        if (j >= 10 && (last === 0x5d0 || last === 0x05d)) score += 40;
      }
    }
  for (let y = 0; y < size; y += 1)
    for (let x = 0; x < size; x += 1) {
      const cell = cells[y][x];
      if (cell) dark += 1;
      if (y + 1 < size && x + 1 < size)
        if (cell === cells[y][x + 1] && cell === cells[y + 1][x] && cell === cells[y + 1][x + 1])
          score += 3;
    }
  return score + Math.floor(Math.abs((dark / (size * size)) * 20 - 10)) * 10;
}

/** The squares of the code, dark ones true. */
export function qrCells(text) {
  const bytes = new TextEncoder().encode(text);
  const at = VERSIONS.findIndex(([each, blocks, all]) => bytes.length + 2 <= all - each * blocks);
  if (at < 0) throw new Error('This is too long for a code to scan.');
  const [, , , marks] = VERSIONS[at];
  const version = at + 1;
  const size = 17 + 4 * version;
  const cells = Array.from({ length: size }, () => Array(size).fill(false));
  const fixed = Array.from({ length: size }, () => Array(size).fill(false));
  const set = (x, y, dark) => {
    if (x < 0 || y < 0 || x >= size || y >= size) return;
    cells[y][x] = Boolean(dark);
    fixed[y][x] = true;
  };
  for (let i = 0; i < size; i += 1) {
    set(6, i, i % 2 === 0);
    set(i, 6, i % 2 === 0);
  }
  /** A square inside a square: the three corners, and the small marks between them. */
  const mark = (cx, cy, reach) => {
    for (let dy = -reach; dy <= reach; dy += 1)
      for (let dx = -reach; dx <= reach; dx += 1) {
        const ring = Math.max(Math.abs(dx), Math.abs(dy));
        set(cx + dx, cy + dy, reach === 2 ? ring !== 1 : ring !== 2 && ring !== 4);
      }
  };
  for (const [x, y] of [
    [3, 3],
    [size - 4, 3],
    [3, size - 4],
  ])
    mark(x, y, 4);
  // One at each crossing of the lines, but where a corner square stands already.
  const last = marks.at(-1);
  for (const y of marks)
    for (const x of marks)
      if (!(x === 6 && y === 6) && !(x === 6 && y === last) && !(x === last && y === 6))
        mark(x, y, 2);
  /** Which mask was used, twice, with its own correction. */
  const format = (mask) => {
    let rest = mask;
    for (let i = 0; i < 10; i += 1) rest = (rest << 1) ^ ((rest >>> 9) * 0x537);
    const bits = ((mask << 10) | rest) ^ 0x5412;
    const bit = (i) => (bits >>> i) & 1;
    for (let i = 0; i < 6; i += 1) set(8, i, bit(i));
    set(8, 7, bit(6));
    set(8, 8, bit(7));
    set(7, 8, bit(8));
    for (let i = 9; i < 15; i += 1) set(14 - i, 8, bit(i));
    for (let i = 0; i < 8; i += 1) set(size - 1 - i, 8, bit(i));
    for (let i = 8; i < 15; i += 1) set(8, size - 15 + i, bit(i));
    set(8, size - 8, true);
  };
  format(0);
  if (version >= 7) {
    let rest = version;
    for (let i = 0; i < 12; i += 1) rest = (rest << 1) ^ ((rest >>> 11) * 0x1f25);
    const bits = (version << 12) | rest;
    for (let i = 0; i < 18; i += 1) {
      const far = size - 11 + (i % 3);
      const near = Math.floor(i / 3);
      set(far, near, (bits >>> i) & 1);
      set(near, far, (bits >>> i) & 1);
    }
  }
  const all = codewords(bytes, VERSIONS[at]);
  let drawn = 0;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    const up = ((right + 1) & 2) === 0;
    for (let step = 0; step < size; step += 1)
      for (const x of [right, right - 1]) {
        const y = up ? size - 1 - step : step;
        if (fixed[y][x]) continue;
        if (drawn < all.length * 8)
          cells[y][x] = ((all[drawn >>> 3] >>> (7 - (drawn & 7))) & 1) === 1;
        drawn += 1;
      }
  }
  const flip = (mask) => {
    cells.forEach((row, y) => {
      row.forEach((dark, x) => {
        if (!fixed[y][x] && MASKS[mask](x, y) === 0) row[x] = !dark;
      });
    });
  };
  let best = { mask: 0, score: Infinity };
  for (let mask = 0; mask < 8; mask += 1) {
    flip(mask);
    format(mask);
    const score = hardness(cells);
    if (score < best.score) best = { mask, score };
    flip(mask);
  }
  flip(best.mask);
  format(best.mask);
  return cells;
}

/** The code as a drawing for a page: black on white in any theme, with the margin a camera needs. */
export function qrDrawing(text, label) {
  const cells = qrCells(text);
  const size = cells.length + 8;
  const path = cells
    .flatMap((row, y) =>
      [
        ...row
          .map((dark) => (dark ? '1' : '0'))
          .join('')
          .matchAll(/1+/g),
      ].map(({ index, 0: run }) => `M${index + 4} ${y + 4}h${run.length}v1h-${run.length}z`),
    )
    .join('');
  return `<svg class="qr" role="img" aria-label="${label}" viewBox="0 0 ${size} ${size}" width="232" height="232" shape-rendering="crispEdges"><path fill="#fff" d="M0 0h${size}v${size}H0z"/><path fill="#000" d="${path}"/></svg>`;
}

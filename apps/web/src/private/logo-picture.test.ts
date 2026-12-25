import { describe, expect, it } from 'vitest';
import { lookOf, withSize } from './logo-picture.js';

type Colour = [red: number, green: number, blue: number, solid: number];
const CLEAR: Colour = [0, 0, 0, 0];
const WHITE: Colour = [255, 255, 255, 255];
const INK: Colour = [20, 30, 50, 255];
const SAND: Colour = [214, 160, 60, 255];

/** A picture of 40 by 20 points: a ground, and what stands on it. */
function drawn(
  ground: Colour,
  ...blocks: [left: number, top: number, width: number, height: number, colour: Colour][]
) {
  const data = new Uint8ClampedArray(40 * 20 * 4);
  const paint = (left: number, top: number, width: number, height: number, colour: Colour) => {
    for (let y = top; y < top + height; y += 1)
      for (let x = left; x < left + width; x += 1) data.set(colour, (y * 40 + x) * 4);
  };
  paint(0, 0, 40, 20, ground);
  for (const block of blocks) paint(...block);
  return { data, width: 40, height: 20 };
}

describe('what of a picture is the logo', () => {
  it('is cut out of the empty ground around it', () => {
    const cut = { left: 10, top: 5, width: 20, height: 8, isForDark: false };
    expect(lookOf(drawn(WHITE, [10, 5, 20, 8, INK]))).toEqual(cut);
    expect(lookOf(drawn(CLEAR, [10, 5, 20, 8, INK]))).toEqual(cut);
  });

  it('is known for one that needs a dark ground when light letters stand on nothing', () => {
    expect(lookOf(drawn(CLEAR, [10, 5, 20, 8, WHITE]))?.isForDark).toBe(true);
    expect(lookOf(drawn(CLEAR, [4, 5, 6, 8, SAND], [12, 5, 20, 8, WHITE]))?.isForDark).toBe(true);
  });

  it('stays on the light ground when most of it is dark, or it brings a ground of its own', () => {
    expect(lookOf(drawn(CLEAR, [4, 5, 6, 8, WHITE], [12, 5, 20, 8, INK]))?.isForDark).toBe(false);
    expect(lookOf(drawn(CLEAR, [10, 5, 20, 8, SAND]))?.isForDark).toBe(false);
    expect(lookOf(drawn(INK, [10, 5, 20, 8, WHITE]))?.isForDark).toBe(false);
  });

  it('keeps an edge of a ground that has a colour', () => {
    expect(lookOf(drawn(INK, [10, 5, 20, 8, WHITE]))).toMatchObject({
      left: 9,
      top: 4,
      width: 22,
      height: 10,
    });
  });

  it('is the whole of a picture that fills its corners', () => {
    expect(lookOf(drawn(SAND, [0, 0, 20, 20, INK]))).toMatchObject({
      left: 0,
      top: 0,
      width: 40,
      height: 20,
    });
  });

  it('is nothing where nothing can be seen', () => {
    expect(lookOf(drawn(WHITE))).toBeNull();
    expect(lookOf(drawn(CLEAR))).toBeNull();
  });
});

describe('a drawing (SVG)', () => {
  it('is given a size where it has none of its own', () => {
    const sized = withSize('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 60"/>');
    expect(sized).toContain('width="1200"');
    expect(sized).toContain('height="240"');
  });

  it('is left as it is where its shape is not said', () => {
    const said = '<svg xmlns="http://www.w3.org/2000/svg" width="90" height="30"/>';
    expect(withSize(said)).toBe(said);
  });
});

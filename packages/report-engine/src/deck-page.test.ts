import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { BRAND_COLOR_KEYS, boxCharacters, parseBrandColors } from './deck-page.js';

/*
 * The brand colours a file is drawn in and the one rule of what fits a box of a slide
 * (decision 0031, "As built: S23"). The colours are config/brand.json's, read once where a
 * renderer is made; nothing in the engine holds a colour of its own.
 */

const BRAND_FILE = JSON.parse(
  readFileSync(new URL('../../../config/brand.json', import.meta.url), 'utf8'),
) as { colors: unknown };
const BRAND = parseBrandColors(BRAND_FILE.colors);

describe('parseBrandColors', () => {
  it('reads every colour of the brand as capitals without the sign, and refuses a block without one', () => {
    expect(Object.keys(BRAND)).toEqual(BRAND_COLOR_KEYS);
    for (const colour of Object.values(BRAND)) expect(colour).toMatch(/^[0-9A-F]{6}$/);
    expect(BRAND['chartSeries.1']).toBe('4C72D9');
    const colors = BRAND_FILE.colors as Record<string, Record<string, unknown>>;
    expect(() => parseBrandColors({ ...colors, status: { good: '#2E7D32' } })).toThrow(
      'config/brand.json: colors.status.watch is missing or not a colour',
    );
    expect(() => parseBrandColors({ ...colors, chartMuted: 'grey' })).toThrow(
      'config/brand.json: colors.chartMuted is missing or not a colour',
    );
    expect(() => parseBrandColors(null)).toThrow('config/brand.json: colors is missing');
  });

  it('counts the characters a box holds: its width without its insets, at seven points a character of body text', () => {
    // Ten characters of 88900 EMU, less two insets of 91440: 706120 EMU of room.
    expect(boxCharacters(889000, 'body')).toBe(7);
    expect(boxCharacters(889000, 'small')).toBe(9);
    expect(boxCharacters(889000, 'title')).toBe(3);
    expect(boxCharacters(100000, 'body')).toBe(0);
  });
});

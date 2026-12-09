/**
 * The entry must bundle for the browser and stay deterministic: no file it reaches imports a
 * Node module, reads the clock, draws a random number or parses a float.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import * as main from './index.js';

const here = fileURLToPath(new URL('.', import.meta.url));
const sources = readdirSync(here).filter((f) => f.endsWith('.ts') && !f.endsWith('.test.ts'));

describe('the entry of @pb/pptx', () => {
  it('exports the surface other packages rely on', () => {
    expect(Object.keys(main).sort()).toEqual([
      'DeckError',
      'EMU_PER_INCH',
      'EMU_PER_POINT',
      'FIRST_SHAPE_ID',
      'MAX_FONT_NAME_LENGTH',
      'MAX_SLIDE_SIDE',
      'MIN_SLIDE_SIDE',
      'READ_LIMITS',
      'TEXT_INSET',
      'TEXT_SIZES',
      'isTextSize',
      'readDeckLayout',
      'textSizeOf',
      'writeDeck',
    ]);
    expect([main.EMU_PER_INCH, main.EMU_PER_POINT, main.FIRST_SHAPE_ID]).toEqual([
      914_400, 12_700, 2,
    ]);
    expect(main.MAX_FONT_NAME_LENGTH).toBe(31);
  });

  it('reaches no Node module, and uses no wall clock, randomness or float parsing', () => {
    expect(sources.length).toBeGreaterThan(3);
    for (const file of sources) {
      const text = readFileSync(`${here}${file}`, 'utf8');
      expect(text, file).not.toMatch(/from ['"](node:|@pb\/xlsx\/node)|require\(/);
      expect(text, file).not.toMatch(/new Date\(|Date\.now\(|Math\.random\(|parseFloat\(|Number\(/);
    }
  });
});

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

describe('the entry of @pb/docx', () => {
  it('exports the surface other packages rely on', () => {
    expect(Object.keys(main).sort()).toEqual([
      'CELL_SIDE_MARGIN',
      'CELL_TEXT_SIZE',
      'DocumentError',
      'MAX_FONT_NAME_LENGTH',
      'MAX_PAGE_SIDE',
      'MAX_TABLE_COLUMNS',
      'MIN_PAGE_SIDE',
      'PARAGRAPH_STYLES',
      'READ_LIMITS',
      'isParagraphStyle',
      'readDocumentLayout',
      'writeDocument',
    ]);
    expect([main.MIN_PAGE_SIDE, main.MAX_PAGE_SIDE, main.MAX_TABLE_COLUMNS]).toEqual([
      144, 31_680, 63,
    ]);
    expect(main.MAX_FONT_NAME_LENGTH).toBe(31);
    // What a table cell holds, for the one rule of a figure's fit: 9 points, 5 clear each side.
    expect([main.CELL_TEXT_SIZE, main.CELL_SIDE_MARGIN]).toEqual([18, 100]);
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

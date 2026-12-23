/**
 * The main entry must bundle for the browser: no file it reaches imports a Node module, and
 * only the `@pb/xlsx/node` entry touches zlib.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import * as main from './index.js';
import * as layer from './package.js';

const here = fileURLToPath(new URL('.', import.meta.url));
const sources = readdirSync(here).filter((f) => f.endsWith('.ts') && !f.endsWith('.test.ts'));

describe('the main entry', () => {
  it('reaches no Node module and never re-exports the Node entry', () => {
    for (const file of sources.filter((f) => f !== 'node.ts')) {
      const text = readFileSync(`${here}${file}`, 'utf8');
      expect(text, file).not.toMatch(/from ['"]node:/);
      expect(text, file).not.toMatch(/require\(/);
      expect(text, file).not.toMatch(/['"]\.\/node\.js['"]/);
    }
  });

  it('exports the surface other packages rely on', () => {
    expect(Object.keys(main).sort()).toEqual([
      'MAX_CELL_TEXT_LENGTH',
      'MAX_COLUMNS',
      'MAX_COLUMN_WIDTH',
      'MAX_NUMBER_DIGITS',
      'MAX_ROWS',
      'MAX_SHEET_NAME_LENGTH',
      'NUMBER_STYLES',
      'READ_LIMITS',
      'STYLE_NAMES',
      'TEMPLATE_RECORD_SEPARATOR',
      'TEMPLATE_UNIT_SEPARATOR',
      'TEXT_STYLES',
      'WorkbookError',
      'cellReference',
      'columnIndex',
      'columnLetters',
      'decimalProblem',
      'isStyleName',
      'numberFormatOf',
      'parseCellReference',
      'readLayout',
      'readWorkbook',
      'readWorkbookAndLayout',
      'resolvePartPath',
      'sheetNameProblem',
      'templateKey',
      'validateSheetNames',
      'writeStyledWorkbook',
      'writeTableWorkbook',
      'writeWorkbook',
    ]);
    expect(main.READ_LIMITS).toEqual({
      maxCells: 200_000,
      maxTotalCells: 200_000,
      maxSheets: 64,
      maxDepth: 64,
      maxPartBytes: 16_777_216,
      maxTotalPartBytes: 67_108_864,
    });
    expect(Object.isFrozen(main.READ_LIMITS)).toBe(true);
  });

  it('exposes the zip and XML layer through the package entry, and nothing else (decision 0031, D4)', () => {
    expect(Object.keys(layer).sort()).toEqual([
      'concatBytes',
      'encodeUtf8',
      'escapeAttribute',
      'escapeText',
      'parseXml',
      'readZipDirectory',
      'readZipEntry',
      'writeZip',
    ]);
    const manifest = JSON.parse(readFileSync(`${here}../package.json`, 'utf8')) as {
      exports: Record<string, { default: string }>;
    };
    expect(manifest.exports['./package']?.default).toBe('./dist/package.js');
  });

  it('uses no wall clock, randomness or float parsing anywhere in the package', () => {
    for (const file of sources) {
      const text = readFileSync(`${here}${file}`, 'utf8');
      expect(text, file).not.toMatch(/new Date\(|Date\.now\(|Math\.random\(|parseFloat\(|Number\(/);
    }
  });
});

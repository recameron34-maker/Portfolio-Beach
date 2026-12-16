import { describe, expect, it } from 'vitest';
import { STYLED } from './fixtures/styled.js';
import { readLayout } from './layout.js';
import { nodeInflateRaw } from './node.js';
import { encodeUtf8, readZipDirectory, readZipEntry, writeZip } from './package.js';
import { writeStyledWorkbook, writeWorkbook } from './write.js';

const layoutOf = (bytes: Uint8Array) => readLayout(bytes, { inflateRaw: nodeInflateRaw });

describe('readLayout (decision 0031, D4 and D8)', () => {
  it('returns sheet order and names, column widths, the frozen pane and each cell with its style and number format', async () => {
    const layout = await layoutOf(writeStyledWorkbook(STYLED));
    expect(layout.sheets.map((s) => s.name)).toEqual(['Cover', 'Positions']);
    const [cover, positions] = layout.sheets;
    expect(cover?.columnWidths).toEqual([
      { column: 0, width: '28' },
      { column: 1, width: '44' },
    ]);
    expect(cover?.frozen).toBeNull();
    expect(cover?.cells).toEqual([
      { reference: 'A1', kind: 'text', style: 'title', numberFormat: 'General' },
      { reference: 'A3', kind: 'text', style: 'label', numberFormat: 'General' },
      { reference: 'B3', kind: 'text', style: 'text', numberFormat: 'General' },
      { reference: 'A4', kind: 'text', style: 'label', numberFormat: 'General' },
      { reference: 'B4', kind: 'number', style: 'integer', numberFormat: '#,##0' },
      { reference: 'B5', kind: 'text', style: 'note', numberFormat: 'General' },
    ]);
    expect(positions?.columnWidths.map((c) => c.width)).toEqual(['16', '30', '18', '12']);
    expect(positions?.frozen).toEqual({ rows: 1, columns: 0 });
    expect(positions?.cells.slice(0, 4).map((c) => c.style)).toEqual(Array(4).fill('header'));
    expect(positions?.cells.slice(4)).toEqual([
      { reference: 'A2', kind: 'text', style: 'text', numberFormat: 'General' },
      { reference: 'B2', kind: 'text', style: 'text', numberFormat: 'General' },
      { reference: 'C2', kind: 'number', style: 'money', numberFormat: '#,##0.00' },
      { reference: 'D2', kind: 'number', style: 'percent', numberFormat: '0.00%' },
      { reference: 'A3', kind: 'text', style: 'text', numberFormat: 'General' },
      { reference: 'B3', kind: 'text', style: 'text', numberFormat: 'General' },
      { reference: 'C3', kind: 'text', style: 'text', numberFormat: 'General' },
      { reference: 'D3', kind: 'number', style: 'percent', numberFormat: '0.00%' },
    ]);
  });

  it('reads a text-only workbook as plain text cells with no width and no pane', async () => {
    const layout = await layoutOf(writeWorkbook([{ name: 'Only', rows: [['a', '1'], []] }]));
    expect(layout.sheets).toEqual([
      {
        name: 'Only',
        columnWidths: [],
        frozen: null,
        cells: [
          { reference: 'A1', kind: 'text', style: 'text', numberFormat: 'General' },
          { reference: 'B1', kind: 'text', style: 'text', numberFormat: 'General' },
        ],
      },
    ]);
  });

  it('reads a format outside the closed list as no style, a column range, and a pane frozen both ways', async () => {
    const bytes = writeStyledWorkbook(STYLED);
    const directory = readZipDirectory(bytes);
    const decoder = new TextDecoder();
    const entries = [];
    for (const entry of directory.values()) {
      let text = decoder.decode(await readZipEntry(bytes, entry, nodeInflateRaw, 1 << 24));
      if (entry.name === 'xl/styles.xml') {
        text = text.replace('numFmtId="4" fontId="0"', 'numFmtId="14" fontId="0"');
      }
      if (entry.name === 'xl/worksheets/sheet2.xml') {
        text = text
          .replace(
            '<pane ySplit="1" topLeftCell="A2" activePane="bottomLeft"',
            '<pane xSplit="2" ySplit="1" topLeftCell="C2" activePane="bottomRight"',
          )
          .replace(
            /<cols>.*<\/cols>/,
            '<cols><col min="2" max="3" width="9.5" customWidth="1"/></cols>',
          );
      }
      entries.push({ name: entry.name, data: encodeUtf8(text) });
    }
    const positions = (await layoutOf(writeZip(entries))).sheets[1];
    expect(positions?.frozen).toEqual({ rows: 1, columns: 2 });
    expect(positions?.columnWidths).toEqual([
      { column: 1, width: '9.5' },
      { column: 2, width: '9.5' },
    ]);
    expect(positions?.cells.find((c) => c.reference === 'C2')).toEqual({
      reference: 'C2',
      kind: 'number',
      style: null,
      numberFormat: 'mm-dd-yy',
    });
  });

  it('says which day the workbook counts its date cells from: 1900 unless the workbook says 1904', async () => {
    const bytes = writeStyledWorkbook(STYLED);
    expect((await layoutOf(bytes)).date1904).toBe(false);
    const decoder = new TextDecoder();
    const withProperties = async (properties: string): Promise<Uint8Array> => {
      const entries = [];
      for (const entry of readZipDirectory(bytes).values()) {
        let text = decoder.decode(await readZipEntry(bytes, entry, nodeInflateRaw, 1 << 24));
        if (entry.name === 'xl/workbook.xml') {
          // The workbook's properties come first among its children.
          expect(text).toMatch(/<workbook [^>]*>/);
          text = text.replace(/(<workbook [^>]*>)/, `$1${properties}`);
        }
        entries.push({ name: entry.name, data: encodeUtf8(text) });
      }
      return writeZip(entries);
    };
    expect((await layoutOf(await withProperties('<workbookPr date1904="1"/>'))).date1904).toBe(
      true,
    );
    expect((await layoutOf(await withProperties('<workbookPr date1904="true"/>'))).date1904).toBe(
      true,
    );
    expect((await layoutOf(await withProperties('<workbookPr date1904="0"/>'))).date1904).toBe(
      false,
    );
    expect((await layoutOf(await withProperties('<workbookPr/>'))).date1904).toBe(false);
  });
});

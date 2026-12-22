import { describe, expect, it } from 'vitest';
import { STYLED } from './fixtures/styled.js';
import { readLayout, readWorkbookAndLayout } from './layout.js';
import { nodeInflateRaw } from './node.js';
import { encodeUtf8, readZipDirectory, readZipEntry, writeZip } from './package.js';
import { readWorkbook } from './read.js';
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

/** The parts of the styled workbook with some of them changed. */
async function changed(edit: (name: string, text: string) => string): Promise<Uint8Array> {
  const bytes = writeStyledWorkbook(STYLED);
  const decoder = new TextDecoder();
  const entries = [];
  for (const entry of readZipDirectory(bytes).values()) {
    const text = decoder.decode(await readZipEntry(bytes, entry, nodeInflateRaw, 1 << 24));
    entries.push({ name: entry.name, data: encodeUtf8(edit(entry.name, text)) });
  }
  return writeZip(entries);
}

const COVER = 'xl/worksheets/sheet1.xml';

describe('what a sheet hides, merges and never worked out (decision 0041, D7)', () => {
  it('says which sheets, rows and columns are hidden, and nothing when none is', async () => {
    const plain = await layoutOf(writeStyledWorkbook(STYLED));
    expect(plain.sheets.map((s) => s.hidden)).toEqual([undefined, undefined]);
    const bytes = await changed((name, text) => {
      if (name === 'xl/workbook.xml')
        return text.replace(
          '<sheet name="Positions"',
          '<sheet name="Positions" state="veryHidden"',
        );
      if (name !== COVER) return text;
      return text
        .replace('<row r="4"', '<row r="4" hidden="1"')
        .replace(/<cols>.*<\/cols>/, '<cols><col min="2" max="3" hidden="true"/></cols>');
    });
    const [cover, positions] = (await layoutOf(bytes)).sheets;
    expect(cover?.hidden).toEqual({ sheet: false, rows: [3], columns: [1, 2] });
    expect(positions?.hidden).toEqual({ sheet: true, rows: [], columns: [] });
  });

  it('gives the merged ranges by their corners, a range of one cell and all', async () => {
    const bytes = await changed((name, text) =>
      name === COVER
        ? text.replace(
            '</sheetData>',
            '</sheetData><mergeCells count="2"><mergeCell ref="A1:B2"/><mergeCell ref="B5"/></mergeCells>',
          )
        : text,
    );
    const [cover, positions] = (await layoutOf(bytes)).sheets;
    expect(cover?.merged).toEqual([
      { from: { row: 0, column: 0 }, to: { row: 1, column: 1 } },
      { from: { row: 4, column: 1 }, to: { row: 4, column: 1 } },
    ]);
    expect(positions?.merged).toBeUndefined();
    const bad = await changed((name, text) =>
      name === COVER
        ? text.replace(
            '</sheetData>',
            '</sheetData><mergeCells><mergeCell ref="A1:"/></mergeCells>',
          )
        : text,
    );
    await expect(layoutOf(bad)).rejects.toMatchObject({
      code: 'malformed',
      message: 'Sheet Cover merges "A1:", which is not a range of cells',
    });
  });

  it('marks a formula whose result the file does not hold, and no other cell', async () => {
    const bytes = await changed((name, text) =>
      name === COVER
        ? text.replace(
            /<c r="B4"[^>]*>.*?<\/c>/,
            '<c r="B4"><f>SUM(B1:B3)</f></c><c r="C4"><f>1+1</f><v>2</v></c>',
          )
        : text,
    );
    const cells = (await layoutOf(bytes)).sheets[0]?.cells ?? [];
    expect(cells.find((c) => c.reference === 'B4')).toEqual({
      reference: 'B4',
      kind: 'empty',
      style: 'text',
      numberFormat: 'General',
      unsaved: true,
    });
    expect(cells.find((c) => c.reference === 'C4')).toEqual({
      reference: 'C4',
      kind: 'number',
      style: 'text',
      numberFormat: 'General',
    });
  });

  it('marks a formula whose place for the result was left empty, or holds a stand-in nought', async () => {
    const unsavedIn = async (cells: string, calculation = ''): Promise<string[]> => {
      const bytes = await changed((name, text) =>
        name === COVER
          ? text.replace(/<c r="A4".*?(?=<\/row>)/, cells)
          : text.replace('</workbook>', `${calculation}</workbook>`),
      );
      const { sheets } = await layoutOf(bytes);
      return (sheets[0]?.cells ?? []).flatMap((c) => (c.unsaved === true ? c.reference : []));
    };
    // A formula that gives an empty text has a result, and it is the empty text.
    const empty =
      '<c r="A4"><f>SUM(A1:A3)</f><v></v></c><c r="B4" t="str"><f>IF(A1="","",A1)</f><v></v></c>';
    expect(await unsavedIn(empty)).toEqual(['A4']);
    // A program that works nothing out writes a nought and asks for it all to be worked out on opening.
    const noughts = '<c r="A4"><f>A1*2</f><v>0</v></c><c r="B4"><v>0</v></c>';
    const asks = '<calcPr calcId="124519" fullCalcOnLoad="1"/>';
    expect(await unsavedIn(noughts)).toEqual([]);
    expect(await unsavedIn(noughts, asks)).toEqual(['A4']);
    // Beside a result that is not nought, a nought is one too.
    expect(await unsavedIn(`${noughts}<c r="C4"><f>1+1</f><v>2</v></c>`, asks)).toEqual([]);
  });

  it('places a cell or a row without a reference where the text reader places it', async () => {
    const bytes = await changed((name, text) =>
      name === COVER
        ? text.replace(
            /<sheetData>.*<\/sheetData>/,
            '<sheetData><row><c><v>1</v></c><c r="C1"><v>2</v></c><c><v>3</v></c></row><row/><row><c><v>4</v></c></row></sheetData>',
          )
        : text,
    );
    const cells = (await layoutOf(bytes)).sheets[0]?.cells ?? [];
    expect(cells.map((c) => c.reference)).toEqual(['A1', 'C1', 'D1', 'A3']);
  });
});

describe('readWorkbookAndLayout', () => {
  it('gives what the two readers give, from one reading of each part', async () => {
    const bytes = writeStyledWorkbook(STYLED);
    let inflated = 0;
    const counted = {
      inflateRaw: (data: Uint8Array, size: number) => {
        inflated += 1;
        return nodeInflateRaw(data, size);
      },
    };
    const { workbook, layout } = await readWorkbookAndLayout(bytes, counted);
    expect(workbook).toEqual(await readWorkbook(bytes, counted));
    expect(layout).toEqual(await readLayout(bytes, counted));
    // The writer stores its parts, so what proves one reading is the byte budget: twice the
    // workbook would pass a budget of once the workbook.
    expect(inflated).toBe(0);
    const once = [...readZipDirectory(bytes).values()].reduce((n, e) => n + e.uncompressedSize, 0);
    await expect(
      readWorkbookAndLayout(bytes, { inflateRaw: nodeInflateRaw, maxTotalPartBytes: once }),
    ).resolves.toEqual({ workbook, layout });
  });

  it('keeps the limits of the text reader', async () => {
    const bytes = writeWorkbook([{ name: 'S', rows: [['a', 'b', 'c']] }]);
    await expect(
      readWorkbookAndLayout(bytes, { inflateRaw: nodeInflateRaw, maxCells: 2 }),
    ).rejects.toMatchObject({ code: 'too_large', message: 'Sheet S has more than 2 cells' });
  });
});

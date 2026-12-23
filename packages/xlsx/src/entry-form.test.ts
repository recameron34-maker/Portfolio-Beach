import { describe, expect, it } from 'vitest';
import { nodeInflateRaw } from './node.js';
import { readWorkbookAndLayout } from './layout.js';
import { STYLED_STYLES_XML } from './styles.js';
import { writeStyledWorkbook, type StyledCell, type StyledWorkbookInput } from './write.js';
import { readZipDirectory, readZipEntry } from './zip.js';

/*
 * A workbook that is handed out to be filled in (decision 0041, D23): its headings show how much
 * they are needed, its texts wrap and a column offers the values of a list. A workbook of a report
 * has none of it and stays the same to the byte (decision 0031, D4).
 */

async function part(bytes: Uint8Array, name: string): Promise<string> {
  const entry = readZipDirectory(bytes).get(name);
  if (!entry) throw new Error(`no part ${name}`);
  return new TextDecoder().decode(await readZipEntry(bytes, entry, nodeInflateRaw, 1 << 24));
}

const HEADINGS = {
  needed: { fill: '1A2C42', text: 'FFFFFF' },
  wanted: { fill: 'EAE3D6', text: '1A2C42' },
  later: { fill: 'F2F2F2', text: '565E6B' },
} as const;

const form = (more: Partial<StyledWorkbookInput> = {}): StyledWorkbookInput => ({
  headings: HEADINGS,
  sheets: [
    {
      name: 'Holdings',
      rows: [
        [
          { t: 'text', v: 'Company', style: 'needed' },
          { t: 'text', v: 'Deal type', style: 'wanted' },
          { t: 'text', v: 'Stage', style: 'later' },
        ],
        [{ t: 'text', v: 'One of our investments, at a date.', style: 'prose' }],
      ],
      choices: [
        {
          column: 1,
          fromRow: 1,
          toRow: 4999,
          list: { sheet: 'The lists', column: 0, fromRow: 1, toRow: 2 },
        },
      ],
    },
    {
      name: 'The lists',
      rows: [
        [{ t: 'text', v: 'Deal type', style: 'header' }],
        [{ t: 'text', v: 'Co-invest' }],
        [{ t: 'text', v: 'Continuation vehicle' }],
      ],
    },
  ],
  ...more,
});

describe('a workbook to be filled in', () => {
  it('colours a heading by how much it is needed, and wraps a text', async () => {
    const bytes = writeStyledWorkbook(form());
    const styles = await part(bytes, 'xl/styles.xml');
    for (const { fill, text } of Object.values(HEADINGS)) {
      expect(styles).toContain(
        `<fill><patternFill patternType="solid"><fgColor rgb="FF${fill}"/><bgColor indexed="64"/></patternFill></fill>`,
      );
      expect(styles).toContain(`<color rgb="FF${text}"/>`);
    }
    expect(styles).toContain('<cellXfs count="12">');
    const { workbook, layout } = await readWorkbookAndLayout(bytes, {
      inflateRaw: nodeInflateRaw,
    });
    expect(workbook.sheets[0]?.rows[0]).toEqual(['Company', 'Deal type', 'Stage']);
    expect(layout.sheets[0]?.cells).toHaveLength(4);
  });

  it('shows a plain number with every digit it has, and refuses one in a report', async () => {
    const rate: StyledCell = { t: 'number', v: '1.0832', style: 'plain' };
    const [, lists] = form().sheets;
    const bytes = writeStyledWorkbook({
      headings: HEADINGS,
      sheets: [{ name: 'Rates', rows: [[rate]] }, lists!],
    });
    // No style of its own: the first format of a workbook is the general one.
    expect(await part(bytes, 'xl/worksheets/sheet1.xml')).toContain('<c r="A1"><v>1.0832</v></c>');
    expect(await part(bytes, 'xl/styles.xml')).toContain('<cellXfs count="12">');
    const { workbook } = await readWorkbookAndLayout(bytes, { inflateRaw: nodeInflateRaw });
    expect(workbook.sheets[0]?.rows[0]).toEqual(['1.0832']);
    expect(() => writeStyledWorkbook({ sheets: [{ name: 'Rates', rows: [[rate]] }] })).toThrow(
      /Cell A1 on sheet Rates has the style "plain", which is not one of/,
    );
    expect(() =>
      writeStyledWorkbook({
        headings: HEADINGS,
        sheets: [{ name: 'Rates', rows: [[{ ...rate, v: '1,0832' }]] }],
      }),
    ).toThrow(/Cell A1 on sheet Rates/);
  });

  it('offers a column the values of a list, and lets any other be typed', async () => {
    const sheet = await part(writeStyledWorkbook(form()), 'xl/worksheets/sheet1.xml');
    expect(sheet).toContain(
      '</sheetData><dataValidations count="1"><dataValidation type="list" allowBlank="1" sqref="B2:B5000">' +
        "<formula1>'The lists'!$A$2:$A$3</formula1></dataValidation></dataValidations></worksheet>",
    );
  });

  it('leaves a workbook without colours of its own as it was, to the byte', async () => {
    const plain: StyledWorkbookInput = {
      sheets: [{ name: 'Figures', rows: [[{ t: 'number', v: '12.5', style: 'money' }]] }],
    };
    expect(await part(writeStyledWorkbook(plain), 'xl/styles.xml')).toBe(STYLED_STYLES_XML);
  });

  it('refuses what a program could not open, or would open as something else', () => {
    const with_ = (cell: unknown): StyledWorkbookInput => ({
      sheets: [{ name: 'Holdings', rows: [[cell as StyledCell]] }],
    });
    // A heading has no colours of its own to fall back on.
    expect(() => writeStyledWorkbook(with_({ t: 'text', v: 'Company', style: 'needed' }))).toThrow(
      /Cell A1 on sheet Holdings has the style "needed"/,
    );
    expect(() =>
      writeStyledWorkbook({
        ...form(),
        headings: { ...HEADINGS, needed: { fill: 'navy', text: 'FFFFFF' } },
      }),
    ).toThrow(/six hexadecimal digits/);
    const [holdings] = form().sheets;
    expect(() =>
      writeStyledWorkbook({ headings: HEADINGS, sheets: holdings === undefined ? [] : [holdings] }),
    ).toThrow(/names the sheet The lists, which is not in the workbook/);
  });
});

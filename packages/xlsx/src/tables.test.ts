import { describe, expect, it } from 'vitest';
import { WorkbookError } from './errors.js';
import { nodeInflateRaw } from './node.js';
import { readWorkbook } from './read.js';
import { STYLED_STYLES_XML, TABLE_STYLES, TABLE_STYLES_XML } from './styles.js';
import { writeTableWorkbook } from './write.js';
import type { TableCell } from './write.js';
import { readZipDirectory, readZipEntry } from './zip.js';

const part = async (bytes: Uint8Array, name: string): Promise<string> => {
  const entry = readZipDirectory(bytes).get(name);
  if (entry === undefined) throw new Error(`no part ${name}`);
  return new TextDecoder().decode(await readZipEntry(bytes, entry, nodeInflateRaw, 1 << 24));
};
const tableOf = (...cells: TableCell[]): Uint8Array =>
  writeTableWorkbook({ sheets: [{ name: 'Rows', rows: [cells] }] });
const refusal = (cell: unknown): string => {
  try {
    tableOf(cell as TableCell);
  } catch (error) {
    expect(error).toBeInstanceOf(WorkbookError);
    return (error as WorkbookError).message;
  }
  throw new Error('expected a WorkbookError');
};

describe('writeTableWorkbook (decision 0041, D31)', () => {
  it('writes a day and a moment as the number a spreadsheet counts, and reads them back so', async () => {
    const bytes = tableOf(
      { t: 'day', v: '2025-06-30' },
      { t: 'moment', v: '2025-06-30T18:00:00.000Z' },
      { t: 'day', v: '1900-03-01' },
      { t: 'day', v: '2024-02-29' },
    );
    const { sheets } = await readWorkbook(bytes, { inflateRaw: nodeInflateRaw });
    // As Excel numbers them: June 30, 2025 is day 45838, and 6 pm three quarters of a day more.
    expect(sheets[0]?.rows).toEqual([['45838', '45838.7500000000', '61', '45351']]);
    const sheet = await part(bytes, 'xl/worksheets/sheet1.xml');
    expect(sheet).toContain('<c r="A1" s="10"><v>45838</v></c>');
    expect(sheet).toContain('<c r="B1" s="11"><v>45838.7500000000</v></c>');
  });

  it('writes a year without a comma and a multiple as itself, and text as text', async () => {
    const bytes = tableOf(
      { t: 'number', v: '2021', style: 'year' },
      { t: 'number', v: '1.5238', style: 'multiple' },
      { t: 'number', v: '-1250.25', style: 'money' },
      { t: 'text', v: '=1+1' },
      { t: 'text', v: '@x', style: 'label' },
      { t: 'empty' },
    );
    const sheet = await part(bytes, 'xl/worksheets/sheet1.xml');
    expect(sheet).toContain(
      '<c r="A1" s="8"><v>2021</v></c><c r="B1" s="9"><v>1.5238</v></c><c r="C1" s="5"><v>-1250.25</v></c>',
    );
    expect(sheet).toContain('<c r="D1" t="inlineStr"><is><t>=1+1</t></is></c>');
    expect(sheet).toContain('<c r="E1" s="1" t="inlineStr"><is><t>@x</t></is></c></row>');
    expect(sheet).not.toMatch(/<f[ >/]/);
  });

  it('holds the closed list of a report first, then the styles of a table with their formats', async () => {
    expect(await part(tableOf({ t: 'empty' }), 'xl/styles.xml')).toBe(TABLE_STYLES_XML);
    const formats = (xml: string): string =>
      /<cellXfs count="\d+">(.*)<\/cellXfs>/.exec(xml)?.[1] ?? '';
    expect(formats(TABLE_STYLES_XML).startsWith(formats(STYLED_STYLES_XML))).toBe(true);
    expect(TABLE_STYLES_XML).toContain(`<cellXfs count="${8 + TABLE_STYLES.length}">`);
    expect(TABLE_STYLES_XML).toContain(
      '<numFmts count="3"><numFmt numFmtId="164" formatCode="0.00&quot;x&quot;"/><numFmt numFmtId="165" formatCode="mmm d, yyyy"/><numFmt numFmtId="166" formatCode="mmm d, yyyy hh:mm"/></numFmts><fonts',
    );
  });

  it('refuses a day that is none, one before the calendar of a spreadsheet, and a figure it cannot keep', () => {
    for (const v of ['2025-06-31', '06/30/2025', '2025-06-30T00:00:00Z', '', undefined])
      expect(refusal({ t: 'day', v }), String(v)).toContain('Cell A1 on sheet Rows is not a day');
    for (const v of ['2025-06-30', '2025-06-30T25:00:00.000Z', '2025-06-30T12:00:00+02:00'])
      expect(refusal({ t: 'moment', v }), v).toContain('Cell A1 on sheet Rows is not a moment');
    expect(refusal({ t: 'day', v: '1900-02-28' })).toContain('before March 1, 1900');
    expect(refusal({ t: 'number', v: '1.12345678901234567', style: 'multiple' })).toContain(
      '15 digits',
    );
    expect(refusal({ t: 'number', v: '2021', style: 'colour' })).toContain('colour');
    expect(refusal({ t: 'text', v: 'a', style: 'year' })).toContain('year');
    expect(refusal(null)).toContain('Cell A1');
  });
});

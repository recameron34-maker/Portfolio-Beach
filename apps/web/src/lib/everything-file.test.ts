import { describe, expect, it } from 'vitest';
import { parseCsv } from '@pb/validation';
import { readWorkbookAndLayout } from '@pb/xlsx';
import { nodeInflateRaw } from '@pb/xlsx/node';
import { readZipDirectory, readZipEntry } from '@pb/xlsx/package';
import { everythingFixture } from '../test/fixtures-everything.js';
import { everythingFile } from './everything-file.js';

/*
 * "Everything, for your own models" as a file (decision 0041, D31): a sheet under each name of the
 * answer, its columns under theirs, figures as figures and words as words.
 */

describe('as a workbook', () => {
  it('has a sheet for each of the answer behind the one that says what it is', async () => {
    const { workbook, layout } = await readWorkbookAndLayout(
      everythingFile(everythingFixture(), 'workbook', 'The model of the quarter'),
      { inflateRaw: nodeInflateRaw },
    );
    expect(workbook.sheets.map(({ name }) => name)).toEqual([
      'About this file',
      'Positions',
      'Contacts',
    ]);
    const [about, positions, contacts] = workbook.sheets;
    expect(positions?.rows[0]).toEqual(['Key', 'Company', 'Investment date', 'NAV', 'Gross IRR']);
    expect(contacts?.rows).toEqual([['Key', 'Email']]);
    const cells = new Map(layout.sheets[1]?.cells.map((cell) => [cell.reference, cell]));
    expect(cells.get('D2')).toMatchObject({ kind: 'number', numberFormat: '#,##0.00' });
    expect(positions?.rows[1]?.[3]).toBe('12450950.10');
    expect(cells.get('C2')).toMatchObject({ kind: 'number', numberFormat: 'mmm d, yyyy' });
    expect(cells.get('E2')).toMatchObject({ kind: 'number' });
    // A name is a name, whatever it begins with, and what is not known is an empty cell.
    expect(cells.get('B3')).toMatchObject({ kind: 'text' });
    expect(positions?.rows[2]?.[1]).toBe('=1+1');
    expect(cells.has('D3')).toBe(false);
    const said = new Map(about?.rows.map(([name, words]) => [name, words]));
    expect(JSON.stringify(about?.rows)).toContain(
      'Notes, tasks, documents and the steps of a deal are not in it.',
    );
    expect(said.get('Rows')).toBe('3');
    expect(said.get('Reason')).toBe('The model of the quarter');
    expect(said.get('Version of the names')).toBe('1');
    expect(said.get('Currency')).toBe('USD unless a column says otherwise, amounts in full');
    expect(said.get('Other currencies')).toMatch(
      /^The column Currency says what the amounts of a row are in: a vehicle has its figures in its own currency/,
    );
    expect(said.get('Positions')).toBe(
      'One investment of one vehicle, as it stands on the day. 3 rows.',
    );
    expect(said.get('Contacts')).toBe(
      'A person at a sponsor. Not for the role of the person who made this file: the headings, and no rows.',
    );
    // It is of no list, so it speaks of no filter.
    expect(said.has('Filters')).toBe(false);
  });
});

describe('as files of values', () => {
  const read = async (): Promise<Map<string, string>> => {
    const bytes = everythingFile(everythingFixture(), 'csv', undefined);
    const texts = new Map<string, string>();
    for (const [name, entry] of readZipDirectory(bytes))
      texts.set(
        name,
        new TextDecoder('utf-8', { ignoreBOM: true }).decode(
          await readZipEntry(bytes, entry, nodeInflateRaw, 1_000_000),
        ),
      );
    return texts;
  };

  it('has one for each sheet, under its name, beside a text that says what they are', async () => {
    const texts = await read();
    expect([...texts.keys()]).toEqual(['About this file.txt', 'Positions.csv', 'Contacts.csv']);
    // Without the mark a spreadsheet would read "Café" as other letters.
    for (const text of texts.values()) expect(text.startsWith('\ufeff')).toBe(true);
    const about = texts.get('About this file.txt') ?? '';
    expect(about).toContain('Made by: Avery Example\r\n');
    expect(about).toContain('As of: 2025-06-30\r\n');
    expect(about).toContain('percentages as a share of one (0.125 is 12.5%)');
  });

  it('writes each figure as the API has it, and a name that begins like a formula with an apostrophe', async () => {
    const texts = await read();
    expect(parseCsv(texts.get('Positions.csv') ?? '')).toEqual({
      header: ['Key', 'Company', 'Investment date', 'NAV', 'Gross IRR'],
      rows: [
        ['a-1', 'Trial Cedar Holdings', '2023-04-14', '12450950.10', '0.1834'],
        ['a-2', "'=1+1", '', '', ''],
        // A figure below zero is a figure.
        ['a-3', 'Example Café, Sample & Co', '2024-02-01', '-700000.00', ''],
      ],
    });
    expect(parseCsv(texts.get('Contacts.csv') ?? '')).toEqual({
      header: ['Key', 'Email'],
      rows: [],
    });
  });
});

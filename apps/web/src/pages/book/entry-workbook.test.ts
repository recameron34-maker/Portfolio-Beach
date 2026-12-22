import { describe, expect, it } from 'vitest';
import type { Taxonomy } from '@pb/contracts';
import {
  BOOK_FILE_LIMITS,
  BOOK_KIND_ORDER,
  BOOK_KIND_SPECS,
  readBookFile,
  workbookGrids,
} from '@pb/validation';
import type { BookGrid } from '@pb/validation';
import { nodeInflateRaw } from '@pb/xlsx/node';
import definitions from '../../../../../config/definitions.json';
import {
  SENT_SHEETS,
  sentWorkbook,
} from '../../../../../packages/validation/src/book/entry-workbook.sent.js';
import { entrySheets, entryWorkbook } from './entry-workbook.js';
import { ENTRY_WORKBOOK_NAME, instructions } from './entry-words.js';

/*
 * The portal's own blank workbook is the file teams were given on 2026-12-22 (decision 0041, D23):
 * the same sheets in the same order, the same words, and a reader that finds nothing in it to ask
 * about. The lists here are the ones that file was given out with.
 */

const grid = (name: string): BookGrid => {
  const found = sentWorkbook().find((one) => one.name === name);
  if (found === undefined) throw new Error(`no sheet ${name}`);
  return found;
};
const textsOf = ({ rows }: Pick<BookGrid, 'rows'>): string[][] =>
  rows.map((row) => row.map(({ text }) => text));

/** The domain of each list of that file, by the words over it, where they are not the domain's own. */
const DOMAINS: Readonly<Record<string, string>> = {
  'Cash flow type': 'flow_type',
  'Preference on': 'preference_base',
  'Anti-dilution': 'anti_dilution',
  'Security right': 'right_type',
};
/** The lists of the record that are not on record yet, or are not kept as a list. */
const NOT_ON_RECORD = new Set([
  'Yes or no',
  'Deal stage',
  ...[
    'Security type',
    'Participation',
    'Dividend form',
    'Compounding',
    'Accrued on conversion',
    'Preference on',
    'Anti-dilution',
    'Security right',
  ],
]);
function sentTaxonomy(): Taxonomy {
  const [titles = [], ...rows] = textsOf(grid('Lists'));
  return {
    domains: titles.flatMap((title, at) =>
      NOT_ON_RECORD.has(title)
        ? []
        : [
            {
              domain: DOMAINS[title] ?? title.toLowerCase().replaceAll(' ', '_'),
              terms: rows.flatMap((row, order) => {
                const label = row[at] ?? '';
                if (label === '') return [];
                return [
                  { code: `x.${order}`, label, parentCode: null, active: true, sortOrder: order },
                ];
              }),
            },
          ],
    ),
  };
}

/** The workbook as a program opens it. */
const opened = (taxonomy = sentTaxonomy()): Promise<BookGrid[]> =>
  workbookGrids(entryWorkbook(taxonomy), {
    inflateRaw: nodeInflateRaw,
    limits: BOOK_FILE_LIMITS,
  });
const trimmed = (rows: readonly (readonly string[])[]): string[][] =>
  rows.map((row) => row.slice(0, row.findLastIndex((text) => text !== '') + 1));

describe('the blank workbook', () => {
  it('has the sheets of the one teams were given, in its order, each with its line and headings', async () => {
    const sheets = await opened();
    expect(sheets.map(({ name }) => name)).toEqual(sentWorkbook().map(({ name }) => name));
    for (const { name, over, headings } of SENT_SHEETS) {
      const sheet = sheets.find((one) => one.name === name);
      expect(trimmed(textsOf(sheet ?? { rows: [] })), name).toEqual([[over], headings]);
    }
  });

  it('says how to fill it in the words of that one', async () => {
    const [readMe] = await opened();
    expect(readMe?.name).toBe('Read me');
    expect(trimmed(textsOf(readMe ?? { rows: [] }))).toEqual(trimmed(textsOf(grid('Read me'))));
  });

  it('explains every column in the words of that one, and says which are read by now', async () => {
    const guide = textsOf(
      (await opened()).find(({ name }) => name === 'Field guide') ?? { rows: [] },
    );
    const [headings, ...sent] = textsOf(grid('Field guide'));
    expect(guide[0]).toEqual(headings);
    for (const line of sent) expect(guide, `${line[0]}, ${line[1]}`).toContainEqual(line);
    // One line for each column of each sheet, in their order.
    expect(guide.slice(1).map(([sheet, column]) => [sheet, column])).toEqual(
      SENT_SHEETS.flatMap(({ name, headings: columns }) => columns.map((column) => [name, column])),
    );
    for (const [sheet, column, , means, how] of guide.slice(1)) {
      expect(means, `${sheet}, ${column}`).toMatch(/\.$/);
      expect(how, `${sheet}, ${column}`).toMatch(/\.$/);
    }
    const kinds = new Set(BOOK_KIND_ORDER.map((kind) => BOOK_KIND_SPECS[kind].plural));
    for (const [sheet = '', column, , , , , read] of guide.slice(1))
      if (!kinds.has(sheet)) expect(read, `${sheet}, ${column}`).toBe('Next');
    expect(guide).toContainEqual(expect.arrayContaining(['Company quarters', 'At entry', 'Now']));
  });

  it('names the values of every list, and offers them under the columns that take them', async () => {
    const lists = textsOf((await opened()).find(({ name }) => name === 'Lists') ?? { rows: [] });
    const sent = textsOf(grid('Lists'));
    expect(lists[0]).toEqual(sent[0]);
    // The file itself has more lines than are kept here of it.
    expect(trimmed(lists).slice(0, sent.length)).toEqual(trimmed(sent));

    const sheets = entrySheets(sentTaxonomy());
    const holdings = sheets.find(({ name }) => name === 'Holdings');
    const dealType = sent[0]?.indexOf('Deal type') ?? -1;
    expect(holdings?.choices?.[0]).toEqual({
      column: SENT_SHEETS.find(({ name }) => name === 'Holdings')?.headings.indexOf('Deal type'),
      fromRow: 2,
      toRow: 4999,
      list: { sheet: 'Lists', column: dealType, fromRow: 1, toRow: 5 },
    });
    // "Yes or no" is a list like the others.
    expect(sheets.find(({ name }) => name === 'Company quarters')?.choices).toHaveLength(1);
  });

  it('takes a list as it stands on record, one it was not given out with as well', () => {
    const { domains } = sentTaxonomy();
    const taxonomy: Taxonomy = {
      domains: domains.map((one) =>
        one.domain === 'sponsor_tier'
          ? {
              ...one,
              terms: [
                { code: 'a', label: 'Second', parentCode: null, active: true, sortOrder: 2 },
                { code: 'b', label: 'First', parentCode: null, active: true, sortOrder: 1 },
                { code: 'c', label: 'Closed', parentCode: null, active: false, sortOrder: 3 },
              ],
            }
          : one,
      ),
    };
    const lists = entrySheets(taxonomy).find(({ name }) => name === 'Lists');
    const at = lists?.rows[0]?.findIndex((c) => c.t === 'text' && c.v === 'Sponsor tier') ?? -1;
    const tiers = lists?.rows.slice(1).flatMap((row) => {
      const cell = row[at];
      return cell?.t === 'text' ? [cell.v] : [];
    });
    expect(tiers).toEqual(['First', 'Second']);
  });

  it('comes back with no row, no problem and every heading known', async () => {
    const reading = readBookFile({
      fileName: ENTRY_WORKBOOK_NAME,
      grids: await opened(),
      lists: new Map(sentTaxonomy().domains.map(({ domain, terms }) => [domain, terms])),
      bookCurrency: 'USD',
      limits: { maxRows: 5000 },
    });
    expect(reading.rows).toEqual([]);
    const said = [...reading.findings, ...reading.sheets.flatMap(({ findings }) => findings)];
    expect(said.filter(({ severity }) => severity !== 'note')).toEqual([]);
    expect(reading.sheets.flatMap(({ needs }) => needs)).toEqual([]);
    for (const { name, kind, columns } of reading.sheets) {
      if (kind === null) continue;
      const later = SENT_SHEETS.find((sheet) => sheet.name === name)?.headings.slice(
        columns.filter(({ field }) => field !== null).length,
      );
      expect(columns.filter(({ field }) => field === null).map(({ heading }) => heading)).toEqual(
        later,
      );
    }
  });
});

describe('the instructions beside it', () => {
  it('name the workbook, its sheets and as many records as one file may hold', () => {
    const text = instructions();
    expect(text).toContain(`"${ENTRY_WORKBOOK_NAME}"`);
    const names = new Set(SENT_SHEETS.map(({ name }) => name));
    const bold = [...text.matchAll(/\*\*([^*]+)\*\*/g)].map(([, name = '']) => name);
    expect(bold.length).toBeGreaterThan(5);
    expect(bold.filter((name) => !names.has(name))).toEqual([]);
    const order = /Work in this order: ([^.]+), then the rest\./.exec(text)?.[1]?.split(', ') ?? [];
    expect(order).toEqual(
      SENT_SHEETS.map(({ name }) => name).filter((name) => order.includes(name)),
    );
    const most = definitions.book.maxRowsPerFile.toLocaleString('en-US');
    expect(text).toContain(`One workbook can have up to ${most} records.`);
  });
});

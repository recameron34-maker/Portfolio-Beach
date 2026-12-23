import { describe, expect, it } from 'vitest';
import type { BookKind, Taxonomy } from '@pb/contracts';
import {
  BOOK_FILE_LIMITS,
  BOOK_KIND_ORDER,
  BOOK_KIND_SPECS,
  bookFieldsOf,
  readBookFile,
  workbookGrids,
} from '@pb/validation';
import type { BookGrid } from '@pb/validation';
import { nodeInflateRaw } from '@pb/xlsx/node';
import definitions from '../../../../../config/definitions.json';
import {
  lineNow,
  SENT_SHEETS,
  sentWorkbook,
} from '../../../../../packages/validation/src/book/entry-workbook.sent.js';
import { entrySheets, entryWorkbook } from './entry-workbook.js';
import { ENTRY_WORKBOOK_NAME, instructions } from './entry-words.js';

/*
 * The portal's own blank workbook is the file teams were given on 2026-12-22 (decision 0041, D23):
 * the same sheets in the same order, the same words, and a reader that finds nothing in it to ask
 * about. What came since says that a sheet is read by now, and stands behind what was there: a
 * column behind the columns of its sheet, a list behind the lists, and a kind of record it had no
 * sheet for behind every sheet of records. The lists here are the ones that file was given out with.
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
/** The kind of record that a sheet is read as by now; null for one that waits. */
const kindOf = (name: string): BookKind | null =>
  BOOK_KIND_ORDER.find((kind) => BOOK_KIND_SPECS[kind].plural === name) ?? null;
/** The sheets of the kinds of record that came since. */
const ADDED = BOOK_KIND_ORDER.filter((kind) => BOOK_KIND_SPECS[kind].added === true).map(
  (kind) => ({
    name: BOOK_KIND_SPECS[kind].plural,
    headings: bookFieldsOf(kind).map(({ label }) => label),
  }),
);
/** The headings of a sheet: the ones it was given out with, then the ones added since. */
const headingsOf = ({ name, headings }: (typeof SENT_SHEETS)[number]): string[] => {
  const kind = kindOf(name);
  const added = kind === null ? [] : bookFieldsOf(kind).filter((field) => field.added === true);
  return [...headings, ...added.map(({ label }) => label)];
};

describe('the blank workbook', () => {
  it('has the sheets of the one teams were given, in its order, each with its line and headings', async () => {
    const sheets = await opened();
    const given = sentWorkbook().map(({ name }) => name);
    // What came since stands behind the records, and what explains them stays last.
    expect(sheets.map(({ name }) => name)).toEqual([
      ...given.slice(0, -2),
      ...ADDED.map(({ name }) => name),
      ...given.slice(-2),
    ]);
    for (const sent of SENT_SHEETS) {
      const { name, over } = sent;
      const sheet = sheets.find((one) => one.name === name);
      const line = kindOf(name) === null ? over : lineNow(sent);
      expect(trimmed(textsOf(sheet ?? { rows: [] })), name).toEqual([[line], headingsOf(sent)]);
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
    for (const [sheet = '', ...rest] of sent) {
      const read = kindOf(sheet) === null ? 'Next' : 'Now';
      expect(guide, `${sheet}, ${rest[0]}`).toContainEqual([sheet, ...rest.slice(0, -1), read]);
    }
    // One line for each column of each sheet, in their order.
    expect(guide.slice(1).map(([sheet, column]) => [sheet, column])).toEqual([
      ...SENT_SHEETS.flatMap((one) => headingsOf(one).map((column) => [one.name, column])),
      ...ADDED.flatMap(({ name, headings }) => headings.map((column) => [name, column])),
    ]);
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
    const size = sent[0]?.length ?? 0;
    // The file itself has more lines than are kept here of it, and a list added since stands behind.
    const first = lists.slice(0, sent.length).map((row) => row.slice(0, size));
    expect(trimmed(first)).toEqual(trimmed(sent));
    expect(lists[0]?.slice(size)).toEqual(['Cap basis', 'Day count', 'Limit measure']);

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
      const sent = SENT_SHEETS.find((sheet) => sheet.name === name);
      const added = ADDED.find((sheet) => sheet.name === name)?.headings ?? [];
      expect(
        columns.map(({ heading }) => heading),
        name,
      ).toEqual(sent === undefined ? added : headingsOf(sent));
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

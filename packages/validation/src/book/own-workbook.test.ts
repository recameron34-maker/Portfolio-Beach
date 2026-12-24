import type { BookKind } from '@pb/contracts';
import { columnLetters } from '@pb/xlsx';
import { describe, expect, it } from 'vitest';
import { columnLines, gridOf, LISTS, readSheets, saidLines, sheetOf } from './fixtures.js';
import { BOOK_KIND_ORDER, BOOK_KIND_SPECS, bookFieldsOf } from './kinds.js';
import type { BookField } from './kinds.js';
import { ownSheetsOf } from './read-file.js';
import type { BookCell, BookGrid } from './reading.js';
import { valueKindOf } from './value-kinds.js';

/*
 * The workbook the portal itself gives out, blank or with everything on record: a sheet for each
 * kind under its plain name, a line about its rows, and its fields' labels as headings. Whatever
 * is typed under them must come back as what it was meant for.
 */

/** "Vehicle" over the names of vehicles, where the form of a vehicle says "Name". */
const headingOf = (kind: BookKind, { label, party }: BookField): string =>
  party === kind ? BOOK_KIND_SPECS[kind].label : label;

const number = (text: string, percent = false): BookCell => ({ text, kind: 'number', percent });

/** A value of each field and the cell that workbook has for it. */
function exampleOf({
  key,
  type,
  domain,
  label,
  counts,
}: BookField): [value: string, cell: string | BookCell] {
  switch (type) {
    case 'amount':
    case 'signed':
      return ['12500000.00', number('12500000')];
    case 'percent':
      return ['0.125', number('0.125', true)];
    case 'multiple':
      return ['1.85', number('1.85')];
    case 'quantity':
      return counts === 'ratio' ? ['2', '2:1'] : ['1250000.5', number('1250000.5')];
    case 'count':
      return ['2', number('2')];
    case 'year':
      return ['2022', '2022'];
    case 'date':
    case 'quarter_end':
      return key === 'exitDate' ? ['2026-12-31', 'Dec 31, 2026'] : ['2026-09-30', 'Sep 30, 2026'];
    case 'term': {
      const [term] = LISTS.get(domain ?? '') ?? [];
      return [term?.code ?? '', term?.label ?? ''];
    }
    case 'currency':
      return ['USD', 'USD'];
    case 'country':
      return ['US', 'United States'];
    case 'email':
      return ['jordan@example.com', 'jordan@example.com'];
    case 'flag':
      return ['true', 'Yes'];
    case 'name':
    case 'text': {
      const names: Readonly<Record<string, string>> = {
        vehicle: 'Sample Beach Co-Invest I',
        fund: 'Example Growth Partners III',
        sponsor: 'Example Growth Partners',
        company: 'Trial Cedar Holdings',
        client: 'Example Pension Plan',
        investmentNumber: 'INV-1',
        fullName: 'Jordan Sample',
        name: 'Project Sample',
      };
      const text = names[key] ?? `A ${label.toLowerCase()} in words`;
      return [text, text];
    }
  }
}

/** A ledger is asked for in one way: a type and an amount. */
const BY_TYPE = new Set(['contribution', 'distribution', 'recallable', 'fee', 'expense']);
const fieldsOf = (kind: BookKind): BookField[] =>
  bookFieldsOf(kind).filter(({ key }) => kind !== 'cash_flow' || !BY_TYPE.has(key));

function sheetFor(kind: BookKind, rows: readonly (readonly (string | BookCell)[])[]): BookGrid {
  const spec = BOOK_KIND_SPECS[kind];
  const needed = spec.fields.filter(({ required }) => required === true).map(({ label }) => label);
  return gridOf(spec.plural, [
    [`${spec.says} Needed: ${needed.join(', ')}.`],
    fieldsOf(kind).map((field) => headingOf(kind, field)),
    ...rows,
  ]);
}

describe('the workbook the portal gives out', () => {
  it.each(BOOK_KIND_ORDER)('reads a filled row of %s back, every column for certain', (kind) => {
    const fields = fieldsOf(kind);
    const reading = readSheets(sheetFor(kind, [fields.map((field) => exampleOf(field)[1])]));
    const sheet = sheetOf(reading);
    expect(sheet).toMatchObject({ use: true, kind, confidence: 'sure', headerRow: 2, needs: [] });
    expect(columnLines(sheet)).toEqual(
      fields.map((field, i) => `${columnLetters(i)} ${headingOf(kind, field)}: ${field.key}`),
    );
    expect(reading.rows.map(({ values }) => values)).toEqual([
      Object.fromEntries(fields.map((field) => [field.key, exampleOf(field)[0]])),
    ]);
    expect(reading.rows.flatMap(saidLines)).toEqual([]);
  });

  it('reads all its sheets together, and says of a blank one that it has no rows', () => {
    const filled = new Set<BookKind>(['holding', 'cash_flow', 'vehicle']);
    const reading = readSheets(
      BOOK_KIND_ORDER.map((kind) =>
        sheetFor(kind, filled.has(kind) ? [fieldsOf(kind).map((f) => exampleOf(f)[1])] : []),
      ),
    );
    expect(reading.sheets.map(({ name, use }) => [name, use])).toEqual(
      BOOK_KIND_ORDER.map((kind) => [BOOK_KIND_SPECS[kind].plural, filled.has(kind)]),
    );
    expect(
      reading.sheets
        .filter(({ use }) => !use)
        .flatMap(({ confidence, findings }) => [confidence, ...findings.map(({ code }) => code)]),
    ).toEqual(
      BOOK_KIND_ORDER.filter((kind) => !filled.has(kind)).flatMap(() => ['sure', 'no_rows']),
    );
    expect(reading.rows.map(({ kind }) => kind)).toEqual(
      BOOK_KIND_ORDER.filter((kind) => filled.has(kind)),
    );
  });

  it('is known as the portal\u2019s own, every sheet of it, and no file of a team is', () => {
    const own = BOOK_KIND_ORDER.map((kind) => sheetFor(kind, []));
    expect(ownSheetsOf(own, 'Workbook.xlsx')).toEqual(new Set(own));
    const theirs = [
      gridOf('PCAP Q2 2026', [['Capital account statement'], ['Closing balance', '4,550,000']]),
      gridOf('Payments', [
        ['Date', 'Amount'],
        ['2026-05-20', '500,000'],
      ]),
    ];
    expect(ownSheetsOf(theirs, 'From the manager.xlsx')).toEqual(new Set());
  });

  it('takes nothing from the sheet in front that says what the file is', () => {
    const vehicles = sheetFor('vehicle', [fieldsOf('vehicle').map((field) => exampleOf(field)[1])]);
    const about = gridOf('About this file', [
      ['Everything on record'],
      ['What it is', 'Every record of the portal, a sheet for each kind.'],
      ['As of', 'Sep 30, 2026'],
      ['Currency', 'USD'],
      ['Rows', number('1')],
      ['Made by', 'Avery Example'],
    ]);
    const reading = readSheets([about, vehicles]);
    expect(saidLines(sheetOf(reading, 'About this file'))).toEqual([
      'note: It explains the workbook and holds no records.',
    ]);
    expect(reading.rows).toEqual(readSheets(vehicles).rows);
  });
});

describe('what the value of a field is in a file that is taken away', () => {
  it('is a figure, a day or a year for each field that holds one, and words for the rest', () => {
    const kinds = new Map(
      BOOK_KIND_ORDER.flatMap((kind) =>
        fieldsOf(kind).map((field) => [field.type, valueKindOf(field)] as const),
      ),
    );
    expect(Object.fromEntries(kinds)).toMatchObject({
      amount: 'money',
      percent: 'percent',
      multiple: 'multiple',
      quantity: 'number',
      year: 'year',
      date: 'day',
      quarter_end: 'day',
      name: 'text',
      term: 'text',
      country: 'text',
      flag: 'text',
    });
  });
});

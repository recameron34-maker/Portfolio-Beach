import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { BookEffect, BookReading, BookRow, BookSheet, BookValues } from '@pb/contracts';
import { ControlTotals } from '@pb/validation';
import { clearTaxonomyLabels, registerTaxonomyLabels } from '../../lib/format.js';
import {
  countHeld,
  cutsOf,
  givenWords,
  groupsShown,
  hasTotals,
  heldCountWords,
  heldTone,
  heldWords,
  hold,
  isPartial,
  isShort,
  listWords,
  moreWords,
  openTotals,
  partsHeld,
  reasonSubject,
  sheetViews,
  unreadWords,
  whyWords,
  withTotals,
  wholeWords,
} from './totals.js';
import type { Cut, Held, SheetView, TotalGiven, TotalsNow } from './totals.js';

/* The control totals of a file in words (decision 0041, D23). */

beforeEach(() =>
  registerTaxonomyLabels([
    { code: 'flow_type.contribution', label: 'Contribution' },
    { code: 'flow_type.distribution', label: 'Distribution' },
  ]),
);
afterEach(clearTaxonomyLabels);

type Given = Partial<BookRow> & { values: BookValues };

const sheetNamed = (
  name: string,
  kind: BookSheet['kind'],
  more: Partial<BookSheet> = {},
): BookSheet => ({
  name,
  kind,
  confidence: 'sure',
  use: true,
  headerRow: 1,
  rowCount: 0,
  columns: [],
  fixed: [],
  scale: '1',
  needs: [],
  skipped: [],
  totals: [],
  findings: [],
  ...more,
});

let row = 1;
const rowOf = (sheet: BookSheet, { values, ...more }: Given): BookRow => ({
  id: null,
  sheet: sheet.name,
  row: ++row,
  kind: sheet.kind ?? 'holding',
  title: values.company ?? '',
  values,
  links: [],
  effect: 'new',
  changes: [],
  findings: [],
  status: 'new',
  ...more,
});

function fileOf(...sheets: [BookSheet, Given[]][]): BookReading {
  row = 1;
  const rows = sheets.flatMap(([sheet, given]) => {
    row = 1;
    return given.map((one) => rowOf(sheet, one));
  });
  return {
    fileName: 'entry-workbook.xlsx',
    contentHash: 'a'.repeat(64),
    fileId: null,
    sheets: sheets.map(([sheet]) => sheet),
    rows,
    counts: { new: rows.length, changed: 0, unchanged: 0, problem: 0 },
    opens: [],
    findings: [],
  };
}

const holding = (
  company: string,
  paidIn: string | null,
  more: Partial<BookRow> & { currency?: string; vehicle?: string; asOf?: string } = {},
): Given => {
  const {
    currency = 'USD',
    vehicle = 'Sample Beach Co-Invest I',
    asOf = '2026-09-30',
    ...rest
  } = more;
  return { values: { company, vehicle, paidIn, currency, asOf }, ...rest };
};
const keptAsOne = (code: string): Partial<BookRow> => ({
  findings: [{ code, severity: 'warning', message: 'Kept as one.', field: null, cell: null }],
});
const HOLDINGS: Given[] = [
  holding('Example Cedar Holdings', '12000000.00'),
  holding('Sample Dune Foods', '5450000.00'),
  holding('Trial Maple Software', '9000000.00', { vehicle: 'Example Shore Income Fund' }),
];
/** Two rows that the record keeps as one with a row above them, as the API says of each. */
const AGAIN: Given[] = [
  holding('Sample Dune Foods', '5450000.00', keptAsOne('counts_once')),
  holding('Example Cedar Holdings', '12000000.00', keptAsOne('same_record')),
];
const file = (rows: Given[] = HOLDINGS, more: Partial<BookSheet> = {}): BookReading =>
  fileOf([sheetNamed('Holdings', 'holding', more), rows]);
const paidIn = (given: string, more: Partial<TotalGiven> = {}): TotalGiven => ({
  sheet: 'Holdings',
  measure: 'paidIn',
  currency: 'USD',
  given,
  ...more,
});
const effect = (of: BookEffect): Partial<BookRow> => ({
  effect: of,
  ...(of === 'problem' ? { status: 'flagged' } : {}),
});

const said = (views: readonly SheetView[]): string[] =>
  views.flatMap(({ sheet, about, scope, lines, groups }) => [
    `${sheet}: ${about}${scope === null ? '' : ` ${scope}`}`,
    ...lines.map(({ name, of, line }) => `  ${name}${of === null ? '' : `, ${of}`}: ${line.all}`),
    ...groups.flatMap((group) => [
      `  ${group.title}`,
      ...group.lines.map(({ name, line }) => `    ${name}: ${line.all}`),
    ]),
  ]);
const now = (of: BookReading, given: TotalGiven[] = []): TotalsNow => {
  const control = new ControlTotals(of);
  return { control, held: given.map((total) => hold(control, total)) };
};
const views = (of: BookReading, cut: Cut = 'whole', given: TotalGiven[] = []): SheetView[] =>
  sheetViews(now(of, given), cut);

describe('the lines of a file', () => {
  it('names each amount by its field, and says its currency only where that tells two apart', () => {
    expect(said(views(file()))).toEqual([
      'Holdings: 3 rows as of Sep 30, 2026',
      '  Rows: 3',
      '  Paid in to date: 26450000.00',
    ]);
    expect(
      said(
        views(file([...HOLDINGS, holding('Example Quartz Health', '4.00', { currency: 'EUR' })])),
      ),
    ).toEqual([
      'Holdings: 4 rows as of Sep 30, 2026',
      '  Rows: 4',
      '  Paid in to date, USD: 26450000.00',
      '  Paid in to date, EUR: 4.00',
    ]);
  });

  it('names payments by what they are', () => {
    const flow = (flowType: string, amount: string): Given => ({
      values: {
        company: 'Example Cedar Holdings',
        date: '2024-05-02',
        flowType,
        amount,
        currency: 'USD',
      },
    });
    const flows = (...given: Given[]): string[] =>
      said(views(fileOf([sheetNamed('Cash flows', 'cash_flow'), given])));
    const call = flow('flow_type.contribution', '5.00');
    expect(flows(call, flow('flow_type.distribution', '3.00'))).toEqual([
      'Cash flows: 2 rows',
      '  Rows: 2',
      '  Amount: 8.00',
      '  Contribution: 5.00',
      '  Distribution: 3.00',
    ]);
    expect(flows(call, call)).toEqual([
      'Cash flows: 2 rows of the type contribution',
      '  Rows: 2',
      '  Amount: 10.00',
    ]);
    // A count that was given for one type has a line then, named apart from the amount of it.
    const two = fileOf([
      sheetNamed('Cash flows', 'cash_flow'),
      [call, flow('flow_type.distribution', '3.00')],
    ]);
    const counted = { sheet: 'Cash flows', measure: 'rows', type: 'flow_type.contribution' };
    expect(said(views(two, 'whole', [{ ...counted, given: '1' }])).at(-1)).toBe(
      '  Contribution, rows: 1',
    );
  });

  it('parts the sheets by date and by vehicle, and offers only what tells anything apart', () => {
    const dated = file([
      ...HOLDINGS,
      holding('Example Cedar Holdings', '11000000.00', { asOf: '2026-06-30' }),
    ]);
    expect(cutsOf(new ControlTotals(file()))).toEqual(['whole', 'vehicle']);
    expect(cutsOf(new ControlTotals(dated))).toEqual(['whole', 'date', 'vehicle']);
    expect(said(views(dated, 'date'))).toEqual([
      'Holdings: 4 rows',
      '  Rows: 4',
      '  Paid in to date: 37450000.00',
      '  Sep 30, 2026',
      '    Rows: 3',
      '    Paid in to date: 26450000.00',
      '  Jun 30, 2026',
      '    Rows: 1',
      '    Paid in to date: 11000000.00',
    ]);
    expect(said(views(file(), 'vehicle')).slice(3)).toEqual([
      '  Sample Beach Co-Invest I',
      '    Rows: 2',
      '    Paid in to date: 17450000.00',
      '  Example Shore Income Fund',
      '    Rows: 1',
      '    Paid in to date: 9000000.00',
    ]);
  });

  it('says what a sheet holds where its name does not, and the one vehicle it is of beside the others', () => {
    const [sheet] = file().sheets;
    const both = fileOf(
      [{ ...sheet!, name: 'Q3 2026' }, HOLDINGS],
      [sheetNamed('Shore', 'holding'), HOLDINGS.slice(2)],
    );
    expect(said(views(both, 'whole')).filter((line) => !line.startsWith(' '))).toEqual([
      'Q3 2026: 3 holdings as of Sep 30, 2026',
      'Shore: 1 holding as of Sep 30, 2026',
    ]);
    expect(said(views(both, 'vehicle')).filter((line) => line.startsWith('Shore'))).toEqual([
      'Shore: 1 holding of Example Shore Income Fund, as of Sep 30, 2026',
    ]);
  });

  it('always shows a line that something was given for, wherever the rows are parted', () => {
    const given = [
      paidIn('9m', { vehicle: 'Example Shore Income Fund' }),
      paidIn('5m', { currency: 'EUR' }),
    ];
    expect(said(views(file(), 'whole', given))).toEqual([
      'Holdings: 3 rows as of Sep 30, 2026',
      '  Rows: 3',
      '  Paid in to date, USD: 26450000.00',
      '  Paid in to date, USD, Example Shore Income Fund: 9000000.00',
      '  Paid in to date, EUR: 0.00',
    ]);
    // Shown in its group, it is not shown twice.
    expect(said(views(file(), 'vehicle', given)).filter((line) => line.includes('Shore'))).toEqual([
      '  Example Shore Income Fund',
    ]);
  });

  it('splits the sums only by what the rows are', () => {
    const only = views(file());
    expect(partsHeld(only)).toEqual(['new']);
    expect(wholeWords(partsHeld(only))).toBe('Every row is new.');
    expect(wholeWords(partsHeld(only), true)).toBe('Every row was new.');
    const mixed = views(
      file([...HOLDINGS, holding('Example Quartz Health', '4000000.00', effect('problem'))]),
    );
    expect(partsHeld(mixed)).toEqual(['new', 'problem']);
    expect(wholeWords(partsHeld(mixed))).toBeNull();
    expect([isShort(partsHeld(only)), isShort(partsHeld(mixed))]).toEqual([false, true]);
    // The book holds once what two rows of one record give, so its sum is another than the sheet's.
    const twice = partsHeld(views(file([...HOLDINGS, ...AGAIN])));
    expect([twice, wholeWords(twice), isShort(twice)]).toEqual([['new', 'again'], null, true]);
  });

  it('opens the newest date and the first vehicles, and every one that a total was given for', () => {
    const days = ['2026-09-30', '2026-06-30', '2026-03-31', '2025-12-31'];
    const dated = file(days.map((asOf) => holding('Example Cedar Holdings', '1.00', { asOf })));
    const shown = (given: TotalGiven[] = []): string[] =>
      views(dated, 'date', given).flatMap((view) =>
        groupsShown(view, 'date').map(({ title }) => title),
      );
    expect(shown()).toEqual(['Sep 30, 2026']);
    expect(shown([paidIn('1', { date: '2026-03-31' })])).toEqual(['Sep 30, 2026', 'Mar 31, 2026']);
    const [view] = views(dated, 'date');
    expect(moreWords('date', view!.groups, 1)).toBe('Show 3 more dates');
    expect(moreWords('vehicle', view!.groups, 3)).toBe('Show 1 more vehicle');
    expect(groupsShown(view!, 'whole')).toEqual([]);
  });

  it('says which rows a sum is without', () => {
    const unread = (cell: string): Partial<BookRow> => ({
      effect: 'problem',
      findings: [
        { code: 'not_a_number', severity: 'error', message: 'No.', field: 'paidIn', cell },
      ],
    });
    const words = (rows: Given[]): (string | null)[] =>
      views(file(rows)).flatMap(({ lines }) => lines.map(({ line }) => unreadWords(line)));
    expect(words([...HOLDINGS, holding('Example Quartz Health', null, unread('E5'))])).toEqual([
      null,
      'Without row 5: its amount could not be read.',
    ]);
    expect(
      words([
        holding('Example Cedar Holdings', '1.00'),
        holding('Example Quartz Health', null, unread('E3')),
        holding('Sample Vale Services', null, unread('E4')),
      ])[1],
    ).toBe('Without rows 3 and 4: their amounts could not be read.');
  });

  it('is nothing for a paper, a form, or a file nothing is read from', () => {
    expect(hasTotals(file())).toBe(true);
    expect(hasTotals({ ...file(), fileName: 'statement.pdf' })).toBe(false);
    expect(hasTotals({ ...file(), source: 'entry' })).toBe(false);
    expect(hasTotals(file([]))).toBe(false);
  });
});

describe('a total held against its line', () => {
  const words = (given: TotalGiven, of = file(), cut: Cut = 'whole'): string[] => {
    const control = new ControlTotals(of);
    const held = hold(control, given);
    return [heldWords(held), ...whyWords(control, held, { where: 'reading', cut })];
  };

  it('agrees, or says by how much it does not', () => {
    expect(words(paidIn('26.45m'))).toEqual(['Agrees']);
    expect(words(paidIn('26,450,001', { vehicle: 'No such vehicle' }))[0]).toBe(
      '$26,450,001 less here',
    );
    expect(words({ sheet: 'Holdings', measure: 'rows', given: '2' })[0]).toBe('1 row more here');
    expect(words({ sheet: 'Holdings', measure: 'rows', given: '5' })[0]).toBe('2 rows less here');
  });

  it('says how far it agrees, where it is not the same to the cent', () => {
    // 26,450,000 are in the file.
    expect(words(paidIn('26m'))).toEqual(['Agrees to the nearest $1,000,000']);
    expect(words(paidIn('26.5m'))).toEqual(['Agrees to the nearest $100,000']);
    expect(words(paidIn('26,450,000.00'))).toEqual(['Agrees']);
    expect(words(paidIn('26,450,000.01'))).toEqual(['Agrees but for $0.01']);
    const cents = file([holding('Example Cedar Holdings', '12000000.40')]);
    expect(words(paidIn('12,000,000'), cents)).toEqual(['Agrees to the nearest $1']);
    // A count is exact or it differs.
    expect(words({ sheet: 'Holdings', measure: 'rows', given: '3' })).toEqual(['Agrees']);
  });

  it('is not compared with a total in another currency', () => {
    const euros = file([
      ...HOLDINGS,
      holding('Example Quartz Health', '4000000.00', { currency: 'EUR' }),
    ]);
    const inEuros = (given: string): TotalGiven => paidIn(given, { currency: 'EUR' });
    expect(words(inEuros('USD 4,000,000'), euros)).toEqual([
      'Given in USD',
      'It is given in USD and this line is in EUR, so the two are not compared. Give the total in EUR, or beside the line in USD.',
    ]);
    expect(words(inEuros('$4m'), euros)).toEqual([
      'Given in dollars',
      'It is given in dollars and this line is in EUR, so the two are not compared. Give the total in EUR, or beside the line in dollars.',
    ]);
    expect(heldTone(hold(new ControlTotals(euros), inEuros('$4m')))).toBe('watch');
    expect(words(inEuros('EUR 4m'), euros)).toEqual(['Agrees']);
  });

  it('says who gave it, and why rows were added all the same', () => {
    const kept = { by: 'Operations One', at: '2026-12-21T09:00:00.000Z' };
    const said = (more: Partial<TotalGiven>): string[] =>
      givenWords(hold(new ControlTotals(file()), paidIn('30m', more)));
    expect(said({})).toEqual([]);
    expect(said(kept)).toEqual(['Given by Operations One on Dec 21, 2026.']);
    const reason = {
      text: 'The source has a position we sold',
      by: 'Head One',
      at: '2026-12-22T09:00:00.000Z',
    };
    expect(said({ ...kept, reason: { ...reason, inBook: '26450000.00' } })).toEqual([
      'Given by Operations One on Dec 21, 2026.',
      'Added all the same by Head One on Dec 22, 2026: The source has a position we sold',
    ]);
    // Of another sum it answers nothing any more, and is still said.
    expect(said({ ...kept, by: null, reason: { ...reason, inBook: '1.00' } })).toEqual([
      'Given on Dec 21, 2026.',
      'When it was $1 here, it was added all the same by Head One on Dec 22, 2026: The source has a position we sold',
    ]);
  });

  it('names the row that is not added', () => {
    const of = file([
      ...HOLDINGS,
      holding('Example Quartz Health', '4000000.00', effect('problem')),
    ]);
    expect(words(paidIn('30,450,000'), of)).toEqual([
      '$4,000,000 less here',
      'Row 5, Example Quartz Health, has a problem and is not added: $4,000,000.',
      'That is the difference.',
    ]);
    const both = file([
      ...HOLDINGS,
      holding('Example Quartz Health', '4000000.00', effect('problem')),
      holding('Sample Vale Services', '1000000.00', { status: 'rejected' }),
    ]);
    expect(words(paidIn('31,450,000'), both)).toEqual([
      '$5,000,000 less here',
      'Row 5, Example Quartz Health, has a problem and is not added: $4,000,000.',
      'Row 6, Sample Vale Services, is left out: $1,000,000.',
      'Together they are the difference.',
    ]);
    expect(words(paidIn('32,450,000'), both).slice(1)).toEqual([
      'Rows 5 and 6 do not go into the book and hold $5,000,000, which is not all of it.',
    ]);
  });

  it('names the rows that give an amount again, which the book holds once', () => {
    const [dune, cedar] = AGAIN;
    const one = file([...HOLDINGS, dune!]);
    expect(words(paidIn('31,900,000'), one)).toEqual([
      '$5,450,000 less here',
      'Row 5, Sample Dune Foods, gives $5,450,000 again: a row above it gives it for the same record, and the book holds it once.',
      'That is the difference.',
    ]);
    expect(words({ sheet: 'Holdings', measure: 'rows', given: '4' }, one)).toEqual([
      '1 row less here',
      'Row 5, Sample Dune Foods, says again what a row above it says of the same record: the two are kept as one.',
      'That is the difference.',
    ]);
    const both = file([...HOLDINGS, dune!, cedar!]);
    expect(words(paidIn('43,900,000'), both)).toEqual([
      '$17,450,000 less here',
      'Rows 5 and 6 give $17,450,000 again: rows above them give it for the same records, and the book holds it once.',
      'Together they are the difference.',
    ]);
    expect(words({ sheet: 'Holdings', measure: 'rows', given: '5' }, both).slice(1)).toEqual([
      'Rows 5 and 6 say again what rows above them say of the same records: each two are kept as one.',
      'Together they are the difference.',
    ]);
    // No more than a part of it, and with a row that is left out.
    expect(words(paidIn('52,345,678'), one).slice(1)).toEqual([
      'Row 5, Sample Dune Foods, gives $5,450,000 again: a row above it gives it for the same record, and the book holds it once. That is not all of the difference.',
    ]);
    const left = file([
      ...HOLDINGS,
      dune!,
      holding('Sample Vale Services', '1000000.00', { status: 'rejected' }),
    ]);
    expect(words(paidIn('32,900,000'), left).slice(1)).toEqual([
      'Row 6, Sample Vale Services, is left out: $1,000,000.',
      'Row 5, Sample Dune Foods, gives $5,450,000 again: a row above it gives it for the same record, and the book holds it once.',
      'Together they are the difference.',
    ]);
  });

  it('names a row that holds the difference, or a slip of one row', () => {
    expect(words(paidIn('17,450,000'))).toEqual([
      '$9,000,000 more here',
      'Row 4, Trial Maple Software, holds exactly this amount. The source may not have it, or the file may have it twice.',
    ]);
    // Two rows could be the reason, and both are named: 12 written as 21 leaves nine as well.
    expect(words(paidIn('35,450,000'))).toEqual([
      '$9,000,000 less here',
      'Row 4, Trial Maple Software, holds exactly this amount. The source may count it twice, or the file may lack one like it.',
      'Row 2, Example Cedar Holdings, is $12,000,000. With two digits the other way round it is $21,000,000, which would explain the difference.',
    ]);
    expect(words(paidIn('25,550,000'))).toEqual([
      '$900,000 more here',
      'Row 3, Sample Dune Foods, is $5,450,000. With two digits the other way round it is $4,550,000, which would explain the difference.',
    ]);
    expect(words(paidIn('21,950,000'))[1]).toBe(
      'Row 4, Trial Maple Software, is $9,000,000, which is twice $4,500,000. Half of it is the difference.',
    );
    // The amount it would be is not the difference: that is what lies between the two.
    expect(words(paidIn('15,550,000'))).toEqual([
      '$10,900,000 more here',
      'Row 3, Sample Dune Foods, is $5,450,000. With the other sign it would explain the difference.',
    ]);
    const small = file([...HOLDINGS, holding('Example Quartz Health', '1686.26')]);
    expect(words(paidIn('28,136,256.25'), small)).toEqual([
      '$1,684,569.99 less here',
      'Row 5, Example Quartz Health, is $1,686.26. A thousand times that is $1,686,260, which would explain the difference: its cell may be in thousands.',
    ]);
    const large = file([...HOLDINGS, holding('Example Quartz Health', '1686256250.00')]);
    expect(words(paidIn('28,136,256.25'), large)[1]).toBe(
      'Row 5, Example Quartz Health, is $1,686,256,250, a thousand times $1,686,256.25, which would explain the difference.',
    );
  });

  it('says that one of the two is in thousands, and where that is put right', () => {
    expect(words(paidIn('26,450'))[1]).toBe(
      'The total is given in thousands: in full it is $26,450,000, as it is here.',
    );
    // To the million it is not the same as here, and both are given.
    expect(words(paidIn('26'))[1]).toBe(
      'The total is given in millions: in full it is $26,000,000, and here it is $26,450,000.',
    );
    expect(words(paidIn('26,450,000,000'))[1]).toBe(
      'The amounts of the sheet may be in thousands: then they are $26,450,000,000. Say so under How it was read.',
    );
    const control = new ControlTotals(file());
    const held = hold(control, paidIn('26,450,000,000'));
    expect(whyWords(control, held, { where: 'file', cut: 'whole' })[0]).toMatch(
      /Add the file again and say so there under How it was read\.$/,
    );
  });

  it('names a row that is counted on another line', () => {
    const of = file([
      ...HOLDINGS,
      holding('Example Quartz Health', '4000000.00', { currency: 'EUR' }),
    ]);
    expect(words(paidIn('30,450,000'), of)[1]).toBe(
      'Row 5, Example Quartz Health, holds exactly this amount and is counted on another line: EUR.',
    );
  });

  it('says that the sheet has nothing of a day, a vehicle or a currency', () => {
    const missing = 'They are missing from the file, or the total belongs beside another line.';
    expect(words(paidIn('5,000,000', { date: '2025-12-31' }))).toEqual([
      '$5,000,000 less here',
      `The sheet has no amounts in USD as of Dec 31, 2025. ${missing}`,
    ]);
    expect(words(paidIn('5,000,000', { currency: 'EUR' }))[1]).toBe(
      `The sheet has no amounts in EUR. ${missing}`,
    );
    const rows = { sheet: 'Holdings', measure: 'rows', given: '2' };
    expect(words({ ...rows, vehicle: 'Sample Beach Co-Invest IX' })[1]).toBe(
      `The sheet has no rows of Sample Beach Co-Invest IX. ${missing}`,
    );
    const call = {
      company: 'Example Cedar Holdings',
      date: '2024-05-02',
      flowType: 'flow_type.contribution',
      amount: '7.00',
      currency: 'USD',
    };
    const flows = fileOf([sheetNamed('Cash flows', 'cash_flow'), [{ values: call }]]);
    const calls = { sheet: 'Cash flows', measure: 'rows', type: 'flow_type.distribution' };
    expect(words({ ...calls, date: '2024', given: '1' }, flows)[1]).toBe(
      `The sheet has no rows of the type distribution in 2024. ${missing}`,
    );
  });

  it('names the rows of the sheet that are no records, for a count', () => {
    const of = file(HOLDINGS, {
      skipped: [{ row: 5, reason: 'It is a total of other rows.', text: 'Total 26,450,000' }],
    });
    expect(words({ sheet: 'Holdings', measure: 'rows', given: '4' }, of)).toEqual([
      '1 row less here',
      'Row 5 of the sheet is read as no record: a total, a note or a heading. It is listed under Left out.',
    ]);
  });

  it('names the total of the sheet itself, when the source has added it in with the rows', () => {
    const of = file(HOLDINGS, {
      skipped: [{ row: 5, reason: 'It is a total of other rows.', text: 'Total | 26,450,000' }],
    });
    expect(words(paidIn('52,900,000'), of)).toEqual([
      '$26,450,000 less here',
      'Row 5 of the sheet holds exactly this amount and is read as no record: a total, a note or a heading. The source may have added it in with the rows. It is listed under Left out.',
    ]);
  });

  it('says what was added in with it: another currency, or payments of another type', () => {
    const of = file([
      ...HOLDINGS,
      holding('Example Quartz Health', '4000000.00', { currency: 'EUR' }),
      holding('Sample Vale Services', '2300000.00', { currency: 'EUR' }),
      holding('Example Fern Clinics', '1700000.00', { currency: 'GBP' }),
    ]);
    expect(words(paidIn('32,750,000'), of)).toEqual([
      '$6,300,000 less here',
      'It is exactly what the sheet holds in EUR, so the total you gave may have both added together. Give one for each.',
    ]);
    expect(words(paidIn('34,450,000'), of)[1]).toBe(
      'It is exactly what the sheet holds in EUR and GBP together, so the total you gave may have all of them added together. Give one for each.',
    );
    const flow = (flowType: string, amount: string): Given => ({
      values: {
        company: 'Example Cedar Holdings',
        date: '2024-05-02',
        flowType,
        amount,
        currency: 'USD',
      },
    });
    const flows = fileOf([
      sheetNamed('Cash flows', 'cash_flow'),
      [
        flow('flow_type.contribution', '10000000.00'),
        flow('flow_type.distribution', '2000000.00'),
        flow('flow_type.distribution', '3100000.00'),
      ],
    ]);
    const calls = {
      sheet: 'Cash flows',
      measure: 'amount',
      currency: 'USD',
      type: 'flow_type.contribution',
      given: '15,100,000',
    };
    expect(words(calls, flows)[1]).toBe(
      'It is exactly what the sheet holds of the type distribution, so the total you gave may have both added together. Give one for each.',
    );
  });

  it('names the rows whose amount could not be read', () => {
    const unread = {
      code: 'not_amount',
      severity: 'error' as const,
      message: '"8.500.00,0" is no amount.',
      field: 'paidIn',
      cell: 'C5',
    };
    const of = file([
      ...HOLDINGS,
      holding('Example Quartz Health', null, { ...effect('problem'), findings: [unread] }),
    ]);
    expect(words(paidIn('34,950,000'), of)).toEqual([
      '$8,500,000 less here',
      'The amount of row 5 could not be read, so it is in no sum here. Look whether it is the difference.',
    ]);
  });

  it('says how much rounding can leave in a sheet that is in thousands', () => {
    const paid = { letter: 'C', heading: 'Paid in (USD 000)', field: 'paidIn' };
    const of = file(HOLDINGS, {
      columns: [{ ...paid, scale: '1000', samples: [] }],
    });
    expect(words(paidIn('26,451,234'), of)).toEqual([
      '$1,234 less here',
      'The sheet is written in thousands, and rounding its 3 amounts can leave up to $1,500. If no row is missing, that can be all it is.',
    ]);
  });

  it('says that everything is there twice, on one side or the other', () => {
    expect(words(paidIn('13,225,000'))).toEqual([
      '$13,225,000 more here',
      'What is here is exactly twice the total you gave. The rows may be in the file twice, or a total may be among them.',
    ]);
    expect(words(paidIn('52,900,000'))).toEqual([
      '$26,450,000 less here',
      'The total you gave is exactly twice what is here. The source may have the rows twice, or have a total added in with them.',
    ]);
  });

  it('says where to look next when nothing explains it', () => {
    expect(words(paidIn('26,450,009'))[1]).toMatch(/^It divides by 9/);
    expect(words(paidIn('26,450,011'))[1]).toBe(
      'No amount of the sheet explains it. Give the total by vehicle to see where it is.',
    );
    expect(words(paidIn('26,450,011'), file(), 'vehicle')[1]).toBe(
      'No amount of the sheet explains it. Compare the rows one by one.',
    );
    expect(words(paidIn('some'))[1]).toBe('It is not a number. Write 412,000,000 or 412m.');
  });
});

describe('what was given for a file', () => {
  it('is counted in words', () => {
    const count = (...given: TotalGiven[]): string =>
      heldCountWords(countHeld(now(file(), given).held));
    const rows: TotalGiven = { sheet: 'Holdings', measure: 'rows', given: '3' };
    expect(count(rows)).toBe('The total you gave agrees.');
    expect(count(rows, paidIn('26.45m'))).toBe('All 2 totals agree.');
    expect(count(rows, paidIn('27m'))).toBe('1 of 2 totals agree.');
    expect(count(paidIn('27m'))).toBe('The total you gave differs.');
  });

  it('changes line by line', () => {
    const given = withTotals([paidIn('1')], [paidIn('2'), { ...paidIn('3'), currency: 'EUR' }]);
    expect(given.map(({ currency, given: text }) => `${currency ?? ''} ${text}`)).toEqual([
      'USD 2',
      'EUR 3',
    ]);
    expect(withTotals(given, [{ ...paidIn('2'), given: null }])).toEqual([
      paidIn('3', { currency: 'EUR' }),
    ]);
    // Said again as it is, it stays what it was, with who gave it and why it differs.
    const kept = paidIn('2', { by: 'Operations One', at: '2026-12-22T09:00:00.000Z' });
    expect(withTotals([kept], [paidIn('2')])).toEqual([kept]);
    expect(withTotals([kept], [paidIn('3')])).toEqual([paidIn('3')]);
  });

  it('asks for a reason while one differs, until it is said for the same total and the same sum', () => {
    const of = file();
    const open = (...given: TotalGiven[]): Held[] => openTotals(of, now(of, given));
    expect(open(paidIn('26.45m'))).toEqual([]);
    const differ = open(paidIn('30m'), { sheet: 'Holdings', measure: 'rows', given: '4' });
    const said =
      '2 totals differ from what they should be. Holdings, Paid in to date, USD should be 30m and is $26,450,000. Holdings, Rows should be 4 and is 3. Your reason is kept with the total and with what you add.';
    expect(reasonSubject(of.rows, of.sheets, differ)).toBe(said);
    // One reason answers for a value that is locked as well, and both are named.
    const [first] = of.rows;
    const locked: BookRow[] = [
      {
        ...first!,
        effect: 'changed',
        changes: [{ field: 'cost', label: 'Cost', before: '1.00', after: '2.00' }],
        findings: [
          { code: 'value_locked', severity: 'note', message: 'Locked.', field: null, cell: null },
        ],
      },
    ];
    expect(reasonSubject(locked, of.sheets, differ)).toBe(
      `1 row changes a value that is locked. Example Cedar Holdings: cost $2, was $1. ${said}`,
    );
    const reason = { text: 'A position we sold', by: null, at: '2026-12-22T09:00:00.000Z' };
    expect(open(paidIn('30m', { reason: { ...reason, inBook: '26450000.00' } }))).toEqual([]);
    expect(open(paidIn('30m', { reason: { ...reason, inBook: '1.00' } }))).toHaveLength(1);
  });

  it('asks nothing of a reader who is not shown every row', () => {
    const of: BookReading = {
      ...file(),
      findings: [
        {
          code: 'rows_not_shown',
          severity: 'note',
          message: 'One is not.',
          field: null,
          cell: null,
        },
      ],
    };
    expect(isPartial(of)).toBe(true);
    expect(openTotals(of, now(of, [paidIn('30m')]))).toEqual([]);
  });
});

describe('what came of a list that was pasted', () => {
  const words = (
    read: number,
    left: number,
    elsewhere: string[] = [],
    unread: string[] = [],
  ): string =>
    listWords({
      given: Array.from({ length: read }, () => ({
        sheet: 'Holdings',
        measure: 'rows',
        given: '3',
      })),
      unplaced: Array.from({ length: left }, () => ({
        line: 'Goodwill, 5',
        why: 'No such amounts.',
      })),
      elsewhere,
      unread,
    });

  it('is how many totals were read, and what to do with a line that has no place', () => {
    expect(words(0, 0)).toBe('No total was found in the list.');
    expect(words(1, 0)).toBe('1 total was read from the list.');
    expect(words(12, 1)).toBe(
      '12 totals were read from the list. 1 line has no place here, for the reason beside it: type a total beside the line it is of.',
    );
    expect(words(12, 2)).toContain('2 lines have no place here, for the reason beside each:');
  });

  it('names the sheets the file does not have, a few of them', () => {
    expect(words(0, 0, ['Fund terms'])).toBe(
      'The list has no total for what was read of this file. This file has no sheet called "Fund terms", so what the list says of it was left.',
    );
    expect(words(3, 0, ['Values', 'Notices', 'Funds', 'Companies', 'Clients'])).toBe(
      '3 totals were read from the list. This file has no sheets called "Values", "Notices", "Funds" and 2 more, so what the list says of them was left.',
    );
  });

  it('names the sheets that nothing is read from', () => {
    expect(words(3, 0, [], ['Base cases'])).toBe(
      '3 totals were read from the list. Nothing is read from the sheet "Base cases", so what the list says of it was left.',
    );
    expect(words(0, 0, ['Fund terms'], ['Base cases', 'Exchange rates'])).toBe(
      'The list has no total for what was read of this file. Nothing is read from the sheets "Base cases" and "Exchange rates", so what the list says of them was left. This file has no sheet called "Fund terms", so what the list says of it was left.',
    );
  });
});

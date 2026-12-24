import { describe, expect, it } from 'vitest';
import type { BookKind } from '@pb/contracts';
import type { BookCell, BookGrid } from './reading.js';
import { gridOf } from './fixtures.js';
import { factsAround } from './sheet-facts.js';
import type { SheetFacts } from './sheet-facts.js';
import { tablesOf } from './table.js';

/* What a sheet says of its rows outside the table (decision 0041, D7). Every name is invented. */

const HEAD = ['Company', 'Cost', 'Fair value'];
const ROW = ['Trial Cedar', '1000000', '1500000'];
const day = (text: string): BookCell => ({ text, kind: 'date', percent: false });

const around = (
  above: (string | BookCell)[][],
  options: { sheet?: string; file?: string; kind?: BookKind; below?: string[][] } = {},
): SheetFacts => {
  const grid: BookGrid = gridOf(options.sheet ?? 'Sheet1', [
    ...above,
    HEAD,
    ROW,
    ...(options.below ?? []),
  ]);
  const [table] = tablesOf(grid);
  if (table === undefined) throw new Error('no table');
  return factsAround(table, options.kind ?? 'holding', options.file ?? 'Book.xlsx');
};
const value = (fact: { value: string; from: string } | null | undefined): string[] | null =>
  fact === null || fact === undefined ? null : [fact.value, fact.from];

describe('the day of the figures', () => {
  it('is read from a title, a label beside a cell, the sheet\u2019s name and the file\u2019s name', () => {
    const cases: [SheetFacts, string, string][] = [
      [
        around([['Schedule of Investments as of September 30, 2026 (unaudited)']]),
        '2026-09-30',
        'the title in A1',
      ],
      [
        around([['Sample Beach I'], ['For the quarter ended 30 September 2026']]),
        '2026-09-30',
        'the title in A2',
      ],
      [around([['Q3 2026 holdings']]), '2026-09-30', 'the title in A1'],
      [around([['As of:', '9/30/2026']]), '2026-09-30', 'B1, beside "As of:"'],
      [
        around([['Reporting date', day('2026-09-30')]]),
        '2026-09-30',
        'B1, beside "Reporting date"',
      ],
      [around([['As of', '', day('2026-09-30')]]), '2026-09-30', 'C1, beside "As of"'],
      [around([['Sample Beach I', '', day('2026-09-30')]]), '2026-09-30', 'the title in C1'],
      [around([], { sheet: 'SOI 9.30.26' }), '2026-09-30', 'the name of the sheet'],
      [around([], { sheet: '3Q26' }), '2026-09-30', 'the name of the sheet'],
      [around([], { file: 'holdings_2026-09-30_v3.xlsx' }), '2026-09-30', 'the name of the file'],
      [around([], { file: 'SampleBeach-20260930.csv' }), '2026-09-30', 'the name of the file'],
      [around([], { file: 'Holdings Sep 2026.xlsx' }), '2026-09-30', 'the name of the file'],
    ];
    for (const [facts, date, from] of cases)
      expect(value(facts.days[0]), `${date} from ${from}`).toEqual([date, from]);
  });

  it('is the end of a period, and keeps its start', () => {
    const facts = around([['Period: July 1, 2026 to September 30, 2026']]);
    expect(value(facts.days[0])).toEqual(['2026-09-30', 'the title in A1']);
    expect(value(facts.start)).toEqual(['2026-07-01', 'the title in A1']);
  });

  it('is not the day a file was made, nor a bare year', () => {
    expect(around([['Printed on October 14, 2026']]).days).toEqual([]);
    expect(around([['Prepared', day('2026-10-14')]]).days).toEqual([]);
    expect(around([['Holdings 2026']]).days).toEqual([]);
    expect(around([], { file: 'Holdings v2.1 2026.xlsx' }).days).toEqual([]);
    expect(value(around([['Report run 10/14/2026'], ['As of 9/30/2026']]).days[0])).toEqual([
      '2026-09-30',
      'the title in A2',
    ]);
  });

  it('is only offered beside a label that says no more than "Date"', () => {
    // The end of a month is when figures are of; any other day is when somebody wrote them down.
    const ends = around([['Date: 30-Sep-26']]);
    expect([value(ends.days[0]), [...ends.labelled]]).toEqual([
      ['2026-09-30', 'the title in A1'],
      [],
    ]);
    const other = around([['Date', day('2026-10-14')]]);
    expect([other.days, value(other.otherDays[0]), [...other.labelled]]).toEqual([
      [],
      ['2026-10-14', 'B1, beside "Date"'],
      [],
    ]);
    // Money moves on a day, whatever day that is.
    const flows = around([['Date', day('2026-10-14')]], { kind: 'cash_flow' });
    expect(value(flows.labelled.get('date'))).toEqual(['2026-10-14', 'B1, beside "Date"']);
  });

  it('is kept as the file words it when it is no day', () => {
    const cases: [string[], string, string][] = [
      [['As of: end of the summer'], 'end of the summer', 'the title in A1'],
      [['As of', 'Q3'], 'Q3', 'B1, beside "As of"'],
      [['Reporting date', 'latest available'], 'latest available', 'B1, beside "Reporting date"'],
    ];
    for (const [line, text, from] of cases) {
      const facts = around([line]);
      expect([facts.days, value(facts.unread.day)], line.join(' ')).toEqual([[], [text, from]]);
    }
  });

  it('is held open when it could be read two ways', () => {
    const facts = around([['As of 3/4/2026']]);
    expect(facts.days).toEqual([]);
    expect(facts.open).toEqual([
      {
        text: '3/4/2026',
        dayFirst: '2026-04-03',
        monthFirst: '2026-03-04',
        from: 'the title in A1',
        cell: 'A1',
      },
    ]);
  });
});

describe('the unit and the currency', () => {
  it('are read however a title says them', () => {
    const cases: [string, string | null, string | null][] = [
      ['($ in thousands)', '1000', '$'],
      ['Schedule of investments ($ in thousands)', '1000', '$'],
      ['All amounts in USD millions unless otherwise stated', '1000000', 'USD'],
      ['(in thousands of US dollars)', '1000', 'USD'],
      ["Figures in EUR '000", '1000', 'EUR'],
      ['Amounts in \u20acm', '1000000', 'EUR'],
      ['$mm', '1000000', '$'],
      ['Amounts in whole US dollars', '1', 'USD'],
      ['Sample Beach I (USD)', null, 'USD'],
      ['Currency: GBP', null, 'GBP'],
      ['(USD in thousands, except multiples)', '1000', 'USD'],
      ['(in USD thousands, unless otherwise noted; percentages as stated)', '1000', 'USD'],
      ["All figures in US$ '000s except ownership", '1000', 'USD'],
      ['(000s omitted)', '1000', null],
      ['$000s omitted', '1000', '$'],
      ['(in EUR thousands, unaudited)', '1000', 'EUR'],
      ['Amounts in INR crores', '10000000', 'INR'],
      ['(INR Cr)', '10000000', 'INR'],
      ['(INR in lakhs)', '100000', 'INR'],
      // Rounded to the thousand is not written in thousands.
      ['Amounts in USD, rounded to the nearest thousand', null, 'USD'],
      ['Sample M Fund', null, null],
      ['Class B', null, null],
    ];
    for (const [title, unit, currency] of cases) {
      const facts = around([[title]]);
      expect([facts.unit?.unit ?? null, facts.currency?.value ?? null], title).toEqual([
        unit,
        currency,
      ]);
    }
  });

  it('are none of what a number beside them ends in', () => {
    const cases: [string, string | null, string | null][] = [
      ['Sample Beach I (commitment of 25,000,000)', null, null],
      ['Total commitments: $250,000,000', null, null],
      ['Fund size, 500,000', null, null],
      ['Par value of one unit: $1,000', null, null],
      ['Shares issued: 1,000', null, null],
      // The number is one thing and the unit beside it another.
      ['Fund size 500,000, USD in millions', '1000000', 'USD'],
      ['Commitment of 500,000,000 (USD in millions)', '1000000', 'USD'],
      // A thousand by itself is the unit where the words before it speak of one.
      ['Amounts in EUR 1,000', '1000', 'EUR'],
      ['Unit: USD 1,000', '1000', 'USD'],
      ['(USD x 1,000)', '1000', 'USD'],
      ['(x1,000)', '1000', null],
      ['($,000)', '1000', '$'],
      ["(\u00a3'm)", '1000000', 'GBP'],
    ];
    for (const [title, unit, currency] of cases) {
      const facts = around([[title]]);
      expect([facts.unit?.unit ?? null, facts.currency?.value ?? null], title).toEqual([
        unit,
        currency,
      ]);
    }
    const note = around([], { below: [[], ['(1) Includes a follow-on of 500,000.']] });
    expect(note.unit).toBeNull();
  });

  it('are found behind the second "in" of a sentence', () => {
    const facts = around([['The figures in this table are in thousands of US dollars.']]);
    expect([facts.unit?.unit, facts.currency?.value]).toEqual(['1000', 'USD']);
  });

  it('are read from a label and from a note under the table', () => {
    const label = around([['Units', 'USD thousands']]);
    expect([label.unit?.unit, label.unit?.from, label.currency?.value]).toEqual([
      '1000',
      'B1, beside "Units"',
      'USD',
    ]);
    const note = around([], { below: [[], ['Note: amounts in thousands of euros.']] });
    expect([note.unit?.unit, note.unit?.from, note.currency?.value]).toEqual([
      '1000',
      'the note in A4',
      'EUR',
    ]);
  });

  it('are kept as the file words them when they name none, or more than one', () => {
    const cases: [string[], 'unit' | 'currency', string, string][] = [
      [['Currency: Doubloons'], 'currency', 'Doubloons', 'the title in A1'],
      [['Currency', 'various'], 'currency', 'various', 'B1, beside "Currency"'],
      [['Currency:', 'USD / EUR'], 'currency', 'USD / EUR', 'B1, beside "Currency:"'],
      [['Amounts in USD and EUR'], 'currency', 'Amounts in USD and EUR', 'the title in A1'],
      [['Amounts in local currency'], 'currency', 'Amounts in local currency', 'the title in A1'],
      [['Sample Beach I (local currency)'], 'currency', 'local currency', 'the title in A1'],
      [
        ['Units', 'as each manager gives them'],
        'unit',
        'as each manager gives them',
        'B1, beside "Units"',
      ],
      [['Scale: 1:1000'], 'unit', '1:1000', 'the title in A1'],
      [['(in hundreds of dollars)'], 'unit', 'in hundreds of dollars', 'the title in A1'],
      [['In tens of thousands of USD'], 'unit', 'In tens of thousands of USD', 'the title in A1'],
    ];
    for (const [line, what, text, from] of cases) {
      const facts = around([line]);
      const read = what === 'unit' ? facts.unit : facts.currency;
      expect([read, value(facts.unread[what])], line.join(' ')).toEqual([null, [text, from]]);
    }
    // What says nothing of either is left alone, and one place that names it is enough.
    expect(around([['Figures: unaudited'], ['Sample Local Fund I']]).unread).toEqual({});
    const both = around([['Currency: Doubloons'], ['($ in thousands)']]);
    expect([both.currency?.value, both.unread.currency]).toEqual(['$', undefined]);
  });

  it('are none of what a rate of exchange says', () => {
    for (const line of [['FX rate: 1.08'], ['Exchange rate EUR/USD 1.10'], ['EUR/USD', '1.0850']]) {
      const facts = around([line]);
      const names = facts.names.filter(({ from }) => from.startsWith('the title'));
      expect([facts.currency, facts.unread, names], line.join(' ')).toEqual([null, {}, []]);
    }
  });
});

describe('names', () => {
  it('are taken by their label for the field it names in the kind', () => {
    const facts = around([
      ['Vehicle:', 'Sample Beach I'],
      ['Client: Trial Endowment'],
      ['Sponsor', 'Example Partners', 'Sector', 'Software'],
    ]);
    expect(value(facts.labelled.get('vehicle'))).toEqual([
      'Sample Beach I',
      'B1, beside "Vehicle:"',
    ]);
    expect(value(facts.labelled.get('sponsor'))).toEqual([
      'Example Partners',
      'B3, beside "Sponsor"',
    ]);
    expect(value(facts.labelled.get('sector'))).toEqual(['Software', 'D3, beside "Sector"']);
    // The investor of a fund is one of our vehicles when it is named like one.
    const investor = (name: string): SheetFacts =>
      around([[`Investor: ${name}`]], { kind: 'statement' });
    expect(investor('Sample Beach Fund of Funds I').labelled.get('vehicle')?.value).toBe(
      'Sample Beach Fund of Funds I',
    );
    expect(investor('Trial Endowment').labelled.get('client')?.value).toBe('Trial Endowment');
    // A holding has no client; a client's commitment does.
    expect(facts.labelled.has('client')).toBe(false);
    const client = around([['Client: Trial Endowment']], { kind: 'client_commitment' });
    expect(value(client.labelled.get('client'))).toEqual(['Trial Endowment', 'the title in A1']);
  });

  it('are what is left of a title without its date, its unit and what the sheet is', () => {
    const names = (title: string): string[] => around([[title]]).names.map((fact) => fact.value);
    expect(names('Sample Beach Co-Invest I, L.P. - Schedule of Investments')).toEqual([
      'Sample Beach Co-Invest I, L.P.',
    ]);
    expect(names('Schedule of investments')).toEqual([]);
    expect(names('Sample Beach I holdings as of 30 Sep 2026 ($ in thousands)')).toEqual([
      'Sample Beach I',
    ]);
    expect(names('Holdings of Sample Beach I')).toEqual(['Sample Beach I']);
    expect(names('Trial Program, Stand 30.09.2026')).toEqual(['Trial Program']);
    // "as", "at" and "to" stand inside these names too.
    expect(names('Sample Eastern Platform as at 30 September 2026')).toEqual([
      'Sample Eastern Platform',
    ]);
    expect(names('Sample Eastern Storage, from July 1, 2026 to September 30, 2026')).toEqual([
      'Sample Eastern Storage',
    ]);
    expect(names('Confidential')).toEqual([]);
    expect(names('Cash flow history')).toEqual([]);
    expect(names('Capital calls and distributions log')).toEqual([]);
    expect(
      names('Please check every row of this schedule with the finance team before it is sent on'),
    ).toEqual([]);
  });

  it('are none of the words about how a file was made', () => {
    for (const title of [
      'Holdings export, run 10/14/2026 09:12',
      'Portfolio report - generated 14 Oct 2026',
      'Exported by the reporting team on 10/14/2026',
      'Last updated 10/14/2026',
      'all figures as reported by managers',
    ])
      expect(around([[title]]).names.filter(({ from }) => from.startsWith('the title'))).toEqual(
        [],
      );
    expect(around([['Sample Beach I holdings, run 10/14/2026']]).names.map(value)).toContainEqual([
      'Sample Beach I',
      'the title in A1',
    ]);
  });

  it('come from the tab and the file last, and never from a name a program gave', () => {
    const facts = around([['Trial Program']], {
      sheet: 'Sample Beach I',
      file: 'Sample Beach book.xlsx',
    });
    expect(facts.names.map(({ from }) => from)).toEqual([
      'the title in A1',
      'the name of the sheet',
      'the name of the file',
    ]);
    expect(around([], { sheet: 'Sheet1 (2)' }).names.map(({ value: name }) => name)).not.toContain(
      'Sheet1 (2)',
    );
    // The one sheet of a text file has no name but the file's.
    const text = around([], {
      sheet: 'Sample Beach I Q3 2026',
      file: 'Sample Beach I Q3 2026.csv',
    });
    expect(text.names.map(value)).toEqual([['Sample Beach I', 'the name of the file']]);
    expect(text.days.map(value)).toEqual([['2026-09-30', 'the name of the file']]);
  });
});

describe('a title that begins with a figure and names a vehicle behind the colon', () => {
  it.each([
    ['NAV: Sample Harbor Fund of Funds V ($m), 30 September 2026', 'mark'],
    ['Commitments: Sample Harbor Fund of Funds V ($m), 30 September 2026', 'commitment'],
    ['Commitment plan: Sample Harbor Fund of Funds V ($m), 30 September 2026', 'commitment_plan'],
  ] as const)('gives the vehicle, the unit and the day of "%s"', (title, kind) => {
    const facts = around([[title]], { kind });
    expect(facts.names.map(value)).toEqual([['Sample Harbor Fund of Funds V', 'the title in A1']]);
    expect(value(facts.days[0])).toEqual(['2026-09-30', 'the title in A1']);
    expect(facts.unit?.unit).toBe('1000000');
  });

  it.each([
    'Commitments: all vehicles ($m)',
    'NAV: 125.0',
    'Commitments: Example Growth Partners III',
    'Cost: see the note',
  ])('is left alone in "%s"', (title) => {
    expect(around([[title]]).names).toEqual([]);
  });
});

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

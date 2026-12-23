import { D } from '@pb/calc';
import { describe, expect, it } from 'vitest';
import { drawnSheet, readSheets, saidLines, sheetOf } from './fixtures.js';
import { groupsTold, placesInState, runOver, stateIn, totalsBeside } from './part-totals.js';
import type { BookFileReading } from './reading.js';

/*
 * Totals of some of the rows over them (decision 0041, D51): of the realized investments, of the
 * tranches of one company, of a stage of a pipeline. Every name is invented.
 */

/** What is said of the totals that agree with nothing. */
const warnings = (reading: BookFileReading): string[] =>
  saidLines(sheetOf(reading)).filter((line) => / states | add up to /.test(line));
const leftOut = (reading: BookFileReading): [row: number, reason: string][] =>
  sheetOf(reading).skipped.flatMap(({ row, reason }): [number, string][] =>
    /^It (?:stands over|is empty)/.test(reason) ? [] : [[row, reason]],
  );
const valuesOf = (reading: BookFileReading, ...fields: string[]): unknown[][] =>
  reading.rows.map(({ values }) => fields.map((field) => values[field]));
const A_TOTAL = 'It is a total of other rows.';

const TRACK_RECORD = `
Sample Beach Co-Invest I, track record, 30-Sep-26, $m
Company              | Status             | Cost  | Distributed | Value
Sample Tooling       | Realized           | 85.0  | 240.1       | 0.0
Trial Imaging        | Realized           | 110.0 | 187.0       | 0.0
Demo School Software | Unrealized         | 95.0  | 20.0        | 265.0
Mock Garden Centers  | Unrealized         | 120.0 | 0.0         | 78.0
Placeholder Claims   | Partially realized | 75.0  | 60.0        | 118.0
`;

describe('the rows a total is over', () => {
  const amounts = (...figures: string[]): ReturnType<typeof D>[] => figures.map((one) => D(one));
  const sums = (...figures: string[]): ReturnType<typeof D>[] =>
    figures.reduce((all, one) => [...all, (all.at(-1) ?? D('0')).plus(one)], [D('0')]);

  it('are the ones that follow each other and add up to it in every amount', () => {
    const cost = sums('85', '110', '95', '120', '75');
    const value = sums('0', '0', '265', '78', '118');
    expect(runOver(amounts('195', '0'), [cost, value], 2)).toEqual({ from: 0, to: 2 });
    expect(runOver(amounts('290', '461'), [cost, value], 2)).toEqual({ from: 2, to: 5 });
    expect(runOver([D('290'), null], [cost, value], 2)).toEqual({ from: 2, to: 5 });
    expect(runOver(amounts('195', '1'), [cost, value], 2)).toBeNull();
    expect(runOver(amounts('85', '0'), [cost, value], 2)).toBeNull();
    expect(runOver(amounts('85', '0'), [cost, value], 1)).toEqual({ from: 0, to: 1 });
    expect(runOver([null, null], [cost, value], 2)).toBeNull();
    expect(runOver(amounts('0', '0'), [cost, value], 2)).toBeNull();
  });

  it('are the ones a column says it of', () => {
    const states = ['realized', 'realized', 'unrealized', 'unrealized', 'partially realized'];
    expect(placesInState(stateIn('Total realised'), states)).toEqual([
      [0, 1],
      [0, 1, 4],
      [0, 1, 4],
    ]);
    expect(placesInState(stateIn('Total unrealized investments'), states)).toEqual([
      [2, 3],
      [2, 3],
      [2, 3, 4],
    ]);
    expect(placesInState(stateIn('Total'), states)).toEqual([]);
    expect(placesInState(stateIn('Total realized'), ['realized', 'realized'])).toEqual([]);
  });

  it('are ones that a column tells from the others', () => {
    expect(groupsTold(['a', 'A', '', 'b'])).toEqual([
      [0, 1, 3],
      [0, 1],
    ]);
    expect(groupsTold(['a', 'a'])).toEqual([]);
    expect(groupsTold(['', 'x', ''])).toEqual([]);
  });

  it('are not all of them where two totals stand side by side', () => {
    const lines = (...totals: (string | null)[]) => totals.map((total, row) => ({ row, total }));
    const of = (...totals: (string | null)[]): number[] => [...totalsBeside(lines(...totals))];
    expect(of(null, null, 'Total realized', 'Total unrealized', 'Total')).toEqual([2, 3]);
    expect(of(null, 'Total realized', null, 'Total unrealized', 'Total')).toEqual([]);
    expect(of(null, 'Total realized', 'Total')).toEqual([]);
    expect(of(null, 'Total Sample Beach I', 'Total unrealized')).toEqual([]);
  });
});

describe('totals of what is realized and what is not', () => {
  it('are each held against their own rows', () => {
    const reading = readSheets(
      drawnSheet(
        'Track record',
        `${TRACK_RECORD.trimEnd()}
Total realized       |  | 195.0 | 427.1 | 0.0
Total unrealized     |  | 290.0 | 80.0  | 461.0
Total investments    |  | 485.0 | 507.1 | 461.0
`,
      ),
    );
    expect(warnings(reading)).toEqual([]);
    expect(leftOut(reading)).toEqual([
      [8, A_TOTAL],
      [9, A_TOTAL],
      [10, A_TOTAL],
    ]);
    expect(reading.rows).toHaveLength(5);
  });

  it('are found by the column where the rows are mixed, and a wrong one is said of those rows', () => {
    const mixed = (total: string): BookFileReading =>
      readSheets(
        drawnSheet(
          'Track record',
          `
Sample Beach Co-Invest I, track record, 30-Sep-26, $m
Company              | Status     | Cost  | Value
Sample Tooling       | Realized   | 85.0  | 0.0
Demo School Software | Unrealized | 95.0  | 265.0
Trial Imaging        | Realised   | 110.0 | 0.0
Mock Garden Centers  | Unrealised | 120.0 | 78.0
Total realized       |            | ${total} | 0.0
Total unrealized     |            | 215.0 | 343.0
`,
        ),
      );
    expect(warnings(mixed('195.0'))).toEqual([]);
    expect(warnings(mixed('205.0'))).toEqual([
      'warning C7: Cell C7 states 205,000,000.00 for the cost, and the 2 rows it covers add up to 195,000,000.00. Check that no row is missing.',
    ]);
  });

  it('are found by any column that tells their rows from the others', () => {
    const reading = readSheets(
      drawnSheet(
        '2026',
        `
New primary commitments, Sample Beach Primary Program II, $m
Fund                        | Manager                   | Decision | Amount | Closed on  | Comment
Placeholder Growth IV       | Placeholder Partners      | Approved | 20.0   |            | In December
Example Harrow Street IX    | Example Harrow Capital    | Approved | 25.0   | 2026-03-31 |
Trial Larkspur Ventures III | Trial Larkspur Ventures   | Declined | 10.0   |            |
Demo Kestrel Fund III       | Demo Kestrel Partners     | Approved | 15.0   | 2026-06-30 |
Total closed                |                           |          | 40.0   |            |
`,
      ),
    );
    expect(sheetOf(reading).kind).toBe('commitment');
    // What the committee declined was never committed.
    expect(reading.rows).toHaveLength(3);
    expect(warnings(reading)).toEqual([]);
    expect(leftOut(reading)).toEqual([
      [5, 'Its decision is "Declined".'],
      [7, A_TOTAL],
    ]);
  });

  it('are compared with nothing where no column tells the rows apart', () => {
    const reading = readSheets(
      drawnSheet(
        'Track record',
        `
Sample Beach Co-Invest I, track record, 30-Sep-26, $m
Company              | Cost  | Value
Sample Tooling       | 85.0  | 0.0
Demo School Software | 95.0  | 265.0
Trial Imaging        | 110.0 | 0.0
Mock Garden Centers  | 120.0 | 78.0
Total realized       | 195.0 | 0.0
Total unrealized     | 215.0 | 343.0
`,
      ),
    );
    expect(warnings(reading)).toEqual([]);
    expect(leftOut(reading).map(([row]) => row)).toEqual([7, 8]);
  });

  it('are still said to be wrong where the whole list is of one kind', () => {
    const reading = readSheets(
      drawnSheet(
        'Realized',
        `
Sample Beach Co-Invest I, realized investments, 30-Sep-26, $m
Company        | Cost  | Distributed
Sample Tooling | 85.0  | 240.1
Trial Imaging  | 110.0 | 187.0
Total realized | 200.0 | 427.1
`,
      ),
    );
    expect(warnings(reading)).toEqual([
      'warning B5: Cell B5 states 200,000,000.00 for the cost, and the 2 rows it covers add up to 195,000,000.00. Check that no row is missing.',
    ]);
  });
});

describe('a total among the tranches of a company', () => {
  const HEAD = `
Cost by tranche, $m, 30-Sep-26
Company | Vehicle | Tranche | Cost | Fair value`;

  it('is the line of the company, and says what its tranches leave open', () => {
    const reading = readSheets(
      drawnSheet(
        'Tranches',
        `${HEAD}
Sample Alder Software        | Sample Beach Co-Invest II | Initial   | 18.0 |
Sample Alder Software        | Sample Beach Co-Invest II | Follow-on | 4.0  |
Sample Alder Software        | Sample Beach Co-Invest II | Total     | 22.0 | 37.3
Trial Fir Components         | Sample Beach Co-Invest II | Initial   | 15.7 | 29.4
Trial Elm Insurance Services | Sample Beach Co-Invest I  | Initial   | 15.0 |
                             |                           | Follow-on | 4.5  |
                             |                           | Total     | 19.5 | 31.0
`,
      ),
    );
    expect(valuesOf(reading, 'company', 'vehicle', 'cost', 'value')).toEqual([
      ['Sample Alder Software', 'Sample Beach Co-Invest II', '22000000.00', '37300000.00'],
      ['Trial Fir Components', 'Sample Beach Co-Invest II', '15700000.00', '29400000.00'],
      ['Trial Elm Insurance Services', 'Sample Beach Co-Invest I', '19500000.00', '31000000.00'],
    ]);
    expect(warnings(reading)).toEqual([]);
    expect(leftOut(reading)).toEqual([
      [3, 'It is one security of the position on row 5, which has it added up already.'],
      [4, 'It is one security of the position on row 5, which has it added up already.'],
      [7, 'It is one security of the position on row 9, which has it added up already.'],
      [8, 'It is one security of the position on row 9, which has it added up already.'],
    ]);
  });

  it('is said to disagree with its tranches where it does', () => {
    const reading = readSheets(
      drawnSheet(
        'Tranches',
        `${HEAD}
Sample Alder Software | Sample Beach Co-Invest II | Initial   | 18.0 | 30.5
Sample Alder Software | Sample Beach Co-Invest II | Follow-on | 4.0  | 6.8
Sample Alder Software | Sample Beach Co-Invest II | Total     | 23.0 | 37.3
`,
      ),
    );
    expect(reading.rows[0]?.findings.map(({ message }) => message)).toContain(
      'Row 5 gives a cost of 23,000,000.00, and its securities on rows 3 and 4 add up to 22,000,000.00. Leave out row 5 or the rows over it, whichever is wrong.',
    );
  });

  it('is the total of the list where it adds up every company', () => {
    const reading = readSheets(
      drawnSheet(
        'Tranches',
        `${HEAD}
Sample Alder Software | Sample Beach Co-Invest II | Initial   | 18.0 | 30.5
Sample Alder Software | Sample Beach Co-Invest II | Follow-on | 4.0  | 6.8
Trial Fir Components  | Sample Beach Co-Invest II | Initial   | 15.7 | 29.4
                      |                           | Total     | 37.7 | 66.7
`,
      ),
    );
    expect(valuesOf(reading, 'company', 'cost')).toEqual([
      ['Sample Alder Software', '22000000.00'],
      ['Trial Fir Components', '15700000.00'],
    ]);
    expect(leftOut(reading).at(-1)).toEqual([6, A_TOTAL]);
    expect(warnings(reading)).toEqual([]);
  });

  it('is one of rounds as well, where only the total has the value', () => {
    for (const word of ['Round', 'Investment round', 'Cheque', 'Purchase']) {
      const reading = readSheets(
        drawnSheet(
          'Rounds',
          `
Rounds, $m, 30-Sep-26
Company               | Vehicle                   | ${word}   | Cost | Fair value
Sample Alder Software | Sample Beach Co-Invest II | First     | 18.0 |
Sample Alder Software | Sample Beach Co-Invest II | Follow-on | 4.0  |
Sample Alder Software | Sample Beach Co-Invest II | Total     | 22.0 | 37.3
Trial Fir Components  | Sample Beach Co-Invest II | First     | 15.7 | 29.4
`,
        ),
      );
      expect(valuesOf(reading, 'company', 'cost', 'value'), word).toEqual([
        ['Sample Alder Software', '22000000.00', '37300000.00'],
        ['Trial Fir Components', '15700000.00', '29400000.00'],
      ]);
      expect(warnings(reading), word).toEqual([]);
    }
  });
});

describe('totals of a list', () => {
  const pipeline = (...lines: string[]): BookFileReading =>
    readSheets(
      drawnSheet(
        'Pipeline',
        `
Pipeline by stage, $m
Deal                    | Sponsor                 | Our ask | Received
${lines.join('\n')}
`,
      ),
    );

  it('are no deals where their words say it', () => {
    const reading = pipeline(
      'Closing',
      'Trial Birch Holdings    | Example Growth Partners | 60  | 2026-08-14',
      'Subtotal closing        |                         | 60  |',
      'Diligence',
      'Sample Clinic Software  | Mock Ridge Capital      | 40  | 2026-09-30',
      'Sample Water Testing    | Trial Harbor Partners   | 30  | 2026-10-09',
      'Sub-total: diligence    |                         | 70  |',
      'Total pipeline          |                         | 130 |',
    );
    expect(sheetOf(reading).kind).toBe('deal');
    expect(valuesOf(reading, 'name', 'stage')).toEqual([
      ['Trial Birch Holdings', 'deal_stage.closing'],
      ['Sample Clinic Software', 'deal_stage.diligence'],
      ['Sample Water Testing', 'deal_stage.diligence'],
    ]);
    expect(leftOut(reading).filter(([, reason]) => reason === A_TOTAL)).toHaveLength(3);
  });

  it('are told by the words of any list', () => {
    for (const label of [
      'Total deals',
      'Total live deals',
      'Total in diligence',
      'Total opportunities',
      'Subtotal',
      'Subtotal Phase 2',
      'Total new deals',
      'Total number of deals',
      'Total USD accounts',
    ]) {
      const reading = pipeline(
        'Trial Birch Holdings   | Example Growth Partners | 60 | 2026-08-14',
        'Sample Clinic Software | Mock Ridge Capital      | 40 | 2026-09-30',
        `${label} | | 100 |`,
      );
      expect(valuesOf(reading, 'name'), label).toEqual([
        ['Trial Birch Holdings'],
        ['Sample Clinic Software'],
      ]);
    }
  });

  it('leave a company alone that is called so', () => {
    for (const name of [
      'Total Cedar Systems',
      'Total Trial Systems',
      'Total Wine Example',
      'Total Pipeline Services',
    ]) {
      const reading = pipeline(
        'Trial Birch Holdings   | Example Growth Partners | 60 | 2026-08-14',
        `${name} | Mock Ridge Capital | 40 | 2026-09-30`,
        'Sample Clinic Software | Mock Ridge Capital      | 40 | 2026-09-30',
      );
      expect(valuesOf(reading, 'name'), name).toEqual([
        ['Trial Birch Holdings'],
        [name],
        ['Sample Clinic Software'],
      ]);
    }
  });
});

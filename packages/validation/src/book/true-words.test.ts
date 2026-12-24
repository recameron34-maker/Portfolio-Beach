import { describe, expect, it } from 'vitest';
import { drawnSheet, gridOf, linesOf, readSheets, saidLines, sheetOf } from './fixtures.js';

/* Words that are true of the cell a person looks at. Every name is made up. */

const read = (lines: string, tab = 'Sheet1') =>
  readSheets([drawnSheet(tab, `\n${lines.trim()}\n`)]);
const saidOf = (lines: string, tab?: string): string[] => saidLines(sheetOf(read(lines, tab)));

describe('the quarter above the twelve months', () => {
  const said = saidOf(`
Trial Cedar Holdings, USD m
 | Q1 26 | Q2 26 | Q3 26
Revenue | 26.1 | 27.0 | 28.2
Revenue, LTM | 101.5 | 104.2 | 107.9
EBITDA | 5.2 | 5.4 | 5.7
EBITDA, LTM | 20.1 | 20.8 | 21.6`);

  it('is right as well, and nobody is told to take it out', () => {
    expect(said).toContain(
      'note A3: Row 3 ("Revenue") is not read: row 4 ("Revenue, LTM") gives the last twelve months, and the record keeps those.',
    );
    expect(said.join('\n')).not.toContain('Take out');
  });

  it('but two amounts of the same figure still are a question', () => {
    expect(
      saidOf(`
Trial Cedar Holdings, USD m, last twelve months
 | Q1 26 | Q2 26 | Q3 26
Revenue | 101.5 | 104.2 | 107.9
Revenue | 99.5 | 104.2 | 107.9
EBITDA | 20.1 | 20.8 | 21.6`).join('\n'),
    ).toContain('Take out the one that is wrong');
  });
});

describe('a change beside the quarters', () => {
  it('is no quarter of another year', () => {
    const said = saidOf(`
Values, USD m, Sample Beach Co-Invest I
Company | Q1-26 | Q2-26 | Q3-26 | Change in Q3
Trial Cedar Holdings | 35.1 | 36.0 | 37.3 | 1.3
Example Rail Parts | 31.0 | 32.4 | 33.1 | 0.7`).join('\n');
    expect(said).not.toContain('2027');
    expect(said).toContain('Change in Q3');
  });
});

describe('a share where an amount belongs', () => {
  it('is named as a person sees it', () => {
    const reading = readSheets([
      gridOf('Sheet1', [
        ['Company', 'Vehicle', 'As of', 'Cost (USD)', 'Value (USD)'],
        [
          'Trial Cedar Holdings',
          'Sample Beach Co-Invest I',
          '2026-09-30',
          '20000000',
          { text: '1.07', kind: 'number', percent: true },
        ],
        ['Example Rail Parts', 'Sample Beach Co-Invest I', '2026-09-30', '18000000', '33150000'],
        ['Trial Car Wash', 'Sample Beach Co-Invest I', '2026-09-30', '10000000', '12200000'],
      ]),
    ]);
    const lines = linesOf(reading).join('\n');
    expect(lines).toContain('"107%" is not an amount this can read');
    expect(lines).not.toContain('"1.07"');
  });
});

describe('units over some of the columns', () => {
  it('are not carried on to the dates and names behind them', () => {
    const { columns } = sheetOf(
      read(`
 | | | USDm | USDm | USDm | |
Valuation date | Company | Vehicle | Fair value | Previous | Change | Basis | Approved on
2026-09-30 | Trial Cedar Holdings | Sample Beach Co-Invest I | 37.3 | 36.0 | 1.3 | Multiple | 2026-11-12
2026-09-30 | Example Rail Parts | Sample Beach Co-Invest I | 33.1 | 32.4 | 0.7 | Multiple | 2026-11-12`),
    );
    expect(columns.map(({ heading }) => heading).slice(-2)).toEqual(['Basis', 'Approved on']);
  });
});

describe('what a table adds up by', () => {
  it('is named with its own heading where that is not a plain one', () => {
    expect(
      saidOf(`
By time held at 30 September 2026, USD m
Held for | Investments | Cost | Value
Under 2 years | 3 | 40.1 | 44.0
2 to 5 years | 5 | 90.2 | 141.7`).join('\n'),
    ).toContain('It adds the figures up by "Held for", without a line for each investment');
  });

  it('and by its plain word where it is one', () => {
    expect(
      saidOf(`
By sector at 30 September 2026, USD m
Sector | Investments | Cost | Value
Software | 3 | 40.1 | 44.0
Healthcare | 5 | 90.2 | 141.7`).join('\n'),
    ).toContain('It adds the figures up by sector, without a line for each investment');
  });
});

describe('our own figures on a list of what a company earns', () => {
  it('are said to be of the investment', () => {
    const said = saidOf(`
Trial Cedar Holdings, USD m, last twelve months
 | Q1 26 | Q2 26 | Q3 26
Revenue | 101.5 | 104.2 | 107.9
EBITDA | 20.1 | 20.8 | 21.6
Our value | 35.1 | 36.0 | 37.3`).join('\n');
    expect(said).toContain(
      'Row 5 ("Our value") is not read: it is of our investment and not of the company: load the file once more with these rows read as holdings to have it.',
    );
  });
});

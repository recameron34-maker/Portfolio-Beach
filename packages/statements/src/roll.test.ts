import { describe, expect, it } from 'vitest';
import { factsOf } from './facts.js';
import { labelReader, mannerOf, readLines } from './lines.js';
import { paperOfGrid } from './paper.js';
import { rollOf } from './roll.js';
import type { Roll } from './roll.js';
import { tablesOf } from './tables.js';
import { gridOf } from './test/papers.js';
import { ACCOUNT_WORDS } from './vocabulary.js';

/** The roll-forward of a column of rows: a label and its figure as printed. */
function roll(...rows: [string, string][]): Roll {
  const paper = paperOfGrid(gridOf('Statement', [['(in US dollars)'], ...rows]));
  const manner = mannerOf(paper);
  const label = labelReader(ACCOUNT_WORDS, manner.order);
  const lines = readLines(paper, manner, label);
  const clock = { start: '2026-04-01', end: '2026-06-30' };
  const facts = factsOf({ paper, lines, tables: tablesOf(lines, label), manner, clock });
  return rollOf(facts);
}
const labels = (facts: Roll['gain']): string => facts.map(({ label }) => label.text).join(' + ');
const brief = (read: Roll): string[] => [
  `in: ${labels(read.contributions)}`,
  `out: ${labels(read.distributions)}`,
  `gain: ${labels(read.gain)}${read.beside.length > 0 ? `, beside ${labels(read.beside)}` : ''}`,
  `${read.check === null ? 'no check' : read.check.agrees ? 'agrees' : 'differs'}: ${read.check?.says ?? ''}`,
];

const OPEN: [string, string] = ['Beginning capital balance', '18,420,000'];
const CLOSE: [string, string] = ['Ending capital balance', '20,940,000'];

describe('rollOf', () => {
  it('adds the four lines up, however the distributions are printed', () => {
    for (const paid of ['350,000', '(350,000)', '350,000-']) {
      const read = roll(
        OPEN,
        ['Contributions', '2,000,000'],
        ['Distributions', paid],
        ['Net gain', '870,000'],
        CLOSE,
      );
      expect(brief(read)).toEqual([
        'in: Contributions',
        'out: Distributions',
        'gain: Net gain',
        'agrees: 18,420,000 at the start + 2,000,000 contributed - 350,000 distributed + 870,000 of net gain = 20,940,000, as the paper says.',
      ]);
    }
  });

  it('says by how much a paper does not add up', () => {
    const read = roll(
      OPEN,
      ['Contributions', '2,000,000'],
      ['Distributions', '(350,000)'],
      ['Net loss', '(120,000)'],
      CLOSE,
    );
    expect(read.check).toEqual({
      agrees: false,
      says: '18,420,000 at the start + 2,000,000 contributed - 350,000 distributed - 120,000 of net loss = 19,950,000, and the paper says 20,940,000: 990,000 apart.',
    });
  });

  it('leaves room for rounding, as many halves of the last printed place as there are lines', () => {
    const read = roll(
      ['Beginning capital balance (in thousands)', '18,420'],
      ['Contributions (in thousands)', '2,000'],
      ['Distributions (in thousands)', '(350)'],
      ['Net gain (in thousands)', '872'],
      ['Ending capital balance (in thousands)', '20,940'],
    );
    expect(read.check).toEqual({
      agrees: true,
      says: '18,420 at the start + 2,000 contributed - 350 distributed + 872 of net gain = 20,942, and the paper says 20,940: 2 apart, which rounding explains (in thousands).',
    });
  });

  it('knows a total from the lines it adds up, before them or after', () => {
    const after = roll(
      OPEN,
      ['Contributions', '2,000,000'],
      ['Distributions', '(350,000)'],
      ['Investment income', '30,000'],
      ['Management fees', '(45,000)'],
      ['Realized gain', '500,000'],
      ['Unrealized gain', '385,000'],
      ['Net increase from operations', '870,000'],
      CLOSE,
    );
    expect(brief(after)[2]).toBe('gain: Net increase from operations');
    expect(after.check?.agrees).toBe(true);
    const before = roll(
      OPEN,
      ['Contributions', '2,000,000'],
      ['Distributions', '(350,000)'],
      ['Net gain', '870,000'],
      ['   of which realized gain', '500,000'],
      ['   of which unrealized gain', '370,000'],
      CLOSE,
    );
    expect(brief(before)[2]).toBe('gain: Net gain');
    expect(before.check?.agrees).toBe(true);
  });

  it('answers the parts when no line gives the whole', () => {
    const read = roll(
      OPEN,
      ['Contributions for investments', '1,500,000'],
      ['Contributions for management fees', '500,000'],
      ['Distributions', '(350,000)'],
      ['Management fees', '45,000'],
      ['Realized gain', '500,000'],
      ['Unrealized gain', '415,000'],
      CLOSE,
    );
    expect(brief(read)).toEqual([
      'in: Contributions for investments + Contributions for management fees',
      'out: Distributions',
      'gain: Management fees + Realized gain + Unrealized gain',
      'agrees: 18,420,000 at the start + 2,000,000 contributed - 350,000 distributed + 870,000 of gains, income and costs = 20,940,000, as the paper says.',
    ]);
  });

  it('knows a gain stated before fees and carried interest', () => {
    const read = roll(
      OPEN,
      ['Contributions', '2,000,000'],
      ['Distributions', '(350,000)'],
      ['Net gain', '1,000,000'],
      ['Management fees', '(45,000)'],
      ['Carried interest', '(85,000)'],
      CLOSE,
    );
    expect(brief(read)[2]).toBe('gain: Net gain, beside Management fees + Carried interest');
    expect(read.check?.agrees).toBe(true);
  });

  it('takes the only movement there is for the gain, when the sum proves it', () => {
    const read = roll(OPEN, ['Change in unrealized value', '2,520,000'], CLOSE);
    expect(brief(read)).toEqual([
      'in: ',
      'out: ',
      'gain: Change in unrealized value',
      'agrees: 18,420,000 at the start + 2,520,000 of net gain = 20,940,000, as the paper says.',
    ]);
  });

  it('tells the whole change from the gain in it', () => {
    const whole = roll(
      OPEN,
      ['Contributions', '2,000,000'],
      ['Distributions', '(350,000)'],
      ['Net gain', '870,000'],
      ["Net increase in partners' capital", '2,520,000'],
      CLOSE,
    );
    expect(brief(whole)[2]).toBe('gain: Net gain');
    const gain = roll(
      OPEN,
      ['Contributions', '2,000,000'],
      ['Distributions', '(350,000)'],
      ["Net increase in partners' capital", '870,000'],
      CLOSE,
    );
    expect(brief(gain)[2]).toBe("gain: Net increase in partners' capital");
    expect(gain.check?.agrees).toBe(true);
  });

  it('leaves out subtotals of cash and what stands below the closing balance', () => {
    const read = roll(
      ['Beginning NAV - Net of Accrued Carried Interest', '18,420,000'],
      ['Contributions - Cash & Non-Cash', '2,000,000'],
      ['Distributions - Cash & Non-Cash', '(350,000)'],
      ['Total Cash / Non-Cash Flows', '1,650,000'],
      ['(Management Fees - Net of Offsets, Waivers & Rebates)', '(45,000)'],
      ['(Partnership Expenses - Total)', '(5,000)'],
      ['Interest Income', '10,000'],
      ['Total Net Operating Income / (Expense)', '(40,000)'],
      ['Realized Gain / (Loss)', '410,000'],
      ['Change in Unrealized Gain / (Loss)', '500,000'],
      ['Ending NAV - Net of Accrued Carried Interest', '20,940,000'],
      ['Accrued Carried Interest - Ending Period Balance', '(1,200,000)'],
      ['Ending NAV - Gross of Accrued Carried Interest', '22,140,000'],
    );
    expect(read.closing?.value).toBe('20940000');
    expect(brief(read).slice(0, 2)).toEqual([
      'in: Contributions - Cash & Non-Cash',
      'out: Distributions - Cash & Non-Cash',
    ]);
    expect(brief(read)[2]).toBe(
      'gain: Total Net Operating Income / (Expense) + Realized Gain / (Loss) + Change in Unrealized Gain / (Loss)',
    );
    expect(read.check?.agrees).toBe(true);
  });

  it('reads the rows under a name both ways: as its parts, or as lines of their own', () => {
    const parts = roll(
      OPEN,
      ['Capital contributions', ''],
      ['Investments', ''],
      ['   Management fees', '500,000'],
      ['   Partnership expenses', '1,500,000'],
      ['Distributions', '(350,000)'],
      ['Net gain', '870,000'],
      CLOSE,
    );
    expect(parts.check?.agrees).toBe(true);
    const empty = roll(
      OPEN,
      ['Capital contributions', ''],
      ['Management fees', '(45,000)'],
      ['Unrealized gain', '2,565,000'],
      CLOSE,
    );
    expect(empty.check?.agrees).toBe(true);
  });

  it('counts a dash as nothing', () => {
    const read = roll(
      OPEN,
      ['Contributions', '-'],
      ['Distributions', '-'],
      ['Net gain', '2,520,000'],
      CLOSE,
    );
    expect(brief(read)).toEqual([
      'in: Contributions',
      'out: Distributions',
      'gain: Net gain',
      'agrees: 18,420,000 at the start + 2,520,000 of net gain = 20,940,000, as the paper says.',
    ]);
  });

  it('checks nothing without both balances', () => {
    expect(roll(OPEN, ['Contributions', '2,000,000']).check).toBeNull();
    expect(roll(['Contributions', '2,000,000'], CLOSE).check).toBeNull();
    expect(roll(OPEN, CLOSE).check).toBeNull();
  });
});

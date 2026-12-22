import { describe, expect, it } from 'vitest';
import { factsOf, wholeUnits } from './facts.js';
import type { Fact } from './facts.js';
import { labelReader, mannerOf, readLines } from './lines.js';
import { paperOfPdf } from './paper.js';
import { tablesOf } from './tables.js';
import { left, page, pdfOf, right } from './test/papers.js';
import type { Page, PageOptions } from './test/papers.js';
import { ACCOUNT_WORDS, CALL_WORDS, COMPANY_WORDS } from './vocabulary.js';
import type { Vocabulary } from './vocabulary.js';

const CLOCK = { start: '2026-04-01', end: '2026-06-30' };

async function facts(
  draw: (page: Page) => void,
  vocabulary: Vocabulary = ACCOUNT_WORDS,
  options: PageOptions = { stops: [left(72), right(340), right(440), right(540)] },
): Promise<Fact[]> {
  const paper = paperOfPdf(await pdfOf(page(draw, options)));
  const manner = mannerOf(paper);
  const label = labelReader(vocabulary, manner.order);
  const lines = readLines(paper, manner, label);
  return factsOf({ paper, lines, tables: tablesOf(lines, label), manner, clock: CLOCK });
}

/** A fact in one line: what, when, whose, how much. */
const brief = (fact: Fact): string => {
  const units = wholeUnits(fact);
  const amount = units === null ? `${fact.value ?? 'nothing'}?` : units.toFixed();
  return [
    fact.under === null ? null : `${fact.under.concept}/`,
    fact.name.concept,
    fact.total ? 'total' : null,
    fact.moment,
    fact.span,
    fact.prior === null ? null : `prior ${fact.prior}`,
    fact.basis,
    fact.single ? 'single' : null,
    fact.scope,
    fact.account === null ? null : `of ${fact.account}`,
    fact.kind === 'plain' ? amount : `${fact.value ?? 'nothing'} ${fact.kind}`,
    fact.currency,
  ]
    .filter((part) => part !== null)
    .join(' ');
};
const read = async (...given: Parameters<typeof facts>): Promise<string[]> =>
  (await facts(...given)).map(brief);

describe('factsOf', () => {
  it('takes the time from the label first and then from the column', async () => {
    expect(
      await read((p) => {
        p.text('(in US$ thousands)');
        p.row('', 'Quarter to date', 'Year to date');
        p.row('Beginning balance', '18,420', '17,000');
        p.row('Contributions', '2,000', '3,000');
        p.row('Contributions since inception', '18,420', '18,420');
        p.row('Net loss', '870', '(900)');
        p.row('Ending balance', '19,550', '19,100');
      }),
    ).toEqual([
      'balance opening quarter 18420000 USD',
      'balance opening year 17000000 USD',
      'contributions quarter 2000000 USD',
      'contributions year 3000000 USD',
      'contributions to_date 18420000 USD',
      'contributions to_date 18420000 USD',
      'gain quarter -870000 USD',
      'gain year -900000 USD',
      'balance closing quarter 19550000 USD',
      'balance closing year 19100000 USD',
    ]);
  });

  it('knows an opening and a closing balance by their days, and a payment by its own', async () => {
    expect(
      await read((p) => {
        p.row("Partners' capital, March 31, 2026", '$ 1,000,000');
        p.row('Capital contributions, April 15, 2026', '200,000');
        p.row('Distributions', '-');
        p.row("Partners' capital, June 30, 2026", '$ 1,200,000');
      }),
    ).toEqual([
      'balance opening 1000000 USD',
      'contributions single 200000 USD',
      'distributions nothing? USD',
      'balance closing 1200000 USD',
    ]);
  });

  it("tells the paper's own time from an earlier one over the columns", async () => {
    expect(
      await read((p) => {
        p.row('', 'June 30, 2026', 'March 31, 2026', 'June 30, 2025');
        p.row('Net asset value', '$1,200,000', '$1,000,000', '$900,000');
        p.row('Unfunded commitment', '200,000', '400,000', '500,000');
      }),
    ).toEqual([
      'balance closing 1200000 USD',
      'balance opening prior period 1000000 USD',
      'balance prior year 900000 USD',
      'unfunded closing 200000 USD',
      'unfunded opening prior period 400000 USD',
      'unfunded prior year 500000 USD',
    ]);
  });

  it('takes "prior" for the opening balance, and for a movement of an earlier time', async () => {
    expect(
      await read((p) => {
        p.row('Prior period NAV', '1,000,000');
        p.row('Prior contributions', '2,000,000');
        p.row('Contributions', '300,000');
      }),
    ).toEqual([
      'balance opening 1000000',
      'contributions prior period 2000000',
      'contributions 300000',
    ]);
  });

  it('names a figure by its column when the rows are accounts', async () => {
    expect(
      await read((p) => {
        p.text('US$ millions');
        p.row('Investor', 'Commitment', 'Contributions', 'Net asset value');
        p.row('Sample Beach Co-Invest I', '25.00', '15.78', '20.94');
        p.row('Trial Harbor Fund', '10.00', '6.00', '8.00');
        p.row('Total', '35.00', '21.78', '28.94');
      }),
    ).toEqual([
      'commitment of Sample Beach Co-Invest I 25000000 USD',
      'contributions of Sample Beach Co-Invest I 15780000 USD',
      'balance of Sample Beach Co-Invest I 20940000 USD',
      'commitment of Trial Harbor Fund 10000000 USD',
      'contributions of Trial Harbor Fund 6000000 USD',
      'balance of Trial Harbor Fund 8000000 USD',
      'commitment total 35000000 USD',
      'contributions total 21780000 USD',
      'balance total 28940000 USD',
    ]);
  });

  it('names a figure by the words over a group of rows', async () => {
    expect(
      await read((p) => {
        p.text('Amounts are stated in US dollars.');
        p.text('Net asset value');
        p.row('   Beginning of period', '1,000,000');
        p.row('   End of period', '1,200,000');
        p.text('Capital contributions');
        p.row('   Current quarter', '200,000');
        p.row('   Since inception', '900,000');
      }),
    ).toEqual([
      'balance opening 1000000 USD',
      'balance closing 1200000 USD',
      'contributions quarter 200000 USD',
      'contributions to_date 900000 USD',
    ]);
  });

  it('keeps the quarters listed down a page apart, and the days of single payments', async () => {
    expect(
      await read((p) => {
        p.row('Quarter end', 'Contributions', 'Net asset value');
        p.row('March 31, 2026', '$1,000,000', '$18,420,000');
        p.row('June 30, 2026', '2,000,000', '20,940,000');
      }),
    ).toEqual([
      'contributions prior period 1000000 USD',
      'balance opening prior period 18420000 USD',
      'contributions 2000000 USD',
      'balance closing 20940000 USD',
    ]);
    expect(
      await read((p) => {
        p.row('Date', 'Contributions', 'Distributions');
        p.row('April 15, 2026', '$1,500,000', '');
        p.row('June 10, 2026', '500,000', '$350,000');
        p.row('Total', '2,000,000', '350,000');
      }),
    ).toEqual([
      'contributions single 1500000 USD',
      'contributions single 500000 USD',
      'distributions single 350000 USD',
      'contributions total 2000000 USD',
      'distributions total 350000 USD',
    ]);
  });

  it('says whose a column is, and what it is under', async () => {
    expect(
      await read((p) => {
        p.row('', 'Your share', 'Total fund');
        p.text('Capital contributions');
        p.row('   Management fees', '$45,000', '$1,800,000');
        p.row('Ending balance', '20,940,000', '837,600,000');
      }),
    ).toEqual([
      'contributions/ management_fees ours 45000 USD',
      'contributions/ management_fees fund 1800000 USD',
      'balance closing ours 20940000 USD',
      'balance closing fund 837600000 USD',
    ]);
  });

  it('leaves out what stands in a column without words beside columns of a time', async () => {
    expect(
      await read((p) => {
        p.text('Amounts in USD');
        p.row('', '', 'Q2 2026', 'Year to date');
        p.row('Contributions', '12', '100,000', '180,000');
        p.row('Distributions', '14', '40,000', '60,000');
      }),
    ).toEqual([
      'contributions quarter 100000 USD',
      'contributions year 180000 USD',
      'distributions quarter 40000 USD',
      'distributions year 60000 USD',
    ]);
  });

  it('never takes a percentage, a multiple or a plan for an amount', async () => {
    expect(
      await read((p) => {
        p.text('US$ millions');
        p.row('', 'LTM Jun-26', 'Budget', 'Change %');
        p.row('Revenue', '412.5', '400.0', '3.1');
        p.row('EBITDA', '61.2', '60.0', '2.0');
      }, COMPANY_WORDS),
    ).toEqual([
      'revenue ltm 412500000 USD',
      'revenue plan 400000000 USD',
      'revenue change 0.031 percent',
      'ebitda ltm 61200000 USD',
      'ebitda plan 60000000 USD',
      'ebitda change 0.020 percent',
    ]);
    expect(
      await read((p) => {
        p.row('Net IRR', '14.2%');
        p.row('TVPI', '1.35x');
      }),
    ).toEqual(['net_irr 0.142 percent', 'tvpi 1.35 multiple']);
  });

  it('takes no amount of thousands for a percentage, whatever stands over it', async () => {
    expect(
      await read((p) => {
        p.text('Amounts in USD');
        p.row('', 'Total fund', '% of commitment');
        p.row('Commitment', '425,000,000', '4.0');
        p.row('Contributions since inception', '163,725,000', '6,549,000');
      }),
    ).toEqual([
      'commitment fund 425000000 USD',
      'commitment 0.040 percent',
      'contributions to_date fund 163725000 USD',
      'contributions to_date 6549000 USD',
    ]);
  });

  it('takes the scale from the nearest note, above first and then below', async () => {
    expect(
      await read((p) => {
        p.row('Ending balance', '20.94');
        p.text('Figures are unaudited and stated in US$ millions.');
      }),
    ).toEqual(['balance closing 20940000 USD']);
    expect(
      await read((p) => {
        p.text('(in thousands)');
        p.row('', 'USD');
        p.row('Ending balance', '20,940');
      }),
    ).toEqual(['balance closing 20940000 USD']);
  });

  it('takes plain amounts for whole units when the paper names no scale and they are large or in cents', async () => {
    expect(await read((p) => p.row('Ending balance', '$20,940,000'))).toEqual([
      'balance closing 20940000 USD',
    ]);
    expect(await read((p) => p.row('Ending balance', '$20,940.12'))).toEqual([
      'balance closing 20940.12 USD',
    ]);
    expect(await read((p) => p.row('Ending balance', '$20,940'))).toEqual([
      'balance closing 20940? USD',
    ]);
  });

  it('keeps the currency a paper names, and none when it names none', async () => {
    expect(await read((p) => p.row('Ending balance', '\u20ac 20.940.000'))).toEqual([
      'balance closing 20940000 EUR',
    ]);
    expect(await read((p) => p.row('Ending balance', '20,940,000'))).toEqual([
      'balance closing 20940000',
    ]);
  });

  it('lets a column of a named field speak before the row in a list of payments', async () => {
    expect(
      await read((p) => {
        p.row('Purpose', 'This call', 'Contributions to date', 'Unfunded after');
        p.row('Investments', '$1,500,000', '$18,000,000', '');
        p.row('Total', '1,750,000', '20,000,000', '$30,000,000');
      }, CALL_WORDS),
    ).toEqual([
      'investments 1500000 USD',
      'investments to_date 18000000 USD',
      'amount total 1750000 USD',
      'amount total to_date 20000000 USD',
      'unfunded total 30000000 USD',
    ]);
  });
});

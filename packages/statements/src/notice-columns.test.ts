import { describe, expect, it } from 'vitest';
import { paperOfPdf } from './paper.js';
import { readPaper } from './read.js';
import { PAY_TO } from './test/pay-to.js';
import { left, page, pdfOf, right } from './test/papers.js';
import type { Page } from './test/papers.js';
import { tell } from './test/telling.js';
import type { Told } from './test/telling.js';

/*
 * How the columns and the tables of a notice are told apart: ours beside the whole fund's, this
 * call beside what stood before it, the roll of the commitment under the parts of the call.
 */

const told = async (draw: (page: Page) => void): Promise<Told> =>
  tell(readPaper(paperOfPdf(await pdfOf(page(draw)))));

/** What was told under some names. */
const only = (lines: readonly string[], ...keys: readonly string[]): string[] =>
  lines.filter((one) => keys.includes(one.split(/[ :]/)[0] ?? ''));

const head = (p: Page, title: string): void => {
  p.text('Fund: Example Growth Partners III, L.P.');
  p.text(title);
  p.text('Investor: Sample Beach Co-Invest I, L.P.');
  p.text('Amounts in USD', { leading: 26 });
};
const TWO = [left(72), right(420), right(540)];

describe('the columns of a notice', () => {
  it('goes by the headings where a line says "you" under both of them', async () => {
    const { figures, checks } = await told((p) => {
      head(p, 'Distribution Notice');
      p.stops(TWO);
      p.row('', 'Total partnership', 'Limited Partner');
      p.row('Return of capital', '10,000,000', '250,000');
      p.row('Realized gain', '2,000,000', '50,000');
      p.row('Amount payable to you', '12,000,000', '300,000');
    });
    expect(figures).toEqual([
      'amount = 300000 USD, p1 "Amount payable to you 12,000,000 300,000"',
      'return_of_capital = 250000 USD, p1 "Return of capital 10,000,000 250,000"',
      'realized_gain = 50000 USD, p1 "Realized gain 2,000,000 50,000"',
    ]);
    expect(checks).toEqual([
      'yes Parts of the payment: 250,000 of capital returned + 50,000 of gain = 300,000, as the amount says.',
    ]);
  });

  it.each([
    ['Total Fund (USD)', 'Your share (USD)'],
    ['All Investors (USD)', 'Investor (USD)'],
    ['Partnership, US$', 'Sample Beach Co-Invest I, L.P., US$'],
  ])('knows whose they are with a unit in the headings: %s and %s', async (whole, ours) => {
    const { figures, checks, notes } = await told((p) => {
      p.text('Example Growth Partners III, L.P.');
      p.text('Capital Call and Distribution Notice');
      p.text('Investor: Sample Beach Co-Invest I, L.P.');
      p.stops([left(72), right(400), right(540)]);
      p.row('', whole, ours);
      p.row('Investments', '34,000,000', '850,000');
      p.row('Management fees', '6,000,000', '150,000');
      p.row('Capital call', '40,000,000', '1,000,000');
      p.row('Less: distribution of proceeds', '(12,000,000)', '(300,000)');
      p.row('Net amount due', '28,000,000', '700,000');
    });
    expect(figures).toEqual([
      'amount = 1000000 USD, p1 "Capital call 40,000,000 1,000,000"',
      'investments = 850000 USD, p1 "Investments 34,000,000 850,000"',
      'management_fees = 150000 USD, p1 "Management fees 6,000,000 150,000"',
    ]);
    expect(checks).toEqual([
      'yes The two halves and the net amount: 1,000,000 of call - 300,000 of distribution = 700,000, as the net amount says.',
      'yes Parts of the call: 850,000 for investments + 150,000 for management fees = 1,000,000, as the amount says.',
    ]);
    expect(notes).toEqual([
      'This notice sets a distribution of 300,000 off against the call. The amount here is the call alone: read the paper as a distribution notice too, to record the other half.',
    ]);
  });

  it.each([
    ['Per unit (USD)', 'Total (USD)'],
    ['Per share', 'Amount'],
    ['Amount per LP interest', 'Your amount'],
    ['$ per unit', 'Your share'],
  ])('takes no figure from a column of rates: %s beside %s', async (rate, ours) => {
    const { figures, checks } = await told((p) => {
      head(p, 'Distribution Notice');
      p.stops(TWO);
      p.row('', rate, ours);
      p.row('Return of capital', '0.30', '1,500,000');
      p.row('Realized gain', '0.12', '600,000');
      p.row('Total distribution', '0.42', '2,100,000');
    });
    expect(figures).toEqual([
      'amount = 2100000 USD, p1 "Total distribution 0.42 2,100,000"',
      'return_of_capital = 1500000 USD, p1 "Return of capital 0.30 1,500,000"',
      'realized_gain = 600000 USD, p1 "Realized gain 0.12 600,000"',
    ]);
    expect(checks).toEqual([
      'yes Parts of the payment: 1,500,000 of capital returned + 600,000 of gain = 2,100,000, as the amount says.',
    ]);
  });

  it('goes by headings set left in their cells, over figures set right', async () => {
    const { figures, notes } = await told((p) => {
      head(p, 'Drawdown Notice');
      p.stops([left(72), right(376), right(526)]);
      p.rowAt([left(72), left(236), left(386)], ['$', 'Fund', 'Investor']);
      p.row('Investments', '58,000,000', '1,160,000');
      p.row('Management fees', '4,500,000', '90,000');
      p.row('Total drawdown', '62,500,000', '1,250,000');
      p.row('Commitment', '1,200,000,000', '24,000,000');
      p.row('Undrawn commitment after', '426,500,000', '8,530,000');
      p.row('this drawdown', '', '');
      p.text('Bank details');
      p.text(`Account name: ${PAY_TO.beneficiary}`);
      p.text(`Sort code: 00-00-13 Account number: ${PAY_TO.account}`);
      p.text('Reference: Drawdown 11, Sample Beach Co-Invest I, L.P., $1,250,000');
    });
    expect(figures).toEqual([
      'amount = 1250000 USD, p1 "Total drawdown 62,500,000 1,250,000"',
      'investments = 1160000 USD, p1 "Investments 58,000,000 1,160,000"',
      'management_fees = 90000 USD, p1 "Management fees 4,500,000 90,000"',
      'total_commitment = 24000000 USD, p1 "Commitment 1,200,000,000 24,000,000"',
      'remaining_commitment = 8530000 USD, p1 "Undrawn commitment after 426,500,000 8,530,000"',
    ]);
    expect(notes).toEqual([
      'The paper says where to pay. Those lines are left out here: check them with the manager by phone before any money moves.',
    ]);
  });

  it('takes "Aggregate" beside a column in our own name for all partners', async () => {
    const { names, figures } = await told((p) => {
      head(p, 'Capital Call Notice');
      p.stops(TWO);
      p.row('', '', 'Sample Beach');
      p.row('', 'Aggregate', 'Co-Invest I, L.P.');
      p.row('Investments', '9,000,000', '225,000');
      p.row('Management fees', '1,000,000', '25,000');
      p.row('Total capital call', '10,000,000', '250,000');
      p.skip(12);
      p.row('Commitment', '200,000,000', '5,000,000');
      p.row('Capital called including this notice', '80,000,000', '2,000,000');
      p.row('Remaining commitment after this notice', '120,000,000', '3,000,000');
    });
    expect(names).toEqual([
      'fund = Example Growth Partners III, L.P., p1 "Fund: Example Growth Partners III, L.P."',
      'investor = Sample Beach Co-Invest I, L.P., p1 "Investor: Sample Beach Co-Invest I, L.P."',
    ]);
    expect(figures).toEqual([
      'amount = 250000 USD, p1 "Total capital call 10,000,000 250,000"',
      'investments = 225000 USD, p1 "Investments 9,000,000 225,000"',
      'management_fees = 25000 USD, p1 "Management fees 1,000,000 25,000"',
      'total_commitment = 5000000 USD, p1 "Commitment 200,000,000 5,000,000"',
      'cumulative_called = 2000000 USD, p1 "Capital called including this notice 80,000,000 2,000,000"',
      'remaining_commitment = 3000000 USD, p1 "Remaining commitment after this notice 120,000,000 3,000,000"',
    ]);
  });

  it('lays a name that hangs over the column beside it on its own column', async () => {
    const { figures } = await told((p) => {
      head(p, 'Capital Call Notice');
      const wide = { size: 11 };
      const stops = [left(72), right(440), right(540)];
      p.rowAt(stops, ['', '', 'Sample Beach Co-Invest'], wide);
      p.rowAt(stops, ['', 'Aggregate', 'I, L.P.'], wide);
      p.rowAt(stops, ['Capital for investments', '13,661,450', '546,458'], wide);
      p.rowAt(stops, ['Total amount due', '13,661,450', '546,458'], wide);
      p.rowAt(stops, ['Total commitment', '300,000,000', '12,000,000'], wide);
    });
    expect(figures).toEqual([
      'amount = 546458 USD, p1 "Total amount due 13,661,450 546,458"',
      'investments = 546458 USD, p1 "Capital for investments 13,661,450 546,458"',
      'total_commitment = 12000000 USD, p1 "Total commitment 300,000,000 12,000,000"',
    ]);
  });

  it('takes the amount in a column of the whole for no balance', async () => {
    const { figures } = await told((p) => {
      head(p, 'Capital Call Notice');
      p.stops(TWO);
      p.row('', 'Aggregate', 'Your share');
      p.row('Investments', '9,000,000', '225,000');
      p.row('Management fees', '1,000,000', '25,000');
      p.row('Total capital call', '10,000,000', '250,000');
    });
    expect(figures).toEqual([
      'amount = 250000 USD, p1 "Total capital call 10,000,000 250,000"',
      'investments = 225000 USD, p1 "Investments 9,000,000 225,000"',
      'management_fees = 25000 USD, p1 "Management fees 1,000,000 25,000"',
    ]);
  });

  it('does not take a name over a column for the field "Fund"', async () => {
    const { names, figures } = await told((p) => {
      p.text('March 2, 2026');
      p.text('Example Pier Holdings LLC');
      p.text('Re: Example Growth Partners III, L.P. (the "Partnership"), Notice of Capital Call');
      p.text('The amount due from you is $250,000. Payment is due on or before March 13, 2026.');
      p.skip(8);
      p.stops(TWO);
      p.row('', '', 'Example Pier');
      p.row('', 'Fund', 'Holdings LLC');
      p.row('Investments', '$9,000,000', '$225,000');
      p.row('Operating expenses', '1,000,000', '25,000');
      p.row('Total capital called', '$10,000,000', '$250,000');
    });
    expect(names).toEqual([
      'fund = Example Growth Partners III, L.P., p1 "Example Growth Partners III, L.P."',
      'investor = Example Pier Holdings LLC, p1 "Example Pier Holdings LLC"',
    ]);
    expect(only(figures, 'amount', 'investments', 'partnership_expenses')).toEqual([
      'amount = 250000 USD, p1 "Total capital called $10,000,000 $250,000"',
      'investments = 225000 USD, p1 "Investments $9,000,000 $225,000"',
      'partnership_expenses = 25000 USD, p1 "Operating expenses 1,000,000 25,000"',
    ]);
  });
});

describe('an amount that does not say whose it is, on a paper that gives our share', () => {
  const slip = async (title: string, rows: readonly (readonly string[])[]): Promise<Told> =>
    told((p) => {
      head(p, title);
      p.stops([left(72), right(420)]);
      for (const row of rows) p.row(...row);
    });
  const NOT_NAMED = 'Its line does not say what it is: it is our share of';

  it.each([
    ['our percentage', [['Ownership percentage', '4.00%']]],
    [
      'the commitments',
      [
        ['Total commitments', '$500,000,000'],
        ['Your commitment', '$20,000,000'],
      ],
    ],
  ])('takes the line that is exactly our part by %s, whatever it is called', async (_by, rows) => {
    const call = await slip('Capital Call Notice', [
      ...rows,
      ['Capital call amount', '$10,000,000'],
      ['Cash needed', '$400,000'],
    ]);
    expect(only(call.figures, 'amount')).toEqual([
      `amount ?= 400000 USD, p1 "Cash needed $400,000". ${NOT_NAMED} "Capital call amount $10,000,000".`,
    ]);
    const payment = await slip('Distribution Notice', [
      ...rows,
      ['Total distribution', '$10,000,000'],
      ['Cash on its way', '$400,000'],
    ]);
    expect(only(payment.figures, 'amount')).toEqual([
      `amount ?= 400000 USD, p1 "Cash on its way $400,000". ${NOT_NAMED} "Total distribution $10,000,000".`,
    ]);
  });

  it('does not go by a percentage that is printed too roughly to tell', async () => {
    const { figures } = await slip('Capital Call Notice', [
      ['Ownership percentage', '4%'],
      ['Capital call amount', '$10,000,000'],
      ['Cash needed', '$385,000'],
    ]);
    expect(only(figures, 'amount')).toEqual([
      'amount = 10000000 USD, p1 "Capital call amount $10,000,000"',
    ]);
  });

  it('is not sure where another line is in our own name and says nothing it knows', async () => {
    const { figures } = await slip('Capital Call Notice', [
      ['Capital call amount', '$10,000,000'],
      ['Your cash requirement', '$400,000'],
    ]);
    expect(only(figures, 'amount')).toEqual([
      'amount ?= 10000000 USD, p1 "Capital call amount $10,000,000". Another line is our own, "Your cash requirement $400,000": it may be the amount of all investors.',
    ]);
    // What is left after it is another question.
    const left = await slip('Capital Call Notice', [
      ['Capital call amount', '$10,000,000'],
      ['Your remaining balance', '$400,000'],
    ]);
    expect(only(left.figures, 'amount')).toEqual([
      'amount = 10000000 USD, p1 "Capital call amount $10,000,000"',
    ]);
  });

  it('is not sure of a total that no parts explain', async () => {
    const share = ['Your percentage', '4.00%'];
    const why =
      'It is a total, and the paper gives our share, "Your percentage 4.00%": it may be the amount of all investors.';
    const alone = await slip('Capital Call Notice', [['Total capital call', '$10,000,000'], share]);
    expect(only(alone.figures, 'amount')).toEqual([
      `amount ?= 10000000 USD, p1 "Total capital call $10,000,000". ${why}`,
    ]);
    const paid = await slip('Distribution Notice', [['Total distribution', '$10,000,000'], share]);
    expect(only(paid.figures, 'amount')).toEqual([
      `amount ?= 10000000 USD, p1 "Total distribution $10,000,000". ${why}`,
    ]);
    const parts = await slip('Capital Call Notice', [
      share,
      ['Investments', '$300,000'],
      ['Management fees', '$100,000'],
      ['Total capital call', '$400,000'],
    ]);
    expect(only(parts.figures, 'amount')).toEqual([
      'amount = 400000 USD, p1 "Total capital call $400,000"',
    ]);
    const due = await slip('Capital Call Notice', [share, ['Total amount due', '$400,000']]);
    expect(only(due.figures, 'amount')).toEqual([
      'amount = 400000 USD, p1 "Total amount due $400,000"',
    ]);
  });

  it('knows our commitment from the one of all investors in one column', async () => {
    const { figures } = await slip('Capital Call Notice', [
      ['Total commitments', '$500,000,000'],
      ['Your commitment', '$20,000,000'],
      ['Amount due', '$400,000'],
    ]);
    expect(only(figures, 'total_commitment')).toEqual([
      'total_commitment = 20000000 USD, p1 "Your commitment $20,000,000"',
    ]);
  });
});

describe('the commitment set out under a call', () => {
  it('does not turn the parts for a call that is taken off the commitment', async () => {
    const { figures, checks } = await told((p) => {
      head(p, 'Capital Call Notice');
      p.row('Management fee', '$75,145');
      p.row('Total drawdown', '$75,145');
      p.skip(12);
      p.text('Your commitment');
      p.row('Remaining commitment before this call', '9,089,102');
      p.row('Amount of this call', '75,145-');
      p.row('Remaining commitment after this call', '9,013,957');
    });
    expect(figures).toEqual([
      'amount = 75145 USD, p1 "Total drawdown $75,145"',
      'management_fees = 75145 USD, p1 "Management fee $75,145"',
      'remaining_commitment = 9013957 USD, p1 "Remaining commitment after this call 9,013,957"',
    ]);
    expect(checks).toEqual([
      'yes Commitment before and after this call: 9,089,102 before this call - 75,145 called = 9,013,957, as the paper says.',
    ]);
  });

  it('takes "Before this call" and "After this call" for times and for nobody\u2019s name', async () => {
    const { names, figures, checks } = await told((p) => {
      p.text('Fund: Example Growth Partners III, L.P.');
      p.text('Capital Call Notice');
      p.text('Name of investor: Sample Beach Co-Invest I, L.P.');
      p.text('Amounts in USD', { leading: 26 });
      p.row('Investments', '29,927');
      p.row('Total amount due', '29,927');
      p.skip(12);
      p.text('Commitment information');
      p.stops([left(72), right(320), right(430), right(540)]);
      p.row('', 'Before this call', 'This call', 'After this call');
      p.row('Original commitment', '6,000,000', '', '6,000,000');
      p.row('Cumulative contributions', '883,343', '29,927', '913,270');
      p.row('Uncalled commitment', '5,116,657', '(29,927)', '5,086,730');
    });
    expect(names).toEqual([
      'fund = Example Growth Partners III, L.P., p1 "Fund: Example Growth Partners III, L.P."',
      'investor = Sample Beach Co-Invest I, L.P., p1 "Name of investor: Sample Beach Co-Invest I, L.P."',
    ]);
    expect(figures).toEqual([
      'amount = 29927 USD, p1 "Total amount due 29,927"',
      'investments = 29927 USD, p1 "Investments 29,927"',
      'total_commitment = 6000000 USD, p1 "Original commitment 6,000,000"',
      'cumulative_called = 913270 USD, p1 "Cumulative contributions 883,343 29,927 913,270"',
      'remaining_commitment = 5086730 USD, p1 "Uncalled commitment 5,116,657 (29,927) 5,086,730"',
    ]);
    expect(checks).toEqual([
      'yes Commitment before and after this call: 5,116,657 before this call - 29,927 called = 5,086,730, as the paper says.',
      'yes Called before and after this call: 883,343 before this call + 29,927 called = 913,270, as the paper says.',
      'yes Commitment less contributions: 6,000,000 committed - 913,270 paid in = 5,086,730, as the unfunded commitment says.',
    ]);
  });

  it('parts two tables whose last columns stand in one line, by the times over the second', async () => {
    const { figures } = await told((p) => {
      head(p, 'Capital Call Notice');
      p.stops([left(72), right(540)]);
      p.row('', 'Amount');
      p.row('Management fee', '26,892');
      p.row('Partnership expenses', '3,035');
      p.row('Total amount due', '29,927');
      p.skip(12);
      p.text('Commitment information');
      p.stops([left(72), right(320), right(430), right(540)]);
      p.row('', 'Before this call', 'This call', 'After this call');
      p.row('Original commitment', '6,000,000', '', '6,000,000');
      p.row('Funded commitment', '883,343', '29,927', '913,270');
      p.row('Uncalled commitment', '5,116,657', '(29,927)', '5,086,730');
    });
    expect(only(figures, 'amount', 'cumulative_called', 'remaining_commitment')).toEqual([
      'amount = 29927 USD, p1 "Total amount due 29,927"',
      'cumulative_called = 913270 USD, p1 "Funded commitment 883,343 29,927 913,270"',
      'remaining_commitment = 5086730 USD, p1 "Uncalled commitment 5,116,657 (29,927) 5,086,730"',
    ]);
  });
});

describe('this notice in a column beside those before it', () => {
  const roll = async (...headings: string[]): Promise<Told> =>
    told((p) => {
      head(p, 'Capital Call Notice');
      p.stops([left(72), right(320), right(430), right(540)]);
      p.row('', ...headings);
      p.row('Investments', '13,000,000', '850,000', '13,850,000');
      p.row('Management fees', '1,500,000', '150,000', '1,650,000');
      p.row('Total called', '14,500,000', '1,000,000', '15,500,000');
      p.row('Unfunded commitment', '10,500,000', '(1,000,000)', '9,500,000');
    });

  it.each([
    ['Before this call', 'This call', 'After this call'],
    ['Prior to this notice', 'Current notice', 'Cumulative'],
    ['Previously called', 'This call', 'Total'],
    ['Prior calls', 'Current call', 'To date'],
  ])('takes what is called now from its own column: %s, %s, %s', async (...headings) => {
    const { figures, checks } = await roll(...headings);
    expect(figures).toEqual([
      'amount = 1000000 USD, p1 "Total called 14,500,000 1,000,000"',
      'investments = 850000 USD, p1 "Investments 13,000,000 850,000"',
      'management_fees = 150000 USD, p1 "Management fees 1,500,000 150,000"',
      'cumulative_called = 15500000 USD, p1 "Total called 14,500,000 1,000,000 15,500,000"',
      'remaining_commitment = 9500000 USD, p1 "Unfunded commitment 10,500,000 (1,000,000) 9,500,000"',
    ]);
    expect(checks).toEqual([
      'yes Parts of the call: 850,000 for investments + 150,000 for management fees = 1,000,000, as the amount says.',
      'yes Commitment before and after this call: 10,500,000 before this call - 1,000,000 called = 9,500,000, as the paper says.',
      'yes Called before and after this call: 14,500,000 before this call + 1,000,000 called = 15,500,000, as the paper says.',
    ]);
  });

  it('takes what a payment gives back to the commitment for no balance', async () => {
    const { figures, checks } = await told((p) => {
      head(p, 'Distribution Notice');
      p.stops([left(72), right(320), right(430), right(540)]);
      p.row('', 'Prior distributions', 'This distribution', 'Total');
      p.row('Return of capital', '4,000,000', '2,000,000', '6,000,000');
      p.row('Realized gain', '1,300,000', '1,000,000', '2,300,000');
      p.row('Total', '5,300,000', '3,000,000', '8,300,000');
      p.row('Unfunded commitment', '9,500,000', '2,000,000', '11,500,000');
    });
    expect(figures).toEqual([
      'amount = 3000000 USD, p1 "Total 5,300,000 3,000,000"',
      'return_of_capital = 2000000 USD, p1 "Return of capital 4,000,000 2,000,000"',
      'realized_gain = 1000000 USD, p1 "Realized gain 1,300,000 1,000,000"',
      'cumulative_distributed = 8300000 USD, p1 "Total 5,300,000 3,000,000 8,300,000"',
      'remaining_commitment = 11500000 USD, p1 "Unfunded commitment 9,500,000 2,000,000 11,500,000"',
      'recallable = 2000000 USD, p1 "Unfunded commitment 9,500,000 2,000,000"',
    ]);
    expect(checks).toEqual([
      'yes Parts of the payment: 2,000,000 of capital returned + 1,000,000 of gain = 3,000,000, as the amount says.',
      'yes Commitment before and after this payment: 9,500,000 before this payment + 2,000,000 given back = 11,500,000, as the paper says.',
      'yes Distributed before and after this payment: 5,300,000 before this payment + 3,000,000 paid = 8,300,000, as the paper says.',
    ]);
  });

  it('gives our own part of each where the whole fund stands beside it', async () => {
    const { figures } = await told((p) => {
      head(p, 'Capital Call Notice');
      p.stops([left(72), right(310), right(390), right(470), right(550)]);
      p.row('', 'Fund', 'Fund', 'Investor', 'Investor');
      p.row('', 'This call', 'To date', 'This call', 'To date');
      p.row('Investments', '34,000,000', '554,000,000', '850,000', '13,850,000');
      p.row('Total called', '40,000,000', '620,000,000', '1,000,000', '15,500,000');
      p.row('Unfunded commitment', '', '380,000,000', '', '9,500,000');
    });
    expect(only(figures, 'amount', 'investments', 'remaining_commitment')).toEqual([
      'amount = 1000000 USD, p1 "Total called 40,000,000 620,000,000 1,000,000"',
      'investments = 850000 USD, p1 "Investments 34,000,000 554,000,000 850,000"',
      'remaining_commitment ?= 9500000 USD, p1 "Unfunded commitment 380,000,000 9,500,000". The paper does not say whether this call is in it.',
    ]);
  });
});

describe('what was called before, now and in all, one under the other', () => {
  const column = async (
    title: string,
    ...rows: readonly (readonly [string, string])[]
  ): Promise<Told> =>
    told((p) => {
      head(p, title);
      for (const row of rows) p.row(...row);
    });

  it.each([
    ['Previously called', 'This call', 'Total called', 'Remaining'],
    ['Already called', 'Called with this notice', 'Called so far', 'Left to call'],
    ['Called before this notice', 'Called now', 'Called in total', 'Remaining balance'],
    ['Previous contributions', 'Current call', 'Contributions', 'Balance to be called'],
  ])('knows each by the sums: %s, %s, %s, %s', async (before, now, all, left) => {
    const { figures } = await column(
      'Capital Call Notice',
      ['Commitment', '25,000,000'],
      [before, '14,500,000'],
      [now, '1,000,000'],
      [all, '15,500,000'],
      [left, '9,500,000'],
    );
    expect(figures).toEqual([
      `amount = 1000000 USD, p1 "${now} 1,000,000"`,
      'total_commitment = 25000000 USD, p1 "Commitment 25,000,000"',
      `cumulative_called = 15500000 USD, p1 "${all} 15,500,000"`,
      `remaining_commitment = 9500000 USD, p1 "${left} 9,500,000"`,
    ]);
  });

  it('knows what was paid out in all by the sum', async () => {
    const { figures } = await column(
      'Distribution Notice',
      ['Previous distributions', '5,300,000'],
      ['This distribution', '3,000,000'],
      ['Total distributed', '8,300,000'],
    );
    expect(figures).toEqual([
      'amount = 3000000 USD, p1 "This distribution 3,000,000"',
      'cumulative_distributed = 8300000 USD, p1 "Total distributed 8,300,000"',
    ]);
  });

  it('takes "Total called" for the amount where the parts over it come to it', async () => {
    const { figures, checks } = await column(
      'Capital Call Notice',
      ['Investments', '850,000'],
      ['Management fees', '150,000'],
      ['Total called', '1,000,000'],
    );
    expect(figures).toEqual([
      'amount = 1000000 USD, p1 "Total called 1,000,000"',
      'investments = 850000 USD, p1 "Investments 850,000"',
      'management_fees = 150000 USD, p1 "Management fees 150,000"',
    ]);
    expect(checks).toEqual([
      'yes Parts of the call: 850,000 for investments + 150,000 for management fees = 1,000,000, as the amount says.',
    ]);
  });

  it('says that "Total called" alone may be this call or all of them', async () => {
    const { figures } = await column('Capital Call Notice', ['Total called', '1,000,000']);
    expect(figures).toEqual([
      'amount: none, p1 "Total called 1,000,000". The paper does not say whether this is called now or was called so far.',
    ]);
  });

  it('does not take what was contributed in all for the amount', async () => {
    const { figures } = await column(
      'Capital Call Notice',
      ['Total amount due', '1,000,000'],
      ['Commitment', '25,000,000'],
      ['Contributions', '15,500,000'],
      ['Unfunded commitment', '9,500,000'],
    );
    const open = 'The paper does not say whether this call is in it.';
    expect(figures).toEqual([
      'amount = 1000000 USD, p1 "Total amount due 1,000,000"',
      'total_commitment = 25000000 USD, p1 "Commitment 25,000,000"',
      `cumulative_called ?= 15500000 USD, p1 "Contributions 15,500,000". ${open}`,
      `remaining_commitment ?= 9500000 USD, p1 "Unfunded commitment 9,500,000". ${open}`,
    ]);
  });
});

describe('what the lines of a notice are for', () => {
  const slip = async (
    title: string,
    ...rows: readonly (readonly [string, string])[]
  ): Promise<Told> =>
    told((p) => {
      head(p, title);
      for (const row of rows) p.row(...row);
    });

  it('is not sure of a line without a known name where the amount has a rival', async () => {
    const { figures } = await told((p) => {
      head(p, 'Capital Call Notice');
      p.stops(TWO);
      p.row('', 'Class A', 'Class B');
      p.row('Investments', '100,000', '200,000');
      p.row('Structuring charge', '10,000', '20,000');
      p.row('Total capital call', '110,000', '220,000');
    });
    const TWO_AMOUNTS = 'Two columns have an amount of their own, and nothing says which is ours.';
    expect(figures).toEqual([
      'amount ?= 110000 USD, p1 "Total capital call 110,000". The paper also has "Total capital call 110,000 220,000".',
      `investments ?= 100000 USD, p1 "Investments 100,000". ${TWO_AMOUNTS}`,
      `other ?= 10000 USD, p1 "Structuring charge 10,000". ${TWO_AMOUNTS}`,
    ]);
  });

  it.each([
    ['Capital returned', 'return_of_capital'],
    ['Realized gain on investments', 'realized_gain'],
    ['Capital gains on investments', 'realized_gain'],
    ['Other distributions', 'other'],
    ['Other proceeds', 'other'],
  ])('takes "%s" for its part of a payment', async (words, key) => {
    const { figures, checks } = await slip(
      'Distribution Notice',
      ['Interest income', '50,000'],
      [words, '500,000'],
      ['Total distribution', '550,000'],
    );
    expect(only(figures, key, 'amount')).toEqual([
      'amount = 550000 USD, p1 "Total distribution 550,000"',
      `${key} = 500000 USD, p1 "${words} 500,000"`,
    ]);
    expect(checks).toHaveLength(1);
  });

  it.each([
    ['Acquisition of Trial Cedar Holdings', 'company = Trial Cedar Holdings'],
    ['Purchase of Trial Cedar Holdings, Inc.', 'company = Trial Cedar Holdings, Inc.'],
    ['Acquisition of Portfolio Companies', null],
    ['Acquisition of Investments', null],
    ['Purchase of Portfolio Investments', null],
  ])('knows the company a call is for from "%s"', async (words, expected) => {
    const { names, figures } = await slip(
      'Capital Call Notice',
      [words, '500,000'],
      ['Management fees', '50,000'],
      ['Total capital call', '550,000'],
    );
    const company = names.find((name) => name.startsWith('company')) ?? null;
    expect(company?.split(', p1')[0] ?? null).toBe(expected);
    expect(only(figures, 'investments')).toEqual([
      `investments = 500000 USD, p1 "${words} 500,000"`,
    ]);
  });

  it.each([
    [
      'Your share of this call is $250,000, for an investment in Trial Cedar Holdings, Inc. It is',
      'due on July 7, 2026.',
    ],
    [
      'Your share is $250,000, of which $200,000 is for an investment in Trial Cedar Holdings,',
      'Inc., $42,000 is for management fees and $8,000 for expenses.',
    ],
  ])('names a company of a sentence with the whole of its form: "%s"', async (...lines) => {
    const { names } = await told((p) => {
      p.text('Example Growth Partners III, L.P.');
      p.text('Capital Call Notice');
      for (const line of lines) p.text(line);
    });
    expect(names.filter((name) => name.startsWith('company'))).toEqual([
      'company ?= Trial Cedar Holdings, Inc., p1 "investment in Trial Cedar Holdings, Inc.". A sentence names it, and no label says what it is.',
    ]);
  });
});

import { describe, expect, it } from 'vitest';
import { labelReader, mannerOf, readLines } from './lines.js';
import { paperOfPdf } from './paper.js';
import { dueInProse, proseFacts } from './prose.js';
import { page, pdfOf } from './test/papers.js';
import { CALL_WORDS, PAYMENT_WORDS } from './vocabulary.js';

/** A letter of some lines, and what its sentences say. */
async function letter(
  payment: boolean,
  ...lines: string[]
): Promise<{ says: string[]; due: string[] }> {
  const paper = paperOfPdf(
    await pdfOf(
      page((p) => {
        for (const line of lines) p.text(line);
      }),
    ),
  );
  const manner = mannerOf(paper);
  const label = labelReader(payment ? PAYMENT_WORDS : CALL_WORDS, manner.order);
  const read = readLines(paper, manner, label);
  return {
    says: proseFacts(read, manner, { label, payment }).map(
      ({ name, value, scale, scope, span, label: { call }, found }) =>
        [
          name.concept,
          value,
          scale === 'ones' ? '' : scale,
          scope ?? '?',
          span ?? '',
          call ?? '',
          `"${found.quote}"`,
        ]
          .filter((part) => part !== '')
          .join(' '),
    ),
    due: dueInProse(read, manner).map(({ date, found }) => `${date.iso} "${found.quote}"`),
  };
}

describe('what a letter says in sentences', () => {
  it('reads the industry cover letter of a call', async () => {
    const { says } = await letter(
      false,
      'Your portion of the call is $1,750,000. After this notice, you will have contributed 40% of your commitment',
      'of $50,000,000, and your unfunded commitment will be $30,000,000. You have received $10,000,000 in distributions,',
      'of which $5,000,000 is considered Recallable Capital per Section 3.3 of the LPA.',
    );
    expect(says).toEqual([
      'amount 1750000 ours "Your portion of the call is $1,750,000"',
      'commitment 50000000 ours "of your commitment of $50,000,000"',
      'unfunded 30000000 ours after "and your unfunded commitment will be $30,000,000"',
      'distributions 10000000 ours to_date "You have received $10,000,000"',
      'recallable 5000000 ours to_date "in distributions, of which $5,000,000 is considered Recallable"',
    ]);
  });

  it('knows a share of the commitments from the commitment', async () => {
    const all = await letter(
      false,
      'The General Partner is calling 6.25% of commitments, or $50,000,000 in total, to fund a new investment.',
      'The General Partner is calling 5.0% of your commitment, or $1,250,000, for the same investment.',
      'Your pro rata share is 2.5%, or $1,250,000.',
    );
    expect(all.says).toEqual([
      'amount 50000000 fund "The General Partner is calling 6.25% of commitments, or $50,000,000"',
      'amount 1250000 ours "The General Partner is calling 5.0% of your commitment, or $1,250,000"',
      'amount 1250000 ours "Your pro rata share is 2.5%, or $1,250,000"',
    ]);
  });

  it('reads a letter in the manner of a law firm', async () => {
    const { says, due } = await letter(
      false,
      'Example Growth Partners III, L.P. (the "Fund") is hereby calling capital from you in the amount of $1,250,000 (the',
      '"Capital Contribution"), which represents 5% of your unfunded Capital Commitment. Total Commitments are $500,000,000 and',
      'your Commitment is $25,000,000. The Capital Contribution is due on or before July 15, 2026. Your unpaid Capital',
      'Commitment before the Capital Contribution referred to above is paid is $14,000,000 and after the Capital Contribution',
      'referred to above is paid will be $12,750,000. The amounts that have been distributed to you and are subject to recall are',
      '$400,000.',
    );
    expect(says.map((one) => one.split(' "')[0])).toEqual([
      'amount 1250000 ours',
      'commitment 500000000 fund',
      'commitment 25000000 ours',
      'unfunded 14000000 ours before',
      'unfunded 12750000 ours after',
      'recallable 400000 ours to_date',
    ]);
    expect(due).toEqual([
      '2026-07-15 "The Capital Contribution is due on or before July 15, 2026"',
    ]);
  });

  it('never takes what the whole fund calls for ours, and reads the parts of a call', async () => {
    const { says } = await letter(
      false,
      'The Fund is calling $75,000,000 from its partners to complete its investment in Trial Cedar Holdings and to pay fees.',
      'Your share of the drawdown is $1,750,000, of which $1,500,000 is for investments, $200,000 for management fees and',
      '$50,000 for partnership expenses.',
    );
    expect(says).toEqual([
      'amount 75000000 fund "The Fund is calling $75,000,000"',
      'amount 1750000 ours "Your share of the drawdown is $1,750,000"',
      'investments 1500000 ours "of which $1,500,000 is for investments"',
      'management_fees 200000 ours "$200,000 for management fees"',
      'partnership_expenses 50000 ours "and $50,000 for partnership expenses"',
    ]);
  });

  it('knows whose an amount is by the words behind it', async () => {
    const call = await letter(
      false,
      'The General Partner hereby calls $400,000 of your commitment.',
      'The Fund is drawing down $400,000 (4.00% of your commitment) for a new investment.',
      'The Partnership is calling $400,000, representing 4.00% of your commitment.',
      'We are calling $10,000,000 in the aggregate from all Limited Partners.',
      'We hereby call $10,000,000, of which your share is $400,000.',
    );
    expect(call.says).toEqual([
      'amount 400000 ours "The General Partner hereby calls $400,000 of your commitment"',
      'amount 400000 ours "The Fund is drawing down $400,000 (4.00% of your commitment"',
      'amount 400000 ours "The Partnership is calling $400,000, representing 4.00% of your commitment"',
      'amount 10000000 fund "We are calling $10,000,000 in the aggregate from all Limited Partners"',
      'amount 10000000 ? "We hereby call $10,000,000"',
      'amount 400000 ours "of which your share is $400,000"',
    ]);
    const payment = await letter(
      true,
      'The Partnership will distribute $400,000 to you on July 15, 2026.',
      'The Partnership will distribute $10,000,000 to you and the other partners.',
    );
    expect(payment.says).toEqual([
      'amount 400000 ours "The Partnership will distribute $400,000 to you"',
      'amount 10000000 fund "The Partnership will distribute $10,000,000"',
    ]);
  });

  it('reads a letter about a distribution', async () => {
    const { says, due } = await letter(
      true,
      'We are pleased to inform you that the Partnership will distribute $40.0 million of proceeds from the sale of Sample Oak',
      'Group. Your share of this distribution is $800,000, of which $500,000 is a return of capital and $300,000 is realized gain.',
      'Funds will be wired on or about Tuesday, August 4, 2026. After this distribution, your cumulative distributions will be',
      '$6,300,000 and your remaining commitment will be $4,000,000.',
    );
    expect(says.map((one) => one.split(' "')[0])).toEqual([
      'amount 40.0 millions fund',
      'amount 800000 ours',
      'return_of_capital 500000 ours',
      'realized_gain 300000 ours',
      'distributions 6300000 ours to_date after',
      'unfunded 4000000 ours after',
    ]);
    expect(due).toEqual(['2026-08-04 "Funds will be wired on or about Tuesday, August 4, 2026"']);
  });

  it('knows a day that is only expected', async () => {
    const { due } = await letter(
      true,
      'We expect to pay the distribution on or around July 15, 2026.',
    );
    expect(due.map((one) => one.slice(0, 10))).toEqual(['2026-07-15']);
  });

  it('takes no other day for the day money is due', async () => {
    const { due } = await letter(
      false,
      'Pursuant to the Limited Partnership Agreement dated March 1, 2021, please wire your share so that it is received by',
      '5:00 p.m. Eastern time on Wednesday, July 15, 2026. This notice speaks of the account as of June 30, 2026.',
    );
    expect(due.map((one) => one.slice(0, 10))).toEqual(['2026-07-15']);
  });

  it('reads what is neither for investments nor for fees, and a day broken over two lines', async () => {
    const { says, due } = await letter(
      false,
      'Your share of this capital call is $1,750,000, of which $1,500,000 is for investments, $50,000 is for working capital',
      'and $200,000 is for repayment of the credit facility. Payment is due on or before 20',
      'September 2026.',
    );
    expect(says.map((one) => one.split(' "')[0])).toEqual([
      'amount 1750000 ours',
      'investments 1500000 ours',
      'other 50000 ours',
      'other 200000 ours',
    ]);
    expect(due).toEqual(['2026-09-20 "Payment is due on or before 20 September 2026"']);
    // A line that ends on a figure is no row of a table when it says what the others are for.
    const broken = await letter(
      false,
      'Your share of this capital call is $4,034,661.00, of which $3,675,196.00 is for an investment in Example Fern',
      'Clinics, $120,229.00 is for management fees, $29,021.00 is for partnership expenses and $210,215.00',
      'is for repayment of the credit facility. Please remit payment by March 15, 2026.',
    );
    expect(broken.says.map((one) => one.split(' "')[0])).toEqual([
      'amount 4034661.00 ours',
      'investments 3675196.00 ours',
      'management_fees 120229.00 ours',
      'partnership_expenses 29021.00 ours',
      'other 210215.00 ours',
    ]);
    const next = await letter(
      false,
      'Your share of this capital call is $2,797,391.00. Please remit your payment by',
      'March 13, 2026.',
    );
    expect(next.due).toEqual(['2026-03-13 "Please remit your payment by March 13, 2026"']);
  });
});

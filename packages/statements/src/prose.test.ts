import type { PdfDocument } from '@pb/pdf';
import { describe, expect, it } from 'vitest';
import { labelReader, mannerOf, readLines } from './lines.js';
import { paperOfPdf } from './paper.js';
import { dueInProse, proseFacts } from './prose.js';
import { page, pdfOf, wrapped } from './test/papers.js';
import { CALL_WORDS, PAYMENT_WORDS } from './vocabulary.js';

/** A letter of some lines, and what its sentences say. "~" is the hyphen a browser parts a word with. */
async function letter(
  kind: boolean | { payment: boolean; investor: string },
  ...lines: string[]
): Promise<{ says: string[]; due: string[] }> {
  const { payment, investor } =
    typeof kind === 'boolean' ? { payment: kind, investor: null } : kind;
  const pdf = await pdfOf(
    page((p) => {
      for (const line of lines) p.text(line);
    }),
  );
  const paper = paperOfPdf(
    JSON.parse(JSON.stringify(pdf).replaceAll('~', '\u2010')) as PdfDocument,
  );
  const manner = mannerOf(paper);
  const label = labelReader(payment ? PAYMENT_WORDS : CALL_WORDS, manner.order);
  const read = readLines(paper, manner, label);
  return {
    says: proseFacts(read, manner, { label, payment, investor }).map(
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

/** What a text says, without the words it is quoted with. */
const saysOf = async (payment: boolean, text: string, wide = 90): Promise<string[]> =>
  (await letter(payment, ...wrapped(text, wide))).says.map((one) => one.split(' "')[0] ?? '');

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

  it.each([
    // A share is taken of the whole call, and is ours itself.
    [
      'Your share of the capital call of $40,000,000 is $1,000,000.',
      'amount 40000000 fund',
      'amount 1000000 ours',
    ],
    ['Your share of $40,000,000 is $1,000,000.', 'amount 40000000 fund', 'amount 1000000 ours'],
    ['Please remit your pro rata share of $1,000,000 by October 15, 2026.', 'amount 1000000 ours'],
    [
      'Of the $4,000,000 of management fees, your share is $100,000.',
      'management_fees 4000000 ?',
      'management_fees 100000 ours',
    ],
    [
      'The enclosed schedule shows your share, $1,000,000, of the total drawdown of $40,000,000.',
      'amount 1000000 ours',
      'amount 40000000 fund',
    ],
    // Words to the reader do not make an amount ours.
    ['Please be advised that the Fund is calling $40,000,000.', 'amount 40000000 fund'],
    ['We are writing to give you notice of a capital call of $40,000,000.', 'amount 40000000 ?'],
    [
      'As you know, the Fund will buy Trial Cedar Holdings and is calling $40,000,000.',
      'amount 40000000 fund',
    ],
    ['We hereby call $1,000,000 from each Limited Partner.', 'amount 1000000 ?'],
    ['You are asked to note that $40,000,000 is being called.', 'amount 40000000 ?'],
    ['You should be aware that the total call is $40,000,000.', 'amount 40000000 ?'],
    // An amount asked for is the amount, whatever it is for, and never a running total.
    ['Your contribution will be $1,000,000.', 'amount 1000000 ours'],
    [
      'You are asked to contribute $1,000,000 for the acquisition of Trial Cedar Holdings.',
      'amount 1000000 ours',
    ],
    [
      'We draw down 4% of your Commitment, i.e. $1,000,000, for value October 15, 2026.',
      'amount 1000000 ours',
    ],
    [
      'By this notice we call 4.0% of commitments, which in your case comes to $1,000,000.',
      'amount 1000000 ours',
    ],
    // What another notice asked for is none of this one's, and what a change leaves is.
    ['This notice replaces the notice dated October 2, 2026, which called $1,350,000 from you.'],
    [
      'This notice supersedes our notice of October 2, 2026, in which you were asked to pay $1,350,000.',
    ],
    ['Please disregard the notice dated October 2, 2026, under which your share was $1,350,000.'],
    ['In the original notice your share of the call was $1,350,000.'],
    ['The first version of this notice asked you to pay $1,350,000.'],
    [
      'This notice amends the notice dated October 2, 2026. Your share under that notice was $1,350,000.',
    ],
    [
      'The original notice asked you for $1,350,000, and this notice asks you for $1,305,750.',
      'amount 1305750 ours',
    ],
    [
      'This notice replaces the notice dated October 2, 2026 and calls $1,305,750 from you.',
      'amount 1305750 ours',
    ],
    [
      'The original notice is replaced by this notice, which calls $1,305,750 from you.',
      'amount 1305750 ours',
    ],
    ['The amount due from you is reduced from $1,350,000 to $1,305,750.', 'amount 1305750 ours'],
    ['Your share has been corrected from $1,350,000 to $1,305,750.', 'amount 1305750 ours'],
    // Where the commitment stands.
    [
      'After this call $9,500,000 of your commitment will remain unfunded.',
      'unfunded 9500000 ours after',
    ],
    [
      'After this call 38.0% of your commitment, or $9,500,000, remains unfunded.',
      'unfunded 9500000 ours after',
    ],
    [
      'Your remaining commitment will be reduced from $10,500,000 to $9,500,000.',
      'unfunded 10500000 ours before',
      'unfunded 9500000 ours after',
    ],
    [
      'Your unfunded commitment falls to $9,500,000 from $10,500,000.',
      'unfunded 9500000 ours after',
      'unfunded 10500000 ours before',
    ],
    [
      'Your unfunded commitment will be reduced by $1,000,000 to $9,500,000.',
      'unfunded 9500000 ours after',
    ],
    [
      'Following this drawdown $15,500,000 of your $25,000,000 commitment will have been called.',
      'contributions 15500000 ours to_date after',
      'commitment 25000000 ours',
    ],
    [
      'After this call 62.0% of your commitment ($15,500,000) will have been drawn and 38.0% ($9,500,000) will remain.',
      'contributions 15500000 ours to_date after',
      'unfunded 9500000 ours after',
    ],
    ['You have committed $25,000,000 to the Partnership.', 'commitment 25000000 ours'],
    [
      'This brings your total contributions to $15,500,000, leaving $9,500,000 available to be called.',
      'contributions 15500000 ours to_date after',
      'unfunded 9500000 ours after',
    ],
    // What it is made of, by the words behind an amount or by those before it.
    [
      'Your contribution of $1,800,000 comprises an investment in Trial Cedar Holdings ($1,650,000), management fees ($100,000) and expenses ($50,000).',
      'amount 1800000 ours',
      'investments 1650000 ours',
      'management_fees 100000 ours',
      'partnership_expenses 50000 ours',
    ],
    [
      'Your contribution is $1,800,000. Of this amount, $1,650,000 will be used for the purchase of Trial Cedar Holdings and $150,000 will cover management fees.',
      'amount 1800000 ours',
      'investments 1650000 ours',
      'management_fees 150000 ours',
    ],
    [
      'Your contribution is $1,800,000, plus $100,000 of management fees called outside of the commitment.',
      'amount 1800000 ours',
      'management_fees 100000 ours',
    ],
    [
      'Your contribution is $1,000,000. Management fees for the quarter are $4,000,000.',
      'amount 1000000 ours',
      'management_fees 4000000 ?',
    ],
    [
      'Your contribution is $1,280,000. Of your contribution, $1,000,000 will be invested in Trial Aspen Software and $280,000 will be used to pay down the subscription line.',
      'amount 1280000 ours',
      'investments 1000000 ours',
      'other 280000 ours',
    ],
    // Where a share of a sum, a running total and what is left are said in other words.
    ['Your 5.0% share of this comes to $1,000,000.', 'amount 1000000 ours'],
    [
      'A capital call in the amount of $1,000,000 is being made in respect of your interest.',
      'amount 1000000 ours',
    ],
    ['You owe $1,000,000 by October 15, 2026.', 'amount 1000000 ours'],
    [
      'Contributions made by you to date, including this one, amount to $29,280,000. The remaining $10,720,000 may be called until December 31, 2028.',
      'contributions 29280000 ours to_date after',
      'unfunded 10720000 ours',
    ],
    [
      'Your commitment of Twenty-Five Million Dollars ($25,000,000) has been drawn as to $15,500,000 after this call.',
      'commitment 25000000 ours',
      'contributions 15500000 ours to_date after',
    ],
    [
      'Including this call 62% of commitments, or $620,000,000, has been called. Your part of this is $15,500,000, and $9,500,000 of your commitment is still open.',
      'contributions 620000000 fund to_date after',
      'contributions 15500000 ours to_date after',
      'unfunded 9500000 ours',
    ],
    [
      'Called before this notice: $14,500,000. Called now: $1,000,000. Left to be called: $9,500,000.',
      'contributions 14500000 ? to_date before',
      'amount 1000000 ?',
      'unfunded 9500000 ?',
    ],
    // What is none of the notice's.
    [
      'We estimated in our last letter that this call would be about $1,250,000 for you. The final amount is $1,102,500.',
      'amount 1102500 ?',
    ],
    [
      'Your share of the fee, after an offset of $6,250 for transaction fees, is due. Please pay $87,500.',
      'amount 87500 ours',
    ],
    [
      'You are entitled to a refund of $400,000 of contributions made earlier, together with interest of $12,000. We call $1,000,000 from you.',
      'amount 1000000 ours',
    ],
    ['Your contribution is $1,000,000. Please add $25 for wire fees.', 'amount 1000000 ours'],
    [
      'Your contribution is $1,000,000. We expect to call a further $2,000,000 from you in 2027.',
      'amount 1000000 ours',
    ],
    [
      'Your contribution is $1,000,000. Your management fee of $75,000 is waived.',
      'amount 1000000 ours',
    ],
    [
      'Your contribution is $1,000,000. Interest of $328 a day is due on late payments.',
      'amount 1000000 ours',
    ],
    [
      'Your contribution is $1,000,000. The purchase price is $120,000,000 and the last call was $2,000,000.',
      'amount 1000000 ours',
    ],
  ])('reads a call: %s', async (text, ...said) => {
    expect(await saysOf(false, text)).toEqual(said);
  });

  it.each([
    ['Your distribution will be $3,000,000.', 'amount 3000000 ours'],
    [
      'We are pleased to announce a distribution of $180,000,000. Your 1.6667% interest entitles you to $3,000,000.',
      'amount 180000000 ?',
      'amount 3000000 ours',
    ],
    [
      'Your share of the distribution of $10,000,000 is $3,000,000, of which $1,000,000 is recallable.',
      'amount 10000000 fund',
      'amount 3000000 ours',
      'recallable 1000000 ours',
    ],
    [
      'Your share is $3,000,000. $1,000,000 of this distribution is recallable.',
      'amount 3000000 ours',
      'recallable 1000000 ours',
    ],
    [
      'Your share is $3,000,000. Amounts subject to recall now total $1,400,000.',
      'amount 3000000 ours',
      'recallable 1400000 ? to_date',
    ],
    [
      'Your gross distribution is $3,000,000. After $150,000 of withholding tax, $2,850,000 will be wired to your account.',
      'gross 3000000 ours',
      'withheld 150000 ?',
      'amount 2850000 ours',
    ],
    [
      'Your share is $3,000,000: return of capital $2,000,000, realized gain $1,000,000.',
      'amount 3000000 ours',
      'return_of_capital 2000000 ours',
      'realized_gain 1000000 ours',
    ],
    [
      'The distribution consists of a return of capital of $2,000,000 and a realized gain of $1,000,000.',
      'return_of_capital 2000000 ?',
      'realized_gain 1000000 ?',
    ],
    [
      'Your share is $3,000,000. Your remaining investment has a cost of $4,000,000 and a value of $7,000,000.',
      'amount 3000000 ours',
    ],
    [
      'Your share is $3,000,000. Your unfunded commitment rises by $1,000,000 and now stands at $8,500,000.',
      'amount 3000000 ours',
      'unfunded 8500000 ours after',
    ],
    [
      'Your share is $3,000,000. To date you have received $9,300,000.',
      'amount 3000000 ours',
      'distributions 9300000 ours to_date',
    ],
    ['A dividend of $300,000 will be paid to you.', 'amount 300000 ours'],
    // What is paid in the end, after a part of it is held back.
    [
      'Your share of the net proceeds is $2,100,000. We are holding back $100,000 of this for claims of the buyer and will wire $2,000,000 on October 15, 2026.',
      'amount 2100000 ours',
      'amount 2000000 ours',
    ],
    // Money called in the past is none of it, though it stands beside it.
    [
      'Of the $3,000,000 distributed to you with this notice, $500,000 was called from you in July.',
      'amount 3000000 ours',
    ],
    [
      'After this distribution the Partnership will have distributed $400,000,000 to its partners, of which $10,000,000 to you.',
      'distributions 400000000 fund to_date after',
      'distributions 10000000 ours to_date after',
    ],
    [
      'You will receive $500,000. Of this, $310,000 is interest income and $190,000 is a repayment of principal.',
      'amount 500000 ours',
      'income 310000 ours',
      'return_of_capital 190000 ours',
    ],
    [
      'In accordance with the Agreement, $2,000,000 of this distribution is recallable.',
      'recallable 2000000 ?',
    ],
  ])('reads a payment: %s', async (text, ...said) => {
    expect(await saysOf(true, text)).toEqual(said);
  });

  it('reads a letter the same wherever its lines break', async () => {
    const texts = [
      'Your contribution is $1,000,000. Following this drawdown $15,500,000 of your $25,000,000 commitment will have been called.',
      'The General Partner is calling $40,000,000, of which $1,000,000 is your share, for investments ($36,000,000) and fees ($4,000,000).',
      'Your share of the capital call of $40,000,000 is $1,000,000, consisting of $900,000 for investments and $100,000 for management fees.',
    ];
    for (const text of texts) {
      const whole = await saysOf(false, text, 200);
      for (let wide = 40; wide <= 120; wide += 5)
        expect([wide, ...(await saysOf(false, text, wide))]).toEqual([wide, ...whole]);
    }
    // Some printers draw the space at the end of a line as well.
    const spaced = ['Your share of the capital call of $40,000,000 is ', '$1,000,000.'];
    expect((await letter(false, ...spaced)).says).toEqual([
      'amount 40000000 fund "Your share of the capital call of $40,000,000"',
      'amount 1000000 ours "is $1,000,000"',
    ]);
    // The last word of a sentence is no field, though it may be the name of one.
    const lines = ['After it you will have $9,500,000 of your commitment left to', 'fund.'];
    expect((await letter(false, ...lines)).says).toEqual([
      'unfunded 9500000 ours after "After it you will have $9,500,000 of your commitment left to fund"',
    ]);
  });

  it('puts a word together again that the end of a line parts, and quotes it as it is printed', async () => {
    const said = async (...lines: string[]): Promise<string[]> =>
      (await letter(false, ...lines)).says;
    for (const hyphen of ['-', '~']) {
      const printed = hyphen.replace('~', '\u2010');
      const lines = [
        `Of this, $1,000,000 is called from your re${hyphen}`,
        'maining commitment of $10,500,000.',
      ];
      expect(await said(...lines)).toEqual([
        `amount 1000000 ours "Of this, $1,000,000 is called from your re${printed} maining commitment"`,
        `unfunded 10500000 ours "from your re${printed} maining commitment of $10,500,000"`,
      ]);
    }
    // What is written with a hyphen keeps it.
    expect(
      await said(
        'Your contribution is $1,000,000, of which $400,000 is for a follow-',
        'on investment.',
      ),
    ).toEqual([
      'amount 1000000 ours "Your contribution is $1,000,000"',
      'investments 400000 ours "of which $400,000 is for a follow- on investment"',
    ]);
    const investor = 'Sample Beach Co-Invest I, L.P.';
    const named = await letter(
      { payment: false, investor },
      'The Fund is calling $40,000,000. The contribution of Sample Beach Co-',
      'Invest I, L.P. is $1,000,000.',
    );
    expect(named.says).toContain(
      'amount 1000000 ours "The contribution of Sample Beach Co- Invest I, L.P. is $1,000,000"',
    );
  });

  it('does not take the line that names the reader into the sentence under it', async () => {
    const investor = 'Sample Beach Co-Invest I, L.P.';
    for (const lead of [
      'To:',
      'Investor:',
      'Limited Partner:',
      'Re: Example Growth Partners III, L.P.,',
    ]) {
      const { says } = await letter(
        { payment: false, investor },
        `${lead} ${investor}`,
        '$40,000,000 is being called for the purchase of Trial Cedar Holdings by October 15, 2026.',
      );
      expect([lead, ...says]).toEqual([lead, 'amount 40000000 ? "$40,000,000 is being called"']);
    }
  });

  it('takes the name of the investor for "you"', async () => {
    const investor = 'Sample Beach Co-Invest I, L.P.';
    const call = await letter(
      false,
      ...wrapped(
        `The Fund is calling $40,000,000. A contribution of $1,000,000 is required from ${investor}`,
        90,
      ),
    );
    expect(call.says).toEqual([
      'amount 40000000 fund "The Fund is calling $40,000,000"',
      'amount 1000000 ? "A contribution of $1,000,000 is required"',
    ]);
    const named = await letter(
      { payment: false, investor },
      ...wrapped(
        `The Fund is calling $40,000,000. A contribution of $1,000,000 is required from ${investor}`,
        90,
      ),
    );
    expect(named.says).toEqual([
      'amount 40000000 fund "The Fund is calling $40,000,000"',
      `amount 1000000 ours "A contribution of $1,000,000 is required from ${investor}"`,
    ]);
    const behind = await letter(
      { payment: true, investor },
      'The distribution to Sample Beach Co-Invest I is $3,000,000.',
    );
    expect(behind.says).toEqual([
      'amount 3000000 ours "The distribution to Sample Beach Co-Invest I is $3,000,000"',
    ]);
  });
});

describe('the day a letter says money moves', () => {
  const dueOf = async (payment: boolean, text: string): Promise<string[]> =>
    (await letter(payment, ...wrapped(text, 90))).due;

  it.each([
    [
      'Payment of $1,000,000 falls due on October 15, 2026.',
      'Payment of $1,000,000 falls due on October 15, 2026',
    ],
    [
      'The General Partner requests $1,000,000 from you by October 15, 2026.',
      'The General Partner requests $1,000,000 from you by October 15, 2026',
    ],
    [
      'Your contribution is $1,000,000, for value October 15, 2026.',
      'Your contribution is $1,000,000, for value October 15, 2026',
    ],
    [
      'Your contribution is $1,000,000 with value date October 15, 2026.',
      'Your contribution is $1,000,000 with value date October 15, 2026',
    ],
    [
      'In total we ask you for $1,000,000 by October 15, 2026.',
      'In total we ask you for $1,000,000 by October 15, 2026',
    ],
    ['The drawdown date is October 15, 2026.', 'The drawdown date is October 15, 2026'],
    ['Funding is required on October 15, 2026.', 'Funding is required on October 15, 2026'],
    [
      'Funds must arrive by 5:00 p.m. New York time on Thursday, October 15, 2026.',
      'Funds must arrive by 5:00 p.m. New York time on Thursday, October 15, 2026',
    ],
    [
      'Your contribution must be received by the Fund on or before October 15, 2026.',
      'Your contribution must be received by the Fund on or before October 15, 2026',
    ],
    [
      'The record date is September 25, 2026 and the payment date October 15, 2026.',
      'and the payment date October 15, 2026',
    ],
    [
      'The sale closed on September 25, 2026 and we will pay you on October 15, 2026.',
      'and we will pay you on October 15, 2026',
    ],
    [
      'Your payment has to be in our account at the latest on October 15, 2026.',
      'Your payment has to be in our account at the latest on October 15, 2026',
    ],
    [
      'In accordance with Section 5.2 of the Partnership Agreement, payment is due on October 15, 2026.',
      'In accordance with Section 5.2 of the Partnership Agreement, payment is due on October 15, 2026',
    ],
    // The day may stand before the words that say so.
    [
      'By October 15, 2026, please wire $1,000,000 to the Fund.',
      'By October 15, 2026, please wire',
    ],
    [
      'On October 15, 2026, you are required to pay $1,000,000.',
      'On October 15, 2026, you are required to pay',
    ],
    [
      'On September 25, 2026 the Fund sold Example Oak. On October 15, 2026 it will pay you $3,000,000.',
      'On October 15, 2026 it will pay',
    ],
    [
      'No later than October 15, 2026, your contribution of $1,000,000 must be received.',
      'No later than October 15, 2026, your contribution of $1,000,000 must be received',
    ],
  ])('is read from "%s"', async (text, quote) => {
    expect(await dueOf(false, text)).toEqual([`2026-10-15 "${quote}"`]);
  });

  it('is read again behind an "and", where the money is due in parts', async () => {
    const parts =
      'Your contribution is due in two instalments, on October 15, 2026 and on November 16, 2026.';
    expect(await dueOf(false, parts)).toEqual([
      '2026-10-15 "Your contribution is due in two instalments, on October 15, 2026"',
      '2026-11-16 "and on November 16, 2026"',
    ]);
    const other = 'It is due on October 15, 2026, and on November 16, 2026 the Fund will close.';
    expect((await dueOf(false, other)).map((line) => line.slice(0, 10))).toEqual(['2026-10-15']);
  });

  it.each([
    // What has been is no day to pay on.
    'The last call, of $2,000,000, was paid on March 31, 2026.',
    'We made a call on March 31, 2026.',
    'The Fund received its first distribution on March 31, 2026.',
    'The Fund received the proceeds on September 25, 2026.',
    'On September 25, 2026 the Fund sold Example Oak.',
    // Other days.
    'The closing of the acquisition is expected on October 20, 2026.',
    'Your contribution will be used for the purchase of Trial Cedar Holdings on October 20, 2026.',
    'Your contribution will fund the acquisition, which is expected to close on October 20, 2026.',
    'Interest is charged on amounts paid after October 15, 2026.',
    'It may be recalled until December 31, 2027.',
    'Management fees are payable for the quarter ending December 31, 2026.',
    'Pursuant to the agreement dated October 15, 2021, your contribution is $1,000,000.',
    // Money of another payment.
    'We expect to call further capital by January 15, 2027.',
    'Capital may be called until December 31, 2027.',
    'If you do not pay by October 20, 2026, you will be in default.',
    'The purchase price is payable on October 20, 2026 by the Fund to the seller.',
    'On October 20, 2026 the Fund will pay the purchase price.',
    'The buyer will pay the escrow amount to the Fund by October 20, 2027.',
    'We expect to distribute the rest by June 30, 2027.',
    // Papers are sent as well.
    'Your tax form must be received by October 10, 2026.',
    'The audited financial statements will be sent to you by April 30, 2027.',
  ])('is not read from "%s"', async (text) => {
    expect(await dueOf(false, text)).toEqual([]);
  });
});

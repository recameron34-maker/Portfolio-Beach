import { describe, expect, it } from 'vitest';
import { paperOfPdf } from './paper.js';
import { readPaper } from './read.js';
import { page, pdfOf } from './test/papers.js';
import { tell } from './test/telling.js';

const INVESTOR = 'Investor: Sample Beach Co-Invest I, L.P.';

/** What a notice with these lines gives beside its days, and what it is checked by. */
async function notice(
  title: string,
  rows: readonly (readonly [string, string])[],
): Promise<{ figures: string[]; checks: string[] }> {
  const sheet = page((p) => {
    p.text('Example Growth Partners III, L.P.');
    p.text(title);
    p.text(INVESTOR);
    p.text('All amounts in USD');
    p.skip(8);
    for (const row of rows) p.row(...row);
  });
  const { figures, checks } = tell(readPaper(paperOfPdf(await pdfOf(sheet))));
  return { figures, checks };
}
const call = (...rows: [string, string][]): ReturnType<typeof notice> =>
  notice('Capital Call Notice', rows);
const payment = (...rows: [string, string][]): ReturnType<typeof notice> =>
  notice('Distribution Notice', rows);

const TO_US = 'This is paid to you, and not asked of you: read the paper as a distribution notice.';
const FROM_US = 'This is asked of you, and not paid to you: read the paper as a capital call.';
const UNSAID = 'It is printed as a negative amount, and nothing on the paper says why.';

describe('an amount printed below nought', () => {
  it('is no call where more comes back than is asked for', async () => {
    expect(
      await call(
        ['Investments', '800,000'],
        ['Return of excess capital', '(900,000)'],
        ['Total amount due', '(100,000)'],
      ),
    ).toEqual({
      figures: [
        `amount: none, p1 "Total amount due (100,000)". ${TO_US}`,
        'investments = 800000 USD, p1 "Investments 800,000"',
        'other = -900000 USD, p1 "Return of excess capital (900,000)"',
      ],
      checks: [
        'yes Parts of the call: 800,000 for investments - 900,000 for "Return of excess capital" = -100,000, as the amount says.',
      ],
    });
    expect(
      await call(
        ['Investments', '100,000'],
        ['Management fees', '(200,000)'],
        ['Total amount due', '(100,000)'],
      ),
    ).toEqual({
      figures: [
        `amount: none, p1 "Total amount due (100,000)". ${TO_US}`,
        'investments = 100000 USD, p1 "Investments 100,000"',
        'management_fees = -200000 USD, p1 "Management fees (200,000)"',
      ],
      checks: [
        'yes Parts of the call: 100,000 for investments - 200,000 for management fees = -100,000, as the amount says.',
      ],
    });
  });

  it('is no call where a line of an unknown name is more than all that is asked for', async () => {
    const { figures } = await call(
      ['Investments', '100,000'],
      ['Refund of management fees', '(200,000)'],
      ['Total amount due', '(100,000)'],
    );
    expect(figures.slice(0, 2)).toEqual([
      `amount: none, p1 "Total amount due (100,000)". ${TO_US}`,
      'investments = 100000 USD, p1 "Investments 100,000"',
    ]);
  });

  it('is no payment where more is kept back than is paid', async () => {
    expect(
      await payment(
        ['Return of capital', '100,000'],
        ['Income', '50,000'],
        ['Tax withheld', '(200,000)'],
        ['Total amount payable', '(50,000)'],
      ),
    ).toEqual({
      figures: [
        `amount: none, p1 "Total amount payable (50,000)". ${FROM_US}`,
        'return_of_capital = 100000 USD, p1 "Return of capital 100,000"',
        'income = 50000 USD, p1 "Income 50,000"',
        'withheld = 200000 USD, p1 "Tax withheld (200,000)"',
      ],
      checks: [
        'yes Parts of the payment: 100,000 of capital returned + 50,000 of income - 200,000 of tax withheld = -50,000, as the amount says.',
      ],
    });
  });

  it('is no payment where more was lost than came back', async () => {
    const { figures } = await payment(
      ['Return of capital', '100,000'],
      ['Realized loss', '(150,000)'],
      ['Total amount payable', '(50,000)'],
    );
    expect(figures).toEqual([
      `amount: none, p1 "Total amount payable (50,000)". ${FROM_US}`,
      'return_of_capital = 100000 USD, p1 "Return of capital 100,000"',
      'realized_gain = -150000 USD, p1 "Realized loss (150,000)"',
    ]);
  });

  it.each<[string, string, string]>([
    ['with all its parts', '(800,000)', '(1,000,000)'],
    ['above parts that are not', '800,000', '(1,000,000)'],
    ['by its parts alone', '(800,000)', '1,000,000'],
  ])('is what is asked for, %s', async (_name, invested, total) => {
    const fees = invested.replace('8', '2');
    expect(
      await call(['Investments', invested], ['Management fees', fees], ['Total amount due', total]),
    ).toEqual({
      figures: [
        `amount = 1000000 USD, p1 "Total amount due ${total}"`,
        `investments = 800000 USD, p1 "Investments ${invested}"`,
        `management_fees = 200000 USD, p1 "Management fees ${fees}"`,
      ],
      checks: [
        'yes Parts of the call: 800,000 for investments + 200,000 for management fees = 1,000,000, as the amount says.',
      ],
    });
  });

  it('leaves a credit in the parts of a call the credit it is', async () => {
    const { figures } = await call(
      ['Top-up of the facility', '1,000,000'],
      ['Management fees', '(50,000)'],
      ['Total amount due', '950,000'],
    );
    expect(figures).toEqual([
      'amount = 950000 USD, p1 "Total amount due 950,000"',
      'management_fees = -50000 USD, p1 "Management fees (50,000)"',
      'other = 1000000 USD, p1 "Top-up of the facility 1,000,000"',
    ]);
  });

  it('is not sure where nothing on the paper says why', async () => {
    expect((await call(['Total amount due', '(1,000,000)'])).figures).toEqual([
      `amount ?= 1000000 USD, p1 "Total amount due (1,000,000)". ${UNSAID}`,
    ]);
    expect((await payment(['Total distribution', '(100,000)'])).figures).toEqual([
      `amount ?= 100000 USD, p1 "Total distribution (100,000)". ${UNSAID}`,
    ]);
    expect(
      (await call(['Management fees', '(50,000)'], ['Total amount due', '1,000,000'])).figures,
    ).toEqual([
      'amount = 1000000 USD, p1 "Total amount due 1,000,000"',
      `management_fees ?= -50000 USD, p1 "Management fees (50,000)". ${UNSAID}`,
    ]);
  });

  it.each<[string, [string, string][]]>([
    [
      'what was left and what is left',
      [
        ['Unfunded commitment before this call', '10,500,000'],
        ['This capital call', '(1,000,000)'],
        ['Unfunded commitment after this call', '9,500,000'],
      ],
    ],
    [
      'what was called and what is called with it',
      [
        ['Capital called before this call', '14,500,000'],
        ['This capital call', '(1,000,000)'],
        ['Capital called after this call', '15,500,000'],
      ],
    ],
  ])('is explained by %s', async (_name, rows) => {
    expect((await call(...rows)).figures[0]).toBe(
      'amount = 1000000 USD, p1 "This capital call (1,000,000)"',
    );
  });
});

describe('a name that says what stands in brackets', () => {
  it.each([
    'Net amount called / (distributed)',
    'Net amount due / (payable to you)',
    'Net amount due from (to) you',
    'Amount called / (distributed)',
    'Total due from / (due to) investor',
    'Net contribution / (distribution)',
    'Capital call / (distribution)',
    'Net capital called (returned)',
    'Net amount due from you / (due from the Fund)',
  ])('tells what is asked of us from what is paid to us: "%s"', async (label) => {
    expect((await call([label, '100,000'])).figures).toEqual([
      `amount = 100000 USD, p1 "${label} 100,000"`,
    ]);
    expect((await call([label, '(100,000)'])).figures).toEqual([
      `amount: none, p1 "${label} (100,000)". ${TO_US}`,
    ]);
    // The same line on a paper about a payment is read the other way round.
    expect((await payment([label, '(100,000)'])).figures).toEqual([
      `amount = 100000 USD, p1 "${label} (100,000)"`,
    ]);
    expect((await payment([label, '100,000'])).figures).toEqual([
      `amount: none, p1 "${label} 100,000". ${FROM_US}`,
    ]);
  });

  it.each([
    'Net amount payable / (due from you)',
    'Net amount due to (from) you',
    'Amount distributed / (called)',
    'Net distribution / (contribution)',
    'Net amount (called) / distributed',
  ])('tells what is paid to us from what is asked of us: "%s"', async (label) => {
    expect((await payment([label, '100,000'])).figures).toEqual([
      `amount = 100000 USD, p1 "${label} 100,000"`,
    ]);
    expect((await payment([label, '(100,000)'])).figures).toEqual([
      `amount: none, p1 "${label} (100,000)". ${FROM_US}`,
    ]);
  });
});

describe('money that goes the other way beside what the notice is for', () => {
  it('is said beside the call, and is no part of a call of everybody\u2019s', async () => {
    const sheet = page((p) => {
      p.text('Example Growth Partners III, L.P.');
      p.text('Capital Call Notice');
      p.text(INVESTOR);
      p.text('All amounts in USD');
      p.skip(8);
      p.row('Capital call', '800,000');
      p.row('Proceeds of the sale of Trial Cedar Holdings', '(1,000,000)');
      p.row('Amount payable to you', '200,000');
    });
    const { figures, notes } = tell(readPaper(paperOfPdf(await pdfOf(sheet))));
    expect(figures).toEqual(['amount = 800000 USD, p1 "Capital call 800,000"']);
    expect(notes).toEqual([
      'The paper also has "Amount payable to you 200,000", which is paid to you: read the paper as a distribution notice too, to record it.',
    ]);
  });

  it('is what is left of the two halves', async () => {
    const both = [
      ['Capital call', '800,000'],
      ['Distribution', '(1,000,000)'],
      ['Amount payable to you', '200,000'],
    ] as const;
    expect(await notice('Capital Call Notice', both)).toEqual({
      figures: ['amount = 800000 USD, p1 "Capital call 800,000"'],
      checks: [
        'yes The two halves and the net amount: 1,000,000 of distribution - 800,000 of call = 200,000, as the net amount says.',
      ],
    });
  });

  it.each(['Amount payable to you', 'Total due to investor', 'Amount due from the Fund'])(
    'is no call: "%s"',
    async (label) => {
      expect((await call([label, '200,000'])).figures).toEqual([
        `amount: none, p1 "${label} 200,000". ${TO_US}`,
      ]);
    },
  );
});

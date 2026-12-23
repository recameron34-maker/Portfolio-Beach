import { describe, expect, it } from 'vitest';
import { vehiclesIn } from './in-sentences.js';
import { paperOfPdf } from './paper.js';
import { openPaper, papersIn } from './read.js';
import type { PaperReading } from './reading.js';
import { left, page, pdfOf, right } from './test/papers.js';
import type { Page } from './test/papers.js';

/*
 * One paper that gives several of our accounts, as six houses draw it: a row for each, a column
 * for each, one under the other, a page for each, a list without a heading, and sentences. Each
 * is read by itself with its own figures, and no figure of one is ever taken for another's.
 */

const ONE = 'Sample Beach Co-Invest I, L.P.';
const TWO = 'Sample Beach Co-Invest II, L.P.';
const FUND = 'Example Growth Partners III, L.P.';

const pageOf = (draw: (p: Page) => void, wide = false): ReturnType<typeof page> =>
  page(draw, wide ? { width: 792, height: 612, size: 9 } : {});

interface Seen {
  kind: string | null;
  investor: string | null;
  /** "Sample Beach Co-Invest I, L.P., p1: 500000". */
  accounts: string[];
  /** For each account its answered figures: "amount = 500000 p1", with "?" behind one that is not sure. */
  each: Record<string, string[]>;
}

const answered = ({ figures, fund, investor }: PaperReading): string[] => [
  `fund = ${fund.value ?? 'none'}`,
  `investor = ${investor.value ?? 'none'}${investor.sure ? '' : '?'}`,
  ...Object.entries(figures).flatMap(([key, { value, page: at, sure }]) =>
    value === null ? [] : [`${key} = ${value} p${String(at)}${sure ? '' : '?'}`],
  ),
];

async function seen(...pages: ReturnType<typeof page>[]): Promise<Seen> {
  const [paper] = papersIn(paperOfPdf(await pdfOf(...pages)));
  if (paper === undefined) throw new Error('The file has no paper.');
  const { reading, readFor } = openPaper(paper);
  return {
    kind: reading.kind,
    investor: reading.investor.value,
    accounts: reading.accounts.map(
      ({ name, page: at, amount }) => `${name}, p${String(at)}: ${amount ?? 'none'}`,
    ),
    each: Object.fromEntries(
      reading.accounts.map(({ name }) => {
        const own = readFor(name);
        if (own === null) throw new Error(`${name} was listed and is not read.`);
        return [name, answered(own)];
      }),
    ),
  };
}

const call = (p: Page, title = 'Capital Call Notice'): void => {
  p.text(FUND, { size: 13, leading: 18 });
  p.text(title);
  p.text('Notice date: September 1, 2026');
  p.text('Due date: September 15, 2026', { leading: 24 });
};
const CALLED = [
  `fund = ${FUND}`,
  `investor = ${ONE}`,
  'notice_date = 2026-09-01 p1',
  'due_date = 2026-09-15 p1',
];

describe('a paper with several of our accounts', () => {
  it('gives a row of a notice to each', async () => {
    const { kind, investor, accounts, each } = await seen(
      pageOf((p) => {
        call(p);
        p.stops([left(40), right(300), right(390), right(470), right(560)]);
        p.row('Investor', 'Commitment', 'Investments', 'Management fees', 'Amount due');
        p.row(ONE, '$25,000,000', '$450,000', '$50,000', '$500,000');
        p.row(TWO, '15,000,000', '270,000', '30,000', '300,000');
        p.row('Total', '$40,000,000', '$720,000', '$80,000', '$800,000');
      }),
    );
    expect(kind).toBe('capital_call');
    expect(investor).toBeNull();
    expect(accounts).toEqual([`${ONE}, p1: 500000`, `${TWO}, p1: 300000`]);
    expect(each[ONE]).toEqual([
      ...CALLED,
      'amount = 500000 p1',
      'investments = 450000 p1',
      'management_fees = 50000 p1',
      'total_commitment = 25000000 p1',
    ]);
    expect(each[TWO]?.slice(4)).toEqual([
      'amount = 300000 p1',
      'investments = 270000 p1',
      'management_fees = 30000 p1',
      'total_commitment = 15000000 p1',
    ]);
  });

  it('gives a column of a distribution to each', async () => {
    const { accounts, each } = await seen(
      pageOf((p) => {
        p.text('Trial Cedar Holdings Fund II', { size: 13, leading: 18 });
        p.text('Distribution Notice');
        p.text('Payment date: October 15, 2026');
        p.text('Amounts in US dollars', { leading: 24 });
        p.stops([left(40), right(330), right(540)]);
        p.row('', ONE, TWO);
        p.row('Return of capital', '200,000', '120,000');
        p.row('Realized gain', '275,000', '165,000');
        p.row('Withholding tax', '(5,000)', '(3,000)');
        p.row('Net distribution', '470,000', '282,000');
      }),
    );
    expect(accounts).toEqual([`${ONE}, p1: 470000`, `${TWO}, p1: 282000`]);
    expect(each[TWO]).toEqual([
      'fund = Trial Cedar Holdings Fund II',
      `investor = ${TWO}`,
      'due_date = 2026-10-15 p1',
      'amount = 282000 p1',
      'return_of_capital = 120000 p1',
      'realized_gain = 165000 p1',
      'withheld = 3000 p1',
    ]);
  });

  it('gives a column of a statement to each, between the general partner and the total', async () => {
    const { accounts, each } = await seen(
      pageOf((p) => {
        p.text('Example Lake Partners V', { size: 13, leading: 18 });
        p.text('Statement of Partners\u2019 Capital');
        p.text('For the quarter ended June 30, 2026', { leading: 24 });
        p.stops([left(40), right(300), right(420), right(560), right(690)]);
        p.row(
          '',
          'General Partner',
          'Sample Beach Co-Invest I',
          'Sample Beach Co-Invest II',
          'Total',
        );
        p.row('Beginning balance', '$200,000', '$12,500,000', '$7,500,000', '$20,200,000');
        p.row('Contributions', '4,000', '250,000', '150,000', '404,000');
        p.row('Net income', '10,000', '500,000', '300,000', '810,000');
        p.row('Ending balance', '$214,000', '$13,250,000', '$7,950,000', '$21,414,000');
      }, true),
    );
    expect(accounts).toEqual([
      'Sample Beach Co-Invest I, p1: 13250000',
      'Sample Beach Co-Invest II, p1: 7950000',
    ]);
    expect(each['Sample Beach Co-Invest II']).toEqual([
      'fund = Example Lake Partners V',
      'investor = Sample Beach Co-Invest II',
      'period_end = 2026-06-30 p1',
      'beginning_capital_balance = 7500000 p1',
      'contributions_in_period = 150000 p1',
      'net_gain_loss = 300000 p1',
      'ending_capital_balance = 7950000 p1',
    ]);
  });

  it('gives each the part of the page under its name', async () => {
    for (const label of ['', 'Investor: ']) {
      const { accounts, each } = await seen(
        pageOf((p) => {
          p.text('Trial Quarry Capital II', { size: 13, leading: 18 });
          p.text('Capital Account Statement as of June 30, 2026');
          p.text('Amounts in US dollars', { leading: 24 });
          p.stops([left(72), right(400)]);
          for (const [name, opening, paid, gain, closing] of [
            [ONE, '12,500,000', '250,000', '375,000', '13,125,000'],
            [TWO, '7,500,000', '150,000', '225,000', '7,875,000'],
          ] as const) {
            p.text(`${label}${name}`);
            p.row('Beginning balance', opening);
            p.row('Capital contributions', paid);
            p.row('Net income', gain);
            p.row('Ending balance', closing);
            p.skip(18);
          }
        }),
      );
      expect(accounts).toEqual([`${ONE}, p1: 13125000`, `${TWO}, p1: 7875000`]);
      expect(each[TWO]).toEqual([
        'fund = Trial Quarry Capital II',
        `investor = ${TWO}`,
        'period_end = 2026-06-30 p1',
        'beginning_capital_balance = 7500000 p1',
        'contributions_in_period = 150000 p1',
        'net_gain_loss = 225000 p1',
        'ending_capital_balance = 7875000 p1',
      ]);
    }
  });

  it('gives each its page of a pack that has its title on the first page only', async () => {
    const statement = (name: string, opening: string, closing: string, title: boolean) =>
      pageOf((p) => {
        if (title) {
          p.text(FUND, { size: 13, leading: 18 });
          p.text('Capital Account Statement');
        }
        p.text(`Investor: ${name}`);
        p.text('For the quarter ended June 30, 2026', { leading: 24 });
        p.stops([left(72), right(400)]);
        p.row('Beginning balance', opening);
        p.row('Net income', '$100,000');
        p.row('Ending balance', closing);
      });
    const { accounts, each } = await seen(
      statement(ONE, '$12,500,000', '$12,600,000', true),
      statement(TWO, '$7,500,000', '$7,600,000', false),
    );
    expect(accounts).toEqual([`${ONE}, p1: 12600000`, `${TWO}, p2: 7600000`]);
    expect(each[TWO]).toEqual([
      `fund = ${FUND}`,
      `investor = ${TWO}`,
      'period_end = 2026-06-30 p2',
      'beginning_capital_balance = 7500000 p2',
      'net_gain_loss = 100000 p2',
      'ending_capital_balance = 7600000 p2',
    ]);
  });

  it('gives each what a list without a heading gives it, and not what the money is for', async () => {
    const { accounts, each } = await seen(
      pageOf((p) => {
        p.text('Trial Cedar Holdings Fund II', { size: 13, leading: 18 });
        p.text('Distribution Notice');
        p.text('Payment date: October 15, 2026', { leading: 24 });
        p.text('We will pay the following amounts to your accounts:');
        p.text(`- ${ONE}: $470,000`);
        p.text(`- ${TWO}: $282,000`);
        p.text('Total: $752,000');
      }),
    );
    expect(accounts).toEqual([`${ONE}, p1: 470000`, `${TWO}, p1: 282000`]);
    expect(each[ONE]).toContain('amount = 470000 p1');
    const uses = await seen(
      pageOf((p) => {
        call(p);
        p.text('Your capital call of $500,000 will be used for the following investments:');
        p.text('- Sample Ridge Partners: $300,000');
        p.text('- Trial Quarry Trust: $200,000');
      }),
    );
    expect(uses.accounts).toEqual([]);
  });

  it('gives each what a sentence says it pays, and is not sure', async () => {
    for (const sentences of [
      [`Please wire $500,000 for ${ONE} and $300,000 for`, `${TWO} by September 15, 2026.`],
      [`${ONE} is to contribute $500,000 and ${TWO}`, 'is to contribute $300,000 on that day.'],
      [`Your share of the call is $500,000 (${ONE}) and $300,000`, `(${TWO}).`],
    ]) {
      const { accounts, each } = await seen(
        pageOf((p) => {
          call(p);
          for (const line of sentences) p.text(line);
        }),
      );
      expect(accounts).toEqual([`${ONE}, p1: 500000`, `${TWO}, p1: 300000`]);
      expect(each[ONE]).toEqual([...CALLED, 'amount = 500000 p1?']);
      expect(each[TWO]).toContain('amount = 300000 p1?');
    }
  });
});

describe('names that begin alike', () => {
  it('are told apart to the last word', async () => {
    const names = ['Sample Beach Co-Invest, L.P.', ONE, TWO, 'Sample Beach Co-Invest III, L.P.'];
    const { accounts, each } = await seen(
      pageOf((p) => {
        call(p);
        p.stops([left(40), right(330), right(500)]);
        p.row('Limited partner', 'Commitment', 'Amount due');
        names.forEach((name, at) => {
          p.row(name, `$${String(at + 1)}0,000,000`, `$${String(at + 1)}00,000`);
        });
      }),
    );
    expect(accounts).toEqual(names.map((name, at) => `${name}, p1: ${String(at + 1)}00000`));
    names.forEach((name, at) => {
      expect(each[name]).toEqual([
        `fund = ${FUND}`,
        `investor = ${name}`,
        'notice_date = 2026-09-01 p1',
        'due_date = 2026-09-15 p1',
        `amount = ${String(at + 1)}00000 p1`,
        `total_commitment = ${String(at + 1)}0000000 p1`,
      ]);
    });
  });

  it('are read to their end where they take two lines', async () => {
    const [second, third] = ['II', 'III'].map(
      (at) => `Sample Beach Private Equity Fund of Funds ${at}, L.P.`,
    );
    const under = await seen(
      pageOf((p) => {
        call(p);
        p.stops([left(40), right(330), right(500)]);
        p.row('Investor', 'Commitment', 'Amount due');
        p.row('Sample Beach Private Equity Fund', '$25,000,000', '$500,000');
        p.row('of Funds II, L.P.');
        p.row('Sample Beach Private Equity Fund', '15,000,000', '300,000');
        p.row('of Funds III, L.P.');
        p.row('Total', '40,000,000', '800,000');
      }),
    );
    expect(under.accounts).toEqual([`${second ?? ''}, p1: 500000`, `${third ?? ''}, p1: 300000`]);
    expect(under.each[third ?? '']).toContain('amount = 300000 p1');
    const around = await seen(
      pageOf((p) => {
        call(p);
        p.stops([left(40), right(330), right(500)]);
        p.row('Investor', 'Commitment', 'Amount due');
        for (const [at, owed, due] of [
          ['II', '$25,000,000', '$500,000'],
          ['III', '15,000,000', '300,000'],
        ] as const) {
          p.row('Sample Beach Private Equity');
          p.row('', owed, due);
          p.row(`Fund ${at}, L.P.`);
        }
      }),
    );
    expect(around.accounts).toEqual([
      'Sample Beach Private Equity Fund II, L.P., p1: 500000',
      'Sample Beach Private Equity Fund III, L.P., p1: 300000',
    ]);
    // The first line of both is the name of neither.
    expect(around.investor).toBeNull();
    expect(around.each['Sample Beach Private Equity Fund III, L.P.']).toContain(
      'amount = 300000 p1',
    );
  });

  it('are known by their name and not by the number of the account in front of it', async () => {
    const { accounts } = await seen(
      pageOf((p) => {
        call(p);
        p.stops([left(40), left(100), right(400), right(520)]);
        p.row('Account', 'Investor', 'Commitment', 'Amount due');
        p.row('1001', ONE, '$25,000,000', '$500,000');
        p.row('1002', TWO, '15,000,000', '300,000');
      }),
    );
    expect(accounts).toEqual([`${ONE}, p1: 500000`, `${TWO}, p1: 300000`]);
  });
});

describe('what is no list of accounts', () => {
  it('leaves a paper for one investor as it was', async () => {
    const { accounts, investor } = await seen(
      pageOf((p) => {
        call(p);
        p.text(`To: ${ONE}`, { leading: 24 });
        p.stops([left(72), right(400)]);
        p.row('Investments', '$450,000');
        p.row('Management fees', '50,000');
        p.row('Total amount due', '$500,000');
      }),
    );
    expect(accounts).toEqual([]);
    expect(investor).toBe(ONE);
  });

  it('takes no company that the money is for, and not everybody, for an account', async () => {
    const { accounts } = await seen(
      pageOf((p) => {
        call(p);
        p.text('All Limited Partners pay $8,000,000 together. Your share is $500,000.');
        p.stops([left(72), right(400)]);
        p.row('Investment', 'Amount due');
        p.row('Trial Cedar Holdings', '$300,000');
        p.row('Sample Ridge Products', '200,000');
      }),
    );
    expect(accounts).toEqual([]);
  });

  it('is not sure where one name is listed twice with another amount', async () => {
    const { accounts, each } = await seen(
      pageOf((p) => {
        call(p);
        p.stops([left(40), right(330), right(500)]);
        p.row('Investor', 'Commitment', 'Amount due');
        p.row(ONE, '$25,000,000', '$500,000');
        p.row(ONE, '5,000,000', '100,000');
        p.row(TWO, '15,000,000', '300,000');
      }),
    );
    expect(accounts).toEqual([`${ONE}, p1: 500000`, `${TWO}, p1: 300000`]);
    expect(each[ONE]).toContain('amount = 500000 p1?');
    expect(each[TWO]).toContain('amount = 300000 p1');
  });

  it('keeps the account a paper names as the one it is for, and lists the others', async () => {
    const { accounts, investor } = await seen(
      pageOf((p) => {
        call(p);
        p.text(`Investor: ${ONE}`, { leading: 24 });
        p.stops([left(40), right(330), right(500)]);
        p.row('Investor', 'Commitment', 'Amount due');
        p.row(ONE, '$25,000,000', '$500,000');
        p.row(TWO, '15,000,000', '300,000');
      }),
    );
    expect(investor).toBe(ONE);
    expect(accounts).toHaveLength(2);
  });
});

describe('vehicles named in a sentence', () => {
  it.each([
    [`Please wire $5 for ${ONE} and $6 for ${TWO} today.`, [ONE, TWO]],
    [`(${ONE}) and (${TWO}), due.`, [ONE, TWO]],
    [
      'The Sample Beach Fund II pays; Sample Beach Trust does not.',
      ['Sample Beach Fund II', 'Sample Beach Trust'],
    ],
    [
      'From Sample Beach Private Equity Fund of Funds II, LP: $5.',
      ['Sample Beach Private Equity Fund of Funds II, LP'],
    ],
    ['We thank our Partners. The Fund closed in March 2026.', []],
    ['Sample Beach pays $5.', []],
  ])('%s', (text, names) => {
    expect(vehiclesIn(text).map(({ name }) => name)).toEqual(names);
  });
});

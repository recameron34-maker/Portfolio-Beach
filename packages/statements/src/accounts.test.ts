import { describe, expect, it } from 'vitest';
import { paperOfPdf } from './paper.js';
import { readPaper } from './read.js';
import { left, page, pdfOf, right } from './test/papers.js';
import type { Page } from './test/papers.js';
import { tell } from './test/telling.js';
import type { Told } from './test/telling.js';

/*
 * A paper that lists the accounts of several investors. Ours is the one with our name, another
 * partner's is never ours, and the total is of all of them: ours only where they all are.
 */

const told = async (draw: (page: Page) => void): Promise<Told> =>
  tell(readPaper(paperOfPdf(await pdfOf(page(draw, { width: 792, height: 612, size: 9 })))));

const OURS = 'Sample Beach Co-Invest I, L.P.';
const head = (p: Page, title: string, investor: string | null = OURS): void => {
  p.text('Example Growth Partners III, L.P.', { size: 13, leading: 18 });
  p.text(title);
  if (investor !== null) p.text(`Prepared for: ${investor}`);
  p.text('Amounts in US dollars', { leading: 24 });
};

const ROLL = [
  ['Trial Pension Trust', '60,000,000', '30,000,000', '600,000', '(300,000)', '1,200,000'],
  [OURS, '25,000,000', '12,500,000', '250,000', '(125,000)', '500,000'],
  ['Sample Beach Co-Invest II, L.P.', '15,000,000', '7,500,000', '150,000', '(75,000)', '300,000'],
  ['Total', '100,000,000', '50,000,000', '1,000,000', '(500,000)', '2,000,000'],
] as const;
const ENDING = ['31,500,000', '13,125,000', '7,875,000', '52,500,000'];
const FIELDS = ['Commitment', 'Opening', 'Contributions', 'Distributions', 'Net income', 'Ending'];
const ACROSS = [left(40), ...[300, 390, 480, 570, 660, 750].map(right)];

describe('a list of the accounts of all partners', () => {
  it('gives our own row, by our name', async () => {
    const { figures, checks, notes } = await told((p) => {
      head(p, 'Statement of Partners\u2019 Accounts for the quarter ended June 30, 2026');
      p.stops(ACROSS);
      p.row(
        'Partner',
        ...FIELDS.map((field) => (field.endsWith('ing') ? `${field} balance` : field)),
      );
      ROLL.forEach((cells, index) => {
        p.row(...cells, ENDING[index] ?? '');
      });
    });
    expect(figures.slice(1, 7)).toEqual([
      'total_commitment = 25000000 USD, p1 "Sample Beach Co-Invest I, L.P. 25,000,000"',
      'beginning_capital_balance = 12500000 USD, p1 "Sample Beach Co-Invest I, L.P. 25,000,000 12,500,000"',
      'contributions_in_period = 250000 USD, p1 "Sample Beach Co-Invest I, L.P. 25,000,000 12,500,000 250,000"',
      'distributions_in_period = 125000 USD, p1 "Sample Beach Co-Invest I, L.P. 25,000,000 12,500,000 250,000 (125,000)"',
      'net_gain_loss = 500000 USD, p1 "Sample Beach Co-Invest I, L.P. 25,000,000 12,500,000 250,000 (125,000) 500,000"',
      'ending_capital_balance = 13125000 USD, p1 "Sample Beach Co-Invest I, L.P. 25,000,000 12,500,000 250,000 (125,000) 500,000 13,125,000"',
    ]);
    expect(checks).toEqual([
      'yes Opening to closing balance: 12,500,000 at the start + 250,000 contributed - 125,000 distributed + 500,000 of net gain = 13,125,000, as the paper says.',
    ]);
    expect(notes).toEqual([]);
  });

  it('gives our own column, by our name', async () => {
    const { figures, checks } = await told((p) => {
      head(p, 'Partners\u2019 Capital Accounts for the quarter ended June 30, 2026');
      p.stops([left(40), right(300), right(480), right(660)]);
      p.row('', ...ROLL.flatMap(([name], index) => (index === 2 ? [] : [name])));
      FIELDS.forEach((field, at) => {
        const cells = [...ROLL.map((row) => row[at + 1] ?? ''), ...ENDING].slice(at === 5 ? 4 : 0);
        p.row(
          field.endsWith('ing') ? `${field} balance` : field,
          ...[0, 1, 3].map((n) => cells[n] ?? ''),
        );
      });
    });
    expect(figures.slice(1, 7)).toEqual([
      'total_commitment = 25000000 USD, p1 "Commitment 60,000,000 25,000,000"',
      'beginning_capital_balance = 12500000 USD, p1 "Opening balance 30,000,000 12,500,000"',
      'contributions_in_period = 250000 USD, p1 "Contributions 600,000 250,000"',
      'distributions_in_period = 125000 USD, p1 "Distributions (300,000) (125,000)"',
      'net_gain_loss = 500000 USD, p1 "Net income 1,200,000 500,000"',
      'ending_capital_balance = 13125000 USD, p1 "Ending balance 31,500,000 13,125,000"',
    ]);
    expect(checks).toHaveLength(1);
  });

  it.each([
    ['another investor is named', 'Capital Account Statement', 'Sample Harbor Co-Invest I, L.P.'],
    ['the manager is among them', 'Capital Account Statement', null, 'Example Growth GP, L.L.C.'],
  ])(
    'is not sure of the total where %s',
    async (_why, title, investor, second = 'Sample Harbor I') => {
      const { figures } = await told((p) => {
        head(p, `${title} as of June 30, 2026`, investor);
        p.stops([left(40), right(300), right(390), right(480)]);
        p.row('Partner', 'Commitment', 'Contributed', 'Unfunded');
        p.row('Trial Pension Trust', '60,000,000', '30,000,000', '30,000,000');
        p.row(second, '40,000,000', '20,000,000', '20,000,000');
        p.row('Total', '100,000,000', '50,000,000', '50,000,000');
      });
      const all = `It is the total of 2 accounts, Trial Pension Trust and ${second}, and may be more than what is ours.`;
      expect(figures.slice(1, 4)).toEqual([
        `total_commitment ?= 100000000 USD, p1 "Total 100,000,000". ${all}`,
        `contributions_to_date ?= 50000000 USD, p1 "Total 100,000,000 50,000,000". ${all}`,
        `unfunded_commitment ?= 50000000 USD, p1 "Total 100,000,000 50,000,000 50,000,000". ${all}`,
      ]);
    },
  );
});

describe('a list of partners under the line that names us', () => {
  const COLUMNS = ['Partner', 'Commitment', 'Opening balance', 'Contributions', 'Closing balance'];
  const PENSION = ['Trial Pension Trust', '40,000,000', '22,000,000', '2,000,000', '24,000,000'];
  const INSURER = [
    'Trial Insurance Company',
    '45,000,000',
    '24,750,000',
    '2,250,000',
    '27,000,000',
  ];
  const under = (p: Page, title: string): void => {
    head(p, title, null);
    p.text(`Investor: ${OURS}`, { leading: 20 });
  };
  const QUARTER = 'Capital Account Statement for the quarter ended June 30, 2026';
  const list = (p: Page, own: string[] | null, total: string[]): void => {
    p.stops([left(40), right(330), right(450), right(570), right(690)]);
    p.row(...COLUMNS);
    for (const cells of [PENSION, ...(own === null ? [] : [[OURS, ...own]]), INSURER])
      p.row(...cells);
    p.row('Total', ...total);
  };
  const ALL = ['110,000,000', '60,500,000', '5,500,000', '66,000,000'];
  const OTHERS = ['85,000,000', '46,750,000', '4,250,000', '51,000,000'];

  it('gives our own row and not the total of all', async () => {
    const { figures } = await told((p) => {
      under(p, QUARTER);
      list(p, ['25,000,000', '13,750,000', '1,250,000', '15,000,000'], ALL);
    });
    expect(figures.slice(1, 5)).toEqual([
      `total_commitment = 25000000 USD, p1 "${OURS} 25,000,000"`,
      `beginning_capital_balance = 13750000 USD, p1 "${OURS} 25,000,000 13,750,000"`,
      `contributions_in_period = 1250000 USD, p1 "${OURS} 25,000,000 13,750,000 1,250,000"`,
      `ending_capital_balance = 15000000 USD, p1 "${OURS} 25,000,000 13,750,000 1,250,000 15,000,000"`,
    ]);
  });

  it('leaves a gap where our own row has dashes, whatever the total says', async () => {
    const { figures } = await told((p) => {
      under(p, QUARTER);
      list(p, ['-', '-', '-', '-'], OTHERS);
    });
    expect(figures.filter((one) => one.includes('='))).toEqual([
      'period_end = 2026-06-30 DATE, p1 "Capital Account Statement for the quarter ended June 30, 2026"',
    ]);
    expect(figures).toContain(
      `total_commitment: none, p1 "${OURS} -". The paper prints a dash here.`,
    );
  });

  it('is not sure of the total of a list that we are not in', async () => {
    const { figures } = await told((p) => {
      under(p, QUARTER);
      list(p, null, OTHERS);
    });
    const all =
      'It is the total of 2 accounts, Trial Pension Trust and Trial Insurance Company, and may be more than what is ours.';
    expect(figures.filter((one) => one.includes(' = '))).toHaveLength(1);
    expect(figures[1]).toBe(`total_commitment ?= 85000000 USD, p1 "Total 85,000,000". ${all}`);
  });

  it('gives our own account above the list of the others', async () => {
    const { figures, checks } = await told((p) => {
      under(p, QUARTER);
      p.stops([left(40), right(450)]);
      p.row('Commitment', '25,000,000');
      p.row('Opening balance', '13,750,000');
      p.row('Contributions', '1,250,000');
      p.row('Closing balance', '15,000,000');
      p.skip(14);
      p.text('All partners', { size: 11, leading: 16 });
      list(p, null, OTHERS);
    });
    expect(figures.slice(1, 5)).toEqual([
      'total_commitment = 25000000 USD, p1 "Commitment 25,000,000"',
      'beginning_capital_balance = 13750000 USD, p1 "Opening balance 13,750,000"',
      'contributions_in_period = 1250000 USD, p1 "Contributions 1,250,000"',
      'ending_capital_balance = 15000000 USD, p1 "Closing balance 15,000,000"',
    ]);
    expect(checks).toHaveLength(1);
  });

  it.each(['n/a', '-'])('gives no amount of a call where our own row says "%s"', async (none) => {
    const { figures } = await told((p) => {
      head(p, 'Capital Call Notice', null);
      p.text(`To: ${OURS}`, { leading: 20 });
      p.stops([left(40), right(330), right(480)]);
      p.row('Partner', 'Commitment', 'Amount called');
      p.row('Trial Pension Trust', '40,000,000', '2,000,000');
      p.row(OURS, none, none);
      p.row('Trial Insurance Company', '45,000,000', '2,250,000');
      p.row('Total', '85,000,000', '4,250,000');
    });
    expect(figures.filter((one) => one.includes('= '))).toEqual([]);
    expect(figures.some((one) => one.startsWith('amount: none'))).toBe(true);
  });
});

describe('a notice that lists what every partner pays', () => {
  const list = (p: Page): void => {
    p.stops([left(40), right(300), right(390), right(480)]);
    p.row('Partner', 'Commitment', 'Share', 'Amount due');
    p.row('Trial Pension Trust', '60,000,000', '60.0%', '1,200,000');
    p.row('Sample Beach Co-Invest I, L.P.', '25,000,000', '25.0%', '500,000');
    p.row('Sample Beach Co-Invest II, L.P.', '15,000,000', '15.0%', '300,000');
    p.row('Total', '100,000,000', '100.0%', '2,000,000');
  };

  it('gives what we pay, by our name', async () => {
    const { figures, notes } = await told((p) => {
      head(p, 'Capital Call Notice');
      list(p);
    });
    expect(figures).toEqual([
      'amount = 500000 USD, p1 "Sample Beach Co-Invest I, L.P. 25,000,000 25.0% 500,000"',
      'total_commitment = 25000000 USD, p1 "Sample Beach Co-Invest I, L.P. 25,000,000"',
    ]);
    expect(notes).toEqual([]);
  });

  // The payment set off against our call is ours, and not the one of the partner above us.
  it.each([
    [
      '250,000',
      '750,000',
      [
        'yes The two halves and the net amount: 1,000,000 of call - 250,000 of distribution = 750,000, as the net amount says.',
      ],
      [
        'This notice sets a distribution of 250,000 off against the call. The amount here is the call alone: read the paper as a distribution notice too, to record the other half.',
      ],
    ],
    ['0', '1,000,000', [], []],
  ])('sets off what we are paid, %s, and nobody else', async (paid, net, checks, notes) => {
    const read = await told((p) => {
      head(p, 'Capital Call Notice');
      p.stops([left(40), right(300), right(390), right(480)]);
      p.row('Partner', 'Capital call', 'Distribution', 'Net amount due');
      p.row('Trial Pension Trust', '4,000,000', '1,000,000', '3,000,000');
      p.row(OURS, '1,000,000', paid, net);
      p.row('Trial Insurance Company', '3,000,000', '750,000', '2,250,000');
    });
    expect(read.figures).toEqual([`amount = 1000000 USD, p1 "${OURS} 1,000,000"`]);
    expect(read.checks).toEqual(checks);
    expect(read.notes).toEqual(notes);
  });

  describe('and gives our own amount apart from the list', () => {
    const LIST = 'Trial Pension Trust 1,200,000 and Trial Insurance Company 800,000';
    /** Our amount under a name, over a list of two investors with what each of them pays. */
    const amountOf = async (
      own: string,
      investor: string | null,
      [first, second]: readonly [string, string] = [
        'Trial Pension Trust',
        'Trial Insurance Company',
      ],
      amount = '500,000',
    ): Promise<string[]> => {
      const { figures, notes } = await told((p) => {
        head(p, 'Capital Call Notice', investor);
        p.stops([left(40), right(480)]);
        p.row(own, amount);
        p.text('Exhibit A', { leading: 60 });
        p.row('Partner', 'Amount due');
        p.row(first, '1,200,000');
        p.row(second, '800,000');
        p.row('Total', '2,000,000');
      });
      return [...figures, ...notes];
    };

    it('takes the list for other investors, and says so', async () => {
      const others = `The notice also lists 2 accounts: ${LIST}. None has our name, and they do not come to the amount here, so they are taken for other investors.`;
      expect(await amountOf('Your share of this capital call', OURS)).toEqual([
        'amount = 500000 USD, p1 "Your share of this capital call 500,000"',
        others,
      ]);
      expect(await amountOf('Amount due', OURS)).toEqual([
        'amount = 500000 USD, p1 "Amount due 500,000"',
        others,
      ]);
    });

    it('is not sure of it where the paper does not name us', async () => {
      const why = `The notice also lists 2 accounts: ${LIST}. It does not say which is ours.`;
      expect(await amountOf('Your share of this capital call', null)).toEqual([
        `amount ?= 500000 USD, p1 "Your share of this capital call 500,000". ${why}`,
      ]);
    });

    it('asks for one record each where the accounts are our own', async () => {
      const own = ['Sample Beach Co-Invest II, L.P.', 'Sample Beach Co-Invest III, L.P.'] as const;
      const each = (names: readonly [string, string]): string =>
        `The notice lists 2 accounts: ${names[0]} 1,200,000 and ${names[1]} 800,000, together 2,000,000. Record each of ours on its own.`;
      const gap = (names: readonly [string, string]): string[] => [
        `amount: none. ${each(names)}`,
        each(names),
      ];
      expect(await amountOf('Amount due', 'Sample Beach Master Fund, L.P.', own)).toEqual(gap(own));
      // Together they come to the amount over them, whatever they are called.
      const two = ['Trial Pension Trust', 'Trial Insurance Company'] as const;
      expect(await amountOf('Amount due', OURS, two, '2,000,000')).toEqual(gap(two));
    });
  });

  it('names the first seven of a long list, and says how many more there are', async () => {
    const { notes } = await told((p) => {
      head(p, 'Capital Call Notice', null);
      p.stops([left(40), right(480)]);
      p.row('Partner', 'Amount due');
      for (let at = 1; at <= 9; at += 1) p.row(`Trial Pension Trust ${String(at)}`, '100,000');
    });
    const seven = [1, 2, 3, 4, 5, 6, 7].map((at) => `Trial Pension Trust ${String(at)} 100,000`);
    expect(notes).toEqual([
      `The notice lists 9 accounts: ${seven.join(', ')} and 2 more, together 900,000. Record each of ours on its own.`,
    ]);
  });

  it('gives what we are paid once our own tax is kept back', async () => {
    const { figures } = await told((p) => {
      head(p, 'Distribution Notice');
      p.stops([left(40), right(300), right(390), right(480)]);
      p.row('Partner', 'Distribution', 'Withholding tax', 'Amount payable');
      p.row('Trial Pension Trust', '4,000,000', '200,000', '3,800,000');
      p.row(OURS, '1,000,000', '50,000', '950,000');
      p.row('Trial Insurance Company', '3,000,000', '150,000', '2,850,000');
    });
    expect(figures).toEqual([
      `amount = 950000 USD, p1 "${OURS} 1,000,000 50,000 950,000"`,
      `withheld = 50000 USD, p1 "${OURS} 1,000,000 50,000"`,
    ]);
  });

  it('keeps "Beginning" and "Ending" to the balance they stand over', async () => {
    const { figures } = await told((p) => {
      head(p, 'Statement of Partners\u2019 Accounts for the quarter ended June 30, 2026');
      p.stops(ACROSS);
      p.row('', '', '', 'Beginning', '', '', 'Ending');
      p.row('Partner', 'Commitment', '% of Fund', 'Capital', 'Called', 'Net income', 'Capital');
      p.row(
        'Trial Pension Trust',
        '60,000,000',
        '60%',
        '30,000,000',
        '600,000',
        '900,000',
        '31,500,000',
      );
      p.row(OURS, '25,000,000', '25%', '12,500,000', '250,000', '375,000', '13,125,000');
      p.row(
        'Example Growth GP, L.L.C.',
        '15,000,000',
        '15%',
        '7,500,000',
        '150,000',
        '225,000',
        '7,875,000',
      );
      p.row('Total', '100,000,000', '100%', '50,000,000', '1,000,000', '1,500,000', '52,500,000');
    });
    expect(figures).toEqual([
      'period_end = 2026-06-30 DATE, p1 "Statement of Partners\u2019 Accounts for the quarter ended June 30, 2026"',
      `total_commitment = 25000000 USD, p1 "${OURS} 25,000,000"`,
      `beginning_capital_balance = 12500000 USD, p1 "${OURS} 25,000,000 25% 12,500,000"`,
      `contributions_in_period = 250000 USD, p1 "${OURS} 25,000,000 25% 12,500,000 250,000"`,
      `net_gain_loss = 375000 USD, p1 "${OURS} 25,000,000 25% 12,500,000 250,000 375,000"`,
      `ending_capital_balance = 13125000 USD, p1 "${OURS} 25,000,000 25% 12,500,000 250,000 375,000 13,125,000"`,
      `investor_share_pct: none. The paper prints a share, "${OURS} 25,000,000 25%", beside balances that are taken as our own.`,
      'period_start: none. The paper names the time ended Jun 30, 2026 and not its first day.',
    ]);
  });

  it('takes no field of the paper for a heading of the column it happens to stand over', async () => {
    const { figures } = await told((p) => {
      head(p, 'Distribution Notice');
      p.text('Payment date: October 15, 2026');
      p.stops([left(72), right(200), right(400), right(600)]);
      p.row('', 'Trial Pension Trust', 'Sample Beach Co-Invest I', 'Total');
      p.row('Income', '660,000', '275,000', '935,000');
      p.row('Net amount', '660,000', '275,000', '935,000');
    });
    expect(figures).toEqual([
      'due_date = 2026-10-15 DATE, p1 "Payment date: October 15, 2026"',
      'amount = 275000 USD, p1 "Net amount 660,000 275,000"',
      'income = 275000 USD, p1 "Income 660,000 275,000"',
    ]);
  });

  // A quarter of the first commitment is the third one, and our share is a quarter.
  it('takes no account for our part of another, though the figures are in that proportion', async () => {
    const { figures } = await told((p) => {
      head(p, 'Capital Call Notice', null);
      list(p);
    });
    expect(figures).toEqual([
      'amount: none. The notice lists 3 accounts: Trial Pension Trust 1,200,000, Sample Beach Co-Invest I, L.P. 500,000 and Sample Beach Co-Invest II, L.P. 300,000, together 2,000,000. Record each of ours on its own.',
    ]);
  });
});

import { describe, expect, it } from 'vitest';
import { paperOfPdf } from './paper.js';
import { readPaper } from './read.js';
import type { ReadFigure } from './reading.js';
import { left, page, pdfOf, right } from './test/papers.js';
import type { Page, PaperPage } from './test/papers.js';

const FUND = 'Example Harbor Growth Fund II, L.P.';
const CEDAR = 'Trial Cedar Holdings, Inc. | 61,200 | 94,800';
const BIRCH = 'Trial Birch Foods, LLC | 55,400 | 71,900';
const TOTAL = 'Total | 116,600 | 166,700';
const HEADS = 'Company | Cost | Fair Value';
const SCHEDULE = ['Schedule of Investments', HEADS, CEDAR, BIRCH, TOTAL];

/** A title, the headings and the rows of a list, its figures in columns 90 apart. */
function drawn(p: Page, [title = '', ...rows]: readonly string[]): void {
  p.skip(12);
  p.text(title);
  for (const row of rows) {
    const cells = row.split(' | ');
    p.rowAt([left(54), ...cells.slice(1).map((_, at) => right(290 + at * 90))], cells);
  }
}

const figure = ({ value, sure, why }: ReadFigure): string =>
  value === null ? `none${why === null ? '' : ` (${why})`}` : `${value}${sure ? '' : ` ? ${why}`}`;

/** What a fund's report is read to hold: its companies, and what is said about their schedule. */
async function held(...pages: (readonly string[])[][]): Promise<string[]> {
  const drawings = pages.map((lists, index): PaperPage =>
    page((p) => {
      if (index === 0)
        for (const line of [
          FUND,
          'Quarterly Report',
          'As of September 30, 2026',
          '($ in thousands)',
        ])
          p.text(line);
      for (const list of lists) drawn(p, list);
    }),
  );
  const paper = paperOfPdf(await pdfOf(...drawings));
  const { holdings, checks, notes } = readPaper(paper, { as: 'fund_report' });
  return [
    ...holdings.map(({ company, cost, value }) => `${company}: ${figure(cost)}, ${figure(value)}`),
    ...checks.map(({ says }) => says),
    ...notes,
  ];
}

const BOTH = ['Trial Cedar Holdings, Inc.: 61200, 94800', 'Trial Birch Foods, LLC: 55400, 71900'];
const ADDS =
  'The 2 rows add up to the totals it prints: 116,600 of cost and 166,700 of value (in thousands).';
const NO_TOTAL = 'The paper prints no total to hold it against.';
/** A company of a list without a total: read, and for a person to look at. */
const loose = (company: string, cost: string, value: string): string =>
  `${company}: ${cost} ? ${NO_TOTAL}, ${value} ? ${NO_TOTAL}`;
const unread = (why: string, on = 1): string =>
  `The paper has a schedule of investments on page ${String(on)} that was seen and not read: ${why}.`;

describe('what stands around the companies of a schedule', () => {
  it('is no company when it is what else the fund has', async () => {
    const list = ['Schedule of Investments', HEADS, CEDAR, BIRCH];
    const total = 'Total investments | 116,600 | 166,700';
    for (const below of [
      ['Cash and other net assets |  | 12,300', 'Net assets |  | 179,000'],
      ['Other assets less liabilities |  | (2,300)', 'Total net assets |  | 164,400'],
      ['Liabilities in excess of other assets |  | (2,300)', 'Partners\u2019 capital |  | 164,400'],
      ['Cash |  | 12,300', 'Total portfolio |  | 179,000'],
    ])
      expect(await held([[...list, total, ...below]])).toEqual([...BOTH, ADDS]);
  });

  it('is no company when it is cash inside the total', async () => {
    expect(
      await held([
        [
          ...['Schedule of Investments', HEADS, CEDAR, BIRCH],
          ...['Cash and cash equivalents | 5,000 | 5,000', 'Total | 121,600 | 171,700'],
        ],
      ]),
    ).toEqual([
      ...BOTH,
      'The 3 rows add up to the totals it prints: 121,600 of cost and 171,700 of value (in thousands).',
    ]);
  });

  it('may be a total with its cost in its own words', async () => {
    expect(
      await held([
        [
          ...['Schedule of Investments', HEADS, CEDAR, BIRCH],
          'Total investments (cost $116,600) |  | 166,700',
        ],
      ]),
    ).toEqual([
      ...BOTH,
      'The 2 rows add up to the total it prints: 166,700 of value (in thousands).',
    ]);
  });
});

describe('the columns of a schedule', () => {
  it('are those of the fund beside those of all who invested', async () => {
    expect(
      await held([
        [
          'Portfolio Summary',
          'Company | Total Cost | Fund Cost | Fund Fair Value',
          'Trial Cedar Holdings, Inc. | 161,200 | 61,200 | 94,800',
          'Trial Birch Foods, LLC | 155,400 | 55,400 | 71,900',
          'Total | 316,600 | 116,600 | 166,700',
        ],
      ]),
    ).toEqual([...BOTH, ADDS]);
  });

  it.each([
    ['Sample Beach Co-Invest I, L.P.', 'All Investors'],
    ['Example Harbor Growth Fund I, L.P.', FUND],
  ])('are not those under "%s" beside "%s"', async (other, own) => {
    const paper = paperOfPdf(
      await pdfOf(
        page((p) => {
          for (const line of [
            FUND,
            'Quarterly Report',
            'As of September 30, 2026',
            '($ in thousands)',
          ])
            p.text(line);
          p.put(200, 660, other, { size: 8 });
          p.put(400, 660, own, { size: 8 });
          p.skip(40);
          const stops = [left(54), right(260), right(330), right(460), right(530)];
          p.rowAt(stops, ['Company', 'Cost', 'Fair Value', 'Cost', 'Fair Value']);
          const cedar = ['Trial Cedar Holdings, Inc.', '1,530', '2,370', '61,200', '94,800'];
          p.rowAt(stops, cedar);
          p.rowAt(stops, ['Trial Birch Foods, LLC', '1,385', '1,798', '55,400', '71,900']);
          p.rowAt(stops, ['Total', '2,915', '4,168', '116,600', '166,700']);
        }),
      ),
    );
    const { holdings } = readPaper(paper, { as: 'fund_report' });
    expect(
      holdings.map(({ company, cost, value }) => `${company}: ${figure(cost)}, ${figure(value)}`),
    ).toEqual(BOTH);
  });

  it.each([
    'Company | Cost | Beginning Value | Change | Ending Value',
    'Company | Cost | FV 6/30/26 | Change | FV 9/30/26',
    'Company | Amortized Cost | Q2 2026 FV | Change | Q3 2026 FV',
    'Company | Cost | Opening Value | Change | Carrying Amount',
  ])('are those of the end of the period: %s', async (heads) => {
    expect(
      await held([
        [
          ...['Portfolio Summary', heads],
          'Trial Cedar Holdings, Inc. | 61,200 | 90,100 | 4,700 | 94,800',
          'Trial Birch Foods, LLC | 55,400 | 70,000 | 1,900 | 71,900',
          'Total | 116,600 | 160,100 | 6,600 | 166,700',
        ],
      ]),
    ).toEqual([...BOTH, ADDS]);
  });

  it('are not surely the fund\u2019s where they stand under somebody else', async () => {
    const paper = paperOfPdf(
      await pdfOf(
        page((p) => {
          for (const line of [
            FUND,
            'Quarterly Report',
            'As of September 30, 2026',
            '($ in thousands)',
          ])
            p.text(line);
          p.put(316, 660, 'Sample Beach Co-Invest I, L.P.', { size: 8 });
          p.skip(40);
          const stops = [left(54), right(340), right(430)];
          for (const row of [
            HEADS,
            'Trial Cedar Holdings, Inc. | 1,530 | 2,370',
            'Total | 1,530 | 2,370',
          ])
            p.rowAt(stops, row.split(' | '));
        }),
      ),
    );
    const [only] = readPaper(paper, { as: 'fund_report' }).holdings;
    const why =
      'It stands under "Sample Beach Co-Invest I, L.P.", and may not be the fund\u2019s own.';
    expect([only?.cost, only?.value].map((one) => one && figure(one))).toEqual([
      `1530 ? ${why}`,
      `2370 ? ${why}`,
    ]);
  });

  it('are not surely the fund\u2019s under a title that says they are a share', async () => {
    const rows = [HEADS, 'Trial Cedar Holdings, Inc. | 1,530 | 2,370', 'Total | 1,530 | 2,370'];
    for (const title of ['Your Share of Portfolio Investments', 'Look-through Schedule']) {
      const why = `It stands under "${title}", and may not be the fund\u2019s own.`;
      expect(await held([[title, ...rows]])).toEqual([
        `Trial Cedar Holdings, Inc.: 1530 ? ${why}, 2370 ? ${why}`,
        'Its one row is the total it prints: 1,530 of cost and 2,370 of value (in thousands).',
      ]);
    }
  });

  it('are those in the money of the paper before those in the money of each company', async () => {
    const rows = [
      'Trial Cedar Holdings B.V. | 52,000 | 61,200 | 94,800',
      'Trial Birch Foods, LLC | 55,400 | 55,400 | 71,900',
      'Total |  | 116,600 | 166,700',
    ];
    const cedar = 'Trial Cedar Holdings B.V.: 61200, 94800';
    expect(
      await held([
        ['Portfolio', 'Company | Cost (Local) | Cost (USD) | Fair Value (USD)', ...rows],
      ]),
    ).toEqual([cedar, BOTH[1], ADDS]);
    const LOCAL = 'The words over it say more than is known here: "Cost (Local Currency)".';
    expect(
      await held([
        [
          ...['Portfolio', 'Company | Cost (Local Currency) | Fair Value (USD)'],
          'Trial Cedar Holdings B.V. | 52,000 | 94,800',
          'Total |  | 94,800',
        ],
      ]),
    ).toEqual([
      `Trial Cedar Holdings B.V.: 52000 ? ${LOCAL}, 94800`,
      'Its one row is the total it prints: 94,800 of value (in thousands).',
    ]);
  });

  it('leave open which of two costs is meant', async () => {
    const ALSO = 'The paper also has "Trial Cedar Holdings, Inc. 61,200 50,000".';
    expect(
      await held([
        [
          ...['Portfolio Summary', 'Company | Original Cost | Remaining Cost | Fair Value'],
          'Trial Cedar Holdings, Inc. | 61,200 | 50,000 | 94,800',
          'Trial Birch Foods, LLC | 55,400 | 55,400 | 71,900',
          'Total | 116,600 | 105,400 | 166,700',
        ],
      ]),
    ).toEqual([
      `Trial Cedar Holdings, Inc.: 61200 ? ${ALSO}, 94800`,
      'Trial Birch Foods, LLC: 55400, 71900',
      ADDS,
    ]);
  });

  it('are said to be missing where none is known to be the value', async () => {
    expect(
      await held([['Schedule of Investments', 'Company | Cost | Board Mark', CEDAR, BIRCH, TOTAL]]),
    ).toEqual([unread('no column is known to give the value')]);
  });

  it('are what is left beside what came back, and not the two together', async () => {
    expect(
      await held([
        [
          ...['Portfolio', 'Portfolio Company | Invested | Realized | Unrealized | Total Value'],
          'Trial Cedar Holdings, Inc. | 61,200 | 2,000 | 94,800 | 96,800',
          'Trial Birch Foods, LLC | 55,400 | - | 71,900 | 71,900',
          'Total | 116,600 | 2,000 | 166,700 | 168,700',
        ],
      ]),
    ).toEqual([...BOTH, ADDS]);
  });
});

describe('a schedule of another fund of the same manager', () => {
  const other = ['Trial Fern Clinics, Inc. | 20,000 | 31,000', 'Total | 20,000 | 31,000'];
  it.each([
    [['Example Harbor Growth Fund I, L.P.'], ['Schedule of Investments', HEADS, ...other]],
    [['Harbor Growth Fund III: Schedule of Investments'], [HEADS, ...other]],
  ])('is said to be there, and none of it is this fund\u2019s: %s', async ([title = ''], list) => {
    expect(await held([], [[title, ...list]], [[FUND, ...SCHEDULE]])).toEqual([
      ...BOTH,
      ADDS,
      `The paper has a schedule of investments on page 2 that was seen and not read: it is of another fund, "${title}".`,
    ]);
  });
});

describe('a list that is not of companies', () => {
  const sectors = ['Healthcare | 61,200 | 94,800', 'Consumer | 55,400 | 71,900', TOTAL];
  it.each([
    ['Portfolio', 'Sector | Cost | Fair Value', ...sectors],
    ['Portfolio by Industry', ' | Cost | Fair Value', ...sectors],
    ['Diversification', ' | Cost | Fair Value', ...sectors],
    [
      ...['Portfolio by Geography', 'Region | Cost | Fair Value'],
      ...['North America | 61,200 | 94,800', 'Western Europe | 55,400 | 71,900', TOTAL],
    ],
    [
      ...['Portfolio by Status', ' | Cost | Fair Value'],
      'Realized investments | 61,200 | 94,800',
      'Unrealized investments | 55,400 | 71,900',
      TOTAL,
    ],
    [
      ...['Fund Family', 'Fund | Invested | NAV'],
      'Example Harbor Growth Fund I, L.P. | 61,200 | 94,800',
      'Example Harbor Growth Fund II, L.P. | 55,400 | 71,900',
      TOTAL,
    ],
    [
      'Fund Family',
      'Fund | Invested | NAV',
      'Fund I | 61,200 | 94,800',
      'Fund II | 55,400 | 71,900',
    ],
    [
      'History',
      'Quarter | Invested | NAV',
      'Q3 2026 | 61,200 | 94,800',
      'Q2 2026 | 55,400 | 71,900',
    ],
    [
      'The partners',
      'Limited Partner | Invested | NAV',
      'Trial Pension Plan | 61,200 | 94,800',
      TOTAL,
    ],
  ])('gives none: %s, %s', async (...list) => {
    expect(await held([list])).toEqual([]);
    expect(await held([SCHEDULE], [list])).toEqual([...BOTH, ADDS]);
    expect(await held([list], [SCHEDULE])).toEqual([...BOTH, ADDS]);
  });
});

describe('several lists of companies in one report', () => {
  it('are read once where one gives the largest of the other', async () => {
    const largest = ['Largest Investments', HEADS, CEDAR];
    expect(await held([largest], [SCHEDULE])).toEqual([...BOTH, ADDS]);
    expect(await held([SCHEDULE], [[...largest, 'Total | 61,200 | 94,800']])).toEqual([
      ...BOTH,
      ADDS,
    ]);
  });

  it('are read together, those sold and those still held', async () => {
    const sold = [
      ...['Realized Investments', HEADS, 'Trial Fern Clinics, Inc. | 20,000 | 0'],
      ...['Trial Alder Tools, Inc. | 10,000 | 0', 'Total realized | 30,000 | 0'],
    ];
    const kept = [
      'Unrealized Investments',
      HEADS,
      CEDAR,
      BIRCH,
      'Total unrealized | 116,600 | 166,700',
    ];
    const names = [
      'Trial Fern Clinics, Inc.: 20000, 0',
      'Trial Alder Tools, Inc.: 10000, 0',
      ...BOTH,
    ];
    expect(await held([sold, [...kept, 'Grand total | 146,600 | 166,700']])).toEqual([
      ...names,
      'The 4 rows add up to the totals it prints: 146,600 of cost and 166,700 of value (in thousands).',
    ]);
    expect(await held([sold], [kept])).toEqual([
      ...names,
      'The 2 rows add up to the totals it prints: 30,000 of cost and 0 of value (in thousands).',
      ADDS,
    ]);
  });

  it('are one that goes on over the page, with a group and the total of all at its end', async () => {
    const [first, second] = [
      ['Schedule of Investments', HEADS, CEDAR],
      [
        'Schedule of Investments (continued)',
        HEADS,
        BIRCH,
        'Total Consumer | 55,400 | 71,900',
        TOTAL,
      ],
    ];
    expect(await held([first], [second])).toEqual([...BOTH, ADDS]);
  });

  it('give a company twice where they have other figures for it, and neither is sure', async () => {
    const other = ['Follow-on Investments', HEADS, 'Trial Cedar Holdings, Inc. | 5,000 | 6,000'];
    const [on1, on2] = ['5,000" on page 1.', '61,200" on page 2.'];
    expect(await held([[...other, 'Total | 5,000 | 6,000']], [SCHEDULE])).toEqual([
      `Trial Cedar Holdings, Inc.: 5000 ? The paper also has "Trial Cedar Holdings, Inc. ${on2}, 6000 ? The paper also has "Trial Cedar Holdings, Inc. 61,200 94,800" on page 2.`,
      `Trial Cedar Holdings, Inc.: 61200 ? The paper also has "Trial Cedar Holdings, Inc. ${on1}, 94800 ? The paper also has "Trial Cedar Holdings, Inc. 5,000 6,000" on page 1.`,
      BOTH[1],
      'Its one row is the total it prints: 5,000 of cost and 6,000 of value (in thousands).',
      ADDS,
    ]);
  });

  it('are left out when they are of another day than the paper', async () => {
    const [title = '', ...rows] = SCHEDULE;
    const old = [
      title,
      'As of June 30, 2026',
      ...rows.map((row) => row.replace('71,900', '60,000')),
    ];
    old[old.length - 1] = 'Total | 116,600 | 154,800';
    expect(await held([old], [SCHEDULE])).toEqual([...BOTH, ADDS]);
    expect(await held([old])).toEqual([unread('its figures are of another day than the paper')]);
  });

  it('are read where one of them has no total, and that is said of its rows', async () => {
    const other = [
      ...['Follow-on Investments', HEADS, 'Trial Alder Tools, Inc. | 10,000 | 12,000'],
      'Trial Fern Clinics, Inc. | 20,000 | 21,000',
    ];
    expect(await held([SCHEDULE], [other])).toEqual([
      ...BOTH,
      loose('Trial Alder Tools, Inc.', '10000', '12000'),
      loose('Trial Fern Clinics, Inc.', '20000', '21000'),
      ADDS,
    ]);
  });
});

describe('whom the rows of a schedule are about', () => {
  it('is nobody for what a fund owes and has hedged', async () => {
    const rows = [
      'Subscription line of credit | (5,000) | (5,000)',
      'Foreign currency forward contracts | 0 | 300',
      'Total | 111,600 | 162,000',
    ];
    expect(await held([['Schedule of Investments', HEADS, CEDAR, BIRCH, ...rows]])).toEqual([
      ...BOTH,
      'The 4 rows add up to the totals it prints: 111,600 of cost and 162,000 of value (in thousands).',
    ]);
  });

  it('is open where a schedule is one of funds', async () => {
    const funds = [
      'Example Growth Partners III, L.P. | 61,200 | 94,800',
      'Total | 61,200 | 94,800',
    ];
    expect(await held([['Schedule of Investments', 'Fund | Cost | Fair Value', ...funds]])).toEqual(
      [unread('nothing says that its rows are companies')],
    );
  });

  it('is told without the marks of the footnotes', async () => {
    const [cedar, birch] = [CEDAR.replace(' |', ' (1)(a) |'), BIRCH.replace(' |', '* |')];
    expect(await held([['Schedule of Investments', HEADS, cedar, birch, TOTAL]])).toEqual([
      ...BOTH,
      ADDS,
    ]);
  });

  it('is said by the title over its day and its unit, where the names do not say it', async () => {
    const rows = [
      ' | Cost | Fair Value',
      'Trial Cedar | 61,200 | 94,800',
      'Birch | 55,400 | 71,900',
    ];
    const over = ['As of September 30, 2026', '($ in thousands)'];
    expect(await held([['Schedule of Investments', ...over, ...rows, TOTAL]])).toEqual([
      'Trial Cedar: 61200, 94800',
      'Birch: 55400, 71900',
      ADDS,
    ]);
    expect(await held([['Overview', ...over, ...rows, TOTAL]])).toEqual([
      unread('nothing says that its rows are companies'),
    ]);
  });

  it('is not taken from a list before it that has its total', async () => {
    const other = ['Overview', ' | Cost | Fair Value', 'Trial Pension Plan | 61,200 | 94,800'];
    expect(await held([SCHEDULE, [...other, 'Total | 61,200 | 94,800']])).toEqual([
      ...BOTH,
      ADDS,
      unread('nothing says that its rows are companies'),
    ]);
  });

  it('is the company for its securities, on the next page as well', async () => {
    const securities = async (...pages: (readonly string[])[][]): Promise<string[]> => {
      const drawings = pages.map((lists) => page((p) => lists.forEach((list) => drawn(p, list))));
      const { holdings, notes } = readPaper(paperOfPdf(await pdfOf(...drawings)), {
        as: 'fund_report',
      });
      return [
        ...holdings.map(({ company, security }) => `${company}: ${security ?? ''}`),
        ...notes,
      ];
    };
    const title = [FUND, 'Quarterly Report', 'As of September 30, 2026', '($ in thousands)'];
    const first = ['Consumer', 'Trial Birch Foods, LLC', 'Common stock | 55,400 | 71,900'];
    const second = ['Healthcare', 'Trial Cedar Holdings, Inc.', 'Common stock | 61,200 | 94,800'];
    const total = 'Total investments | 126,600 | 176,700';
    const rest = ['Senior note | 10,000 | 10,000', total];
    const list = ['Schedule of Investments', HEADS, ...first, ...second];
    expect(
      await securities([title, list], [['Schedule of Investments (continued)', HEADS, ...rest]]),
    ).toEqual([
      'Trial Birch Foods, LLC: Common stock',
      'Trial Cedar Holdings, Inc.: Common stock',
      'Trial Cedar Holdings, Inc.: Senior note',
    ]);
    expect(
      await securities([title, ['Schedule of Investments', HEADS, ...first, 'Energy', ...rest]]),
    ).toEqual([unread('a row of it does not say whose security it is')]);
  });

  it('is left open where sectors have rows of their own among the companies', async () => {
    const rows = ['Healthcare | 61,200 | 94,800', CEDAR, 'Consumer | 55,400 | 71,900', BIRCH];
    expect(await held([['Schedule of Investments', HEADS, ...rows, TOTAL]])).toEqual([
      unread('some of its rows are groups and no companies'),
    ]);
  });
});

describe('a fund with one company', () => {
  const list = ['Schedule of Investments', HEADS, CEDAR];
  it('has it read with the total under it', async () => {
    expect(await held([[...list, 'Total | 61,200 | 94,800']])).toEqual([
      BOTH[0],
      'Its one row is the total it prints: 61,200 of cost and 94,800 of value (in thousands).',
    ]);
  });
  it('has it read without one, for a person to look at', async () => {
    expect(await held([list])).toEqual([loose('Trial Cedar Holdings, Inc.', '61200', '94800')]);
  });
});

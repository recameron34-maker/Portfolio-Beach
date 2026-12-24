import { describe, expect, it } from 'vitest';
import { paperOfPdf } from './paper.js';
import { readPaper } from './read.js';
import { center, left, page, pdfOf, right } from './test/papers.js';
import type { Page, PageOptions } from './test/papers.js';
import { tell } from './test/telling.js';

/** The figures of one page of a fund's report, below its head. */
const figures = async (draw: (page: Page) => void, options?: PageOptions): Promise<string[]> => {
  const sheet = page((p) => {
    p.text('Example Growth Partners III, L.P.', { size: 12 });
    p.text('Quarterly Report', { size: 11 });
    p.text('Quarter ended June 30, 2026');
    p.skip(8);
    draw(p);
  }, options);
  const told = tell(readPaper(paperOfPdf(await pdfOf(sheet))));
  expect(told.kind).toMatch(/^fund_report/);
  return told.figures;
};

const NO_TIME = 'The paper does not say whether it is for the period or since inception.';

const four = [center(110), center(240), center(370), center(500)];
const three = [left(72), left(230), left(390)];

describe('figures set as cards, row under row', () => {
  it('gives each figure the name under it, though another name stands over it', async () => {
    const read = await figures((p) => {
      p.text('Fund at a glance');
      p.text('(in $000s)');
      p.rowAt(four, ['$241,029', '$450,000', '$247,795', '$125,814'], { size: 14 });
      p.rowAt(four, ['Fund NAV', 'Commitments', 'Drawdowns to date', 'Total distributions'], {
        size: 7,
        leading: 22,
      });
      p.rowAt(four, ['11.0%', '1.48', '0.51', '0.97'], { size: 14 });
      p.rowAt(four, ['Net IRR', 'Net TVPI', 'DPI', 'RVPI'], { size: 7 });
    });
    expect(read).toEqual([
      'period_end = 2026-06-30 DATE, p1 "Quarter ended June 30, 2026"',
      'net_asset_value = 241029 USD_K, p1 "$241,029"',
      'total_commitments = 450000 USD_K, p1 "$450,000"',
      'called_to_date = 247795 USD_K, p1 "$247,795"',
      'distributed_to_date = 125814 USD_K, p1 "$125,814"',
      'net_irr = 0.110 PCT, p1 "11.0%"',
      'tvpi = 1.48, p1 "1.48"',
      'dpi = 0.51, p1 "0.51"',
      'rvpi = 0.97, p1 "0.97"',
    ]);
  });

  it('gives each figure the name over it when the names come first', async () => {
    const read = await figures((p) => {
      p.text('Amounts in USD');
      p.rowAt(four, ['Fund NAV', 'Commitments', 'Drawdowns to date', 'Total distributions']);
      p.rowAt(four, ['241,029,000', '450,000,000', '247,795,000', '125,814,000'], { leading: 22 });
      p.rowAt(four, ['Net IRR', 'Net TVPI', 'DPI', 'RVPI']);
      p.rowAt(four, ['11.0%', '1.48x', '0.51x', '0.97x']);
    });
    expect(read.slice(1)).toEqual([
      'net_asset_value = 241029000 USD, p1 "241,029,000"',
      'total_commitments = 450000000 USD, p1 "450,000,000"',
      'called_to_date = 247795000 USD, p1 "247,795,000"',
      'distributed_to_date = 125814000 USD, p1 "125,814,000"',
      'net_irr = 0.110 PCT, p1 "11.0%"',
      'tvpi = 1.48, p1 "1.48x"',
      'dpi = 0.51, p1 "0.51x"',
      'rvpi = 0.97, p1 "0.97x"',
    ]);
  });

  it('reads names under their figures that take two lines', async () => {
    const small = { size: 7, leading: 9 };
    const read = await figures((p) => {
      p.text('Amounts in USD');
      p.rowAt(three, ['1,475,000,000', '837,850,000', '205,629,000'], { size: 14 });
      p.rowAt(three, ['Capital', 'Called to date', 'Cumulative'], small);
      p.rowAt(three, ['commitments', '', 'distributions'], { size: 7, leading: 20 });
      p.rowAt(three, ['847,813,000', '1.26x', '0.25x'], { size: 14 });
      p.rowAt(three, ['Net asset value', 'Total value to', 'Distributions to'], small);
      p.rowAt(three, ['(NAV)', 'paid-in (TVPI)', 'paid-in (DPI)'], small);
      p.skip(10);
      p.text('Letter from the manager');
    });
    expect(read.slice(1)).toEqual([
      'net_asset_value = 847813000 USD, p1 "847,813,000"',
      'total_commitments = 1475000000 USD, p1 "1,475,000,000"',
      'called_to_date = 837850000 USD, p1 "837,850,000"',
      'distributed_to_date = 205629000 USD, p1 "205,629,000"',
      'tvpi = 1.26, p1 "1.26x"',
      'dpi = 0.25, p1 "0.25x"',
    ]);
  });
});

describe('a row of cards between two rows of names', () => {
  const small = { size: 8, leading: 22 };
  const pair = [center(150), center(400)];
  const second = [
    'net_asset_value = 1290504812 USD, p1 "$1,290,504,812"',
    'distributed_to_date = 101024678 USD, p1 "$101,024,678"',
  ];

  it('takes the names under it where the row before has words among its figures', async () => {
    const read = await figures((p) => {
      p.text('Amounts in USD');
      p.rowAt(four, ['Buyout', '$1,250,000,000', '2021', '24'], { size: 14 });
      p.rowAt(four, ['Strategy', 'Fund size', 'Vintage year', 'Companies'], small);
      p.rowAt(four, ['North America', '$101,024,678', '$1,290,504,812', '1.20x'], { size: 14 });
      p.rowAt(four, ['Region', 'Distributed to date', 'Net asset value', 'Net TVPI'], small);
    });
    expect(read.slice(1)).toEqual([
      second[0],
      'total_commitments = 1250000000 USD, p1 "$1,250,000,000"',
      second[1],
      'tvpi = 1.20, p1 "1.20x"',
    ]);
  });

  it('takes the names under it where those over it stand under words, or under what is not read', async () => {
    for (const first of [
      ['Fully invested', 'Not disclosed'],
      ['$1,250,000,000 CR', '$1,158,734,096 CR'],
    ]) {
      const read = await figures((p) => {
        p.text('Amounts in USD');
        p.rowAt(pair, first, { size: 14 });
        p.rowAt(pair, ['Status', 'Fund size'], small);
        p.rowAt(pair, ['$101,024,678', '$1,290,504,812'], { size: 14 });
        p.rowAt(pair, ['Distributed to date', 'Net asset value'], small);
        p.rowAt(pair, ['18.1%', '1.42x'], { size: 14 });
        p.rowAt(pair, ['Net IRR', 'Net TVPI'], small);
      });
      expect(read.slice(1)).toEqual([
        ...second,
        'net_irr = 0.181 PCT, p1 "18.1%"',
        'tvpi = 1.42, p1 "1.42x"',
      ]);
    }
  });

  it('takes those of the two that can be the names of such figures', async () => {
    const read = await figures((p) => {
      p.text('Amounts in USD');
      p.rowAt(four, ['Fund size', 'Drawdowns to date', 'Total distributions', 'NAV'], small);
      p.rowAt(four, ['$1,391,529,490', '11.3%', '1.20x', '0.09x'], { size: 14 });
      p.rowAt(four, ['NAV + distributions', 'Net IRR', 'Net TVPI', 'DPI'], small);
      p.rowAt(four, ['1.11x', '14.1%', '1.33x', '$420,000,000'], { size: 14 });
      p.rowAt(four, ['RVPI', 'Gross IRR', 'Gross TVPI', 'NAV'], small);
    });
    expect(read.slice(1)).toEqual([
      'net_asset_value = 420000000 USD, p1 "$420,000,000"',
      'net_irr = 0.113 PCT, p1 "11.3%"',
      'gross_irr = 0.141 PCT, p1 "14.1%"',
      'tvpi = 1.20, p1 "1.20x"',
      'dpi = 0.09, p1 "0.09x"',
      'rvpi = 1.11, p1 "1.11x"',
    ]);
  });

  it('is not sure where either row could be its names, and gives both', async () => {
    const read = await figures((p) => {
      p.text('Amounts in USD');
      p.rowAt(pair, ['Fund size', 'NAV'], small);
      p.rowAt(pair, ['$101,024,678', '$1,290,504,812'], { size: 14 });
      p.rowAt(pair, ['Distributed to date', 'Unfunded'], small);
      p.text('A letter from the manager follows on the next page of this report.');
      p.rowAt(pair, ['Net IRR', 'Net TVPI'], small);
      p.rowAt(pair, ['18.1%', '1.42x'], { size: 14 });
    });
    const why = (over: string, under: string): string =>
      `It stands between two names, "${over}" over it and "${under}" under it.`;
    expect(read.slice(1)).toEqual([
      `net_asset_value ?= 1290504812 USD, p1 "$1,290,504,812". ${why('NAV', 'Unfunded')}`,
      `total_commitments ?= 101024678 USD, p1 "$101,024,678". ${why('Fund size', 'Distributed to date')}`,
      'net_irr = 0.181 PCT, p1 "18.1%"',
      'tvpi = 1.42, p1 "1.42x"',
    ]);
  });

  it('ends the cards where a table with headings of its own begins', async () => {
    const read = await figures((p) => {
      p.text('Amounts in USD');
      p.rowAt(four, ['Buyout', '$1,250,000,000', '2021', '24'], { size: 14 });
      p.rowAt(four, ['Strategy', 'Fund size', 'Vintage year', 'Companies'], small);
      p.rowAt(four, ['North America', '$101,024,678', '$1,290,504,812', '1.20x'], { size: 14 });
      p.rowAt(four, ['Region', 'Distributed to date', 'Net asset value', 'Net TVPI'], small);
      p.rowAt([left(72), center(240), center(370)], ['Investment', 'Cost', 'Fair value']);
      p.rowAt([left(72), center(240), center(370)], ['Trial Cedar', '$7,000,000', '$9,000,000']);
      p.rowAt([left(72), center(240), center(370)], ['Sample Elm', '$5,000,000', '$6,000,000']);
    });
    expect(read.slice(1)).toEqual([
      second[0],
      'total_commitments = 1250000000 USD, p1 "$1,250,000,000"',
      second[1],
      'tvpi = 1.20, p1 "1.20x"',
      expect.stringMatching(/^Trial Cedar: cost \?= 7000000 USD.*value \?= 9000000 USD/),
      expect.stringMatching(/^Sample Elm: cost \?= 5000000 USD.*value \?= 6000000 USD/),
    ]);
  });

  it('leaves the headings of a table to it, though a row without a name stands over them', async () => {
    const read = await figures((p) => {
      p.text('Amounts in USD');
      p.rowAt(three, ['Sample Beach Co-Invest I', '$4,000,000', '$5,000,000']);
      p.rowAt(three, ['Fund', 'Fund size', 'NAV']);
      p.rowAt(three, ['Example Growth Partners III', '$1,250,000,000', '$1,290,504,812']);
      p.skip(20);
      p.rowAt(three, ['Net IRR', 'Net TVPI', 'DPI']);
      p.rowAt(three, ['18.1%', '1.42x', '0.09x']);
    });
    expect(read.slice(1)).toEqual([
      'net_asset_value = 1290504812 USD, p1 "Example Growth Partners III $1,250,000,000 $1,290,504,812"',
      'total_commitments = 1250000000 USD, p1 "Example Growth Partners III $1,250,000,000"',
      'net_irr = 0.181 PCT, p1 "18.1%"',
      'tvpi = 1.42, p1 "1.42x"',
      'dpi = 0.09, p1 "0.09x"',
    ]);
  });

  it('decides for all the rows of a run at once, and keeps the unit over them', async () => {
    const read = await figures((p) => {
      p.text('(in $000s)');
      p.rowAt(pair, ['Fund size', 'NAV'], small);
      p.rowAt(pair, ['$101,024', '$91,265'], { size: 14 });
      p.rowAt(pair, ['Distributed', 'Unfunded'], { size: 8, leading: 10 });
      p.rowAt(pair, ['to date', 'commitments'], small);
      p.rowAt(pair, ['18.1%', '1.42x'], { size: 14 });
      p.rowAt(pair, ['Net IRR', 'Net TVPI'], small);
    });
    expect(read.slice(1)).toEqual([
      'distributed_to_date = 101024 USD_K, p1 "$101,024"',
      'unfunded = 91265 USD_K, p1 "$91,265"',
      'net_irr = 0.181 PCT, p1 "18.1%"',
      'tvpi = 1.42, p1 "1.42x"',
    ]);
  });

  it('is not sure of any row of a run that says nothing for either side', async () => {
    const read = await figures((p) => {
      p.text('Amounts in USD');
      p.rowAt(pair, ['Fund size', 'NAV'], small);
      p.rowAt(pair, ['$1,250,000,000', '$1,290,504,812'], { size: 14 });
      p.rowAt(pair, ['Distributed to date', 'Unfunded'], small);
      p.rowAt(pair, ['$101,024,678', '$91,265,904'], { size: 14 });
      p.rowAt(pair, ['Drawdowns to date', 'Fund expenses'], small);
    });
    const why = (over: string, under: string): string =>
      `It stands between two names, "${over}" over it and "${under}" under it.`;
    expect(read.slice(1)).toEqual([
      `net_asset_value ?= 1290504812 USD, p1 "$1,290,504,812". ${why('NAV', 'Unfunded')}`,
      `total_commitments ?= 1250000000 USD, p1 "$1,250,000,000". ${why('Fund size', 'Distributed to date')}`,
      `distributed_to_date ?= 101024678 USD, p1 "$101,024,678". ${why('Distributed to date', 'Drawdowns to date')}`,
      `unfunded ?= 91265904 USD, p1 "$91,265,904". ${why('Unfunded', 'Fund expenses')}`,
    ]);
  });

  it('keeps the names over it where figures follow the names under it, or a table does', async () => {
    const figuresOver = [
      'net_asset_value = 1290504812 USD, p1 "$1,290,504,812"',
      'total_commitments = 1250000000 USD, p1 "$1,250,000,000"',
    ];
    const over = await figures((p) => {
      p.text('Amounts in USD');
      p.rowAt(pair, ['Fund size', 'NAV'], small);
      p.rowAt(pair, ['$1,250,000,000', '$1,290,504,812'], small);
      p.rowAt(pair, ['Distributed to date', 'Unfunded'], small);
      p.rowAt(pair, ['$101,024,678', '$91,265,904'], small);
    });
    expect(over.slice(1)).toEqual([
      ...figuresOver,
      second[1],
      'unfunded = 91265904 USD, p1 "$91,265,904"',
    ]);
    const table = await figures((p) => {
      p.text('Amounts in USD');
      p.rowAt(three, ['Fund size', 'Drawdowns to date', 'NAV'], small);
      p.rowAt(three, ['$1,250,000,000', '$1,158,734,096', '$1,290,504,812'], small);
      p.rowAt(three, ['Investment', 'Cost', 'Fair value'], small);
      p.rowAt(three, ['Trial Cedar Holdings', '$7,000,000', '$9,000,000']);
      p.rowAt(three, ['Sample Elm Foods', '$5,000,000', '$6,000,000']);
    });
    expect(table.slice(1)).toEqual([
      ...figuresOver,
      'called_to_date = 1158734096 USD, p1 "$1,158,734,096"',
      expect.stringMatching(/^Trial Cedar Holdings: cost \?= 7000000 USD.*value \?= 9000000 USD/),
      expect.stringMatching(/^Sample Elm Foods: cost \?= 5000000 USD.*value \?= 6000000 USD/),
    ]);
  });
});

describe('what a name set beside its figure says', () => {
  it('keeps the time a name under a figure says', async () => {
    const read = await figures((p) => {
      p.text('Amounts in USD');
      p.rowAt(three, ['775,000,000', '346,281,000', '147,343,000'], { size: 14 });
      p.rowAt(three, ['Fund size', 'Paid-in capital', 'Distributions since inception'], {
        size: 7,
      });
    });
    expect(read.slice(1)).toEqual([
      'total_commitments = 775000000 USD, p1 "775,000,000"',
      'called_to_date = 346281000 USD, p1 "346,281,000"',
      'distributed_to_date = 147343000 USD, p1 "147,343,000"',
    ]);
  });

  it('takes a long name that starts where its figure starts for the name of that figure', async () => {
    const at = [left(72), left(195), left(318), left(441)];
    const read = await figures((p) => {
      p.text('($ in millions)');
      p.rowAt(at, ['Total commitments', 'Total NAV', 'Total value', 'Net IRR'], { size: 7 });
      p.rowAt(at, ['200.0', '108.7', '130.0', '30.6%'], { size: 14, leading: 22 });
      p.rowAt(
        at,
        [
          'Total value (NAV + distributions)',
          'Gross IRR',
          'TVPI (net)',
          'Distributions / paid-in capital (DPI)',
        ],
        { size: 7 },
      );
      p.rowAt(at, ['130.0', '34.1%', '1.56x', '0.26x'], { size: 14 });
    });
    expect(read.slice(1)).toEqual([
      'net_asset_value = 108.7 USD_M, p1 "108.7"',
      'total_commitments = 200.0 USD_M, p1 "200.0"',
      'net_irr = 0.306 PCT, p1 "30.6%"',
      'gross_irr = 0.341 PCT, p1 "34.1%"',
      'tvpi = 1.56, p1 "1.56x"',
      'dpi = 0.26, p1 "0.26x"',
    ]);
  });
});

describe('names over two lines beside one another', () => {
  it('joins the halves of a name that say nothing apart, or another thing', async () => {
    const at = [center(100), center(195), center(290), center(385), center(465), center(550)];
    const small = { size: 8, leading: 10 };
    const read = await figures((p) => {
      p.text('US$ millions');
      p.rowAt(
        at,
        ['Capital', 'Cumulative', 'NAV plus', 'Net IRR since', 'Net asset', 'Total value (NAV +'],
        small,
      );
      p.rowAt(
        at,
        ['commitments', 'distributions', 'distributions', 'inception', 'value', 'distributions)'],
        small,
      );
      p.rowAt(at, ['1,425.0', '77.8', '549.2', '21.0%', '471.4', '549.2'], small);
    });
    expect(read.slice(1)).toEqual([
      'net_asset_value = 471.4 USD_M, p1 "471.4"',
      'total_commitments = 1425.0 USD_M, p1 "1,425.0"',
      'distributed_to_date = 77.8 USD_M, p1 "77.8"',
      'net_irr = 0.210 PCT, p1 "21.0%"',
    ]);
  });

  it('takes "Total LP" over "commitments" for the first half of a name', async () => {
    const at = [center(110), center(220), center(330), center(440), center(540)];
    const small = { size: 8, leading: 10 };
    const read = await figures((p) => {
      p.text('US$ millions');
      p.rowAt(at, ['Total LP', 'Capital', 'Capital', 'Net asset', ''], small);
      p.rowAt(at, ['commitments', 'called', 'distributed', 'value', 'Net IRR'], small);
      p.rowAt(at, ['1,425.0', '476.1', '77.8', '471.4', '21.0%'], small);
    });
    expect(read.slice(1)).toEqual([
      'net_asset_value = 471.4 USD_M, p1 "471.4"',
      'total_commitments = 1425.0 USD_M, p1 "1,425.0"',
      `called_to_date ?= 476.1 USD_M, p1 "476.1". ${NO_TIME}`,
      `distributed_to_date ?= 77.8 USD_M, p1 "77.8". ${NO_TIME}`,
      'net_irr = 0.210 PCT, p1 "21.0%"',
    ]);
  });

  it('takes "Total LP" alone over one of the names for no heading that is ours', async () => {
    const at = [center(110), center(220), center(330), center(440), center(540)];
    const small = { size: 8, leading: 10 };
    const sheet = page((p) => {
      p.text('Example Growth Partners III, L.P.');
      p.text('Quarterly Report');
      p.text('June 30, 2026');
      p.text('US$ millions');
      p.rowAt(at, ['Total LP'], small);
      p.rowAt(at, ['commitments', 'Uncalled', 'Net assets', 'Net IRR', 'Net TVPI'], small);
      p.rowAt(at, ['1,425.0', '476.1', '471.4', '21.0%', '1.98x'], small);
    });
    const told = tell(readPaper(paperOfPdf(await pdfOf(sheet))));
    expect(told.kind).toMatch(/^fund_report/);
    expect(told.figures.slice(1)).toEqual([
      'net_asset_value = 471.4 USD_M, p1 "471.4"',
      'total_commitments = 1425.0 USD_M, p1 "1,425.0"',
      'unfunded = 476.1 USD_M, p1 "476.1"',
      'net_irr = 0.210 PCT, p1 "21.0%"',
      'tvpi = 1.98, p1 "1.98x"',
    ]);
  });

  it('leaves "Your share" over a row of names for the heading of them all', async () => {
    const at = [center(110), center(240), center(370), center(500)];
    const sheet = page((p) => {
      p.text('Example Growth Partners III, L.P.');
      p.text('Quarterly Report');
      p.text('June 30, 2026');
      p.text('Amounts in USD');
      p.rowAt(at, ['', 'Your share', '', '']);
      p.rowAt(at, ['Commitment', 'Contributions to date', 'Distributions to date', 'NAV']);
      p.rowAt(at, ['10,000,000', '6,000,000', '1,000,000', '7,000,000']);
    });
    const told = tell(readPaper(paperOfPdf(await pdfOf(sheet))));
    expect(told.kind).toMatch(/^capital_account/);
    expect(told.figures).toContain('total_commitment = 10000000 USD, p1 "10,000,000"');
  });
});

describe('capital called under the quarter of the report', () => {
  const summary = (multiples: boolean) => (p: Page) => {
    p.text('($ in thousands)');
    p.row('', 'Q2 2026');
    p.row('Total commitments', '575,000');
    p.row('Capital drawn', '248,321');
    p.row('Distributed', '71,342');
    p.row('NAV', '332,189');
    if (!multiples) return;
    p.row('TVPI', '1.63x');
    p.row('DPI', '0.29x');
  };

  it('is since inception when the multiples say so', async () => {
    expect((await figures(summary(true))).slice(1, 5)).toEqual([
      'net_asset_value = 332189 USD_K, p1 "NAV 332,189"',
      'total_commitments = 575000 USD_K, p1 "Total commitments 575,000"',
      'called_to_date = 248321 USD_K, p1 "Capital drawn 248,321"',
      'distributed_to_date = 71342 USD_K, p1 "Distributed 71,342"',
    ]);
  });

  it('is not sure when nothing says so', async () => {
    expect((await figures(summary(false))).slice(3)).toEqual([
      `called_to_date ?= 248321 USD_K, p1 "Capital drawn 248,321". ${NO_TIME}`,
      `distributed_to_date ?= 71342 USD_K, p1 "Distributed 71,342". ${NO_TIME}`,
    ]);
  });

  it('is none of it in the account over the quarter', async () => {
    const read = await figures((p) => {
      p.text('($ in thousands)');
      p.row('', 'Q2 2026');
      p.row('Net asset value, beginning of period', '320,000');
      p.row('Capital called', '12,000');
      p.row('Distributions', '(5,000)');
      p.row('Net income', '5,189');
      p.row('Net asset value, end of period', '332,189');
      p.skip(10);
      p.row('Total commitments', '575,000');
      p.row('Unfunded commitments', '326,679');
    });
    expect(read.slice(1)).toEqual([
      'net_asset_value = 332189 USD_K, p1 "Net asset value, end of period 332,189"',
      'total_commitments = 575000 USD_K, p1 "Total commitments 575,000"',
      'unfunded = 326679 USD_K, p1 "Unfunded commitments 326,679"',
    ]);
  });
});

describe('a paper that never says what unit its amounts are in', () => {
  const summary = (first: string, second: string) => (p: Page) => {
    p.row('Total commitments', first);
    p.row('Net asset value', second);
    p.row('Net IRR', '12.0%');
  };

  it('is not sure when whole dollars would make the fund too small to be one', async () => {
    const why =
      'The paper does not name the unit of its amounts, and in whole units the largest would be only 1,250,000: they may be in thousands.';
    expect((await figures(summary('$1,250,000', '$533,204'))).slice(1, 3)).toEqual([
      `net_asset_value ?= 533204 USD, p1 "Net asset value $533,204". ${why}`,
      `total_commitments ?= 1250000 USD, p1 "Total commitments $1,250,000". ${why}`,
    ]);
  });

  it('is no surer for a multiple that is printed without its sign', async () => {
    const read = await figures((p) => {
      p.rowAt(three, ['$725,000', '$730,715', '$536,963']);
      p.rowAt(three, ['Commitments', 'Net asset value', 'Drawn'], { size: 8 });
      p.skip(12);
      p.rowAt(three, ['12.0%', '1.55', '0.19']);
      p.rowAt(three, ['Net IRR', 'TVPI multiple', 'DPI'], { size: 8 });
    });
    const why =
      'The paper does not name the unit of its amounts, and in whole units the largest would be only 730,715: they may be in thousands.';
    expect(read.slice(1, 3)).toEqual([
      `net_asset_value ?= 730715 USD, p1 "$730,715". ${why}`,
      `total_commitments ?= 725000 USD, p1 "$725,000". ${why}`,
    ]);
  });

  it('is no surer for a nought that stands apart from the other amounts', async () => {
    const read = await figures((p) => {
      p.rowAt(three, ['$182,140', '$275,000', '$199,408']);
      p.rowAt(three, ['Net asset value', 'Total commitments', 'Contributions to date'], {
        size: 8,
      });
      p.skip(12);
      p.rowAt(three, ['$0', '8.6%', '6.1%']);
      p.rowAt(three, ['Distributions to date', 'Gross IRR', 'Net IRR'], { size: 8 });
    });
    const why =
      'The paper does not name the unit of its amounts, and in whole units the largest would be only 275,000: they may be in thousands.';
    expect(read.slice(1, 4)).toEqual([
      `net_asset_value ?= 182140 USD, p1 "$182,140". ${why}`,
      `total_commitments ?= 275000 USD, p1 "$275,000". ${why}`,
      `called_to_date ?= 199408 USD, p1 "$199,408". ${why}`,
    ]);
  });

  it('is sure of amounts printed in full', async () => {
    expect((await figures(summary('$1,250,000,000', '$533,204,000'))).slice(1, 3)).toEqual([
      'net_asset_value = 533204000 USD, p1 "Net asset value $533,204,000"',
      'total_commitments = 1250000000 USD, p1 "Total commitments $1,250,000,000"',
    ]);
  });
});

describe('two returns side by side', () => {
  it('keeps the gross one gross, though "net" stands over the middle of its group', async () => {
    const at = [95, 170, 245, 320, 395, 470, 545].map(center);
    const small = { size: 8, leading: 10 };
    const read = await figures((p) => {
      p.text('US$ millions');
      p.rowAt([center(470)], ['Since inception net'], small);
      p.rowAt(
        at,
        ['Committed', 'Unfunded', 'Distributed', 'Net assets', 'IRR (gross)', 'IRR', 'DPI'],
        small,
      );
      p.rowAt(at, ['$100.0', '$56.4', '$21.6', '$64.7', '14.6%', '10.9%', '0.50x'], small);
    });
    expect(read.slice(3)).toEqual([
      `distributed_to_date ?= 21.6 USD_M, p1 "$21.6". ${NO_TIME}`,
      'unfunded = 56.4 USD_M, p1 "$56.4"',
      'net_irr = 0.109 PCT, p1 "10.9%"',
      'gross_irr = 0.146 PCT, p1 "14.6%"',
      'dpi = 0.50, p1 "0.50x"',
    ]);
  });
});

describe('a line of a fund on a card of its own', () => {
  const cards = (distributed: string, multiples: boolean) => (p: Page) => {
    p.text('Amounts in USD');
    p.rowAt(three, ['Fund size', 'Contributions to date', 'Unfunded commitments'], { size: 7 });
    p.rowAt(three, ['1,175,000,000', '721,685,792', '453,314,208'], { size: 14, leading: 22 });
    p.rowAt(three, ['Distributed', 'NAV', 'IRR (net)'], { size: 7 });
    p.rowAt(three, [distributed, '1,059,912,634', '12.7%'], { size: 14, leading: 22 });
    if (!multiples) return;
    p.rowAt(three, ['TVPI (net)', 'DPI', 'RVPI'], { size: 7 });
    p.rowAt(three, ['2.04x', '0.57x', '1.47x'], { size: 14 });
  };
  const distributed = async (draw: (p: Page) => void): Promise<string | undefined> =>
    (await figures(draw)).find((line) => line.startsWith('distributed_to_date'));

  it('is since inception when the multiples say so, wherever it stands', async () => {
    expect(await distributed(cards('414,189,373', true))).toBe(
      'distributed_to_date = 414189373 USD, p1 "414,189,373"',
    );
    expect(await distributed(cards('414,189,373', false))).toBe(
      `distributed_to_date ?= 414189373 USD, p1 "414,189,373". ${NO_TIME}`,
    );
  });

  it('is doubted alone when the multiples say otherwise', async () => {
    const read = await figures(cards('14,189,373', true));
    expect(read.filter((line) => line.includes('?='))).toEqual([
      'distributed_to_date ?= 14189373 USD, p1 "14,189,373". The paper does not say whether it is for the period or since inception, and the multiples it prints do not come out with it.',
    ]);
  });
});

describe('rows without a heading under a row of cards', () => {
  const DEBT = [
    ['Total debt', '355.0'],
    ['Cash', '45.0'],
    ['Net debt', '310.0'],
  ];
  const PEOPLE = [
    ['Customers', '423'],
    ['Number of employees', '1,240'],
  ];
  it.each([
    ['a line it knows', [...DEBT, ...PEOPLE]],
    ['a line it does not know', [...PEOPLE, ...DEBT]],
  ])('are read, though the cards say a time, when they begin with %s', async (_with, rows) => {
    const sheet = page((p) => {
      p.text('Trial Cedar Holdings, Inc.', { size: 12 });
      p.text('Quarterly Company Report', { size: 11 });
      p.text('Quarter ended June 30, 2026');
      p.text('(USD in millions)', { leading: 26 });
      const cards = [center(110), center(290), center(470)];
      p.rowAt(cards, ['LTM revenue', 'LTM Adjusted EBITDA', 'LTM capital expenditures']);
      p.rowAt(cards, ['$412.0', '$82.4', '$18.2'], { size: 14, leading: 30 });
      p.text('Other information');
      p.stops([left(72), right(560)]);
      for (const row of rows) p.row(...row);
    });
    const told = tell(readPaper(paperOfPdf(await pdfOf(sheet))));
    expect(told.figures).toEqual([
      'period_end = 2026-06-30 DATE, p1 "Quarter ended June 30, 2026"',
      'revenue_ltm = 412.0 USD_M, p1 "$412.0"',
      'ebitda_ltm = 82.4 USD_M, p1 "$82.4"',
      'net_debt = 310.0 USD_M, p1 "Net debt 310.0"',
      'cash = 45.0 USD_M, p1 "Cash 45.0"',
      'gross_debt = 355.0 USD_M, p1 "Total debt 355.0"',
      'capex_ltm = 18.2 USD_M, p1 "$18.2"',
      'headcount = 1240 COUNT, p1 "Number of employees 1,240"',
    ]);
    expect(told.checks).toEqual([
      'yes Debt less cash: 355.0 of debt - 45.0 of cash = 310.0, as the net debt says (in millions).',
    ]);
  });
});

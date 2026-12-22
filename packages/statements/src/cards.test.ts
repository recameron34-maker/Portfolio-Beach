import { describe, expect, it } from 'vitest';
import { paperOfPdf } from './paper.js';
import { readPaper } from './read.js';
import { center, left, page, pdfOf } from './test/papers.js';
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

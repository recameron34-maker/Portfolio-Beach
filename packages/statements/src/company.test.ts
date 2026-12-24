import { describe, expect, it } from 'vitest';
import { paperOfPdf } from './paper.js';
import { readPaper } from './read.js';
import { center, left, page, pdfOf, right } from './test/papers.js';
import type { Page, PageOptions } from './test/papers.js';
import { tell } from './test/telling.js';
import type { Told } from './test/telling.js';

interface Options extends PageOptions {
  /** The time in its title. */
  time?: string;
}
const SEPTEMBER: Options = { time: 'Quarter ended September 30, 2026' };

/** One page of a company's report, below its head. */
const read = async (draw: (page: Page) => void, options?: Options): Promise<Told> => {
  const sheet = page((p) => {
    p.text('Portfolio company: Trial Cedar Holdings, Inc.');
    p.text('Quarterly Report', { size: 11 });
    p.text(options?.time ?? 'Quarter ended March 31, 2026');
    p.skip(8);
    draw(p);
  }, options);
  const told = tell(readPaper(paperOfPdf(await pdfOf(sheet))));
  expect(told.kind).toMatch(/^company_report/);
  return told;
};
/** Its figures without the paper's own time. */
const figures = async (draw: (page: Page) => void, options?: Options): Promise<string[]> =>
  (await read(draw, options)).figures.slice(1);

const small = { size: 7 };
const large = { size: 14, leading: 20 };

describe('last year\u2019s figure on a card of its own', () => {
  it('is last year\u2019s when the name under it says so', async () => {
    const at = [center(120), center(300), center(480)];
    const said = await figures((p) => {
      p.text('Financial performance');
      p.text('(USD in millions)');
      p.rowAt(at, ['$63.2', '$9.0', '$67.9'], large);
      p.rowAt(at, ['LTM revenue', 'LTM Adjusted EBITDA', 'LTM revenue (prior year)'], {
        ...small,
        leading: 22,
      });
      p.rowAt(at, ['$8.1'], large);
      p.rowAt(at, ['Prior year LTM Adjusted EBITDA'], small);
    });
    expect(said).toEqual([
      'revenue_ltm = 63.2 USD_M, p1 "$63.2"',
      'ebitda_ltm = 9.0 USD_M, p1 "$9.0"',
      'revenue_ltm_prior_year = 67.9 USD_M, p1 "$67.9"',
      'ebitda_ltm_prior_year = 8.1 USD_M, p1 "$8.1"',
    ]);
  });
});

describe('our investment in one line of names over one of figures', () => {
  const at = [right(152), right(255), right(357), right(460), right(562)];
  const revenue = (p: Page): void => {
    p.row('', 'LTM March 2026');
    p.row('Revenue', '248.5');
    p.row('EBITDA', '32.3');
    p.skip(10);
  };

  it('is read beside the day of the investment, which is nobody\u2019s name', async () => {
    const said = await figures((p) => {
      p.text('(USD in millions)');
      revenue(p);
      p.text('Valuation summary');
      p.rowAt(at, ['Initial investment', 'Total cost', 'Realized proceeds', 'Fair value', 'MOIC']);
      p.rowAt(at, ['03/2022', '$27.7', '$0.0', '$69.0', '2.49x']);
    });
    expect(said.slice(2)).toEqual([
      'fund_fair_value = 69.0 USD_M, p1 "$69.0"',
      'fund_cost = 27.7 USD_M, p1 "$27.7"',
    ]);
  });

  it('is read when "Fair value" alone names the value', async () => {
    const three = [right(224), right(388), right(552)];
    const said = await figures((p) => {
      p.text('(USD in millions)');
      revenue(p);
      p.text('Investment summary');
      p.rowAt(three, ['Total cost', 'Fair value', 'Multiple of cost']);
      p.rowAt(three, ['$83.8', '$157.2', '1.88x']);
    });
    expect(said.slice(2)).toEqual([
      'fund_fair_value = 157.2 USD_M, p1 "$157.2"',
      'fund_cost = 83.8 USD_M, p1 "$83.8"',
    ]);
  });
});

describe('our investment on a page of its own', () => {
  it.each(['Investment date', 'Date of investment', 'Acquired', 'Closing date'])(
    'is read beside "%s", which asks for no answer of its own',
    async (first) => {
      const at = [right(158), right(257), right(355), right(454), right(552)];
      const front = page((p) => {
        p.text('Quarterly Report', { size: 11 });
        p.text('Quarter ended March 31, 2026');
        p.text('Portfolio company: Trial Cedar Holdings, Inc.');
        p.text('(US$ m)');
        p.row('LTM revenue', '763.27');
        p.row('LTM EBITDA', '151.19');
      });
      const back = page((p) => {
        p.text('Trial Cedar Holdings, Inc.', { size: 11 });
        p.text('Investment overview');
        p.text('(US$ m)');
        const names = [first, 'Investment cost', 'Realized proceeds', 'Fair value', 'MOIC'];
        p.rowAt(at, names, { size: 8 });
        p.rowAt(at, ['03/2022', '$404.17', '$0.00', '$835.95', '2.07x']);
      });
      const told = tell(readPaper(paperOfPdf(await pdfOf(front, back))));
      expect(told.figures.slice(3)).toEqual([
        'fund_fair_value = 835.95 USD_M, p2 "$835.95"',
        'fund_cost = 404.17 USD_M, p2 "$404.17"',
      ]);
    },
  );
});

describe('our investment under the columns of another table', () => {
  it('starts a table with the names over its row, the day of the deal among them', async () => {
    const said = await figures((p) => {
      p.text('US$ millions');
      p.row('LTM revenue', '$723.5');
      p.row('LTM EBITDA', '$206.7');
      p.text('Capital structure');
      const two = [left(72), right(430), right(552)];
      p.rowAt(two, ['', 'March 31, 2026', 'December 31, 2025']);
      p.rowAt(two, ['Enterprise value', '$2,272.3', '$2,181.4']);
      p.rowAt(two, ['Net debt', '$1,036.3', '$1,085.8']);
      p.rowAt(two, ['Equity value', '$1,236.0', '$1,095.6']);
      p.text('Our investment');
      p.text('US$ millions');
      const five = [right(132), right(237), right(342), right(447), right(552)];
      const names = ['Investment date', 'Cost basis', 'Proceeds received', 'Fund fair value'];
      p.rowAt(five, [...names, 'MOIC'], { size: 8 });
      p.rowAt(five, ['03/2022', '$283.3', '$0.0', '$441.3', '1.56x']);
    });
    expect(said.slice(2)).toEqual([
      'enterprise_value = 2272.3 USD_M, p1 "Enterprise value $2,272.3"',
      'net_debt = 1036.3 USD_M, p1 "Net debt $1,036.3"',
      'total_equity = 1236.0 USD_M, p1 "Equity value $1,236.0"',
      'fund_fair_value = 441.3 USD_M, p1 "$441.3"',
      'fund_cost = 283.3 USD_M, p1 "$283.3"',
    ]);
  });
});

describe('two labels with their figures in one row', () => {
  const pairs = [left(54), right(286), left(310), right(540)];

  it('start a table of their own under columns of quarters', async () => {
    const at = [left(54), right(400), right(470), right(540)];
    const said = await figures((p) => {
      p.text('(in US dollars)');
      p.rowAt(at, ['', 'Q1 2026', 'Q1 2025', 'LTM Q1 2026']);
      p.rowAt(at, ['Net revenue', '240,332,942', '183,223,828', '859,852,487']);
      p.rowAt(at, ['EBITDA', '32,349,341', '27,110,618', '127,586,689']);
      p.skip(10);
      p.text('Valuation summary', { x: 54 });
      p.rowAt(pairs, ['Cost basis', '61,480,269', 'Investment fair value', '117,938,691']);
      p.rowAt(pairs, ['Fund ownership', '14.5%']);
    });
    expect(said.slice(2)).toEqual([
      'sponsor_ownership_pct = 0.145 PCT, p1 "Fund ownership 14.5%"',
      'fund_fair_value = 117938691 USD, p1 "Investment fair value 117,938,691"',
      'fund_cost = 61480269 USD, p1 "Cost basis 61,480,269"',
    ]);
  });

  it('are not of the day the investment was made, though that stands over the second', async () => {
    const at = [left(54), right(440), right(540)];
    const said = await figures((p) => {
      p.text('(in US dollars)');
      p.rowAt(at, ['', 'Q1 2026', 'At closing']);
      p.rowAt(at, ['TEV', '1,610,157,429', '1,545,751,132']);
      p.rowAt(at, ['Net debt', '518,505,460', '553,061,088']);
      p.rowAt(at, ['Total equity value', '1,091,651,969', '992,690,044']);
      p.skip(10);
      p.text('Valuation summary', { x: 54 });
      p.rowAt(pairs, ['Date of investment', '03/2022', 'Invested capital', '95,538,602']);
      p.rowAt(pairs, ['Realized proceeds', '0', 'Unrealized value', '196,497,354']);
      p.rowAt(pairs, ['Gross MOIC', '2.06x']);
    });
    expect(said.slice(3)).toEqual([
      'fund_fair_value = 196497354 USD, p1 "Unrealized value 196,497,354"',
      'fund_cost = 95538602 USD, p1 "Invested capital 95,538,602"',
    ]);
  });

  it('start a table with the day of the deal, though the first figures end by a column above', async () => {
    const at = [left(54), right(294), right(376), right(458), right(540)];
    const said = await figures((p) => {
      p.text('($ in thousands)');
      p.rowAt(at, ['', '', '', 'Twelve months ended', 'Twelve months ended'], { size: 7 });
      p.rowAt(at, ['', 'YTD Mar-26', 'YTD Mar-25', 'March 31, 2026', 'March 31, 2025'], {
        size: 7,
      });
      p.rowAt(at, ['Sales', '355,614', '387,778', '1,355,614', '1,387,778']);
      p.rowAt(at, ['EBITDA', '75,600', '65,889', '175,600', '165,889']);
      p.skip(10);
      p.text('Position', { x: 54 });
      p.rowAt(pairs, ['Date of investment', '03/2022', 'Invested capital', '482,131']);
      p.rowAt(pairs, ['Realized proceeds', '0', 'Fair value of investment', '1,255,530']);
      p.rowAt(pairs, ['MOIC', '2.60x']);
    });
    expect(said).toEqual([
      'revenue_ltm = 1355614 USD_K, p1 "Sales 355,614 387,778 1,355,614"',
      'ebitda_ltm = 175600 USD_K, p1 "EBITDA 75,600 65,889 175,600"',
      'revenue_ltm_prior_year = 1387778 USD_K, p1 "Sales 355,614 387,778 1,355,614 1,387,778"',
      'ebitda_ltm_prior_year = 165889 USD_K, p1 "EBITDA 75,600 65,889 175,600 165,889"',
      'fund_fair_value = 1255530 USD_K, p1 "Fair value of investment 1,255,530"',
      'fund_cost = 482131 USD_K, p1 "Invested capital 482,131"',
    ]);
  });

  it('cut no row of the table above them in two', async () => {
    const at = [left(54), right(286), right(349), right(413), right(476), right(540)];
    const said = await figures((p) => {
      p.text('($ in millions)');
      p.rowAt(at, ['', 'Q1 2026', 'Q4 2025', 'Q3 2025', 'Q2 2025', 'LTM Q1 2026']);
      p.rowAt(at, ['Revenue', '14.69', '15.21', '14.40', '14.72', '59.02']);
      p.rowAt(at, ['EBITDA', '2.04', '2.19', '2.20', '2.27', '8.70']);
      p.text('Investment overview', { x: 54 });
      p.rowAt(pairs, ['Fund ownership', '50.1%', 'Cost basis', '31.29']);
      p.rowAt(pairs, ['Unrealized value', '32.55', 'MOIC', '1.04x']);
    });
    expect(said).toEqual([
      'revenue_ltm = 59.02 USD_M, p1 "Revenue 14.69 15.21 14.40 14.72 59.02"',
      'ebitda_ltm = 8.70 USD_M, p1 "EBITDA 2.04 2.19 2.20 2.27 8.70"',
      'sponsor_ownership_pct = 0.501 PCT, p1 "Fund ownership 50.1%"',
      'fund_fair_value = 32.55 USD_M, p1 "Unrealized value 32.55"',
      'fund_cost = 31.29 USD_M, p1 "Cost basis 31.29"',
    ]);
  });
});

describe('months counted in figures', () => {
  const at = [left(72), right(400), right(520)];

  it('are a quarter and nine months, and no twelve of them', async () => {
    const said = await figures((p) => {
      p.text('($ in millions)');
      p.rowAt(at, ['', '3 Months Ended', '9 Months Ended']);
      p.rowAt(at, ['', '9/30/2026', '9/30/2026']);
      p.rowAt(at, ['Revenue', '45.2', '131.7']);
      p.rowAt(at, ['EBITDA', '9.1', '26.0']);
    }, SEPTEMBER);
    expect(said).toEqual([
      'revenue_ltm: none, p1 "Revenue 45.2". The paper gives revenue for the quarter and not for twelve months.',
      'ebitda_ltm: none, p1 "EBITDA 9.1". The paper gives EBITDA for the quarter and not for twelve months.',
    ]);
  });

  it.each([
    ['3 Months Ended', 'the quarter'],
    ['9 Months Ended', 'the year to date'],
  ])('are no twelve of them where "%s" stands over the only column', async (words, time) => {
    const said = await figures((p) => {
      p.text('($ in millions)');
      p.row('', words);
      p.row('', 'September 30, 2026');
      p.row('Revenue', '45.2');
      p.row('EBITDA', '9.1');
    }, SEPTEMBER);
    expect(said).toEqual([
      `revenue_ltm: none, p1 "Revenue 45.2". The paper gives revenue for ${time} and not for twelve months.`,
      `ebitda_ltm: none, p1 "EBITDA 9.1". The paper gives EBITDA for ${time} and not for twelve months.`,
    ]);
  });

  it('are the twelve months where they say so, beside a month and a quarter', async () => {
    const four = [left(72), right(300), right(380), right(460), right(540)];
    const said = await figures((p) => {
      p.text('($ in millions)');
      p.rowAt(four, ['', 'Month', '3 Months Ended', '9 Months Ended', '12 Months Ended'], small);
      p.rowAt(four, ['Revenue', '15.4', '45.2', '131.7', '174.9']);
      p.rowAt(four, ['EBITDA', '3.2', '9.1', '26.0', '34.6']);
    }, SEPTEMBER);
    expect(said).toEqual([
      'revenue_ltm = 174.9 USD_M, p1 "Revenue 15.4 45.2 131.7 174.9"',
      'ebitda_ltm = 34.6 USD_M, p1 "EBITDA 3.2 9.1 26.0 34.6"',
    ]);
  });
});

describe('the year to date of a company', () => {
  const none = [
    'revenue_ltm: none, p1 "Revenue 130.4". The paper gives revenue for the year to date and not for twelve months.',
    'ebitda_ltm: none, p1 "EBITDA 26.1". The paper gives EBITDA for the year to date and not for twelve months.',
  ];
  const results = (p: Page, over: string | null): void => {
    p.text('($ in millions)');
    if (over !== null) p.row('', over);
    p.row('Revenue', '130.4');
    p.row('EBITDA', '26.1');
  };

  it.each([
    'Year to date September 30, 2026',
    'Year-to-date ended September 30, 2026',
    'Year to date September 2026',
    'YTD Q3 2026',
    'YTD Sep-26',
  ])('is no twelve months under "%s"', async (words) => {
    expect(await figures((p) => results(p, words), SEPTEMBER)).toEqual(none);
  });

  it('is asked about where only the title says it', async () => {
    const time = 'Year to date September 30, 2026';
    const why = 'The paper does not say that it is for twelve months.';
    expect(await figures((p) => results(p, null), { time })).toEqual([
      `revenue_ltm ?= 130.4 USD_M, p1 "Revenue 130.4". ${why}`,
      `ebitda_ltm ?= 26.1 USD_M, p1 "EBITDA 26.1". ${why}`,
    ]);
  });

  it('leaves the twelve months to the column that is of them', async () => {
    const at = [left(72), right(400), right(540)];
    const said = await figures((p) => {
      p.text('($ in millions)');
      p.rowAt(at, ['', 'Year to date Sep 30, 2026', 'LTM Sep 30, 2026']);
      p.rowAt(at, ['Revenue', '130.4', '171.9']);
      p.rowAt(at, ['EBITDA', '26.1', '35.0']);
    }, SEPTEMBER);
    expect(said).toEqual([
      'revenue_ltm = 171.9 USD_M, p1 "Revenue 130.4 171.9"',
      'ebitda_ltm = 35.0 USD_M, p1 "EBITDA 26.1 35.0"',
    ]);
  });
});

describe('a capital table under the results of the company', () => {
  it('is of two days, though both of them say "As of"', async () => {
    const at = [left(72), right(400), right(540)];
    const said = await figures((p) => {
      p.text('(USD)');
      p.row('LTM revenue', '275,919,800');
      p.row('LTM EBITDA', '56,958,250');
      p.skip(8);
      p.text('Capitalization');
      p.rowAt(at, ['', 'As of March 31, 2026', 'As of December 31, 2025']);
      p.rowAt(at, ['Cash balance', '39,751,899', '31,801,519']);
      p.rowAt(at, ['Total debt', '185,196,510', '190,752,405']);
      p.rowAt(at, ['Net debt', '145,444,611', '158,950,886']);
    });
    expect(said.slice(2)).toEqual([
      'net_debt = 145444611 USD, p1 "Net debt 145,444,611"',
      'cash = 39751899 USD, p1 "Cash balance 39,751,899"',
      'gross_debt = 185196510 USD, p1 "Total debt 185,196,510"',
    ]);
  });

  it.each(['Multiple of EBITDA', 'Turns', '% of total'])(
    'starts under words over its columns that say nothing known: "Amount | %s"',
    async (second) => {
      const at = [left(72), right(440), right(540)];
      const said = await figures((p) => {
        p.text('(US$ m)');
        p.rowAt(at, ['', 'LTM March 2025', 'LTM March 2026']);
        p.rowAt(at, ['Sales', '543.8', '538.5']);
        p.rowAt(at, ['EBITDA', '182.8', '186.4']);
        p.skip(8);
        p.text('Capitalisation and leverage');
        // Its columns stand a little beside those above.
        const own = [left(72), right(435), right(540)];
        p.rowAt(own, ['', 'Amount', second]);
        // The first row has nothing under the second of the two.
        p.rowAt(own, ['Less: cash and cash equivalents', '(26.9)', '']);
        p.rowAt(own, ['Total debt', '779.0', '4.2x']);
        p.rowAt(own, ['Net debt', '752.1', '4.0x']);
        p.rowAt(own, ['Total equity value', '1,211.5', '6.5x']);
        p.rowAt(own, ['Enterprise value', '1,963.6', '10.5x']);
      });
      expect(said.slice(4)).toEqual([
        'enterprise_value = 1963.6 USD_M, p1 "Enterprise value 1,963.6"',
        'net_debt = 752.1 USD_M, p1 "Net debt 752.1"',
        'cash = 26.9 USD_M, p1 "Less: cash and cash equivalents (26.9)"',
        'total_equity = 1211.5 USD_M, p1 "Total equity value 1,211.5"',
        'gross_debt = 779.0 USD_M, p1 "Total debt 779.0"',
      ]);
    },
  );
});

describe('a fair value that does not say of what', () => {
  const valuation = (...rows: [string, string][]): Promise<string[]> =>
    figures((p) => {
      p.text('USD in millions');
      p.row('LTM revenue', '763.2');
      p.row('LTM EBITDA', '151.1');
      p.skip(10);
      p.text('Valuation');
      for (const [name, value] of rows) p.row(name, value);
    });

  it('is our investment\u2019s beside what it cost, and not sure alone', async () => {
    expect((await valuation(['Cost', '404.1'], ['Fair value', '835.9'])).slice(2)).toEqual([
      'fund_fair_value = 835.9 USD_M, p1 "Fair value 835.9"',
      'fund_cost = 404.1 USD_M, p1 "Cost 404.1"',
    ]);
    expect((await valuation(['Fair value', '835.9'])).slice(2)).toEqual([
      'fund_fair_value ?= 835.9 USD_M, p1 "Fair value 835.9". The paper says "Fair value" and not of what.',
    ]);
  });
});

describe('a year alone over a column', () => {
  const at = [left(72), right(350), right(445), right(540)];
  const years = async (day: string, ...heads: string[]): Promise<string[]> => {
    const sheet = page((p) => {
      p.text('Portfolio company: Trial Cedar Holdings, Inc.');
      p.text('Quarterly Report', { size: 11 });
      p.text(day);
      p.text('($ in thousands)');
      p.rowAt(at, ['', ...heads]);
      p.rowAt(at, ['Sales', '1,067,212', '1,206,151', '1,212,741']);
      p.rowAt(at, ['Adjusted EBITDA', '119,879', '123,424', '136,226']);
    });
    return tell(readPaper(paperOfPdf(await pdfOf(sheet)))).figures.slice(1);
  };

  it('is the twelve months of that year when the paper ends with the year', async () => {
    const read = [
      'revenue_ltm = 1212741 USD_K, p1 "Sales 1,067,212 1,206,151 1,212,741"',
      'ebitda_ltm = 136226 USD_K, p1 "Adjusted EBITDA 119,879 123,424 136,226"',
      'revenue_ltm_prior_year = 1206151 USD_K, p1 "Sales 1,067,212 1,206,151"',
      'ebitda_ltm_prior_year = 123424 USD_K, p1 "Adjusted EBITDA 119,879 123,424"',
    ];
    expect(await years('December 31, 2025', '2023A', '2024A', 'LTM Dec 2025')).toEqual(read);
    expect(await years('December 31, 2025', '2023', '2024', '2025')).toEqual(read);
  });

  it.each([['2026B'], ['2026 B']])(
    'is told from the plan "%s", which is no amount',
    async (plan) => {
      const stops = [left(72), right(300), right(380), right(460)];
      const sheet = page((p) => {
        p.text('Portfolio company: Trial Cedar Holdings, Inc.');
        p.text('Quarterly Report', { size: 11 });
        p.text('December 31, 2026 (USD in thousands)');
        p.rowAt(stops, ['', '2025', '2026', plan]);
        p.rowAt(stops, ['Net revenue', '160,100', '184,200', '190,000']);
        p.rowAt(stops, ['Adjusted EBITDA', '30,200', '36,900', '38,000']);
      });
      expect(tell(readPaper(paperOfPdf(await pdfOf(sheet)))).figures.slice(1)).toEqual([
        'revenue_ltm = 184200 USD_K, p1 "Net revenue 160,100 184,200"',
        'ebitda_ltm = 36900 USD_K, p1 "Adjusted EBITDA 30,200 36,900"',
        'revenue_ltm_prior_year = 160100 USD_K, p1 "Net revenue 160,100"',
        'ebitda_ltm_prior_year = 30200 USD_K, p1 "Adjusted EBITDA 30,200"',
      ]);
    },
  );

  it('is not the twelve months a year ago when it does not', async () => {
    expect(await years('September 30, 2026', '2024A', '2025A', 'LTM Sep 2026')).toEqual([
      'revenue_ltm = 1212741 USD_K, p1 "Sales 1,067,212 1,206,151 1,212,741"',
      'ebitda_ltm = 136226 USD_K, p1 "Adjusted EBITDA 119,879 123,424 136,226"',
    ]);
  });
});

describe('twelve months over the last of several narrow columns', () => {
  it('stand over the one they are set over, and not over the one they hang into', async () => {
    const at = [left(54), right(286), right(349), right(413), right(476), right(540)];
    const said = await figures((p) => {
      p.text('($ in millions)');
      p.rowAt([right(540)], ['Twelve months ended'], { size: 8 });
      p.rowAt(at, ['', 'Q1 FY26', 'Q1 FY25', 'YTD 2026', 'YTD 2025', 'March 31, 2026'], {
        size: 7,
      });
      p.rowAt(at, ['Revenue', '14.69', '15.21', '14.69', '15.21', '56.52']);
      p.rowAt(at, ['Adj. EBITDA', '2.04', '2.19', '2.04', '2.19', '8.77']);
    });
    expect(said).toEqual([
      'revenue_ltm = 56.52 USD_M, p1 "Revenue 14.69 15.21 14.69 15.21 56.52"',
      'ebitda_ltm = 8.77 USD_M, p1 "Adj. EBITDA 2.04 2.19 2.04 2.19 8.77"',
    ]);
  });
});

describe('a company that closes its year in another month than December', () => {
  /** What a report of a day says of sales and net debt under some columns. */
  const under = async (
    day: string,
    columns: string,
    sales: string,
    debt: string,
  ): Promise<string[]> => {
    const names = columns.split(' | ');
    const at = [left(72), ...names.map((_, index) => right(260 + index * 80))];
    const sheet = page((p) => {
      p.text('Portfolio company: Trial Birch Foods, LLC');
      p.text('Quarterly Report', { size: 11 });
      for (const line of day.split(' | ')) p.text(line);
      p.text('(USD in thousands)');
      p.rowAt(at, ['', ...names]);
      p.rowAt(at, ['Net revenue', ...sales.split(' ')]);
      p.rowAt(at, ['Net debt', ...debt.split(' ')]);
    });
    return tell(readPaper(paperOfPdf(await pdfOf(sheet)))).figures.slice(1);
  };
  const OTHER_YEAR =
    'The paper gives revenue for twelve months that end on another day than its own.';
  const OTHER_DAY = 'The paper gives it for another day than its own.';
  const ownYear = (name: string, day: string): string =>
    `The company counts in years of its own: "${name}" is taken to end on ${day}.`;

  it('has no twelve months in a year that ended before the quarter', async () => {
    const day = 'December 31, 2026';
    const quarter = ownYear('Q2 FY27', 'Dec 31, 2026');
    expect(
      await under(day, 'FY25 | FY26 | Q2 FY27', '70,000 80,000 23,000', '39,000 36,500 34,000'),
    ).toEqual([
      `revenue_ltm: none, p1 "Net revenue 70,000 80,000". ${OTHER_YEAR}`,
      `net_debt ?= 34000 USD_K, p1 "Net debt 39,000 36,500 34,000". ${quarter}`,
    ]);
    expect(
      await under(
        day,
        'FY25 | FY26 | Q2 FY27 | LTM Dec-26',
        '70,000 80,000 23,000 86,000',
        '39,000 36,500 34,000 34,000',
      ),
    ).toEqual([
      'revenue_ltm = 86000 USD_K, p1 "Net revenue 70,000 80,000 23,000 86,000"',
      'net_debt = 34000 USD_K, p1 "Net debt 39,000 36,500 34,000 34,000"',
    ]);
  });

  it.each([
    ['The fiscal year of the company ends June 30.', 'FY2025 | FY2026'],
    ['Fiscal year end: 30 June', '2025A | 2026A'],
    ['FYE June', 'Fiscal 2025 | Fiscal 2026'],
  ])('is taken at its own word for its last month: %s', async (word, columns) => {
    expect(
      await under(`December 31, 2026 | ${word}`, columns, '70,000 80,000', '39,000 36,500'),
    ).toEqual([
      `revenue_ltm: none, p1 "Net revenue 70,000 80,000". ${OTHER_YEAR}`,
      `net_debt: none, p1 "Net debt 39,000 36,500". ${OTHER_DAY}`,
    ]);
  });

  it('has them in the year that ends with the quarter, and that is looked at', async () => {
    expect(
      await under(
        'June 30, 2026',
        'FY25 | FY26 | Q4 FY26',
        '80,000 90,000 23,000',
        '39,000 36,500 36,500',
      ),
    ).toEqual([
      `revenue_ltm ?= 90000 USD_K, p1 "Net revenue 80,000 90,000". ${ownYear('FY26', 'Jun 30, 2026')}`,
      `revenue_ltm_prior_year ?= 80000 USD_K, p1 "Net revenue 80,000". ${ownYear('FY25', 'Jun 30, 2025')}`,
      `net_debt ?= 36500 USD_K, p1 "Net debt 39,000 36,500". ${ownYear('FY26', 'Jun 30, 2026')}`,
    ]);
  });

  it('may have a year of another figure than the twelve months it is asked for', async () => {
    expect(
      await under(
        'December 31, 2026',
        'FY25 | FY26 | LTM Dec-26',
        '70,000 80,000 86,000',
        '39,000 34,000 34,000',
      ),
    ).toEqual([
      'revenue_ltm ?= 86000 USD_K, p1 "Net revenue 70,000 80,000 86,000". The paper also has "Net revenue 70,000 80,000".',
      'net_debt = 34000 USD_K, p1 "Net debt 39,000 34,000"',
    ]);
  });

  it('is told from one whose year ends in December', async () => {
    expect(
      await under(
        'December 31, 2026',
        'FY25 | FY26 | Q4 FY26 | FY27B',
        '70,000 80,000 21,000 85,000',
        '39,000 34,000 34,000 30,000',
      ),
    ).toEqual([
      'revenue_ltm = 80000 USD_K, p1 "Net revenue 70,000 80,000"',
      'revenue_ltm_prior_year = 70000 USD_K, p1 "Net revenue 70,000"',
      'net_debt = 34000 USD_K, p1 "Net debt 39,000 34,000"',
    ]);
  });

  it('says that figures are there when nothing tells which day they are of', async () => {
    expect(await under('June 30, 2026', 'FY25 | FY26', '80,000 90,000', '39,000 36,500')).toEqual([
      `revenue_ltm: none, p1 "Net revenue 80,000 90,000". ${OTHER_YEAR}`,
      `net_debt: none, p1 "Net debt 39,000 36,500". ${OTHER_DAY}`,
    ]);
  });
});

describe('what else the words around a figure say', () => {
  /** A report on the year 2026, with some lines under some columns. */
  const report = async (draw: (page: Page) => void): Promise<string[]> => {
    const sheet = page((p) => {
      p.text('Portfolio company: Trial Birch Foods, LLC');
      p.text('Quarterly Report', { size: 11 });
      p.text('December 31, 2026');
      p.text('(USD in thousands)');
      draw(p);
    });
    return tell(readPaper(paperOfPdf(await pdfOf(sheet)))).figures.slice(1);
  };
  const under = (columns: string, sales: string, debt: string): Promise<string[]> => {
    const names = columns.split(' | ');
    const at = [left(72), ...names.map((_, index) => right(290 + index * 100))];
    return report((p) => {
      p.rowAt(at, ['', ...names]);
      p.rowAt(at, ['Net revenue', ...sales.split(' ')]);
      p.rowAt(at, ['Net debt', ...debt.split(' ')]);
    });
  };

  it.each([
    ...['FY26 Budget', 'FY26 Bud', 'FY26 Bud.', 'FY26 Fcst', 'FY26 F\u2019cast', 'FY26 Proj.'],
    ...['FY26 Est.', '2026 AOP', '2026 LE', '2026 Base Case', '2026 Underwriting Case'],
    ...['2026 Management Case', 'FY26 Reforecast', '2026 Guidance'],
  ])('says that a plan is there and answers none: "%s"', async (plan) => {
    const PLAN = 'The paper gives a plan for it and not what it was.';
    expect(await under(`FY25 | ${plan}`, '70,000 80,000', '39,000 34,000')).toEqual([
      `revenue_ltm: none, p1 "Net revenue 70,000 80,000". ${PLAN}`,
      'revenue_ltm_prior_year = 70000 USD_K, p1 "Net revenue 70,000"',
      `net_debt: none, p1 "Net debt 39,000 34,000". ${PLAN}`,
    ]);
  });

  it.each(['FY26 Var', 'FY26 Var.', 'FY26 Chg.', 'FY26 Fav/(Unfav)', 'FY26 Better/(Worse)'])(
    'takes no change for a figure: "%s"',
    async (change) => {
      expect(await under(`FY26 | ${change}`, '80,000 1,200', '34,000 (900)')).toEqual([
        'revenue_ltm = 80000 USD_K, p1 "Net revenue 80,000"',
        'net_debt = 34000 USD_K, p1 "Net debt 34,000"',
      ]);
    },
  );

  it.each([
    ...['FY26 Pro Forma', 'LTM Dec-26 PF', 'FY26 Run-rate', 'FY26 Covenant', 'Northern Region'],
    ...['FY26 Constant Currency', 'Peer Median'],
  ])('is not sure under words it does not know, and names them: "%s"', async (words) => {
    const WORDS = `The words over it say more than is known here: "${words}".`;
    const [sales, debt] = await under(words, '80,000', '34,000');
    expect(sales).toMatch(/^revenue_ltm \?= 80000 USD_K, p1 "Net revenue 80,000"\. /);
    expect(sales).toContain(WORDS);
    expect(debt).toBe(`net_debt ?= 34000 USD_K, p1 "Net debt 34,000". ${WORDS}`);
  });

  it.each([
    ['FY26 PF | FY26', '88,000 80,000', '36,000 34,000', '88,000 80,000', '36,000 34,000'],
    ['FY26 Actual | FY26 Covenant', '80,000 60,000', '34,000 50,000', '80,000', '34,000'],
    ['FY26A | FY26 Sponsor', '80,000 60,000', '34,000 50,000', '80,000', '34,000'],
  ])('takes the column it knows beside one it does not: %s', async (columns, ...rows) => {
    const [sales = '', debt = '', ...quotes] = rows;
    expect(await under(columns, sales, debt)).toEqual([
      `revenue_ltm = 80000 USD_K, p1 "Net revenue ${quotes[0] ?? ''}"`,
      `net_debt = 34000 USD_K, p1 "Net debt ${quotes[1] ?? ''}"`,
    ]);
  });

  it.each([
    ...['Trial Birch Foods', 'Birch', 'Company', 'Consolidated', 'Group total', 'Actual'],
    ...['Key figures', 'Financial summary', 'Unaudited', 'Amount'],
  ])('knows the company and the names of tables over a column: "%s"', async (words) => {
    const [, debt] = await under(words, '80,000', '34,000');
    expect(debt).toBe('net_debt = 34000 USD_K, p1 "Net debt 34,000"');
  });

  it('is not sure of the first of its segments where they have no total', async () => {
    const RETAIL = 'The words over it say more than is known here: "Retail".';
    expect(await under('Retail | Wholesale', '45,000 35,000', '20,000 14,000')).toEqual([
      `revenue_ltm ?= 45000 USD_K, p1 "Net revenue 45,000". The paper also has "Net revenue 45,000 35,000". The paper does not say that it is for twelve months. ${RETAIL}`,
      `net_debt ?= 20000 USD_K, p1 "Net debt 20,000". The paper also has "Net debt 20,000 14,000". ${RETAIL}`,
    ]);
  });

  it('takes the total of its segments, of the time the paper is titled with', async () => {
    const at = [left(72), right(290), right(390), right(490)];
    const said = await report((p) => {
      p.text('Twelve months ended December 31, 2026');
      p.rowAt(at, ['', 'Retail', 'Wholesale', 'Total']);
      p.rowAt(at, ['Net revenue', '45,000', '35,000', '80,000']);
      p.rowAt(at, ['Adjusted EBITDA', '6,000', '5,500', '11,500']);
    });
    expect(said).toEqual([
      'revenue_ltm = 80000 USD_K, p1 "Net revenue 45,000 35,000 80,000"',
      'ebitda_ltm = 11500 USD_K, p1 "Adjusted EBITDA 6,000 5,500 11,500"',
    ]);
  });

  it('reads what was, and no plan, from rows and groups of rows named so', async () => {
    const at = [left(72), right(400)];
    const rows = await report((p) => {
      p.rowAt(at, ['', 'LTM Dec-26']);
      for (const [name, plan, was, before] of [
        ['Net revenue', '85,000', '80,000', '70,000'],
        ['Adjusted EBITDA', '12,000', '11,500', '9,800'],
      ] as const) {
        p.text(name);
        p.rowAt([left(84), right(400)], ['Budget', plan]);
        p.rowAt([left(84), right(400)], ['Actual', was]);
        p.rowAt([left(84), right(400)], ['Prior year', before]);
      }
    });
    expect(rows).toEqual([
      'revenue_ltm = 80000 USD_K, p1 "Actual 80,000"',
      'ebitda_ltm = 11500 USD_K, p1 "Actual 11,500"',
      'revenue_ltm_prior_year = 70000 USD_K, p1 "Prior year 70,000"',
      'ebitda_ltm_prior_year = 9800 USD_K, p1 "Prior year 9,800"',
    ]);
    const groups = (first: string, second: string): Promise<string[]> =>
      report((p) => {
        p.rowAt(at, ['', 'LTM Dec-26']);
        for (const [name, sales, debt] of [
          [first, '85,000', '30,000'],
          [second, '80,000', '34,000'],
        ] as const) {
          p.text(name);
          p.rowAt([left(84), right(400)], ['Net revenue', sales]);
          p.rowAt([left(84), right(400)], ['Net debt', debt]);
        }
      });
    const was = [
      'revenue_ltm = 80000 USD_K, p1 "Net revenue 80,000"',
      'net_debt = 34000 USD_K, p1 "Net debt 34,000"',
    ];
    expect(await groups('Budget', 'Actual')).toEqual(was);
    expect(await groups('Underwriting Case', 'Actual')).toEqual(was);
    expect(await groups('At entry', 'Current')).toEqual(was);
  });

  it('takes no plan from a table that is titled as one', async () => {
    const at = [left(72), right(400)];
    const PLAN = 'The paper gives a plan for it and not what it was.';
    const said = await report((p) => {
      p.text('2026 Budget');
      p.rowAt(at, ['', 'LTM Dec-26']);
      p.rowAt(at, ['Net revenue', '85,000']);
      p.rowAt(at, ['Net debt', '30,000']);
    });
    expect(said).toEqual([
      `revenue_ltm: none, p1 "Net revenue 85,000". ${PLAN}`,
      `net_debt: none, p1 "Net debt 30,000". ${PLAN}`,
    ]);
  });

  it('takes a title over a table for all its groups of rows, and not the words of the first', async () => {
    const at = [left(72), right(400)];
    const PLAN = 'The paper gives a plan for it and not what it was.';
    const said = await report((p) => {
      p.text('2026 Budget');
      p.text('Results');
      p.rowAt([left(84), right(400)], ['LTM net revenue', '85,000']);
      p.text('Debt');
      p.rowAt([left(84), right(400)], ['Net debt', '30,000']);
    });
    expect(said).toEqual([
      `revenue_ltm: none, p1 "LTM net revenue 85,000". ${PLAN}`,
      `net_debt: none, p1 "Net debt 30,000". ${PLAN}`,
    ]);
    const deal = await report((p) => {
      p.rowAt(at, ['', 'LTM Dec-26']);
      p.text('At entry');
      p.rowAt([left(84), right(400)], ['Net revenue', '60,000']);
      p.text('Results');
      p.rowAt([left(84), right(400)], ['Net revenue', '80,000']);
      p.rowAt([left(84), right(400)], ['Net debt', '34,000']);
    });
    expect(deal).toEqual([
      'revenue_ltm = 80000 USD_K, p1 "Net revenue 80,000"',
      'net_debt = 34000 USD_K, p1 "Net debt 34,000"',
    ]);
  });

  it('reads what was from a table titled with what it is held against', async () => {
    const at = [left(72), right(290), right(390), right(490)];
    const said = await report((p) => {
      p.text('Budget comparison');
      p.rowAt(at, ['', 'LTM Dec-26', 'Budget', 'Variance']);
      p.rowAt(at, ['Net revenue', '80,000', '85,000', '(5,000)']);
      p.rowAt(at, ['Net debt', '34,000', '30,000', '4,000']);
    });
    expect(said).toEqual([
      'revenue_ltm = 80000 USD_K, p1 "Net revenue 80,000"',
      'net_debt = 34000 USD_K, p1 "Net debt 34,000"',
    ]);
  });
});

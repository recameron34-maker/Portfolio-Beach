import { describe, expect, it } from 'vitest';
import { paperOfPdf } from './paper.js';
import { readPaper } from './read.js';
import { center, left, page, pdfOf, right } from './test/papers.js';
import type { Page, PageOptions } from './test/papers.js';
import { tell } from './test/telling.js';
import type { Told } from './test/telling.js';

/** One page of a company's report, below its head. */
const read = async (draw: (page: Page) => void, options?: PageOptions): Promise<Told> => {
  const sheet = page((p) => {
    p.text('Portfolio company: Trial Cedar Holdings, Inc.');
    p.text('Quarterly Report', { size: 11 });
    p.text('Quarter ended March 31, 2026');
    p.skip(8);
    draw(p);
  }, options);
  const told = tell(readPaper(paperOfPdf(await pdfOf(sheet))));
  expect(told.kind).toMatch(/^company_report/);
  return told;
};
/** Its figures without the paper's own time. */
const figures = async (draw: (page: Page) => void, options?: PageOptions): Promise<string[]> =>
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

import { center, left, page, right } from './papers.js';
import type { Page, PaperPage } from './papers.js';

/*
 * Made-up quarterly reports, on a company and on a whole fund, and papers that are none of the
 * kinds read here. Every name and every figure is invented.
 */

const EM = String.fromCharCode(0x2014);

export const REPORTS = {
  /** Quarter and twelve months, each beside the year before; what it owns, owes and is worth on a second page. */
  company: (): PaperPage[] => [
    page((p) => {
      p.text('Trial Cedar Holdings, Inc.', { size: 14, leading: 18 });
      p.text('Quarterly Report to Investors', { size: 11, leading: 16 });
      p.text('Quarter ended June 30, 2026', { leading: 14 });
      p.text('Fund: Example Growth Partners III, L.P.', { leading: 14 });
      p.text('($ in millions)', { leading: 26 });
      p.stops([left(72), right(300), right(370), right(460), right(540)]);
      p.row('', 'Q2 2026', 'Q2 2025', 'LTM Jun-26', 'LTM Jun-25');
      p.row('Revenue', '48.2', '42.6', '187.4', '165.3');
      p.row('Gross profit', '19.8', '17.0', '76.1', '65.4');
      p.row('Adjusted EBITDA', '9.6', '8.1', '36.8', '31.2');
      p.row('Adjusted EBITDA margin', '19.9%', '19.0%', '19.6%', '18.9%');
      p.row('Capital expenditures', '1.4', '1.1', '5.2', '4.6');
      p.skip(14);
      p.text('Capital structure at June 30, 2026', { size: 11, leading: 18 });
      p.stops([left(72), right(540)]);
      p.row('Cash and cash equivalents', '12.5');
      p.row('Term loan', '98.0');
      p.row('Revolver', '6.0');
      p.row('Total debt', '104.0');
      p.row('Net debt', '91.5');
      p.row('Net debt / LTM Adjusted EBITDA', '2.5x');
    }),
    page((p) => {
      p.text('Valuation', { size: 11, leading: 18 });
      p.stops([left(72), right(430), right(540)]);
      p.row('($ in millions)', 'June 30, 2026', 'March 31, 2026');
      p.row('Enterprise value', '405.0', '388.0');
      p.row('Less: net debt', '(91.5)', '(94.2)');
      p.row('Total equity value', '313.5', '293.8');
      p.row('EV / EBITDA', '11.0x', '10.9x');
      p.row('Fund ownership (fully diluted)', '62.5%', '62.5%');
      p.row('Cost of investment', '120.0', '120.0');
      p.row('Fair value of investment', '195.9', '183.6');
      p.row('Employees', '1,240', '1,215');
    }),
  ],

  /** A slide: cards with remarks under them, a chart and comments beside the tables, and a bridge on the next page. */
  companyDeck: (): PaperPage[] => {
    const slide = { width: 792, height: 612, margin: 43, size: 9 };
    const cards = [130, 310, 490, 670].map(center);
    return [
      page((p) => {
        p.text('Trial Cedar Holdings, Inc.', { size: 14, leading: 14 });
        p.text('Q2 2026 Quarterly Report to Investors | $ in millions unless noted', {
          leading: 28,
        });
        p.stops(cards);
        p.row('LTM Revenue', 'LTM Adj. EBITDA', 'Net leverage', 'Employees');
        p.row('$187', '$36.8', '2.5x', '1,240');
        p.row('+13.4% YoY', '19.6% margin', 'vs. 3.1x at close');
        p.rowAt([left(43), left(441)], ['Financial summary', 'LTM revenue by quarter']);
        p.stops([left(46), ...[189, 236, 284, 354, 425].map(right)]);
        p.row('($ in millions)', 'Q2 2025', 'Q1 2026', 'Q2 2026', 'LTM Q2 2025', 'LTM Q2 2026');
        p.row('Revenue', '42.6', '47.0', '48.2', '165.3', '187.4');
        p.row('% growth', '9.8%', '12.1%', '13.1%', '8.9%', '13.4%');
        p.row('Gross profit', '19.2', '21.4', '22.1', '74.0', '85.3');
        p.row('Adj. EBITDA', '8.1', '9.3', '9.6', '31.2', '36.8');
        p.row('% margin', '19.0%', '19.8%', '19.9%', '18.9%', '19.6%');
        p.row('Capital expenditures', '1.1', '1.3', '1.4', '4.4', '5.2');
        const bars: [string, number, number][] = [
          ['187.4', 658, 448],
          ['181.8', 613, 440],
          ['176.2', 568, 432],
          ['170.9', 523, 418],
          ['165.3', 478, 403],
          ['150', 451, 425],
          ['75', 451, 388],
          ['0', 451, 358],
        ];
        for (const [value, x, up] of bars) p.put(x, up, value, { size: 7 });
        p.rowAt(
          [left(43), ...[477, 522, 567, 612, 657].map(left)],
          ['Balance sheet and leverage', "Q2'25", "Q3'25", "Q4'25", "Q1'26", "Q2'26"],
        );
        p.stops([left(46), right(301), right(364), right(425), left(452)]);
        p.row('', 'Jun-25', 'Dec-25', 'Jun-26', 'Commentary');
        p.row('Cash and equivalents', '9.7', '11.0', '12.5');
        p.row('Total debt', '106.0', '105.0', '104.0');
        p.row(
          'Net debt',
          '96.3',
          '94.0',
          '91.5',
          'The company repaid $1.0 million of its term loan.',
        );
        p.row('Net debt / LTM Adj. EBITDA', '3.1x', '2.8x', '2.5x');
        p.put(
          452,
          308,
          'Revenue grew 13.1% against the second quarter of 2025, led by the services line.',
          { size: 8 },
        );
        p.put(452, 293, 'Three new sites opened in the quarter at a cost of $1.2 million.', {
          size: 8,
        });
      }, slide),
      page((p) => {
        p.text('Valuation', { size: 14, leading: 18 });
        p.text('As of June 30, 2026 | $ in millions', { leading: 24 });
        p.stops([left(46), right(343), right(464)]);
        p.row('', 'Mar 31, 2026', 'Jun 30, 2026');
        p.row('LTM Adj. EBITDA', '35.3', '36.8');
        p.row('EV / EBITDA multiple', '11.0x', '11.0x');
        p.row('Enterprise value', '388.3', '404.8');
        p.row('Less: net debt', '(92.9)', '(91.5)');
        p.row('Equity value', '295.4', '313.3');
        p.row('Fund ownership', '62.5%', '62.5%');
        p.row('Fund fair value', '184.6', '195.8');
        p.row('Fund cost', '120.0', '120.0');
        p.row('Gross MOIC', '1.54x', '1.63x');
      }, slide),
    ];
  },

  /** The quarter and the half year only, so nothing is of twelve months. */
  companyQuarter: (): PaperPage[] => [
    page((p) => {
      p.text('Sample Juniper Foods LLC', { size: 14, leading: 18 });
      p.text('Q2 2026 Operating Review', { size: 11, leading: 16 });
      p.text('(USD in thousands, unaudited)', { leading: 26 });
      p.rowAt(
        [center(330), center(485)],
        ['Three months ended June 30,', 'Six months ended June 30,'],
      );
      p.stops([left(72), right(320), right(385), right(475), right(540)]);
      p.row('', '2026', '2025', '2026', '2025');
      p.row('Net sales', '24,310', '22,870', '47,905', '44,120');
      p.row('Cost of goods sold', '(15,420)', '(14,660)', '(30,410)', '(28,300)');
      p.row('EBITDA', '3,180', '2,940', '6,020', '5,480');
      p.row('Capital expenditures', '410', '380', '790', '720');
      p.skip(14);
      p.text('Balance sheet items as of June 30, 2026', { size: 11, leading: 18 });
      p.stops([left(72), right(540)]);
      p.row('Cash', '5,120');
      p.row('Net debt', '21,400');
      p.row('Number of employees', '312');
    }),
  ],

  /** Twelve months against the budget and the year before, two kinds of earnings, and a net debt that is not debt less cash. */
  companyPlan: (): PaperPage[] => [
    page((p) => {
      p.text('Example Fern Clinics', { size: 14, leading: 18 });
      p.text('Portfolio Company Report', { size: 11, leading: 16 });
      p.text('Period end: 30 June 2026', { leading: 14 });
      p.text('All amounts in US$ thousands', { leading: 26 });
      p.stops([left(72), right(290), right(360), right(425), right(540)]);
      p.row('', 'LTM Jun-26', 'LTM Jun-26', '', 'LTM Jun-25');
      p.row('', 'Actual', 'Budget', 'Var. %', 'Actual');
      p.row('Net revenue', '96,400', '99,000', '(2.6%)', '88,150');
      p.row('EBITDA', '13,900', '15,200', '(8.6%)', '12,400');
      p.row('Adjusted EBITDA', '15,650', '16,400', '(4.6%)', '13,700');
      p.row('Capex', '4,300', '4,000', '7.5%', '3,900');
      p.skip(14);
      p.stops([left(72), right(540)]);
      p.row('Cash balance', '6,800');
      p.row('Gross debt', '58,000');
      p.row('Net debt', '51,500');
      p.row('Fund ownership', '70.0%');
    }),
  ],

  /** From twelve months' earnings to what the fund's part is worth, with what is taken off in brackets. */
  companyBridge: (): PaperPage[] => [
    page((p) => {
      p.text('Example Growth Partners III, L.P.', { size: 11, leading: 16 });
      p.text('Example Birch Labs Corp.', { size: 14, leading: 18 });
      p.text('Quarterly Valuation Report', { size: 11, leading: 16 });
      p.text('As of 30 June 2026, EUR in millions', { leading: 26 });
      p.stops([left(72), right(540)]);
      p.row('LTM Adjusted EBITDA', '24.0');
      p.row('Multiple', '10.5x');
      p.row('Enterprise value', '252.0');
      p.row('Less: net debt', '(61.0)');
      p.row('Less: minority interests', '(3.0)');
      p.row('Equity value (100%)', '188.0');
      p.row('Fund ownership', '55.0%');
      p.row('Fair value of the Fund\u2019s investment', '103.4');
      p.row('Cost of investment', '70.0');
    }),
  ],

  /** The fund's account, its returns before and after costs, and its companies on the next page. */
  fund: (): PaperPage[] => [
    page((p) => {
      p.text('EXAMPLE GROWTH PARTNERS III, L.P.', { size: 14, leading: 18 });
      p.text('Quarterly Report', { size: 11, leading: 16 });
      p.text('June 30, 2026', { leading: 14 });
      p.text('General Partner: Example Growth Management LLC', { leading: 26 });
      p.text('Fund overview (in millions of US dollars)', { size: 11, leading: 18 });
      p.stops([left(72), right(540)]);
      p.row('Vintage year', '2021');
      p.row('Total commitments', '$500.0');
      p.row('Capital called to date', '390.0');
      p.row('Distributions to date', '86.0');
      p.row('Unfunded commitments', '110.0');
      p.row('Net asset value', '401.0');
      p.skip(14);
      p.stops([left(72), right(430), right(540)]);
      p.row('Performance', 'Gross', 'Net');
      p.row('IRR', '21.4%', '16.2%');
      p.row('TVPI', '1.42x', '1.25x');
      p.row('DPI', '', '0.22x');
      p.row('RVPI', '', '1.03x');
    }),
    page(
      (p) => {
        p.text('Schedule of Investments as of June 30, 2026', { size: 11, leading: 16, x: 40 });
        p.text('($ in millions)', { x: 40, leading: 20 });
        const stops = [left(40), right(235), right(300), right(365), right(425), right(490)];
        p.stops([...stops, right(560), right(610)]);
        p.row(
          'Company',
          'Date',
          'Ownership',
          'Invested',
          'Realized',
          'Fair value',
          'Total value',
          'MOIC',
        );
        p.row('Trial Cedar Holdings', 'Mar-21', '62.5%', '120.0', '10.0', '195.9', '205.9', '1.7x');
        p.row('Sample Juniper Foods', 'Oct-21', '48.0%', '75.0', '0.0', '82.5', '82.5', '1.1x');
        p.row('Trial Harbor Software', 'Jun-22', '55.0%', '90.0', '76.0', '64.1', '140.1', '1.6x');
        p.row('Example Fern Clinics', 'Feb-24', '70.0%', '60.0', EM, '66.0', '66.0', '1.1x');
        p.row('Total', '', '', '345.0', '86.0', '408.5', '494.5', '1.4x');
      },
      { width: 650, size: 9 },
    ),
  ],

  /** An audited manner: securities under their company, companies under their trade, sums on the way. */
  fundNested: (): PaperPage[] => [
    page((p) => {
      p.middle('SAMPLE OAK BUYOUT FUND IV, L.P.', { size: 13, leading: 18 });
      p.middle('Quarterly Report to Limited Partners', { size: 11, leading: 16 });
      p.middle('June 30, 2026 (unaudited)', { leading: 26 });
      p.stops([left(72), right(540)]);
      p.row('Capital commitments', '$ 600,000,000');
      p.row('Unfunded capital commitments', '165,000,000');
      p.row('Partners\u2019 capital, June 30, 2026', '439,600,000');
      p.row('Net IRR since inception', '14.8%');
    }),
    page((p) => {
      p.middle('SAMPLE OAK BUYOUT FUND IV, L.P.', { size: 11, leading: 16 });
      p.middle('SCHEDULE OF INVESTMENTS', { size: 11, leading: 16 });
      p.middle('June 30, 2026', { leading: 24 });
      p.stops([left(72), right(330), right(435), right(540)]);
      p.row('', 'Percentage of', '', '');
      p.row('', 'partners\u2019 capital', 'Cost', 'Fair value');
      p.text('Business services');
      p.text('   Trial Maple Logistics, LLC');
      p.row('      Class A units', '12.5%', '$ 40,000,000', '$ 55,000,000');
      p.row('      Senior note, 9.0%, due 2029', '4.6', '20,000,000', '20,000,000');
      p.row('   Total business services', '17.1', '60,000,000', '75,000,000');
      p.text('Healthcare');
      p.text('   Example Fern Clinics, Inc.');
      p.row('      Preferred stock', '25.0', '80,000,000', '110,000,000');
      p.row('   Total healthcare', '25.0', '80,000,000', '110,000,000');
      p.row('Total investments', '42.1%', '$ 140,000,000', '$ 185,000,000');
    }),
  ],

  /** The manager's funds in one table with this one among them, and companies with their trade and day beside them. */
  fundFamily: (): PaperPage[] => [
    page(
      (p) => {
        p.text('Sample Oak Capital Management LLC', { size: 13, leading: 18, x: 40 });
        p.text('Q2 2026 Fund Performance Report', { size: 11, leading: 16, x: 40 });
        p.text('Sample Oak Buyout Fund IV, L.P.', { leading: 14, x: 40 });
        p.text('As of June 30, 2026, $ in millions', { leading: 26, x: 40 });
        const funds = [left(40), right(180), right(260), right(335), right(410), right(470)];
        p.stops([...funds, right(535), right(610)]);
        const over = ['Commitments', 'Contributed', 'Distributed', 'NAV', 'Net IRR', 'Net TVPI'];
        p.row('Fund', 'Vintage', ...over);
        p.row('Fund II', '2014', '250.0', '240.0', '410.0', '35.0', '17.9%', '1.85x');
        p.row('Fund III', '2018', '400.0', '372.0', '188.0', '402.0', '15.1%', '1.59x');
        p.row('Fund IV', '2022', '600.0', '435.0', '62.0', '439.6', '14.8%', '1.15x');
        p.row('Total', '', '1,250.0', '1,047.0', '660.0', '876.6', '', '');
        p.skip(16);
        p.text('Investments of Fund IV', { size: 11, leading: 18, x: 40 });
        p.stops([left(40), left(200), right(370), right(450), right(530), right(610)]);
        p.row('Portfolio company', 'Sector', 'Invested on', 'Cost', 'Fair value', 'MOIC');
        p.row('Trial Maple Logistics', 'Business services', '15-Mar-22', '190.0', '241.5', '1.3x');
        p.row('Example Fern Clinics', 'Healthcare', '2-Feb-24', '140.0', '151.0', '1.1x');
        p.row('', '', '', '330.0', '392.5', '');
        p.row('Sample Tide Energy', 'Energy', '30-Sep-24', '78.0', '55.0', '0.7x');
        p.row('Total', '', '', '408.0', '447.5', '1.1x');
      },
      { width: 650, size: 9 },
    ),
  ],

  /** Its companies do not come to the total under them. */
  fundOff: (): PaperPage[] => [
    page((p) => {
      p.text('Trial Harbor Capital Partners II, L.P.', { size: 13, leading: 18 });
      p.text('Fund Report: Second Quarter 2026', { size: 11, leading: 16 });
      p.text('Amounts in USD thousands', { leading: 26 });
      p.stops([left(72), right(540)]);
      p.row('Committed capital', '120,000');
      p.row('Paid-in capital', '84,000');
      p.row('Cumulative distributions', '12,000');
      p.row('Net asset value', '99,000');
      p.row('Net IRR', '9.7%');
      p.row('Net TVPI', '1.32x');
      p.skip(14);
      p.stops([left(72), right(430), right(540)]);
      p.row('Portfolio company', 'Cost', 'Fair value');
      p.row('Example Birch Labs', '30,000', '41,000');
      p.row('Sample Tide Energy', '25,000', '22,500');
      p.row('Trial Quill Media', '20,000', '28,000');
      p.row('Total', '78,000', '95,500');
    }),
  ],

  /** As a browser prints it: long names set around the figures of their row, a schedule over two pages. */
  fundWrapped: (): PaperPage[] => {
    const stops = [left(54), left(170), right(330), right(420), right(500)];
    const row = (p: Page, names: readonly string[], ...cells: string[]): void => {
      const [first = '', second] = names;
      if (second === undefined) {
        p.rowAt(stops, [first, ...cells], { leading: 17 });
        return;
      }
      p.skip(5.5);
      p.rowAt([left(54)], [first], { leading: 5.5 });
      p.rowAt(stops, ['', ...cells], { leading: 5.5 });
      p.rowAt([left(54)], [second], { leading: 22.5 });
    };
    const heads = ['Company', 'Sector', 'Ownership', 'Cost', 'Fair value'];
    return [
      page(
        (p) => {
          p.text('Example Meadow Growth Fund V, L.P.', { size: 14, leading: 18, x: 54 });
          p.text('Quarterly Report, June 30, 2026', { x: 54, leading: 30 });
          // Two tables side by side whose rows are not of one height.
          const [summary, returns] = [
            [left(54), right(270)],
            [left(320), right(430), right(500)],
          ];
          p.rowAt(summary, ['Vintage year', '2022'], { leading: 4 });
          p.rowAt(returns, ['', 'Gross', 'Net'], { leading: 11 });
          p.rowAt(summary, ['Total commitments', '$300.0 million'], { leading: 5 });
          p.rowAt(returns, ['IRR', '18.0%', '12.5%'], { leading: 10 });
          p.rowAt(summary, ['Capital called to date', '$240.0 million'], { leading: 6 });
          p.rowAt(returns, ['TVPI', '1.44x', '1.30x'], { leading: 9 });
          p.rowAt(summary, ['Net asset value', '$312.0 million'], { leading: 34 });
          p.text('Schedule of investments (in millions of U.S. dollars)', { x: 54, leading: 22 });
          p.rowAt(stops, heads, { leading: 20 });
          row(p, ['Trial Cedar Holdings'], 'Services', '62.5%', '66.0', '99.0');
          row(p, ['Sample Quartz', 'Logistics'], 'Transport', '55.0%', '44.0', '71.5');
          row(p, ['Example Alder Tools'], 'Industrials', '48.0%', '39.2', '43.1');
        },
        { size: 9 },
      ),
      page(
        (p) => {
          p.rowAt(stops, heads, { leading: 20 });
          row(p, ['Example Compass', 'Security'], 'Software', '40.0%', '33.0', '52.2');
          row(p, ['Trial Harbor Payments'], 'Software', '35.0%', '28.3', '38.9');
          row(p, ['Grand total'], '', '', '$ 210.5', '$ 304.7');
        },
        { size: 9 },
      ),
    ];
  },

  /** Text in two columns with the figures in the first of them, and countries beside the companies. */
  fundInColumns: (): PaperPage[] => {
    const said = [
      'The second quarter of 2026 was a steady one for the portfolio.',
      'Revenue of the companies grew by 6% on average and',
      'EBITDA by 9%, helped by lower input costs. We signed the',
      'sale of one company and made one new investment.',
    ];
    const expected = [
      'We expect to call about EUR 40 million in the second half of',
      'the year, most of it for one platform now in due diligence.',
      'Leverage in the portfolio stands at 4.1 times EBITDA.',
    ];
    const key: readonly (readonly string[])[] = [
      ['Commitments', '750.0', '750.0'],
      ['Drawn down', '512.3', '498.8'],
      ['Undrawn commitments', '237.7', '251.2'],
      ['Distributed', '148.9', '121.4'],
      ['Net asset value', '566.4', '561.0'],
      ['Gross IRR', '22.4%', '22.9%'],
      ['Net IRR', '15.1%', '15.4%'],
      ['TVPI', '1.40x', '1.37x'],
      ['DPI', '0.29x', '0.24x'],
    ];
    const held: readonly (readonly string[])[] = [
      ['Trial Cedar Holdings B.V.', 'Netherlands', '2021', '61.2', '-', '94.8', '1.5x'],
      ['Example Fern Clinics', 'Spain', '2022', '55.4', '12.1', '71.9', '1.5x'],
      ['Trial Harbor Software', 'Ireland', '2023', '66.1', '-', '97.2', '1.5x'],
    ];
    const size = { size: 8, leading: 11 };
    return [
      page(
        (p) => {
          p.middle('Trial Meridian Partners III SCSp', { size: 14, leading: 24 });
          p.text('Quarterly report to investors, second quarter 2026', { leading: 16 });
          p.text('All amounts in EUR million unless stated otherwise', { leading: 30 });
          const top = 842 - 60 - 24 - 16 - 30;
          expected.forEach((line, index) => {
            p.put(314, top - index * 12, line, size);
          });
          for (const line of said) p.text(line, size);
          p.skip(8);
          const stops = [left(60), right(218), right(281)];
          p.rowAt([right(281)], ['31 March'], size);
          p.rowAt(stops, ['Key figures', '30 June 2026', '2026'], size);
          for (const row of key) p.rowAt(stops, row, { size: 8, leading: 16 });
        },
        { width: 595, height: 842, margin: 60 },
      ),
      page(
        (p) => {
          p.text('Schedule of investments at 30 June 2026', { leading: 24 });
          const stops = [left(60), left(190), ...[283, 344, 405, 463, 520].map(right)];
          p.rowAt(stops, ['', '', '', 'Invested', 'Realised', '', 'Gross'], size);
          p.rowAt(
            stops,
            ['Company', 'Country', 'Year', 'capital', 'proceeds', 'Fair value', 'multiple'],
            size,
          );
          p.text('Unrealised', size);
          for (const row of held) p.rowAt(stops, row, { size: 8, leading: 16 });
          p.rowAt(stops, ['Total unrealised', '', '', '182.7', '12.1', '263.9', '1.5x'], size);
          p.text('Realised', size);
          p.rowAt(
            stops,
            ['Example Quartz Payments', 'Austria', '2021', '52.4', '136.8', '-', '2.6x'],
            size,
          );
          p.rowAt(stops, ['Total realised', '', '', '52.4', '136.8', '-', '2.6x'], size);
          p.rowAt(stops, ['Total', '', '', '235.1', '148.9', '263.9', '1.8x'], size);
        },
        { width: 595, height: 842, margin: 60 },
      ),
    ];
  },

  /** Pictures of pages and not a letter that can be read. */
  scan: (): PaperPage[] => [page(() => undefined), page(() => undefined)],

  /** A report with one page that is a picture. */
  scanInside: (): PaperPage[] => {
    const [first] = REPORTS.fund();
    return first === undefined ? [] : [first, page(() => undefined)];
  },

  /** A letter about a meeting. It names a call and a distribution, and is neither. */
  letter: (): PaperPage[] => [
    page((p) => {
      p.text('Example Growth Management LLC', { size: 13, leading: 18 });
      p.text('July 14, 2026', { leading: 24 });
      p.text('Dear Limited Partners,', { leading: 18 });
      p.text(
        'We are pleased to invite you to our annual meeting on October 8, 2026. The day starts',
      );
      p.text(
        'at 9 a.m. with coffee and ends with dinner for all guests. We will speak about the last',
      );
      p.text('capital call, the distribution of March and our plans for 2027.', { leading: 18 });
      p.text('Please tell us by September 1, 2026 whether you will come. Rooms are held at $240 a');
      p.text('night under the name of the fund.', { leading: 18 });
      p.text('Sincerely,');
      p.text('The Investor Relations Team');
    }),
  ],
} as const;

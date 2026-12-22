import { center, left, page, right } from './papers.js';
import type { PaperPage } from './papers.js';

/*
 * Made-up capital account statements, each in another administrator's manner. The names, the
 * figures and the administrators are all invented; the ways of laying a statement out are not.
 */

const EN = String.fromCharCode(0x2013);
const EURO = String.fromCharCode(0x20ac);

export const STATEMENTS = {
  /** One column of dollars, the commitment under it. */
  oneColumn: (): PaperPage[] => [
    page((p) => {
      p.middle('Example Growth Partners III, L.P.', { size: 14, leading: 18 });
      p.middle('Capital Account Statement', { size: 12, leading: 16 });
      p.middle('For the quarter ended June 30, 2026', { leading: 24 });
      p.text('Investor: Sample Beach Co-Invest I, L.P.');
      p.skip(10);
      p.row('Beginning capital account balance, April 1, 2026', '$18,250,000');
      p.row('Capital contributions', '1,750,000');
      p.row('Distributions', '(800,000)');
      p.row('Management fees', '(75,000)');
      p.row('Partnership expenses', '(12,500)');
      p.row('Net realized gain', '310,000');
      p.row('Net change in unrealized appreciation', '627,500');
      p.row('Ending capital account balance, June 30, 2026', '$20,050,000');
      p.skip(14);
      p.text('Commitment Summary', { size: 11, leading: 18 });
      p.row('Total commitment', '$25,000,000');
      p.row('Contributions since inception', '19,500,000');
      p.row('Distributions since inception', '4,300,000');
      p.row('Unfunded commitment', '$5,500,000');
    }),
  ],

  /** Quarter, year and inception to date side by side, what goes out in brackets. */
  threePeriods: (): PaperPage[] => [
    page((p) => {
      p.text('EXAMPLE GROWTH PARTNERS III, L.P.', { size: 13, leading: 18 });
      p.text('Statement of Changes in Partner\u2019s Capital', { size: 11, leading: 16 });
      p.text('As of June 30, 2026', { leading: 16 });
      p.text('Limited Partner: Sample Beach Co-Invest I, L.P.', { leading: 24 });
      p.stops([left(72), right(330), right(435), right(540)]);
      p.row('', 'Quarter to Date', 'Year to Date', 'Inception to Date');
      p.row('Net asset value, beginning of period', '18,250,000', '16,900,000', '-');
      p.row('Contributions', '1,750,000', '3,000,000', '19,500,000');
      p.row('Distributions', '(800,000)', '(1,250,000)', '(4,300,000)');
      p.row('Net investment loss', '(87,500)', '(170,000)', '(690,000)');
      p.row('Net realized gain (loss)', '310,000', '420,000', '1,640,000');
      p.row('Net unrealized gain (loss)', '627,500', '1,150,000', '3,900,000');
      p.row('Net asset value, end of period', '$20,050,000', '$20,050,000', '$20,050,000');
      p.skip(14);
      p.row('Commitment', '$25,000,000');
      p.row('Remaining commitment', '$5,500,000');
    }),
  ],

  /** The whole fund first, our own column under our name, and our share of it. */
  besideTheFund: (): PaperPage[] => [
    page((p) => {
      p.middle('Sample Oak Buyout Fund IV, L.P.', { size: 14, leading: 18 });
      p.middle('Partner Capital Statement', { size: 12, leading: 16 });
      p.middle('For the period April 1, 2026 through June 30, 2026', { leading: 28 });
      p.stops([left(72), right(400), right(540)]);
      p.row('', '', 'Sample Beach');
      p.row('', 'Total Fund', 'Co-Invest I, L.P.');
      p.row('Capital balance at April 1, 2026', '$ 412,000,000', '$ 10,300,000');
      p.row('Capital contributions', '30,000,000', '750,000');
      p.row('Capital distributions', '(12,000,000)', '(300,000)');
      p.row('Net increase in partners\u2019 capital from operations', '9,600,000', '240,000');
      p.row('Capital balance at June 30, 2026', '$ 439,600,000', '$ 10,990,000');
      p.skip(14);
      p.row('Capital commitments', '$ 600,000,000', '$ 15,000,000');
      p.row('Unfunded capital commitments', '$ 165,000,000', '$ 4,125,000');
      p.row('Ownership percentage', '', '2.50%');
    }),
  ],

  /** Two owners, each with three times: headings on two lines, the owner over its three columns. */
  ownersAndPeriods: (): PaperPage[] => [
    page(
      (p) => {
        p.text('Trial Harbor Capital Partners II, L.P.', { size: 13, leading: 18, x: 40 });
        p.text('Capital Account Statement for the period ended 30 June 2026', { x: 40 });
        p.text('Investor name: Sample Beach Co-Invest I', { x: 40 });
        p.text('Reporting currency: USD', { x: 40, leading: 24 });
        const stops = [
          left(40),
          right(270),
          right(335),
          right(400),
          right(480),
          right(560),
          right(640),
        ];
        p.rowAt([center(335), center(560)], ['Investor', 'Fund']);
        p.stops(stops);
        p.row('', 'QTD', 'YTD', 'ITD', 'QTD', 'YTD', 'ITD');
        p.row('Opening NAV', '4,000,000', '3,600,000', '0', '80,000,000', '72,000,000', '0');
        p.row(
          'Capital called',
          '500,000',
          '900,000',
          '4,200,000',
          '10,000,000',
          '18,000,000',
          '84,000,000',
        );
        p.row(
          'Distributions',
          '(100,000)',
          '(200,000)',
          '(600,000)',
          '(2,000,000)',
          '(4,000,000)',
          '(12,000,000)',
        );
        p.row('Net gain', '150,000', '250,000', '950,000', '3,000,000', '5,000,000', '19,000,000');
        p.row(
          'Closing NAV',
          '4,550,000',
          '4,550,000',
          '4,550,000',
          '91,000,000',
          '91,000,000',
          '91,000,000',
        );
        p.skip(12);
        p.row('Commitment', '6,000,000', '', '', '120,000,000');
        p.row('Undrawn commitment', '1,800,000', '', '', '36,000,000');
      },
      { width: 700, size: 9 },
    ),
  ],

  /** Columns headed by days: this quarter and the one before it. */
  twoQuarters: (): PaperPage[] => [
    page((p) => {
      p.text('Example Lantern Secondaries Fund, L.P.', { size: 13, leading: 18 });
      p.text('Quarterly Investor Statement', { size: 11, leading: 24 });
      p.text('Account: Sample Beach Co-Invest I, L.P.', { leading: 20 });
      p.stops([left(72), right(420), right(540)]);
      p.row('Quarter ended', 'June 30, 2026', 'March 31, 2026');
      p.row('Opening balance', '7,400,000', '7,150,000');
      p.row('Contributions', '200,000', '300,000');
      p.row('Distributions', '350,000', '100,000');
      p.row('Net income (loss)', '180,000', '50,000');
      p.row('Closing balance', '7,430,000', '7,400,000');
      p.skip(12);
      p.row('Total commitment', '10,000,000', '10,000,000');
      p.row('Cumulative contributions', '8,600,000', '8,400,000');
      p.row('Cumulative distributions', '2,050,000', '1,700,000');
      p.row('Unfunded commitment', '1,400,000', '1,600,000');
      p.skip(12);
      p.text('Amounts in US dollars. Distributions are shown without a sign.');
    }),
  ],

  /** Thousands, a dollar sign in a cell of its own, dots to the figures, footnotes. */
  inThousands: (): PaperPage[] => [
    page((p) => {
      p.middle('Sample Quarry Credit Fund II, L.P.', { size: 13, leading: 18 });
      p.middle('Statement of Partner\u2019s Capital Account', { size: 11, leading: 14 });
      p.middle('June 30, 2026', { leading: 14 });
      p.middle('(in thousands)', { leading: 24 });
      p.text('Partner: Sample Beach Co-Invest I, L.P.', { leading: 20 });
      p.stops([left(72), left(440), right(540)]);
      p.row('Partner\u2019s capital, beginning of quarter . . . . . . . . . . . . .', '$', '6,120');
      p.row('Contributions (1) . . . . . . . . . . . . . . . . . . . . . . . . . . .', '', '480');
      p.row('Distributions (2) . . . . . . . . . . . . . . . . . . . . . . . . . . .', '', '(225)');
      p.row('Management fee . . . . . . . . . . . . . . . . . . . . . . . . . . . .', '', '(23)');
      p.row('Interest income . . . . . . . . . . . . . . . . . . . . . . . . . . . .', '', '141');
      p.row('Unrealized loss on investments . . . . . . . . . . . . . . .', '', '(58)');
      p.row(
        'Partner\u2019s capital, end of quarter . . . . . . . . . . . . . . . . .',
        '$',
        '6,435',
      );
      p.skip(12);
      p.row('Total capital commitment', '$', '9,000');
      p.row('Uncalled capital commitment (3)', '$', '2,150');
      p.skip(12);
      p.text('(1) Includes $30 for partnership expenses.', { size: 8, leading: 11 });
      p.text('(2) Of which $100 is recallable.', { size: 8, leading: 11 });
      p.text('(3) Excludes 25% of distributions that may be recalled.', { size: 8, leading: 11 });
    }),
  ],

  /** Euros, written the European way, days with points. */
  inEuros: (): PaperPage[] => [
    page((p) => {
      p.text('Example Nordic Fund II SCSp', { size: 13, leading: 18 });
      p.text('Capital Account Statement', { size: 11, leading: 16 });
      p.text('Reporting period: 01.04.2026 - 30.06.2026', { leading: 14 });
      p.text('Investor: Sample Beach Co-Invest I', { leading: 14 });
      p.text(`All figures in EUR (${EURO})`, { leading: 24 });
      p.row('Net asset value at the beginning of the period', '9.400.250,00');
      p.row('Drawdowns', '1.300.000,00');
      p.row('Distributions', '-450.250,00');
      p.row('Net result for the period', '212.000,00');
      p.row('Net asset value at the end of the period', '10.462.000,00');
      p.skip(12);
      p.row('Commitment', '20.000.000,00');
      p.row('Total drawdowns since inception', '11.800.000,00');
      p.row('Total distributions since inception', '2.450.250,00');
      p.row('Undrawn commitment', '8.200.000,00');
    }),
  ],

  /** Pounds, and the words a London or island administrator uses. */
  british: (): PaperPage[] => [
    page((p) => {
      p.text('Trial Heather Infrastructure Fund LP', { size: 13, leading: 18 });
      p.text('Partner\u2019s Capital Account', { size: 11, leading: 16 });
      p.text('For the quarter ended 30 June 2026', { leading: 16 });
      p.text('Name of Limited Partner: Sample Beach Co-Invest I', { leading: 24 });
      p.stops([left(72), right(420), right(540)]);
      p.row('', 'Quarter', 'Cumulative');
      p.row('', 'GBP', 'GBP');
      p.row('Balance b/f', '5,210,000', EN);
      p.row('Drawdowns', '640,000', '5,900,000');
      p.row('Distributions', '(210,000)', '(1,120,000)');
      p.row('Realised gains/(losses)', '45,000', '310,000');
      p.row('Unrealised gains/(losses)', '96,000', '780,000');
      p.row('Operating expenses', '(21,000)', '(110,000)');
      p.row('Balance c/f', '5,760,000', '5,760,000');
      p.skip(12);
      p.row('Commitment', '', '8,000,000');
      p.row('Undrawn commitment', '', '2,100,000');
    }),
  ],

  /** The industry template: our allocation, the whole fund and the manager's, each over three times. */
  template: (): PaperPage[] => [
    page(
      (p) => {
        p.text('Example Growth Partners III, L.P.', { size: 12, leading: 16, x: 30 });
        p.text('Unaudited Capital Account Statement (Q2 2026) for Sample Beach Co-Invest I, L.P.', {
          x: 30,
          leading: 22,
        });
        const blocks = [
          [230, 300, 370],
          [450, 525, 600],
          [680, 745, 810],
        ];
        p.rowAt(
          blocks.map(([, middle]) => center((middle ?? 0) - 18)),
          [
            'LP #1\u2019s Allocation of Total Fund',
            'Total Fund (incl. GP Allocation)',
            'GP\u2019s Allocation of Total Fund',
          ],
        );
        p.stops([left(30), ...blocks.flat().map((x) => right(x))]);
        const three = ['QTD', 'YTD', 'ITD'];
        p.row('', ...three, ...three, ...three);
        p.row(
          '',
          ...['(Apr-26 - Jun-26)', '(Jan-26 - Jun-26)', '(Mar-21 - Jun-26)'],
          ...['(Apr-26 - Jun-26)', '(Jan-26 - Jun-26)', '(Mar-21 - Jun-26)'],
          ...['(Apr-26 - Jun-26)', '(Jan-26 - Jun-26)', '(Mar-21 - Jun-26)'],
        );
        p.row(
          'Beginning NAV - Net of Incentive Allocation',
          ...['$18,250,000', '$16,900,000', '$0'],
          ...['$365,000,000', '$338,000,000', '$0'],
          ...['$3,650,000', '$3,380,000', '$0'],
        );
        p.row(
          'Contributions - Cash & Non-Cash',
          ...['1,750,000', '3,000,000', '19,500,000'],
          ...['35,000,000', '60,000,000', '390,000,000'],
          ...['350,000', '600,000', '3,900,000'],
        );
        p.row(
          'Distributions - Cash & Non-Cash',
          ...['(800,000)', '(1,250,000)', '(4,300,000)'],
          ...['(16,000,000)', '(25,000,000)', '(86,000,000)'],
          ...['(160,000)', '(250,000)', '(860,000)'],
        );
        p.row(
          'Total Cash / Non-Cash Flows',
          ...['950,000', '1,750,000', '15,200,000'],
          ...['19,000,000', '35,000,000', '304,000,000'],
          ...['190,000', '350,000', '3,040,000'],
        );
        p.row(
          '(Management Fees - Gross of Offsets)',
          ...['(75,000)', '(150,000)', '(600,000)'],
          ...['(1,500,000)', '(3,000,000)', '(12,000,000)'],
          ...['0', '0', '0'],
        );
        p.row(
          '(Partnership Expenses - Total)',
          ...['(12,500)', '(20,000)', '(90,000)'],
          ...['(250,000)', '(400,000)', '(1,800,000)'],
          ...['(2,500)', '(4,000)', '(18,000)'],
        );
        p.row(
          'Realized Gain / (Loss)',
          ...['310,000', '420,000', '1,640,000'],
          ...['6,200,000', '8,400,000', '32,800,000'],
          ...['62,000', '84,000', '328,000'],
        );
        p.row(
          'Change in Unrealized Gain / (Loss)',
          ...['627,500', '1,150,000', '3,900,000'],
          ...['12,550,000', '23,000,000', '78,000,000'],
          ...['125,500', '230,000', '780,000'],
        );
        p.row(
          'Ending NAV - Net of Incentive Allocation',
          ...['$20,050,000', '$20,050,000', '$20,050,000'],
          ...['$401,000,000', '$401,000,000', '$401,000,000'],
          ...['$4,025,000', '$4,040,000', '$4,130,000'],
        );
        p.skip(12);
        p.row('Total Commitment', '$25,000,000', '', '', '$500,000,000', '', '', '$5,000,000');
        p.row(
          'Ending Unfunded Commitment',
          ...['$5,500,000', '', '', '$110,000,000', '', '', '$1,100,000'],
        );
      },
      { width: 860, height: 612, size: 7, leading: 13 },
    ),
  ],

  /** The same template with nothing but a day in its title: our name and the times stand over the columns. */
  templateNamedOver: (): PaperPage[] => [
    page(
      (p) => {
        p.text('Example Growth Partners III, L.P.', { size: 12, leading: 16, x: 30 });
        p.text('Partner\u2019s Capital Account Statement (Unaudited) - as of June 30, 2026', {
          x: 30,
          leading: 22,
        });
        const blocks = [
          [360, 430, 500],
          [580, 655, 730],
        ];
        p.rowAt(
          blocks.map(([, middle]) => center((middle ?? 0) - 18)),
          [
            'Sample Beach Co-Invest I, L.P.\u2019s Allocation of Total Fund',
            'Total Fund (incl. GP Allocation)',
          ],
        );
        p.stops([left(30), ...blocks.flat().map((x) => right(x))]);
        const times = ['(Apr-26 - Jun-26)', '(Jan-26 - Jun-26)', '(Mar-21 - Jun-26)'];
        const three = ['QTD', 'YTD', 'Since Inception'];
        p.row('A. NAV Reconciliation', ...three, ...three);
        p.row('', ...times, ...times);
        p.row(
          'Beginning NAV - Net of Incentive Allocation',
          ...['$18,250,000', '$16,900,000', '$0'],
          ...['$365,000,000', '$338,000,000', '$0'],
        );
        p.row(
          'Contributions - Cash & Non-Cash',
          ...['1,750,000', '3,000,000', '19,500,000'],
          ...['35,000,000', '60,000,000', '390,000,000'],
        );
        p.row(
          'Distributions - Cash & Non-Cash (input positive values)',
          ...['(800,000)', '(1,250,000)', '(4,300,000)'],
          ...['(16,000,000)', '(25,000,000)', '(86,000,000)'],
        );
        p.text('Net Operating Income (Expense)', { x: 30 });
        p.row(
          '(Management Fees - Gross of Offsets, Waivers & Rebates)',
          ...['(80,000)', '(160,000)', '(1,200,000)'],
          ...['(1,600,000)', '(3,200,000)', '(24,000,000)'],
        );
        p.row(
          'Management Fee Rebate',
          ...['5,000', '10,000', '75,000'],
          ...['100,000', '200,000', '1,500,000'],
        );
        p.row(
          '(Partnership Expenses - Total)',
          ...['(12,500)', '(20,000)', '(165,000)'],
          ...['(250,000)', '(400,000)', '(3,300,000)'],
        );
        p.row(
          'Total Net Operating Income (Expense)',
          ...['(87,500)', '(170,000)', '(1,290,000)'],
          ...['(1,750,000)', '(3,400,000)', '(25,800,000)'],
        );
        p.row(
          'Realized Gain / (Loss)',
          ...['310,000', '420,000', '1,640,000'],
          ...['6,200,000', '8,400,000', '32,800,000'],
        );
        p.row(
          'Change in Unrealized Gain / (Loss)',
          ...['627,500', '1,150,000', '4,500,000'],
          ...['12,550,000', '23,000,000', '90,000,000'],
        );
        p.row(
          'Ending NAV - Net of Incentive Allocation',
          ...['$20,050,000', '$20,050,000', '$20,050,000'],
          ...['$401,000,000', '$401,000,000', '$401,000,000'],
        );
      },
      { width: 792, height: 612, size: 7, leading: 13 },
    ),
  ],

  /** Labels over two lines, with their figure on the second. */
  longLabels: (): PaperPage[] => [
    page((p) => {
      p.text('Example Meadow Growth Fund V, L.P.', { size: 13, leading: 18 });
      p.text('Individual Partner\u2019s Capital Account', { size: 11, leading: 16 });
      p.text('Six months ended June 30, 2026', { leading: 16 });
      p.text('Sample Beach Co-Invest I, L.P.', { leading: 24 });
      p.stops([left(72), right(540)]);
      p.text('Partner\u2019s capital account balance at');
      p.row('the beginning of the period', '$2,400,000');
      p.text('Capital contributions received from');
      p.row('the partner during the period', '350,000');
      p.text('Distributions paid to the partner');
      p.row('during the period', '(150,000)');
      p.text('Net increase (decrease) in partner\u2019s');
      p.row('capital resulting from operations', '92,000');
      p.text('Partner\u2019s capital account balance at');
      p.row('the end of the period', '$2,692,000');
    }),
  ],

  /** The account on the left, the commitment on the right, row beside row. */
  sideBySide: (): PaperPage[] => [
    page((p) => {
      p.middle('Sample Cove Opportunities Fund, L.P.', { size: 13, leading: 18 });
      p.middle('Capital Account Statement', { size: 11, leading: 14 });
      p.middle('Quarter ended June 30, 2026', { leading: 14 });
      p.middle('Sample Beach Co-Invest I, L.P.', { leading: 26 });
      p.stops([left(54), right(290), left(330), right(558)]);
      p.row('Capital Account', '', 'Commitment');
      p.row('Beginning balance', '$3,000,000', 'Capital commitment', '$5,000,000');
      p.row('Contributions', '400,000', 'Capital called to date', '3,600,000');
      p.row('Distributions', '(250,000)', 'Unfunded commitment', '$1,400,000');
      p.row('Net gain (loss)', '110,000', 'Distributions to date', '900,000');
      p.row('Ending balance', '$3,260,000', 'Recallable distributions', '200,000');
    }),
  ],

  /** Field names over one row of figures. */
  oneRow: (): PaperPage[] => [
    page(
      (p) => {
        p.text('Example Prairie Partners VI, L.P.', { size: 13, leading: 18, x: 40 });
        p.text('Statement of Investor Capital as of June 30, 2026', { x: 40, leading: 26 });
        p.stops([left(40), right(260), right(350), right(440), right(530), right(620), right(720)]);
        p.row('', 'Beginning', '', '', 'Net', 'Ending', 'Unfunded');
        p.row(
          'Investor',
          ...['Balance', 'Contributions', 'Distributions', 'Gain/(Loss)', 'Balance', 'Commitment'],
        );
        p.row(
          'Sample Beach Co-Invest I, L.P.',
          ...['$1,250,000', '$100,000', '($75,000)', '$41,000', '$1,316,000', '$640,000'],
        );
      },
      { width: 760, height: 500, size: 9 },
    ),
  ],

  /** Several of our accounts, one under the other, with their total. */
  severalAccounts: (): PaperPage[] => [
    page(
      (p) => {
        p.text('Example Growth Partners III, L.P.', { size: 13, leading: 18, x: 40 });
        p.text('Statement of Investor Accounts as of June 30, 2026', { x: 40, leading: 26 });
        p.stops([left(40), right(280), right(390), right(500), right(610), right(720)]);
        p.row(
          'Investor',
          ...['Commitment', 'Contributed', 'Distributed', 'Unfunded', 'Net Asset Value'],
        );
        p.row(
          'Sample Beach Co-Invest I, L.P.',
          ...['10,000,000', '7,800,000', '1,720,000', '2,200,000', '8,020,000'],
        );
        p.row(
          'Sample Beach Co-Invest II, L.P.',
          ...['15,000,000', '11,700,000', '2,580,000', '3,300,000', '12,030,000'],
        );
        p.row('Total', '25,000,000', '19,500,000', '4,300,000', '5,500,000', '20,050,000');
        p.skip(10);
        p.text('In US dollars.', { x: 40 });
      },
      { width: 760, height: 500, size: 9 },
    ),
  ],

  /** Figures in large type with their names under them, and the account in a table below. */
  cards: (): PaperPage[] => [
    page((p) => {
      p.text('Sample Willow Growth Equity II, L.P.', { size: 13, leading: 18 });
      p.text('Investor Statement | Q2 2026', { size: 11, leading: 16 });
      p.text('Prepared for: Sample Beach Co-Invest I, L.P.', { leading: 30 });
      p.rowAt([center(130), center(300), center(470)], ['$4.8M', '$12.0M', '1.32x'], {
        size: 18,
        leading: 16,
      });
      p.rowAt(
        [center(130), center(300), center(470)],
        ['Unfunded commitment', 'Total commitment', 'Net TVPI'],
        { size: 8, leading: 30 },
      );
      p.row('Beginning balance', '$8,100,000');
      p.row('Contributions', '$600,000');
      p.row('Distributions', '($0)');
      p.row('Change in value', '$255,000');
      p.row('Ending balance', '$8,955,000');
    }),
  ],

  /** A year of quarters across the page, the last of them ours. */
  fourQuarters: (): PaperPage[] => [
    page(
      (p) => {
        p.text('Trial Cypress Mezzanine Fund, L.P.', { size: 13, leading: 18, x: 40 });
        p.text('Capital account of Sample Beach Co-Invest I, L.P.', { x: 40, leading: 16 });
        p.text('Statement date: June 30, 2026', { x: 40, leading: 24 });
        p.stops([left(40), right(330), right(430), right(530), right(630)]);
        p.row('', 'Q3 2025', 'Q4 2025', 'Q1 2026', 'Q2 2026');
        p.row('Opening capital', '900,000', '980,000', '1,065,000', '1,090,000');
        p.row('Capital contributions', '60,000', '75,000', EN, '40,000');
        p.row('Capital distributions', EN, '(10,000)', '(5,000)', '(20,000)');
        p.row('Profit / (loss) allocation', '20,000', '20,000', '30,000', '25,000');
        p.row('Closing capital', '980,000', '1,065,000', '1,090,000', '1,135,000');
        p.skip(10);
        p.text('All amounts in USD', { x: 40 });
      },
      { width: 680, height: 500, size: 9 },
    ),
  ],

  /** The sum is not the balance printed under it. */
  doesNotAddUp: (): PaperPage[] => [
    page((p) => {
      p.text('Example Ridge Partners I, L.P.', { size: 13, leading: 18 });
      p.text('Capital Account Statement', { size: 11, leading: 16 });
      p.text('Quarter ended June 30, 2026', { leading: 24 });
      p.row('Beginning balance', '$1,000,000');
      p.row('Contributions', '200,000');
      p.row('Distributions', '(50,000)');
      p.row('Net gain', '30,000');
      p.row('Ending balance', '$1,190,000');
      p.skip(10);
      p.row('Total commitment', '$2,000,000');
      p.row('Contributions to date', '1,300,000');
      p.row('Unfunded commitment', '$650,000');
    }),
  ],

  /** Only the year so far, and a dash where nothing was called. */
  yearSoFar: (): PaperPage[] => [
    page((p) => {
      p.text('Example Summit Fund VII, L.P.', { size: 13, leading: 18 });
      p.text('Capital Account Statement', { size: 11, leading: 16 });
      p.text('For the period January 1, 2026 to June 30, 2026', { leading: 24 });
      p.row('Partner\u2019s capital, December 31, 2025', '$5,000,000');
      p.row('Capital contributions', EN);
      p.row('Capital distributions', '(400,000)');
      p.row('Net investment income', '35,000');
      p.row('Net appreciation on investments', '165,000');
      p.row('Partner\u2019s capital, June 30, 2026', '$4,800,000');
    }),
  ],

  /** Two columns, and not a word of what they are. */
  unnamedColumns: (): PaperPage[] => [
    page((p) => {
      p.text('Example Delta Fund II, L.P.', { size: 13, leading: 18 });
      p.text('Capital Account Statement', { size: 11, leading: 16 });
      p.text('As of June 30, 2026', { leading: 24 });
      p.stops([left(72), right(400), right(540)]);
      p.row('Beginning balance', '1,000,000', '800,000');
      p.row('Contributions', '100,000', '250,000');
      p.row('Distributions', '(40,000)', '(60,000)');
      p.row('Net gain', '15,000', '85,000');
      p.row('Ending balance', '1,075,000', '1,075,000');
    }),
  ],

  /** The financial statements of the whole vehicle: the partners, and none of them is us. */
  wholeVehicle: (): PaperPage[] => [
    page((p) => {
      p.middle('EXAMPLE CEDAR FUND, L.P.', { size: 13, leading: 18 });
      p.middle('STATEMENT OF CHANGES IN PARTNERS\u2019 CAPITAL', { size: 11, leading: 16 });
      p.middle('FOR THE QUARTER ENDED JUNE 30, 2026', { leading: 26 });
      p.stops([left(72), right(340), right(440), right(540)]);
      p.row('', 'General', 'Limited', '');
      p.row('', 'Partner', 'Partners', 'Total');
      p.row(
        'Partners\u2019 capital, beginning of period',
        '$1,000,000',
        '$99,000,000',
        '$100,000,000',
      );
      p.row('Capital contributions', '100,000', '9,900,000', '10,000,000');
      p.row('Capital distributions', '(50,000)', '(4,950,000)', '(5,000,000)');
      p.row('Net increase from operations', '40,000', '3,960,000', '4,000,000');
      p.row('Partners\u2019 capital, end of period', '$1,090,000', '$107,910,000', '$109,000,000');
    }),
  ],

  /** As a reporting system prints it: the investor beside the day it was made, six columns, labels over two lines. */
  systemPrinted: (): PaperPage[] => [
    page(
      (p) => {
        p.middle('Sample Harbor Opportunities Fund IV, L.P.', { size: 14, leading: 24 });
        p.text('Capital Account Statement', { size: 12, leading: 18 });
        p.text('For the period ended June 30, 2026', { leading: 22 });
        p.stops([left(130), left(208), left(424), left(524)]);
        p.row('Investor:', 'Sample Beach Co-Invest I, L.P.', 'Statement date:', 'August 14, 2026');
        p.row('Investor no.:', '000417', 'Reporting currency:', 'USD');
        p.skip(10);
        p.rowAt([center(357), center(615)], ['Your Account', 'Total Partnership']);
        p.stops([left(53), ...[307, 394, 480, 566, 653, 739].map(right)]);
        const times = ['Quarter to Date', 'Year to Date', 'Inception to Date'];
        p.row('Capital account activity', ...times, ...times);
        p.row(
          'Opening net asset value',
          ...['$ 18,250,000', '$ 16,900,000', '-', '$ 365,000,000', '$ 338,000,000', '-'],
        );
        p.row(
          'Contributions',
          ...['1,750,000', '3,000,000', '19,500,000', '35,000,000', '60,000,000', '390,000,000'],
        );
        p.row(
          'Distributions (including recallable distributions',
          ...['(800,000)', '(1,250,000)', '(4,300,000)'],
          ...['(16,000,000)', '(25,000,000)', '(86,000,000)'],
        );
        p.text('of $0)', { x: 53 });
        p.row(
          'Net investment income / (loss)',
          ...['(87,500)', '(170,000)', '(1,290,000)', '(1,750,000)', '(3,400,000)', '(25,800,000)'],
        );
        p.row(
          'Net realized gain / (loss) on investments',
          ...['310,000', '420,000', '1,640,000', '6,200,000', '8,400,000', '32,800,000'],
        );
        p.row(
          'Net change in unrealized gain / (loss) on',
          ...['627,500', '1,150,000', '4,500,000', '12,550,000', '23,000,000', '90,000,000'],
        );
        p.text('investments', { x: 53 });
        p.row(
          'Closing net asset value',
          ...['$ 20,050,000', '$ 20,050,000', '$ 20,050,000'],
          ...['$ 401,000,000', '$ 401,000,000', '$ 401,000,000'],
        );
        p.skip(10);
        p.stops([left(53), right(324), right(425)]);
        p.row('Commitment', 'Your Account', 'Total Partnership');
        p.row('Total commitment', '25,000,000', '500,000,000');
        p.row('Contributions subject to commitment', '(19,500,000)', '(390,000,000)');
        p.row('Unfunded commitment', '5,500,000', '110,000,000');
        p.skip(10);
        p.stops([left(53), ...[288, 353, 418, 482].map(right)]);
        p.row('Performance since inception', 'Net IRR', 'TVPI', 'DPI', 'RVPI');
        p.row('Your account', '14.8%', '1.25x', '0.22x', '1.03x');
        p.row('Partnership (gross)', '21.9%', '1.42x', 'n/a', 'n/a');
      },
      { width: 792, height: 612, size: 8, margin: 53, leading: 14 },
    ),
  ],

  /** Two accounts of ours in one file, a page for each. */
  twoInOneFile: (): PaperPage[] =>
    (
      [
        ['Sample Beach Co-Invest I, L.P.', '2,000,000', '100,000', '2,140,000', '40,000'],
        ['Sample Beach Co-Invest II, L.P.', '3,000,000', '150,000', '3,210,000', '60,000'],
      ] as const
    ).map(([account, opening, contributions, closing, gain]) =>
      page((p) => {
        p.text('Example Growth Partners III, L.P.', { size: 13, leading: 18 });
        p.text('Capital Account Statement', { size: 11, leading: 16 });
        p.text('Quarter ended June 30, 2026', { leading: 16 });
        p.text(`Investor: ${account}`, { leading: 24 });
        p.row('Beginning balance', `$${opening}`);
        p.row('Contributions', contributions);
        p.row('Distributions', '0');
        p.row('Net gain', gain);
        p.row('Ending balance', `$${closing}`);
      }),
    ),
} as const;

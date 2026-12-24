import { left, page, right } from './papers.js';
import type { Page, PaperPage, Stop } from './papers.js';

/*
 * Made-up reports of six houses that each draw their schedule of investments their own way. The
 * names, the figures and the houses are invented; the forms are those such reports have.
 */

const WIDE = { width: 792, height: 612, size: 8, leading: 13, margin: 40 };

/** Lines of a table, its cells parted by "|". */
function rows(p: Page, stops: readonly Stop[], ...lines: readonly string[]): void {
  for (const line of lines)
    p.rowAt(
      stops,
      line.split('|').map((cell) => (cell.trim() === '' ? null : cell.trim())),
    );
}
const middle = (p: Page, ...lines: readonly string[]): void => {
  for (const line of lines) p.middle(line);
};

export const HOUSES = {
  /** By sector with subtotals and over two pages: where, since when, the share of net assets. */
  bySector: (): PaperPage[] => {
    const stops = [left(54), left(210), left(290), right(400), right(480), right(558)];
    const heads = (p: Page, title: string): void => {
      middle(p, 'Example Growth Partners III, L.P.', title, 'September 30, 2026');
      middle(p, '(in thousands of U.S. dollars)');
      p.skip(10);
      rows(p, stops, '||Date of Initial|||% of Net');
      rows(p, stops, 'Portfolio Company|Location|Investment|Cost|Fair Value|Assets');
    };
    return [
      page(
        (p) => {
          heads(p, 'Condensed Schedule of Investments (Unaudited)');
          p.text('Healthcare', { x: 54 });
          rows(
            p,
            stops,
            'Trial Cedar Dental, Inc.|Austin, TX|March 14, 2022|84,500|161,200|14.9%',
            'Trial Fern Clinics, LLC|Denver, CO|June 30, 2023|41,250|40,100|3.7%',
            'Total Healthcare|||125,750|201,300|18.6%',
          );
          p.text('Software', { x: 54 });
          rows(
            p,
            stops,
            'Trial Oak Software, Inc.|Boston, MA|January 5, 2021|120,000|310,750|28.7%',
            'Trial Elm Systems GmbH|Munich, Germany|October 1, 2024|66,300|66,300|6.1%',
          );
        },
        { size: 9 },
      ),
      page(
        (p) => {
          heads(p, 'Condensed Schedule of Investments (Unaudited), continued');
          p.text('Software (continued)', { x: 54 });
          rows(
            p,
            stops,
            'Trial Alder Data Limited|London, United Kingdom|May 20, 2025|35,000|38,500|3.6%',
            'Total Software|||221,300|415,550|38.4%',
            'Total Investments|||347,050|616,850|57.0%',
            'Cash and other net assets||||465,350|43.0%',
            'Net Assets||||1,082,200|100.0%',
          );
        },
        { size: 9 },
      ),
    ];
  },

  /** Across a wide page in millions: the month of each investment, what came back beside what is left. */
  acrossThePage: (): PaperPage[] => {
    const stops = [
      ...[left(40), left(170), left(250), left(330), right(440), right(505), right(570)],
      ...[right(635), right(690), right(730), right(765)],
    ];
    return [
      page((p) => {
        p.text('Example Harbor Growth Fund II, L.P.', { size: 14, leading: 20 });
        p.text('Quarterly Report: Third Quarter 2026');
        p.text('Portfolio Summary as of September 30, 2026 ($ in millions)');
        p.skip(10);
        rows(
          p,
          stops,
          '|||Investment|Fund|Invested|Realized|Unrealized|Total|Gross|Gross',
          'Company|Sector|Country|Date|Ownership|Capital|Proceeds|Value|Value|MOIC|IRR',
          'Trial Cedar Holdings|Healthcare|United States|Mar-22|62.0%|$61.2|$2.0|$94.8|$96.8|1.6x|14.2%',
          'Trial Birch Foods|Consumer|Canada|Jun-23|48.5%|55.4|-|71.9|71.9|1.3x|9.1%',
          'Trial Fir Logistics|Industrials|Germany|Nov-24|100.0%|30.0|-|28.4|28.4|0.9x|(3.0%)',
          'Total|||||$146.6|$2.0|$195.1|$197.1|1.3x|11.0%',
        );
      }, WIDE),
    ];
  },

  /** The securities of each company on lines under its name, by region. */
  bySecurity: (): PaperPage[] => {
    const stops = [left(54), right(380), right(470), right(558)];
    const under = [left(74), ...stops.slice(1)];
    return [
      page(
        (p) => {
          middle(p, 'Trial Northgate Buyout IV, L.P.', 'Consolidated Schedule of Investments');
          middle(p, 'As of June 30, 2026', '(expressed in U.S. dollars)');
          p.skip(8);
          rows(p, stops, '|Percentage of||');
          rows(
            p,
            stops,
            'Investments in portfolio companies|Partners\u2019 Capital|Cost|Fair Value',
          );
          p.text('North America', { x: 54 });
          p.text('Trial Pike Packaging, Inc.', { x: 64 });
          rows(
            p,
            under,
            'Class A common units|12.1%|40,000,000|58,250,000',
            'Senior subordinated note, 11.0%, due 2030|3.1%|15,000,000|15,000,000',
          );
          p.text('Trial Quarry Tools, LLC', { x: 64 });
          rows(p, under, 'Preferred units|8.4%|32,500,000|40,400,000');
          rows(p, stops, 'Total North America|23.6%|87,500,000|113,650,000');
          p.text('Europe', { x: 54 });
          p.text('Trial Reed Foods Holdings S.\u00e0 r.l.', { x: 64 });
          rows(p, under, 'Ordinary shares|5.0%|21,000,000|24,100,000');
          rows(
            p,
            stops,
            'Total Europe|5.0%|21,000,000|24,100,000',
            'Total investments|28.6%|108,500,000|137,750,000',
          );
        },
        { size: 9 },
      ),
    ];
  },

  /** A plain list in thousands of euros, written as the continent writes them, and no total. */
  withoutTotal: (): PaperPage[] => [
    page(
      (p) => {
        const stops = [left(54), left(200), left(300), right(430), right(500), right(560)];
        p.text('Sample Lakeside Mid-Market Fund V SCSp', { size: 13, leading: 20 });
        p.text('Investor Report Q2 2026');
        p.text('Current portfolio companies at 30 June 2026 (EUR thousands)');
        p.skip(10);
        rows(
          p,
          stops,
          'Company|Headquarters|Entry date|Stake|Cost|NAV',
          'Trial Holm Marine AS|Bergen, Norway|15.02.2021|71%|24.500|51.300',
          'Trial Iris Optik GmbH|Germany|01.07.2022|55%|18.200|22.750',
          'Trial Juniper B.V.|Netherlands|30.11.2023|84%|31.000|31.000',
        );
      },
      { size: 9 },
    ),
  ],

  /** This quarter beside the one before and what changed; what they do in words of their own. */
  twoQuarters: (): PaperPage[] => {
    const stops = [
      ...[left(40), left(180), left(270), right(380), right(450), right(530), right(610)],
      right(690),
    ];
    return [
      page((p) => {
        p.text('Example Ridge Fund VI, L.P.', { size: 14, leading: 20 });
        p.text('Report to Limited Partners');
        p.text('Quarter ended June 30, 2026');
        p.text('Investment summary (US$ 000)');
        p.skip(10);
        rows(
          p,
          stops,
          '||Acquisition|Fully Diluted|Total|Fair Value|Fair Value|Change in',
          'Portfolio Company|Industry|Date|Ownership|Invested|3/31/2026|6/30/2026|Fair Value',
          'Trial Cove Pharma Services|Healthcare Services|2/11/2020|58.3%|90,000|188,000|201,500|13,500',
          'Trial Dune Aviation|Aerospace & Defense|8/9/2021|91.0%|75,400|80,100|77,900|(2,200)',
          'Trial Echo Learning|Education|12/1/2022|45.0%|52,000|60,000|64,250|4,250',
          'Total Portfolio||||217,400|328,100|343,650|15,550',
        );
      }, WIDE),
    ];
  },

  /** What is held and what was sold, each with its total, and the total of both. */
  heldAndSold: (): PaperPage[] => [
    page(
      (p) => {
        const stops = [left(54), left(215), right(360), right(440), right(520)];
        p.text('Example Summit Opportunities Fund, L.P.');
        p.text('Track record as of December 31, 2025');
        p.text('$ in millions');
        p.skip(8);
        rows(p, stops, 'Company|Initial Investment|Invested|Realized|Unrealized');
        p.text('Unrealized investments', { x: 54 });
        rows(
          p,
          stops,
          'Trial Kite Robotics|Q2 2021|45.0|0.0|102.4',
          'Trial Lark Hospitality|Q4 2022|38.5|5.0|41.2',
          'Total unrealized||83.5|5.0|143.6',
        );
        p.text('Realized investments', { x: 54 });
        rows(
          p,
          stops,
          'Trial Moss Chemicals|Q1 2018|25.0|71.3|0.0',
          'Total realized||25.0|71.3|0.0',
          'Total||108.5|76.3|143.6',
        );
      },
      { size: 9 },
    ),
  ],
} as const;

import { describe, expect, it } from 'vitest';
import { labelReader, mannerOf, readLines } from './lines.js';
import { paperOfPdf } from './paper.js';
import { tablesOf } from './tables.js';
import type { Heading } from './headings.js';
import type { Row, Section } from './tables.js';
import { center, left, page, pdfOf, right } from './test/papers.js';
import type { Page, PageOptions, PaperPage } from './test/papers.js';
import { ACCOUNT_WORDS } from './vocabulary.js';

const words = (parts: (string | number | null | undefined | false)[]): string =>
  parts.filter((part) => part !== null && part !== undefined && part !== false).join(', ');
const heading = (said: Heading | Section): string =>
  words([
    said.name?.concept,
    said.when,
    said.prior === null ? null : `prior ${said.prior}`,
    said.asOf,
    said.scope,
    said.total && 'total',
    said.note === null ? null : `in ${said.note.scale ?? said.note.currency ?? '?'}`,
    'account' in said && said.account !== null && `account ${said.account}`,
  ]);
const figures = (row: Row): string =>
  row.figures
    .map(({ amount, heading: over }) => {
      const said = heading(over);
      return `${amount.value ?? 'nothing'}${said === '' ? '' : ` [${said}]`}`;
    })
    .join(' | ');
/** A row in one line: its section, its name, and each figure with what stands over it. */
const brief = (row: Row): string => {
  const { label } = row;
  const name = words([label.name?.concept ?? `"${label.text}"`, label.when, label.asOf]);
  const section = heading(row.section);
  return `${section === '' ? '' : `{${section}} `}${name}: ${figures(row)}`;
};

const rows = (draw: (page: Page) => void, options?: PageOptions): Promise<string[]> =>
  rowsOf(page(draw, options));
async function rowsOf(...pages: PaperPage[]): Promise<string[]> {
  const paper = paperOfPdf(await pdfOf(...pages));
  const manner = mannerOf(paper);
  const label = labelReader(ACCOUNT_WORDS, manner.order);
  return tablesOf(readLines(paper, manner, label), label).flatMap((table) => table.rows.map(brief));
}

describe('tablesOf', () => {
  it('reads three periods side by side', async () => {
    const read = await rows(
      (p) => {
        p.middle('Capital Account Statement');
        p.row('', 'Quarter', 'Year', 'Inception');
        p.row('', 'to date', 'to date', 'to date');
        p.row('Beginning balance', '18,420,000', '17,000,000', '-');
        p.row('Contributions', '2,000,000', '3,000,000', '18,420,000');
        p.row('Ending balance', '20,940,000', '20,940,000', '20,940,000');
      },
      { stops: [left(72), right(340), right(440), right(540)] },
    );
    expect(read).toEqual([
      'balance, opening: 18420000 [quarter] | 17000000 [year] | nothing [to_date]',
      'contributions: 2000000 [quarter] | 3000000 [year] | 18420000 [to_date]',
      'balance, closing: 20940000 [quarter] | 20940000 [year] | 20940000 [to_date]',
    ]);
  });

  it('keeps the name over a list of times or days for the whole list', async () => {
    const read = await rows((p) => {
      p.text('Net asset value');
      p.row('   Beginning of period', '1,000,000');
      p.row('   End of period', '1,200,000');
      p.text('Capital contributions');
      p.row('Current quarter', '200,000');
      p.row('Since inception', '900,000');
      p.text("Partners' capital");
      p.row('March 31, 2026', '1,000,000');
      p.row('June 30, 2026', '1,200,000');
    });
    expect(read).toEqual([
      '{balance} "Beginning of period", opening: 1000000',
      '{balance} "End of period", closing: 1200000',
      '{contributions} "Current quarter", quarter: 200000',
      '{contributions} "Since inception", to_date: 900000',
      '{balance} "March 31, 2026", 2026-03-31: 1000000',
      '{balance} "June 30, 2026", 2026-06-30: 1200000',
    ]);
  });

  it('joins a label set over two or three lines, with its figure on any of them', async () => {
    const read = await rows((p) => {
      p.row("Partners' capital,", '');
      p.row('beginning of period', '18,420,000');
      p.row("Net increase in partners' capital", '870,000');
      p.row('resulting from operations', '');
      p.row('Net change in unrealized', '');
      p.row('appreciation (depreciation)', '');
      p.row('on investments', '500,000');
      p.row('Unfunded', '');
      p.row('Commitment', '6,580,000');
      p.row('Net asset value', '');
      p.row('', '20,940,000');
    });
    expect(read).toEqual([
      'balance, opening: 18420000',
      'gain: 870000',
      'unrealized: 500000',
      'unfunded: 6580000',
      'balance: 20940000',
    ]);
  });

  it('knows which rows stand under which words', async () => {
    const read = await rows((p) => {
      p.text('Commitment summary');
      p.row('Total commitment', '25,000,000');
      p.text('Since inception');
      p.row('Contributions', '18,420,000');
      p.row('Distributions', '1,000,000');
      p.text('Contributions for the period:');
      p.row('   Investments', '1,900,000');
      p.rowAt([left(90), right(540)], ['Management fees', '100,000']);
      p.row('Total contributions', '2,000,000');
    });
    expect(read).toEqual([
      'commitment: 25000000',
      '{to_date} contributions: 18420000',
      '{to_date} distributions: 1000000',
      '{contributions, period} "Investments": 1900000',
      '{contributions, period} management_fees: 100000',
      '{period} contributions: 2000000',
    ]);
  });

  it('parts two tables that stand side by side', async () => {
    const read = await rows(
      (p) => {
        p.row('Since inception', '', 'Current quarter', '');
        p.row('Commitment', '25,000,000', 'Beginning balance', '18,420,000');
        p.row('Contributions', '18,420,000', 'Contributions', '2,000,000');
        p.row('Distributions', '1,000,000', 'Distributions', '350,000');
        p.row('', '', 'Ending balance', '20,940,000');
      },
      { stops: [left(72), right(290), left(320), right(540)] },
    );
    expect(read).toEqual([
      '{to_date} commitment: 25000000',
      '{to_date} contributions: 18420000',
      '{to_date} distributions: 1000000',
      '{quarter} balance, opening: 18420000',
      '{quarter} contributions: 2000000',
      '{quarter} distributions: 350000',
      '{quarter} balance, closing: 20940000',
    ]);
  });

  it('reads fields named across the top, with the accounts down the side', async () => {
    const read = await rows(
      (p) => {
        p.row('Investor', 'Commitment', 'Contributions', 'Net asset');
        p.row('', '', 'to date', 'value');
        p.row('Sample Beach Co-Invest I', '25,000,000', '18,420,000', '20,940,000');
        p.row('Sample Beach Co-Invest II', '10,000,000', '7,000,000', '8,000,000');
        p.row('Total', '35,000,000', '25,420,000', '28,940,000');
      },
      { stops: [left(72), right(340), right(440), right(540)] },
    );
    expect(read).toEqual([
      '"Sample Beach Co-Invest I": 25000000 [commitment] | 18420000 [contributions, to_date] | 20940000 [balance]',
      '"Sample Beach Co-Invest II": 10000000 [commitment] | 7000000 [contributions, to_date] | 8000000 [balance]',
      '"Total": 35000000 [commitment] | 25420000 [contributions, to_date] | 28940000 [balance]',
    ]);
  });

  it.each([
    ['words of its own', ['Account summary']],
    ['its headings alone', []],
  ])('gives the table under two of them %s', async (_what, over) => {
    const read = await rows((p) => {
      p.stops([left(72), right(270), left(340), right(540)]);
      p.row('Commitment', '25,000,000', 'NAV', '20,940,000');
      p.row('Contributions', '18,000,000', 'Unfunded commitment', '7,000,000');
      for (const line of over) p.text(line);
      p.stops([left(72), right(250), right(330), right(410), right(490)]);
      p.row('', 'Q2 2026', 'Q1 2026', 'YTD 2026', 'Q2 2025');
      p.row('Contributions', '200,000', '100,000', '300,000', '400,000');
      p.row('Distributions', '20,000', '10,000', '30,000', '40,000');
    });
    expect(read.slice(4)).toEqual([
      'contributions: 200000 [2026-06-30] | 100000 [2026-03-31] | 300000 [year] | 400000 [2025-06-30]',
      'distributions: 20000 [2026-06-30] | 10000 [2026-03-31] | 30000 [year] | 40000 [2025-06-30]',
    ]);
  });

  it('reads figures set as cards, named above or below', async () => {
    const stops = [center(130), center(300), center(470)];
    const above = await rows(
      (p) => {
        p.row('Commitment', 'Net asset value', 'Net IRR');
        p.row('$25,000,000', '$20,940,000', '12.5%');
      },
      { stops },
    );
    const below = await rows(
      (p) => {
        p.row('$25,000,000', '$20,940,000', '12.5%');
        p.row('Commitment', 'Net asset value', 'Net IRR');
      },
      { stops },
    );
    const cards = ['"": 25000000 [commitment] | 20940000 [balance] | 0.125 [net_irr]'];
    expect(above).toEqual(cards);
    expect(below).toEqual(cards);
  });

  it('takes a title for no account, and the name behind the word for one', async () => {
    const read = await rows((p) => {
      p.text('Partner Capital Statement');
      p.row('Beginning balance', '1,000,000');
      p.skip(20);
      p.text('Account Sample Beach Co-Invest I');
      p.row('Ending balance', '1,200,000');
    });
    expect(read).toEqual([
      'balance, opening: 1000000',
      '{account Sample Beach Co-Invest I} balance, closing: 1200000',
    ]);
  });

  it('names a row of a list without the day and the trade in columns beside it', async () => {
    const paper = paperOfPdf(
      await pdfOf(
        page(
          (p) => {
            p.row('Trade', 'Company', 'Invested on', 'Commitment', 'Contributions');
            p.row('Healthcare', 'Example Fern Clinics', '2-Feb-24', '1,000', '900');
            p.row('Energy', 'Sample Tide Energy', '30-Sep-24', '2,000', '1,500');
            p.row('', 'Total', '', '3,000', '2,400');
          },
          { stops: [left(72), left(150), left(290), right(450), right(540)] },
        ),
      ),
    );
    const manner = mannerOf(paper);
    const label = labelReader(ACCOUNT_WORDS, manner.order);
    const [table] = tablesOf(readLines(paper, manner, label), label);
    expect(table?.rows.map(({ who, label: own }) => [who, own.text, own.asOf])).toEqual([
      ['Example Fern Clinics', 'Healthcare Example Fern Clinics', null],
      ['Sample Tide Energy', 'Energy Sample Tide Energy', null],
      ['Total', 'Total', null],
    ]);
  });

  it('keeps whose account it is under the headings inside a table', async () => {
    const read = await rows((p) => {
      p.text('Investor: Sample Beach Co-Invest I, L.P.');
      p.row('Beginning balance', '1,000');
      p.text('Cash flows');
      p.row('Contributions', '200');
      p.row('Distributions', '(50)');
      p.text('Investor: Sample Beach Co-Invest II, L.P.');
      p.row('Beginning balance', '4,000');
      p.text('Cash flows');
      p.row('Contributions', '700');
      p.text('Total of all investors');
      p.row('Contributions', '900');
    });
    expect(read).toEqual([
      '{account Sample Beach Co-Invest I, L.P.} balance, opening: 1000',
      '{account Sample Beach Co-Invest I, L.P.} contributions: 200',
      '{account Sample Beach Co-Invest I, L.P.} distributions: -50',
      '{account Sample Beach Co-Invest II, L.P.} balance, opening: 4000',
      '{account Sample Beach Co-Invest II, L.P.} contributions: 700',
      '{partners, total} contributions: 900',
    ]);
  });

  it('takes no date of the paper for the time of the account beside it', async () => {
    const read = await rows(
      (p) => {
        p.row('Investor:', 'Sample Beach Co-Invest I, L.P.', 'Statement date:', 'August 14, 2026');
        p.row('Investor no.:', '000417', 'Currency:', 'USD');
        p.rowAt([left(54), right(540)], ['Contributions', '1,750,000']);
      },
      { stops: [left(54), left(130), left(330), left(430)] },
    );
    expect(read).toEqual(['{account Sample Beach Co-Invest I, L.P.} contributions: 1750000']);
  });

  it('takes the words a label goes on with for part of it, known or not', async () => {
    const read = await rows((p) => {
      p.text('Investor: Sample Beach Co-Invest I, L.P.');
      p.row('Beginning balance', '1,000');
      p.row('Distributions (including recallable distributions', '(800)');
      p.text('of $0)');
      p.row('Net asset value', '102');
      p.text('per unit');
      p.row('Contributions', '300');
      p.text('to escrow');
      p.row('Ending balance', '1,250');
    });
    expect(read).toEqual([
      '{account Sample Beach Co-Invest I, L.P.} balance, opening: 1000',
      '{account Sample Beach Co-Invest I, L.P.} distributions: -800',
      '{account Sample Beach Co-Invest I, L.P.} "Net asset value per unit": 102',
      '{account Sample Beach Co-Invest I, L.P.} "Contributions to escrow": 300',
      '{account Sample Beach Co-Invest I, L.P.} balance, closing: 1250',
    ]);
  });

  it('takes a column of yes and no for no column of the figures further down', async () => {
    const read = await rows((p) => {
      const stops = [left(72), right(340), right(440), right(520)];
      p.rowAt(stops, ['Component', 'Total fund', 'Your share', 'Recallable']);
      p.rowAt(stops, ['Management fees', '900,000', '45,000', 'Yes']);
      p.rowAt(stops, ['Investment income', '120,000', '6,000', 'No']);
      p.text('Your position after this distribution:');
      p.rowAt([left(72), right(540)], ['Commitment', '10,000,000']);
      p.rowAt([left(72), right(540)], ['Unfunded commitment (including recallable', '2,150,000']);
      p.text('amounts)');
      p.rowAt([left(72), right(540)], ['Cumulative distributions', '5,871,000']);
    });
    expect(read).toEqual([
      'management_fees: 900000 [fund] | 45000 [ours]',
      'income: 120000 [fund] | 6000 [ours]',
      'commitment: 10000000',
      'unfunded: 2150000',
      'distributions, to_date: 5871000',
    ]);
  });

  it('starts a new table where words stand over figures set elsewhere', async () => {
    const read = await rows((p) => {
      const stops = [left(72), right(400), right(508)];
      p.rowAt(stops, ['EUR', 'Total Fund', 'Your Share']);
      p.rowAt(stops, ['Capital gains', '24,000,000', '768,000']);
      p.rowAt(stops, ['Net distribution', '62,400,000', '1,996,800']);
      p.text('Your position in the Fund');
      p.rowAt([left(77), right(425)], ['Commitment', 'EUR 24,000,000']);
      p.rowAt([left(77), right(425)], ['Contributions', 'EUR 19,200,000']);
    });
    expect(read.slice(-2)).toEqual([
      '{ours} commitment: 24000000',
      '{ours} contributions: 19200000',
    ]);
    // Rows that go on in the same columns belong to the same table, whatever stands between them.
    const same = await rows((p) => {
      const stops = [left(72), right(400), right(508)];
      p.rowAt(stops, ['', 'Total Fund', 'Your Share']);
      p.rowAt(stops, ['Capital gains', '24,000,000', '768,000']);
      p.text('Commitment');
      p.rowAt(stops, ['Commitment', '$500,000,000', '$24,000,000']);
      p.text('Later');
      p.rowAt(stops, ['Contributions', '(9)', '(1)']);
    });
    expect(same).toEqual([
      'realized: 24000000 [fund] | 768000 [ours]',
      '{commitment} commitment: 500000000 [fund] | 24000000 [ours]',
      'contributions: -9 [fund] | -1 [ours]',
    ]);
  });

  it('starts a new table where new headings stand', async () => {
    const read = await rows(
      (p) => {
        p.row('Account Sample Beach Co-Invest I', 'US$ millions');
        p.row('Commitment', '25.00');
        p.row('Account Sample Beach Co-Invest II', 'US$ thousands');
        p.row('Commitment', '10,000');
        p.row('Totals', 'US$ millions');
        p.row('Total commitment', '35.00');
      },
      { stops: [left(72), right(540)] },
    );
    expect(read).toEqual([
      '{account Sample Beach Co-Invest I} commitment: 25.00 [in millions]',
      '{account Sample Beach Co-Invest II} commitment: 10000 [in thousands]',
      '{total} commitment: 35.00 [in millions]',
    ]);
  });

  it('knows a heading that stands beside the figure above it and over those below', async () => {
    const read = await rows(
      (p) => {
        p.rowAt([left(72), left(200)], ['Commitment percentage', '4.00%']);
        p.row('Component', 'Total Fund', 'Your share');
        p.row('Contributions', '18,000,000', '720,000');
        p.row('Distributions', '9,500,000', '380,000');
      },
      { stops: [left(72), right(410), right(500)] },
    );
    expect(read.slice(1)).toEqual([
      'contributions: 18000000 [fund] | 720000 [ours]',
      'distributions: 9500000 [fund] | 380000 [ours]',
    ]);
  });

  it('reads on past comments that stand beside its rows', async () => {
    const read = await rows(
      (p) => {
        p.row('', 'Jun-25', 'Jun-26', 'Commentary');
        p.rowAt([left(40), right(200), right(260)], ['Contributions', '97', '125'], { leading: 7 });
        p.text('The fund called capital twice in the year for its new companies.', {
          x: 300,
          leading: 8,
        });
        p.row('Distributions', '60', '40', 'Nothing was paid out in the first quarter');
        p.row('Ending balance', '137', '185');
      },
      { stops: [left(40), right(200), right(260), left(300)], size: 8 },
    );
    expect(read).toEqual([
      'contributions: 97 [2025-06-30] | 125 [2026-06-30]',
      'distributions: 60 [2025-06-30] | 40 [2026-06-30]',
      'balance, closing: 137 [2025-06-30] | 185 [2026-06-30]',
    ]);
  });

  it('leaves the numbers of a chart beside the table out of its rows', async () => {
    const read = await rows(
      (p) => {
        p.rowAt([left(40), left(330)], ['Account summary', 'Balance by quarter']);
        p.row('', 'Q2 2025', 'Q2 2026');
        for (const [bar, x] of [
          ['185', 500],
          ['170', 460],
          ['150', 380],
          ['0', 330],
        ] as const) {
          const [name, before, now] = {
            185: ['Beginning balance', '100', '160'],
            170: ['Contributions', '97', '125'],
            150: ['Distributions', '60', '40'],
            0: ['Ending balance', '137', '185'],
          }[bar];
          p.row(name ?? '', before ?? '', now ?? '');
          p.skip(-7);
          p.text(bar, { x, leading: 7 });
        }
        p.skip(-7);
        p.rowAt([left(40), right(200), right(260), left(420)], ['Net gain', '0', '-60', '165']);
      },
      { stops: [left(40), right(200), right(260)], size: 8 },
    );
    expect(read).toEqual([
      'balance, opening: 100 [2025-06-30] | 160 [2026-06-30]',
      'contributions: 97 [2025-06-30] | 125 [2026-06-30]',
      'distributions: 60 [2025-06-30] | 40 [2026-06-30]',
      'balance, closing: 137 [2025-06-30] | 185 [2026-06-30]',
      'gain: 0 [2025-06-30] | -60 [2026-06-30]',
    ]);
  });

  it('takes a remark under a card for no heading of the table below', async () => {
    const read = await rows(
      (p) => {
        p.rowAt([center(130), center(300), center(470)], ['Commitment', 'Balance', 'Net TVPI']);
        p.rowAt([center(130), center(300), center(470)], ['$25.0', '$20.9', '1.6x']);
        p.rowAt(
          [center(130), center(300), center(470)],
          ['74% called', '+13.4% YoY', 'vs. 1.5x at year end'],
        );
        p.row('Account summary');
        p.row('', 'Quarter', 'Year');
        p.row('Contributions', '2.0', '3.0');
      },
      { stops: [left(72), right(320), right(490)] },
    );
    expect(read.slice(1)).toEqual(['contributions: 2.0 [quarter] | 3.0 [year]']);
  });

  it('lays headings set left in their cells on the figures set right in them', async () => {
    const read = await rows(
      (p) => {
        p.rowAt([left(72), left(236), left(386)], ['Description', 'Fund', 'Investor']);
        p.row('Contributions', '58,000,000', '1,160,000');
        p.row('Distributions', '4,500,000', '90,000');
        p.row('Net asset value', '62,500,000', '1,250,000');
      },
      { stops: [left(72), right(376), right(526)] },
    );
    expect(read).toEqual([
      'contributions: 58000000 [fund] | 1160000 [ours]',
      'distributions: 4500000 [fund] | 90000 [ours]',
      'balance: 62500000 [fund] | 1250000 [ours]',
    ]);
  });

  it('lays a heading that starts with the first of its columns on all of them', async () => {
    const read = await rows(
      (p) => {
        p.rowAt([left(180), left(360)], ['Quarter to date', 'Inception to date']);
        p.rowAt(
          [left(180), left(270), left(360), left(450)],
          ['Fund', 'Investor', 'Fund', 'Investor'],
        );
        p.row('Contributions', '4,000,000', '100,000', '80,000,000', '2,000,000');
        p.row('Distributions', '1,000,000', '25,000', '20,000,000', '500,000');
      },
      { stops: [left(72), right(265), right(355), right(445), right(535)] },
    );
    expect(read).toEqual([
      'contributions: 4000000 [quarter, fund] | 100000 [quarter, ours] | 80000000 [to_date, fund] | 2000000 [to_date, ours]',
      'distributions: 1000000 [quarter, fund] | 25000 [quarter, ours] | 20000000 [to_date, fund] | 500000 [to_date, ours]',
    ]);
  });

  it('lays headings set in the middle of wide cells on the figures at their right', async () => {
    const read = await rows(
      (p) => {
        const middles = [center(130), center(260), center(390), center(505)];
        p.rowAt(middles, ['Description', 'Current period', 'Year to date', 'Inception to date']);
        p.row('Beginning balance', '7,900,000', '8,350,000', '-');
        p.row('Contributions', '250,000', '500,000', '9,000,000');
        p.row('Ending balance', '7,700,000', '7,700,000', '7,700,000');
      },
      { stops: [left(72), right(323), right(453), right(560)] },
    );
    expect(read).toEqual([
      'balance, opening: 7900000 [period] | 8350000 [year] | nothing [to_date]',
      'contributions: 250000 [period] | 500000 [year] | 9000000 [to_date]',
      'balance, closing: 7700000 [period] | 7700000 [year] | 7700000 [to_date]',
    ]);
  });

  it('lays the headings of a table on the one under it that has as many columns and none', async () => {
    const read = await rows(
      (p) => {
        p.row('', 'Fund', 'Investor');
        p.row('Beginning balance', '412,600,000', '20,630,000');
        p.row('Ending balance', '430,000,000', '21,500,000');
        p.skip(10);
        p.text('Commitment reconciliation');
        p.stops([left(72), right(330), right(540)]);
        p.row('Total commitment', '500,000,000', '25,000,000');
        p.row('Unfunded commitment', '150,000,000', '7,500,000');
      },
      { stops: [left(72), right(400), right(540)] },
    );
    expect(read).toEqual([
      'balance, opening: 412600000 [fund] | 20630000 [ours]',
      'balance, closing: 430000000 [fund] | 21500000 [ours]',
      'commitment: 500000000 [fund] | 25000000 [ours]',
      'unfunded: 150000000 [fund] | 7500000 [ours]',
    ]);
  });

  // What is the same over every column does not say which is which: the table above does.
  it.each([
    ['', 'EUR', 'EUR', '[fund, in EUR]', '[ours, in EUR]'],
    ['Summary', 'EUR', 'EUR', '[fund, in EUR]', '[ours, in EUR]'],
    ['', 'Inception to date', 'Inception to date', '[to_date, fund]', '[to_date, ours]'],
    ['', 'EUR', 'USD', '[in EUR]', '[in USD]'],
    ['', 'June 30, 2026', 'December 31, 2025', '[2026-06-30]', '[2025-12-31]'],
  ])('lays them on rows under "%s | %s | %s" as well: %s %s', async (name, a, b, first, second) => {
    const read = await rows(
      (p) => {
        p.row('', 'Fund', 'Investor');
        p.row('Beginning balance', '412,600,000', '20,630,000');
        p.row('Ending balance', '430,000,000', '21,500,000');
        p.row(name, a, b);
        p.row('Total commitment', '500,000,000', '25,000,000');
      },
      { stops: [left(72), right(400), right(540)] },
    );
    expect(read).toEqual([
      'balance, opening: 412600000 [fund] | 20630000 [ours]',
      'balance, closing: 430000000 [fund] | 21500000 [ours]',
      `commitment: 500000000 ${first} | 25000000 ${second}`,
    ]);
  });

  it('leaves a heading over nothing out of the column beside it', async () => {
    const read = await rows(
      (p) => {
        p.row('', 'Quarter to date', 'Year to date');
        p.row('Beginning balance', '20,630,000', '');
        p.row('Ending balance', '21,500,000', '');
      },
      { stops: [left(72), right(400), right(540)] },
    );
    expect(read).toEqual([
      'balance, opening: 20630000 [quarter]',
      'balance, closing: 21500000 [quarter]',
    ]);
  });

  it('goes on with the headings of the page before where the columns do', async () => {
    const stops = [left(72), right(400), right(540)];
    const head = page(
      (p) => {
        p.row('', 'Quarter to date', 'Inception to date');
        p.row('Beginning balance', '20,630,000', '-');
        p.row('Ending balance', '21,500,000', '21,500,000');
      },
      { stops },
    );
    const same = page((p) => p.row('Management fees', '(90,000)', '(1,900,000)'), { stops });
    const other = page((p) => p.row('Management fees', '(90,000)', '(1,900,000)'), {
      stops: [left(72), right(300), right(480)],
    });
    expect(await rowsOf(head, same)).toContain(
      'management_fees: -90000 [quarter] | -1900000 [to_date]',
    );
    expect(await rowsOf(head, other)).toContain('management_fees: -90000 | -1900000');
  });

  it('lays our account and the whole fund over their periods', async () => {
    const read = await rows(
      (p) => {
        p.rowAt([center(255), center(465)], ['Limited Partner', 'Total Fund']);
        p.row('', 'QTD', 'YTD', 'ITD', 'QTD', 'YTD', 'ITD');
        p.row('Contributions', '20', '30', '184', '200', '300', '1,840');
      },
      { stops: [left(40), ...[220, 290, 360, 430, 500, 570].map(right)], size: 9 },
    );
    expect(read).toEqual([
      'contributions: 20 [quarter, ours] | 30 [year, ours] | 184 [to_date, ours] | 200 [quarter, fund] | 300 [year, fund] | 1840 [to_date, fund]',
    ]);
  });

  it('takes no heading from the end of the sentence that leads into it', async () => {
    const read = await rows(
      (p) => {
        p.text(
          'The table shows the movements of your account since the last statement, and beside it the ones of the',
        );
        p.text('total fund');
        p.row('Beginning balance', '1,000,000');
        p.row('Contributions', '250,000');
      },
      { size: 9 },
    );
    expect(read).toEqual(['balance, opening: 1000000', 'contributions: 250000']);
  });

  it('takes no heading from a page title or a date beside its own label', async () => {
    const read = await rows((p) => {
      p.middle('Example Growth Partners III, L.P.');
      p.row('Statement date:', 'June 30, 2026');
      p.row('Vintage', '2021');
      p.row('Commitment', '25,000,000');
    });
    expect(read).toEqual(['commitment: 25000000']);
  });
});

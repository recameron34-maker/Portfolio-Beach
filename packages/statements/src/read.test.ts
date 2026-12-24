import { measureText } from '@pb/pdf';
import { describe, expect, it } from 'vitest';
import { paperOfGrid, paperOfPdf } from './paper.js';
import type { Paper } from './paper.js';
import { readPaper } from './read.js';
import type { ReadOptions } from './read.js';
import type { PaperReading } from './reading.js';
import { NOTICES } from './test/notices.js';
import { gridOf, left, page, pdfAfter, pdfOf, right, slipOf } from './test/papers.js';
import type { Page, PaperPage } from './test/papers.js';
import { REPORTS } from './test/reports.js';
import { STATEMENTS } from './test/statements.js';
import { tell } from './test/telling.js';

const read = async (pages: readonly PaperPage[], options?: ReadOptions): Promise<PaperReading> =>
  readPaper(paperOfPdf(await pdfOf(...pages)), options);

/** A reading with nothing in it: no kind, no name, no figure, and the notes that say why. */
const nothing = (...notes: string[]): object => ({
  kind: 'null in null: ',
  names: [],
  figures: [],
  missing: '',
  checks: [],
  notes,
});

describe('a paper printed sideways', () => {
  it('is read as the upright one', async () => {
    const papers = [STATEMENTS, NOTICES, REPORTS].flatMap((made) => Object.values(made));
    for (const pages of papers.map((make) => make())) {
      const turn = `0 1 -1 0 ${pages[0]?.height ?? 0} 0 cm`;
      const sheets = pages.map((one) => ({ ...one, width: one.height, height: one.width }));
      const sideways = paperOfPdf(await pdfAfter(turn, ...sheets));
      expect(tell(readPaper(sideways))).toEqual(tell(await read(pages)));
    }
  }, 60_000);

  it('says where amounts run another way than the rest of their page', async () => {
    const pages = REPORTS.fund().slice(0, 1);
    const beside = 'BT /F1 6 Tf 0 1 -1 0 30 300 Tm (Fair value 1,250,000) Tj ET';
    const told = tell(readPaper(paperOfPdf(await pdfAfter(beside, ...pages))));
    expect(told.figures).toEqual(tell(await read(pages)).figures);
    expect(told.notes[0]).toBe(
      'Page 1 has amounts printed another way round than the rest of it, and they were not read. Look at them yourself.',
    );
  });
});

describe('a scan with the words a machine recognized in it', () => {
  const WHY =
    'The page is a picture, and a machine recognized its words: a digit may be wrong. Compare it with the page.';

  it('is read, and nothing in it is sure', async () => {
    const pages = REPORTS.fund();
    const printed = await read(pages);
    const scan = readPaper(paperOfPdf(await pdfAfter('3 Tr', ...pages)));
    const { fund } = scan;
    expect(fund).toEqual({ ...printed.fund, sure: false, why: WHY });
    for (const [key, figure] of Object.entries(printed.figures))
      expect(scan.figures[key]).toEqual(
        figure.value === null
          ? figure
          : { ...figure, sure: false, why: figure.why === null ? WHY : `${figure.why} ${WHY}` },
      );
    expect(scan.notes).toContain(
      'Pages 1 and 2 are pictures, and a machine recognized their words. Compare every figure with the page before you accept it.',
    );
  });

  it('doubts only what stands on the page that is a picture', async () => {
    const [first, second] = REPORTS.fund();
    const mixed = await pdfOf(first!, second!);
    const [front, back] = mixed.pages;
    const scan = await pdfAfter('3 Tr', second!);
    const reading = readPaper(
      paperOfPdf({ ...mixed, pages: [front!, { ...scan.pages[0]!, number: back!.number }] }),
    );
    expect(reading.fund.sure).toBe(true);
    const doubtful = Object.values(reading.figures).filter(({ why }) => why === WHY);
    expect(doubtful.every(({ page: at }) => at === 2)).toBe(true);
    expect(reading.holdings.flatMap(({ cost, value }) => [cost.sure, value.sure])).not.toContain(
      true,
    );
    expect(reading.notes).toContain(
      'Page 2 is a picture, and a machine recognized its words. Compare every figure with the page before you accept it.',
    );
  });
});

describe('a paper with letters or digits that the file does not name', () => {
  const WHY =
    'The file does not say what some of the letters or digits on this page are, so the figure may be another one\u2019s. Compare it with the page.';
  /** The pages set letter by letter, with one sign of them that nothing says how to read. */
  const without = async (sign: string, ...pages: PaperPage[]): Promise<PaperReading> => {
    const pdf = await pdfOf(...pages);
    const letters = pdf.pages.map((one) => {
      const runs = one.runs.flatMap((run) => {
        let x = run.x;
        return [...run.text].map((text) => {
          const width = measureText(text, 'Helvetica', run.size);
          const letter = { ...run, text, x, width };
          x += width;
          return text === sign ? { ...letter, text: '', undecodable: true as const } : letter;
        });
      });
      return { ...one, runs };
    });
    return readPaper(paperOfPdf({ ...pdf, pages: letters }));
  };

  it('is read, says so, and is sure of nothing on that page', async () => {
    const reading = await without('4', ...STATEMENTS.oneColumn());
    const { figures, notes } = tell(reading);
    expect(figures.filter((one) => one.includes(' = '))).toEqual([]);
    expect(figures).toContain(
      `ending_capital_balance ?= 20050000 USD, p1 "Ending capital account balance, June 30, 2026 $20,050,000". ${WHY}`,
    );
    expect(notes).toContain(
      'Page 1 has letters or digits that the file does not name, and the words and figures they stand in were left out. Look at them yourself.',
    );
  });

  it('takes no figure of a sentence for the one that is left without them', async () => {
    const letter = slipOf(
      ['Capital Call Notice', 'Your share of this capital call is $2,450,000, due July 15, 2026.'],
      [],
    );
    expect(tell(await without('4', letter)).figures).toEqual([]);
  });
});

describe('a paper that cannot be read', () => {
  it('is said to be a scan when no page has text', async () => {
    const reading = await read(REPORTS.scan());
    expect(tell(reading)).toEqual(
      nothing(
        'No page of this paper has text on it that can be read: it is a scan or a picture, or its letters are stored in a way that cannot be told. Ask the sender for the original file, or say what the paper is and type its figures with the page beside them.',
      ),
    );
    expect(reading.fund).toEqual({
      value: null,
      unit: null,
      page: null,
      quote: null,
      sure: false,
      why: 'It was not found on the paper.',
      amount: null,
    });
  });

  it('is read where it has text, and the page that is a picture is named', async () => {
    const whole = tell(await read(REPORTS.fund().slice(0, 1)));
    expect(tell(await read(REPORTS.scanInside()))).toEqual({
      ...whole,
      notes: [
        'Page 2 has no text that can be read: it is a scan or a picture. Look at it yourself.',
      ],
    });
  });

  it('is none of the kinds when only its sentences speak of a call and a distribution', async () => {
    expect(tell(await read(REPORTS.letter()))).toEqual(
      nothing(
        'Nothing on this paper says that it is a capital account statement, a capital call, a distribution or a quarterly report, so no figure was read. Choose what it is, or enter its figures by hand.',
      ),
    );
  });

  it('is read as what a person says it is, and answers only what it states', async () => {
    const reading = await read(REPORTS.letter(), { as: 'capital_call' });
    expect(reading.kind).toBe('capital_call');
    expect(Object.values(reading.figures).filter(({ sure }) => sure)).toEqual([]);
  });
});

describe('a file with several papers in it', () => {
  const both = (): PaperPage[] => [...REPORTS.fund(), ...STATEMENTS.oneColumn()];

  it('is read as its first, and says what else it holds and where', async () => {
    const alone = tell(await read(REPORTS.fund()));
    expect(tell(await read(both()))).toEqual({
      ...alone,
      notes: [
        'The file also holds a capital account statement, from page 3, that is not read here.',
      ],
    });
  });

  it('is read as the other when a person asks for it, with the pages of the whole file', async () => {
    const alone = tell(await read(STATEMENTS.oneColumn()));
    const other = tell(await read(both(), { as: 'capital_account' }));
    const moved = (lines: readonly string[]): string[] =>
      lines.map((line) => line.replaceAll('p1 "', 'p3 "'));
    expect(other).toEqual({
      ...alone,
      names: moved(alone.names),
      figures: moved(alone.figures),
      notes: ['The file also holds a report, from page 1, that is not read here.'],
    });
  });

  it('keeps a notice apart from the statement behind it', async () => {
    const alone = tell(await read(NOTICES.formCall()));
    const file = [...NOTICES.formCall(), ...STATEMENTS.oneColumn()];
    expect(tell(await read(file))).toEqual({
      ...alone,
      notes: [
        `The file also holds a capital account statement, from page ${String(NOTICES.formCall().length + 1)}, that is not read here.`,
        ...alone.notes,
      ],
    });
  });
});

describe('a paper in a unit it does not mean', () => {
  it('is not sure of thousands over amounts that are printed in full', async () => {
    const reading = await read([
      page((p) => {
        p.text('Capital Account Statement');
        p.text('As of June 30, 2026 (in thousands of US dollars)');
        p.text('Investor: Sample Beach Co-Invest I, L.P.');
        p.row('Total commitment', '25,000,000');
        p.row('Beginning balance', '18,250,000');
        p.row('Contributions', '1,750,000');
        p.row('Ending balance', '20,000,000');
      }),
    ]);
    const WHY =
      'The unit the paper names would make one of its amounts 25,000,000,000: they may be printed in full.';
    expect(tell(reading).figures).toEqual([
      'period_end = 2026-06-30 DATE, p1 "As of June 30, 2026"',
      `total_commitment ?= 25000000 USD_K, p1 "Total commitment 25,000,000". ${WHY}`,
      `beginning_capital_balance ?= 18250000 USD_K, p1 "Beginning balance 18,250,000". ${WHY}`,
      `contributions_in_period ?= 1750000 USD_K, p1 "Contributions 1,750,000". ${WHY}`,
      `ending_capital_balance ?= 20000000 USD_K, p1 "Ending balance 20,000,000". ${WHY}`,
    ]);
  });
});

describe('a statement kept as a sheet', () => {
  it('is read from its cells, dates, shares and all', () => {
    const SHARE =
      'The paper prints a share, "Ownership percentage 3.12%", beside balances that are taken as our own.';
    const grid = gridOf('Q2 2026', [
      ['Example Growth Partners III, L.P.'],
      ['Capital Account Statement'],
      ['Investor', 'Sample Beach Co-Invest I, L.P.'],
      ['Period end', '@2026-06-30'],
      ['Amounts in USD'],
      [],
      ['', 'Current quarter', 'Year to date', 'Since inception'],
      ['Opening balance', '#18250000', '#16900000', '#0'],
      ['Contributions', '#1750000', '#3000000', '#19500000'],
      ['Distributions', '#-800000', '#-1200000', '#-4300000'],
      ['Net income', '#850000', '#1350000', '#4850000'],
      ['Closing balance', '#20050000', '#20050000', '#20050000'],
      [],
      ['Total commitment', '#25000000'],
      ['Unfunded commitment', '#5500000'],
      ['Ownership percentage', '%0.0312'],
    ]);
    expect(tell(readPaper(paperOfGrid(grid)))).toEqual({
      kind: 'capital_account in USD: Capital Account Statement',
      names: [
        'fund = Example Growth Partners III, L.P., p1 "Example Growth Partners III, L.P."',
        'investor = Sample Beach Co-Invest I, L.P., p1 "Investor Sample Beach Co-Invest I, L.P."',
      ],
      figures: [
        'period_end = 2026-06-30 DATE, p1 "Period end 2026-06-30"',
        'total_commitment = 25000000 USD, p1 "Total commitment 25,000,000"',
        'contributions_to_date = 19500000 USD, p1 "Contributions 1,750,000 3,000,000 19,500,000"',
        'distributions_to_date = 4300000 USD, p1 "Distributions -800,000 -1,200,000 -4,300,000"',
        'unfunded_commitment = 5500000 USD, p1 "Unfunded commitment 5,500,000"',
        'beginning_capital_balance = 18250000 USD, p1 "Opening balance 18,250,000"',
        'contributions_in_period = 1750000 USD, p1 "Contributions 1,750,000"',
        'distributions_in_period = 800000 USD, p1 "Distributions -800,000"',
        'net_gain_loss = 850000 USD, p1 "Net income 850,000"',
        'ending_capital_balance = 20050000 USD, p1 "Closing balance 20,050,000"',
        `investor_share_pct: none. ${SHARE}`,
      ],
      missing:
        'period_start fees_in_period management_fees partnership_expenses investment_income realized_gain unrealized_gain carried_interest recallable_to_date net_irr tvpi dpi rvpi',
      checks: [
        'yes Opening to closing balance: 18,250,000 at the start + 1,750,000 contributed - 800,000 distributed + 850,000 of net gain = 20,050,000, as the paper says.',
        'yes One closing balance in every column: The 3 columns that end on this day all close on 20,050,000.',
        'yes Commitment less contributions: 25,000,000 committed - 19,500,000 paid in = 5,500,000, as the unfunded commitment says.',
      ],
      notes: [SHARE],
    });
  });
});

describe('a long report', () => {
  it('is read in well under a second', async () => {
    const [first, schedule] = REPORTS.fund();
    const words = page((p) => {
      for (let line = 0; line < 50; line += 1)
        p.text('The company grew its sales by 14% over the year and opened three new sites.');
    });
    const own = [first, schedule].flatMap((one) => one ?? []);
    const rest = Array.from({ length: 13 }, () => [
      ...REPORTS.company(),
      words,
      ...STATEMENTS.threePeriods(),
    ]).flat();
    const pages = [...own, ...rest].slice(0, 40);
    const paper = paperOfPdf(await pdfOf(...pages));
    expect(paper.pages).toBe(40);
    const reading = readPaper(paper);
    expect(reading.kind).toBe('fund_report');
    expect(reading.figures.net_asset_value?.value).toBe('401.0');
    // About a fifth of a second here.
    expect(timeOf(paper)).toBeLessThan(1000);
    // Drawing the pages and reading them four times takes longer than that on a busy machine.
  }, 60_000);

  // The first took minutes, and the second seconds, while each amount was held against every other.
  it.each<[string, (p: Page, sheet: number) => void]>([
    [
      'with a list of what 400 partners were asked for so far',
      (p, sheet) => {
        p.stops([left(72), right(330), right(420), right(510)]);
        p.row('Partner', 'Previously called', 'This call', 'Total called');
        for (let at = 1; at <= 40; at += 1) {
          const own = 1000 + sheet * 40 + at;
          const cells = [own * 14, own, own * 15].map((amount) => `${String(amount)},000`);
          p.row(`Trial Pension Trust ${String(own)}`, ...cells);
        }
      },
    ],
    [
      'with 400 sentences that have an amount in them',
      (p, sheet) => {
        for (let at = 1; at <= 40; at += 1) {
          const own = String(1000 + sheet * 40 + at);
          p.text(`Each partner pays its share of $${own},000 when it is called for costs.`);
        }
      },
    ],
  ])(
    'is a notice %s, and takes no longer for it',
    async (_name, draw) => {
      const first = page((p) => {
        p.text('Example Harbor Growth Fund II, L.P.');
        p.text('Capital Call Notice');
        p.text('Prepared for: Sample Beach Co-Invest I, L.P.');
        p.text('Amounts in US dollars');
        p.stops([left(72), right(510)]);
        p.row('Your share of this capital call', '1,000,000');
      });
      const rest = Array.from({ length: 10 }, (_none, sheet) => page((p) => draw(p, sheet)));
      const paper = paperOfPdf(await pdfOf(first, ...rest));
      expect(readPaper(paper).figures.amount).toMatchObject({ value: '1000000', sure: true });
      expect(timeOf(paper)).toBeLessThan(2000);
    },
    60_000,
  );

  it('is read as nothing it knows, and takes no longer for the many totals in its tables', async () => {
    // A board paper: no title says what it is, so it is held against each kind, a notice among them.
    const boardPaper = async (last: string): Promise<Paper> => {
      const rows = ['Sales by region', 'Personnel costs', 'Working capital', last];
      const sheets = Array.from({ length: 30 }, (_none, sheet) =>
        page((p) => {
          p.text('Trial Cedar Holdings, board of directors');
          p.stops([left(72), right(300), right(370), right(440), right(510)]);
          for (let at = 0; at < 44; at += 1) {
            const own = 1000 + sheet * 44 + at;
            const cells = [own, own * 2, own * 3, own * 4].map((amount) => `${String(amount)},000`);
            p.row(rows[at % rows.length] ?? '', ...cells);
          }
        }),
      );
      return paperOfPdf(await pdfOf(...sheets));
    };
    const paper = await boardPaper('Total');
    expect(readPaper(paper).kind).toBeNull();
    // It took more than seven times as long while each total was held against every figure of the
    // paper. The same paper with no totals is the measure: a slow machine is slow with both.
    expect(timeOf(paper) / timeOf(await boardPaper('Other costs'))).toBeLessThan(4);
  }, 120_000);
});

/**
 * How many milliseconds it takes to read a paper. The processor's own time counts, and of three the
 * shortest: on a machine that others use at the same time the clock tells how busy they are.
 */
function timeOf(paper: Paper): number {
  const times = [1, 2, 3].map(() => {
    const before = process.cpuUsage();
    readPaper(paper);
    const { user, system } = process.cpuUsage(before);
    return (user + system) / 1000;
  });
  return Math.min(...times);
}

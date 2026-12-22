import { describe, expect, it } from 'vitest';
import { paperOfPdf } from './paper.js';
import type { Paper } from './paper.js';
import { papersIn, readPaper } from './read.js';
import { NOTICES } from './test/notices.js';
import { page, pdfOf } from './test/papers.js';
import type { PaperPage } from './test/papers.js';
import { REPORTS } from './test/reports.js';
import { STATEMENTS } from './test/statements.js';
import { tell } from './test/telling.js';

const paperOf = async (pages: readonly PaperPage[]): Promise<Paper> =>
  paperOfPdf(await pdfOf(...pages));

interface Statement {
  fund?: string | null;
  investor?: string | null;
  time?: string | null;
  title?: string;
  /** The names stand at the head without a word that says whose they are. */
  bare?: boolean;
}
/** A statement whose account opens at so many millions and gains 15,000. */
const statement = (opening: number, over: Statement = {}): PaperPage =>
  page((p) => {
    const { fund, investor, time, title, bare } = {
      fund: 'Example Growth Partners III, L.P.',
      investor: 'Sample Beach Co-Invest I, L.P.',
      time: 'For the quarter ended June 30, 2026',
      title: 'Capital Account Statement',
      bare: false,
      ...over,
    };
    p.text(title, { size: 13, leading: 18 });
    if (fund !== null) p.text(`${bare ? '' : 'Fund: '}${fund}`);
    if (investor !== null) p.text(`${bare ? '' : 'Investor: '}${investor}`);
    if (time !== null) p.text(time);
    p.text('Amounts in USD', { leading: 24 });
    p.row('Beginning balance', `${String(opening)},000,000`);
    p.row('Contributions', '100,000');
    p.row('Net gain', '15,000');
    p.row('Ending balance', `${String(opening)},115,000`);
  });

const call = (investor: string, due: string, investments: string, total: string): PaperPage =>
  page((p) => {
    p.text('Capital Call Notice', { size: 13, leading: 18 });
    p.text('Fund: Example Growth Partners III, L.P.');
    p.text(`Investor: ${investor}`);
    p.text(`Due date: ${due}`);
    p.text('Amounts in USD', { leading: 24 });
    p.row('Investments', investments);
    p.row('Management fees', '10,000');
    p.row('Total amount due', total);
  });

/** Where each paper of a file starts, and what it closes on or asks for. */
const held = (paper: Paper): string[] =>
  papersIn(paper).map((one) => {
    const { kind, figures } = readPaper(one);
    const asked = figures.ending_capital_balance ?? figures.amount ?? figures.tvpi;
    return `${kind ?? 'none'} p${String(one.lines[0]?.page)}: ${asked?.value ?? 'nothing'}${asked?.sure ? '' : '?'}`;
  });

describe('a file with a statement for each of several', () => {
  it('is parted by whose account each page gives', async () => {
    const paper = await paperOf(STATEMENTS.twoInOneFile());
    expect(held(paper)).toEqual(['capital_account p1: 2140000', 'capital_account p2: 3210000']);
    const [first, second] = papersIn(paper);
    expect(second).toMatchObject({ pages: 2, blankPages: [] });
    expect(tell(readPaper(second!)).names).toEqual([
      'fund = Example Growth Partners III, L.P., p2 "Example Growth Partners III, L.P."',
      'investor = Sample Beach Co-Invest II, L.P., p2 "Investor: Sample Beach Co-Invest II, L.P."',
    ]);
    // Read as a whole it is its first paper, and says what the others are.
    const whole = tell(readPaper(paper));
    const alone = tell(readPaper(first!));
    expect(whole).toEqual({
      ...alone,
      notes: [
        'The file holds 2 capital account statements: for Sample Beach Co-Invest I, L.P. on page 1 and for Sample Beach Co-Invest II, L.P. on page 2. Only the first is read here.',
        ...alone.notes,
      ],
    });
  });

  it('is parted by the fund, and by the day', async () => {
    const funds = await paperOf([
      statement(1),
      statement(2, { fund: 'Example Growth Partners IV, L.P.' }),
      statement(3, { fund: 'Example Growth Partners IV, L.P.', investor: 'Sample Beach Fund II' }),
    ]);
    expect(held(funds)).toEqual([
      'capital_account p1: 1115000',
      'capital_account p2: 2115000',
      'capital_account p3: 3115000',
    ]);
    expect(readPaper(funds).notes).toContain(
      'The file holds 3 capital account statements: for Sample Beach Co-Invest I, L.P. in Example Growth Partners III, L.P. on page 1, for Sample Beach Co-Invest I, L.P. in Example Growth Partners IV, L.P. on page 2 and for Sample Beach Fund II in Example Growth Partners IV, L.P. on page 3. Only the first is read here.',
    );
    const quarters = await paperOf([
      statement(1, { time: 'For the quarter ended March 31, 2026' }),
      statement(2),
    ]);
    expect(held(quarters)).toEqual(['capital_account p1: 1115000', 'capital_account p2: 2115000']);
    expect(readPaper(quarters).notes).toContain(
      'The file holds 2 capital account statements: of Mar 31, 2026 on page 1 and of Jun 30, 2026 on page 2. Only the first is read here.',
    );
    expect(readPaper(quarters).figures.period_end).toMatchObject({
      value: '2026-03-31',
      sure: true,
    });
  });

  it('is parted by names without a label only where the balances are others too', async () => {
    const bare = { bare: true };
    const other = { bare: true, investor: 'Sample Beach Co-Invest II, L.P.' };
    const two = await paperOf([statement(1, bare), statement(2, other)]);
    expect(held(two)).toEqual(['capital_account p1: 1115000', 'capital_account p2: 2115000']);
    expect(readPaper(two).notes).toContain(
      'The file holds 2 capital account statements: for Sample Beach Co-Invest I, L.P. on page 1 and for Sample Beach Co-Invest II, L.P. on page 2. Only the first is read here.',
    );
    // The same account under another line at its head, and two balances of one investor.
    for (const second of [statement(1, other), statement(2, bare)]) {
      const paper = await paperOf([statement(1, bare), second]);
      expect(papersIn(paper)).toEqual([paper]);
    }
  });

  it('parts notices as well, so that no part of one stands beside the amount of another', async () => {
    const [one, two] = ['Sample Beach Co-Invest I, L.P.', 'Sample Beach Co-Invest II, L.P.'];
    const investors = await paperOf([
      call(one, 'July 15, 2026', '90,000', '100,000'),
      call(two, 'July 15, 2026', '190,000', '200,000'),
    ]);
    expect(held(investors)).toEqual(['capital_call p1: 100000', 'capital_call p2: 200000']);
    const calls = await paperOf([
      call(one, 'May 15, 2026', '90,000', '100,000'),
      call(one, 'July 15, 2026', '190,000', '200,000'),
    ]);
    expect(held(calls)).toEqual(['capital_call p1: 100000', 'capital_call p2: 200000']);
    expect(readPaper(calls).notes).toContain(
      'The file holds 2 capital call notices: due May 15, 2026 on page 1 and due Jul 15, 2026 on page 2. Only the first is read here.',
    );
  });

  it('parts the reports of several companies, and names each', async () => {
    const paper = await paperOf([...REPORTS.company(), ...REPORTS.companyQuarter()]);
    expect(held(paper).map((one) => one.split(':')[0])).toEqual([
      'company_report p1',
      'company_report p3',
    ]);
    expect(readPaper(paper).notes.filter((note) => note.startsWith('The file holds'))).toEqual([
      expect.stringMatching(
        /^The file holds 2 reports: on .+ on page 1 and on .+ on page 3\. Only the first is read here\.$/,
      ),
    ]);
  });

  it('names no more than the first few of many', async () => {
    const many = await paperOf(
      [1, 2, 3, 4, 5, 6].map((opening) =>
        statement(opening, { investor: `Sample Beach Fund ${String(opening)}` }),
      ),
    );
    expect(papersIn(many)).toHaveLength(6);
    expect(readPaper(many).notes).toContain(
      'The file holds 6 capital account statements: for Sample Beach Fund 1 on page 1, for Sample Beach Fund 2 on page 2, for Sample Beach Fund 3 on page 3 and 3 others. Only the first is read here.',
    );
  });
});

describe('a file with one paper', () => {
  it('is not parted by a title that its pages repeat', async () => {
    for (const pages of [
      [statement(1), statement(1, { fund: null, investor: null, time: null })],
      [statement(1), statement(1, { fund: 'Example Growth Partners III' })],
      [statement(1), statement(2, { title: 'Capital Account Statement (continued)', time: null })],
    ]) {
      const paper = await paperOf(pages);
      expect(papersIn(paper)).toEqual([paper]);
      expect(readPaper(paper).notes.filter((note) => note.startsWith('The file holds'))).toEqual(
        [],
      );
    }
  });

  it('keeps the letter in front of a statement with it', async () => {
    const letter = page((p) => {
      p.text('Example Growth Management LLC', { size: 13, leading: 18 });
      p.text('July 20, 2026', { leading: 24 });
      p.text('Re: Capital Account Statement', { leading: 18 });
      p.text('Dear Limited Partner, please find the statement of your account behind this letter.');
    });
    const paper = await paperOf([letter, statement(1)]);
    expect(held(paper)).toEqual(['capital_account p1: 1115000']);
  });

  it('is what every made-up paper is, but the one with an account on each page', async () => {
    const made = [STATEMENTS, NOTICES, REPORTS].flatMap((papers) => Object.entries(papers));
    for (const [name, make] of made) {
      const paper = await paperOf(make());
      expect([name, papersIn(paper).length]).toEqual([name, name === 'twoInOneFile' ? 2 : 1]);
    }
  }, 60_000);
});

describe('a file with papers of several kinds', () => {
  it('gives each with its own pages', async () => {
    const report = REPORTS.fund().length;
    const paper = await paperOf([
      ...REPORTS.fund(),
      ...STATEMENTS.twoInOneFile(),
      page(() => undefined),
    ]);
    expect(held(paper)).toEqual([
      'fund_report p1: 1.25',
      `capital_account p${String(report + 1)}: 2140000`,
      `capital_account p${String(report + 2)}: 3210000`,
    ]);
    expect(papersIn(paper).map(({ blankPages }) => blankPages)).toEqual([[], [], [report + 3]]);
  });

  it('is one paper with nothing to read when it is a scan', async () => {
    const paper = await paperOf(REPORTS.scan());
    expect(papersIn(paper)).toEqual([paper]);
  });
});

import { describe, expect, it } from 'vitest';
import { labelReader, mannerOf, readLines } from './lines.js';
import { paperOfPdf } from './paper.js';
import { periodOf } from './period.js';
import { tablesOf } from './tables.js';
import { left, page, pdfOf, right } from './test/papers.js';
import type { Page } from './test/papers.js';
import { ACCOUNT_WORDS } from './vocabulary.js';

async function period(...draws: ((page: Page) => void)[]): Promise<ReturnType<typeof periodOf>> {
  const stops = [left(72), right(400), right(500)];
  const paper = paperOfPdf(await pdfOf(...draws.map((draw) => page(draw, { stops }))));
  const manner = mannerOf(paper);
  const label = labelReader(ACCOUNT_WORDS, manner.order);
  const lines = readLines(paper, manner, label);
  return periodOf(paper, lines, tablesOf(lines, label), manner);
}

const said = ({ figures: { period_end: end } }: ReturnType<typeof periodOf>): string =>
  `${end.value ?? 'gap'}${end.sure || end.value === null ? '' : ' (not sure)'}: ${end.quote ?? end.why ?? ''}`;

describe('periodOf', () => {
  it.each([
    ['Period end 2026-06-30', '2026-06-30: Period end 2026-06-30'],
    ['As of June 30, 2026', '2026-06-30: As of June 30, 2026'],
    ['for the quarter ended 30 June 2026', '2026-06-30: for the quarter ended 30 June 2026'],
    [
      "Statement of Partner's Capital as of June 30, 2026",
      "2026-06-30: Statement of Partner's Capital as of June 30, 2026",
    ],
    [
      'Capital Account Statement: June 30, 2026',
      '2026-06-30: Capital Account Statement: June 30, 2026',
    ],
    ['June 30, 2026', '2026-06-30: June 30, 2026'],
    ['June 30, 2026 (Unaudited)', '2026-06-30: June 30, 2026'],
    ['June 30, 2026 ($ in thousands, except per unit data)', '2026-06-30: June 30, 2026'],
    [
      '(Unaudited, in millions of US dollars) 30 June 2026',
      '2026-06-30: (Unaudited, in millions of US dollars) 30 June 2026',
    ],
    ['June 30, 2026, all amounts in EUR', '2026-06-30: June 30, 2026'],
    ['June 30, 2026 (signed)', 'gap: The paper does not say which day its period ends.'],
    [
      'For the period April 1, 2026 to June 30, 2026',
      '2026-06-30: For the period April 1, 2026 to June 30, 2026',
    ],
    ...[
      'For the period from April 1, 2026 to June 30, 2026',
      'Period from 1 April 2026 to 30 June 2026',
      'From 01-Apr-2026 to 30-Jun-2026',
      '04/01/2026 to 06/30/2026',
      'April 1 to June 30, 2026',
      'April 1 - June 30, 2026',
      'Q2 2026: April 1 to June 30, 2026',
      'QE June 30, 2026',
      'Q/E June 30, 2026',
      'As of close of business June 30, 2026',
      'Year to date June 30, 2026',
      'Tuesday, June 30, 2026',
      'As of Jun-30-2026',
      'As of date: June 30, 2026',
      'As-of Date 06/30/2026',
      'Fund overview, June 30, 2026',
      'Portfolio Snapshot, June 30, 2026',
      'Fund Fact Sheet - June 30, 2026',
      'Performance highlights: June 30, 2026',
      'Schedule of Investments, June 30, 2026',
      'Investor Presentation June 30, 2026',
      'Company Profile, June 30, 2026',
      'Second quarter results, June 30, 2026',
      'Investment Commentary, 30 June 2026',
    ].map((text) => [text, `2026-06-30: ${text}`]),
    ['June 30, 2026 (Q2 2026)', '2026-06-30: June 30, 2026'],
    ['Q2 2026 | June 30, 2026', '2026-06-30: June 30, 2026'],
    ['Quarter ended June 30, 2026 (Q2 2026)', '2026-06-30: Quarter ended June 30, 2026'],
    [
      'Management fee from July 1, 2026 to September 30, 2026',
      'gap: The paper does not say which day its period ends.',
    ],
    [
      'Investment period: April 1, 2021 to June 30, 2026',
      'gap: The paper does not say which day its period ends.',
    ],
    ['Second Quarter 2026 Report', '2026-06-30 (not sure): Second Quarter 2026'],
    ['July 28, 2026', 'gap: The paper does not say which day its period ends.'],
    ['Statement date: July 28, 2026', 'gap: The paper does not say which day its period ends.'],
    ['Statement date: June 30, 2026', '2026-06-30 (not sure): Statement date: June 30, 2026'],
  ])('finds the last day of the period in "%s"', async (text, expected) => {
    expect(
      said(
        await period((p) => {
          p.text('Sample Growth Fund III, L.P.');
          p.text(text);
        }),
      ),
    ).toBe(expected);
  });

  it('takes the first day as printed, and works it out for itself without answering it', async () => {
    const printed = await period((p) => p.text('Period: April 1, 2026 to June 30, 2026'));
    expect(printed).toMatchObject({ start: '2026-04-01', end: '2026-06-30' });
    expect(printed.figures.period_start).toMatchObject({
      value: '2026-04-01',
      quote: 'Period: April 1, 2026',
      sure: true,
    });
    const named = await period((p) => p.text('For the three months ended June 30, 2026'));
    expect(named).toMatchObject({ start: '2026-04-01', end: '2026-06-30' });
    expect(named.figures.period_start).toMatchObject({
      value: null,
      why: 'The paper names the time ended Jun 30, 2026 and not its first day.',
    });
  });

  it('takes a first and a last month for the days they start and end on', async () => {
    const read = await period((p) => p.text('Reporting period: April 2026 to June 2026'));
    expect(said(read)).toBe('2026-06-30: Reporting period: April 2026 to June 2026');
    expect(read.figures.period_start).toMatchObject({
      value: '2026-04-01',
      quote: 'Reporting period: April 2026',
      sure: true,
    });
  });

  it('reads a first day that leaves its year to the last one', async () => {
    const read = await period((p) => p.text('For the period April 1 through June 30, 2026'));
    expect(read).toMatchObject({ start: '2026-04-01', end: '2026-06-30' });
    expect(read.figures.period_start).toMatchObject({
      value: '2026-04-01',
      quote: 'For the period April 1',
    });
  });

  it('settles a quarter in the title by the months over the columns', async () => {
    const read = await period((p) => {
      p.text('Capital Account Statement (Q2 2026) for Sample Beach Co-Invest I, L.P.', { size: 9 });
      p.row('', '(Apr-26 - Jun-26)', '(Jan-26 - Jun-26)');
      p.row('Net asset value', '1,200,000', '1,200,000');
    });
    expect(read).toMatchObject({ start: '2026-04-01', end: '2026-06-30' });
    expect(said(read)).toBe('2026-06-30: (Apr-26 - Jun-26)');
    expect(read.figures.period_start).toMatchObject({ value: '2026-04-01', quote: 'Apr-26' });
  });

  it.each([
    ['LTM Jun-26', '2026-06-30: LTM Jun-26'],
    ['June 30, 2026', '2026-06-30: June 30, 2026'],
    // A quarter over a column is counted as the one in the title is, whatever year they count by.
    ['Q2-26', '2026-06-30 (not sure): Q2 2026'],
    // The company's own second quarter ends in September.
    ['LTM Sep-26', '2026-06-30 (not sure): Q2 2026'],
  ])('settles a quarter in the title by "%s" over a column', async (over, expected) => {
    const read = await period((p) => {
      p.text('Quarterly company update');
      p.text('Q2 2026');
      p.row('', 'Q2-25', over);
      p.row('Contributions', '1,000,000', '1,750,000');
    });
    expect(said(read)).toBe(expected);
  });

  it('settles a quarter in the title by the date of the report', async () => {
    const told = async (date: string): Promise<string> =>
      said(
        await period((p) => {
          p.text('Quarterly report, Q2 2026');
          p.text(`Report date: ${date}`);
        }),
      );
    expect(await told('June 30, 2026')).toBe('2026-06-30: Report date: June 30, 2026');
    expect(await told('August 14, 2026')).toBe('2026-06-30 (not sure): Quarterly report, Q2 2026');
  });

  it('reads a time over the columns that takes two lines, and quotes the line of each day', async () => {
    const read = await period((p) => {
      p.text('Capital Account Statement as at 30.06.2026');
      p.row('', '01.04.2026 -', '01.01.2026 -');
      p.row('', '30.06.2026', '30.06.2026');
      p.row('Net asset value', '1.200.000,00', '1.200.000,00');
    });
    expect(read).toMatchObject({ start: '2026-04-01', end: '2026-06-30' });
    expect(said(read)).toBe('2026-06-30: Capital Account Statement as at 30.06.2026');
    expect(read.figures.period_start).toMatchObject({ value: '2026-04-01', quote: '01.04.2026' });
  });

  it('finds the first day of the quarter in its title over the columns', async () => {
    const read = await period((p) => {
      p.text('For the quarter ended September 30, 2026');
      const stops = [right(400), right(500)];
      p.rowAt(stops, ['(Jul 1, 2026 - Sep 30,', '(Jan 1, 2026 - Sep 30,'], { size: 8 });
      p.rowAt(stops, ['2026)', '2026)'], { size: 8 });
      p.row('Net asset value', '1,200,000', '1,200,000');
    });
    expect(said(read)).toBe('2026-09-30: For the quarter ended September 30, 2026');
    expect(read.figures.period_start).toMatchObject({ value: '2026-07-01', quote: 'Jul 1, 2026' });
  });

  it('takes the shortest time over the columns when nothing else says one', async () => {
    const read = await period((p) => {
      p.row('', 'Jan 1 - Jun 30, 2026', 'Apr 1 - Jun 30, 2026');
      p.row('Capital contributions', '200,000', '100,000');
      p.row('Net asset value', '1,200,000', '1,200,000');
    });
    expect(read).toMatchObject({ start: '2026-04-01', end: '2026-06-30' });
  });

  it('reads a title whose date stands on the next line', async () => {
    const read = await period((p) => {
      p.text('For the quarter ended');
      p.text('June 30, 2026');
    });
    expect(read.start).toBe('2026-04-01');
    expect(said(read)).toBe('2026-06-30: For the quarter ended June 30, 2026');
  });

  it('does not take the days over the columns for the day of the paper', async () => {
    const over = await period((p) => {
      p.text('Capital Account Statement');
      p.text('December 31, 2025');
      p.row(null, 'Current', 'Quarter ended');
      p.row(null, 'quarter', 'September 30, 2025');
      p.row('Beginning balance', '50,450,000', '48,840,000');
      p.row('Ending balance', '51,540,000', '50,450,000');
    });
    expect(said(over)).toBe('2025-12-31: December 31, 2025');
    const named = await period((p) => {
      p.text('Capital Account Statement');
      p.text('Q2 2026');
      p.row(null, 'Current quarter', 'Q1 2026');
      p.row('Beginning balance', '19,624,000', '18,812,000');
      p.row('Ending balance', '19,226,000', '19,624,000');
    });
    expect(said(named)).toBe('2026-06-30 (not sure): Q2 2026');
  });

  it.each([
    ['As of', null],
    ['As of:', null],
    ['NAV date', null],
    ['Quarter ended', '2026-07-01'],
    ['Year ended', '2025-10-01'],
    ['Period', '2026-09-01'],
  ])(
    'takes the month behind "%s" for the last of a time, or for the whole of it',
    async (label, start) => {
      const draws = [
        (p: Page): void => p.row(label, 'Sep-26'),
        (p: Page): void => p.text(`${label} Sep-26`),
      ];
      for (const draw of draws)
        expect(await period(draw)).toMatchObject({ start, end: '2026-09-30' });
    },
  );

  it('does not take the first of a list of times for the time of the paper', async () => {
    const list = (p: Page): void => {
      p.row('Period', 'Opening balance', 'Closing balance');
      p.row('Q1 2026', '16,150,000', '17,250,000');
      p.row('Q2 2026', '17,250,000', '18,400,000');
      p.row('Q3 2026', '18,400,000', '19,750,000');
      p.row('YTD 2026', '16,150,000', '19,750,000');
    };
    const titled = await period((p) => {
      p.text('Quarter ended September 30, 2026');
      list(p);
    });
    expect(said(titled)).toBe('2026-09-30: Quarter ended September 30, 2026');
    expect(titled.start).toBe('2026-07-01');
    expect((await period(list)).end).toBe('2026-09-30');
  });

  it('does not take a day in a row of figures for a title', async () => {
    const read = await period((p) => {
      p.text('Capital Account Statement');
      p.row('Capital call', 'March 15, 2026', '500,000');
      p.row('Capital call', 'May 20, 2026', '250,000');
    });
    expect(said(read)).toBe('gap: The paper does not say which day its period ends.');
  });

  it('gives a label the date beside it, and none on the line below', async () => {
    const read = await period((p) => {
      p.text('Capital Account Statement');
      p.rowAt([left(72), left(180)], ['Statement date', '30 September 2026']);
      p.text('September 30, 2026');
      p.row(null, null, 'Quarter ended');
      p.row(null, 'Current period', 'June 30, 2026');
      p.row('Beginning balance', '8,130,955', '7,758,336');
      p.row('Ending balance', '8,627,034', '8,130,955');
    });
    expect(said(read)).toBe('2026-09-30: September 30, 2026');
  });

  it('falls back on the day of the closing balance', async () => {
    const read = await period((p) => {
      p.text('Account summary');
      p.row("Partners' capital, March 31, 2026", '1,000,000');
      p.row('Capital contributions', '200,000');
      p.row("Partners' capital, June 30, 2026", '1,200,000');
    });
    expect(said(read)).toBe("2026-06-30: Partners' capital, June 30, 2026");
    expect(read.start).toBeNull();
  });

  it('falls back on the dates over the columns', async () => {
    const read = await period((p) => {
      p.row('', 'June 30, 2026', 'March 31, 2026');
      p.row('Net asset value', '1,200,000', '1,000,000');
      p.row('Unfunded commitment', '200,000', '400,000');
    });
    expect(said(read)).toBe('2026-06-30: June 30, 2026');
  });

  it('falls back on the dates over the columns of a schedule', async () => {
    const read = await period((p) => {
      p.row('', 'December 31, 2025', 'September 30, 2026');
      p.row('Company', 'Fair Value', 'Fair Value');
      p.row('Trial Cedar Holdings, Inc.', '90,100', '94,800');
      p.row('Trial Birch Foods, LLC', '70,000', '71,900');
    });
    expect(said(read)).toBe('2026-09-30: September 30, 2026');
  });

  it('quotes a day over the columns whose year stands on the line below', async () => {
    const read = await period((p) => {
      p.text('Capital Account Statement');
      p.row('', 'March 31,', 'June 30,');
      p.row('', '2026', '2026');
      p.row('Net asset value', '1,100,000', '1,200,000');
    });
    expect(said(read)).toBe('2026-06-30: June 30,');
  });

  it('is not sure when the paper says two days, and quotes both', async () => {
    const read = await period((p) => {
      p.text('For the quarter ended June 30, 2026');
      p.text('Valuation date: March 31, 2026');
    });
    expect(read.figures.period_end).toMatchObject({
      value: '2026-06-30',
      sure: false,
      why: 'The paper also says "Valuation date: March 31, 2026".',
    });
  });

  it('keeps both readings of a day that can be read two ways', async () => {
    const read = await period((p) => p.text('Period end: 07/06/2026'));
    expect(read.figures.period_end).toMatchObject({
      value: '2026-07-06',
      sure: false,
      why: 'The date can be read as Jul 6, 2026 or Jun 7, 2026.',
    });
  });

  it('does not take the day of something else for the end of the period', async () => {
    const read = await period((p) => {
      p.text('Fund inception date: December 31, 2020');
      p.text('Investment period end date: December 31, 2027');
      p.text('Agreement dated as of March 31, 2021');
      p.text('Period ended: June 30, 2026');
    });
    expect(said(read)).toBe('2026-06-30: Period ended: June 30, 2026');
  });

  it('takes the one month\u2019s end the sentences lead to where nothing else says a day, and asks', async () => {
    const letter = (...lines: string[]): Promise<ReturnType<typeof periodOf>> =>
      period((p) => {
        for (const line of ['Dear Investor,', ...lines]) p.text(line);
        p.row('Closing balance', '4,550,000');
      });
    const one = await letter(
      'Please find below the balance of your account with the partnership as of June 30, 2026.',
    );
    expect(one.figures.period_end).toMatchObject({
      value: '2026-06-30',
      sure: false,
      quote: 'as of June 30, 2026',
      why: 'The paper says this day in a sentence and names no period end.',
    });
    for (const other of [
      'Your account is as of June 30, 2026, and was sent as of March 31, 2026 before.',
      'Please find below the balance of your account with the partnership as of May 12, 2026.',
      'Your commitment to the partnership is under the agreement dated as of June 30, 2021.',
      'We were pleased to welcome you to the annual meeting of the fund on June 30, 2026.',
    ])
      expect(said(await letter(other)), other).toBe(
        'gap: The paper does not say which day its period ends.',
      );
  });
});

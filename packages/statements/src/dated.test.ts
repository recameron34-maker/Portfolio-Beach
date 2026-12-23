import { describe, expect, it } from 'vitest';
import { datedLabels } from './dated.js';
import { labelReader, mannerOf, readLines } from './lines.js';
import { paperOfPdf } from './paper.js';
import { quoteOf } from './quotes.js';
import { left, page, pdfOf } from './test/papers.js';
import type { Page } from './test/papers.js';
import { CALL_WORDS } from './vocabulary.js';

async function dates(draw: (page: Page) => void): Promise<string[]> {
  const paper = paperOfPdf(await pdfOf(page(draw, { stops: [left(72), left(260), left(400)] })));
  const manner = mannerOf(paper);
  const lines = readLines(paper, manner, labelReader(CALL_WORDS, manner.order));
  return datedLabels(lines, manner).map(({ name, date, period, words, at, from, end }) => {
    const quote = quoteOf(paper.lines, words, at, { from, end });
    return `${name} ${period === null ? '' : `${period.start ?? ''} to `}${date.iso}: ${quote}`;
  });
}

describe('datedLabels', () => {
  it('knows a date by its label, in one text, in two cells, or under it', async () => {
    const read = await dates((p) => {
      p.text('Date of notice: June 30, 2026');
      p.row('Due Date', 'July 15, 2026');
      p.row('Settlement date', 'Inception date');
      p.row('07/16/2026', '03/01/2021');
      p.text('Period: April 1, 2026 to June 30, 2026');
      p.text('Dated July 1, 2026');
    });
    expect(read).toEqual([
      'notice 2026-06-30: Date of notice: June 30, 2026',
      'due 2026-07-15: Due Date July 15, 2026',
      'due 2026-07-16: 07/16/2026',
      'other 2021-03-01: 03/01/2021',
      'period_end 2026-04-01 to 2026-06-30: Period: April 1, 2026 to June 30, 2026',
      'notice 2026-07-01: Dated July 1, 2026',
    ]);
  });

  it.each([
    ['Funding deadline: July 15, 2026', 'due 2026-07-15'],
    ['Payment deadline: July 15, 2026', 'due 2026-07-15'],
    ['Notice dated July 1, 2026', 'notice 2026-07-01'],
    ['Date of letter: July 1, 2026', 'notice 2026-07-01'],
    ['Date sent: July 1, 2026', 'notice 2026-07-01'],
    ['Announcement date: July 1, 2026', 'notice 2026-07-01'],
    ['As of date: June 30, 2026', 'period_end 2026-06-30'],
    ['Date: June 30, 2026', 'statement 2026-06-30'],
  ])('knows "%s"', async (text, expected) => {
    expect(await dates((p) => p.text(text))).toEqual([`${expected}: ${text}`]);
  });

  it('takes the latest of several dates as the time of the paper, when their label asks for one', async () => {
    const read = await dates((p) => {
      p.row('Valuation', "Q2'25", "Q2'26");
      p.row('', 'Quarter ended');
      p.row('', 'June 30, 2026', 'June 30, 2025');
      p.row('Period ended', '03/31/2026', '06/30/2026');
      p.row('Due date', 'July 15, 2026', 'July 30, 2026');
    });
    expect(read).toEqual([
      'period_end 2026-06-30: Quarter ended June 30, 2026',
      'period_end 2026-06-30: Period ended 03/31/2026 06/30/2026',
      'due 2026-07-15: Due date July 15, 2026',
      'due 2026-07-30: Due date July 15, 2026 July 30, 2026',
    ]);
  });

  it('takes the rows of a table under "Period" for no time of the paper, unless there is one', async () => {
    const rows = [
      ['Q1 2026', '16,150,000', '17,250,000'],
      ['Q2 2026', '17,250,000', '18,400,000'],
      ['Q3 2026', '18,400,000', '19,750,000'],
    ];
    const draw = (count: number): Promise<string[]> =>
      dates((p) => {
        p.row('Period', 'Opening', 'Closing');
        for (const row of rows.slice(-count)) p.row(...row);
      });
    expect(await draw(3)).toEqual([]);
    expect(await draw(1)).toEqual(['period_end 2026-07-01 to 2026-09-30: Q3 2026']);
  });

  it('leaves a date alone when its label is not known, or is of something else', async () => {
    const read = await dates((p) => {
      p.text('Investment Period End Date: June 30, 2029');
      p.text('Agreement of limited partnership dated March 1, 2021');
      p.row('Board meeting', 'July 20, 2026');
      p.text('June 30, 2026');
    });
    expect(read).toEqual(['other 2029-06-30: Investment Period End Date: June 30, 2029']);
  });
});

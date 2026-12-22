import { describe, expect, it } from 'vitest';
import { withoutComments } from './comments.js';
import { labelReader, mannerOf, readLines } from './lines.js';
import { paperOfPdf } from './paper.js';
import { left, page, pdfOf, right } from './test/papers.js';
import type { Page } from './test/papers.js';
import { COMPANY_WORDS } from './vocabulary.js';

/** The lines of one page without the comments beside its tables, the pieces of each parted by a bar. */
async function lines(draw: (page: Page) => void): Promise<string[]> {
  const paper = paperOfPdf(
    await pdfOf(page(draw, { width: 792, height: 612, margin: 40, size: 9 })),
  );
  const manner = mannerOf(paper);
  const label = labelReader(COMPANY_WORDS, manner.order);
  const read = withoutComments(readLines(paper, manner, label), label);
  return read.map(
    ({ pieces, prose, figures }) =>
      `${prose ? 'prose ' : figures ? '# ' : ''}${pieces.map(({ text }) => text).join(' | ')}`,
  );
}

const TABLE = [left(40), right(300), right(360), right(420)];
const BESIDE = [...TABLE, left(450)];

describe('withoutComments', () => {
  it('leaves out comments right of a table, between its rows and on them', async () => {
    expect(
      await lines((p) => {
        p.rowAt(BESIDE, ['', 'Jun-25', 'Dec-25', 'Jun-26', 'Commentary']);
        p.rowAt(BESIDE, ['Cash', '9.7', '11.0', '12.5'], { leading: 7 });
        p.text('Revenue grew 13.1% against the second quarter of 2025, led by the services line.', {
          x: 460,
          leading: 8,
        });
        p.rowAt(BESIDE, ['Total debt', '106.0', '105.0', '104.0'], { leading: 7 });
        p.text('Three new sites were opened in the quarter and', { x: 460, leading: 8 });
        p.rowAt(
          [...TABLE, left(460)],
          ['Net debt', '96.3', '94.0', '91.5', 'cost the company $1.2'],
        );
        p.text('million.', { x: 460 });
      }),
    ).toEqual([
      'Jun-25 | Dec-25 | Jun-26',
      '# Cash | 9.7 | 11.0 | 12.5',
      '# Total debt | 106.0 | 105.0 | 104.0',
      '# Net debt | 96.3 | 94.0 | 91.5',
    ]);
  });

  it('leaves out a long remark behind the figures of its own row', async () => {
    expect(
      await lines((p) => {
        p.rowAt(BESIDE, ['', 'Budget', 'Q2 2025', 'Q2 2026', 'Comments']);
        p.rowAt(BESIDE, [
          'Revenue',
          '46.0',
          '42.6',
          '48.2',
          'Ahead of the budget and of last year, with every service line growing at once',
        ]);
        p.rowAt(BESIDE, ['EBITDA', '9.0', '8.1', '9.6', 'Margin held at 19.9%']);
      }),
    ).toEqual([
      'Budget | Q2 2025 | Q2 2026',
      '# Revenue | 46.0 | 42.6 | 48.2',
      '# EBITDA | 9.0 | 8.1 | 9.6',
    ]);
  });

  it('leaves out comments left of a table', async () => {
    const stops = [left(40), left(400), right(660), right(740)];
    expect(
      await lines((p) => {
        p.rowAt(stops, ['Performance', '', 'Q2 2025', 'Q2 2026']);
        p.rowAt(stops, [
          'Revenue grew in the second quarter of 2025 and',
          'Revenue',
          '42.6',
          '48.2',
        ]);
        p.rowAt(stops, ['again in the second quarter of this year.', 'EBITDA', '8.1', '9.6']);
        p.rowAt(stops, [
          'The company opened three sites in the period',
          'Net debt',
          '96.3',
          '91.5',
        ]);
      }),
    ).toEqual([
      'Q2 2025 | Q2 2026',
      '# Revenue | 42.6 | 48.2',
      '# EBITDA | 8.1 | 9.6',
      '# Net debt | 96.3 | 91.5',
    ]);
  });

  it('leaves a second table, its heading and a paragraph under both as they are', async () => {
    const two = [left(40), right(300), left(400), right(740)];
    const drawn = await lines((p) => {
      p.rowAt(two, ['Balance sheet', '', 'What the fund was worth at the end of the period']);
      p.rowAt(two, ['Cash', '12.5', 'Share of the company held by the fund', '62.5%']);
      p.rowAt(two, ['Net debt', '91.5', 'What the fund paid for its share', '120.0']);
      p.text('The company was in line with every covenant of its loans at the end of the quarter.');
    });
    expect(drawn).toEqual([
      'Balance sheet | What the fund was worth at the end of the period',
      '# Cash | 12.5 | Share of the company held by the fund | 62.5%',
      '# Net debt | 91.5 | What the fund paid for its share | 120.0',
      'prose The company was in line with every covenant of its loans at the end of the quarter.',
    ]);
  });

  it('keeps a time beside a table, which may be the heading of the next', async () => {
    const drawn = await lines((p) => {
      p.rowAt([left(40), right(300)], ['Cash', '12.5']);
      p.rowAt([left(40), right(300), left(420)], ['Net debt', '91.5', 'for the quarter ended']);
      p.rowAt([left(420)], ['June 30, 2026']);
    });
    expect(drawn).toEqual([
      '# Cash | 12.5',
      '# Net debt | 91.5 | for the quarter ended',
      'June 30, 2026',
    ]);
  });
});

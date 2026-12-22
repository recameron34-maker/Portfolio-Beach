import { describe, expect, it } from 'vitest';
import { withoutCharts } from './charts.js';
import { labelReader, mannerOf, readLines } from './lines.js';
import { paperOfPdf } from './paper.js';
import { left, page, pdfOf, right } from './test/papers.js';
import type { Page } from './test/papers.js';
import { COMPANY_WORDS } from './vocabulary.js';

/** The lines of one page without its charts, the pieces of each parted by a bar. */
async function lines(draw: (page: Page) => void): Promise<string[]> {
  const paper = paperOfPdf(
    await pdfOf(page(draw, { width: 792, height: 612, margin: 40, size: 9 })),
  );
  const manner = mannerOf(paper);
  const label = labelReader(COMPANY_WORDS, manner.order);
  return withoutCharts(readLines(paper, manner, label), label).map(
    ({ pieces, figures }) => `${figures ? '# ' : ''}${pieces.map(({ text }) => text).join(' | ')}`,
  );
}

const TABLE = [left(40), right(250), right(320)];

describe('withoutCharts', () => {
  it('leaves out the numbers of a chart, on the headings, on the rows and between them', async () => {
    expect(
      await lines((p) => {
        p.rowAt([left(40), left(420)], ['Results', 'Revenue by quarter']);
        p.rowAt([...TABLE, left(700)], ['', 'Q2 2025', 'Q2 2026', '187.4'], { leading: 8 });
        p.rowAt([left(640)], ['181.8'], { leading: 7 });
        p.rowAt([...TABLE, left(580)], ['Revenue', '42.6', '48.2', '176.2'], { leading: 8 });
        p.rowAt([left(520)], ['170.9'], { leading: 7 });
        p.rowAt([...TABLE, left(430)], ['EBITDA', '8.1', '9.6', '150']);
        p.rowAt(
          [left(40), ...[520, 580, 640, 700].map(left)],
          ['Balance sheet', "Q3'25", "Q4'25", "Q1'26", "Q2'26"],
        );
        p.rowAt(TABLE, ['Net debt', '96.3', '91.5']);
      }),
    ).toEqual([
      'Results | Revenue by quarter',
      'Q2 2025 | Q2 2026',
      '# Revenue | 42.6 | 48.2',
      '# EBITDA | 8.1 | 9.6',
      'Balance sheet',
      '# Net debt | 96.3 | 91.5',
    ]);
  });

  it('keeps sums set further out than the lines they are of', async () => {
    const drawn = (p: Page): void => {
      const stops = [left(40), right(320), right(420)];
      p.rowAt(stops, ['Term loan', '98.0', '']);
      p.rowAt(stops, ['Revolver', '6.0', '']);
      p.rowAt(stops, ['', '', '104.0']);
      p.rowAt(stops, ['Cash at bank', '(10.5)', '']);
      p.rowAt(stops, ['Deposits', '(2.0)', '']);
      p.rowAt(stops, ['', '', '(12.5)']);
    };
    expect(await lines(drawn)).toEqual([
      '# Term loan | 98.0',
      '# Revolver | 6.0',
      '# 104.0',
      '# Cash at bank | (10.5)',
      '# Deposits | (2.0)',
      '# (12.5)',
    ]);
  });

  it('keeps rows whose label stands on the line above', async () => {
    const drawn = (p: Page): void => {
      const stops = [left(40), right(320), right(420), right(520), right(620)];
      p.rowAt(stops, ['Revenue', '1.0', '2.0', '3.0', '4.0']);
      p.rowAt(stops, ['Net debt at the end']);
      p.rowAt(stops, ['', '5.0', '6.0', '7.0', '8.0']);
      p.rowAt(stops, ['Cash at the end']);
      p.rowAt(stops, ['', '9.0', '10.0', '11.0', '12.0']);
    };
    expect(await lines(drawn)).toHaveLength(5);
  });
});

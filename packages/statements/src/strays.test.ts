import { describe, expect, it } from 'vitest';
import { labelReader, mannerOf, readLines } from './lines.js';
import { paperOfPdf } from './paper.js';
import { withoutStrays } from './strays.js';
import { tablesOf } from './tables.js';
import type { Table } from './tables.js';
import { left, page, pdfOf, right } from './test/papers.js';
import type { Page } from './test/papers.js';
import { COMPANY_WORDS } from './vocabulary.js';

const STOPS = { stops: [left(72), right(430), right(540)] };

/** The rows of each table as "name: figure [when it is of]", with this year for now. */
async function told(draw: (page: Page) => void): Promise<string[][]> {
  const paper = paperOfPdf(await pdfOf(page(draw, STOPS)));
  const manner = mannerOf(paper);
  const label = labelReader(COMPANY_WORDS, manner.order);
  const found = tablesOf(readLines(paper, manner, label), label);
  const own = withoutStrays(found, ({ asOf }) => asOf === null || asOf === '2026-06-30');
  return own.map((table: Table) =>
    table.rows.map(
      ({ label: { text }, figures }) =>
        `${text}: ${figures.map(({ text: digits, heading }) => `${digits} [${heading.asOf ?? ''}]`).join(' ')}`,
    ),
  );
}

describe('withoutStrays', () => {
  it('parts a list from the table over it when it has nothing under now', async () => {
    expect(
      await told((p) => {
        p.row('', 'June 30, 2026', 'June 30, 2025');
        p.row('Revenue', '96,400', '88,150');
        p.row('EBITDA', '13,900', '12,400');
        p.skip(14);
        p.row('Cash', '6,800');
        p.rowAt([left(72), right(540)], ['Net debt', '51,200']);
      }).then((tables) => tables.length),
    ).toBe(1);
    expect(
      await told((p) => {
        p.row('', 'June 30, 2026', 'June 30, 2025');
        p.row('Revenue', '96,400', '88,150');
        p.row('EBITDA', '13,900', '12,400');
        p.skip(14);
        p.rowAt([left(72), right(540)], ['Cash', '6,800']);
        p.rowAt([left(72), right(540)], ['Net debt', '51,200']);
      }),
    ).toEqual([
      [
        'Revenue: 96,400 [2026-06-30] 88,150 [2025-06-30]',
        'EBITDA: 13,900 [2026-06-30] 12,400 [2025-06-30]',
      ],
      ['Cash: 6,800 []', 'Net debt: 51,200 []'],
    ]);
  });

  it('parts one row under words of its own, and leaves an item of last year in its table', async () => {
    expect(
      await told((p) => {
        p.row('', 'June 30, 2026', 'June 30, 2025');
        p.row('Revenue', '96,400', '88,150');
        p.row('Headcount', '', '420');
        p.row('EBITDA', '13,900', '12,400');
        p.text('Balance sheet');
        p.rowAt([left(72), right(540)], ['Net debt', '51,200']);
      }),
    ).toEqual([
      [
        'Revenue: 96,400 [2026-06-30] 88,150 [2025-06-30]',
        'Headcount: 420 [2025-06-30]',
        'EBITDA: 13,900 [2026-06-30] 12,400 [2025-06-30]',
      ],
      ['Net debt: 51,200 []'],
    ]);
  });
});

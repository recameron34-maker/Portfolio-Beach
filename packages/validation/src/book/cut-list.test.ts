import { describe, expect, it } from 'vitest';
import { drawnSheet, readSheets } from './fixtures.js';
import type { BookGrid } from './reading.js';

/*
 * A list saved from its first page (decision 0041, D23): the totals of such a file agree with its
 * rows, and most of the list is not in it. The page says so on a line of its own, which nobody
 * reads once the file is made.
 */

const page = (name: string, companies: readonly string[], ...lines: readonly string[]): BookGrid =>
  drawnSheet(
    name,
    [
      '',
      'Company | Vehicle | Paid in | Value | As of',
      ...companies.map(
        (company) =>
          `Example ${company} | Sample Beach Co-Invest I | 12,000,000 | 15,000,000 | 2026-09-30`,
      ),
      ...lines,
      '',
    ].join('\n'),
  );
const FIRST = ['Cedar Holdings', 'Birch Group'];
const said = (grids: BookGrid | readonly BookGrid[]): string[] =>
  readSheets(grids).sheets.flatMap(({ name, findings }) =>
    findings.flatMap(({ code, severity, cell, message }) =>
      code === 'list_cut' ? [`${name} ${cell ?? ''} ${severity}: ${message}`] : [],
    ),
  );

describe('a line that says a list goes on', () => {
  it('is said of the sheet, in the words the file has for it', () => {
    expect(said(page('Holdings', FIRST, 'Showing 1 to 2 of 36'))).toEqual([
      'Holdings A4 warning: Row 4 says "Showing 1 to 2 of 36", so the list may go on where this file stops. Save all of it and add that file instead. The totals can agree all the same: they are added up from the rows that are here.',
    ]);
    for (const line of [
      'Showing 1 to 2 of 36 entries',
      'Rows 1-2 of 36',
      '1 \u2013 2 of 1,204',
      '1 to 2 of 1,000+',
      'Displaying records 1 through 2 out of 36.',
      '2 of 36 records',
      'Showing 2 of 36 positions',
      'Page 1 of 3',
      'Holdings report, page 1/3',
    ])
      expect(said(page('Holdings', FIRST, line)), line).toHaveLength(1);
    // Over the headings as well.
    const over = drawnSheet(
      'Holdings',
      `
      Results 1 to 2 of 36

      Company        | Vehicle                  | Paid in    | Value      | As of
      Example Cedar  | Sample Beach Co-Invest I | 12,000,000 | 15,000,000 | 2026-09-30
      Example Birch  | Sample Beach Co-Invest I | 8,000,000  | 9,000,000  | 2026-09-30
      `,
    );
    expect(said(over)[0]).toMatch(/^Holdings A1 warning: Row 1 says "Results 1 to 2 of 36"/);
  });

  it('is a note, and no row that somebody has yet to fill in', () => {
    const [sheet] = readSheets(page('Holdings', FIRST, 'Showing 1 to 2 of 36')).sheets;
    expect(sheet?.skipped).toEqual([
      { row: 4, reason: 'It is a note, not a row.', text: 'Showing 1 to 2 of 36' },
    ]);
  });

  it('says nothing once the whole list is there', () => {
    expect(said(page('Holdings', FIRST, 'Showing 1 to 2 of 2'))).toEqual([]);
    expect(said(page('Holdings', FIRST, 'Page 1 of 1'))).toEqual([]);
    // The pages of a report one under the other, or each on its own sheet.
    expect(
      said(
        page(
          'Holdings',
          FIRST,
          'Page 1 of 2',
          'Example Maple Partners | Sample Beach Co-Invest I | 5,000,000 | 6,000,000 | 2026-09-30',
          'Page 2 of 2',
        ),
      ),
    ).toEqual([]);
    const pages = [
      page('Page 1', FIRST, 'Rows 1 to 2 of 4'),
      page('Page 2', ['Maple Partners', 'Willow Group'], 'Rows 3 to 4 of 4'),
    ];
    expect(said(pages)).toEqual([]);
    expect(said(pages.slice(1))).toHaveLength(1);
  });

  it('can be a count of more rows than there are', () => {
    expect(said(page('Holdings', FIRST, '36 positions'))).toEqual([
      'Holdings A4 warning: Row 4 says "36 positions" and this sheet has 2 rows of them, so the list may go on where this file stops. Save all of it and add that file instead. The totals can agree all the same: they are added up from the rows that are here.',
    ]);
    const over = drawnSheet(
      'Holdings',
      `
      1,204 records

      Company        | Vehicle                  | Paid in    | Value      | As of
      Example Cedar  | Sample Beach Co-Invest I | 12,000,000 | 15,000,000 | 2026-09-30
      `,
    );
    expect(said(over)[0]).toMatch(/^Holdings A1 warning: Row 1 says "1,204 records" and .* 1 row /);
    // As many as there are, fewer, those of a year, and one that was left out by hand or as cash.
    for (const line of ['2 positions', '1 company', '2026 investments'])
      expect(said(page('Holdings', FIRST, line)), line).toEqual([]);
    const three = page('Holdings', FIRST, 'Cash | | | 1,000,000 | 2026-09-30', '3 holdings');
    expect(said(three)).toEqual([]);
    expect(
      readSheets(page('Holdings', FIRST, '2 positions'), [
        { sheet: 'Holdings', use: true, leaveOut: [3] },
      ]).sheets.flatMap(({ findings }) => findings.map(({ code }) => code)),
    ).not.toContain('list_cut');
  });

  it('is told from a remark that counts something else', () => {
    for (const line of [
      '(1) Tranches 1 to 2 of 3 are drawn.',
      'Call 2 of 5 is due in October.',
      'Note: 2 of 3 directors are ours.',
      'Investment 1 of 2',
    ])
      expect(said(page('Holdings', FIRST, line)), line).toEqual([]);
    const noted = drawnSheet(
      'Holdings',
      `
      Company        | Vehicle                  | Paid in    | Value      | As of      | Comment
      Example Cedar  | Sample Beach Co-Invest I | 12,000,000 | 15,000,000 | 2026-09-30 | 1 to 2 of 3
      Example Birch  | Sample Beach Co-Invest I | 8,000,000  | 9,000,000  | 2026-09-30 | Page 1 of 3
      `,
    );
    expect(said(noted)).toEqual([]);
  });
});

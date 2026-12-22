import { describe, expect, it } from 'vitest';
import { paperOfPdf } from './paper.js';
import { papersIn } from './read.js';
import { NOTICES } from './test/notices.js';
import { page, pdfOf } from './test/papers.js';
import type { PaperPage } from './test/papers.js';
import { REPORTS } from './test/reports.js';
import { STATEMENTS } from './test/statements.js';

const pagesOf = async (...pages: readonly PaperPage[]): Promise<string[]> =>
  papersIn(paperOfPdf(await pdfOf(...pages))).map(({ lines, blankPages }) =>
    [...new Set([...lines.map((line) => line.page), ...blankPages])]
      .toSorted((a, b) => a - b)
      .join(' '),
  );

/** One statement: whose, of which fund, for which quarter, and what it ends at. */
const statement = (over: {
  fund?: string;
  investor?: string;
  ended?: string;
  closing?: string;
  title?: string;
}): PaperPage =>
  page((p) => {
    p.text(over.fund ?? 'Example Growth Partners III, L.P.', { size: 13, leading: 18 });
    p.text(over.title ?? 'Capital Account Statement', { size: 11, leading: 16 });
    p.text(`Quarter ended ${over.ended ?? 'June 30, 2026'}`, { leading: 16 });
    p.text(`Investor: ${over.investor ?? 'Sample Beach Co-Invest I, L.P.'}`, { leading: 24 });
    p.row('Beginning balance', '$1,000,000');
    p.row('Net gain', '40,000');
    p.row('Ending balance', over.closing ?? '$1,040,000');
  });

const continued = (): PaperPage =>
  page((p) => {
    p.text('Example Growth Partners III, L.P.', { size: 13, leading: 18 });
    p.text('Capital Account Statement (continued)', { size: 11, leading: 16 });
    p.text('Investor: Sample Beach Co-Invest I, L.P.', { leading: 24 });
    p.row('Total commitment', '$5,000,000');
    p.row('Unfunded commitment', '$2,900,000');
  });

const cover = (): PaperPage =>
  page((p) => {
    p.text('Dear Investor,');
    p.text('Your statements for the quarter are enclosed.');
  });

describe('the papers of one file', () => {
  it('are one when it has one title', async () => {
    expect(await pagesOf(...REPORTS.company())).toEqual(['1 2']);
    expect(await pagesOf(...REPORTS.fund())).toEqual(['1 2']);
  });

  it('are one for each account, with the letter before the first', async () => {
    expect(await pagesOf(...STATEMENTS.twoInOneFile())).toEqual(['1', '2']);
    expect(await pagesOf(cover(), ...STATEMENTS.twoInOneFile())).toEqual(['1 2', '3']);
  });

  it('are one for each fund, though it only stands at the head of its page', async () => {
    expect(
      await pagesOf(
        statement({}),
        statement({ fund: 'Example Ridge Partners I, L.P.' }),
        statement({ fund: 'Example Delta Fund II, L.P.' }),
      ),
    ).toEqual(['1', '2', '3']);
  });

  it('are one for each quarter of one account', async () => {
    expect(
      await pagesOf(statement({ ended: 'March 31, 2026' }), statement({ ended: 'June 30, 2026' })),
    ).toEqual(['1', '2']);
  });

  it('are one when a later page goes on with the same account', async () => {
    expect(await pagesOf(statement({}), continued())).toEqual(['1 2']);
    expect(
      await pagesOf(
        statement({}),
        continued(),
        statement({ investor: 'Sample Beach Co-Invest II, L.P.' }),
      ),
    ).toEqual(['1 2', '3']);
  });

  it('are one for each kind', async () => {
    expect(
      await pagesOf(...REPORTS.fund(), ...STATEMENTS.oneColumn(), ...NOTICES.tableCall()),
    ).toEqual(['1 2', '3', '4']);
  });

  it('are one for each company, when every report is on a company', async () => {
    const [first, second] = REPORTS.company();
    if (first === undefined || second === undefined) throw new Error('two pages');
    const other = REPORTS.companyQuarter();
    expect(await pagesOf(first, second, ...other)).toEqual(['1 2', '3']);
  });

  it('are the whole file when no page has a title', async () => {
    expect(await pagesOf(...REPORTS.scan())).toEqual(['1 2']);
    expect(await pagesOf(...REPORTS.letter())).toEqual(['1']);
  });

  it('leave no page out and name none twice', async () => {
    const pages = [...REPORTS.fund(), ...STATEMENTS.twoInOneFile(), ...NOTICES.letterCall()];
    const found = (await pagesOf(...pages)).flatMap((one) => one.split(' ').map(Number));
    expect(found.toSorted((a, b) => a - b)).toEqual(pages.map((_, index) => index + 1));
  });
});

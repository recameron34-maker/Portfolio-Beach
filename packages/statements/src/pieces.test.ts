import { describe, expect, it } from 'vitest';
import { paperOfGrid, paperOfPdf } from './paper.js';
import { cellsOn, drawnPages, piecesOn, placeOfQuote, placesOn } from './pieces.js';
import type { PaperPiece } from './pieces.js';
import { gridOf, left, page, pdfOf, right } from './test/papers.js';
import type { PaperPage } from './test/papers.js';
import { REPORTS } from './test/reports.js';
import { STATEMENTS } from './test/statements.js';

/*
 * What a person can point at on the page of a paper (decision 0041, D41): one amount, one date, or
 * words that belong together, each with its place, so that a press says exactly what was meant.
 */

const piecesOf = async (paper: PaperPage, on = 1): Promise<PaperPiece[]> =>
  piecesOn(paperOfPdf(await pdfOf(paper)), on);
const told = (pieces: readonly PaperPiece[]): string[] =>
  pieces.map(({ kind, text }) => `${kind}: ${text}`);

describe('what can be pointed at', () => {
  it('is the name alone, where its label stands before it in one piece of text', async () => {
    const pieces = await piecesOf(
      page((p) => {
        p.text('Investor: Sample Beach Co-Invest I, L.P.');
        p.text('Fund: Example Growth Partners of North America III');
      }),
    );
    expect(told(pieces)).toEqual([
      'words: Investor:',
      'words: Sample Beach Co-Invest I, L.P.',
      'words: Fund:',
      'words: Example Growth Partners of North America III',
    ]);
  });

  it('is an amount and a date inside a sentence, each by itself', async () => {
    const pieces = await piecesOf(
      page((p) => {
        p.text('Please send US$ 2,450,000 to Example Growth Partners III by January 15, 2027.');
      }),
    );
    expect(told(pieces)).toEqual([
      'words: Please',
      'words: send',
      'amount: US$ 2,450,000',
      'words: to',
      'words: Example Growth Partners III',
      'words: by',
      'date: January 15, 2027',
    ]);
  });

  it('keeps the comma and the full stop behind it apart, so that they are drawn', async () => {
    const pieces = await piecesOf(
      page((p) => {
        p.text('Interest of the partner, end of period');
        p.text('We thank Trial Harbor Capital, Inc. for 2,450,000.');
      }),
    );
    expect(pieces.flatMap(({ text, sign }) => (sign === undefined ? [] : [[text, sign]]))).toEqual([
      ['partner', ','],
      ['2,450,000', '.'],
    ]);
  });

  it('is each figure of a row, with a loss, a share and a multiple as they are printed', async () => {
    const pieces = await piecesOf(
      page(
        (p) => {
          p.row('Net loss', '(1,250.50)', '12.5%', '1.35x');
          p.row('Investors', '14', null, null);
        },
        { stops: [left(72), right(300), right(420), right(540)] },
      ),
    );
    expect(told(pieces)).toEqual([
      'words: Net',
      'words: loss',
      'amount: (1,250.50)',
      'amount: 12.5%',
      'amount: 1.35x',
      'words: Investors',
      'amount: 14',
    ]);
  });

  it('keeps a number that is a part of a name with the name', async () => {
    const pieces = await piecesOf(
      page((p) => {
        p.text('Sample Beach 2019 Vintage Fund, for Trial Pension Trust');
      }),
    );
    expect(told(pieces)).toEqual([
      'words: Sample Beach 2019 Vintage Fund',
      'words: for',
      'words: Trial Pension Trust',
    ]);
  });

  it('is a name without the small words before it', async () => {
    const pieces = await piecesOf(
      page((p) => p.text('paid to the Sample Fund of Example, and by us')),
    );
    expect(told(pieces)).toEqual([
      'words: paid',
      'words: to',
      'words: the',
      'words: Sample Fund of Example',
      'words: and',
      'words: by',
      'words: us',
    ]);
  });

  it('has its place on the page, from the lower left corner', async () => {
    const pieces = await piecesOf(
      page((p) => {
        p.row('Closing balance', '20,050,000');
        p.text('Investor: Sample Beach Co-Invest I');
      }),
    );
    const at = (text: string): PaperPiece => {
      const piece = pieces.find((one) => one.text === text);
      if (piece === undefined) throw new Error(`no ${text}`);
      return piece;
    };
    const amount = at('20,050,000');
    expect(amount).toMatchObject({ page: 1, up: 732, size: 10 });
    expect(amount.right).toBeCloseTo(540, 0);
    expect(amount.left).toBeGreaterThan(480);
    // Behind its label, and as wide as its own words.
    const [label, name] = [at('Investor:'), at('Sample Beach Co-Invest I')];
    expect(label.left).toBeCloseTo(72, 0);
    expect(name.left).toBeGreaterThan(label.right);
    expect(name.left - label.right).toBeLessThan(5);
    expect(name.up).toBe(717);
  });

  it('reads letters no measure knows as if each were half as wide as it is high', async () => {
    const paper = paperOfPdf(await pdfOf(page((p) => p.text('Sample Fund'))));
    const [line] = paper.lines;
    const [cell] = line?.cells ?? [];
    if (line === undefined || cell === undefined) throw new Error('no line');
    const strange = { ...paper, lines: [{ ...line, cells: [{ ...cell, text: '\u5e02: Fund' }] }] };
    const [first, second] = piecesOn(strange, 1);
    expect([first?.text, second?.text]).toEqual(['\u5e02:', 'Fund']);
    expect(second?.left).toBeGreaterThan(cell.left);
    expect(second?.right).toBeCloseTo(cell.right, 1);
  });
});

describe('the pages as they are drawn', () => {
  it('have their size, their pieces and whether they are a picture', async () => {
    const pdf = await pdfOf(...REPORTS.scanInside());
    const paper = paperOfPdf(pdf);
    const [blank] = paper.blankPages;
    if (blank === undefined) throw new Error('no picture');
    const pages = drawnPages(pdf, paper, 1, 10);
    expect(pages).toHaveLength(pdf.pages.length);
    expect(pages[blank - 1]).toMatchObject({ page: blank, state: 'picture', pieces: [] });
    const other = pages.find(({ page: number }) => number !== blank);
    expect(other).toMatchObject({ width: 612, height: 792, state: 'read' });
    expect(other?.pieces.length).toBeGreaterThan(5);
  });

  it('are those asked for, and no page the file does not have', async () => {
    const pdf = await pdfOf(...STATEMENTS.oneColumn(), ...STATEMENTS.oneColumn());
    const paper = paperOfPdf(pdf);
    expect(drawnPages(pdf, paper, 2, 1).map(({ page: number }) => number)).toEqual([2]);
    expect(drawnPages(pdf, paper, 2, 10).map(({ page: number }) => number)).toEqual([2]);
    expect(drawnPages(pdf, paper, 3, 10)).toEqual([]);
  });
});

describe('the place of what was read', () => {
  const rows = page(
    (p) => {
      p.row('Contributions', '1,750,000', '4,300,000');
      p.row('Distributions', '4,300,000', '4,300,000');
      p.text('Statement for the period ended');
      p.text('June 30, 2026');
    },
    { stops: [left(72), right(400), right(540)] },
  );

  it('is that of the figure the words end with', async () => {
    const paper = paperOfPdf(await pdfOf(rows));
    expect(placeOfQuote(paper, { page: 1, quote: 'Contributions 1,750,000' })).toMatchObject({
      up: 732,
      right: expect.closeTo(400, 0) as number,
    });
    expect(
      placeOfQuote(paper, { page: 1, quote: 'Contributions 1,750,000 4,300,000' }),
    ).toMatchObject({ up: 732, right: expect.closeTo(540, 0) as number });
  });

  it('tells two equal figures of a line apart by how much of the line is quoted', async () => {
    const paper = paperOfPdf(await pdfOf(rows));
    const at = (quote: string): number | undefined =>
      placeOfQuote(paper, { page: 1, quote })?.right;
    expect(at('Distributions 4,300,000')).toBeCloseTo(400, 0);
    expect(at('Distributions 4,300,000 4,300,000')).toBeCloseTo(540, 0);
  });

  it('is found on the last line of words that began above', async () => {
    const paper = paperOfPdf(await pdfOf(rows));
    expect(
      placeOfQuote(paper, { page: 1, quote: 'Statement for the period ended June 30, 2026' }),
    ).toMatchObject({ up: 687, left: expect.closeTo(72, 0) as number });
  });

  it('is not known where only the end of the words is on the page, and on more than one line', async () => {
    const paper = paperOfPdf(
      await pdfOf(
        page((p) => {
          p.row('Net assets', '1,000');
          p.row('Other', '1,000');
          p.row('Ending balance', '2,000');
        }),
      ),
    );
    expect(placeOfQuote(paper, { page: 1, quote: 'Closing value 1,000' })).toBeNull();
    expect(placeOfQuote(paper, { page: 1, quote: 'Closing value 2,000' })).not.toBeNull();
    // Words that stand whole on two lines are where the reader found them first.
    expect(placeOfQuote(paper, { page: 1, quote: '1,000' })).not.toBeNull();
  });

  it('is not known where the words are not on the page', async () => {
    const paper = paperOfPdf(await pdfOf(rows));
    expect(placeOfQuote(paper, { page: 1, quote: 'Closing balance 20,050,000' })).toBeNull();
    expect(placeOfQuote(paper, { page: 2, quote: 'Contributions 1,750,000' })).toBeNull();
    expect(placeOfQuote(paper, { page: null, quote: null })).toBeNull();
  });

  it('is its cell on a sheet, and its page alone where a paper has pages', async () => {
    const sheet = paperOfGrid(
      gridOf('Q2', [
        ['', 'Quarter', 'To date'],
        ['Contributions', '#1750000', '#4300000'],
        ['Distributions', '#4300000', '#4300000|k'],
      ]),
    );
    const cellOf = cellsOn(sheet);
    expect(cellOf({ page: 1, quote: 'Contributions 1,750,000' })).toBe('B2');
    expect(cellOf({ page: 1, quote: 'Contributions 1,750,000 4,300,000' })).toBe('C2');
    expect(cellOf({ page: 1, quote: 'Distributions 4,300,000' })).toBe('B3');
    expect(cellOf({ page: 1, quote: 'Closing balance 20,050,000' })).toBeNull();
    expect(placesOn(sheet)({ page: 1, quote: 'Contributions 1,750,000' })).toBeNull();
    const pages = cellsOn(paperOfPdf(await pdfOf(rows)));
    expect(pages({ page: 1, quote: 'Closing balance 20,050,000' })).toBe('page 1');
    expect(pages({ page: null, quote: null })).toBeNull();
  });
});

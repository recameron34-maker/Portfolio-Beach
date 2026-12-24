import { measureText } from '@pb/pdf';
import type { PdfDocument } from '@pb/pdf';
import { describe, expect, it } from 'vitest';
import { paperOfGrid, paperOfPdf } from './paper.js';
import type { Paper } from './paper.js';
import { gridOf, left, page, pdfAfter, pdfOf, right } from './test/papers.js';

const texts = (paper: Paper): string[][] => paper.lines.map((l) => l.cells.map((c) => c.text));

/** A piece of a line as a printer sets it: its text, the space before it, and how small and how high it stands. */
interface Piece {
  text: string;
  after?: number;
  at?: number;
  size?: number;
  up?: number;
}

/** One line set piece by piece, each a run of its own, one after the other unless told where. */
function pieces(...set: Piece[]): Promise<PdfDocument> {
  return pdfOf(
    page((p) => {
      let x = 72;
      for (const piece of set) {
        const size = piece.size ?? 10;
        x = piece.at ?? x + (piece.after ?? 0);
        p.put(x, 700 + (piece.up ?? 0), piece.text, { size });
        x += measureText(piece.text, 'Helvetica', size);
      }
    }),
  );
}

describe('paperOfPdf', () => {
  it('answers the cells of each line where they stand, with the line as the page has it', async () => {
    const paper = paperOfPdf(
      await pdfOf(
        page((p) => {
          p.text('Example Growth Partners III, L.P.');
          p.row('Capital contributions', '1,234,567.00');
        }),
      ),
    );
    expect(paper.pages).toBe(1);
    expect(paper.blankPages).toEqual([]);
    expect(texts(paper)).toEqual([
      ['Example Growth Partners III, L.P.'],
      ['Capital contributions', '1,234,567.00'],
    ]);
    const [, row] = paper.lines;
    expect(row).toMatchObject({ page: 1, line: 2, text: 'Capital contributions 1,234,567.00' });
    expect(row!.cells[0]!.left).toBeCloseTo(72, 1);
    expect(row!.cells[1]!.right).toBeCloseTo(540, 1);
  });

  it('joins a word a printer split into runs, and splits none that belong together', async () => {
    const paper = paperOfPdf(
      await pieces(
        { text: 'Capi' },
        { text: 'tal' },
        { text: 'ca', after: 3.5 },
        { text: 'lls', after: 0.2 },
        { text: '1,2', at: 300 },
        // A piece with nothing in it is no space.
        { text: '', after: 0.5 },
        { text: '34,', after: 0.5 },
        { text: '567' },
      ),
    );
    expect(texts(paper)).toEqual([['Capital calls', '1,234,567']]);
  });

  it('knows a space a printer moved on by without drawing one', async () => {
    // A space is a quarter of the size in most fonts; letters set by hand stand a tenth apart.
    const paper = paperOfPdf(
      await pieces(
        { text: 'Total' },
        { text: 'commitment', after: 2.5 },
        { text: 'to', after: 2.3 },
        { text: 'the', after: 2.8 },
        { text: 'Fu', after: 2.5 },
        { text: 'nd', after: 1 },
        { text: '25,000,000', at: 300 },
      ),
    );
    expect(texts(paper)).toEqual([['Total commitment to the Fund', '25,000,000']]);
    expect(paper.lines[0]!.text).toBe('Total commitment to the Fund 25,000,000');
  });

  it('knows a space a printer drew by itself for the space it is', async () => {
    const set = async (...words: string[]): Promise<string[][]> =>
      texts(
        paperOfPdf(
          await pieces(
            ...words.flatMap((word, index) => [
              ...(index === 0 ? [] : [{ text: ' ' }]),
              ...[...word].map((char) => ({ text: char })),
            ]),
          ),
        ),
      );
    expect(await set('Partnership', 'expenses', '(12,500)')).toEqual([
      ['Partnership expenses (12,500)'],
    ]);
    expect(await set('1,234,567', '2,345,678')).toEqual([['1,234,567', '2,345,678']]);
    // A row of cells with a space drawn at the end of each, and a line of spaces alone.
    const paper = paperOfPdf(
      await pdfOf(
        page((p) => {
          p.row('Contributions', '1,750,000');
          p.put(72 + measureText('Contributions', 'Helvetica', 10), 720, ' ');
          p.put(72, 600, '   ');
          p.put(300, 500, ' ');
        }),
      ),
    );
    expect(texts(paper)).toEqual([['Contributions', '1,750,000']]);
    expect(paper.blankPages).toEqual([]);
  });

  it('drops the space a printer draws at the end of a line', async () => {
    const paper = paperOfPdf(await pieces({ text: 'Your share is ' }, { text: ' ' }));
    expect(paper.lines[0]).toMatchObject({
      text: 'Your share is',
      cells: [{ text: 'Your share is' }],
    });
  });

  it('parts two amounts that stand close, and keeps an amount grouped with spaces whole', async () => {
    const close = await pieces(
      { text: 'Contributions' },
      { text: '1,234,567', at: 200 },
      { text: '2,345,678', after: 4 },
    );
    expect(texts(paperOfPdf(close))).toEqual([['Contributions', '1,234,567', '2,345,678']]);
    const grouped = await pieces({ text: 'Contributions' }, { text: '1 234 567,00', at: 200 });
    expect(texts(paperOfPdf(grouped))).toEqual([['Contributions', '1 234 567,00']]);
  });

  it('keeps a line together whose words are spread to both margins, and no line of headings', async () => {
    const spread = (gap: number, ...words: string[]): Piece[] =>
      words.map((text) => ({ text, after: gap }));
    const all = [
      spread(21, 'your', 'share', 'of', '$40,000,000', 'is'),
      // A sentence in the column beside another one, each with spaces of its own.
      [
        ...spread(12, 'Your', 'share', 'is'),
        { text: 'Total', after: 44 },
        ...spread(30, 'of', 'the', 'call'),
        { text: '$40,000,000', after: 9 },
      ],
      // Headings as wide as their columns stand just as far apart.
      spread(21, 'Contributions', 'Distributions', 'Fees', 'Balance'),
      spread(21, 'Date', 'From', 'To', 'Amount'),
      spread(21, '1,000', '2,000', '3,000'),
      // Only a space, and a figure or an aside behind it.
      spread(3, '1,000,000', '(250,000)'),
      spread(3, '1,000,000', '(2.5%', 'of', '40,000,000)'),
      spread(3, '1,000,000', '(about', '1,170,000)'),
    ];
    expect(
      await Promise.all(all.map(async (set) => texts(paperOfPdf(await pieces(...set)))[0])),
    ).toEqual([
      ['your share of $40,000,000 is'],
      ['Your share is', 'Total of the call', '$40,000,000'],
      ['Contributions', 'Distributions', 'Fees', 'Balance'],
      ['Date', 'From', 'To', 'Amount'],
      ['1,000', '2,000', '3,000'],
      ['1,000,000', '(250,000)'],
      ['1,000,000 (2.5% of 40,000,000)'],
      ['1,000,000 (about 1,170,000)'],
    ]);
  });

  it('keeps a line without a small word together where it fills the width of the text beside it', async () => {
    const under = (words: string[], left: number, right: number): Promise<PdfDocument> => {
      const wide = words.map((word) => measureText(word, 'Helvetica', 10));
      const gap = (right - left - wide.reduce((a, b) => a + b, 0)) / (words.length - 1);
      return pdfOf(
        page((p) => {
          p.put(72, 700, 'you will have funded a part of your total commitment', { size: 10 });
          let x = left;
          words.forEach((word, index) => {
            p.put(x, 686, word, { size: 10 });
            x += (wide[index] ?? 0) + gap;
          });
        }),
      );
    };
    const edge =
      72 + measureText('you will have funded a part of your total commitment', 'Helvetica', 10);
    const words = ['$25,000,000', 'commitment,', 'leaving', '$9,500,000'];
    expect(texts(paperOfPdf(await under(words, 72, edge)))[1]).toEqual([words.join(' ')]);
    expect(texts(paperOfPdf(await under(words, 72, edge + 40)))[1]).toEqual(words);
  });

  it('parts two headings that all but touch where the columns under them end', async () => {
    const paper = paperOfPdf(
      await pdfOf(
        page(
          (p) => {
            p.row('Purpose', 'This call', 'Contributions to date', 'Unfunded after');
            p.row('Investments', '1,500,000', '18,000,000', '30,000,000');
            p.row('Fees', '250,000', '2,000,000', '');
          },
          { stops: [left(72), right(340), right(440), right(540)] },
        ),
      ),
    );
    expect(texts(paper)[0]).toEqual([
      'Purpose',
      'This call',
      'Contributions to date',
      'Unfunded after',
    ]);
    // A bracket hangs a hair out of the column it ends.
    const at = [left(72), right(340), right(440), right(540)];
    const hung = paperOfPdf(
      await pdfOf(
        page((p) => {
          p.rowAt(at, ['', 'June 30, 2026', 'LTM September 2025', 'LTM September 2026']);
          p.rowAt(at, ['Sales', '30,389', '121,347', '131,264']);
          p.rowAt([left(72), right(340), right(440.7)], ['EBITDA', '5,837', '(18,611)']);
        }),
      ),
    );
    expect(texts(hung)[0]).toEqual(['June 30, 2026', 'LTM September 2025', 'LTM September 2026']);
    // Words set apart by hand in running text end where no column ends.
    const words = await pieces(
      { text: 'This' },
      { text: 'call is', after: 4 },
      { text: 'ours', after: 4 },
    );
    expect(texts(paperOfPdf(words))).toEqual([['This call is ours']]);
  });

  it('parts a label from the figure set over the end of it, as a sheet too narrow for it prints', async () => {
    const long = 'Net realized and unrealized gain on investments and foreign currency';
    const paper = paperOfPdf(
      await pdfOf(
        page((p) => {
          p.row('Contributions', '250,000');
          p.put(72, 700, long);
          p.put(72 + measureText(long, 'Helvetica', 10) - 14, 700, '1,234,567');
          p.put(420, 700, '98,765');
          p.put(72, 680, 'Q4 2025');
          p.put(72 + measureText('Q4 2025', 'Helvetica', 10) - 6, 680, 'LTM December 2025');
        }),
      ),
    );
    expect(texts(paper)).toEqual([
      ['Contributions', '250,000'],
      [long, '1,234,567', '98,765'],
      ['Q4 2025', 'LTM December 2025'],
    ]);
  });

  it('parts two headings that touch where a column of figures ends, and no name in two', async () => {
    const heading = 'Twelve months ended';
    const paper = paperOfPdf(
      await pdfOf(
        page((p) => {
          p.put(430 - measureText(heading, 'Helvetica', 10), 700, heading);
          p.put(430, 700, heading);
          p.put(72, 680, 'Sample Pitch');
          p.put(72 + measureText('Sample Pitch', 'Helvetica', 10), 680, 'Book Holdings');
          p.skip(60);
          p.rowAt([left(72), right(430), right(524)], ['Revenue', '627.50', '602.51']);
          p.rowAt([left(72), right(430), right(524)], ['EBITDA', '154.93', '142.74']);
        }),
      ),
    );
    expect(texts(paper)).toEqual([
      [heading, heading],
      ['Sample PitchBook Holdings'],
      ['Revenue', '627.50', '602.51'],
      ['EBITDA', '154.93', '142.74'],
    ]);
  });

  it.each(['YTD', 'Q2 2026', 'Change (%)'])(
    'parts "%s" from the heading it touches',
    async (to) => {
      const paper = paperOfPdf(
        await pdfOf(
          page((p) => {
            p.put(430 - measureText(to, 'Helvetica', 10), 700, to);
            p.put(430, 700, 'Twelve months ended');
            p.skip(60);
            p.rowAt([left(72), right(430), right(524)], ['Revenue', '627.50', '602.51']);
            p.rowAt([left(72), right(430), right(524)], ['EBITDA', '154.93', '142.74']);
          }),
        ),
      );
      expect(texts(paper)[0]).toEqual([to, 'Twelve months ended']);
    },
  );

  it('parts amounts so wide that they touch, each at its own place', async () => {
    const amounts = ['$1,300,000,000.00', '$1,158,734,096.00', '$101,024,678.00'];
    const widths = amounts.map((text) => measureText(text, 'Helvetica', 10));
    const starts = [100, 100 + widths[0]!, 102 + widths[0]! + widths[1]!];
    const paper = paperOfPdf(
      await pdfOf(page((p) => amounts.forEach((text, index) => p.put(starts[index]!, 700, text)))),
    );
    expect(texts(paper)).toEqual([amounts]);
    paper.lines[0]!.cells.forEach(({ left: from, right: to }, index) => {
      expect(from).toBeCloseTo(starts[index]!, 1);
      expect(to).toBeCloseTo(starts[index]! + widths[index]!, 1);
    });
  });

  it('reads columns a typist made with spaces', async () => {
    const paper = paperOfPdf(
      await pdfOf(
        page((p) => p.text('Commitment            10,000,000     100.00%'), { font: 'Courier' }),
      ),
    );
    expect(texts(paper)).toEqual([['Commitment', '10,000,000', '100.00%']]);
    const [label, first, second] = paper.lines[0]!.cells;
    expect(label!.right).toBeLessThan(first!.left);
    expect(first!.right).toBeLessThan(second!.left);
  });

  it('drops the dots between a label and its figure, drawn as one word or as many', async () => {
    const paper = paperOfPdf(
      await pdfOf(
        page((p) => {
          p.text('Capital contributions ................. 1,234,567');
          p.text('Distributions . . . . . . . . . . . . . (350,000)');
          p.text('Fees........................................12,500');
        }),
      ),
    );
    expect(texts(paper)).toEqual([
      ['Capital contributions', '1,234,567'],
      ['Distributions', '(350,000)'],
      ['Fees', '12,500'],
    ]);
    expect(paper.lines[0]!.text).toBe('Capital contributions ................. 1,234,567');
  });

  it('leaves a name the stop it ends with where the dots to its figure begin', async () => {
    const paper = paperOfPdf(
      await pdfOf(
        page((p) => {
          p.text('Investment in Trial Cedar Holdings, Inc...............$937,500.00');
          p.text('Paid to Example Growth Partners III, L.P..............$100,000.00');
          p.text('Partnership expenses...................$25,000.00');
        }),
      ),
    );
    expect(texts(paper)).toEqual([
      ['Investment in Trial Cedar Holdings, Inc.', '$937,500.00'],
      ['Paid to Example Growth Partners III, L.P.', '$100,000.00'],
      ['Partnership expenses', '$25,000.00'],
    ]);
  });

  it('leaves a small raised mark out of the figure it stands on', async () => {
    const paper = paperOfPdf(
      await pieces(
        { text: 'Management fees' },
        { text: '1', size: 6, up: 1.5 },
        { text: '12,500', at: 300 },
        { text: '2', size: 6, up: 1.5 },
      ),
    );
    expect(texts(paper)).toEqual([['Management fees', '12,500']]);
  });

  it('drops a raised mark that the page sets on a line of its own, and keeps the line count', async () => {
    const paper = paperOfPdf(
      await pieces(
        { text: 'Management fees' },
        { text: '1', size: 6, up: 4 },
        { text: '12,500', at: 300 },
      ),
    );
    expect(texts(paper)).toEqual([['Management fees', '12,500']]);
    expect(paper.lines[0]!.line).toBe(2);
  });

  /** A text as a browser prints it: every letter a run of its own. */
  const letters = (text: string, { at, up = 0, size = 10 }: Partial<Piece> = {}): Piece[] =>
    [...text].map((letter, index) => ({
      text: letter,
      up,
      size,
      ...(index === 0 && at !== undefined ? { at } : {}),
    }));

  it('keeps words drawn letter by letter half a line beside another', async () => {
    const paper = paperOfPdf(
      await pieces(
        ...letters('Gross', { at: 400, up: 5 }),
        ...letters('Net', { at: 500, up: 5 }),
        ...letters('Commitment', { at: 72 }),
        ...letters('1,500', { at: 300 }),
        ...letters('Logistics', { at: 72, up: -5 }),
      ),
    );
    expect(texts(paper)).toEqual([['Gross', 'Net'], ['Commitment', '1,500'], ['Logistics']]);
  });

  it('puts the letters of a heading together that are set apart for looks', async () => {
    const paper = paperOfPdf(
      await pdfOf(
        page((p) => {
          p.text('CAPITAL ACCOUNT', { size: 14, apart: 4 });
          p.rowAt(
            [left(72), right(380), right(520)],
            ['U.S. DOLLARS', 'THIS QUARTER', 'SINCE INCEPTION'],
            { size: 8, apart: 2 },
          );
          // Letters and figures that stand in columns of their own are no word.
          p.rowAt(
            [left(72), left(110), left(148), left(186), left(224)],
            ['A', 'B', 'C', 'D', 'E'],
          );
          p.rowAt([left(72), left(92), left(112), left(132), left(152)], ['1', '2', '3', '4', '5']);
        }),
      ),
    );
    expect(texts(paper)).toEqual([
      ['CAPITAL ACCOUNT'],
      ['U.S. DOLLARS', 'THIS QUARTER', 'SINCE INCEPTION'],
      ['A', 'B', 'C', 'D', 'E'],
      ['1', '2', '3', '4', '5'],
    ]);
    // Two letters that a printer sets closer than the rest: "V," and "P.".
    const [first = '', ...more] = 'IV, L.P.';
    const close = await pieces(
      { text: first },
      ...more.map((text) => ({ text, after: /[,.]/.test(text) ? 0.8 : 2.4 })),
    );
    expect(texts(paperOfPdf(close))).toEqual([['IV, L.P.']]);
    // Set apart by as much as a space is wide at the least, so that some gaps pass for one.
    const edge = await pieces(
      ...[...'JUNIPER GROWTH'].map((text, at) => ({ text, after: at % 3 === 0 ? 2.02 : 1.98 })),
    );
    expect(texts(paperOfPdf(edge))).toEqual([['JUNIPER GROWTH']]);
    expect(paper.lines[0]).toMatchObject({
      text: 'CAPITAL ACCOUNT',
      printed: 'C A P I T A L A C C O U N T',
    });
  });

  it('keeps a figure that stands between the two lines of its label', async () => {
    const paper = paperOfPdf(
      await pieces(
        { text: 'Number of', at: 72, up: 5 },
        { text: '7', at: 300 },
        { text: 'companies', at: 72, up: -5 },
      ),
    );
    expect(texts(paper)).toEqual([['Number of companies', '7']]);
  });

  it.each([
    ['on the line of its figure', 1.9],
    ['on a line of its own', 4],
  ])('drops a mark drawn letter by letter %s', async (_where, up) => {
    const paper = paperOfPdf(
      await pieces(
        ...letters('Net value', { at: 72 }),
        ...letters('1', { up, size: 8.3 }),
        ...letters('5,678', { at: 300 }),
        ...letters('(2)', { up, size: 8.3 }),
        ...letters('9,012', { at: 400 }),
        ...letters('*', { up, size: 8.3 }),
      ),
    );
    expect(texts(paper)).toEqual([['Net value', '5,678', '9,012']]);
  });

  it('drops a mark that shares its line with words of the column beside it', async () => {
    const paper = paperOfPdf(
      await pieces(
        { text: '5,678', at: 200 },
        { text: '1', size: 8, up: 4 },
        { text: 'Net IRR', at: 300, up: 4 },
        { text: '14.2%', at: 400, up: 4 },
      ),
    );
    expect(texts(paper)).toEqual([['Net IRR', '14.2%'], ['5,678']]);
  });

  it('keeps small capitals, which are small and not raised', async () => {
    const paper = paperOfPdf(
      await pieces(
        ...letters('N', { at: 72 }),
        ...letters('ET', { size: 7 }),
        ...letters('A', { at: 96 }),
        ...letters('SSETS', { size: 7 }),
      ),
    );
    expect(texts(paper)).toEqual([['NET ASSETS']]);
  });

  it('reads a label over two lines around its figures as one row, as browsers and slides set it', async () => {
    const paper = paperOfPdf(
      await pieces(
        { text: 'Trial Cedar Holdings', at: 72, up: 21 },
        { text: '26,600', at: 300, up: 21 },
        { text: 'Sample Quartz', at: 72, up: 5.5 },
        { text: 'Field services', at: 200 },
        { text: '23,900', at: 300 },
        { text: '37,000', at: 400 },
        { text: 'Logistics', at: 72, up: -5.5 },
        { text: 'Example Alder Tools', at: 72, up: -22 },
        { text: '39,200', at: 300, up: -22 },
      ),
    );
    expect(texts(paper)).toEqual([
      ['Trial Cedar Holdings', '26,600'],
      ['Sample Quartz Logistics', 'Field services', '23,900', '37,000'],
      ['Example Alder Tools', '39,200'],
    ]);
    // The line keeps the page's own order, and the cell says which words stand behind the figures.
    expect(paper.lines[1]!).toMatchObject({
      line: 3,
      text: 'Sample Quartz Field services 23,900 37,000 Logistics',
    });
    expect(paper.lines[1]!.cells[0]!.below).toBe(1);
  });

  it('reads a label over three lines with its figures on the second', async () => {
    const paper = paperOfPdf(
      await pieces(
        { text: 'Number of', at: 72, up: 11 },
        { text: 'companies in the', at: 72 },
        { text: '12', at: 300 },
        { text: 'portfolio', at: 72, up: -11 },
        { text: 'Total', at: 72, up: -28 },
        { text: '40', at: 300, up: -28 },
      ),
    );
    expect(texts(paper)).toEqual([
      ['Number of companies in the portfolio', '12'],
      ['Total', '40'],
    ]);
  });

  it('leaves the lines of a list beside a table alone', async () => {
    const list = ['Example Growth', 'Partners III', 'Sample Beach', 'Co-Invest I'];
    const paper = paperOfPdf(
      await pieces(
        ...list.map((text, index) => ({ text, at: 72, up: 18 - index * 12 })),
        { text: 'Net IRR', at: 300 },
        { text: '14.2%', at: 400 },
      ),
    );
    expect(texts(paper)).toHaveLength(5);
  });

  it('reads text printed twice for weight once', async () => {
    const paper = paperOfPdf(
      await pieces(
        { text: 'Ending balance', at: 72 },
        { text: 'Ending balance', at: 72.3 },
        { text: '20,940,000', at: 300 },
        { text: '20,940,000', at: 300.3 },
      ),
    );
    expect(texts(paper)).toEqual([['Ending balance', '20,940,000']]);
  });

  describe('text that runs another way than its page', () => {
    const drawn = page((p) => {
      p.row('Contributions', '100,000');
      p.row('Net gain', '15,000');
    });
    /** Text turned to a place on the first line, as the matrix says. */
    const turned = (matrix: string, text: string): string =>
      `BT /F1 6 Tf ${matrix} 200 ${String(drawn.items[0]?.kind === 'text' ? drawn.items[0].y : 0)} Tm (${text}) Tj ET`;
    const [ACROSS, UP] = ['0.7071 0.7071 -0.7071 0.7071', '0 1 -1 0'];

    it('is no cell of the rows it crosses: a stamp, a note up the margin', async () => {
      const stamped = await pdfAfter(`${turned(ACROSS, 'DRAFT')} ${turned(UP, 'Copy 2')}`, drawn);
      expect(paperOfPdf(stamped)).toEqual(paperOfPdf(await pdfOf(drawn)));
    });

    it('is told of when it has amounts, and leaves a page without other text blank', async () => {
      const table = await pdfAfter(turned(UP, 'Fair value 1,250,000'), drawn);
      expect(paperOfPdf(table)).toMatchObject({ blankPages: [], sideways: [1] });
      const stamp = await pdfAfter(
        turned(ACROSS, 'DRAFT'),
        page((p) => p.text(' ')),
      );
      expect(paperOfPdf(stamp)).toEqual({ pages: 1, lines: [], blankPages: [1] });
    });
  });

  it('names the pages with no text on them', async () => {
    const paper = paperOfPdf(
      await pdfOf(
        page((p) => p.text('A covering letter')),
        page(() => undefined),
        page(() => undefined),
      ),
    );
    expect(paper.pages).toBe(3);
    expect(paper.blankPages).toEqual([2, 3]);
  });

  it('counts a page whose text cannot be decoded as one with no text', async () => {
    const blank = await pdfOf(page(() => undefined));
    const run = { x: 72, y: 700, width: 40, size: 10, font: 'Odd', text: '' };
    const paper = paperOfPdf({
      ...blank,
      pages: [
        {
          ...blank.pages[0]!,
          runs: [{ ...run, undecodable: true }],
          lines: [{ y: 700, text: '' }],
        },
      ],
    });
    expect(paper.blankPages).toEqual([1]);
    expect(paper.lines).toEqual([]);
  });

  describe('text whose letters the file does not name', () => {
    /** The page with what `isLost` picks shown by signs that nothing says how to read. */
    const without = (
      pdf: PdfDocument,
      isLost: (text: string, index: number) => boolean,
      font?: string,
    ): PdfDocument => ({
      ...pdf,
      pages: pdf.pages.map((one) => ({
        ...one,
        runs: one.runs.map((run, index) =>
          isLost(run.text, index)
            ? { ...run, text: '', undecodable: true, font: font ?? run.font }
            : run,
        ),
      })),
    });

    it('keeps its place, so that no figure closes up to another', async () => {
      const set = [...'2,450,000'].map((text, at) => ({ text, ...(at === 0 ? { at: 300 } : {}) }));
      const drawn = await pieces({ text: 'Unfunded commitment' }, ...set);
      const paper = paperOfPdf(without(drawn, (text) => text === '4' || text === '5'));
      expect(texts(paper)).toEqual([['Unfunded commitment', '\uFFFD']]);
      expect(paper.lines[0]?.text).toBe('Unfunded commitment \uFFFD');
      expect(paper.lost).toEqual([1]);
    });

    it('is left out where it is a sign beside the words: a bullet, a tick, a raised mark', async () => {
      const drawn = await pieces(
        { text: 'l ' },
        { text: 'Contributions' },
        { text: 'b', size: 6, up: 4 },
        { text: '1,250,000', at: 300 },
        { text: 'n', at: 400 },
      );
      const isSign = (text: string): boolean => /^[bln] ?$/.test(text);
      const paper = paperOfPdf(without(drawn, isSign, 'Signs'));
      expect(texts(paper)).toEqual([['Contributions', '1,250,000']]);
      expect(paper).not.toHaveProperty('lost');
    });

    it('is no sign where it touches a figure or stands for several letters', async () => {
      const drawn = await pieces(
        { text: 'Amount due' },
        { text: 'A', at: 300 },
        { text: '1,250,000' },
        { text: 'your share', at: 400 },
      );
      const lost = paperOfPdf(without(drawn, (_text, at) => at === 1 || at === 3, 'Signs'));
      expect(texts(lost)).toEqual([['Amount due', '\uFFFD', '\uFFFD']]);
      expect(lost.lost).toEqual([1]);
    });
  });

  it('keeps two tables side by side in cells of their own', async () => {
    const paper = paperOfPdf(
      await pdfOf(
        page(
          (p) => {
            p.row('Commitment', '25,000,000', 'Net IRR', '14.2%');
          },
          { stops: [left(54), right(270), left(320), right(540)] },
        ),
      ),
    );
    expect(texts(paper)).toEqual([['Commitment', '25,000,000', 'Net IRR', '14.2%']]);
  });
});

describe('paperOfGrid', () => {
  it('sets a sheet out as lines of cells in columns, each as a person sees it', () => {
    const paper = paperOfGrid(
      gridOf('Statement', [
        ['Capital account statement', '', ''],
        [],
        ['', 'Quarter', 'To date'],
        ['Contributions', '#1234.5', '#20000'],
        ['Ownership', '', '%0.1250'],
        ['As of', '@2026-06-30', ''],
      ]),
    );
    expect(texts(paper)).toEqual([
      ['Capital account statement'],
      ['Quarter', 'To date'],
      ['Contributions', '1,234.5', '20,000'],
      ['Ownership', '12.50%'],
      ['As of', '2026-06-30'],
    ]);
    expect(paper.lines.map((l) => l.line)).toEqual([1, 3, 4, 5, 6]);
    expect(paper.lines[2]!.text).toBe('Contributions 1,234.5 20,000');
    expect(paper.lines[2]!.cells[2]!.left).toBe(paper.lines[3]!.cells[1]!.left);
    expect(paper.lines[2]!.cells.map(({ cell }) => cell)).toEqual(['A4', 'B4', 'C4']);
    expect(paper).toMatchObject({ pages: 1, blankPages: [], isSheet: true });
  });

  it('shows a value as its format does, and says what a format leaves out', () => {
    const paper = paperOfGrid(
      gridOf('Statement', [
        ['Closing balance', '#6435000|$k', '#6435000|€', '#6400000|m', '#-1250000'],
        ['Vintage', '#2019', '#2019.5', '#12019'],
        ['Period', '@2026-06-01|month', '@2026-06-30|month'],
      ]),
    );
    expect(texts(paper)).toEqual([
      ['Closing balance', '$ 6,435 thousand', '€ 6,435,000', '6.4 million', '-1,250,000'],
      ['Vintage', '2019', '2,019.5', '12,019'],
      ['Period', 'June 2026', '2026-06-30'],
    ]);
  });

  it('has a heading that is merged over columns stand over all of them, and a title over none', () => {
    const paper = paperOfGrid(
      gridOf('Statement', [
        ['Example Growth Partners III, L.P.', '<', '<', '<'],
        ['', 'Quarter to date', '<', 'Since inception'],
        ['Contributions', '#100', '#200', '#300'],
      ]),
    );
    const [title, headings, row] = paper.lines.map(({ cells }) => cells);
    expect(title![0]!.right).toBeLessThan(row![1]!.left);
    expect(headings![0]!.left).toBe(row![1]!.left);
    expect(headings![0]!.right).toBe(row![2]!.right);
    expect(headings![1]!.left).toBe(row![3]!.left);
  });

  it('takes the lines of a cell that is alone in its row apart, and joins them beside another', () => {
    const paper = paperOfGrid(
      gridOf('Statement', [
        ['Example Growth Partners III, L.P.\nCapital Account Statement'],
        ['Investor\nname', 'Sample Beach Co-Invest I, L.P.'],
      ]),
    );
    expect(texts(paper)).toEqual([
      ['Example Growth Partners III, L.P.'],
      ['Capital Account Statement'],
      ['Investor name', 'Sample Beach Co-Invest I, L.P.'],
    ]);
    expect(paper.lines.map(({ line }) => line)).toEqual([1, 1, 2]);
  });

  it('says an empty sheet holds nothing', () => {
    expect(paperOfGrid(gridOf('Empty', []))).toEqual({
      pages: 1,
      lines: [],
      blankPages: [1],
      isSheet: true,
    });
  });
});

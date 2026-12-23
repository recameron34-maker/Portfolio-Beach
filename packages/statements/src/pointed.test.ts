import { describe, expect, it } from 'vitest';
import type { BookPointed, BookSheetChoice } from '@pb/contracts';
import type { BookFileReading, BookLists, BookReadRow } from '@pb/validation';
import { readBookPaper } from './book.js';
import { paperOfPdf } from './paper.js';
import type { Paper } from './paper.js';
import { piecesOn } from './pieces.js';
import { NOTICES } from './test/notices.js';
import { left, page, pdfOf, right } from './test/papers.js';
import type { PaperPage } from './test/papers.js';
import { REPORTS } from './test/reports.js';
import { STATEMENTS } from './test/statements.js';

/*
 * A figure given to a field by pointing at it on the page (decision 0041, D41): it is read where it
 * stands, with the unit and the currency of its page, and its place is kept as its source.
 */

const LISTS: BookLists = new Map([
  [
    'notice_type',
    [
      { code: 'notice_type.capital_call', label: 'Capital call' },
      { code: 'notice_type.distribution', label: 'Distribution' },
    ],
  ],
]);
const NAME = 'Example Fund III Q2';

/** What a person presses: the words of one piece or several, the nth of them on its page. */
interface Press {
  field: string;
  words: string | readonly string[];
  on?: number;
  nth?: number;
}

function pointAt(paper: Paper, { field, words, on = 1, nth = 0 }: Press): BookPointed {
  const all = piecesOn(paper, on);
  const wanted = typeof words === 'string' ? [words] : words;
  const [first, ...more] = wanted;
  const starts = all.flatMap(({ text }, at) => (text === first ? [at] : []));
  const start = starts[nth];
  if (start === undefined) throw new Error(`no "${String(first)}" on page ${String(on)}`);
  let from = start;
  const at = [
    start,
    ...more.map(
      (text) => (from = all.findIndex((one, index) => index > from && one.text === text)),
    ),
  ];
  return {
    field,
    page: on,
    pieces: at.map((index) => {
      const piece = all[index];
      if (piece === undefined) throw new Error(`not all of "${wanted.join(' ')}"`);
      return { left: piece.left, up: piece.up, words: piece.text };
    }),
  };
}

async function read(
  pages: readonly PaperPage[],
  presses: readonly (Press | BookPointed)[],
  sheet: Partial<BookSheetChoice> = {},
): Promise<BookFileReading> {
  const paper = paperOfPdf(await pdfOf(...pages));
  const pointed = presses.map((press) => ('pieces' in press ? press : pointAt(paper, press)));
  const choices = { sheets: [{ sheet: NAME, use: true, ...sheet, pointed }] };
  return readBookPaper({
    fileName: `${NAME}.pdf`,
    paper,
    choices,
    lists: LISTS,
    bookCurrency: 'USD',
  });
}

const rowOf = ({ rows }: BookFileReading): BookReadRow => {
  const [row] = rows;
  if (row === undefined) throw new Error('no row');
  return row;
};
const said = (reading: BookFileReading): string[] =>
  [...reading.sheets, ...reading.rows]
    .flatMap(({ findings }) => findings)
    .filter(({ severity }) => severity !== 'note')
    .map(({ severity, message }) => `${severity}: ${message}`);
const columnsFor = ({ sheets }: BookFileReading, field: string): unknown[] =>
  sheets.flatMap(({ columns }) => columns).filter((column) => column.field === field);

describe('a figure a person points at', () => {
  /** A house with its own word for the closing balance, which the reader does not know. */
  const strange = (): PaperPage =>
    page((p) => {
      p.middle('Example Growth Partners III, L.P.');
      p.middle('Capital Account Statement');
      p.middle('For the quarter ended June 30, 2026');
      p.text('Investor: Sample Beach Co-Invest I, L.P.');
      p.skip(10);
      p.row('Beginning capital account balance', '$18,250,000');
      p.row('Capital contributions', '1,750,000');
      p.row('Your stake as we see it', '20,050,000');
      p.row('Total commitment', '$25,000,000');
    });

  it('goes to its field with its page, its words and its place', async () => {
    const without = await read([strange()], []);
    expect(rowOf(without).values.value).toBeUndefined();
    const reading = await read([strange()], [{ field: 'value', words: '20,050,000' }]);
    const row = rowOf(reading);
    expect(row.values.value).toBe('20050000.00');
    expect(row.cells.value).toBe('page 1');
    expect(row.words?.value).toBe('Your stake as we see it 20,050,000');
    expect(row.places?.value).toMatchObject({ up: 632, right: expect.closeTo(540, 0) as number });
    expect(row.pointed).toEqual(['value']);
    expect(said(reading)).toEqual([]);
  });

  it('is listed with its place, so that it can be taken back', async () => {
    const reading = await read([strange()], [{ field: 'value', words: '20,050,000' }]);
    expect(columnsFor(reading, 'value')).toMatchObject([
      {
        heading: 'Closing balance',
        samples: ['Your stake as we see it 20,050,000'],
        page: 1,
        scale: '1',
        pointed: true,
        place: { up: 632 },
      },
    ]);
  });

  it('takes the place of the one the reader had, which stays listed and left out', async () => {
    const own = await read(STATEMENTS.twoQuarters(), []);
    const before = columnsFor(own, 'value');
    expect(before).toHaveLength(1);
    const [figure] = STATEMENTS.oneColumn();
    if (figure === undefined) throw new Error('no page');
    const reading = await read([figure], [{ field: 'value', words: '$18,250,000' }]);
    expect(rowOf(reading).values).toMatchObject({ value: '18250000.00', opening: '18250000.00' });
    expect(columnsFor(reading, 'value')).toMatchObject([{ pointed: true }]);
    const left = reading.sheets[0]?.columns.find(
      ({ heading }) => heading === 'Ending capital balance',
    );
    expect(left).toMatchObject({ field: null, page: 1 });
    // What the person left out is not told as a figure the book has no place for.
    expect(
      rowOf(reading)
        .findings.map(({ message }) => message)
        .join(' '),
    ).not.toContain('ending capital balance');
  });

  it('is in the unit of its page and in the currency of the paper', async () => {
    const reading = await read(
      [
        page((p) => {
          p.middle('Sample Oak Buyout Fund IV, L.P.');
          p.middle('Capital Account Statement');
          p.middle('As of June 30, 2026');
          p.middle('(EUR in thousands)');
          p.text('Investor: Sample Beach Co-Invest I, L.P.');
          p.row('Beginning balance', '18,250');
          p.row('Your stake as we see it', '20,050');
        }),
      ],
      [{ field: 'value', words: '20,050' }],
    );
    expect(rowOf(reading).values).toMatchObject({ value: '20050000.00', currency: 'EUR' });
    expect(columnsFor(reading, 'value')).toMatchObject([{ scale: '1000' }]);
  });

  it('asks for its unit where the page does not say it', async () => {
    const pages = [
      page((p) => {
        p.middle('Capital Account Statement');
        p.middle('As of June 30, 2026');
        p.text('Investor: Sample Beach Co-Invest I, L.P.');
        p.row('Your stake as we see it', '20,050');
      }),
    ];
    const open = await read(pages, [{ field: 'value', words: '20,050' }]);
    expect(rowOf(open).values.value).toBeUndefined();
    expect(open.sheets[0]?.needs.map(({ field }) => field)).toContain('scale');
    const told = await read(pages, [{ field: 'value', words: '20,050' }], { scale: '1000' });
    expect(rowOf(told).values.value).toBe('20050000.00');
  });

  it('is whole in a sentence, whatever the tables of the paper are in', async () => {
    const reading = await read(
      [
        page((p) => {
          p.middle('Capital Account Statement');
          p.middle('As of June 30, 2026 (in thousands)');
          p.text('Investor: Sample Beach Co-Invest I, L.P.');
          p.row('Ending balance', '20,050');
          p.skip(20);
          p.text('We remind you that you may still be asked for $4,950,000 in the years to come,');
          p.text('as set out in the agreement of the partnership and in its later amendments.');
        }),
      ],
      [{ field: 'unfunded', words: '$4,950,000' }],
    );
    expect(rowOf(reading).values).toMatchObject({ unfunded: '4950000.00', value: '20050000.00' });
    expect(rowOf(reading).words?.unfunded).toBe(
      'We remind you that you may still be asked for $4,950,000',
    );
  });

  it('has the size of a payment and the sign of a value', async () => {
    const reading = await read(
      [
        page((p) => {
          p.middle('Capital Account Statement');
          p.middle('As of June 30, 2026');
          p.text('Investor: Sample Beach Co-Invest I, L.P.');
          p.row('Sent back to you', '(1,800,000.00)');
          p.row('What is left', '(125,000.00)');
        }),
      ],
      [
        { field: 'distributionsInPeriod', words: '(1,800,000.00)' },
        { field: 'value', words: '(125,000.00)' },
      ],
    );
    expect(rowOf(reading).values).toMatchObject({
      distributionsInPeriod: '1800000.00',
      value: '-125000.00',
    });
  });

  it('is a share or a multiple where the field is one, with its sign or without', async () => {
    const pages = [
      page(
        (p) => {
          p.middle('Capital Account Statement');
          p.middle('As of June 30, 2026');
          p.text('Investor: Sample Beach Co-Invest I, L.P.');
          p.row('Yearly gain, %', '12.5');
          p.row('Yearly gain', '12.5%');
          p.row('Times money', '1.35x');
          p.row('Times money, bare', '1.35');
        },
        { stops: [left(72), right(540)] },
      ),
    ];
    const one = await read(pages, [
      { field: 'statedIrr', words: '12.5' },
      { field: 'statedMultiple', words: '1.35x' },
    ]);
    expect(rowOf(one).values).toMatchObject({ statedIrr: '0.125', statedMultiple: '1.35' });
    const other = await read(pages, [
      { field: 'statedIrr', words: '12.5%' },
      { field: 'statedMultiple', words: '1.35' },
    ]);
    expect(rowOf(other).values).toMatchObject({ statedIrr: '0.125', statedMultiple: '1.35' });
  });

  it('is a day as the paper writes its days', async () => {
    const pages = (days: string): PaperPage[] => [
      page((p) => {
        p.middle('Capital Account Statement');
        p.text('Investor: Sample Beach Co-Invest I, L.P.');
        p.row('Ending balance', '20,050,000.00');
        p.text(days);
      }),
    ];
    const known = await read(pages('Drawn up on 04/06/2026 and signed on 25/06/2026'), [
      { field: 'asOf', words: '04/06/2026' },
    ]);
    expect(rowOf(known).values.asOf).toBe('2026-06-04');
    // Nothing on this one says which is the month.
    const open = await read(pages('Drawn up on 04/06/2026'), [
      { field: 'asOf', words: '04/06/2026' },
    ]);
    expect(said(open).join(' ')).toContain('The date can be read as Apr 6, 2026 or Jun 4, 2026.');
    expect(open.sheets[0]?.needs.map(({ field }) => field)).toContain('asPrinted');
  });

  it('takes the place of figures that hold the row, which are asked about no longer', async () => {
    const pages = NOTICES.twoAccounts();
    const own = await read(pages, []);
    expect(own.sheets[0]?.needs.map(({ field }) => field)).toContain('amount');
    const paper = paperOfPdf(await pdfOf(...pages));
    const amount = piecesOn(paper, 1).find(
      ({ kind, text }) => kind === 'amount' && text.includes(','),
    );
    if (amount === undefined) throw new Error('no amount');
    const reading = await read(pages, [{ field: 'amount', words: amount.text }]);
    expect(reading.sheets[0]?.needs.map(({ field }) => field)).not.toContain('amount');
    expect(rowOf(reading).values.amount).toMatch(/^\d+\.\d{2}$/);
  });
});

describe('words a person points at', () => {
  it('are the name behind its label', async () => {
    const reading = await read(
      [
        page((p) => {
          p.middle('Capital Account Statement');
          p.middle('As of June 30, 2026');
          p.text('Held for: Sample Beach Co-Invest I, L.P.');
          p.row('Ending balance', '20,050,000.00');
        }),
      ],
      [{ field: 'vehicle', words: 'Sample Beach Co-Invest I, L.P.' }],
    );
    expect(rowOf(reading).values.vehicle).toBe('Sample Beach Co-Invest I, L.P.');
    expect(rowOf(reading).words?.vehicle).toBe('Held for: Sample Beach Co-Invest I, L.P.');
  });

  it('are as many as were pressed, with what stands between them', async () => {
    const reading = await read(
      [
        page((p) => {
          p.middle('Capital Account Statement');
          p.middle('As of June 30, 2026');
          p.text('for sample beach, partners of 2019');
          p.row('Ending balance', '20,050,000.00');
        }),
      ],
      [{ field: 'vehicle', words: ['sample', 'beach', 'partners', 'of', '2019'] }],
    );
    expect(rowOf(reading).values.vehicle).toBe('sample beach, partners of 2019');
  });

  it('name a term as the lists have it', async () => {
    const reading = await read(
      [
        page((p) => {
          p.middle('Notice');
          p.text('This is a distribution, and not a call,');
          p.text('to Sample Beach Co-Invest I, L.P.');
          p.row('Amount due', '$1,000,000');
          p.row('Due date', 'July 15, 2026');
        }),
      ],
      [{ field: 'noticeType', words: 'distribution' }],
      { kind: 'notice' },
    );
    expect(rowOf(reading).values.noticeType).toBe('notice_type.distribution');
    expect(rowOf(reading).pointed).toEqual(['noticeType']);
  });
});

describe('what cannot be used of what a person pointed at', () => {
  const pages = (): PaperPage[] => STATEMENTS.oneColumn();

  it('is said, and the figure of the reader stands', async () => {
    const reading = await read(pages(), [{ field: 'value', words: 'Capital Account Statement' }]);
    expect(rowOf(reading).values.value).toBe('20050000.00');
    expect(rowOf(reading).pointed).toBeUndefined();
    expect(said(reading)).toEqual([
      'warning: What you pointed at for the closing balance was not used: "Capital Account Statement" is no amount.',
    ]);
  });

  it('is a place where the words no longer stand', async () => {
    const reading = await read(pages(), [
      { field: 'value', page: 1, pieces: [{ left: 100, up: 300, words: '1,234,567' }] },
    ]);
    expect(rowOf(reading).values.value).toBe('20050000.00');
    expect(said(reading)).toEqual([
      'warning: What you pointed at for the closing balance was not used: "1,234,567" does not stand there on page 1 any more. Point at it again.',
    ]);
  });

  it('is a page the file does not have, and a field the record does not have', async () => {
    const reading = await read(pages(), [
      { field: 'value', page: 9, pieces: [{ left: 100, up: 300, words: '1,234,567' }] },
      { field: 'nothing', page: 1, pieces: [{ left: 100, up: 300, words: '1,234,567' }] },
    ]);
    expect(rowOf(reading).values.value).toBe('20050000.00');
    expect(said(reading)).toHaveLength(1);
  });

  it('leaves what a person typed where both are given', async () => {
    const reading = await read(pages(), [{ field: 'value', words: '$18,250,000' }], {
      fixed: { value: '20,000,000' },
    });
    expect(rowOf(reading).values.value).toBe('20000000.00');
    expect(rowOf(reading).pointed).toBeUndefined();
  });
});

describe('the places of what the reader found itself', () => {
  it('are given beside the page and the words', async () => {
    const row = rowOf(await read(STATEMENTS.oneColumn(), []));
    expect(row.places?.value).toMatchObject({ right: expect.closeTo(540, 0) as number });
    expect(row.places?.vehicle?.left).toBeGreaterThan(110);
    expect(row.pointed).toBeUndefined();
  });

  it('are given for the companies of a fund', async () => {
    const { rows } = await read(REPORTS.fund(), []);
    expect(rows.length).toBeGreaterThan(1);
    const places = rows.map(({ places: one }) => one?.company?.up);
    expect(new Set(places).size).toBe(rows.length);
  });
});

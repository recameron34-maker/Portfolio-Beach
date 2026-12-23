import { describe, expect, it } from 'vitest';
import type { BookPointed, BookSheetChoice } from '@pb/contracts';
import type { BookFileReading, BookLists, BookReadRow } from '@pb/validation';
import { doubted, undoubted } from './answers.js';
import { readBookPaper } from './book.js';
import { paperOfPdf } from './paper.js';
import type { Paper } from './paper.js';
import { piecesOn } from './pieces.js';
import { gap } from './reading.js';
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
  const pointed = presses.map((press) => ('words' in press ? pointAt(paper, press) : press));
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

describe('what the paper adds up to, once a person has pointed at a figure of it', () => {
  /** The closing balance the reader finds is not what the lines come to; the right one stands below. */
  const twoClosings = (): PaperPage[] => [
    page((p) => {
      p.middle('Example Growth Partners III, L.P.');
      p.middle('Capital Account Statement');
      p.middle('For the quarter ended June 30, 2026');
      p.text('Investor: Sample Beach Co-Invest I, L.P.');
      p.skip(10);
      p.row('Beginning balance', '$18,250,000');
      p.row('Contributions', '1,750,000');
      p.row('Net gain', '50,000');
      p.row('Ending balance', '19,900,000');
      p.skip(10);
      p.row('What the account stands at after the correction', '20,050,000');
    }),
  ];

  it('is not held against the others any more', async () => {
    const own = await read(twoClosings(), []);
    expect(own.sheets[0]?.needs.map(({ field }) => field)).toEqual(['asPrinted']);
    expect(said(own).join(' ')).toContain('do not add up');
    const reading = await read(twoClosings(), [{ field: 'value', words: '20,050,000' }]);
    expect(reading.sheets[0]?.needs).toEqual([]);
    expect(said(reading)).toEqual([]);
    expect(rowOf(reading).values).toMatchObject({
      opening: '18250000.00',
      contributionsInPeriod: '1750000.00',
      gainInPeriod: '50000.00',
      value: '20050000.00',
    });
  });

  it('is still said where the figure is the one the reader had', async () => {
    const reading = await read(twoClosings(), [{ field: 'value', words: '19,900,000' }]);
    expect(reading.sheets[0]?.needs.map(({ field }) => field)).toEqual(['asPrinted']);
    expect(said(reading).join(' ')).toContain('do not add up');
  });

  it('takes one reason to look from a figure and leaves it the others', () => {
    const [sum, other] = ['The lines do not add up.', 'The paper also has "18,240,000".'];
    const figure = { ...gap(), value: '18250000', sure: true, why: null };
    const both = doubted(doubted(figure, sum), other);
    expect(undoubted(both, [sum])).toMatchObject({ sure: false, why: other });
    expect(undoubted(both, [sum, other])).toMatchObject({ sure: true, why: null });
    expect(undoubted(both, ['Another.'])).toBe(both);
    expect(undoubted(gap(sum), [sum])).toMatchObject({ value: null, why: sum });
  });
});

describe('words a person points at', () => {
  it('are the currency of the paper', async () => {
    const pages = [
      page((p) => {
        p.middle('Capital Account Statement');
        p.middle('As of June 30, 2026');
        p.text('Investor: Sample Beach Co-Invest I, L.P.');
        p.text('Kept in GBP');
        p.row('Ending balance', '20,050,000.00');
      }),
    ];
    const reading = await read(pages, [{ field: 'currency', words: 'GBP' }]);
    const row = rowOf(reading);
    expect(row.values.currency).toBe('GBP');
    expect(row.pointed).toEqual(['currency']);
    expect(row.cells.currency).toBe('page 1');
    expect(reading.sheets[0]?.fixed).toEqual([]);
    expect(said(reading)).toEqual([]);
  });

  it('are the note of a notice, before what its money is for', async () => {
    const pages = [
      page((p) => {
        p.middle('Example Growth Partners III, L.P.');
        p.middle('Capital Call Notice');
        p.text('To: Sample Beach Co-Invest I, L.P.');
        p.text('For the purchase of Trial Cedar Holdings');
        p.row('Due date', 'July 15, 2026');
        p.row('Investments', '$1,000,000');
        p.row('Management fees', '50,000');
        p.row('Total amount due', '$1,050,000');
      }),
    ];
    const reading = await read(pages, [
      { field: 'note', words: ['For', 'the', 'purchase', 'of', 'Trial Cedar Holdings'] },
    ]);
    expect(rowOf(reading).values.note).toMatch(
      /^For the purchase of Trial Cedar Holdings\. For investments/,
    );
    expect(rowOf(reading).pointed).toEqual(['note']);
  });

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

describe('a figure a person types from the page in sight', () => {
  /** A statement that was printed and scanned: its page holds no words at all. */
  const scan = (): PaperPage[] => [page(() => undefined)];
  const onPage = (field: string, typed: string, on = 1): BookPointed => ({
    field,
    page: on,
    typed,
  });

  it('is in its field with the page it was typed from, and no words or place there', async () => {
    const reading = await read(
      scan(),
      [
        onPage('fund', 'Example Growth Partners III, L.P.'),
        onPage('vehicle', 'Sample Beach Co-Invest I'),
        onPage('asOf', '30 Jun 2026'),
        onPage('value', '20,050,000'),
      ],
      { kind: 'statement' },
    );
    const row = rowOf(reading);
    expect(row.values).toMatchObject({
      fund: 'Example Growth Partners III, L.P.',
      vehicle: 'Sample Beach Co-Invest I',
      asOf: '2026-06-30',
      value: '20050000.00',
    });
    expect(row.cells).toMatchObject({ asOf: 'page 1', value: 'page 1' });
    expect(row.words).toEqual({});
    expect(row.places).toEqual({});
    expect(row.pointed).toEqual(['fund', 'vehicle', 'asOf', 'value']);
    expect(reading.sheets[0]?.needs).toEqual([]);
    expect(columnsFor(reading, 'value')).toMatchObject([
      { heading: 'Closing balance', page: 1, samples: [], pointed: true, scale: '1' },
    ]);
  });

  it('settles what a scanned notice is, which nothing on it says', async () => {
    const asked = await read(scan(), [], { kind: 'notice' });
    expect(asked.sheets[0]).toMatchObject({
      use: true,
      kind: 'notice',
      confidence: 'sure',
      findings: [{ code: 'only_pictures', severity: 'warning' }],
    });
    expect(asked.sheets[0]?.needs.map(({ field }) => field)).toEqual([
      'noticeType',
      'vehicle',
      'issueDate',
      'dueDate',
      'amount',
      'fund',
    ]);
    const told = await read(
      scan(),
      [onPage('noticeType', 'Distribution'), onPage('amount', '1,250,000')],
      { kind: 'notice' },
    );
    expect(rowOf(told).values).toMatchObject({
      noticeType: 'notice_type.distribution',
      amount: '1250000.00',
    });
    expect(told.sheets[0]?.needs.map(({ field }) => field)).not.toContain('noticeType');
  });

  it('is in full, whatever the tables of the paper are in', async () => {
    const pages = [
      page((p) => {
        p.middle('Capital Account Statement');
        p.middle('As of June 30, 2026 (in thousands)');
        p.text('Investor: Sample Beach Co-Invest I, L.P.');
        p.row('Ending balance', '20,050');
      }),
    ];
    const reading = await read(pages, [onPage('unfunded', '4,950,000')]);
    expect(rowOf(reading).values).toMatchObject({ unfunded: '4950000.00', value: '20050000.00' });
  });

  it('is said when it cannot be read, or its page is not in the file', async () => {
    const reading = await read(STATEMENTS.oneColumn(), [
      onPage('value', 'about twenty'),
      onPage('committed', '25,000,000', 9),
    ]);
    expect(rowOf(reading).values.value).toBe('20050000.00');
    expect(said(reading)).toEqual([
      expect.stringContaining('What you typed for the closing balance was not used: '),
      'warning: What you typed for the commitment was not used: The file has no page 9.',
    ]);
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

  it('is a field that no page gives: each company of a list has its own row', async () => {
    const reading = await read(REPORTS.fund(), [
      { field: 'company', page: 1, typed: 'Trial Cedar Holdings' },
    ]);
    expect(reading.sheets[0]?.findings.map(({ message }) => message)).toContain(
      'What you typed for the company was not used: It is not given from a page.',
    );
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

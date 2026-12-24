import { describe, expect, it } from 'vitest';
import type { BookSheetChoice } from '@pb/contracts';
import type { BookFileReading } from '@pb/validation';
import { readBookPaper } from './book.js';
import type { OwnName } from './by-account.js';
import { paperOfPdf } from './paper.js';
import { left, page, pdfOf, right } from './test/papers.js';
import type { Page } from './test/papers.js';

/*
 * A paper that gives several accounts, in the book (decision 0041, D41): one sheet and one row for
 * each account of ours, so that each is approved by itself, and every other account of the list
 * named and left out until a person says that it is ours.
 */

const NAME = 'Example Growth call 7';
const ONE = 'Sample Beach Co-Invest I, L.P.';
const TWO = 'Sample Beach Co-Invest II, L.P.';
const OTHER = 'Trial Pension Trust';
const ours = (name: string): OwnName => ({ as: 'ours', name });
type Known = Readonly<Record<string, OwnName>>;
const OURS: Known = { [ONE]: ours(ONE), [TWO]: ours(TWO) };

const read = async (
  draw: (p: Page) => void,
  { known = OURS, sheets = [] }: { known?: Known; sheets?: BookSheetChoice[] } = {},
): Promise<BookFileReading> =>
  readBookPaper({
    fileName: `${NAME}.pdf`,
    paper: paperOfPdf(await pdfOf(page(draw))),
    choices: { sheets },
    lists: new Map([
      [
        'notice_type',
        [
          { code: 'notice_type.capital_call', label: 'Capital call' },
          { code: 'notice_type.distribution', label: 'Distribution' },
        ],
      ],
    ]),
    bookCurrency: 'USD',
    whose: (name) => known[name] ?? null,
  });

/** A call with a line for every partner, among them the ones given. */
const list =
  (...rows: [name: string, commitment: string, amount: string][]) =>
  (p: Page): void => {
    p.text('Example Growth Partners III, L.P.', { size: 13, leading: 18 });
    p.text('Capital Call Notice No. 7');
    p.text('Notice date: September 1, 2026');
    p.text('Due date: September 15, 2026', { leading: 24 });
    p.stops([left(40), right(330), right(500)]);
    p.row('Limited partner', 'Commitment', 'Amount due');
    for (const row of rows) p.row(...row);
  };
const ALL: [string, string, string][] = [
  [OTHER, '$50,000,000', '$1,000,000'],
  [ONE, '25,000,000', '500,000'],
  [TWO, '15,000,000', '300,000'],
  ['Total', '$90,000,000', '$1,800,000'],
];
const sheet = (account: string): string => `${NAME}, ${account}`;
const uses = ({ sheets }: BookFileReading): string[] =>
  sheets.map(
    ({ name, use }) => `${use ? 'read' : 'left'} ${name.slice(NAME.length + 2) || 'as one'}`,
  );
const said = (reading: BookFileReading): string[] =>
  reading.findings.map(({ severity, message }) => `${severity}: ${message}`);

describe('a notice that lists every partner', () => {
  it('is one row for each of ours, and the others are named and left out', async () => {
    const reading = await read(list(...ALL));
    expect(uses(reading)).toEqual(['left as one', `left ${OTHER}`, `read ${ONE}`, `read ${TWO}`]);
    expect(
      reading.rows.map(({ sheet: from, row, kind, values, cells }) => [
        from,
        row,
        kind,
        values.vehicle,
        values.amount,
        cells.amount,
      ]),
    ).toEqual([
      [sheet(ONE), 1, 'notice', ONE, '500000.00', 'page 1'],
      [sheet(TWO), 1, 'notice', TWO, '300000.00', 'page 1'],
    ]);
    expect(
      reading.rows.every(({ findings }) => findings.every(({ severity }) => severity === 'note')),
    ).toBe(true);
    expect(said(reading)).toEqual([
      `note: The paper gives 3 accounts figures of their own. The 3 accounts add to 1,800,000, as the total says. Each of yours is read by itself: ${ONE} and ${TWO} The other is left out.`,
    ]);
    const other = reading.sheets[1];
    expect(other).toMatchObject({
      account: { of: NAME, name: OTHER, page: 1, amount: '1000000', currency: 'USD', known: null },
      findings: [
        {
          code: 'other_account',
          severity: 'note',
          message: `${OTHER} is no vehicle and no client of yours by the names on record. Read it here if it is one.`,
        },
      ],
    });
    expect(reading.sheets[0]?.account).toBeUndefined();
  });

  it('says what they add to when an account is called "Client", as a line of the investor would be', async () => {
    const client = 'Client Gamma Separate Account';
    const reading = await read(
      list(
        [OTHER, '$50,000,000', '$1,000,000'],
        [client, '25,000,000', '500,000'],
        ['Total', '$75,000,000', '$1,500,000'],
      ),
      { known: { [client]: ours(client) } },
    );
    expect(uses(reading)).toEqual(['left as one', `left ${OTHER}`, `read ${client}`]);
    expect(said(reading)).toEqual([
      `note: The paper gives 2 accounts figures of their own. The 2 accounts add to 1,500,000, as the total says. Each of yours is read by itself: ${client}. The other is left out.`,
    ]);
  });

  it('reads another when a person says that it is theirs, and leaves one of ours out', async () => {
    const reading = await read(list(...ALL), {
      sheets: [
        { sheet: sheet(OTHER), use: true },
        { sheet: sheet(TWO), use: false },
      ],
    });
    expect(uses(reading)).toEqual(['left as one', `read ${OTHER}`, `read ${ONE}`, `left ${TWO}`]);
    expect(reading.rows.map(({ values }) => values.amount)).toEqual(['1000000.00', '500000.00']);
    expect(reading.sheets[3]?.findings).toMatchObject([{ message: 'You left it out.' }]);
  });

  it('says so when every account of ours was left out', async () => {
    const out = [ONE, TWO].map((name) => ({ sheet: sheet(name), use: false }));
    const reading = await read(list(...ALL), { sheets: out });
    expect(reading.rows).toEqual([]);
    expect(said(reading)[0]).toMatch(/^note: .* You left yours out\.$/);
  });

  it('reads a name that is close to one of ours, for a person to say whether it is', async () => {
    const reading = await read(list(...ALL), {
      known: { [ONE]: { as: 'near', name: 'Sample Beach Co-Invest' } },
    });
    expect(uses(reading)).toEqual(['left as one', `left ${OTHER}`, `read ${ONE}`, `left ${TWO}`]);
    expect(reading.sheets[2]?.account?.known).toEqual({
      as: 'near',
      name: 'Sample Beach Co-Invest',
    });
  });

  it('asks which are ours when none is known, and adds nothing until then', async () => {
    const reading = await read(list(...ALL), { known: {} });
    expect(uses(reading)).toEqual(['left as one', `left ${OTHER}`, `left ${ONE}`, `left ${TWO}`]);
    expect(reading.rows).toEqual([]);
    expect(said(reading)).toEqual([
      'error: The paper gives 3 accounts figures of their own. The 3 accounts add to 1,800,000, as the total says. None goes by the name of a vehicle or a client of yours on record. Choose the ones that are yours.',
    ]);
  });

  it('is read as one paper when a person says so, and no account of it besides', async () => {
    const one = { sheet: NAME, use: true };
    const reading = await read(list(...ALL), { sheets: [one] });
    expect(uses(reading)).toEqual(['read as one', `left ${OTHER}`, `left ${ONE}`, `left ${TWO}`]);
    expect(reading.sheets[0]?.needs.map(({ field }) => field)).toEqual(['vehicle', 'amount']);
    expect(reading.sheets[2]?.findings).toMatchObject([
      { message: `The paper is read as one, so ${ONE} is not read by itself.` },
    ]);
    expect(said(reading)[0]).toMatch(/It is read as one paper, as you said\.$/);
    // Said of one account as well, that one is read too: a person said both.
    const both = await read(list(...ALL), { sheets: [one, { sheet: sheet(TWO), use: true }] });
    expect(uses(both)).toEqual(['read as one', `left ${OTHER}`, `left ${ONE}`, `read ${TWO}`]);
  });

  it('says that the lines do not come to the total', async () => {
    const [first] = said(
      await read(list(...ALL.slice(0, 3), ['Total', '$90,000,000', '$1,900,000'])),
    );
    expect(first).toMatch(
      /^warning: .* add to 1,800,000, and the total says 1,900,000: 100,000 apart\./,
    );
  });
});

describe('what is said of the paper as one', () => {
  it('holds for each account, and what is said of one holds for that one', async () => {
    const reading = await read(list(...ALL), {
      sheets: [
        { sheet: NAME, use: false, fixed: { noticeType: 'Distribution', vehicle: 'Nobody' } },
        { sheet: sheet(TWO), use: true, scale: '1000', fixed: { dueDate: '2026-09-20' } },
      ],
    });
    expect(
      reading.rows.map(({ values }) => [
        values.noticeType,
        values.vehicle,
        values.amount,
        values.dueDate,
      ]),
    ).toEqual([
      ['notice_type.distribution', ONE, '500000.00', '2026-09-15'],
      ['notice_type.distribution', TWO, '300000000.00', '2026-09-20'],
    ]);
  });
});

describe('a paper that names the one it is for', () => {
  const forOne = (p: Page): void => {
    p.text('Example Growth Partners III, L.P.', { size: 13, leading: 18 });
    p.text('Capital Call Notice No. 7');
    p.text(`Investor: ${ONE}`);
    p.text('Due date: September 15, 2026', { leading: 24 });
    p.stops([left(40), right(330), right(500)]);
    p.row('Limited partner', 'Commitment', 'Amount due');
    for (const row of ALL) p.row(...row);
  };

  it('is read for that one, and offers the others of ours', async () => {
    const reading = await read(forOne);
    expect(uses(reading)).toEqual(['read as one', `left ${OTHER}`, `left ${TWO}`]);
    expect(reading.rows.map(({ values }) => [values.vehicle, values.amount])).toEqual([
      [ONE, '500000.00'],
    ]);
    expect(reading.sheets[2]?.findings).toMatchObject([
      {
        message: `The paper is for ${ONE}, and lists ${TWO} as well. Read it here only if it gets no paper of its own.`,
      },
    ]);
  });
});

describe('names that begin alike', () => {
  it('are read only where the whole name is ours', async () => {
    const reading = await read(
      list(
        ['Sample Beach Co-Invest, L.P.', '$10,000,000', '$200,000'],
        [ONE, '25,000,000', '500,000'],
        ['Sample Beach Co-Invest III, L.P.', '5,000,000', '100,000'],
      ),
      { known: { [ONE]: ours(ONE) } },
    );
    expect(reading.rows.map(({ values }) => [values.vehicle, values.amount])).toEqual([
      [ONE, '500000.00'],
    ]);
  });

  it('are not taken for ours when the paper lists ours by its own name', async () => {
    const short = 'Sample Beach Co-Invest, L.P.';
    const reading = await read(
      list([short, '$10,000,000', '$200,000'], [ONE, '25,000,000', '500,000']),
      { known: { [ONE]: ours(ONE), [short]: { as: 'near', name: ONE } } },
    );
    expect(uses(reading)).toEqual(['left as one', `left ${short}`, `read ${ONE}`]);
    expect(reading.sheets[1]?.findings).toMatchObject([
      {
        message: `${short} is close to ${ONE}, which the paper lists by its own name. Read it here if it is an account of yours too.`,
      },
    ]);
  });

  it('keep a sheet each when the name of the file is long', async () => {
    const reading = readBookPaper({
      fileName: `${'A call of a fund with a long name '.repeat(6)}.pdf`,
      paper: paperOfPdf(await pdfOf(page(list(...ALL)))),
      lists: new Map(),
      bookCurrency: 'USD',
      whose: ours,
    });
    const names = reading.sheets.map(({ name }) => name);
    expect(new Set(names).size).toBe(4);
    expect(names.every((name) => name.length <= 200)).toBe(true);
  });
});

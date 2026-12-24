import { describe, expect, it } from 'vitest';
import type { BookKind, BookPointed, BookSheetChoice } from '@pb/contracts';
import type { BookLists, BookReadRow } from '@pb/validation';
import { readBookPaper } from './book.js';
import type { BookPaperInput, PaperOf } from './book.js';
import type { PaperKind } from './figures.js';
import { paperOfPdf } from './paper.js';
import type { Paper } from './paper.js';
import { piecesOn } from './pieces.js';
import { labelToRemember, tryLabel } from './remember.js';
import type { ApprovedRow } from './remember.js';
import { fieldsRemembered, wordsFor } from './remembered.js';
import type { RememberedLabel } from './remembered.js';
import { OWN_WORDS } from './test/own-words.js';
import type { OwnWords } from './test/own-words.js';
import { left, page, pdfOf, right } from './test/papers.js';
import type { Page, PaperPage } from './test/papers.js';

/*
 * What a person gave by hand is read by its label next time (decision 0041, D41): the label is
 * found beside the figure and tried on its own paper, it is tried on the older papers of the
 * manager, and where it stands on the next one it is read as the words the lists have.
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
const NAME = 'Example paper';
type More = Partial<Pick<BookPaperInput, 'choices' | 'remembered' | 'whose'>>;

const inputOf = async (pages: PaperPage[], more: More = {}): Promise<BookPaperInput> => ({
  fileName: `${NAME}.pdf`,
  paper: paperOfPdf(await pdfOf(...pages)),
  lists: LISTS,
  bookCurrency: 'USD',
  ...more,
});
const onePage = (draw: (p: Page) => void): PaperPage[] => [page(draw)];

/** What a person presses for a field: the first piece on the paper with these words. */
function press(paper: Paper, field: string, words: string): BookPointed {
  for (let on = 1; on <= paper.pages; on += 1) {
    const piece = piecesOn(paper, on).find(({ text }) => text === words);
    if (piece !== undefined)
      return { field, page: on, pieces: [{ left: piece.left, up: piece.up, words }] };
  }
  throw new Error(`no "${words}" on the paper`);
}

/** The rows of a paper as a person approved them, with what they said of it. */
const approve = (input: BookPaperInput, ...sheets: BookSheetChoice[]): ApprovedRow[] =>
  readBookPaper({ ...input, choices: { sheets } }).rows.map(approvedRow);
const approvedRow = ({
  sheet,
  row,
  kind,
  values,
  cells,
  places = {},
}: BookReadRow): ApprovedRow => ({
  ...{ sheet, row, kind, cells, places },
  values: Object.fromEntries(
    Object.entries(values).flatMap(([key, value]) => (value === null ? [] : [[key, value]])),
  ),
});
function theOne<T>(all: readonly T[]): T {
  const [one, ...others] = all;
  if (one === undefined || others.length > 0) throw new Error(`${String(all.length)} of them`);
  return one;
}

const HOUSES = Object.entries(OWN_WORDS);
const kindOf = (kind: BookKind): PaperKind =>
  kind === 'quarter' ? 'company_report' : kind === 'notice' ? 'capital_call' : 'capital_account';

/** The first paper of a house as it was approved, with what was pointed at. */
async function pointedAt({ field, pointed, pages }: OwnWords): Promise<{
  input: BookPaperInput;
  row: ApprovedRow;
}> {
  const input = await inputOf(pages(0));
  const pressed = [press(input.paper, field, pointed)];
  return { input, row: theOne(approve(input, { sheet: NAME, use: true, pointed: pressed })) };
}

describe('the label of something pointed at', () => {
  it.each(HOUSES)('is found and tried on its own paper: %s', async (_, house) => {
    const { input, row } = await pointedAt(house);
    const label = { paperKind: kindOf(row.kind), label: house.label, readsAs: house.readsAs };
    expect(labelToRemember(input, row, house.field)).toEqual(label);
    expect(tryLabel(input, [row], label)).toEqual({ as: 'right' });
  });

  it.each(HOUSES)('reads the next paper of the manager: %s', async (_, house) => {
    const { field, label, readsAs, reads, next } = house;
    const { row } = await pointedAt(house);
    const later = await inputOf(house.pages(1));
    const alone = theOne(readBookPaper(later).rows);
    const paper = readBookPaper({
      ...later,
      remembered: () => [{ paperKind: kindOf(row.kind), label, readsAs }],
    });
    const read = theOne(paper.rows);
    // A name that stands alone at the head was read before, and asked about.
    if (field === 'vehicle')
      expect(alone.findings.map(({ field: of, severity }) => [of, severity])).toContainEqual([
        'vehicle',
        'warning',
      ]);
    else expect(alone.values[field]).toBeUndefined();
    expect(read.values).toMatchObject({ ...alone.values, [field]: reads });
    expect(read.cells[field]).toBe('page 1');
    expect(read.findings.filter((one) => one.field === field)).toEqual([]);
    expect(read.words?.[field]).toContain(next);
    expect(read.byHand).toBeUndefined();
    expect(theOne(paper.sheets).findings).toContainEqual({
      ...{ code: 'paper_note', severity: 'note', field: null, cell: null },
      message: `"${label}" is read as "${readsAs}" here, as it was remembered for papers of this manager.`,
    });
  });

  it.each(HOUSES.filter(([, { field }]) => field !== 'vehicle'))(
    'is found for what was typed, where that stands on the paper: %s',
    async (_, { field, label, readsAs, pages, reads, pointed }) => {
      const input = await inputOf(pages(0));
      const typed = field === 'dueDate' ? '2026-07-15' : pointed.replace('41.2', '41,200,000');
      const onPage = { sheet: NAME, use: true, pointed: [{ field, page: 1, typed }] };
      const inForm = { sheet: NAME, use: true, fixed: { [field]: typed } };
      expect(reads).not.toBe('');
      for (const choice of [onPage, inForm]) {
        const row = theOne(approve(input, choice));
        expect(row.places[field]).toBeUndefined();
        expect(labelToRemember(input, row, field)).toMatchObject({ label, readsAs });
      }
    },
  );
});

describe('what cannot be remembered', () => {
  const statement = (rows: [string, string][]) =>
    onePage((p) => {
      p.text('Example Growth Partners III, L.P.', { size: 14, leading: 18 });
      p.text('Capital Account Statement', { size: 12, leading: 16 });
      p.text('As of June 30, 2026', { leading: 24 });
      p.text('Investor: Sample Beach Co-Invest I, L.P.', { leading: 24 });
      for (const row of rows) p.row(...row);
    });
  const why = async (
    rows: [string, string][],
    field: string,
    words: string,
  ): Promise<string | null> => {
    const input = await inputOf(statement(rows));
    const choice = { sheet: NAME, use: true, pointed: [press(input.paper, field, words)] };
    const found = labelToRemember(input, theOne(approve(input, choice)), field);
    return found === null ? null : 'why' in found ? found.why : `remembered: ${found.label}`;
  };

  it('is nothing where the reader finds it by itself', async () => {
    const rows: [string, string][] = [['Ending capital balance', '$20,050,000']];
    expect(await why(rows, 'value', '$20,050,000')).toBeNull();
  });

  it('is a figure that no words stand beside', async () => {
    const rows: [string, string][] = [
      ['Ending capital balance', '$20,050,000'],
      ['', '5,500,000'],
    ];
    expect(await why(rows, 'unfunded', '5,500,000')).toMatch(
      /^No words stand in its row|does not tell it from the other figures/,
    );
  });

  it('is a figure that shares its words with another', async () => {
    const rows: [string, string][] = [
      ['Ending capital balance', '$20,050,000'],
      ['Position with us', '19,500,000'],
      ['Position with us', '4,300,000'],
    ];
    expect(await why(rows, 'distributions', '4,300,000')).toBe(
      'What stands beside it, "Position with us", does not tell it from the other figures of the paper. It has to be given by hand again.',
    );
  });

  it('is what does not stand on the paper as it was typed', async () => {
    const input = await inputOf(statement([['Ending capital balance', '$20,050,000']]));
    const row = theOne(
      approve(input, { sheet: NAME, use: true, fixed: { unfunded: '5,500,000' } }),
    );
    expect(labelToRemember(input, row, 'unfunded')).toEqual({
      why: 'It does not stand on the paper as it was typed, so no words there say what it is.',
    });
  });

  it('is what no list has words for', async () => {
    const input = await inputOf(statement([['Remarks', 'Wire details follow by letter']]));
    const pressed = [press(input.paper, 'note', 'letter')];
    const row = theOne(approve(input, { sheet: NAME, use: true, pointed: pressed }));
    expect(labelToRemember(input, row, 'note')).toEqual({
      why: 'No label is remembered for the note.',
    });
  });

  it('is what the paper is not read as any more', async () => {
    const input = await inputOf(statement([['Ending capital balance', '$20,050,000']]));
    const row = theOne(approve(input, { sheet: NAME, use: true }));
    const other = await inputOf(onePage((p) => p.text('A page with nothing of ours on it')));
    expect(labelToRemember(other, { ...row, sheet: 'Another file' }, 'value')).toEqual({
      why: 'The paper is not read as the row that was approved any more.',
    });
  });
});

describe('what a person had said of the whole paper', () => {
  it('is its unit, where the paper does not print one', async () => {
    const input = await inputOf(
      onePage((p) => {
        p.text('Example Growth Partners III, L.P.', { size: 14, leading: 18 });
        p.text('Capital Account Statement', { size: 12, leading: 16 });
        p.text('As of June 30, 2026', { leading: 24 });
        p.text('Investor: Sample Beach Co-Invest I, L.P.', { leading: 24 });
        p.row('Beginning capital balance', '18,250');
        p.row('Position with us', '20,050');
      }),
    );
    const pointed = [press(input.paper, 'value', '20,050')];
    const row = theOne(approve(input, { sheet: NAME, use: true, scale: '1000', pointed }));
    expect(row.values).toMatchObject({ value: '20050000.00', opening: '18250000.00' });
    const label = { paperKind: 'capital_account', label: 'Position with us' } as const;
    const found = labelToRemember(input, { ...row, scale: '1000' }, 'value');
    expect(found).toMatchObject(label);
    if (found === null || 'why' in found) throw new Error('no label');
    expect(tryLabel(input, [{ ...row, scale: '1000' }], found)).toEqual({ as: 'right' });
    // Without it the paper gives a thousandth of what was approved, and no label can help that.
    expect(labelToRemember(input, row, 'value')).toHaveProperty('why');
  });

  it('is whether it is a call or a distribution, where the paper does not say', async () => {
    const input = await inputOf(
      onePage((p) => {
        p.text('Example Growth Partners III, L.P.', { size: 14, leading: 18 });
        p.text('Notice to the partners', { size: 12, leading: 16 });
        p.text('Investor: Sample Beach Co-Invest I, L.P.', { leading: 24 });
        p.row('Notice date', 'June 2, 2026');
        p.row('Money leaves us on', 'June 16, 2026');
        p.row('Distribution amount', '$1,250,000');
      }),
    );
    const said: BookSheetChoice = {
      ...{ sheet: NAME, use: true, kind: 'notice' },
      fixed: { noticeType: 'Distribution' },
    };
    const unread = theOne(approve(input, said));
    expect(unread.values).toMatchObject({
      noticeType: 'notice_type.distribution',
      amount: '1250000.00',
    });
    expect(unread.values).not.toHaveProperty('dueDate');
    const pointed = [press(input.paper, 'dueDate', 'June 16, 2026')];
    const row = theOne(approve(input, { ...said, pointed }));
    expect(labelToRemember(input, row, 'dueDate')).toMatchObject({
      paperKind: 'distribution',
      label: 'Money leaves us on',
    });
  });
});

describe('a label tried on an older paper', () => {
  /** A year before, the same words stood over what came back to us. */
  const older = (rows: [string, string][]) =>
    onePage((p) => {
      p.text('EXAMPLE CEDAR BUYOUT II, L.P.', { size: 13, leading: 18 });
      p.text('Statement of Partner\u2019s Capital', { size: 11, leading: 16 });
      p.text('As of June 30, 2025', { leading: 16 });
      p.text('Limited Partner: Sample Beach Co-Invest I, L.P.', { leading: 24 });
      for (const row of rows) p.row(...row);
      p.row('Net asset value, end of period', '17,000,000');
    });
  const label: RememberedLabel = {
    paperKind: 'capital_account',
    label: 'Money sent in',
    readsAs: 'Contributions to date',
  };

  it('is wrong where a person had approved another figure', async () => {
    const input = await inputOf(
      older([
        ['Money sent in', '2,250,000'],
        ['Drawn from you to date, less what came back', '14,750,000'],
      ]),
    );
    const pressed = [press(input.paper, 'paidIn', '14,750,000')];
    const row = theOne(approve(input, { sheet: NAME, use: true, pointed: pressed }));
    const tried = tryLabel(input, [row], label);
    expect(tried).toEqual({
      ...{ as: 'wrong', field: 'paidIn', page: 1 },
      ...{ approved: '14750000.00', read: '2250000.00' },
    });
  });

  it('is wrong where the figure was typed and another is read', async () => {
    const input = await inputOf(older([['Money sent in', '2,250,000']]));
    const row = theOne(approve(input, { sheet: NAME, use: true, fixed: { paidIn: '14,750,000' } }));
    expect(tryLabel(input, [row], label)).toMatchObject({ as: 'wrong', approved: '14750000.00' });
  });

  it('is wrong where a figure that was read is lost', async () => {
    const input = await inputOf(older([['Contributions to date', '14,750,000']]));
    const [row] = approve(input, { sheet: NAME, use: true });
    const lost = { ...label, label: 'Contributions to date', readsAs: 'Fees and expenses to date' };
    expect(tryLabel(input, row === undefined ? [] : [row], lost)).toMatchObject({
      ...{ as: 'wrong', field: 'paidIn', approved: '14750000.00', read: null },
    });
  });

  it('gives a figure where none was approved, and says which', async () => {
    const input = await inputOf(older([['Money sent in', '14,750,000']]));
    const row = theOne(approve(input, { sheet: NAME, use: true }));
    expect(tryLabel(input, [row], label)).toEqual({
      ...{ as: 'more', field: 'paidIn', page: 1, read: '14750000.00' },
    });
  });

  it('changes nothing where the paper says the same in words that are known', async () => {
    const rows: [string, string][] = [
      ['Contributions to date', '14,750,000'],
      ['Money sent in', '14,750,000'],
    ];
    const input = await inputOf(older(rows));
    expect(tryLabel(input, approve(input, { sheet: NAME, use: true }), label)).toEqual({
      as: 'same',
    });
  });

  it('has nothing to say of a paper without its words, or of another kind', async () => {
    const input = await inputOf(older([['Contributions to date', '14,750,000']]));
    const rows = approve(input, { sheet: NAME, use: true });
    expect(tryLabel(input, rows, label)).toEqual({ as: 'silent' });
    const call = await inputOf(OWN_WORDS.bythen.pages(0));
    const asCall = approve(call, { sheet: NAME, use: true });
    const ofCompany = { ...label, paperKind: 'company_report', label: 'Amount called' } as const;
    expect(tryLabel(call, asCall, ofCompany)).toEqual({ as: 'same' });
  });
});

describe('a paper with several of our accounts', () => {
  const [ONE, TWO] = ['Sample Beach Co-Invest I, L.P.', 'Sample Beach Co-Invest II, L.P.'];
  const call = (number: number, one: string, two: string) =>
    onePage((p) => {
      p.text('Example Growth Partners III, L.P.', { size: 13, leading: 18 });
      p.text(`Capital Call Notice No. ${String(number)}`);
      p.text('Notice date: September 1, 2026', { leading: 24 });
      p.text(`Money in our account by: September ${String(number + 8)}, 2026`, { leading: 24 });
      p.stops([left(40), right(330), right(500)]);
      p.row('Limited partner', 'Commitment', 'Amount due');
      p.row(ONE, '$25,000,000', one);
      p.row(TWO, '15,000,000', two);
      p.row('Total', '$40,000,000', '$800,000');
    });
  const whose = (name: string) => ({ as: 'ours' as const, name });

  it('is read by the label for each of them', async () => {
    const input = await inputOf(call(7, '$500,000', '300,000'), { whose });
    const choice = (account: string): BookSheetChoice => ({
      ...{ sheet: `${NAME}, ${account}`, use: true },
      pointed: [press(input.paper, 'dueDate', 'September 15, 2026')],
    });
    const rows = approve(input, choice(ONE), choice(TWO));
    expect(rows.map(({ values }) => [values.vehicle, values.amount, values.dueDate])).toEqual([
      [ONE, '500000.00', '2026-09-15'],
      [TWO, '300000.00', '2026-09-15'],
    ]);
    const label: RememberedLabel = {
      ...{ paperKind: 'capital_call', label: 'Money in our account by', readsAs: 'Due date' },
    };
    for (const row of rows) expect(labelToRemember(input, row, 'dueDate')).toEqual(label);
    expect(tryLabel(input, rows, label)).toEqual({ as: 'right' });

    const later = await inputOf(call(8, '$450,000', '350,000'), {
      whose,
      remembered: () => [label],
    });
    expect(
      readBookPaper(later).rows.map(({ values }) => [
        values.vehicle,
        values.amount,
        values.dueDate,
      ]),
    ).toEqual([
      [ONE, '450000.00', '2026-09-16'],
      [TWO, '350000.00', '2026-09-16'],
    ]);
  });
});

describe('what is remembered', () => {
  const day = (month: string, value: string) =>
    onePage((p) => {
      p.text('Example Growth Partners III, L.P.', { size: 14, leading: 18 });
      p.text('Capital Account Statement', { size: 12, leading: 16 });
      p.text(`As of ${month} 30, 2026`, { leading: 24 });
      p.text('Investor: Sample Beach Co-Invest I, L.P.', { leading: 24 });
      p.row(`Our holding for you at ${month} 30, 2026 (in USD)`, value);
      p.row('Total commitment', '$25,000,000');
    });

  it('is the label without its day, so the next quarter has it too', async () => {
    const input = await inputOf(day('June', '20,050,000'));
    const pressed = [press(input.paper, 'value', '20,050,000')];
    const row = theOne(approve(input, { sheet: NAME, use: true, pointed: pressed }));
    const label = labelToRemember(input, row, 'value');
    if (label === null || 'why' in label) throw new Error(`no label: ${String(label?.why)}`);
    const later = await inputOf(day('September', '21,300,000'), { remembered: () => [label] });
    expect(theOne(readBookPaper(later).rows).values).toMatchObject({
      ...{ asOf: '2026-09-30', value: '21300000.00' },
    });
  });

  it('is asked for by what the paper says of itself, or a person of it', async () => {
    const asked: PaperOf[] = [];
    const remembered = (of: PaperOf): [] => {
      asked.push(of);
      return [];
    };
    const input = await inputOf(OWN_WORDS.interest.pages(0), { remembered });
    readBookPaper(input);
    const fixed = { fund: 'Trial Birch Fund II', sponsor: 'Trial Birch Partners' };
    readBookPaper({ ...input, choices: { sheets: [{ sheet: NAME, use: true, fixed }] } });
    const company = { kind: 'capital_account', company: null } as const;
    expect(asked).toEqual([
      { ...company, fund: 'Example Growth Partners III, L.P.', manager: null },
      { ...company, fund: 'Trial Birch Fund II', manager: 'Trial Birch Partners' },
    ]);
  });

  it('changes nothing on a paper its words are not on, and nothing of a paper of another kind', async () => {
    const labels: RememberedLabel[] = [
      { paperKind: 'capital_account', label: 'Money sent in', readsAs: 'Contributions' },
      { paperKind: 'capital_call', label: 'Net gain', readsAs: 'Amount called' },
      { paperKind: 'capital_account', label: '30 June 2026', readsAs: 'Capital balance' },
    ];
    const input = await inputOf(OWN_WORDS.interest.pages(0));
    expect(readBookPaper({ ...input, remembered: () => labels })).toEqual(readBookPaper(input));
  });

  it('says which fields a person gave: pointed at, typed, or put in another field', async () => {
    const input = await inputOf(OWN_WORDS.interest.pages(0));
    const { columns } = theOne(readBookPaper(input).sheets);
    const gain = columns.find(({ field }) => field === 'gainInPeriod');
    if (gain === undefined) throw new Error('the gain is not read');
    const read = readBookPaper({
      ...input,
      choices: {
        sheets: [
          {
            ...{ sheet: NAME, use: true, fixed: { recallable: '100,000' } },
            columns: { [gain.letter]: 'feesInPeriod' },
            pointed: [press(input.paper, 'value', '$20,050,000')],
          },
        ],
      },
    });
    expect(theOne(read.rows).byHand?.toSorted()).toEqual(['feesInPeriod', 'recallable', 'value']);
  });
});

/*
 * The words a label is remembered as have to lead to their field on every kind of paper, or a rule
 * that was approved would read nothing. Each is put behind a word that no list has.
 */
describe('the words a label can be read as', () => {
  const TITLES: Readonly<Record<PaperKind, string>> = {
    capital_account: 'Capital Account Statement',
    capital_call: 'Capital Call Notice',
    distribution: 'Distribution Notice',
    company_report: 'Quarterly Report',
    fund_report: 'Quarterly Report to Limited Partners',
  };
  const BOOK: Readonly<Record<PaperKind, BookKind>> = {
    capital_account: 'statement',
    capital_call: 'notice',
    distribution: 'notice',
    company_report: 'quarter',
    fund_report: 'fund_holding',
  };
  const NAMES: Readonly<Record<string, string>> = {
    fund: 'Example Alder Fund II, L.P.',
    vehicle: 'Sample Beach Co-Invest I, L.P.',
    sponsor: 'Example Alder Management LLC',
    company: 'Trial Cedar Holdings Inc.',
  };
  const DATES = new Set(['asOf', 'periodStart', 'periodEnd', 'issueDate', 'dueDate']);
  const said = (field: string): [printed: string, reads: string] => {
    const name = NAMES[field];
    if (name !== undefined) return [name, name];
    if (field === 'periodStart') return ['April 1, 2026', '2026-04-01'];
    if (DATES.has(field)) return ['June 30, 2026', '2026-06-30'];
    if (field === 'statedIrr') return ['12.5%', '0.125'];
    if (field === 'statedMultiple') return ['1.34x', '1.34'];
    return ['$3,210,000', '3210000.00'];
  };
  const cases = (Object.keys(TITLES) as PaperKind[]).flatMap((paperKind) =>
    fieldsRemembered(paperKind)
      // A client's account is under the same words, and a paper is only for one of the two.
      .filter((field) => field !== 'client')
      .filter((field) => field !== 'company' || paperKind === 'company_report')
      .flatMap((field) => wordsFor(paperKind, field).map((words) => ({ paperKind, field, words }))),
  );

  it.each(cases)('$paperKind, $field: "$words"', async ({ paperKind, field, words }) => {
    const [printed, reads] = said(field);
    const pages = onePage((p) => {
      p.text(TITLES[paperKind], { size: 13, leading: 30 });
      if (field === 'periodStart') p.text('As of June 30, 2026');
      p.rowAt([left(72), left(330)], ['Zorblatt', printed]);
      p.skip(20);
      if (paperKind === 'fund_report') {
        p.stops([left(72), right(400), right(540)]);
        p.row('Portfolio company', 'Cost', 'Fair value');
        p.row('Trial Cedar Holdings', '$1,000,000', '$1,200,000');
        p.row('Trial Maple Works', '2,000,000', '2,500,000');
      }
    });
    const input = await inputOf(pages, {
      choices: { sheets: [{ sheet: NAME, use: true, kind: BOOK[paperKind] }] },
      remembered: () => [{ paperKind, label: 'Zorblatt', readsAs: words }],
    });
    const { rows } = readBookPaper(input);
    // The words that leave the time to the column belong to one of the fields they may mean.
    const bare = wordsFor(paperKind, field)[0] === words && wordsFor(paperKind, field).length > 1;
    const given = Object.values(rows[0]?.values ?? {});
    if (bare) expect(given).toContain(reads);
    else expect(rows[0]?.values[field]).toBe(reads);
  });
});

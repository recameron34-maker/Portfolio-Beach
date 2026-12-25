import type { CapitalStructure, PositionSecurities, SecurityHolding } from '@pb/contracts';
import type { Amounts } from '../../lib/amounts.js';
import { formatWholeDollars } from '../../lib/format.js';
import { as, tableFile } from '../../lib/table-file.js';
import type { FileColumn, TableFile } from '../../lib/table-file.js';
import { changesOf, CONVERTS, paidInOrder } from './sale.js';
import type { ChangeAt, ClassPaid } from './sale.js';
import { isByAmount, isNothing } from './terms.js';
import { classRow, inOrder, NONE } from './words.js';
import type { Cell, ClassRow } from './words.js';

/*
 * The classes of a company and what a sale pays them, as files (decision 0041, D31): each figure in
 * full, a note that is counted in money in money, and under the classes what they come to. What
 * they say in words of an amount is in the currency of the page, which `words` puts it in.
 */
type InWords = Amounts['words'];

type Read<Row> = FileColumn<Row>[2];

/** A line of a class, or the one under them all. */
type Line<Of, Total> = { of: Of } | { total: Total };
/** What a column says of a class; the last line has it only where there is a sum of it. */
const ofEach =
  <Of, Total>(read: Read<Of>, sum?: Read<Total>): Read<Line<Of, Total>> =>
  (line) =>
    'of' in line ? read(line.of) : sum?.(line.total);

/** A class with the row the page makes of it, which knows what a class of its kind has none of. */
interface ClassLine {
  cls: SecurityHolding;
  row: ClassRow;
}
const unlessNone = (cell: Cell, value: string | null | undefined): string | null | undefined =>
  cell === NONE ? cell.text : value;
const wordsOf = ({ text, sub }: Cell): string => (sub === undefined ? text : `${text} ${sub}`);

const classColumns = (
  words: InWords,
): readonly FileColumn<Line<ClassLine, PositionSecurities>>[] => [
  [
    'Class',
    'text',
    ofEach(
      ({ row }) => row.name,
      () => 'All we hold',
    ),
  ],
  ['Type', 'text', ofEach(({ row }) => row.type)],
  [
    'Shares held',
    'number',
    ofEach(({ cls }) => as(isByAmount(cls) ? 'money' : 'number', cls.holding.held)),
  ],
  ['Cost', 'money', ofEach(({ cls }) => (isNothing(cls.holding.held) ? '0' : cls.cost.cost))],
  [
    'Cost per share',
    'number',
    ofEach(({ cls }) => as(isByAmount(cls) ? 'percent' : 'number', cls.cost.averageCost)),
  ],
  [
    'Preference',
    'multiple',
    ofEach(({ cls, row }) => unlessNone(row.preference, cls.terms?.preferenceMultiple)),
  ],
  ['Preference is', 'text', ofEach(({ row }) => row.preference.sub)],
  [
    'Dividend or interest',
    'percent',
    ofEach(({ cls, row }) => unlessNone(row.dividend, cls.terms?.dividendRate)),
  ],
  ['How it is paid', 'text', ofEach(({ row }) => row.dividend.sub)],
  ['Conversion', 'text', ofEach(({ row }) => words(wordsOf(row.conversion)))],
  ['Our part of the class', 'percent', ofEach(({ cls }) => cls.ourPart)],
  [
    'Our ownership as converted',
    'percent',
    ofEach(
      ({ cls }) => cls.ownership?.part,
      ({ ownership }) => ownership.asConverted.ownership,
    ),
  ],
];

/** The classes side by side, as the table has them. */
export function classesFile(answer: PositionSecurities, words: InWords): TableFile {
  const classes = inOrder(answer.classes).map((cls) => ({
    of: { cls, row: classRow(cls, answer) },
  }));
  return tableFile(
    'deal.classes',
    classColumns(words),
    classes.length > 1 ? [...classes, { total: answer }] : classes,
    { asOf: answer.asOf },
  );
}

const SALE: readonly FileColumn<Line<ClassPaid, CapitalStructure['sale']>>[] = [
  [
    'Class',
    'text',
    ofEach(
      ({ name }) => name,
      () => 'All classes',
    ),
  ],
  ['What it does', 'text', ofEach(({ paid }) => (paid.converted ? CONVERTS : null))],
  [
    'In all',
    'money',
    ofEach(
      ({ paid }) => paid.payout,
      (sale) => sale.value,
    ),
  ],
  [
    'Ours',
    'money',
    ofEach(
      ({ paid }) => paid.ourPayout,
      (sale) => sale.waterfall?.ourPayout,
    ),
  ],
  ['Paid first', 'money', ofEach(({ paid }) => paid.claimPaid)],
  ['Of the rest', 'money', ofEach(({ paid }) => paid.shared)],
  [
    'Per share',
    'number',
    ofEach(({ paid, cls }) =>
      as(cls !== undefined && isByAmount(cls) ? 'percent' : 'number', paid.perUnit),
    ),
  ],
];

const changeColumns = (words: InWords): readonly FileColumn<ChangeAt>[] => [
  ['Equity value', 'money', ({ point }) => point.value],
  ['What changes', 'text', (change) => words(change.words)],
  ['We receive', 'money', ({ point }) => point.ourPayout],
];

/** What the figures of a sale leave out, for the first sheet of their file. */
const leftOut = ({ rights }: CapitalStructure): (readonly [string, string])[] =>
  rights.leftOut
    ? [['Rights', 'Left out: worked out on the terms alone, though a right changes who is paid']]
    : [];

/** Who is paid what in the sale the page shows. */
export const saleFile = (
  answer: CapitalStructure,
  classes: readonly SecurityHolding[],
  words: InWords,
): TableFile =>
  tableFile(
    'deal.sale',
    SALE,
    [...paidInOrder(answer, classes).map((of) => ({ of })), { total: answer.sale }],
    {
      narrowed: [
        ['Equity value of the company', words(formatWholeDollars(answer.sale.value))],
        ...leftOut(answer),
      ],
      asOf: answer.asOf,
    },
  );

/** The equity values at which that changes. */
export const changesFile = (
  answer: CapitalStructure,
  classes: readonly SecurityHolding[],
  words: InWords,
): TableFile =>
  tableFile('deal.sale_changes', changeColumns(words), changesOf(answer, classes), {
    narrowed: leftOut(answer),
    asOf: answer.asOf,
  });

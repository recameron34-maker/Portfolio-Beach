import { D } from '@pb/calc';
import type { BookFigures, BookPool, BookPools } from '@pb/contracts';
import { BOOK_CURRENCY, currencyName } from '../../lib/currency-words.js';
import { formatDate, formatMoic, formatMoneyM, inItsCurrency } from '../../lib/format.js';
import { coverageNotes, openTotals } from '../../lib/value-words.js';
import { eachInItsOwn } from '../../lib/table-file.js';
import type { FileColumn, FileColumns } from '../../lib/table-file.js';
import { amountText, count, wasWords } from './book.js';

/*
 * What a file did to the figures of the vehicles, in the words its page shows it in (decision
 * 0041, D23). The figures are the API's, pooled as on Home and on the page of each vehicle, and
 * written as they are there, so that a person can hold one page against the other.
 */

/** A figure after the file, why it is open when it is, and what stands under it. */
export interface FigureCell {
  label: string;
  text: string;
  why: string | undefined;
  /** What it was before the file, where that is another; of the positions also how many are held. */
  under: string[];
}
export interface FiguresLine {
  /** Of a vehicle; null for a line under them. */
  id: string | null;
  name: string;
  note: string | null;
  /** Whether Home shows these figures. */
  isHome: boolean;
  cells: FigureCell[];
}

export interface FiguresView {
  title: string;
  lead: string;
  vehicles: FiguresLine[];
  totals: FiguresLine[];
  /** How many vehicles are not listed; null when there is none. */
  others: string | null;
  /** The positions whose gaps are said in a line of their own. */
  noted: BookPool;
  /** The book holds no position, and held none. */
  isEmpty: boolean;
}

type FigureKey = 'invested' | 'distributions' | 'nav' | 'grossMoic';
const FIGURES: readonly {
  key: FigureKey;
  label: string;
  show: (value: string | null) => string;
  isMoney: boolean;
}[] = [
  { key: 'invested', label: 'Invested', show: formatMoneyM, isMoney: true },
  { key: 'distributions', label: 'Distributed', show: formatMoneyM, isMoney: true },
  { key: 'nav', label: 'NAV', show: formatMoneyM, isMoney: true },
  { key: 'grossMoic', label: 'Gross MOIC', show: formatMoic, isMoney: false },
];

/** A vehicle, or a line under them, as the file of the table has it. */
interface FiguresRow {
  name: string;
  /** Left out where it is the book's, which all of them together are in. */
  currency?: string | undefined;
  pools: BookPools;
}
/** The day each side is as of, which is another where a file was added over two days. */
type Days = Pick<BookFigures, 'before' | 'after'>;

const sides = (
  label: string,
  kind: FileColumn<FiguresRow>[1],
  of: (pool: BookPool) => string | number | null,
): FileColumn<FiguresRow>[] => [
  [`${label}, before`, kind, ({ pools }) => of(pools.before)],
  [`${label}, after`, kind, ({ pools }) => of(pools.after)],
];

/** The columns of that file: each figure before the file and after it, and the day of each. */
export const figuresColumns = ({ before, after }: Days): FileColumns<FiguresRow> =>
  eachInItsOwn(
    [
      ['Vehicle', 'text', ({ name }) => name],
      ...sides('Positions', 'count', (pool) => pool.count),
      ...sides('Active positions', 'count', (pool) => pool.held),
      ...FIGURES.flatMap(({ key, label, isMoney }) =>
        sides(label, isMoney ? 'money' : 'multiple', (pool) => pool[key]),
      ),
      ['As of, before', 'day', () => before.asOf],
      ['As of, after', 'day', () => after.asOf],
    ],
    ({ currency }) => currency,
  );

/** Its rows: the vehicles a figure of which moved, then the totals as the table has them. */
export const figuresRows = (figures: BookFigures): FiguresRow[] => [
  ...figures.vehicles.map(({ name, currency, ...pools }) => ({ name, currency, pools })),
  ...totalsOf(figures).map(({ name, pools }) => ({ name, pools })),
];

/** What a figure was, or how far it moved where the page writes both the same. */
function wasOf(
  before: string | null,
  after: string | null,
  { show, isMoney }: (typeof FIGURES)[number],
  currency: string,
): string[] {
  if (before === after) return [];
  if (before === null) return ['was not calculable'];
  if (show(before) !== show(after)) return [wasWords(inItsCurrency(show(before), currency))];
  if (after === null || !isMoney) return [];
  const moved = D(after).minus(before);
  const way = moved.isNegative() ? 'down' : 'up';
  return [`${way} ${amountText(moved.abs().toFixed(2), currency)}`];
}

/** The figures of one line: a vehicle's in its own currency, everything together in the book's. */
function cellsOf({ before, after }: BookPools, currency: string = BOOK_CURRENCY): FigureCell[] {
  // Where nothing was held there is nothing to hold a figure against.
  const isFirst = before.count === 0;
  const why = openTotals({ ...after, irrFlag: null });
  return [
    {
      label: 'Positions',
      text: count(after.count),
      why: undefined,
      under: [
        ...(after.held === after.count ? [] : [`${count(after.held)} active`]),
        ...(isFirst || before.count === after.count ? [] : [wasWords(count(before.count))]),
      ],
    },
    ...FIGURES.map((figure): FigureCell => ({
      label: figure.label,
      text: inItsCurrency(figure.show(after[figure.key]), currency),
      why: why[figure.key],
      under: isFirst ? [] : wasOf(before[figure.key], after[figure.key], figure, currency),
    })),
  ];
}

const HOME =
  "Home and each vehicle's page show the same until something else is added or taken back.";

function leadOf(
  { before, after, between, vehicles, all }: BookFigures,
  { waits, partial }: FiguresSeen,
): string {
  const [was, is] = [formatDate(before.asOf), formatDate(after.asOf)];
  const day = was === is ? `As of ${is}` : `As of ${was} before this file, and of ${is} after it`;
  return [
    `${day}${partial ? ', over the positions you see' : ''}.`,
    ...(all.before.count === 0 && !partial ? ['The book held no position before.'] : []),
    ...(vehicles.length > 0
      ? []
      : [partial ? 'None of their figures moved.' : 'No figure of a vehicle moved.']),
    ...(waits ? ['The rows that still wait are not in it.'] : []),
    ...(between
      ? [
          'Something else changed the book between its first rows and its last, and is in the difference too.',
        ]
      : []),
    ...(vehicles.some(({ currency }) => currency !== undefined)
      ? [
          `Each vehicle is in its own currency, and all of them together in ${currencyName(BOOK_CURRENCY)}.`,
        ]
      : []),
    HOME,
  ].join(' ');
}

export interface FiguresSeen {
  /** Rows of the file are not in the book yet. */
  waits: boolean;
  /** The reader is not shown every row of the file. */
  partial: boolean;
}

/** The lines under the vehicles, and which of them Home shows. */
function totalsOf({ all, held }: BookFigures): (FiguresRow & { isHome: boolean })[] {
  // Once a position has ended, what Home shows is not all of it.
  const hasEnded = [all.before, all.after].some((pool) => pool.held !== pool.count);
  return hasEnded
    ? [
        { name: 'All vehicles', pools: all, isHome: false },
        { name: 'Active positions', pools: held, isHome: true },
      ]
    : [{ name: 'All vehicles', pools: all, isHome: true }];
}

export function figuresView(
  figures: BookFigures,
  seen: FiguresSeen = { waits: false, partial: false },
): FiguresView {
  const { vehicles, unchanged, all, held } = figures;
  const isFirst = all.before.count === 0;
  const n = unchanged;
  return {
    title: isFirst ? 'The book with this file in it' : 'The book before and after this file',
    lead: leadOf(figures, seen),
    vehicles: vehicles.map(({ id, name, currency, ...pools }) => ({
      id,
      name,
      note: pools.before.count === 0 && !isFirst ? 'No position before' : null,
      isHome: false,
      cells: cellsOf(pools, currency),
    })),
    totals: totalsOf(figures).map(({ name, pools, isHome }) => ({
      id: null,
      name,
      note: null,
      isHome,
      cells: cellsOf(pools),
    })),
    others:
      n === 0 || vehicles.length === 0
        ? null
        : `${count(n)} other ${n === 1 ? 'vehicle stands' : 'vehicles stand'} as ${n === 1 ? 'it' : 'they'} did.`,
    noted: coverageNotes(held.after, false).length > 0 ? held.after : all.after,
    isEmpty: all.before.count === 0 && all.after.count === 0,
  };
}

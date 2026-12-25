import { D } from '@pb/calc';
import type { BookSheet } from '@pb/contracts';
import { normalizeName } from '../linking.js';
import { withoutDays } from './beside-name.js';
import { isCompanyLike, isFundLike, isNumbered, isVehicleLike } from './contents.js';
import { isSameVehicle, wordsOfName } from './names.js';
import type { BookReadRow } from './reading.js';
import { isOfSheet } from './sheet-words.js';

/*
 * The payments of each sheet of a file, laid out so that those of one can be found on another
 * (decision 0041, D51), and what two of them have to share to be one payment.
 */

export type Amount = ReturnType<typeof D>;
export const ZERO = D('0');

type Way = 'out' | 'in';
/** One amount of a payment. A row can have one for each type. */
export interface Part {
  date: string;
  amount: Amount;
  way: Way | null;
  /** The way is read from the sign, which some lists write the other way round. */
  isBySign: boolean;
  /** What it was, where the row or its column says so. */
  type: string | null;
}
export interface Payment {
  row: BookReadRow;
  parts: readonly Part[];
  /** All that tells whose it is, in one text: what it is compared by is looked at once for each. */
  who: string;
}
export interface Standing {
  payment: Payment;
  part: Part;
}
type IsSame = (one: string, other: string) => boolean;
/** The same, looked at once for each two names of a file: many payments name the same few. */
function once(isSame: IsSame): IsSame {
  const known = new Map<string, Map<string, boolean>>();
  return (one, other) => {
    const ofOne = known.get(one) ?? new Map<string, boolean>();
    known.set(one, ofOne);
    const found = ofOne.get(other) ?? isSame(one, other);
    ofOne.set(other, found);
    return found;
  };
}
/** A sheet of payments. */
export interface List {
  sheet: BookSheet;
  payments: readonly Payment[];
  byDay: ReadonlyMap<string, readonly Standing[]>;
  /** How far its amounts are rounded: 100,000 where they are in millions with one digit, 0 in full. */
  step: Amount;
  /** Its currency is said nowhere, and the one of the book stands in for it. */
  isBookCurrency: boolean;
  /** What it is called, its tab first and then the titles over it, without the days in them. */
  names: readonly string[];
  /** Everybody that its payments name. */
  named: readonly string[];
  /** Whether two names are one, and whether two of our vehicles are. */
  isSame: IsSame;
  isSameVehicle: IsSame;
  /** How much it says of each payment, for the one of two sheets that is read. */
  says: number;
  /** A person said that it holds payments. */
  isChosen: boolean;
}
export interface PaidTwiceInput {
  sheets: readonly BookSheet[];
  rows: readonly BookReadRow[];
  /** Whether a person said that a sheet holds payments: then it is read as it is. */
  isChosen: (sheet: string) => boolean;
  /** What a sheet is called: its tab, then the titles over its table. */
  namesOf: (sheet: string) => readonly string[];
  /** A row of a sheet on one line. */
  lineOf: (sheet: string, row: number) => string;
  /** Told of each row that is left out, so that no question is asked for it. */
  leave: (sheet: string, row: number) => void;
}

/* ---- The payments of a sheet ---- */

const BY_COLUMN = [
  ['contribution', 'out'],
  ['distribution', 'in'],
  ['recallable', 'in'],
  ['fee', 'out'],
  ['expense', 'out'],
] as const;
const OUT = new Set(['flow_type.contribution', 'flow_type.fee', 'flow_type.expense']);

function partsOf({ values }: BookReadRow): Part[] {
  const { date = null, amount = null, flowType = null } = values;
  if (typeof date !== 'string') return [];
  const partOf = (given: unknown, way: Way | null, type: string | null): Part[] => {
    const value = typeof given === 'string' ? D(given) : ZERO;
    const bySign = value.isNegative() ? 'out' : 'in';
    return value.isZero()
      ? []
      : [{ date, amount: value.abs(), way: way ?? bySign, isBySign: way === null, type }];
  };
  const columns = BY_COLUMN.flatMap(([field, way]) =>
    partOf(values[field], way, `flow_type.${field}`),
  );
  if (columns.length > 0) return columns;
  if (typeof flowType !== 'string') return partOf(amount, null, null);
  return partOf(amount, OUT.has(flowType) ? 'out' : 'in', flowType);
}

export const textOf = ({ row: { values } }: Payment, field: string): string | null => {
  const value = values[field] ?? null;
  return typeof value === 'string' ? value : null;
};
const NAMES = ['company', 'fund'] as const;
const WHO = [...NAMES, 'vehicle', 'client'] as const;
export const nameOf = (payment: Payment): string | null =>
  textOf(payment, 'company') ?? textOf(payment, 'fund');

/** How far the amounts of a sheet in thousands or millions are rounded. */
function stepOf({ scale, columns }: BookSheet, payments: readonly Payment[]): Amount {
  let step = columns.reduce((most, one) => {
    const unit = D(one.scale);
    return unit.gt(most) ? unit : most;
  }, D(scale));
  const amounts = payments.flatMap(({ parts }) => parts.map(({ amount }) => amount));
  while (step.gt(1) && amounts.some((amount) => !amount.mod(step).isZero())) step = step.div(10);
  return step.gt(1) ? step : ZERO;
}

const BOOK_CURRENCY = /^the currency of the book\b/;

/**
 * What a sheet is worth reading for: whose its payments are before all else, then their currency,
 * then what they come to exactly, then what each was for.
 */
function saysOf({ payments, isBookCurrency, step }: Omit<List, 'says'>): number {
  const own = payments.reduce(
    (sum, payment) =>
      sum +
      ((nameOf(payment) ?? textOf(payment, 'investmentNumber')) === null ? 0 : 100) +
      (payment.parts.some(({ isBySign }) => !isBySign) ? 10 : 0) +
      ['vehicle', 'client', 'fund', 'investmentNumber', 'note'].filter(
        (field) => textOf(payment, field) !== null,
      ).length,
    0,
  );
  return own / payments.length + (isBookCurrency ? 0 : 50) + (step.isZero() ? 20 : 0);
}

/** What lays the payments of each sheet of a file out. */
export function listsOf(
  input: PaidTwiceInput,
): (sheet: BookSheet, rows: readonly BookReadRow[]) => List {
  const names = { isSame: once(isSameName), isSameVehicle: once(isSameVehicle) };
  return (sheet, rows) => listOf(sheet, rows, input, names);
}

function listOf(
  sheet: BookSheet,
  rows: readonly BookReadRow[],
  input: PaidTwiceInput,
  names: Pick<List, 'isSame' | 'isSameVehicle'>,
): List {
  const read = rows.map((row) => ({ row, parts: partsOf(row) }));
  // Without a type a sign tells the way only where the sheet has both, or writes money paid as such.
  const isSigned = read.some(({ parts }) =>
    parts.some(({ way, isBySign }) => isBySign && way === 'out'),
  );
  const payments: Payment[] = read
    .filter(({ parts }) => parts.length > 0)
    .map(({ row, parts }) => ({
      row,
      parts: parts.map((part) => (part.isBySign && !isSigned ? { ...part, way: null } : part)),
      who: JSON.stringify(
        [...WHO, 'investmentNumber', 'currency'].map((field) => row.values[field] ?? null),
      ),
    }));
  const byDay = new Map<string, Standing[]>();
  for (const payment of payments)
    for (const part of payment.parts) {
      const known = byDay.get(part.date);
      if (known === undefined) byDay.set(part.date, [{ payment, part }]);
      else known.push({ payment, part });
    }
  const list = {
    sheet,
    payments,
    byDay,
    step: stepOf(sheet, payments),
    isBookCurrency: sheet.fixed.some(
      ({ field, from }) => field === 'currency' && BOOK_CURRENCY.test(from),
    ),
    names: input.namesOf(sheet.name).map(withoutDays),
    named: [
      ...new Set(
        payments.flatMap((payment) => WHO.flatMap((field) => textOf(payment, field) ?? [])),
      ),
    ],
    ...names,
    isChosen: input.isChosen(sheet.name),
  };
  return { ...list, says: saysOf(list) };
}

/* ---- Names ---- */

/**
 * Whether one name is the other, written shorter: "Cedar" for "Trial Cedar Holdings". A letter or
 * a number more makes it a sister: "Fund VI" is not "Fund VI-A".
 */
export function isSameName(one: string, other: string): boolean {
  if (normalizeName(one) === normalizeName(other) || isSameVehicle(one, other)) return true;
  const [short = [], long = []] = [one, other].map(wordsOfName).sort((a, b) => a.length - b.length);
  return (
    short.every((word) => long.includes(word)) &&
    !isOfSheet(short.join(' ')) &&
    !long.some((word) => !short.includes(word) && /^(?:\d+|[a-z]|[ivx]+)$/.test(word))
  );
}

/** The tabs a workbook comes with. */
const NEW_TAB = /^(?:sheet|tab|tabelle|feuil|hoja|foglio|blad)\s?\d*$/i;
/** Whether a name says nothing of its own beside a list: every word is of sheets, or the list has it. */
export const isKnownOn = (name: string, { named, isSame }: List): boolean =>
  isOfSheet(name) || NEW_TAB.test(name) || named.some((own) => isSame(name, own));

export const isVehicle = (name: string): boolean => isVehicleLike(name) || isNumbered(name);
/**
 * Whether two lists are of two vehicles, by what their tabs are called: "Co-Invest I" beside
 * "Co-Invest II". "maybe" where only one has a name, or the names could be of anything.
 */
export function areSisters(list: List, other: List): 'yes' | 'maybe' | 'no' {
  const own = list.names.slice(0, 1).find((name) => !isKnownOn(name, other));
  const another = other.names.slice(0, 1).find((name) => !isKnownOn(name, list));
  if (own !== undefined && another !== undefined) {
    if (list.isSame(own, another)) return 'no';
    return isVehicle(own) && isVehicle(another) ? 'yes' : 'maybe';
  }
  return [own, another].some((name) => name !== undefined && isVehicle(name)) ? 'maybe' : 'no';
}
/** Whether a list that names nobody is called by a name that is not on the other. */
export const isOfAnother = ({ names: [tab, ...titles] }: List, other: List): boolean =>
  (tab !== undefined && !isKnownOn(tab, other)) ||
  titles.some(
    (title) =>
      (isCompanyLike(title) || isFundLike(title) || isVehicleLike(title)) &&
      !isKnownOn(title, other),
  );

/* ---- The same payment ---- */

/** Whether both of two payments say whose they are, or only one does. Null where they are not one. */
type Sameness = 'named' | 'open' | null;
/**
 * Whether two payments of one day and one amount can be one, for the payments of two lists. Many
 * are of the same investment, so the names of each two are looked at once.
 */
export function samenessOf(list: List, on: List): (one: Payment, other: Payment) => Sameness {
  const known = new Map<string, Map<string, Sameness>>();
  return (one, other) => {
    const ofOne = known.get(one.who) ?? new Map<string, Sameness>();
    known.set(one.who, ofOne);
    const before = ofOne.get(other.who);
    if (before !== undefined) return before;
    const found = sameness([one, list], [other, on]);
    ofOne.set(other.who, found);
    return found;
  };
}

function sameness([one, list]: [Payment, List], [other, on]: [Payment, List]): Sameness {
  const both = (field: string): [string | null, string | null] => [
    textOf(one, field),
    textOf(other, field),
  ];
  const [vehicle, second] = both('vehicle');
  if (vehicle !== null && second !== null && !list.isSameVehicle(vehicle, second)) return null;
  // What a client pays in is another payment than what the vehicle pays on.
  const [client, partner] = both('client');
  if (client !== partner && (client === null || partner === null || !list.isSame(client, partner)))
    return null;
  const [currency, foreign] = both('currency');
  if (currency !== foreign && !list.isBookCurrency && !on.isBookCurrency) return null;

  const [number, id] = both('investmentNumber');
  const pairs = NAMES.map(both).filter(([a, b]) => a !== null && b !== null);
  if (pairs.length > 0)
    return pairs.every(([a, b]) => list.isSame(a ?? '', b ?? '')) ? 'named' : null;
  const [name, called] = [nameOf(one), nameOf(other)];
  if (name !== null && called !== null) return list.isSame(name, called) ? 'named' : null;
  if (number !== null && id !== null)
    return normalizeName(number) === normalizeName(id) ? 'named' : null;
  if (name === null && called === null) return number === null && id === null ? null : 'open';
  // The page of a deal can say whose it is in its tab alone.
  const isCalled = ({ names }: List, who: string): boolean =>
    names.some((words) => !isOfSheet(words) && list.isSame(words, who));
  return isCalled(name === null ? list : on, name ?? called ?? '') ? 'named' : 'open';
}

/** Whether two amounts moved the same way. One list writes what is paid as negative, and the next what is received. */
export const isSameWay = (one: Part, two: Part, isTurned: boolean): boolean =>
  one.way === null ||
  two.way === null ||
  (one.way === two.way) !== (isTurned && (one.isBySign || two.isBySign));

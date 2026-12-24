import { D } from '@pb/calc';
import type { BookFinding, BookScale, BookSheetChoice } from '@pb/contracts';
import { cellReference, columnLetters, parseCellReference } from '@pb/xlsx';
import { nameBehind } from './both-kinds.js';
import { currencyNamed, currencyOfCell, isSameCurrency } from './currencies.js';
import { piecesOf } from './heading-text.js';
import { dayIn, readHeading } from './headings.js';
import type { Heading } from './headings.js';
import { amountIn } from './ledger-form.js';
import { givesValueNow, isValueNow } from './ledger-lines.js';
import { isSameVehicle } from './names.js';
import { NO_PAYMENT, isOfLastYear } from './no-payment.js';
import { isSameName } from './payment-lists.js';
import type { BookCell, BookGrid, BookReadRow } from './reading.js';
import type { ColumnUse, Recognition } from './recognize.js';
import { REASONS, rowText } from './rows.js';
import { moneyWords, say, upper } from './say.js';
import { answersFrom, together as withAnswers } from './second-kind.js';
import type { Looked, ReadOnce } from './second-kind.js';
import { placeAt, rowAt, titlesOver } from './table.js';
import type { GridTable, Place, TableColumn, WorthAt } from './table.js';
import { laidOut } from './turn.js';
import type { Placed as PlacedCell } from './turn.js';
import { dateParts, isGap } from './values.js';

/*
 * What an investment is worth, under or beside its payments (decision 0041, D51). The working of an
 * IRR ends with the value of today as if the investment were sold for it, and many a list of
 * payments has one on a line of its own. It is no payment, and it was left out with words how to add
 * it on another sheet. But the investment, the day and the amount stand there already, so what the
 * first reading leaves is read as an entry of its own, the way a sheet with our position in a
 * company and the company's own figures gives two.
 *
 * It asks nothing. Whose the values are, what unit and what currency they are in is what the
 * payments of the same investment have, and until that is settled they wait for it. A value of a day
 * that is still to come is none, and one that another sheet of the file gives is read from there.
 */

/** What says whose a payment is, with the heading that a table put together has over it. */
const WHOSE = {
  investmentNumber: 'Investment number',
  company: 'Company',
  fund: 'Fund',
  vehicle: 'Vehicle',
  currency: 'Currency',
} as const;
type Whose = keyof typeof WHOSE;
const ALL_WHOSE = Object.keys(WHOSE) as Whose[];
const AMOUNTS = ['amount', 'contribution', 'distribution', 'recallable', 'fee', 'expense'];
const LEFT_AS_VALUE: ReadonlySet<string> = new Set([REASONS.valueAtDate, NO_PAYMENT.atTheEnd]);

/**
 * What becomes of a value: it is read, a person left it out, it waits, its day is still to come,
 * another sheet has it, or none of these.
 */
type Fate =
  | { is: 'read' | 'out' | 'waits' | 'ahead' | 'left' }
  | { is: 'given'; by: string; as: string | null };
/** A value with a payment of the same investment, or null where none says whose it is. */
interface Worth extends WorthAt {
  of: BookReadRow | null;
}
interface Placed extends WorthAt {
  of: BookReadRow;
}

export interface WorthReaders<T> {
  read: (draft: T, isTrial: boolean) => ReadOnce;
  /** The draft of a table that was put together from the one of another draft. */
  draftOf: (from: T, own: { name: string; choice: BookSheetChoice; table: GridTable }) => T;
  choiceOf: (name: string) => BookSheetChoice | undefined;
  today: string | undefined;
}

const placeOf = ({ cells }: BookReadRow, field: string): Place | null => {
  const cell = cells[field];
  return cell === undefined ? null : parseCellReference(cell);
};
const amountsOf = (payment: BookReadRow): Place[] =>
  AMOUNTS.flatMap((field) => placeOf(payment, field) ?? []);
const whoseIs = ({ values }: BookReadRow): string =>
  JSON.stringify(ALL_WHOSE.map((field) => values[field] ?? null));

/* ---- Where the values stand ---- */

/**
 * The values on the lines of a list, by the lines that were left out as such. Where the days stand
 * across, the list is the one that was put together from the sheet.
 */
function onLines(list: GridTable, { columns }: Recognition, { sheet }: ReadOnce): WorthAt[] {
  const places = (isIt: (use: ColumnUse) => boolean): number[] =>
    columns.flatMap((use) => (isIt(use) ? [use.column.index] : []));
  const [day] = places(({ field }) => field === 'date');
  if (day === undefined) return [];
  // "NAV / paid in" is no value beside "NAV", and "Post-money valuation" is none of ours.
  const isValue = ({ field, column: { heading } }: ColumnUse): boolean =>
    field === null && givesValueNow(heading) && !WITH_MORE.test(heading.text);
  const own = places(isValue);
  const others = places(({ field }) => field === 'amount' || field === 'distribution');
  const reasons = new Map(sheet.skipped.map(({ row, reason }) => [row, reason]));
  const lines = Array.from({ length: list.end - list.header - 1 }, (_, i) => list.header + 1 + i);
  return lines.flatMap((row) => {
    const reason = reasons.get(rowAt(list, row)) ?? '';
    if (!LEFT_AS_VALUE.has(reason)) return [];
    const cells = list.grid.rows[row] ?? [];
    if (cells.some(({ text }) => WITH_MORE.test(text))) return [];
    const label = cells[day]?.text.trim() ?? '';
    const on = dateParts(label) === null ? dayIn(label.split(/\s+/))?.period : undefined;
    if (on === null) return [];
    const [column, another] =
      [own, others]
        .map((group) => group.filter((index) => !D(amountIn(cells[index]) ?? '0').isZero()))
        .find((group) => group.length > 0) ?? [];
    if (column === undefined || another !== undefined) return [];
    const isGuess = reason === NO_PAYMENT.atTheEnd;
    const at = { amount: placeAt(list, row, column), day: placeAt(list, row, day) };
    return [{ ...at, isGuess, ...(on === undefined ? {} : { on }) }];
  });
}
/**
 * "Total value" has in it what came back, the balance of a ledger is the net of its flows, and
 * "Equity value (100%)" is of all investors.
 */
const WITH_MORE = /\b(?:total|balance|cumulative)\b|^[^a-z]*[a-z].*\b100 ?%/i;

/**
 * The payment that says whose a value is: one of the same column, or of the same line where the days
 * stand across. A list of several investments names each on its lines, or once over them.
 */
function paymentFor(
  { amount }: WorthAt,
  payments: readonly BookReadRow[],
  { rows }: BookGrid,
): BookReadRow | null {
  const standing = (is: (place: Place) => boolean): BookReadRow[] =>
    payments.filter((payment) => amountsOf(payment).some(is));
  const inColumn = standing(({ column }) => column === amount.column);
  const onLine = standing(({ row }) => row === amount.row);
  const near = [inColumn, onLine, payments].find((group) => group.length > 0) ?? [];
  if (new Set(near.map(whoseIs)).size === 1) return near[0] ?? null;

  const textAt = (row: number, column: number): string => rows[row]?.[column]?.text.trim() ?? '';
  const isAlone = (payment: BookReadRow, place: Place): boolean => place.row !== payment.row - 1;
  const areCarried = near.some((payment) =>
    ALL_WHOSE.some((field) => {
      const place = placeOf(payment, field);
      return place !== null && isAlone(payment, place);
    }),
  );
  const hasItsName = (payment: BookReadRow, isNearest: boolean): boolean =>
    ALL_WHOSE.every((field) => {
      const place = placeOf(payment, field);
      if (place === null) return true;
      if (isAlone(payment, place)) return isNearest;
      const text = textAt(amount.row, place.column);
      return text === textAt(place.row, place.column) || (text === '' && isNearest && areCarried);
    });
  const above = near.filter(({ row }) => row <= amount.row).sort((a, b) => b.row - a.row)[0];
  // Under an empty line it can be what all of the investments are worth.
  const isApart = rows
    .slice(above?.row ?? 0, amount.row)
    .some((cells) => cells.every(({ text }) => text.trim() === ''));
  if (above !== undefined && hasItsName(above, !isApart)) return above;
  return near.find((payment) => hasItsName(payment, false)) ?? null;
}

/** The columns of a list that say on each line whose it is, or in what currency. */
function columnsOfNames(
  payments: readonly BookReadRow[],
  columns: readonly ColumnUse[],
): ReadonlySet<number> {
  const standing = payments.flatMap((payment) =>
    ALL_WHOSE.flatMap((field) => {
      const place = placeOf(payment, field);
      return place?.row === payment.row - 1 ? [place.column] : [];
    }),
  );
  const read = columns.flatMap(({ field, column }) =>
    field !== null && Object.hasOwn(WHOSE, field) ? [column.index] : [],
  );
  return new Set([...standing, ...read]);
}

/** Whether the line of a value names another investment than a payment does, or another currency. */
function isOfAnother(
  { amount }: WorthAt,
  payment: BookReadRow,
  names: ReadonlySet<number>,
  { rows }: BookGrid,
): boolean {
  const textAt = (row: number, column: number): string => rows[row]?.[column]?.text.trim() ?? '';
  const own = new Map(
    ALL_WHOSE.flatMap((field) => {
      const place = placeOf(payment, field);
      return place === null ? [] : [[place.column, textAt(place.row, place.column)] as const];
    }),
  );
  const isSame = (one: string, other: string): boolean => {
    const [currency, another] = [currencyOfCell(one), currencyOfCell(other)];
    return currency !== null && another !== null
      ? isSameCurrency(currency, another)
      : isSameName(one, other);
  };
  const isNamed = [...names].some((column) => {
    const text = textAt(amount.row, column);
    // "NAV" can stand where the other lines have their name, and so can its day.
    if (isGap(text) || isValueNow(text) || dateParts(text) !== null) return false;
    const theirs = own.get(column) ?? textAt(payment.row - 1, column);
    return isGap(theirs) || !isSame(text, theirs);
  });
  const { currency = null } = payment.values;
  // "NAV (EUR)" under payments in dollars.
  const isInAnother = (rows[amount.row] ?? []).some(
    ({ text }) =>
      isValueNow(text) &&
      piecesOf(text).some(({ word }) => {
        const named = currencyNamed(word);
        return named !== null && currency !== null && !isSameCurrency(named, currency);
      }),
  );
  return isNamed || isInAnother;
}

/** The values of a sheet with whose they are. Two of one investment on one day say nothing certain. */
function worthOf({ table, recognition, turned }: Looked, first: ReadOnce): Worth[] {
  if (table === null || recognition === null) return [];
  const list = turned?.table ?? table;
  const said = recognition.worth ?? [];
  const isSaid = ({ amount }: WorthAt): boolean =>
    said.some((one) => one.amount.row === amount.row && one.amount.column === amount.column);
  const others = onLines(list, recognition, first).filter((one) => !isSaid(one));
  const places = [...said, ...others];
  // A line without an amount says nothing of whose the value is, and has no currency.
  const payments = first.rows.filter((row) => amountsOf(row).length > 0);
  const names = columnsOfNames(payments, list === table ? recognition.columns : []);
  const found = places.map((place): Worth => {
    const of = paymentFor(place, payments, table.grid);
    // What a client paid in is worth its share of the vehicle, and that is on its capital account.
    const isOurs = of !== null && (of.values.client ?? null) === null;
    return { ...place, of: isOurs && !isOfAnother(place, of, names, table.grid) ? of : null };
  });
  const keyOf = ({ of, day, on }: Worth): string | null =>
    of && `${whoseIs(of)} ${on ?? table.grid.rows[day.row]?.[day.column]?.text ?? ''}`;
  const keys = found.map(keyOf);
  return found.map((one, i) =>
    keys.some((key, at) => at !== i && key === keys[i]) ? { ...one, of: null } : one,
  );
}

/* ---- The entry of the values ---- */

const SCALES = ['1', '1000', '1000000'] as const;
const ASSUMED = 'currency_assumed';

/** What the amounts of a payment are in: how many times its cell the amount that was read is. */
function scaleOf(payment: BookReadRow, { rows }: BookGrid): BookScale | null {
  for (const field of AMOUNTS) {
    const place = placeOf(payment, field);
    const read = payment.values[field] ?? null;
    const written = place === null ? null : amountIn(rows[place.row]?.[place.column]);
    if (read === null || written === null || D(written).isZero()) continue;
    const isIn = (scale: string): boolean =>
      D(written).abs().times(scale).minus(D(read).abs()).abs().lte('0.01');
    return SCALES.find(isIn) ?? null;
  }
  return null;
}

/** The one unit of some values, or null where their headings say more than those of the payments. */
function unitOf({ columns, grid }: GridTable, values: readonly Placed[]): BookScale | null {
  const headingAt = (at: number | undefined): Heading | undefined =>
    columns.find(({ index }) => index === at)?.heading;
  const [unit, another] = new Set(values.map(({ of }) => scaleOf(of, grid)));
  const isTheSame = values.every(({ of, amount }) => {
    const [own, paid] = [headingAt(amount.column), headingAt(amountsOf(of)[0]?.column)];
    const [named, theirs] = [own?.currency ?? null, of.values.currency ?? paid?.currency ?? null];
    return (
      (own?.unit ?? null) === (paid?.unit ?? null) &&
      (named === null || (theirs !== null && isSameCurrency(named, theirs)))
    );
  });
  return unit === undefined || another !== undefined || !isTheSame ? null : unit;
}

/**
 * Whether what came back stands below nought on a sheet, and what was paid in above it. The value
 * under them can then have a minus as well, as if it came back too, and is worth its size.
 */
function isTurned(payments: readonly BookReadRow[], { rows }: BookGrid): boolean {
  const amounts = (type: string, field: string): string[] =>
    payments.flatMap((payment) => {
      const isIt = payment.values.flowType === type || (payment.values[field] ?? null) !== null;
      const place = isIt ? (amountsOf(payment)[0] ?? null) : null;
      return (place === null ? null : amountIn(rows[place.row]?.[place.column])) ?? [];
    });
  const [paid, back] = [
    amounts('flow_type.contribution', 'contribution'),
    amounts('flow_type.distribution', 'distribution'),
  ];
  return (
    paid.length > 0 &&
    back.length > 0 &&
    paid.every((amount) => D(amount).gte(0)) &&
    back.every((amount) => D(amount).lt(0))
  );
}

/** The table of the values: a line for each, with its names, its day and its amount. */
function putTogether(
  name: string,
  table: GridTable,
  { values, isTurned }: { values: readonly Placed[]; isTurned: boolean },
): GridTable {
  const [first] = values;
  const named = ALL_WHOSE.filter((field) => values.some(({ of }) => of.cells[field] !== undefined));
  const columns = [...named.map((field) => WHOSE[field]), 'As of', 'Value'].map(
    (text, index): TableColumn => {
      const place = (index > named.length ? first?.amount : first?.day) ?? { row: 0, column: 0 };
      return {
        index,
        letter: `the values ${index + 1}`,
        heading: readHeading(text),
        cell: cellReference(place),
        isMadeUp: true,
      };
    },
  );
  const textCell = (text: string): BookCell => ({ text, kind: 'text', percent: false });
  const textAt = ({ row, column }: Place): string => table.grid.rows[row]?.[column]?.text ?? '';
  /** Where a name stands: on the line of the value where it is written there, or with the payment. */
  const nameAt = ({ of, amount }: Placed, field: Whose): Place => {
    const place = placeOf(of, field);
    const own = { row: amount.row, column: place?.column ?? amount.column };
    return place === null || textAt(own) === textAt(place) ? own : place;
  };
  const amountOf = ({ amount }: Placed): PlacedCell => {
    const written = amountIn(table.grid.rows[amount.row]?.[amount.column]);
    return isTurned && written !== null
      ? { at: amount, cell: textCell(D(written).abs().toFixed()) }
      : { at: amount };
  };
  const rows = values.map((one) => ({
    row: one.amount.row,
    cells: new Map<number, PlacedCell>([
      ...named.map((field, index): [number, PlacedCell] => [
        index,
        { at: nameAt(one, field), cell: textCell(one.of.values[field] ?? '') },
      ]),
      [named.length, { at: one.day, ...(one.on === undefined ? {} : { cell: textCell(one.on) }) }],
      [named.length + 1, amountOf(one)],
    ]),
  }));
  return { ...laidOut(table, columns, rows), name, titles: titlesOver(table) };
}

/** What the first reading settled of the sheet holds for its values too. */
function answersOf(
  { sheet: { fixed, findings } }: ReadOnce,
  said: BookSheetChoice | undefined,
  scale: BookScale,
): BookSheetChoice {
  const answers = answersFrom(said, 'ours');
  // A currency that nothing names is taken for that of the book once more, and is no answer.
  const isAssumed = findings.some(({ code }) => code === ASSUMED);
  const known = fixed.flatMap(({ field, value }) =>
    Object.hasOwn(WHOSE, field) && !(isAssumed && field === 'currency')
      ? [[field, value] as const]
      : [],
  );
  return { ...answers, scale, fixed: { ...Object.fromEntries(known), ...answers.fixed } };
}

/** A value of the same investment on the same day that another sheet of the file gives. */
function givenBy(own: BookReadRow, others: readonly BookReadRow[]): BookReadRow | null {
  const theirs = others.find((other) => {
    if ((other.values.value ?? null) === null || other.values.asOf !== own.values.asOf)
      return false;
    const both = (nameIn: (values: BookReadRow['values']) => string | null): string[] | null => {
      const [one, two] = [nameIn(own.values), nameIn(other.values)];
      return one === null || two === null ? null : [one, two];
    };
    const areOf = (names: string[] | null, isSame: (one: string, two: string) => boolean) =>
      names === null ? null : isSame(names[0] ?? '', names[1] ?? '');
    const isVehicle = areOf(
      both(({ vehicle }) => vehicle ?? null),
      isSameVehicle,
    );
    const isCurrency = areOf(
      both(({ currency }) => currency ?? null),
      (one, two) => one === two,
    );
    if (isVehicle === false || isCurrency === false) return false;
    // The amount alone tells only where one of the two does not say whose it is.
    return (
      areOf(
        both(({ company, fund }) => company ?? fund ?? null),
        isSameName,
      ) ??
      areOf(
        both(({ investmentNumber }) => investmentNumber ?? null),
        (one, two) => one === two,
      ) ??
      D(other.values.value ?? '0').eq(own.values.value ?? '0')
    );
  });
  return theirs ?? null;
}

/** What the sheet has of its values, and the entry they make where there is one. */
interface Apart<T> {
  name: string;
  values: readonly { at: WorthAt; fate: Fate }[];
  second?: { draft: T; reading: ReadOnce };
}

function apartFrom<T extends Looked>(
  draft: T,
  first: ReadOnce,
  others: readonly (ReadOnce | null)[],
  { by, taken }: { by: WorthReaders<T>; taken: ReadonlySet<string> },
): Apart<T> | null {
  const { table } = draft;
  if (table === null || !first.sheet.use || first.sheet.kind !== 'cash_flow') return null;
  const values = worthOf(draft, first);
  if (values.length === 0) return null;
  const name = nameBehind(draft.name, 'mark', taken);
  const all = (fateOf: (one: Worth) => Fate): Apart<T> => ({
    name,
    values: values.map((one) => ({ at: one, fate: fateOf(one) })),
  });
  const fates = new Map<WorthAt, Fate>();
  for (const one of values)
    if (isAhead(one.on ?? table.grid.rows[one.day.row]?.[one.day.column]?.text ?? '', by.today))
      fates.set(one, { is: 'ahead' });
  const known = values.filter((one): one is Placed => one.of !== null && !fates.has(one));
  const unit = unitOf(table, known);
  if (unit === null) return all((one) => fates.get(one) ?? { is: 'left' });

  // On trial the values are read as those of the payments, whatever a person says of their entry.
  const ofPayments = {
    ...answersOf(first, draft.choice, unit),
    sheet: name,
    kind: 'mark' as const,
  };
  const answers = withAnswers(name, ofPayments, by.choiceOf(name));
  const isOfTheOtherSign = isTurned(first.rows, table.grid);
  const read = (some: readonly Placed[], isTrial: boolean) => {
    const choice = isTrial ? ofPayments : answers;
    const values = { values: some, isTurned: isOfTheOtherSign };
    const own = by.draftOf(draft, { name, choice, table: putTogether(name, table, values) });
    return { draft: own, reading: by.read(own, isTrial) };
  };
  const { rows, sheet } = read(known, true).reading;
  if (sheet.needs.length > 0 && first.sheet.needs.length > 0)
    return all((one) => fates.get(one) ?? { is: one.of === null ? 'left' : 'waits' });
  if (sheet.needs.length > 0 || rows.length !== known.length)
    return all((one) => fates.get(one) ?? { is: 'left' });

  for (const [i, row] of rows.entries()) {
    const at = known[i];
    if (at === undefined) continue;
    if (!isValueOf(row, at, by.today)) continue;
    const theirs = givenBy(
      row,
      others.flatMap((one) => one?.rows ?? []),
    );
    const isOut =
      answers.use === false ||
      answers.leaveOut?.includes(at.amount.row + 1) === true ||
      answers.columns?.[columnLetters(at.amount.column)] === null;
    if (theirs === null) fates.set(at, { is: isOut ? 'out' : 'read' });
    else fates.set(at, { is: 'given', by: theirs.sheet, as: otherAmount(row, theirs) });
  }
  const settled = all((one) => fates.get(one) ?? { is: 'left' });
  const own = known.filter((one) => {
    const fate = fates.get(one)?.is;
    return fate === 'read' || fate === 'out';
  });
  if (own.length === 0) return settled;
  const second = read(own, false);
  const isOut = (at: WorthAt): boolean => fates.get(at)?.is === 'out';
  const entry = entryOf(second.reading, { first, values: own, isOut, table, unit });
  return { ...settled, second: { draft: second.draft, reading: entry } };
}

/** Whether a day is still to come, whichever of two it could be. */
function isAhead(text: string, today: string | undefined): boolean {
  const { dayFirst = null, monthFirst = null, period = null } = dateParts(text) ?? {};
  const days = [dayFirst, monthFirst, period].filter((day) => day !== null);
  return today !== undefined && days.length > 0 && days.every((day) => day > today);
}

/**
 * Whether a row that was read on trial is the value of the investment of a payment, on a day that
 * has come. What is one only by its place is the value of today: years ago it can be a sale.
 */
function isValueOf({ values, findings }: BookReadRow, at: Placed, today?: string): boolean {
  const day = values.asOf ?? null;
  const { of, isGuess } = at;
  return (
    day !== null &&
    (today === undefined || (isGuess === true ? isOfLastYear(day, today) : day <= today)) &&
    D(values.value ?? '0').gt(0) &&
    ALL_WHOSE.every((field) => (values[field] ?? null) === (of.values[field] ?? null)) &&
    findings.every(({ severity }) => severity !== 'error')
  );
}

/** The amount another sheet gives, where it is not the one under the payments, however it is rounded. */
function otherAmount(own: BookReadRow, theirs: BookReadRow): string | null {
  const [one, other] = [D(own.values.value ?? '0'), D(theirs.values.value ?? '0')];
  return one.minus(other).abs().lte(other.abs().times('0.01')) ? null : other.toFixed(2);
}

/** What was paid in with a payment, by its column, its type or its sign. */
function paidWith({ values }: BookReadRow): ReturnType<typeof D> {
  const { contribution = null, amount = null, flowType = null } = values;
  const isPaidIn =
    flowType === 'flow_type.contribution' || (flowType === null && D(amount ?? '0').isNegative());
  return D(contribution ?? (isPaidIn ? amount : null) ?? '0').abs();
}

/** What a value of our part can hardly be: over ten times what was paid in, or next to nothing. */
const [MANY_TIMES, NEXT_TO_NOTHING] = [10, 1000];

/** A word on the values that are far from what was paid in: of all of a company, or in another unit. */
function saidOfSize(rows: readonly BookReadRow[], payments: readonly BookReadRow[]): BookFinding[] {
  return rows.flatMap((row) => {
    const own = payments.filter((payment) => whoseIs(payment) === whoseIs(row));
    const paid = own.reduce((sum, payment) => sum.plus(paidWith(payment)), D('0'));
    const value = D(row.values.value ?? '0');
    const isFarOver = value.gt(paid.times(MANY_TIMES));
    if (paid.isZero() || !(isFarOver || value.times(NEXT_TO_NOTHING).lt(paid))) return [];
    const what = `Row ${row.row}: ${moneyWords(value.toFixed(2))}`;
    const why = isFarOver
      ? `is more than ${MANY_TIMES} times what was paid in here. Check that it is what our part is worth, and not all of the investment.`
      : 'is less than a thousandth of what was paid in here. Check that it is in the same unit.';
    return [say('value_far_off', 'warning', `${what} ${why}`, null, row.cells.value ?? null)];
  });
}

/** The entry of the values as the sheet has them, from that of the table put together. */
function entryOf(
  { sheet, rows }: ReadOnce,
  {
    first: { sheet: first, rows: payments },
    values,
    isOut,
    table,
    unit,
  }: {
    first: ReadOnce;
    values: readonly Placed[];
    /** Whether a person left a value out. */
    isOut: (at: WorthAt) => boolean;
    table: GridTable;
    unit: BookScale;
  },
): ReadOnce {
  const fields = new Map<string, string>();
  const put = (place: Place | null, field: string): void => {
    if (place !== null) fields.set(columnLetters(place.column), field);
  };
  // A name that stands once over its rows is in the column of the days, and a day is no name.
  for (const { of } of values)
    for (const field of ALL_WHOSE) {
      const place = placeOf(of, field);
      put(place !== null && place.row > table.header ? place : null, field);
    }
  for (const { day, amount } of values) put(day.row === amount.row ? day : null, 'asOf');
  for (const { amount } of values) put(amount, 'value');
  const columns = first.columns.flatMap((column) => {
    const field = fields.get(column.letter) ?? null;
    return field === null ? [] : [{ ...column, field, scale: field === 'value' ? unit : '1' }];
  });
  const from = new Map(first.fixed.map((fact) => [fact.field, fact.from]));
  const isSaid = new Set(first.findings.map(({ message }) => message));
  const what = `It has what the investments on "${first.name}" are worth: that entry has the payments, and this one has our value.`;
  const kept = rows.filter((_, i) => values[i] !== undefined && !isOut(values[i]));
  const out = new Set(values.flatMap((at) => (isOut(at) ? [at.amount.row] : [])));
  return {
    sheet: {
      ...sheet,
      rowCount: kept.length,
      skipped: [...out].map((row) => ({
        row: row + 1,
        reason: REASONS.leftOut,
        text: rowText(table.grid.rows[row] ?? []),
      })),
      confidence: first.confidence === 'sure' ? sheet.confidence : first.confidence,
      headerRow: first.headerRow,
      columns,
      fixed: sheet.fixed.map((fact) => ({ ...fact, from: from.get(fact.field) ?? fact.from })),
      findings: [
        say('second_kind', 'note', what),
        // That nothing names a currency is true of both, and the other sheets are told by it.
        ...sheet.findings.filter(({ code, message }) => code === ASSUMED || !isSaid.has(message)),
        ...saidOfSize(kept, payments),
      ],
    },
    rows: sheet.use ? kept : [],
  };
}

/* ---- What the first entry says of them ---- */

/** What becomes of some values, in a sentence for each fate. */
function sentencesOf(name: string, fates: readonly Fate[]): string {
  const ofFate = <K extends Fate['is']>(is: K): Extract<Fate, { is: K }>[] =>
    fates.filter((one): one is Extract<Fate, { is: K }> => one.is === is);
  const saying = (
    some: readonly Fate[],
    say: (them: string, isOne: boolean) => string,
  ): string[] => {
    if (some.length === 0) return [];
    const isOne = some.length === 1;
    const them = some.length < fates.length ? `${some.length} of them` : isOne ? 'it' : 'them';
    return [say(them, isOne)];
  };
  const [given] = ofFate('given');
  return [
    ...saying(ofFate('read'), (them) => `"${name}" reads ${them}.`),
    ...saying(ofFate('out'), (them) => `You left ${them} out of "${name}".`),
    ...saying(ofFate('waits'), (them, isOne) => {
      const what = isOne ? ['is', 'its'] : ['are', 'their'];
      const [is, own] = what;
      const they = them === 'it' ? 'It' : them === 'them' ? 'They' : upper(them);
      return `${they} ${is} read as an entry of ${own} own once what is asked here is answered.`;
    }),
    ...saying(ofFate('given'), (them, isOne) =>
      isOne && typeof given?.as === 'string'
        ? `"${given.by}" gives ${them} as ${moneyWords(given.as)}, and that is what is read.`
        : `"${given?.by ?? ''}" gives ${them} as well, and ${isOne ? 'it is' : 'they are'} read from there.`,
    ),
    ...saying(ofFate('ahead'), (them, isOne) => {
      const own = isOne ? 'Its day is' : 'Their days are';
      const day = /\d/.test(them) ? `The day of ${them} is` : own;
      return `${day} still to come, so nothing is worth that yet.`;
    }),
    ...saying(
      ofFate('left'),
      (them, isOne) =>
        `Add ${them} on a sheet of ${isOne ? 'its' : 'their'} own, with the investment, the date and the value.`,
    ),
  ].join(' ');
}

/** The words that say how to add what is not read, which the finding of a reader ends with. */
const HOW_TO_ADD = /(?:, so it|\. So it) is not read\. Add th[^.]*\.$/;
const NOT_READ = / (is|are) not read(?=: a return)/;
const asNoPayment = (_words: string, is: string): string =>
  is === 'is' ? ' is no payment' : ' are no payments';
/** What a column that is not read says of itself, where it has nothing but values. */
const COLUMN_NOT_READ = ', is not read: ';

/** The entry of the payments, with what became of the values its lines and its findings are about. */
function sayOf({ sheet, rows }: ReadOnce, { name, values }: Apart<unknown>): ReadOnce {
  const fates = values.map(({ fate }) => fate);
  const isKept = fates.every(({ is }) => is === 'left');
  const isOpen = fates.some(({ is }) => is === 'left' || is === 'waits');
  const inColumn = (cell: string | null): Fate[] => {
    const [letters] = /^[A-Z]+/.exec(cell ?? '') ?? [];
    return values.flatMap(({ at, fate }) =>
      letters === columnLetters(at.amount.column) ? [fate] : [],
    );
  };
  const findings = sheet.findings.map((one): BookFinding => {
    if (one.code === 'value_at_end') {
      const saysHow = HOW_TO_ADD.test(one.message);
      if (saysHow ? isKept : !NOT_READ.test(one.message)) return one;
      const message = isKept
        ? one.message
        : one.message.replace(HOW_TO_ADD, '.').replace(NOT_READ, asNoPayment);
      const severity = isOpen ? one.severity : 'note';
      return { ...one, severity, message: `${message} ${sentencesOf(name, fates)}` };
    }
    const own = inColumn(one.cell);
    const [column, why] = one.message.split(COLUMN_NOT_READ);
    if (own.length === 0 || why === undefined) return one;
    const severity = isOpen ? one.severity : 'note';
    const message = `${column ?? ''}, gives what the investment is worth, and no money that moved.`;
    return { ...one, severity, message: `${message} ${sentencesOf(name, own)}` };
  });
  const skipped = sheet.skipped.map((line) => {
    const own = values.flatMap(({ at, fate }) => (at.amount.row + 1 === line.row ? [fate] : []));
    return LEFT_AS_VALUE.has(line.reason) && own.length > 0
      ? { ...line, reason: `${line.reason} ${sentencesOf(name, own)}` }
      : line;
  });
  return { sheet: { ...sheet, findings, skipped }, rows };
}

/** The parts of a file with their readings, and right after some payments what the investments are worth. */
export function withValuesOfToday<T extends Looked>(
  drafts: readonly T[],
  readings: readonly (ReadOnce | null)[],
  by: WorthReaders<T>,
): { drafts: T[]; read: (ReadOnce | null)[] } {
  const all: { drafts: T[]; read: (ReadOnce | null)[] } = { drafts: [], read: [] };
  const taken = new Set(drafts.map(({ name }) => name));
  /** The entries so far: of two sheets with the same payments the first gives the values. */
  const entries: ReadOnce[] = [];
  for (const [i, draft] of drafts.entries()) {
    const own = readings[i] ?? null;
    // Payments that a person left out are read all the same, to know what stands under them.
    const isOut = own !== null && draft.choice?.use === false;
    const choice = { ...draft.choice, sheet: draft.name, use: true };
    const first = isOut ? by.read({ ...draft, choice }, true) : own;
    const others = [...readings.filter((_, at) => at !== i), ...entries];
    const apart = first === null ? null : apartFrom(draft, first, others, { by, taken });
    all.drafts.push(draft);
    all.read.push(own === null || apart === null || isOut ? own : sayOf(own, apart));
    if (apart?.second === undefined) continue;
    taken.add(apart.name);
    entries.push(apart.second.reading);
    all.drafts.push(apart.second.draft);
    all.read.push(apart.second.reading);
  }
  return all;
}

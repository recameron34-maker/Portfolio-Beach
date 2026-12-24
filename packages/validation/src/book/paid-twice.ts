import { D } from '@pb/calc';
import type { BookFinding, BookSheet } from '@pb/contracts';
import { normalizeName } from '../linking.js';
import { datesIn } from './beside-name.js';
import { isCompanyLike, isFundLike, isNumbered, isVehicleLike } from './contents.js';
import { isSameVehicle, wordsOfName } from './names.js';
import { NO_PAYMENT } from './no-payment.js';
import type { BookReadRow } from './reading.js';
import { REASONS } from './rows.js';
import { listed, moneyWords, say } from './say.js';
import { isOfSheet } from './sheet-words.js';

/*
 * The same payments on two sheets of one file (decision 0041, D51): on the list of all of them and
 * on a page for each deal, in an export and in the statement that was built from it. Both would be
 * offered and both would count. A payment of another sheet with the same day, the same amount and
 * way and the same investment is the same payment, even where the two share no other: a second one
 * that is equal in all four is rarer than one that is written down twice. It is read once, from the
 * sheet that says more of it. Two equal payments on one list stay two.
 *
 * Where only one of the two sheets says whose a payment is, the day and the amount alone tell, and
 * round amounts on the last day of a quarter are common: then all of a sheet has to be on the
 * other, or most of a longer one. Where the names of the two sheets are of two vehicles, which
 * share their deals in halves, nothing is left out.
 */

type Amount = ReturnType<typeof D>;
const ZERO = D('0');

type Way = 'out' | 'in';
/** One amount of a payment. A row can have one for each type. */
interface Part {
  date: string;
  amount: Amount;
  way: Way | null;
  /** The way is read from the sign, which some lists write the other way round. */
  isBySign: boolean;
}
interface Payment {
  row: BookReadRow;
  parts: readonly Part[];
}
interface Standing {
  payment: Payment;
  part: Part;
}
/** A sheet of payments. */
interface List {
  sheet: BookSheet;
  payments: readonly Payment[];
  byDay: ReadonlyMap<string, readonly Standing[]>;
  /** How far its amounts are rounded: 100,000 where they are in millions with one digit, 0 in full. */
  step: Amount;
  /** Its currency is said nowhere, and the one of the book stands in for it. */
  isBookCurrency: boolean;
  /** What it is called, its tab first and then the titles over it, without the days in them. */
  names: readonly string[];
  /** How much it says of each payment, for the one of two sheets that is read. */
  says: number;
  /** A person said that it holds payments. */
  isChosen: boolean;
}
/** A payment, and the one of another sheet that it is. */
interface Same {
  payment: Payment;
  as: Payment;
  /** Both say whose it is. */
  isNamed: boolean;
  /** The amount of the one is that of the other, rounded. */
  isRounded: boolean;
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
  const partOf = (given: unknown, way: Way | null): Part[] => {
    const value = typeof given === 'string' ? D(given) : ZERO;
    const bySign = value.isNegative() ? 'out' : 'in';
    return value.isZero()
      ? []
      : [{ date, amount: value.abs(), way: way ?? bySign, isBySign: way === null }];
  };
  const columns = BY_COLUMN.flatMap(([field, way]) => partOf(values[field], way));
  if (columns.length > 0) return columns;
  return partOf(amount, flowType === null ? null : OUT.has(String(flowType)) ? 'out' : 'in');
}

const textOf = ({ row: { values } }: Payment, field: string): string | null => {
  const value = values[field] ?? null;
  return typeof value === 'string' ? value : null;
};
const NAMES = ['company', 'fund'] as const;
const nameOf = (payment: Payment): string | null =>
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

function listOf(sheet: BookSheet, rows: readonly BookReadRow[], input: PaidTwiceInput): List {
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
    isChosen: input.isChosen(sheet.name),
  };
  return { ...list, says: saysOf(list) };
}

/* ---- Names ---- */

/** A name without the days in it, "Wires 15 October 2026", for what else it says. */
function withoutDays(name: string): string {
  const { dates, words } = datesIn(name);
  const own = new Set(dates.flatMap(({ text }) => text.split(' ')));
  return own.size === 0 ? name : words.filter((word) => !own.has(word)).join(' ');
}

/**
 * Whether one name is the other, written shorter: "Cedar" for "Trial Cedar Holdings". A letter or
 * a number more makes it a sister: "Fund VI" is not "Fund VI-A".
 */
function isSameName(one: string, other: string): boolean {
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
const isKnownOn = (name: string, { payments }: List): boolean =>
  isOfSheet(name) ||
  NEW_TAB.test(name) ||
  payments.some((payment) =>
    [...NAMES, 'vehicle', 'client'].some((field) => {
      const own = textOf(payment, field);
      return own !== null && isSameName(name, own);
    }),
  );

const isVehicle = (name: string): boolean => isVehicleLike(name) || isNumbered(name);
/**
 * Whether two lists are of two vehicles, by what their tabs are called: "Co-Invest I" beside
 * "Co-Invest II". "maybe" where only one has a name, or the names could be of anything.
 */
function areSisters(list: List, other: List): 'yes' | 'maybe' | 'no' {
  const own = list.names.slice(0, 1).find((name) => !isKnownOn(name, other));
  const another = other.names.slice(0, 1).find((name) => !isKnownOn(name, list));
  if (own !== undefined && another !== undefined) {
    if (isSameName(own, another)) return 'no';
    return isVehicle(own) && isVehicle(another) ? 'yes' : 'maybe';
  }
  return [own, another].some((name) => name !== undefined && isVehicle(name)) ? 'maybe' : 'no';
}
/** Whether a list that names nobody is called by a name that is not on the other. */
const isOfAnother = ({ names: [tab, ...titles] }: List, other: List): boolean =>
  (tab !== undefined && !isKnownOn(tab, other)) ||
  titles.some(
    (title) =>
      (isCompanyLike(title) || isFundLike(title) || isVehicleLike(title)) &&
      !isKnownOn(title, other),
  );

/* ---- The same payment ---- */

/** Whether two payments of one day and one amount can be one, and whether both say whose it is. */
function sameness(
  [one, list]: [Payment, List],
  [other, on]: [Payment, List],
): 'named' | 'open' | null {
  const both = (field: string): [string | null, string | null] => [
    textOf(one, field),
    textOf(other, field),
  ];
  const [vehicle, second] = both('vehicle');
  if (vehicle !== null && second !== null && !isSameVehicle(vehicle, second)) return null;
  // What a client pays in is another payment than what the vehicle pays on.
  const [client, partner] = both('client');
  if (client !== partner && (client === null || partner === null || !isSameName(client, partner)))
    return null;
  const [currency, foreign] = both('currency');
  if (currency !== foreign && !list.isBookCurrency && !on.isBookCurrency) return null;

  const [number, id] = both('investmentNumber');
  const pairs = NAMES.map(both).filter(([a, b]) => a !== null && b !== null);
  if (pairs.length > 0)
    return pairs.every(([a, b]) => isSameName(a ?? '', b ?? '')) ? 'named' : null;
  const [name, called] = [nameOf(one), nameOf(other)];
  if (name !== null && called !== null) return isSameName(name, called) ? 'named' : null;
  if (number !== null && id !== null)
    return normalizeName(number) === normalizeName(id) ? 'named' : null;
  if (name === null && called === null) return number === null && id === null ? null : 'open';
  // The page of a deal can say whose it is in its tab alone.
  const isCalled = ({ names }: List, who: string): boolean =>
    names.some((words) => !isOfSheet(words) && isSameName(words, who));
  return isCalled(name === null ? list : on, name ?? called ?? '') ? 'named' : 'open';
}

const isEqual = (one: Amount, other: Amount): boolean => one.eq(other);

/** The payments of a list that stand on another one as well, each with the one it is. */
function sameOn(list: List, other: List, isTurned: boolean): Same[] {
  const half = (list.step.gt(other.step) ? list.step : other.step).div(2);
  const isNear = (one: Amount, two: Amount): boolean => one.minus(two).abs().lte(half);
  const isSameWay = (one: Part, two: Part): boolean =>
    one.way === null ||
    two.way === null ||
    (one.way === two.way) !== (isTurned && (one.isBySign || two.isBySign));
  const taken = new Set<Part>();
  const found = new Map<Payment, Same>();
  const look = (wanted: 'named' | 'open', isSame: typeof isEqual): void => {
    for (const payment of list.payments) {
      if (found.has(payment)) continue;
      const partners: Standing[] = [];
      for (const part of payment.parts) {
        const partner = other.byDay
          .get(part.date)
          ?.find(
            (one) =>
              !taken.has(one.part) &&
              partners.every((known) => known.part !== one.part) &&
              isSame(part.amount, one.part.amount) &&
              isSameWay(part, one.part) &&
              sameness([payment, list], [one.payment, other]) === wanted,
          );
        if (partner !== undefined) partners.push(partner);
      }
      const [first] = partners;
      if (first === undefined || partners.length < payment.parts.length) continue;
      for (const { part } of partners) taken.add(part);
      const isRounded = isSame !== isEqual;
      found.set(payment, { payment, as: first.payment, isNamed: wanted === 'named', isRounded });
    }
  };
  // Those that both name come first, so that one without a name takes what is left of a day.
  for (const wanted of ['named', 'open'] as const) {
    look(wanted, isEqual);
    if (!half.isZero()) look(wanted, isNear);
  }
  return [...found.values()];
}

/** How many payments without a name on one side have to be the same before they are taken for it. */
const FEW = 3;
const isMost = (count: number, of: number): boolean => count * 2 >= of;

/** Which of the payments two lists share are left out of the first, and which are only pointed out. */
function judge(list: List, other: List): { left: Same[]; said: Same[] } {
  // One list writes what is paid as negative, and the next what is received.
  const [straight, turned] = [sameOn(list, other, false), sameOn(list, other, true)];
  const same = turned.length > straight.length ? turned : straight;
  if (same.length === 0) return { left: [], said: [] };
  const sisters = areSisters(list, other);
  const [isAll, isMuch] = [
    same.length === list.payments.length && same.length > 1,
    same.length >= FEW && isMost(same.length, list.payments.length),
  ];
  const open = same.find((one) => !one.isNamed);
  const [bare, named] =
    open !== undefined && nameOf(open.payment) !== null ? [other, list] : [list, other];
  const isOpenTaken = (isAll || isMuch) && !isOfAnother(bare, named);

  const [left, said]: [Same[], Same[]] = [[], []];
  for (const one of same) {
    const isWithoutVehicle = [one.payment, one.as].some(
      (payment) => textOf(payment, 'vehicle') === null,
    );
    if (isWithoutVehicle && sisters === 'yes') continue;
    const isOne =
      (one.isNamed || isOpenTaken) &&
      !(isWithoutVehicle && sisters === 'maybe') &&
      // The currency that one of the two says would be lost with it.
      textOf(one.payment, 'currency') === textOf(one.as, 'currency');
    (isOne ? left : said).push(one);
  }
  return { left, said };
}

/* ---- What becomes of them ---- */

export const PAID_TWICE = 'paid_twice';

const sheetsOf = (same: readonly Same[]): string[] => [
  ...new Set(same.map(({ as }) => as.row.sheet)),
];
/** Of how many payments something is said, and where they stand as well. */
function standOn(same: readonly Same[], of: number): string {
  const count = same.length;
  const all = of === 1 ? 'Its payment' : `Its ${of} payments`;
  const who = count === of ? all : `${count} of its ${of} payments`;
  const amounts = `${count === 1 ? 'amount' : 'amounts'}${same.some((one) => one.isRounded) ? ' but for rounding' : ''}`;
  const sheets = listed(sheetsOf(same).map((name) => `"${name}"`));
  return `${who} ${count === 1 ? 'stands' : 'stand'} on ${sheets} as well, with the same ${count === 1 ? 'day' : 'days'} and ${amounts}`;
}

/** What is asked of a sheet, without what no row of it lacks any more. */
const stillAsked = ({ needs }: BookSheet, rows: readonly BookReadRow[]): BookSheet['needs'] =>
  needs.filter(
    ({ field }) =>
      !rows.some(({ values }) => field in values) ||
      rows.some(({ values }) => (values[field] ?? null) === null),
  );

interface Judged {
  left: readonly Same[];
  said: readonly Same[];
  rest: readonly BookReadRow[];
  /** What is said besides. */
  more: readonly BookFinding[];
}

/** The sheets and the rows of a file with each payment read once. */
export function withoutRepeats(input: PaidTwiceInput): {
  sheets: BookSheet[];
  rows: BookReadRow[];
} {
  const rowsOf = new Map<string, BookReadRow[]>();
  for (const row of input.rows)
    if (row.kind === 'cash_flow') rowsOf.set(row.sheet, [...(rowsOf.get(row.sheet) ?? []), row]);
  const lists = input.sheets
    .flatMap((sheet) => {
      const own = sheet.use && sheet.kind === 'cash_flow' ? (rowsOf.get(sheet.name) ?? []) : [];
      const list = listOf(sheet, own, input);
      return list.payments.length === 0 ? [] : [list];
    })
    .sort((a, b) => b.says - a.says || b.payments.length - a.payments.length);

  const kept: List[] = [];
  const changed = new Map<string, BookSheet>();
  const gone = new Set<BookReadRow>();
  for (const list of lists) {
    const [left, said]: [Same[], Same[]] = [[], []];
    for (const other of kept) {
      const known = new Set([...left, ...said].map(({ payment }) => payment));
      const payments = list.payments.filter((payment) => !known.has(payment));
      if (payments.length === 0) break;
      const found = judge({ ...list, payments }, other);
      const isRead = list.isChosen || other.isChosen;
      left.push(...(isRead ? [] : found.left));
      said.push(...found.said, ...(isRead ? found.left : []));
    }
    for (const { payment } of left) gone.add(payment.row);
    const rest = (rowsOf.get(list.sheet.name) ?? []).filter((row) => !gone.has(row));
    if (left.length > 0 || said.length > 0) {
      const more = slipsIn(list, kept, left);
      changed.set(list.sheet.name, entryOf(list, { left, said, rest, more }, input));
    }
    if (rest.length > 0) kept.push(listOf(list.sheet, rest, input));
  }
  return {
    sheets: input.sheets.map((sheet) => changed.get(sheet.name) ?? sheet),
    rows: input.rows.filter((row) => !gone.has(row)),
  };
}

/** Payments of a sheet that is on another almost in full, where the two give another amount. */
function slipsIn(list: List, kept: readonly List[], left: readonly Same[]): BookFinding[] {
  if (left.length < 2 || !isMost(left.length, list.payments.length)) return [];
  const [own, theirs] = [
    new Set(left.map(({ payment }) => payment)),
    new Set(left.map(({ as }) => as)),
  ];
  return list.payments.flatMap((payment) => {
    const [part] = payment.parts;
    if (own.has(payment) || part === undefined) return [];
    for (const other of kept) {
      const near = other.byDay
        .get(part.date)
        ?.find(
          (one) =>
            !theirs.has(one.payment) &&
            sameness([payment, list], [one.payment, other]) === 'named' &&
            (part.way === null || one.part.way === null || part.way === one.part.way),
        );
      if (near === undefined) continue;
      const [here, there] = [part, near.part].map(({ amount }) => moneyWords(amount.toFixed(2)));
      const message = `Row ${payment.row.row} has ${here ?? ''} where row ${near.payment.row.row} of "${near.payment.row.sheet}" has ${there ?? ''}, for the same investment on the same day. Both are read: if one of the two is a slip, leave that row out.`;
      return [say(PAID_TWICE, 'warning', message)];
    }
    return [];
  });
}

/** Rows that are no payment for a reason of their own, which a sheet that is left out still says. */
const ON_ITS_OWN: ReadonlySet<string> = new Set([REASONS.valueAtDate, NO_PAYMENT.atTheEnd]);

/** The entry of a sheet whose payments, or some of them, stand on another as well. */
function entryOf(
  { sheet, payments, step }: List,
  { left, said, rest, more }: Judged,
  { lineOf, leave }: PaidTwiceInput,
): BookSheet {
  const findings = [...more];
  if (said.length > 0) {
    const [they, them] = said.length === 1 ? ['it is', 'it'] : ['they are', 'them'];
    const message = `${standOn(said, payments.length)}, and both are read. If ${they} the same, leave ${them} out on one of the two.`;
    findings.push(say(PAID_TWICE, 'warning', message));
  }
  if (left.length === 0) return { ...sheet, findings: [...sheet.findings, ...findings] };

  for (const { payment } of left) leave(sheet.name, payment.row.row);
  const stand = standOn(left, payments.length);
  const isOne = left.length === 1;
  const isInFull = step.isZero() && left.some((one) => one.isRounded);
  const rounded = isInFull ? ' The amounts are in full here, and rounded there.' : '';
  if (rest.length === 0) {
    const [are, own] = isOne
      ? ['it is', 'it is a payment of its own']
      : ['they are', 'they are payments of their own'];
    const message = `${stand}, so ${are} read once, from there.${rounded} If ${own}, say that this sheet holds cash flows.`;
    // Where only the days and the amounts tell, or the exact amount is lost, it is worth a look.
    const isSure = left.every((one) => one.isNamed) && rounded === '';
    return {
      ...sheet,
      use: false,
      confidence: 'sure',
      columns: sheet.columns.map((column) => ({ ...column, field: null })),
      fixed: [],
      needs: [],
      skipped: [],
      totals: [],
      findings: [
        say(PAID_TWICE, isSure ? 'note' : 'warning', message),
        ...sheet.skipped
          .filter(({ reason }) => ON_ITS_OWN.has(reason))
          .map(({ row, reason }) =>
            say(PAID_TWICE, 'note', `Row ${row} is not read either. ${reason}`),
          ),
      ],
    };
  }
  const read = new Set(rest.map(({ row }) => row));
  const lines = new Map(left.map((one) => [one.payment.row.row, one.as.row]));
  for (const row of read) lines.delete(row);
  return {
    ...sheet,
    needs: stillAsked(sheet, rest),
    skipped: [
      ...sheet.skipped,
      ...[...lines].map(([row, as]) => ({
        row,
        reason: `It stands on "${as.sheet}" as well, in row ${as.row}, and is read once, from there.`,
        text: lineOf(sheet.name, row),
      })),
    ].sort((a, b) => a.row - b.row),
    findings: [
      ...sheet.findings,
      say(
        PAID_TWICE,
        rounded === '' ? 'note' : 'warning',
        `${stand}, and ${isOne ? 'is' : 'are'} read once, from there.${rounded}`,
      ),
      ...findings,
    ],
    rowCount: sheet.rowCount - lines.size,
  };
}

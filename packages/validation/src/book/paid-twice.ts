import type { BookFinding, BookSheet } from '@pb/contracts';
import { daysApart } from './days-apart.js';
import { NO_PAYMENT } from './no-payment.js';
import { sumsOn } from './paid-in-parts.js';
import type { Sum } from './paid-in-parts.js';
import {
  areSisters,
  isOfAnother,
  isSameWay,
  listsOf,
  nameOf,
  samenessOf,
  textOf,
} from './payment-lists.js';
import type { Amount, List, PaidTwiceInput, Part, Payment, Standing } from './payment-lists.js';
import type { BookReadRow } from './reading.js';
import { REASONS } from './rows.js';
import { listed, moneyWords, say } from './say.js';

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

/** A payment, and the one of another sheet that it is. */
interface Same {
  payment: Payment;
  as: Payment;
  /** Both say whose it is. */
  isNamed: boolean;
  /** The amount of the one is that of the other, rounded. */
  isRounded: boolean;
}

const isEqual = (one: Amount, other: Amount): boolean => one.eq(other);

/** The payments of a list that stand on another one as well, each with the one it is. */
function sameOn(list: List, other: List, isTurned: boolean): Same[] {
  const half = (list.step.gt(other.step) ? list.step : other.step).div(2);
  const isNear = (one: Amount, two: Amount): boolean => one.minus(two).abs().lte(half);
  const sameness = samenessOf(list, other);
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
              isSameWay(part, one.part, isTurned) &&
              sameness(payment, one.payment) === wanted,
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

/** The same of payments whose parts are on other sheets. */
function inParts(sums: readonly Sum[], of: number): string {
  const count = sums.length;
  const all = of === 1 ? 'Its payment' : `Its ${of} payments`;
  const who = count === of ? all : `${count} of its ${of} payments`;
  const on = new Set(sums.flatMap(({ parts }) => parts.map(({ row }) => row.sheet)));
  return `${who} ${count === 1 ? 'stands' : 'stand'} in parts on ${listed([...on].map((name) => `"${name}"`))}, which add up to ${count === 1 ? 'it' : 'them'}`;
}
/** So many rows are named for the parts of one payment. */
const ROWS_SAID = 6;
/** Where the parts of a payment are: "rows 3 and 4 of "Detail"". */
function placesOf({ parts }: Sum): string {
  const on = new Map<string, Set<number>>();
  for (const { row } of parts) on.set(row.sheet, (on.get(row.sheet) ?? new Set()).add(row.row));
  if ([...on.values()].reduce((sum, rows) => sum + rows.size, 0) > ROWS_SAID)
    return `${parts.length} payments on ${listed([...on.keys()].map((name) => `"${name}"`))} add`;
  const places = [...on].map(
    ([name, rows]) =>
      `${rows.size === 1 ? 'row' : 'rows'} ${listed([...rows].map(String))} of "${name}"`,
  );
  const isOne = on.size === 1 && [...on.values()].every(({ size }) => size === 1);
  return `${listed(places)} ${isOne ? 'adds' : 'add'}`;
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
  /** The payments whose parts are on other sheets, in the same two. */
  sums: { left: readonly Sum[]; said: readonly Sum[] };
  rest: readonly BookReadRow[];
  /** What is said besides. */
  more: readonly BookFinding[];
}

/** The sheets and the rows of a file with each payment read once. */
export function withoutRepeats(input: PaidTwiceInput): {
  sheets: BookSheet[];
  rows: BookReadRow[];
} {
  const listOf = listsOf(input);
  const rowsOf = new Map<string, BookReadRow[]>();
  for (const row of input.rows)
    if (row.kind === 'cash_flow') rowsOf.set(row.sheet, [...(rowsOf.get(row.sheet) ?? []), row]);
  const lists = input.sheets
    .flatMap((sheet) => {
      const own = sheet.use && sheet.kind === 'cash_flow' ? (rowsOf.get(sheet.name) ?? []) : [];
      const list = listOf(sheet, own);
      return list.payments.length === 0 ? [] : [list];
    })
    .sort((a, b) => b.says - a.says || b.payments.length - a.payments.length);

  const kept: List[] = [];
  const gone = new Set<BookReadRow>();
  const twice = new Map<string, { left: Same[]; said: Same[]; before: ReadonlySet<string> }>();
  const restOf = ({ sheet }: List): BookReadRow[] =>
    (rowsOf.get(sheet.name) ?? []).filter((row) => !gone.has(row));
  for (const list of lists) {
    const [left, said]: [Same[], Same[]] = [[], []];
    for (const other of kept) {
      const known = new Set([...left, ...said].map(({ payment }) => payment));
      const payments = list.payments.filter((payment) => !known.has(payment));
      if (payments.length === 0) break;
      const found = judge({ ...list, payments }, other);
      left.push(...(list.isChosen ? [] : found.left));
      said.push(...found.said, ...(list.isChosen ? found.left : []));
    }
    for (const { payment } of left) gone.add(payment.row);
    twice.set(list.sheet.name, {
      left,
      said,
      before: new Set(kept.map(({ sheet }) => sheet.name)),
    });
    const rest = restOf(list);
    if (rest.length > 0) kept.push(listOf(list.sheet, rest));
  }

  const both = new Set(
    [...twice.values()].flatMap(({ said }) =>
      said.flatMap(({ payment, as }) => [payment.row, as.row]),
    ),
  );
  const { read, sums } = withoutSums(kept, both, (row) => gone.add(row));
  const changed = new Map(
    lists.flatMap((list): [string, BookSheet][] => {
      const { name } = list.sheet;
      const { left = [], said = [], before = new Set<string>() } = twice.get(name) ?? {};
      const own = sums.get(name) ?? { left: [], said: [] };
      const others = read.filter(({ sheet }) => before.has(sheet.name));
      const known = new Set([
        ...[...left, ...said].flatMap(({ payment, as }) => [payment.row, as.row]),
        ...[...own.left, ...own.said].flatMap(({ payment, parts }) =>
          [payment, ...parts].map(({ row }) => row),
        ),
      ]);
      const isKnown = (row: BookReadRow): boolean => known.has(row);
      const more = [
        ...(left.length > 1 && isMost(left.length, list.payments.length)
          ? slipsIn(list, others, isKnown)
          : []),
        ...daysApart(list, others, isKnown, PAID_TWICE),
      ];
      if ([left, said, own.left, own.said, more].every(({ length }) => length === 0)) return [];
      const judged = { left, said, sums: own, rest: restOf(list), more };
      return [[name, entryOf(list, judged, input)]];
    }),
  );
  return {
    sheets: input.sheets.map((sheet) => changed.get(sheet.name) ?? sheet),
    rows: input.rows.filter((row) => !gone.has(row)),
  };
}

type Sums = ReturnType<typeof sumsOn>;
/**
 * The lists without the payments whose parts are on others. Once such a part is itself left out
 * for its own parts, those are the ones to add up, so it is looked again until nothing is found.
 */
function withoutSums(
  lists: readonly List[],
  known: ReadonlySet<BookReadRow>,
  leave: (row: BookReadRow) => void,
): { read: List[]; sums: Map<string, Sums> } {
  let read = [...lists];
  const sums = new Map<string, Sums>();
  for (let isNew = true; isNew;) {
    isNew = false;
    for (const { sheet } of lists) {
      const list = read.find((one) => one.sheet === sheet);
      if (list === undefined) continue;
      const others = read.filter((one) => one !== list);
      const found = sumsOn(list, others, (row) => known.has(row));
      sums.set(sheet.name, {
        left: [...(sums.get(sheet.name)?.left ?? []), ...found.left],
        said: found.said,
      });
      if (found.left.length === 0) continue;
      isNew = true;
      const left = new Set(found.left.map(({ payment }) => payment));
      for (const { row } of left) leave(row);
      const payments = list.payments.filter((payment) => !left.has(payment));
      const byDay = new Map(
        [...list.byDay].map(([day, all]) => [day, all.filter(({ payment }) => !left.has(payment))]),
      );
      read = read.flatMap((one) =>
        one !== list ? one : payments.length === 0 ? [] : { ...one, payments, byDay },
      );
    }
  }
  return { read, sums };
}

/** Payments of a sheet that is on another almost in full, where the two give another amount. */
function slipsIn(
  list: List,
  kept: readonly List[],
  isKnown: (row: BookReadRow) => boolean,
): BookFinding[] {
  const sameness = new Map(kept.map((other) => [other, samenessOf(list, other)]));
  return list.payments.flatMap((payment) => {
    const [part] = payment.parts;
    if (isKnown(payment.row) || part === undefined) return [];
    for (const other of kept) {
      const near = other.byDay
        .get(part.date)
        ?.find(
          (one) =>
            !isKnown(one.payment.row) &&
            sameness.get(other)?.(payment, one.payment) === 'named' &&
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
  { left, said, sums, rest, more }: Judged,
  { lineOf, leave }: PaidTwiceInput,
): BookSheet {
  const findings = [...more];
  if (said.length > 0) {
    const [they, them] = said.length === 1 ? ['it is', 'it'] : ['they are', 'them'];
    const message = `${standOn(said, payments.length)}, and both are read. If ${they} the same, leave ${them} out on one of the two.`;
    findings.push(say(PAID_TWICE, 'warning', message));
  }
  if (sums.said.length > 0) {
    const [they, them] = sums.said.length === 1 ? ['it is', 'it'] : ['they are', 'them'];
    const message = `${inParts(sums.said, payments.length)}, and all of it is read. If ${they} the same money, leave ${them} out on one of the sheets.`;
    findings.push(say(PAID_TWICE, 'warning', message));
  }
  const all = [...left, ...sums.left];
  if (all.length === 0) return { ...sheet, findings: [...sheet.findings, ...findings] };

  for (const { payment } of all) leave(sheet.name, payment.row.row);
  const stand = [
    ...(left.length === 0 ? [] : [standOn(left, payments.length)]),
    ...(sums.left.length === 0 ? [] : [inParts(sums.left, payments.length)]),
  ].join(', and ');
  const isOne = all.length === 1;
  const isInFull = step.isZero() && all.some((one) => one.isRounded);
  const rounded = isInFull ? ' The amounts are in full here, and rounded there.' : '';
  if (rest.length === 0) {
    const [are, own] = isOne
      ? ['it is', 'it is a payment of its own']
      : ['they are', 'they are payments of their own'];
    const message = `${stand}, so ${are} read once, from there.${rounded} If ${own}, say that this sheet holds cash flows.`;
    // Where only the days and the amounts tell, or the exact amount is lost, it is worth a look.
    const isSure = left.every(({ isNamed }) => isNamed) && rounded === '';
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
  const lines = new Map([
    ...left.map(({ payment, as: { row } }): [number, string] => [
      payment.row.row,
      `It stands on "${row.sheet}" as well, in row ${row.row}, and is read once, from there.`,
    ]),
    ...sums.left.map((sum): [number, string] => [
      sum.payment.row.row,
      `It is what ${placesOf(sum)} up to, and is read once, from there.`,
    ]),
  ]);
  for (const row of read) lines.delete(row);
  return {
    ...sheet,
    needs: stillAsked(sheet, rest),
    skipped: [
      ...sheet.skipped,
      ...[...lines].map(([row, reason]) => ({ row, reason, text: lineOf(sheet.name, row) })),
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

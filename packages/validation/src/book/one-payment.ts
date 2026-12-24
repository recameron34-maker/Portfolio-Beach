import { D } from '@pb/calc';
import type { BookKind } from '@pb/contracts';
import { placeOf, placesOf } from './columns.js';
import type { Contents } from './contents.js';
import { RUNNING } from './heading-words.js';
import { fieldsOfHeading, headingKey, readHeading } from './headings.js';
import { amountIn } from './ledger-form.js';
import { isValueNow } from './ledger-lines.js';
import { isTick } from './no-amounts.js';
import type { ColumnUse } from './recognize.js';
import type { GridTable } from './table.js';

/*
 * One payment in several columns (decision 0041, D7 and D51). A notice splits its amount, and so
 * do the lists made from it: equity, fees and "Total call"; return of capital, gain, income and
 * "Net received"; what was called and what was paid. Each of these headings can be a payment of
 * its own, and read so, the fee is paid twice. The cells tell: where one column adds up the ones
 * beside it on every line, they are one payment, and it is read once. Its parts are read where
 * they are of different sorts, a call and its fee, and the total where they are not.
 */

type Amount = ReturnType<typeof D>;
type Flow = 'contribution' | 'distribution' | 'recallable' | 'fee' | 'expense';

const keysOf = (words: string): ReadonlySet<string> => new Set(words.split('|').map(headingKey));

/** What the parts of a call or a distribution are called on notices, where the lists of headings do not have it. */
const PARTS: readonly (readonly [Flow, ReadonlySet<string>])[] = [
  [
    'contribution',
    keysOf(
      'equity|investment|for investment|new investment|follow on|follow on investment|capital|purchase price|cost of investment|portfolio investment|underlying investment|working capital|reserve|loan|deal|principal',
    ),
  ],
  [
    'fee',
    keysOf(
      'mgmt fee|closing fee|transaction fee|arrangement fee|monitoring fee|admin fee|administration fee|sponsor fee|deal fee|advisory fee|performance fee|fee and carry',
    ),
  ],
  [
    'expense',
    keysOf(
      'cost|other cost|org cost|organisational cost|organizational cost|org expense|organisational expense|deal cost|transaction cost|legal cost|legal|fund cost|partnership cost|broken deal cost|operating expense|tax|other expense',
    ),
  ],
  [
    'distribution',
    keysOf(
      'roc|return of capital|return of cost|lt gain|st gain|ltcg|stcg|long term gain|short term gain|long term capital gain|short term capital gain|gain|capital gain|realized gain|realised gain|realized gl|profit|income|ordinary income|dividend|interest|qualified dividend',
    ),
  ],
];
/** What is taken off a payment before the money moves, whether or not it is written with a minus. */
const TAKEN_OFF =
  /\b(?:tax|taxes|withheld|withholding|wht|less|minus|deducted|deduction|offset|netted|carry|carried)\b/;
/** The words of these that say nothing of what is taken off: "Less: distribution". */
const ONLY_TAKES = /\b(?:less|minus|deducted|offset|netted|gross|against)\b/g;
/** What is still to be paid of a call, which is no payment yet. */
const NOT_YET = /\b(?:outstanding|open|unpaid|remaining|overdue|left|balance|shortfall|unfunded)\b/;
/** The money moved, and was not only called for. */
const HAS_MOVED = /\b(?:paid|funded|wired|wire|sent|settlement|remitted|transferred|received)\b/;
const FLOWS: ReadonlySet<string> = new Set<Flow>([
  'contribution',
  'distribution',
  'recallable',
  'fee',
  'expense',
]);
const isFlow = (field: string | null): field is Flow => field !== null && FLOWS.has(field);

/* ---- The amounts of the lines ---- */

/** The amounts of some columns on each line that has any, by the place of the column among them. */
function linesOf(table: GridTable, columns: readonly ColumnUse[]): (Amount | null)[][] {
  const { grid, header, end, repeats } = table;
  const lines: (Amount | null)[][] = [];
  for (let row = header + 1; row < end; row += 1) {
    if (repeats.has(row)) continue;
    const amounts = columns.map(({ column }) => {
      const amount = amountIn(grid.rows[row]?.[column.index]);
      return amount === null ? null : D(amount);
    });
    if (amounts.some((amount) => amount !== null && !amount.isZero())) lines.push(amounts);
  }
  return lines;
}

const NOUGHT: Amount = D('0');
/** Whether two amounts are the same but for the rounding of the parts of a sum. */
function isSame(one: Amount, other: Amount): boolean {
  const away = one.minus(other).abs();
  const isLarge = one.abs().gte('10000');
  // "12.4" can be 8.1 and 4.2 with the rest rounded away; whole small numbers have none to lose.
  return away.isZero() || away.lte(isLarge ? '1' : one.decimalPlaces() > 0 ? '0.1' : '0');
}

/** A heading of days. Without it 42500 is an amount, though a workbook also keeps a day so. */
const OF_DAYS = /\b(?:date|day|on|when)\b/;
/** Whether a column holds amounts of money: numbers, and no shares, years or counts of the rows. */
function holdsMoney(
  { field, column: { heading } }: ColumnUse,
  { filled, numbers, years, dates, counting }: Contents,
): boolean {
  if (filled === 0 || numbers * 2 <= filled || years * 2 >= filled) return false;
  const areDays = dates * 2 >= filled && (field === 'date' || OF_DAYS.test(heading.key));
  return !areDays && !counting && !heading.percent;
}

/* ---- The number of a call ---- */

/** What is counted, over its number: "Call" over 1, 2, 3. */
const COUNTED = keysOf(
  'call|capital call|drawdown|draw|distribution|dist|notice|contribution|payment|wire|closing|tranche|instalment|installment|funding|round',
);
export const NUMBERS_THEM = 'it numbers the calls or the payments, and is no amount';
const LAST_NUMBER = 200;
/**
 * Whether a column headed "Call" holds which call each line is: small whole numbers beside amounts
 * that are far larger, or numbers that go up by one from line to line.
 */
export function numbersThem(
  table: GridTable,
  at: number,
  key: string,
  contentsOf: ReadonlyMap<number, Contents>,
): boolean {
  const own = contentsOf.get(at);
  if (!COUNTED.has(key) || own === undefined || own.filled === 0) return false;
  if (own.numbers !== own.filled) return false;
  // A nought is an amount: no call has that number.
  const isCount = (text: string): boolean =>
    /^[1-9]\d{0,2}$/.test(text) && Number(text) <= LAST_NUMBER;
  if (![...own.texts].every(isCount)) return false;
  const { grid, header, end, repeats } = table;
  let [largest, before, steps, pairs, others] = [0, NaN, 0, 0, false];
  for (let row = header + 1; row < end; row += 1) {
    const cells = grid.rows[row] ?? [];
    const text = cells[at]?.text.trim() ?? '';
    if (repeats.has(row) || !isCount(text)) continue;
    for (const [index, { numbers, filled }] of contentsOf) {
      const amount = index === at || numbers * 2 <= filled ? null : amountIn(cells[index]);
      if (amount === null || cells[index]?.percent === true) continue;
      others = true;
      largest = Math.max(largest, D(amount).abs().toNumber());
    }
    const number = Number(text);
    if (!Number.isNaN(before)) {
      pairs += 1;
      if (number === before + 1 || (number === 1 && before >= 1)) steps += 1;
    }
    before = number;
  }
  const most = Math.max(...[...own.texts].map(Number));
  return others && (largest >= most * 1000 || (pairs >= 2 && steps * 5 >= pairs * 4));
}

/** Whether the cells under what could be an amount only say yes or no: "Recallable" over Y and N. */
export const areTicks = ({ filled, numbers, texts }: Contents): boolean =>
  filled > 0 && numbers === 0 && [...texts].every(isTick);

/* ---- A running total ---- */

export const NET_OF_BOTH = 'it is the net of the columns beside it';
export const WHAT_IS_LEFT = 'it is what is left after each line, and each line is recorded';
type Running = 'adds' | 'takes';

/**
 * Whether one column is what the lines of another, or of money paid less money back, come to so
 * far, or what is left after each of them.
 */
function runsOver(
  lines: readonly (Amount | null)[][],
  at: number,
  by: (line: readonly (Amount | null)[]) => Amount,
): Running | null {
  let before: Amount | null = null;
  let moved = 0;
  const ways = new Set<Running>();
  for (const line of lines) {
    const now = line[at] ?? null;
    const step = by(line);
    if (now === null || (before === null && step.isZero())) return null;
    if (before !== null) {
      const adds = isSame(now, before.plus(step));
      const takes = isSame(now, before.minus(step));
      // A list of several funds begins again with each, and a total under it comes to the same.
      if (!adds && !takes && !isSame(now.abs(), step.abs())) return null;
      if ((adds || takes) && !step.isZero() && !before.isZero()) {
        moved += 1;
        ways.add(adds ? 'adds' : 'takes');
      }
    }
    before = now;
  }
  const [way] = ways;
  return moved >= 2 && ways.size === 1 ? (way ?? null) : null;
}

/** Leaves the columns that add up the lines so far, whatever they are called: "Net invested". */
function leaveRunning(table: GridTable, money: readonly ColumnUse[]): void {
  const lines = linesOf(table, money);
  if (lines.length < 3) return;
  const size = (line: readonly (Amount | null)[], at: number): Amount => (line[at] ?? NOUGHT).abs();
  const left = new Set<number>();
  money.forEach((use, at) => {
    if (use.strength === 'given') return;
    const others = money.flatMap((_, i) => (i === at || left.has(i) ? [] : [i]));
    const alone = others.map((i) => runsOver(lines, at, (line) => line[i] ?? NOUGHT));
    const net = others.flatMap((i) =>
      others.flatMap((j) =>
        i === j ? [] : [runsOver(lines, at, (line) => size(line, i).minus(size(line, j)))],
      ),
    );
    const how = [...alone, ...net].find((way) => way !== null);
    if (how === undefined) return;
    left.add(at);
    leave(use, how === 'adds' ? RUNNING : WHAT_IS_LEFT);
  });
}

/* ---- A total and its parts ---- */

interface Split {
  total: number;
  parts: readonly number[];
}

/** Whether a column is the sum of some others on every line, and at least two of them are in it. */
function addsUp(
  lines: readonly (Amount | null)[][],
  total: number,
  parts: readonly number[],
  signs: readonly number[],
): boolean {
  const used = new Set<number>();
  for (const line of lines) {
    const stated = line[total] ?? null;
    const given = parts.filter((at) => line[at] !== null && line[at]?.isZero() === false);
    if (stated === null || stated.isZero()) {
      if (given.length > 0) return false;
      continue;
    }
    if (given.length === 0) return false;
    let sum = NOUGHT;
    parts.forEach((at, i) => {
      const amount = line[at] ?? NOUGHT;
      sum = signs[i] === -1 ? sum.minus(amount.abs()) : sum.plus(amount);
    });
    if (!isSame(stated, sum) && !isSame(stated.abs(), sum.abs())) return false;
    for (const at of given) used.add(at);
  }
  return used.size > 1;
}

/** The parts of a total among the columns before it, or the ones after it: as many as add up to it. */
function partsOf(
  money: readonly ColumnUse[],
  lines: readonly (Amount | null)[][],
  total: number,
): Split | null {
  const before = money.map((_, at) => at).filter((at) => at < total);
  const after = money.map((_, at) => at).filter((at) => at > total);
  // The shortest that adds up: a column of noughts before it is no part of it.
  const runs = [
    ...before.map((_, from) => before.slice(before.length - 1 - from)),
    ...after.map((_, from) => after.slice(0, from + 1)),
  ].filter((run) => run.length > 1);
  for (const parts of runs) {
    const off = parts.map((at) => (TAKEN_OFF.test(money[at]?.column.heading.key ?? '') ? -1 : 1));
    if (
      addsUp(
        lines,
        total,
        parts,
        parts.map(() => 1),
      )
    )
      return { total, parts };
    if (off.includes(-1) && off.includes(1) && addsUp(lines, total, parts, off))
      return { total, parts };
  }
  return null;
}

/** The sort of money a part is: as it is read, or by the words notices have for it. */
function sortOf({ field, second, column: { heading } }: ColumnUse): Flow | null {
  if (isFlow(field)) return field;
  const bare = headingKey(heading.key.replace(ONLY_TAKES, ' '));
  const named = PARTS.find(([, keys]) => keys.has(heading.key) || keys.has(bare));
  if (named !== undefined) return named[0];
  const other = second?.field ?? null;
  if (isFlow(other)) return other;
  const [match] = fieldsOfHeading('cash_flow', readHeading(bare));
  return isFlow(match?.field ?? null) ? (match?.field as Flow) : null;
}

/** "Net received" beside "Gross" is what came in, and "Total" goes before a column without such a word. */
function isRatherTotal(money: readonly ColumnUse[], { total, parts }: Split): number {
  const says = (at: number, words: RegExp): boolean =>
    words.test(money[at]?.column.heading.key ?? '');
  if (says(total, /\bnet\b/) && parts.some((at) => says(at, /\bgross\b/))) return 3;
  if (says(total, /\bgross\b/) && parts.some((at) => says(at, /\bnet\b/))) return 0;
  return says(total, /\b(?:total|net|amount|all|sum)\b/) ? 2 : 1;
}

/** Which way the money of a column went by its heading; null where that does not say, or is a net. */
function wayOf(use: ColumnUse | undefined): 'in' | 'out' | null {
  if (use === undefined || use.field === 'amount' || /\bnet\b/.test(use.column.heading.key))
    return null;
  const sort = sortOf(use);
  if (sort === null) return null;
  return sort === 'distribution' || sort === 'recallable' ? 'out' : 'in';
}

/**
 * Whether a column that says which way its money went would add up money that went the other way:
 * of a call of 600,000 set off against 2,700,000 paid out, the 600,000 is what was called and the
 * 2,700,000 came back.
 */
function isOtherWay(money: readonly ColumnUse[], { total, parts }: Split): boolean {
  const way = wayOf(money[total]);
  return way !== null && parts.some((at) => ![null, way].includes(wayOf(money[at])));
}

/** Leaves what a list gives as the money that went in less what came back: both are read. */
function leaveNet(money: readonly ColumnUse[], lines: readonly (Amount | null)[][]): void {
  money.forEach((use, at) => {
    if (use.strength === 'given' || wayOf(use) !== null) return;
    const others = money.map((one, i) => (i === at ? null : wayOf(one)));
    const sum = (line: readonly (Amount | null)[], way: 'in' | 'out'): Amount =>
      others.reduce(
        (all, one, i) => (one === way ? all.plus((line[i] ?? NOUGHT).abs()) : all),
        NOUGHT,
      );
    const isOneOfThem = money.some((one, i) => i !== at && sortOf(one) === 'contribution');
    if (!isOneOfThem || !others.includes('out')) return;
    const nets = lines.map((line) => ({
      stated: line[at] ?? NOUGHT,
      net: sum(line, 'in').minus(sum(line, 'out')),
    }));
    const isBoth = lines.some((line) => !sum(line, 'out').isZero());
    const fits = [1, -1].some((sign) =>
      nets.every(({ stated, net }) => isSame(stated, net.times(sign))),
    );
    if (!isBoth || !fits) return;
    // Each column of the two ways is in the net, so each of them is money that moved.
    for (const [i, one] of money.entries())
      if (i !== at && one.field === null && wayOf(one) !== null) {
        Object.assign(one, { field: sortOf(one), strength: one.strength ?? 'weak', reason: null });
        delete one.unknown;
      }
    // It is known for what it is, and speaks against no kind that has money in and money back.
    Object.assign(use, { field: null, reason: NET_OF_BOTH });
    delete use.unknown;
    delete use.also;
  });
}

/** Leaves a column whose money another one has already. */
function leave(use: ColumnUse, reason: string): void {
  Object.assign(use, { field: null, reason, settled: true });
  delete use.unknown;
  delete use.also;
}

/** Settles one total and its parts: the ones that are read, and why the others are not. */
function settle(money: readonly ColumnUse[], { total, parts }: Split, isTyped: boolean): void {
  const whole = money[total];
  const all = parts.flatMap((at) => money[at] ?? []);
  if (whole === undefined) return;
  const read = (use: ColumnUse, field: string): void => {
    if (use.field !== field)
      Object.assign(use, { field, strength: use.strength ?? 'weak', reason: null });
    delete use.unknown;
  };
  const isOpen = ({ column }: ColumnUse): boolean => NOT_YET.test(column.heading.key);
  const paid = all.filter((use) => !isOpen(use));
  if (paid.length === 1 && paid.length < all.length && paid[0] !== undefined) {
    const [one] = paid;
    read(one, sortOf(one) ?? sortOf(whole) ?? 'contribution');
    leave(whole, `${placeOf(one.column)} says how much of it was paid`);
    for (const use of all.filter(isOpen))
      leave(use, 'it is still to be paid, and no money that moved');
    return;
  }
  const sorts = all.map(sortOf);
  const isMixed = new Set(sorts).size > 1 && !sorts.includes(null);
  if (isMixed && !isTyped) {
    all.forEach((use, i) => {
      read(use, sorts[i] ?? 'contribution');
    });
    leave(whole, `it adds up ${placesOf(all.map(({ column }) => column))}, which are read`);
    return;
  }
  const own = isFlow(whole.field) || whole.field === 'amount' ? whole.field : null;
  const [sort = null] = new Set(sorts).size === 1 ? sorts : [];
  read(whole, isTyped ? 'amount' : (own ?? sort ?? 'amount'));
  all.forEach((use, i) => {
    // "SBCI I" beside "SBCI II" is whose it was and no sort of money, so the total needs a look.
    const isOfWhom =
      sorts[i] === null && use.unknown === true && !TAKEN_OFF.test(use.column.heading.key);
    leave(
      use,
      `it is counted in ${placeOf(whole.column)} ("${whole.column.heading.text}"), which is read`,
    );
    if (isOfWhom) use.unknown = true;
  });
}

/* ---- The same money twice ---- */

/** Whether two columns give the same payments: the same amounts, or each in a currency of its own. */
function isSameMoney(
  [one, at]: readonly [ColumnUse, number],
  [other, to]: readonly [ColumnUse, number],
  lines: readonly (Amount | null)[][],
): boolean {
  const [mine, others] = [one.column.heading.currency, other.column.heading.currency];
  const inTwo = mine !== null && others !== null && mine !== others;
  const isGiven = (amount: Amount | null | undefined): boolean => amount?.isZero() === false;
  // What was called and is not paid yet has no money that moved beside it.
  const waits = HAS_MOVED.test(one.column.heading.key);
  let both = 0;
  for (const line of lines) {
    const [here, there] = [line[at] ?? NOUGHT, line[to] ?? NOUGHT];
    if (
      inTwo ? isGiven(here) !== isGiven(there) : !isSame(here, there) && !(waits && here.isZero())
    )
      return false;
    if (isGiven(here) && isGiven(there)) both += 1;
  }
  return both > 0;
}

/** Of two columns that give the same money, the one that says it moved is read, or the first. */
function leaveTwice(money: readonly ColumnUse[], lines: readonly (Amount | null)[][]): void {
  const isPaid = ({ column }: ColumnUse): boolean => HAS_MOVED.test(column.heading.key);
  // The currency of the book was taken first, and the other is a further flow.
  const first = (one: ColumnUse, other: ColumnUse): number =>
    Number(isPaid(other)) - Number(isPaid(one)) ||
    Number(one.also === 'row') - Number(other.also === 'row');
  money.forEach((use, at) => {
    money.forEach((other, to) => {
      if (to <= at || !isFlow(use.field) || use.field !== other.field) return;
      if (use.strength === 'given' || other.strength === 'given') return;
      const pair = [use, at] as const;
      const beside = [other, to] as const;
      if (!isSameMoney(pair, beside, lines) && !isSameMoney(beside, pair, lines)) return;
      const [kept, left] = first(use, other) > 0 ? [other, use] : [use, other];
      const { currency } = left.column.heading;
      const how =
        currency !== null && currency !== kept.column.heading.currency ? ` in ${currency}` : '';
      leave(left, `it is the same money as ${placeOf(kept.column)}${how}`);
    });
  });
}

/** Of several columns of one sort of flow, each after the first gives a cash flow of its own. */
function countOff(money: readonly ColumnUse[]): void {
  const seen = new Set<string>();
  for (const use of money) {
    if (!isFlow(use.field)) continue;
    if (seen.has(use.field)) use.also = 'row';
    else delete use.also;
    seen.add(use.field);
  }
}

/** Reads each payment of a ledger once, whatever number of columns it stands in. */
export function readEachOnce(
  kind: BookKind,
  table: GridTable,
  uses: readonly ColumnUse[],
  contentsOf: (use: ColumnUse) => Contents,
): void {
  if (kind !== 'cash_flow') return;
  // What an investment is worth is no part of what was paid, though a net can have it in it.
  const money = uses.filter(
    (use) =>
      use.reason !== NUMBERS_THEM &&
      !isValueNow(use.column.heading.text) &&
      holdsMoney(use, contentsOf(use)),
  );
  if (money.length < 2) return;
  leaveRunning(table, money);
  leaveNet(money, linesOf(table, money));
  const left = money.filter(
    ({ reason }) => reason !== RUNNING && reason !== WHAT_IS_LEFT && reason !== NET_OF_BOTH,
  );
  const lines = linesOf(table, left);
  const isTyped = uses.some(({ field }) => field === 'flowType');
  const isGiven = (at: number): boolean => left[at]?.strength === 'given';
  const splits = left
    .flatMap((_, at) => partsOf(left, lines, at) ?? [])
    .filter((split) => !isOtherWay(left, split))
    .filter(({ total, parts }) => ![total, ...parts].some(isGiven))
    .sort(
      (a, b) => isRatherTotal(left, b) - isRatherTotal(left, a) || b.parts.length - a.parts.length,
    );
  const settled = new Set<number>();
  for (const split of splits) {
    const all = [split.total, ...split.parts];
    if (all.some((at) => settled.has(at))) continue;
    // None of them is money that moved as far as any heading says: "Debt, equity and total".
    if (!all.some((at) => left[at]?.field !== null)) continue;
    settle(left, split, isTyped);
    for (const at of all) settled.add(at);
  }
  leaveTwice(left, lines);
  if (left.some(({ settled }) => settled === true)) countOff(left);
}

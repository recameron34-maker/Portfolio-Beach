import type { BookFinding } from '@pb/contracts';
import { D } from '@pb/calc';
import { placesOf } from './columns.js';
import type { Contents } from './contents.js';
import { oneDay } from './headings.js';
import { amountIn } from './ledger-form.js';
import type { BookCell } from './reading.js';
import type { ColumnUse } from './recognize.js';
import { listed, say, upper } from './say.js';
import { NAMES_INVESTMENT } from './sections.js';
import type { GridTable } from './table.js';
import { dateParts } from './values.js';

/*
 * A column for each way the money goes (decision 0041, D7 and D51): "Invested" and "Returned",
 * "Drawn" and "Repaid", "Debit" and "Credit". Each heading alone can be many things, and a sheet
 * with only one of them known lost the other half of its payments. Together they are plain, as
 * long as no line has an amount in both.
 *
 * Which of the two is money paid is in the words of most pairs. It is not in "Debit" and "Credit"
 * or in "In" and "Out": the investment account of a vehicle is debited with what it pays, and its
 * bank account in the books with what it gets. There the lines have a say, because nothing comes
 * back from an investment before something was paid for it. Where they do not bear out what the
 * words mostly mean, the person is asked.
 */

export type Way = 'paid' | 'back';

/** Whose or what money it is, before the word that says which way it went. */
const OF_WHAT = new Set(
  'we amount amounts equity capital money cash fund funds total gross net principal'.split(' '),
);
/** The words that say it by themselves. */
const SURE: readonly (readonly [Way, ReadonlySet<string>])[] = [
  [
    'paid',
    new Set(
      (
        'invested|paid|called|contributed|contribution|contributions|contr|contrib|contribs|funded|drawn|drawn down|' +
        'drawdown|drawdowns|draw|draws|call|calls|sent|wired|remitted|advanced|advance|advances|lent|bought|buy|buys|' +
        'purchase|purchases|purchased|payment|payments|outflow|outflows|investment|investments|cost'
      ).split('|'),
    ),
  ],
  [
    'back',
    new Set(
      (
        'returned|return|returns|received|receipt|receipts|repaid|repayment|repayments|realised|realized|realisation|' +
        'realization|realisations|realizations|distributed|distribution|distributions|dist|dists|distr|distrib|sold|' +
        'sale|sales|sell|sells|exit|exits|proceeds|proceeds received|inflow|inflows|redeemed|redemption|redemptions'
      ).split('|'),
    ),
  ],
];
/** The words that depend on whose account it is: what they mostly mean to the one who pays. */
const BY_ACCOUNT: readonly (readonly [paid: RegExp, back: RegExp, isOfAccounts: boolean])[] = [
  [/^(?:debits?|dr)$/, /^(?:credits?|cr)$/, true],
  [/^(?:withdrawals?|withdrawn)$/, /^(?:deposits?|deposited)$/, true],
  [
    /^(?:(?:money|cash|wires?|transfers?|payments?) )?(?:out|outgoing)$/,
    /^(?:(?:money|cash|wires?|transfers?|payments?) )?(?:in|incoming)$/,
    false,
  ],
  [/^paid in$/, /^paid out$/, false],
];
/** What an investment pays while it is held, in a column beside the two. */
const COMES_BESIDE =
  /^(?:cash )?(?:interest|dividends?|income|coupons?)(?: (?:paid|received|income))?$/;
/** The currency and the unit of a heading, which say nothing of the way. */
const UNITS = new Set('usd eur gbp chf cad us m mm mn k thousands millions'.split(' '));

/** A heading in plain words, without its unit: "Money in (USD m)" is "money in". */
function wordsIn(text: string): string {
  const words = text
    .toLowerCase()
    .replace(/\([^()]*\)/g, ' ')
    .split(/[^a-z]+/)
    .filter((word) => word !== '');
  while (UNITS.has(words.at(-1) ?? '')) words.pop();
  return words.join(' ');
}

/** Which way a heading says the money went, whoever wrote it. */
export function wayOf(text: string): Way | null {
  const words = wordsIn(text).split(' ');
  if (words.length > 1 && OF_WHAT.has(words[0] ?? '')) words.shift();
  const rest = words.join(' ');
  return SURE.find(([, known]) => known.has(rest))?.[0] ?? null;
}

const isGiven = (cell: BookCell | undefined): boolean => {
  const amount = amountIn(cell);
  return amount !== null && !D(amount).isZero();
};
/** The rows of a table that can give a payment. */
function* linesOf({ grid, header, end, repeats }: GridTable): Generator<readonly BookCell[]> {
  for (let row = header + 1; row < end; row += 1) if (!repeats.has(row)) yield grid.rows[row] ?? [];
}

/** Whether two columns never have an amount on one line, and each has some alone. */
function areApart(table: GridTable, one: number, other: number): boolean {
  let [ones, others] = [0, 0];
  for (const cells of linesOf(table)) {
    const [here, there] = [isGiven(cells[one]), isGiven(cells[other])];
    if (here && there) return false;
    ones += Number(here);
    others += Number(there);
  }
  return ones > 0 && others > 0;
}

/**
 * Whether the lines are those of a journal, which writes every amount twice: once for the
 * account that is debited and once for the one that is credited.
 */
function isJournal(table: GridTable, day: number, paid: number, back: number): boolean {
  const days = new Map<string, ReturnType<typeof D>>();
  for (const cells of linesOf(table)) {
    const on = cells[day]?.text.trim() ?? '';
    const [out, into] = [amountIn(cells[paid]), amountIn(cells[back])];
    const sum = days.get(on) ?? D('0');
    days.set(on, sum.plus(D(out ?? '0').abs()).minus(D(into ?? '0').abs()));
  }
  const even = [...days.values()].filter((sum) => sum.isZero()).length;
  return even * 2 >= days.size;
}

/** Whether most investments begin with a payment, when the one column is what was paid. */
function beginWith(
  table: GridTable,
  { day, whose, paid, back }: { day: number; whose: readonly number[]; paid: number; back: number },
): boolean {
  const first = new Map<string, { on: string; ways: Set<Way> }>();
  const last = whose.map(() => '');
  for (const cells of linesOf(table)) {
    // A name written once stands for the lines under it.
    whose.forEach((column, i) => {
      const text = cells[column]?.text.trim() ?? '';
      if (text !== '') last[i] = text;
    });
    const parts = dateParts(cells[day]?.text ?? '');
    const on = parts === null ? null : oneDay(parts);
    const way = isGiven(cells[paid]) ? 'paid' : isGiven(cells[back]) ? 'back' : null;
    if (on === null || way === null) continue;
    const before = first.get(last.join('|'));
    if (before === undefined || on < before.on)
      first.set(last.join('|'), { on, ways: new Set([way]) });
    else if (on === before.on) before.ways.add(way);
  }
  const begun = [...first.values()].filter(({ ways }) => ways.size === 1);
  const paidFirst = begun.filter(({ ways }) => ways.has('paid')).length;
  return begun.length > 0 && paidFirst * 4 >= begun.length * 3;
}

/** The two columns of a ledger for the two ways, and whether anything settles which is which. */
interface Pair {
  paid: ColumnUse;
  back: ColumnUse;
  isSettled: boolean;
}

function pairAmong(
  table: GridTable,
  uses: readonly ColumnUse[],
  money: readonly ColumnUse[],
  day: number,
): Pair | null {
  const whose = uses.flatMap(({ field, column }) =>
    NAMES_INVESTMENT.has(field ?? '') ? [column.index] : [],
  );
  const isApart = (one: ColumnUse, other: ColumnUse): boolean =>
    areApart(table, one.column.index, other.column.index);
  const ways = money.map(({ column }) => wayOf(column.heading.text));
  for (const [i, paid] of money.entries())
    for (const [j, back] of money.entries())
      if (ways[i] === 'paid' && ways[j] === 'back' && isApart(paid, back))
        return { paid, back, isSettled: true };
  for (const [isPaid, isBack, isOfAccounts] of BY_ACCOUNT) {
    const paid = money.find(({ column }) => isPaid.test(wordsIn(column.heading.text)));
    const back = money.find(({ column }) => isBack.test(wordsIn(column.heading.text)));
    if (paid === undefined || back === undefined || !isApart(paid, back)) continue;
    const [out, into] = [paid.column.index, back.column.index];
    // The books of an account are full of lines that are of no investment.
    if (isOfAccounts && (whose.length === 0 || isJournal(table, day, out, into))) continue;
    const isSettled = beginWith(table, { day, whose, paid: out, back: into });
    return { paid, back, isSettled };
  }
  return null;
}

export const FIELDS = { paid: 'contribution', back: 'distribution' } as const;
const FLOWS: ReadonlySet<string> = new Set(Object.values(FIELDS));

/** Reads two columns that are the two ways money went as what was paid and what came back. */
export function takeWays(
  table: GridTable,
  uses: readonly ColumnUse[],
  contentsOf: (use: ColumnUse) => Contents,
): void {
  const day = uses.find(({ field }) => field === 'date');
  const isTyped = uses.some(({ field, bears }) => field === 'flowType' && bears === true);
  if (day === undefined || isTyped) return;
  const money = uses.filter((use) => {
    const { filled, numbers } = contentsOf(use);
    const isFree = use.strength !== 'given' || FLOWS.has(use.field ?? '');
    return (
      use !== day && isFree && filled > 0 && numbers * 2 > filled && !use.column.heading.percent
    );
  });
  const pair = pairAmong(table, uses, money, day.column.index);
  if (pair === null) return;
  const read = (use: ColumnUse, way: Way, isSure: boolean): void => {
    delete use.unknown;
    delete use.unsettled;
    if (use.field === FIELDS[way]) return;
    Object.assign(use, { field: FIELDS[way], strength: isSure ? 'strong' : 'weak', reason: null });
  };
  const { paid, back, isSettled } = pair;
  // What a person said of one of them settles the other.
  const given = [paid, back].find(({ strength }) => strength === 'given');
  if (given !== undefined) {
    const isTurned = given.field !== FIELDS[given === paid ? 'paid' : 'back'];
    const other = given === paid ? back : paid;
    if (other.strength !== 'given')
      read(other, (other === back) === isTurned ? 'paid' : 'back', true);
    return;
  }
  const isPlain = wayOf(paid.column.heading.text) !== null;
  read(paid, 'paid', isPlain);
  read(back, 'back', isPlain);
  if (!isSettled) for (const use of [paid, back]) use.unsettled = true;
  for (const use of money)
    if (use.field === null && COMES_BESIDE.test(wordsIn(use.column.heading.text))) {
      read(use, 'back', false);
      use.also = 'row';
    }
}

/** What is asked where nothing says which of two columns is money paid. */
export function whichWay(columns: readonly ColumnUse[]): BookFinding | null {
  const two = columns.filter(({ unsettled }) => unsettled === true).map(({ column }) => column);
  const [first] = two;
  if (first === undefined) return null;
  const names = listed(two.map(({ heading }) => `"${heading.text}"`));
  return say(
    'which_way',
    'warning',
    `${upper(placesOf(two))}, ${names}, are money paid and money received, and nothing on the sheet settles which is which: that depends on whose account it is. Choose Contribution for the column with what was paid and Distribution for the other to have the rows read.`,
    null,
    first.cell,
  );
}

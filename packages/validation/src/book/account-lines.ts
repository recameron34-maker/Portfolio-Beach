import { D } from '@pb/calc';
import type { DecimalValue } from '@pb/calc';
import type { BookFinding, BookKind } from '@pb/contracts';
import { givenAlready, namedAt, placeOf, placesOf } from './columns.js';
import { bookField } from './kinds.js';
import { amountIn } from './ledger-form.js';
import type { ColumnUse } from './recognize.js';
import { inSentence, listed, say, spans, upper } from './say.js';
import { rowAt } from './table.js';
import type { GridTable, TableColumn } from './table.js';

/*
 * What the lines of an account have in them (decision 0041, D7). A statement gives its fees and
 * its gain on several lines, and often has a line for some of them together. The record keeps one
 * figure of each, so every line is counted once: the lines that add up to a total are in it, which
 * the amounts prove, and where they do not its words decide.
 */

/** The two figures of an account that are given line by line. */
type LineSort = 'fees' | 'gain';

/** A line of one of them, or a column where a table has one for each. */
interface AccountLine {
  /** The words of its heading in their shared form. */
  key: string;
  /** They name all of the figure, and not a part of it. */
  isWhole: boolean;
  /** A person said that it is one, whatever its words are. */
  isGiven?: boolean;
  /** Its amount on each record; null where it has none. */
  amounts: readonly (string | null)[];
}

/** The line that has another one already. */
interface Within<Line> {
  by: Line;
  /** The same line given again, or one of those a total adds up. */
  is: 'again' | 'part';
  /** The amounts bear it out, or the words leave no doubt. */
  isSure: boolean;
}

/* ---- What the words say ---- */

const ZERO = D('0');
const signOf = (amount: DecimalValue): -1 | 0 | 1 =>
  amount.isZero() ? 0 : amount.lt(ZERO) ? -1 : 1;

const wordsIn = (words: string): ReadonlySet<string> => new Set(words.split(' '));
const OFF_THE_FEES = wordsIn('offset waiver waived rebate reduction credit reimbursement');
/** "Management fees, gross of offsets" and "net of waivers" are fees. */
const WITH_OR_WITHOUT = wordsIn('net gross before after');
const LOSES = wordsIn('loss depreciation decrease');
const GAINS = wordsIn('gain income profit appreciation increase change valuation result');
const FROM_PRICES = wordsIn('realized unrealized gain appreciation depreciation valuation value');
const ONE_SORT_OF_INCOME = wordsIn('interest dividend other fee miscellaneous');
/** What a fee is of, when it says no more than that it is one of the fund's. */
const OF_ALL_SORTS = wordsIn('fee expense partnership fund operating');
/** Words that do not say which fees or expenses a line is of. */
const OF_ANY = wordsIn(
  'total net gross before after offset waiver waived rebate reduction credit reimbursement applied inperiod period quarter current lp',
);

const wordsOf = (key: string): readonly string[] => key.split(' ');
const has = (key: string, words: ReadonlySet<string>): boolean =>
  wordsOf(key).some((word) => words.has(word));
const says = (key: string, ...words: string[]): boolean =>
  wordsOf(key).some((word) => words.includes(word));

/** How the amounts of a line count, whichever sign they are written with. */
export type CountedAs = 'taken off' | 'a loss';

const isOff = (key: string): boolean => has(key, OFF_THE_FEES) && !has(key, WITH_OR_WITHOUT);
/** What a heading says of the sign of its amounts: "Management fee offset", "Net investment loss". */
function countedAs(sort: LineSort, { key, amounts }: AccountLine): CountedAs | null {
  if (sort === 'fees') return isOff(key) ? 'taken off' : null;
  if (!has(key, LOSES) || has(key, GAINS)) return null;
  // Amounts of both signs under it are gains and losses, each as it is written.
  const signs = new Set(amounts.map((amount) => (amount === null ? 0 : signOf(D(amount)))));
  return signs.has(1) && signs.has(-1) ? null : 'a loss';
}
const isNet = (key: string): boolean => says(key, 'net', 'after');
const isTotal = (key: string): boolean => says(key, 'total');
/** What a fee is of, whatever is taken off it: "Net management fees" and "Management fees". */
const feeOf = (key: string): string =>
  wordsOf(key)
    .filter((word) => !OF_ANY.has(word))
    .join(' ');

/** Whether the words of a total let some fee be one of its parts. */
function mayHoldFee(total: string, fee: string): boolean {
  if (isOff(total)) return isOff(fee);
  if (isNet(total) && isOff(fee)) return true;
  if (says(total, 'management')) return says(fee, 'management');
  if (isNet(total) && !isTotal(total)) return feeOf(fee) === feeOf(total);
  if (!says(total, 'expense')) return says(fee, 'fee');
  // What a manager is paid is no expense of the partnership's own.
  return ['expense', 'expense fee'].includes(feeOf(total)) || !says(fee, 'management');
}
/** The same for one that stands after its total, which must be of the total's own sort. */
const isFeeOfSort = (total: string, fee: string): boolean =>
  mayHoldFee(total, fee) &&
  (isOff(total) || (says(total, 'expense') ? says(fee, 'expense', 'cost') : says(fee, 'fee')));

/** Income before the gains, by how much of it a line has: all with the expenses off, all, or one sort. */
function breadthOf(key: string): 0 | 1 | 2 {
  if (has(key, FROM_PRICES)) return says(key, 'realized') && says(key, 'unrealized') ? 2 : 0;
  if (isNet(key)) return 2;
  return says(key, 'income') && !has(key, ONE_SORT_OF_INCOME) ? 1 : 0;
}
/** Whether one line of a gain has another in it by their words. */
const holdsGain = (total: string, line: string): boolean =>
  has(total, FROM_PRICES) === has(line, FROM_PRICES) && breadthOf(total) > breadthOf(line);

/** "Expenses" or "Partnership expenses" can stand over its parts, and beside others as one of them. */
const isOfAllSorts = (key: string): boolean =>
  wordsOf(feeOf(key)).every((word) => OF_ALL_SORTS.has(word)) && !isOff(key);

/** Whether a part of a figure can be the sum of others: "Total expenses", "Net appreciation". */
function mayAddUp(sort: LineSort, key: string): boolean {
  if (sort === 'fees') return isTotal(key) || isNet(key) || isOfAllSorts(key);
  return breadthOf(key) > 0 || (has(key, FROM_PRICES) && !says(key, 'realized', 'unrealized'));
}

/**
 * Whether a line is all of the gain. "Net gain on investments" is, unless the income stands beside
 * it with the expenses taken off: then it is what the investments made.
 */
function isAllOf(sort: LineSort, line: AccountLine, lines: readonly AccountLine[]): boolean {
  if (sort === 'fees' || !line.isWhole) return line.isWhole;
  if (!says(line.key, 'investment') || !has(line.key, FROM_PRICES)) return true;
  return !lines.some(
    ({ key, isWhole }) => !isWhole && !has(key, FROM_PRICES) && breadthOf(key) === 2,
  );
}

/* ---- What the amounts say ---- */

const A_HUNDREDTH = D('0.01');

/** How far the sum of some rounded amounts can be off their total. */
function slackOf(total: DecimalValue, shown: readonly (string | null)[]): DecimalValue {
  const places = Math.max(...shown.map((amount) => amount?.split('.')[1]?.length ?? 0));
  const half = D(places === 0 ? '0.5' : places === 1 ? '0.05' : '0.005');
  const most = half.times(String(shown.length));
  const share = total.abs().times(A_HUNDREDTH);
  return share.lt(most) ? share : most;
}
/** Whether one line gives what another does wherever it gives anything, whatever the sign. */
const saysTheSame = (
  { amounts }: Pick<AccountLine, 'amounts'>,
  other: Pick<AccountLine, 'amounts'>,
): boolean =>
  amounts.every((amount, record) => {
    const same = other.amounts[record] ?? null;
    return amount === null || (same !== null && D(amount).abs().eq(D(same).abs()));
  });

class Account<Line extends AccountLine> {
  private readonly within = new Map<Line, Within<Line>>();
  private readonly wholes: ReadonlySet<Line>;
  /** Each amount as it counts, by line and record. */
  private readonly counted: ReadonlyMap<Line, readonly (DecimalValue | null)[]>;

  constructor(
    private readonly sort: LineSort,
    private readonly lines: readonly Line[],
  ) {
    this.wholes = new Set(lines.filter((line) => isAllOf(sort, line, lines)));
    const signs = this.signs();
    const count = (text: string, as: CountedAs | null, record: number): DecimalValue => {
      const amount = D(text);
      if (as === 'a loss') return amount.abs().negated();
      const sign = signs[record] ?? 0;
      if (as === null || sign === 0) return amount;
      return sign > 0 ? amount.abs().negated() : amount.abs();
    };
    this.counted = new Map(
      lines.map((line) => {
        const as = countedAs(sort, line);
        return [line, line.amounts.map((text, i) => (text === null ? null : count(text, as, i)))];
      }),
    );
  }

  /** Whether the fees of each record are written above nought or below it. */
  private signs(): number[] {
    const signs: number[] = [];
    for (const { key, amounts } of this.lines)
      if (!isOff(key))
        amounts.forEach((text, record) => {
          signs[record] ||= text === null ? 0 : signOf(D(text));
        });
    return signs;
  }

  run(): ReadonlyMap<Line, Within<Line>> {
    this.leaveRepeats();
    const totals = this.lines.filter(
      (line) =>
        this.isOpen(line) &&
        (line.isGiven === true || this.wholes.has(line) || mayAddUp(this.sort, line.key)),
    );
    const proven = new Set<Line>();
    // The lines right before a total are in it when they add up to it; some forms give it first.
    for (const from of [this.before, this.partsAfter])
      for (const total of totals) {
        if (proven.has(total) || !this.isOpen(total)) continue;
        const parts = this.addsUpTo(total, from(total));
        if (parts.length > 0) proven.add(total);
        this.take(total, parts, true);
      }
    for (const total of totals) if (this.isOpen(total)) this.takeByWords(total, proven.has(total));
    return this.within;
  }

  private readonly isOpen = (line: Line): boolean => !this.within.has(line);
  /** The lines before one that are in no other yet, the nearest first. */
  private readonly before = (line: Line): Line[] =>
    this.lines.slice(0, this.lines.indexOf(line)).filter(this.isOpen).reverse();
  private readonly after = (line: Line): Line[] =>
    this.lines.slice(this.lines.indexOf(line) + 1).filter(this.isOpen);
  /** The lines of a total's own sort right after it, up to the next total. */
  private readonly partsAfter = (total: Line): Line[] => {
    const isPart = ({ key }: Line): boolean =>
      this.wholes.has(total) ||
      (this.sort === 'fees' ? isFeeOfSort(total.key, key) : holdsGain(total.key, key));
    const after = this.after(total);
    const end = after.findIndex(
      (line) => !isPart(line) || isTotal(line.key) || this.wholes.has(line),
    );
    return end < 0 ? after : after.slice(0, end);
  };

  private take(by: Line, parts: readonly Line[], isSure: boolean): void {
    for (const line of parts) this.within.set(line, { by, is: 'part', isSure });
  }

  /** "Management fees" in the account and again in a summary under it is one line. */
  private leaveRepeats(): void {
    const first = new Map<string, Line>();
    for (const line of this.lines) {
      const by = first.get(line.key);
      if (by === undefined) first.set(line.key, line);
      else this.within.set(line, { by, is: 'again', isSure: saysTheSame(line, by) });
    }
  }

  /** The lines that add up to a total, of some that stand beside it. */
  private addsUpTo(total: Line, beside: readonly Line[]): readonly Line[] {
    const parts = this.runTo(total, beside, 'equal');
    // One other line with the same amount can be a mere coincidence.
    const needsMore = this.sort === 'fees' && !isTotal(total.key) && !isNet(total.key);
    return needsMore && parts.filter((line) => this.isFilled(line)).length < 2 ? [] : parts;
  }

  private isFilled(line: Line): boolean {
    return (this.counted.get(line) ?? []).some((amount) => amount?.isZero() === false);
  }

  /**
   * The most lines, from the first of some on, that together are a total, or fit in it, on every
   * record; of many records one in ten may be otherwise.
   */
  private runTo(total: Line, from: readonly Line[], how: 'equal' | 'fit'): Line[] {
    if (!this.isFilled(total)) return [];
    const all = this.counted.get(total) ?? [];
    const sums = all.map(() => ZERO);
    let most = 0;
    from.forEach((line, at) => {
      (this.counted.get(line) ?? []).forEach((amount, record) => {
        if (amount !== null) sums[record] = (sums[record] ?? ZERO).plus(amount);
      });
      const some = [total, ...from.slice(0, at + 1)];
      const isBorneOut = (amount: DecimalValue, record: number): boolean => {
        const sum = sums[record] ?? ZERO;
        if (how === 'fit')
          return sum.isZero() || (signOf(sum) === signOf(amount) && sum.abs().lte(amount.abs()));
        const shown = some.map(({ amounts }) => amounts[record] ?? null);
        return sum.minus(amount).abs().lte(slackOf(amount, shown));
      };
      const records = all.flatMap((amount, record) =>
        amount === null ? [] : [isBorneOut(amount, record)],
      );
      const against = records.filter((is) => !is).length;
      // A line of noughts proves nothing.
      if (against * 10 <= records.length && this.isFilled(line)) most = at + 1;
    });
    return from.slice(0, most);
  }

  /** What a total has in it by its words, where the amounts do not show it. */
  private takeByWords(total: Line, isProven: boolean): void {
    const { key } = total;
    const isWhole = this.wholes.has(total);
    const [before, after] = [this.before(total), this.after(total)];
    if (this.sort === 'gain') {
      const isIn = (line: Line): boolean =>
        isWhole || (!this.wholes.has(line) && holdsGain(key, line.key));
      this.take(total, [...before, ...after].filter(isIn), true);
    } else if (isWhole) {
      // What is taken off after a total is not in it, unless it is the net one.
      const later = after.filter((line) => isNet(key) || !isOff(line.key));
      this.take(total, [...before, ...later], false);
    } else if (!isProven && (isTotal(key) || isNet(key))) {
      const could = before.filter((line) => mayHoldFee(key, line.key));
      const isNetOf = isNet(key) && !isTotal(key);
      const parts = isNetOf ? could : this.runTo(total, could, 'fit');
      const beside = could.length > 0 ? parts : this.runTo(total, this.partsAfter(total), 'fit');
      this.take(total, beside, false);
    }
  }
}

/** Which of some lines of one figure others have in them already, so that each is counted once. */
const linesWithin = <Line extends AccountLine>(
  sort: LineSort,
  lines: readonly Line[],
): ReadonlyMap<Line, Within<Line>> => new Account(sort, lines).run();

/* ---- The columns of a table ---- */

/** So many records are enough to tell what a column adds up. */
const RECORDS_LOOKED_AT = 500;

/** The amounts of a column, one for each row that can be a record. */
function amountsOf(
  { grid, header, end, repeats }: GridTable,
  { index }: TableColumn,
): (string | null)[] {
  const amounts: (string | null)[] = [];
  for (let row = header + 1; row < end && amounts.length < RECORDS_LOOKED_AT; row += 1)
    if (!repeats.has(row)) amounts.push(amountIn(grid.rows[row]?.[index]));
  return amounts;
}

/** The records on which a total is blank and some line that it has in it is not. */
function whereBlank(
  table: GridTable,
  total: TableColumn,
  parts: readonly TableColumn[],
): { rows: number[]; filled: TableColumn[] } {
  const { grid, header, end, repeats } = table;
  const rows: number[] = [];
  const filled = new Set<TableColumn>();
  for (let row = header + 1; row < end; row += 1) {
    const on = ({ index }: TableColumn): string | null => amountIn(grid.rows[row]?.[index]);
    if (repeats.has(row) || on(total) !== null) continue;
    const here = parts.filter((part) => !D(on(part) ?? '0').isZero());
    if (here.length > 0) rows.push(rowAt(table, row));
    for (const part of here) filled.add(part);
  }
  return { rows, filled: parts.filter((part) => filled.has(part)) };
}

/** A column of the fees or of the gain, as its heading was matched. */
interface LineUse {
  use: ColumnUse;
  isWhole: boolean;
}
const SORT_OF = { feesInPeriod: 'fees', gainInPeriod: 'gain' } as const;

/**
 * Leaves out the columns that others have in them already, each with the reason, and gives what
 * there is to say: of a total that the amounts do not bear out, and of what is added up. A column
 * a person gave is read whatever the others say.
 */
export function settleLines(
  table: GridTable,
  kind: BookKind,
  field: keyof typeof SORT_OF,
  uses: readonly LineUse[],
): BookFinding[] {
  const sort = SORT_OF[field];
  const lines = uses.map(({ use, isWhole }) => ({
    use,
    key: use.column.heading.key,
    isWhole,
    isGiven: use.strength === 'given',
    amounts: amountsOf(table, use.column),
  }));
  const label = inSentence(bookField(kind, field)?.label ?? field);
  const within = linesWithin(sort, lines);
  const unproven = new Map<TableColumn, TableColumn[]>();
  const partsOf = new Map<TableColumn, TableColumn[]>();
  for (const line of lines) {
    const found = within.get(line);
    const { use, isWhole, isGiven } = line;
    if (found === undefined || isGiven) continue;
    const { by, is, isSure } = found;
    const { column } = by.use;
    const isSame = (is === 'again' || isWhole) && saysTheSame(line, by);
    const reason = isSame
      ? `it gives the same as ${placeOf(column)}`
      : is === 'again' || isWhole
        ? givenAlready(kind, column, field)
        : `it is part of ${namedAt(column)}, which has it already`;
    Object.assign(use, { field: null, reason });
    if (use.strength !== null) use.second = { field, strength: use.strength };
    delete use.also;
    if (!isSure && !isSame) unproven.set(column, [...(unproven.get(column) ?? []), use.column]);
    if (is === 'part') partsOf.set(column, [...(partsOf.get(column) ?? []), use.column]);
  }
  const findings = [...unproven].map(([total, parts]) => {
    const [does, them] = parts.length === 1 ? ['it does', placesOf(parts)] : ['they do', 'they'];
    const sum = parts.length === 1 ? `${them} alone does not come` : `${them} do not add up`;
    const message = `${upper(namedAt(total))} is taken to have ${placesOf(parts)} in it, and ${sum} to it. Check that ${does} not come on top.`;
    return say('taken_in', 'warning', message, field, total.cell);
  });
  for (const [total, parts] of partsOf) {
    const { rows, filled } = whereBlank(table, total, parts);
    if (rows.length === 0) continue;
    const records = rows.length === 1 ? 'record on row' : 'records on rows';
    const [has, open] = [
      filled.length === 1 ? 'is' : 'are',
      field === 'feesInPeriod' ? 'are' : 'is',
    ];
    const which = listed(filled.map(({ heading }) => `"${heading.text}"`));
    const message = `${upper(namedAt(total))} is blank for the ${records} ${spans(rows)}, where ${which} ${has} not, so the ${label} ${open} a gap there. Fill it in, or take ${placeOf(total)} out to have the lines added up.`;
    findings.push(say('total_blank', 'warning', message, field, total.cell));
  }
  const read = lines.filter(({ use }) => use.field === field);
  for (const line of read) {
    const counts = countedAs(sort, line);
    if (counts !== null) line.use.counts = counts;
  }
  const filled = read.filter(({ amounts }) =>
    amounts.some((amount) => amount !== null && !D(amount).isZero()),
  );
  if (filled.length > 1) {
    const which = upper(placesOf(filled.map(({ use }) => use.column)));
    findings.push(say('added_up', 'note', `${which} are added up as the ${label}.`, field));
  }
  return findings;
}

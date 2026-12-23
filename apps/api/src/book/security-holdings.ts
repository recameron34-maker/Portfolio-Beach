import { D } from '@pb/calc';
import { fmtDate } from '../common/dates.js';
import { fmtDollars, fmtQuantity } from '../common/format.js';
import type { HeldWrite, MovementOnRecord, Text } from './model.js';

/*
 * What is held of a class as a chain of totals (decision 0041, D21). A sheet and a form say how
 * many shares are held from a day on and what all of them cost; the record keeps what came in and
 * what went out. So the movement of a day is its total less the total before it. A total that is
 * added or put right leaves every later one as it was stated, and changes only the movement that
 * follows it. What a difference stands for is read from the two totals, or it is asked for.
 */

/** Everything held of a class, and what it cost; the cost is null while nobody has given it. */
export interface Total {
  shares: string;
  cost: Text;
}

/** What a row says is held from a day on. */
export interface HeldFrom {
  date: string;
  /** Null when its form takes out what it said. */
  total: Total | null;
  /** Its form takes the cost out: it is not known any more, and not only left out. */
  costTakenOut?: boolean;
  /** The day the form's record had until now: the movement of that day moves with it. */
  was: string | null;
  /** Every amount a share that is in effect is given anew, so a split leaves none that is wrong. */
  restated: boolean;
  /** The class pays its dividend in shares. */
  paysInShares: boolean;
}

export interface Moved extends Omit<HeldWrite, 'what' | 'cls'> {
  /** It only follows from what a row says of a day before it. */
  follows: boolean;
  /** What was held until then, and since when; null when it is the first. */
  before: Total;
  since: string | null;
}

export interface Problem {
  code: string;
  message: string;
}

export interface Chained {
  moved: Moved[];
  /** Why its total cannot be read: said on the row, which is not taken in like this. */
  problem: Problem | null;
}

/** A day on record with what was held before it and from it on. */
interface Day {
  movements: MovementOnRecord[];
  before: Total;
  after: Total;
}

const NOTHING_HELD: Total = { shares: '0', cost: '0' };

export const PURCHASE = 'movement_kind.purchase';
export const SALE = 'movement_kind.sale';
export const PAID_AS_DIVIDEND = 'movement_kind.pik_shares';
export const SPLIT = 'movement_kind.split';
/** The movements that are read from two totals. Another kind says more than its totals do. */
const FROM_TOTALS: ReadonlySet<string> = new Set([PURCHASE, SALE, PAID_AS_DIVIDEND, SPLIT]);
/** Those that cost nothing, whatever the shares before them cost. */
const FREE: ReadonlySet<string> = new Set([PAID_AS_DIVIDEND, SPLIT]);

const sum = (a: Text, b: Text): Text => (a === null || b === null ? null : D(a).plus(b).toFixed(2));
const sameAmount = (a: Text, b: Text): boolean =>
  a === null || b === null ? a === b : D(a).equals(b);
const sameTotal = (a: Total, b: Total): boolean =>
  D(a.shares).equals(b.shares) && sameAmount(a.cost, b.cost);

/** The movements on record by day, in order, with the total before and after each day. */
function daysOf(record: readonly MovementOnRecord[]): Map<string, Day> {
  const days = new Map<string, Day>();
  let held = NOTHING_HELD;
  for (const movement of record) {
    const after = {
      shares: D(held.shares).plus(movement.shares).toFixed(),
      cost: sum(held.cost, movement.cost),
    };
    const day = days.get(movement.date);
    if (day === undefined) {
      days.set(movement.date, { movements: [movement], before: held, after });
    } else {
      day.movements.push(movement);
      day.after = after;
    }
    held = after;
  }
  return days;
}

/** What the record says is held on a day; null before the first movement. */
export function heldOn(record: readonly MovementOnRecord[], date: string): Total | null {
  const until = record.filter((movement) => movement.date <= date);
  return [...daysOf(until).values()].at(-1)?.after ?? null;
}

/** What one of them cost: to four places, and to ten for one that costs less than a dollar. */
export function perShare({ shares, cost }: Total): Text {
  if (cost === null || D(shares).isZero()) return null;
  const each = D(cost).div(shares);
  return each.toDecimalPlaces(each.gte(1) ? 4 : 10).toFixed();
}

/**
 * The movements that the rows make, for each row those it writes: its own day's, and the one after
 * it that its total changes. The record comes by date, and so do the rows, one for a day. A row
 * whose total cannot be read is left out, and the others are read as if it were not there.
 */
export function chainOf(
  record: readonly MovementOnRecord[],
  stated: readonly HeldFrom[],
): Chained[] {
  const out = stated.map((): Chained => ({ moved: [], problem: null }));
  for (;;) {
    const read = stated.filter((_, at) => out[at]?.problem === null);
    const walked = walk(record, read);
    if (!('problem' in walked)) {
      read.forEach((row, at) => {
        out[stated.indexOf(row)]!.moved = walked.moved[at] ?? [];
      });
      return out;
    }
    out[stated.indexOf(walked.row)]!.problem = walked.problem;
  }
}

/** One walk along the days, up to the first row that cannot be read. */
function walk(
  record: readonly MovementOnRecord[],
  rows: readonly HeldFrom[],
): { moved: Moved[][] } | { row: HeldFrom; problem: Problem } {
  const days = daysOf(record);
  for (const row of rows) {
    const day = row.was === null || row.was === row.date ? undefined : days.get(row.was);
    if (row.was === null || day === undefined) continue;
    if (days.has(row.date)) return { row, problem: notOneRead(row.date) };
    days.delete(row.was);
    days.set(row.date, day);
  }
  const moved = rows.map((): Moved[] => []);
  let held = NOTHING_HELD;
  /** The day of the total before; null before the first one. */
  let since: string | null = null;
  /** The last row that came by: what it says changes what follows it. */
  let last = -1;
  for (const date of [...new Set([...days.keys(), ...rows.map((row) => row.date)])].sort()) {
    const at = rows.findIndex((row) => row.date === date);
    const own = rows[at];
    const day = days.get(date);
    const movement = day?.movements[0];
    const said = own === undefined ? totalAfter(day, held) : totalOf(own, day, held);
    // A row that says what the record has changes nothing: what moves then, an earlier one moves.
    const isOnRecord =
      day !== undefined && said !== null && movement?.date === date && sameTotal(said, day.after);
    if (own !== undefined && !isOnRecord) last = at;
    const by = rows[last];
    const stands = isOnRecord && sameTotal(held, day.before);
    if (stands || by === undefined) {
      held = said ?? held;
      since = date;
      continue;
    }
    if (day !== undefined && !readFromTotals(day)) return { row: by, problem: notOneRead(date) };
    // What the record already says a day was, it still is: a dividend in shares, or a split.
    const how = {
      date,
      since,
      paysInShares: own?.paysInShares === true || movement?.kind === PAID_AS_DIVIDEND,
      restated: own?.restated === true || movement?.kind === SPLIT,
    };
    const step: Step = said === null ? { moved: null } : stepTo(held, said, how);
    if ('problem' in step)
      return {
        row: by,
        problem: by === own ? step.problem : laterOne(date, said ?? held),
      };
    if (!isAsOnRecord(step.moved, movement, date))
      moved[last]!.push({
        date,
        moved: step.moved,
        opening: since === null && step.moved !== null,
        replaces: movement ?? null,
        follows: by !== own,
        before: held,
        since,
      });
    held = said ?? held;
    if (step.moved !== null) since = date;
  }
  return { moved };
}

/** A day whose one movement can be read again from the totals around it. */
const readFromTotals = ({ movements }: Day): boolean =>
  movements.length === 1 && movements.every(({ kind }) => FROM_TOTALS.has(kind));

/** Whether the record has that movement already, or neither has one. */
function isAsOnRecord(
  moved: HeldWrite['moved'],
  onRecord: MovementOnRecord | undefined,
  date: string,
): boolean {
  if (moved === null || onRecord === undefined) return moved === null && onRecord === undefined;
  return onRecord.date === date && moved.kind === onRecord.kind && sameTotal(moved, onRecord);
}

/** What a day of the record holds once an earlier total has changed: its shares stand, and what cost nothing still does. */
function totalAfter(day: Day | undefined, held: Total): Total | null {
  if (day === undefined) return null;
  const free = day.movements.every(({ kind }) => FREE.has(kind));
  return { shares: day.after.shares, cost: free ? held.cost : day.after.cost };
}

/** What a row says of its day. A cost it leaves out is what the record has, or the one before for as many shares. */
function totalOf(row: HeldFrom, day: Day | undefined, held: Total): Total | null {
  if (row.total === null) return null;
  const { shares, cost } = row.total;
  if (D(shares).isZero()) return { shares, cost: '0' };
  if (cost !== null || row.costTakenOut === true) return { shares, cost };
  if (day !== undefined) return { shares, cost: day.after.cost };
  return { shares, cost: D(shares).equals(held.shares) ? held.cost : null };
}

interface How extends Pick<HeldFrom, 'date' | 'restated' | 'paysInShares'> {
  since: string | null;
}
type Step = { moved: HeldWrite['moved'] } | { problem: Problem };

/** What happened between two totals. A difference that can mean more than one thing is asked about. */
function stepTo(before: Total, after: Total, how: How): Step {
  const shares = D(after.shares).minus(before.shares);
  const moved = (kind: string, cost: Text): Step => ({
    moved: { kind, shares: shares.toFixed(), cost },
  });
  const ask = (code: string, message: string): Step => ({ problem: { code, message } });
  const now = `${fmtQuantity(after.shares)} shares are held from ${fmtDate(how.date)}`;
  const earlier = how.since === null ? 'before' : `from ${fmtDate(how.since)}`;
  const was = `${fmtQuantity(before.shares)} held ${earlier}`;

  if (D(before.shares).isZero())
    return shares.isZero() ? { moved: null } : moved(PURCHASE, after.cost);
  if (D(after.shares).isZero())
    return moved(SALE, before.cost === null ? null : D(before.cost).negated().toFixed(2));
  if (after.cost === null) {
    if (shares.isZero()) return { moved: null };
    if (before.cost === null) return moved(shares.gt(0) ? PURCHASE : SALE, null);
    return ask('cost_missing', `${now}, and ${was}. Give what all of them cost in total.`);
  }
  if (before.cost === null)
    return ask(
      'earlier_cost_missing',
      `What the ${was} cost is not on record, so nobody can say what this adds to it. Give that cost first, in the record of that day.`,
    );
  const cost = D(after.cost).minus(before.cost);
  const costs = `${fmtDollars(after.cost)} in total, against ${fmtDollars(before.cost)} ${earlier}`;
  if (shares.isZero())
    return cost.isZero()
      ? { moved: null }
      : ask(
          'cost_alone',
          `As many shares are held as ${earlier}, and they cost ${costs}. If that cost was wrong, correct it in the record of that day. If shares were bought, give how many are held since.`,
        );
  const more = shares.gt(0);
  if (cost.isZero()) {
    if (more && how.paysInShares) return moved(PAID_AS_DIVIDEND, '0');
    if (how.restated) return moved(SPLIT, '0');
    return ask(
      'split_or_not',
      `${now} at the same cost as the ${was}. If the shares were split, give the issue price, the conversion terms and every other amount a share again, as they are since. If shares were ${more ? 'bought' : 'sold'}, give what all of them cost in total.`,
    );
  }
  if (more === cost.gt(0)) return moved(more ? PURCHASE : SALE, cost.toFixed(2));
  return ask(
    'cost_against_shares',
    `${now}, ${more ? 'more' : 'fewer'} than the ${was}, and they cost ${more ? 'less' : 'more'}: ${costs}. Check the two.`,
  );
}

const notOneRead = (date: string): Problem => ({
  code: 'several_movements',
  message: `The record has more for this class on ${fmtDate(date)} than how many shares are held, so nobody can say what this changes. Give what is held from another day.`,
});

/** A later total on record that does not go with what a row says of a day before it. */
const laterOne = (date: string, { shares, cost }: Total): Problem => ({
  code: 'later_holding',
  message: `From ${fmtDate(date)} the record has ${fmtQuantity(shares)} shares${cost === null ? '' : ` at a cost of ${fmtDollars(cost)} in total`}, which does not go with this. Correct that record first.`,
});

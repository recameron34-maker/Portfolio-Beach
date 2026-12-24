import { linesThatDiffer, statementAgainstRecord } from '../against-record.js';
import type { AccountOnRecord, StatedAccount, StatementOnRecord } from '../against-record.js';
import type { FlowKind, TypedCashFlow } from '../cashflows.js';
import { addDays, addMonths, isQuarterEnd } from '../dates.js';
import type { IsoDate } from '../dates.js';
import type { Decimal } from '../decimal.js';
import { D } from '../decimal.js';

/*
 * Random statements beside random records for the cross-check (docs/08 section 28): a period that
 * is stated, printed from the day of its opening balance, or not stated; payments around its two
 * ends, some counted by the statement before or by this one ahead of their day; each line on the
 * record in one of the ways a manager may count, a tolerance off it, or well off; and a record that
 * holds all the payments, some of them, or only those since a day.
 */

interface AgainstRecordCase {
  kind: 'against_record';
  tolerance: '0';
  input: { said: StatedAccount; record: AccountOnRecord; tie: string; share: string };
  result: unknown;
}

const PAID_OUT: readonly FlowKind[] = ['distribution', 'recallable', 'interest', 'principal'];

export function againstRecordCases(rnd: () => number, perKind: number): AgainstRecordCase[] {
  const int = (min: number, max: number): number => Math.floor(rnd() * (max - min + 1)) + min;
  const pick = <T>(of: readonly T[]): T => {
    const one = of[int(0, of.length - 1)];
    if (one === undefined) throw new Error('unreachable: a list to pick from is never empty');
    return one;
  };
  const amount = (min: number, max: number): string =>
    D(String(int(min, max)))
      .plus(D(String(int(0, 99))).div(100))
      .toFixed(2);

  const one = (): AgainstRecordCase => {
    const asOf = pick(['2025-12-31', '2025-12-31', '2025-12-31', '2025-09-30', '2025-11-30']);
    const opens = pick(['2025-09-30', '2025-06-30', '2024-12-31'].filter((day) => day < asOf));
    const periodStart = pick([addDays(opens, 1), addDays(opens, 1), opens, null]);
    const tie = pick(['1', '1', '2500', '25000']);
    const kinds: readonly FlowKind[] = [
      'contribution',
      'contribution',
      'fee',
      'expense',
      ...PAID_OUT,
    ];
    const flowOf = (date: IsoDate): TypedCashFlow => {
      const kind = pick(kinds);
      const paid = amount(50_000, 4_000_000);
      return { date, kind, amount: PAID_OUT.includes(kind) ? paid : `-${paid}` };
    };
    // Around the opening day and the closing one, where a day decides which period a payment is of.
    const around = (day: IsoDate): IsoDate => addDays(day, pick([-1, 0, 1, int(-35, 35)]));
    const made =
      rnd() < 0.08
        ? []
        : Array.from({ length: int(1, 9) }, () =>
            flowOf(pick([around(opens), around(asOf), addMonths(asOf, -int(1, 30))])),
          );
    const sum = (of: readonly FlowKind[], from: IsoDate | null, to: IsoDate): Decimal =>
      made
        .filter((f) => of.includes(f.kind) && (from === null || f.date >= from) && f.date <= to)
        .reduce((total, f) => total.plus(D(f.amount).abs()), D('0'));

    const committed = rnd() < 0.12 ? null : amount(5_000_000, 40_000_000);
    const first = addDays(opens, 1);
    /** The day up to which it counted: its own, or now and then a later one. */
    const until = rnd() < 0.3 ? addDays(asOf, int(1, 40)) : asOf;
    const fees: readonly FlowKind[] = rnd() < 0.3 ? ['fee', 'expense'] : [];
    const netted = rnd() < 0.2;
    const again = (from: IsoDate | null): Decimal =>
      netted ? sum(['recallable'], from, until) : D('0');
    const off = (figure: Decimal): string =>
      figure
        .times(pick(['1', '1', '1', '1', '1', '1', '1.02', '0.979', '0.5']))
        .plus(D(tie).times(pick(['0', '0', '0', '0', '1', '-1', '1.004'])))
        .toFixed(2);
    const says = (figure: Decimal | null, missing = 0.15): string | null =>
      figure === null || rnd() < missing ? null : off(figure);
    const paidIn = (from: IsoDate | null): Decimal =>
      sum(['contribution', ...fees], from, until).minus(again(from));
    const received = (from: IsoDate | null): Decimal =>
      sum(PAID_OUT, from, until).minus(again(from));
    const counts = rnd() < 0.2 ? '2025-01-01' : first;

    const statementAt = (day: IsoDate, source: StatementOnRecord['source']): StatementOnRecord => {
      const counted = addDays(day, pick([0, 0, 3, 20]));
      const total = (of: readonly FlowKind[]): string | null =>
        rnd() < 0.3 ? null : sum(of, null, counted).toFixed(2);
      const left = D(committed ?? '0').minus(sum(['contribution'], null, counted));
      return {
        asOf: day,
        source,
        paidIn: total(['contribution']),
        cost: rnd() < 0.8 ? null : sum(['contribution'], null, counted).toFixed(2),
        distributions: total(PAID_OUT),
        recallable: total(['recallable']),
        unfunded: rnd() < 0.5 ? null : left.toFixed(2),
        value: rnd() < 0.15 ? null : amount(1_000_000, 30_000_000),
      };
    };
    const statements = [
      ...(rnd() < 0.8 ? [statementAt(opens, 'capital_account')] : []),
      ...(rnd() < 0.3 ? [statementAt(opens, 'schedule')] : []),
      ...(rnd() < 0.2 ? [statementAt(addDays(opens, -1), 'capital_account')] : []),
      ...(rnd() < 0.2 ? [statementAt(addMonths(opens, -6), 'schedule')] : []),
      // One of its own day by the other source, and a later one: neither has a say.
      ...(rnd() < 0.2 ? [statementAt(asOf, 'schedule')] : []),
      ...(rnd() < 0.2 ? [statementAt(addMonths(asOf, 3), 'capital_account')] : []),
    ];
    const since = pick(['2000-01-01', opens, first, addDays(asOf, 1)]);
    const kept = pick([1, 1, 1, 0.7]);
    const flows = made.filter(({ date }) => date >= since && rnd() < kept);
    const marks = [opens, asOf]
      .filter(() => rnd() < 0.7)
      .map((day) => ({ asOf: day, value: amount(1_000_000, 30_000_000) }));
    const closed = statements[0]?.value ?? marks[0]?.value ?? '2000000';
    const held = committed === null ? null : D(committed);
    const said: StatedAccount = {
      asOf,
      periodStart: isQuarterEnd(asOf) || rnd() < 0.5 ? periodStart : null,
      committed: says(held ?? D('9000000'), 0.5),
      opening: says(D(closed)),
      contributionsInPeriod: says(paidIn(counts)),
      distributionsInPeriod: says(received(counts)),
      paidIn: says(paidIn(null)),
      distributions: says(received(null)),
      recallable: says(sum(['recallable'], null, until), 0.6),
      unfunded: says(
        held === null
          ? D('1000000')
          : held
              .minus(sum(['contribution', ...fees], null, until))
              .plus(sum(['recallable'], null, until)),
      ),
      value: says(D(marks.find((mark) => mark.asOf === asOf)?.value ?? '3000000')),
    };
    const notices = flows
      .filter(() => rnd() < 0.5)
      .map((f) => ({
        date: addDays(f.date, pick([0, 0, -3])),
        way: PAID_OUT.includes(f.kind) ? ('paid_out' as const) : ('called' as const),
        amount: D(f.amount).abs().toFixed(2),
      }));
    // The day we first invested, where it is stated: that of a payment on record, or one beside it.
    const paid = flows.filter(({ kind }) => kind === 'contribution').map(({ date }) => date);
    const beganOn = paid.length === 0 ? asOf : pick(paid);
    const began = rnd() < 0.5 ? null : addDays(beganOn, pick([0, 0, -1, 1, -40, 40]));
    const record: AccountOnRecord = { committed, began, flows, notices, statements, marks };
    const share = '0.02';
    const lines = statementAgainstRecord(said, record, {
      tieToleranceUsd: tie,
      contributionsTolerancePct: share,
    });
    return {
      kind: 'against_record',
      tolerance: '0',
      input: { said, record, tie, share },
      result: { lines, differ: linesThatDiffer(lines).map(({ line }) => line) },
    };
  };
  return Array.from({ length: perKind }, one);
}

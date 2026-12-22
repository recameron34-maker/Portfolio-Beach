import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Rng } from '@pb/synthetic';
import {
  FUND_FOUR,
  PROGRAM,
  bookAs,
  effectsOf,
  problemsOf,
  rowsReader,
  smallBook,
  takeAndApprove,
} from './book-kit.js';
import type { BookAs, GivenRow } from './book-kit.js';
import { startHarness } from './harness.js';
import type { Harness } from './harness.js';

/*
 * A ledger that comes back again and again with rows added, dropped, put right and given twice,
 * held against a count that knows nothing of how rows are matched: a flow is on record as often as
 * the fullest of the files gave it, and what the last one gives no more is said.
 */

let h: Harness;
let ops: BookAs;

beforeAll(async () => {
  h = await startHarness({ emptyBook: true, bookReader: rowsReader });
  ops = bookAs(h, 'ops.one');
  await takeAndApprove(ops, smallBook);
});
afterAll(async () => {
  await h.close();
});

interface Flow {
  of: string;
  date: string;
  type: string;
  amount: string;
}
const HOLDERS = ['SB-001', 'SB-003', FUND_FOUR];
const TYPES = ['contribution', 'distribution', 'recallable', 'fee'];
const AMOUNTS = ['100.00', '200.00', '250.50'];
const DAYS = 40;

const dayOf = (n: number): Date => new Date(Date.UTC(2023, 9, 2 + n));
const keyOf = ({ of, date, type, amount }: Flow): string => [of, date, type, amount].join('|');
const times = (flows: readonly Flow[]): Map<string, number> => {
  const counts = new Map<string, number>();
  for (const flow of flows) counts.set(keyOf(flow), (counts.get(keyOf(flow)) ?? 0) + 1);
  return counts;
};
const rowOf = ({ of, date, type, amount }: Flow): GivenRow => ({
  kind: 'cash_flow',
  values: {
    ...(of === FUND_FOUR ? { fund: of, vehicle: PROGRAM } : { investmentNumber: of }),
    date,
    flowType: `flow_type.${type}`,
    amount,
  },
});
const onRecord = async (): Promise<Map<string, number>> =>
  times(
    await h.runtime.db.query<Flow & Record<string, unknown>>(
      `select coalesce(i.investment_number, sf.name) as of, f.flow_date::text as date,
              replace(f.flow_type, 'flow_type.', '') as type, abs(f.amount)::text as amount
         from mon.cash_flow f
         left join core.investment i on i.id = f.investment_id and f.commitment_id is null
         left join core.commitment c on c.id = f.commitment_id
         left join core.sponsor_fund sf on sf.id = c.sponsor_fund_id
        where f.status = 'record_status.approved'`,
      [],
    ),
  );
const sorted = (counts: ReadonlyMap<string, number>): string[] =>
  [...counts].map(([key, n]) => `${key} x${n}`).sort();

describe('a ledger that comes back again and again', () => {
  it.each([1, 2, 3])('counts each flow once and says what it leaves (seed %i)', async (seed) => {
    const rng = new Rng(seed);
    const make = (): Flow => ({
      of: rng.pick(HOLDERS),
      date: dayOf(rng.int(0, DAYS)).toISOString().slice(0, 10),
      type: rng.pick(TYPES),
      amount: rng.pick(AMOUNTS),
    });
    const putRight = (flow: Flow): Flow[] => {
      const other = make();
      return rng.weighted<Flow[]>([
        { value: [flow], weight: 70 },
        { value: [], weight: 6 },
        { value: [flow, flow], weight: 4 },
        { value: [{ ...flow, date: other.date }], weight: 6 },
        { value: [{ ...flow, amount: other.amount }], weight: 6 },
        { value: [{ ...flow, type: other.type }], weight: 4 },
        { value: [{ ...flow, of: other.of }], weight: 4 },
      ]);
    };
    let ledger = Array.from({ length: 20 }, make);
    let before = await onRecord();
    for (let round = 0; round < 4; round += 1) {
      const given = times(ledger);
      const { rows, id } = await ops.take(ledger.map(rowOf));
      expect(problemsOf(rows)).toEqual([]);
      const added = [...given].flatMap(([key, n]) =>
        Array.from({ length: Math.max(0, n - (before.get(key) ?? 0)) }, () => key),
      );
      expect(effectsOf(rows).filter((effect) => effect === 'new')).toHaveLength(added.length);

      // What is on record within its days and types, and in no row of it, is said by its day.
      const said = rows.flatMap((row) => row.findings.map((f) => f.message)).join('\n');
      const days = ledger.map(({ date }) => date).sort();
      for (const [key, n] of before) {
        const [of = '', date = '', type = ''] = key.split('|');
        const covered =
          date >= (days[0] ?? '') &&
          date <= (days.at(-1) ?? '') &&
          ledger.some((flow) => flow.of === of) &&
          ledger.some((flow) => flow.type === type);
        if (!covered || n <= (given.get(key) ?? 0)) continue;
        const day = new Intl.DateTimeFormat('en-US', { dateStyle: 'medium', timeZone: 'UTC' });
        if (!said.includes(' more. ')) expect(said).toContain(day.format(new Date(date)));
      }

      if (added.length > 0) await ops.command(id, { command: 'approve' });
      const after = await onRecord();
      const fullest = new Map(before);
      for (const [key, n] of given) fullest.set(key, Math.max(n, before.get(key) ?? 0));
      expect(sorted(after)).toEqual(sorted(fullest));
      const again = await ops.read(rng.shuffle(ledger).map(rowOf));
      expect(new Set(effectsOf(again.rows))).toEqual(new Set(['unchanged']));

      before = after;
      ledger = rng.shuffle([
        ...ledger.flatMap(putRight),
        ...Array.from({ length: rng.int(0, 5) }, make),
      ]);
    }
  });
});

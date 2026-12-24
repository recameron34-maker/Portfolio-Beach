import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { bookAs, problemsOf, rowsReader } from './book-kit.js';
import type { BookAs, GivenRow } from './book-kit.js';
import { startHarness } from './harness.js';
import type { Harness } from './harness.js';
import { askedBy } from './statements.js';

/*
 * What a file of many rows costs (decision 0041, D30). A person waits for a file of thousands of
 * rows in the browser, so what it asks of the database must not grow with them: ten companies and
 * fifty, each with the same records, are taken in and approved with the same number of statements.
 * Counted, not timed.
 */

const VEHICLE = 'Sample Many Co-Invest I';
const SPONSOR = 'Example Many Partners';
/** Who keeps a book alone holds both roles: operations take files in, and a locked value is an approver's. */
const ALONE = 'keeper.one';

/** Companies with everything a file says of one; `times` makes other figures of the same records. */
function companies(called: string, count: number, times = 1): GivenRow[] {
  const money = (n: number): string => `${n * times}000.00`;
  return Array.from({ length: count }, (_, i): GivenRow[] => {
    const held = { company: `Trial ${called} ${i + 1}`, vehicle: VEHICLE };
    return [
      {
        kind: 'holding',
        values: {
          ...held,
          sponsor: SPONSOR,
          dealType: 'deal_type.co_invest_equity',
          entryDate: '2022-05-31',
          asOf: '2025-03-31',
          cost: money(900),
        },
      },
      {
        kind: 'cash_flow',
        values: {
          ...held,
          date: '2022-05-31',
          flowType: 'flow_type.contribution',
          amount: money(-900),
        },
      },
      ...['2024-12-31', '2025-03-31'].flatMap((end): GivenRow[] => [
        { kind: 'mark', values: { ...held, asOf: end, value: money(1200) } },
        {
          kind: 'quarter',
          values: { ...held, periodEnd: end, revenueLtm: money(500), ebitdaLtm: money(90) },
        },
      ]),
      {
        kind: 'statement',
        values: { ...held, asOf: '2025-03-31', paidIn: money(900), value: money(1200) },
      },
    ];
  }).flat();
}

/** Statements that bring the staged rows of a file back with all they say. */
const inFull = (asked: readonly string[]): string[] =>
  asked.filter((text) => /^select .*"payload".* from "stg"\."intake_row"/.test(text));

describe('a file of many rows', () => {
  let h: Harness;
  let keeper: BookAs;
  beforeAll(async () => {
    h = await startHarness({
      emptyBook: true,
      bookReader: rowsReader,
      extraUsers: () => [
        {
          id: randomUUID(),
          externalId: ALONE,
          displayName: 'Test keeper',
          email: 'keeper@portfolio-beach.example',
          roles: ['operations' as const, 'approver' as const],
          clientIds: [],
        },
      ],
    });
    keeper = bookAs(h, ALONE);
    // The vehicle and the manager are on record first, so the files differ in their length alone.
    await added([
      { kind: 'vehicle', values: { vehicle: VEHICLE, vehicleType: 'vehicle_type.co_invest' } },
      ...companies('Elder', 1),
    ]);
  }, 120_000);
  afterAll(async () => {
    await h.close();
  });

  /** Takes a file in and approves it, and answers what each step asked. */
  async function added(
    rows: GivenRow[],
    reason?: string,
  ): Promise<{ take: string[]; approve: string[] }> {
    let id = '';
    const take = await askedBy(h, async () => {
      const file = await keeper.take(rows);
      expect(problemsOf(file.rows)).toEqual([]);
      id = file.id;
    });
    const approve = await askedBy(h, async () => {
      const file = await keeper.command(id, {
        command: 'approve',
        ...(reason === undefined ? {} : { reason }),
      });
      expect(new Set(file.rows.map((row) => row.status))).toEqual(new Set(['promoted']));
    });
    return { take, approve };
  }

  it('asks no more of the database than one of few', async () => {
    const few = await added(companies('Aspen', 10));
    const many = await added(companies('Birch', 50));
    expect(many.take.length).toBe(few.take.length);
    expect(many.approve.length).toBe(few.approve.length);
  });

  it('asks no more when it changes what is on record', async () => {
    const why = 'The sponsor sent other figures';
    const few = await added(companies('Aspen', 10, 2), why);
    const many = await added(companies('Birch', 50, 2), why);
    expect(many.take.length).toBe(few.take.length);
    expect(many.approve.length).toBe(few.approve.length);
  });

  it('is brought back whole once to be approved, and not at all when it is taken in', async () => {
    const { take, approve } = await added(companies('Cedar', 10));
    expect(inFull(take)).toEqual([]);
    expect(inFull(approve)).toHaveLength(1);
  });
});

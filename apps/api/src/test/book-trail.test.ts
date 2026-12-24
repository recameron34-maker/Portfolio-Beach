import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { auditPage } from '@pb/contracts';
import type { AuditEventRow } from '@pb/contracts';
import { CO_INVEST, PROGRAM, bookAs, rowsReader, smallBook, takeAndApprove } from './book-kit.js';
import type { BookAs, GivenRow } from './book-kit.js';
import { startHarness } from './harness.js';
import type { Harness } from './harness.js';

/*
 * What the audit trail says of a book somebody loaded (CLAUDE.md rule 6): which record each event
 * is about, in the words of its own page, and what a figure was before it was written over.
 */

const ledger: GivenRow = {
  kind: 'cash_flow',
  values: {
    company: 'Trial Cedar Holdings',
    vehicle: CO_INVEST,
    date: '2022-05-31',
    flowType: 'flow_type.contribution',
    amount: '10000000',
  },
};

const MADE = { company: 'Trial Cedar Holdings', vehicle: CO_INVEST, caseDate: '2022-05-14' };
const plans: GivenRow[] = [
  {
    kind: 'base_case',
    values: {
      ...MADE,
      plannedExit: '2027-05-31',
      exitMultiple: '11',
      moic: '2.2',
      irr: '0.18',
      note: 'Model held with the deal papers',
    },
  },
  {
    kind: 'base_case_year',
    values: { ...MADE, periodEnd: '2022-12-31', revenueLtm: '150000000', ebitdaLtm: '30000000' },
  },
  {
    kind: 'base_case_year',
    values: { ...MADE, periodEnd: '2023-12-31', revenueLtm: '165000000' },
  },
  { kind: 'commitment_plan', values: { vehicle: PROGRAM, year: '2026', planned: '50000000' } },
  {
    kind: 'reserve',
    values: { vehicle: PROGRAM, asOf: '2025-01-01', reserve: '2000000', reason: 'Costs' },
  },
  {
    kind: 'limit',
    values: {
      vehicle: PROGRAM,
      measure: 'limit_measure.fund',
      limit: '0.2',
      asOf: '2025-01-01',
      document: 'Limited partnership agreement',
    },
  },
];

describe('the audit trail of a loaded book', () => {
  let h: Harness;
  let ops: BookAs;
  let team: BookAs;
  beforeAll(async () => {
    h = await startHarness({
      emptyBook: true,
      bookReader: rowsReader,
      extraUsers: () => [
        {
          id: randomUUID(),
          externalId: 'team.one',
          displayName: 'Test team',
          email: 'team@portfolio-beach.example',
          roles: ['operations' as const, 'deal_team' as const],
          clientIds: [],
        },
      ],
    });
    ops = bookAs(h, 'ops.one');
    team = bookAs(h, 'team.one');
    await takeAndApprove(ops, [...smallBook, ledger]);
    await takeAndApprove(team, plans);
  });
  afterAll(async () => {
    await h.close();
  });

  const trail = async (query: string, who = 'ops.one'): Promise<AuditEventRow[]> =>
    auditPage.parse(
      (
        await h
          .http()
          .get(`/api/v1/audit/events?show=changes&limit=200${query}`)
          .set('authorization', h.as(who))
          .expect(200)
      ).body,
    ).items;
  /** The records the events of an action name, in order. */
  const named = async (action: string): Promise<string[]> =>
    (await trail(`&action=${action}`))
      .map(({ record }) => [record?.name ?? 'no name', record?.date ?? []].flat().join(', '))
      .sort();

  it('names every record the file brought, with its day where it has one', async () => {
    expect(await named('vehicle.create')).toContain(CO_INVEST);
    expect(await named('sponsor.create')).toContain('Example Growth Partners');
    expect(await named('client.create')).toEqual(['Example Pension Plan']);
    expect(await named('investment.create')).toContain('SB-001 Trial Cedar Holdings');
    expect(await named('commitment.create')).toEqual([
      'Example Growth Partners IV in Trial Beach Primary Program',
      'Sample Harvest Fund II in Trial Beach Primary Program',
    ]);
    expect(await named('cash_flow.create')).toEqual([
      `Trial Cedar Holdings in ${CO_INVEST}, 2022-05-31`,
    ]);
    expect(await named('underwriting_case.create')).toEqual([
      `Trial Cedar Holdings in ${CO_INVEST}, 2022-05-14`,
    ]);
    expect(await named('pacing_plan.create')).toEqual([`${PROGRAM}, 2026`]);
    expect(await named('vehicle_reserve.create')).toEqual([`${PROGRAM}, 2025-01-01`]);
    expect(await named('exposure_limit.create')).toEqual([`${PROGRAM}, one fund, 2025-01-01`]);
    expect(await named('intake.approve')).toEqual(['holdings.xlsx', 'holdings.xlsx']);
    // Whatever the book writes has a name in the trail.
    expect((await trail('')).filter((e) => e.entityId !== null && e.record === null)).toEqual([]);
  });

  it('says what a figure was and what it is now, to a reader who may open the record', async () => {
    const [flow] = (await ops.records('cash_flow')).items;
    await ops.enter({
      kind: 'cash_flow',
      recordId: flow!.id,
      values: { ...flow!.values, amount: '12000000' },
      reason: 'The notice said twelve',
    });
    const [event] = await trail('&action=cash_flow.update');
    expect(event).toMatchObject({
      record: { name: `Trial Cedar Holdings in ${CO_INVEST}`, date: '2022-05-31' },
      reason: expect.stringContaining('The notice said twelve') as string,
    });
    expect(event!.changes).toEqual([
      { field: 'amount', before: '-10000000.00', after: '-12000000.00' },
    ]);
    // A platform admin runs the application and reads no client's money: the event, not the figure.
    const [admins] = await trail('&action=cash_flow.update', 'admin.one');
    expect(admins!.id).toBe(event!.id);
  });

  it('says what changed in the terms of a base case, and in its plan on which date', async () => {
    const [kept] = (await team.records('base_case')).items;
    await team.enter({
      kind: 'base_case',
      recordId: kept!.id,
      values: { ...kept!.values, plannedExit: '2028-05-31', moic: '2.4' },
      reason: 'The committee moved the exit',
    });
    const year = (await team.records('base_case_year')).items.find(
      ({ values }) => values.periodEnd === '2022-12-31',
    );
    await team.enter({
      kind: 'base_case_year',
      recordId: year!.id,
      values: { ...year!.values, revenueLtm: '160000000', netDebt: '90000000' },
      reason: 'Read again from the model',
    });
    const [plan, terms] = await trail('&action=underwriting_case.edit');
    expect(terms!.changes).toEqual([
      { field: 'terms.grossMoic', before: '2.200000', after: '2.400000' },
      { field: 'terms.plannedExitDate', before: '2027-05-31', after: '2028-05-31' },
    ]);
    expect(plan!.changes).toEqual([
      { field: 'plan.netDebt', on: '2022-12-31', before: null, after: '90000000.00' },
      { field: 'plan.revenueLtm', on: '2022-12-31', before: '150000000.00', after: '160000000.00' },
    ]);
  });
});

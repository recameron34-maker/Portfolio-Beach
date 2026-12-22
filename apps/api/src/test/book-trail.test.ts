import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { auditPage } from '@pb/contracts';
import type { AuditEventRow } from '@pb/contracts';
import { CO_INVEST, bookAs, rowsReader, smallBook, takeAndApprove } from './book-kit.js';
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

describe('the audit trail of a loaded book', () => {
  let h: Harness;
  let ops: BookAs;
  beforeAll(async () => {
    h = await startHarness({ emptyBook: true, bookReader: rowsReader });
    ops = bookAs(h, 'ops.one');
    await takeAndApprove(ops, [...smallBook, ledger]);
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
    expect(await named('intake.approve')).toEqual(['holdings.xlsx']);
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
});

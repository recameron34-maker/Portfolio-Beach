import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Principal } from '@pb/adapters';
import { ProblemError } from '../common/problem.js';
import { DbService } from '../db/db.service.js';
import {
  FUND_STAND_IN_DESCRIPTION,
  openCommitmentPosition,
} from '../portfolio/commitment-position.js';
import type { CommitmentPosition } from '../portfolio/commitment-position.js';
import { startHarness } from './harness.js';
import type { Harness } from './harness.js';

/*
 * The position of a pooled commitment (docs/03 section 2, docs/18 section 15, migration 0025,
 * decision 0027: D3). No route opens one, so the function is called the way its callers will call
 * it: inside a transaction of the database service, as a person who may write commitments. The
 * seed gives every fund a pooled commitment of the fund of funds and some funds a client-directed
 * one; a second pooled commitment to a fund, from another vehicle, is written here.
 */
describe('the position of a pooled commitment (docs/18 section 15, migration 0025)', () => {
  let h: Harness;
  beforeAll(async () => {
    h = await startHarness();
  });
  afterAll(async () => {
    await h.close();
  });

  const ENTRY_DATE = '2025-03-31';
  const principalOf = (externalId: string): Principal => {
    const u = h.dataset.users.find((x) => x.externalId === externalId)!;
    return {
      userId: u.id,
      externalId: u.externalId,
      displayName: u.displayName,
      roles: [...u.roles],
      clientIds: [...u.clientIds],
    };
  };
  const open = (
    who: string,
    commitmentId: string,
    requestId: string,
  ): Promise<CommitmentPosition> =>
    h.app
      .get(DbService)
      .run(principalOf(who), requestId, (tx, audit) =>
        openCommitmentPosition(tx, audit, { id: commitmentId }, ENTRY_DATE),
      );
  const refusal = async (attempt: Promise<unknown>): Promise<{ status: number; code: string }> => {
    try {
      await attempt;
    } catch (error) {
      if (error instanceof ProblemError) return { status: error.getStatus(), code: error.code };
      throw error;
    }
    throw new Error('expected the call to be refused');
  };
  const audits = (action: string, requestId: string) =>
    h.runtime.db.query<{
      entity: string;
      entity_id: string | null;
      actor_id: string;
      details: Record<string, unknown>;
    }>(
      'select entity, entity_id, actor_id, details from audit.event where action = $1 and request_id = $2 order by id',
      [action, requestId],
    );
  const one = async <T extends Record<string, unknown>>(
    query: string,
    params: unknown[],
  ): Promise<T> => {
    const rows = await h.runtime.db.query<T>(query, params);
    expect(rows).toHaveLength(1);
    return rows[0]!;
  };
  /** Counted on the owner connection, outside row-level security: every position on record. */
  const positions = async (): Promise<{ n: number; highest: number }> =>
    one<{ n: number; highest: number }>(
      "select count(*)::int as n, coalesce(max(substring(investment_number from 5)::int), 0)::int as highest from core.investment where investment_number ~ '^INV-[0-9]+$'",
      [],
    );
  const numbered = (n: number): string => `INV-${String(n).padStart(4, '0')}`;
  const positionOf = async (commitmentId: string): Promise<string | null> =>
    (
      await one<{ position_id: string | null }>(
        'select position_id from core.commitment where id = $1',
        [commitmentId],
      )
    ).position_id;
  const standIns = (canonicalName: string) =>
    h.runtime.db.query<{
      id: string;
      name: string;
      sector: string | null;
      geography: string | null;
      description: string | null;
    }>(
      'select id, name, sector, geography, description from core.portfolio_company where canonical_name = $1',
      [canonicalName],
    );

  const pooled = () => h.dataset.commitments.find((c) => c.clientId === null)!;
  const fundOf = (commitment: { sponsorFundId: string }) =>
    h.dataset.sponsorFunds.find((f) => f.id === commitment.sponsorFundId)!;

  it('writes the position and the company that stands for the fund, names the position on the commitment and audits both events', async () => {
    const commitment = pooled();
    const fund = fundOf(commitment);
    const before = await positions();
    expect(await standIns(fund.canonicalName)).toEqual([]);

    const opened = await open('ops.one', commitment.id, 'req-cp-open');

    expect(opened).toMatchObject({
      commitmentId: commitment.id,
      investmentNumber: numbered(before.highest + 1),
      portfolioCompanyCreated: true,
      vehicleId: commitment.vehicleId,
      sponsorFundId: fund.id,
      entryDate: ENTRY_DATE,
    });
    expect(await positions()).toEqual({ n: before.n + 1, highest: before.highest + 1 });
    // The position: a fund commitment on the commitment's vehicle, fund, sponsor and currency.
    expect(
      await one(
        'select investment_number, vehicle_id, portfolio_company_id, sponsor_fund_id, sponsor_id, deal_type, entry_date::text as entry_date, exit_date, is_active, currency from core.investment where id = $1',
        [opened.investmentId],
      ),
    ).toEqual({
      investment_number: opened.investmentNumber,
      vehicle_id: commitment.vehicleId,
      portfolio_company_id: opened.portfolioCompanyId,
      sponsor_fund_id: fund.id,
      sponsor_id: fund.sponsorId,
      deal_type: 'deal_type.primary_fund',
      entry_date: ENTRY_DATE,
      exit_date: null,
      is_active: true,
      currency: 'USD',
    });
    // The company that stands for the fund: its name, its canonical name, nothing else.
    expect(await standIns(fund.canonicalName)).toEqual([
      {
        id: opened.portfolioCompanyId,
        name: fund.name,
        sector: null,
        geography: null,
        description: FUND_STAND_IN_DESCRIPTION,
      },
    ]);
    expect(FUND_STAND_IN_DESCRIPTION).toBe('Stands for the fund in a fund commitment.');
    expect(await positionOf(commitment.id)).toBe(opened.investmentId);

    const actor = principalOf('ops.one').userId;
    expect(await audits('investment.create', 'req-cp-open')).toEqual([
      {
        entity: 'core.investment',
        entity_id: opened.investmentId,
        actor_id: actor,
        details: {
          investmentNumber: opened.investmentNumber,
          commitmentId: commitment.id,
          vehicleId: commitment.vehicleId,
          portfolioCompanyId: opened.portfolioCompanyId,
          portfolioCompanyCreated: true,
          sponsorId: fund.sponsorId,
          sponsorFundId: fund.id,
          dealType: 'deal_type.primary_fund',
          entryDate: ENTRY_DATE,
          currency: 'USD',
        },
      },
    ]);
    expect(await audits('commitment.link_position', 'req-cp-open')).toEqual([
      {
        entity: 'core.commitment',
        entity_id: commitment.id,
        actor_id: actor,
        details: { positionId: opened.investmentId, investmentNumber: opened.investmentNumber },
      },
    ]);
    // History holds the link: the last image of the commitment names the position.
    const history = await h.runtime.db.query<{ op: string; position_id: string | null }>(
      "select op, row_image ->> 'position_id' as position_id from core.commitment_history where row_id = $1 order by history_id",
      [commitment.id],
    );
    expect(history.at(-1)).toEqual({ op: 'UPDATE', position_id: opened.investmentId });
  });

  it('refuses a second position on a commitment that has one, and writes nothing', async () => {
    const commitment = pooled();
    const held = await positionOf(commitment.id);
    expect(held).not.toBeNull();
    const before = await positions();

    expect(await refusal(open('ops.one', commitment.id, 'req-cp-second'))).toEqual({
      status: 409,
      code: 'conflict',
    });

    expect(await positions()).toEqual(before);
    expect(await positionOf(commitment.id)).toBe(held);
    expect(await audits('investment.create', 'req-cp-second')).toEqual([]);
    expect(await audits('commitment.link_position', 'req-cp-second')).toEqual([]);
  });

  it('writes the company that stands for a fund once: a second commitment to the fund finds it', async () => {
    const first = pooled();
    const fund = fundOf(first);
    const firstCompany = (await standIns(fund.canonicalName))[0]!.id;
    // A pooled commitment of another vehicle to the same fund, written as the seed writes one.
    const vehicle = h.dataset.vehicles.find(
      (v) =>
        v.id !== first.vehicleId &&
        !h.dataset.commitments.some(
          (c) => c.vehicleId === v.id && c.sponsorFundId === fund.id && c.clientId === null,
        ),
    )!;
    const second = (
      await h.runtime.db.query<{ id: string }>(
        "insert into core.commitment (vehicle_id, sponsor_fund_id, amount, commitment_date) values ($1, $2, 15000000, '2025-03-31') returning id",
        [vehicle.id, fund.id],
      )
    )[0]!.id;
    const before = await positions();

    const opened = await open('ops.one', second, 'req-cp-same-fund');

    expect(opened).toMatchObject({
      commitmentId: second,
      investmentNumber: numbered(before.highest + 1),
      portfolioCompanyId: firstCompany,
      portfolioCompanyCreated: false,
      vehicleId: vehicle.id,
      sponsorFundId: fund.id,
    });
    expect(await standIns(fund.canonicalName)).toHaveLength(1);
    expect(await positionOf(second)).toBe(opened.investmentId);
    // Two positions in the fund, one per vehicle, each named by its own commitment.
    expect(opened.investmentId).not.toBe(await positionOf(first.id));
    expect((await audits('investment.create', 'req-cp-same-fund'))[0]?.details).toMatchObject({
      commitmentId: second,
      portfolioCompanyCreated: false,
    });
    expect(await audits('commitment.link_position', 'req-cp-same-fund')).toHaveLength(1);
  });

  it('refuses a client-directed commitment, and writes nothing', async () => {
    const directed = h.dataset.commitments.find((c) => c.clientId !== null)!;
    const before = await positions();

    expect(await refusal(open('ops.one', directed.id, 'req-cp-directed'))).toEqual({
      status: 422,
      code: 'workflow-precondition',
    });

    expect(await positions()).toEqual(before);
    expect(await positionOf(directed.id)).toBeNull();
    expect(await audits('investment.create', 'req-cp-directed')).toEqual([]);
    expect(await audits('commitment.link_position', 'req-cp-directed')).toEqual([]);
  });

  it('opens nothing for a commitment that is not on record', async () => {
    expect(
      await refusal(open('ops.one', '00000000-0000-4000-8000-00000000cafe', 'req-cp-absent')),
    ).toEqual({ status: 404, code: 'not-found' });
  });

  it('opens nothing for a caller who may not write commitments: the commitment is not theirs to lock', async () => {
    // A pooled commitment with no position yet. The deal team reads it, and may write a position
    // and a company, but a commitment is written by operations and the system actor only.
    const commitment = h.dataset.commitments.filter((c) => c.clientId === null)[1]!;
    expect(await positionOf(commitment.id)).toBeNull();
    const fund = fundOf(commitment);
    const before = await positions();

    expect(await refusal(open('deal.one', commitment.id, 'req-cp-deal-team'))).toEqual({
      status: 404,
      code: 'not-found',
    });

    expect(await positions()).toEqual(before);
    expect(await positionOf(commitment.id)).toBeNull();
    expect(await standIns(fund.canonicalName)).toEqual([]);
    expect(await audits('investment.create', 'req-cp-deal-team')).toEqual([]);
  });
});

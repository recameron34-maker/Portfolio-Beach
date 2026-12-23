import { beforeEach, describe, expect, it } from 'vitest';
import { cashFlowPage } from '@pb/contracts';
import type { CashFlowPage } from '@pb/contracts';
import { ledgerTotals } from '@pb/workflows';
import {
  ID,
  cashFlowPageOf,
  contribution,
  distribution,
  fundCall,
} from '../../pages/capital/cash-flow-fixtures.js';
import { cashFlowsPath } from '../../pages/capital/cash-flows.js';
import type { CashFlowSearch } from '../../pages/capital/cash-flows.js';
import { investmentFixture, investmentPageFixture } from '../../test/fixtures.js';
import { getKey } from '../keys.js';
import { createPreviewFetch } from '../shim.js';
import { AS_OF, USERS, buildWorld, send } from '../test-fixtures.js';
import { LEDGER_PATH } from './cashFlows.js';

/*
 * The simulated ledger (routes/cashFlows.ts): the payments recorded for a reader, narrowed as the
 * page asks, with their sums by the rule of the API and the investments' own figures beside them.
 */

const never: typeof fetch = () =>
  Promise.reject(new Error('real fetch must not be called for API routes'));
const who = USERS.ops.externalId;

const EARLIER = '0197a000-0000-7000-8000-00000000c0f1';
const first = () => ({ ...contribution(), id: EARLIER, date: '2025-01-10', amount: '-200000' });
/** Newest first, as the API lists them. */
const ROWS = [distribution(), contribution(), fundCall(), first()];

/** The one investment of these payments, whose page shows what they come to. */
const held = investmentFixture({
  id: ID.investment,
  vehicleId: ID.vehicle,
  sponsorId: ID.sponsor,
  sponsorFundId: ID.fund,
  entryDate: '2025-01-10',
  invested: '2000000.00',
  distributions: '250000.50',
});
const WHOLE: CashFlowPage = cashFlowPageOf(ROWS, {
  totals: {
    currency: 'USD',
    ...ledgerTotals(
      ROWS.map((row) => ({
        ...row,
        count: 1,
        why: row.investmentId === null ? ('no_investment' as const) : null,
      })),
    ),
    shown: {
      asOf: AS_OF,
      investments: 1,
      paidIn: '2000000',
      received: '250000.5',
      stated: null,
      missing: 0,
    },
  },
});

let demo: typeof fetch;
beforeEach(() => {
  const { fixtures } = buildWorld();
  const recorded: [string, unknown][] = [
    [LEDGER_PATH, WHOLE],
    ['/api/v1/investments?limit=200', investmentPageFixture([held])],
  ];
  for (const [path, answer] of recorded) {
    fixtures.bodies[path] = JSON.stringify(answer);
    fixtures.responses[getKey(who, path)] = {
      status: 200,
      contentType: 'application/json',
      body: path,
    };
  }
  demo = createPreviewFetch(fixtures, never);
});

const ask = async (
  search: CashFlowSearch,
  limit = 200,
  cursor: string | null = null,
): Promise<CashFlowPage> => {
  const answer = await send(demo, who, 'GET', cashFlowsPath(search, limit, cursor));
  expect(answer.status).toBe(200);
  return cashFlowPage.parse(answer.json);
};
const ids = ({ items }: CashFlowPage): string[] => items.map(({ id }) => id);

describe('preview: the ledger', () => {
  it('replays the whole of it as it was recorded', async () => {
    expect(await ask({})).toEqual(WHOLE);
  });

  it('gives a page at a time, with the sums on the first alone', async () => {
    const one = await ask({}, 3);
    expect(ids(one)).toEqual([ID.distribution, ID.contribution, ID.fundCall]);
    expect(one.totals).toEqual(WHOLE.totals);
    const two = await ask({}, 3, one.nextCursor);
    expect(ids(two)).toEqual([EARLIER]);
    expect(two).toMatchObject({ nextCursor: null, totals: null });
  });

  it('narrows it by each filter of the page', async () => {
    expect(ids(await ask({ vehicle: ID.secondVehicle }))).toEqual([ID.fundCall]);
    expect(ids(await ask({ fund: ID.secondFund }))).toEqual([ID.fundCall]);
    expect(ids(await ask({ sponsor: ID.secondSponsor }))).toEqual([ID.fundCall]);
    expect(ids(await ask({ investment: ID.investment }))).toEqual([
      ID.distribution,
      ID.contribution,
      EARLIER,
    ]);
    expect(ids(await ask({ type: 'flow_type.distribution' }))).toEqual([ID.distribution]);
    expect(ids(await ask({ from: '2025-04-01', to: '2025-05-15' }))).toEqual([
      ID.contribution,
      ID.fundCall,
    ]);
    expect(ids(await ask({ q: 'CEDAR beach' }))).toEqual([
      ID.distribution,
      ID.contribution,
      EARLIER,
    ]);
    expect(ids(await ask({ q: 'cedar buyout' }))).toEqual([]);
  });

  it('adds up what is left, beside what the pages show of the same investments', async () => {
    const { totals } = await ask({ vehicle: ID.vehicle });
    expect(totals).toMatchObject({
      count: 3,
      paidIn: '2000000',
      received: '250000.5',
      apart: [],
      shown: { asOf: AS_OF, investments: 1, paidIn: '2000000', received: '250000.5' },
    });
    // No page has a figure of one type, of some words or of some days.
    for (const search of [
      { type: 'flow_type.contribution' },
      { q: 'cedar' },
      { from: '2025-02-01' },
      { to: '2025-05-15' },
      { vehicle: ID.secondVehicle },
    ])
      expect((await ask(search)).totals?.shown, JSON.stringify(search)).toBeNull();
  });

  it('sets apart what no figure counts, by the day the investment was made too', async () => {
    const { totals } = await ask({ to: '2025-01-09' });
    expect(totals).toMatchObject({ count: 0, apart: [] });
    const all = await ask({ to: AS_OF });
    expect(all.totals?.apart).toEqual(WHOLE.totals?.apart);
    expect(all.totals?.shown).toEqual(WHOLE.totals?.shown);
  });

  it('answers a reader whose ledger was not recorded as every request outside the recordings', async () => {
    const other = await send(demo, USERS.head.externalId, 'GET', cashFlowsPath({}, 100, null));
    expect(other.status).toBe(404);
  });
});

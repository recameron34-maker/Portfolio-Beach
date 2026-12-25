import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import pino from 'pino';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Principal } from '@pb/adapters';
import { D, pacingByVintage } from '@pb/calc';
import {
  EXPOSURE_DIMENSIONS,
  analyticsSummary,
  commitmentList,
  pacingConfig,
  pacingPlanFor,
  pacingView,
} from '@pb/contracts';
import type { PacingView } from '@pb/contracts';
import type { DbHandle } from '@pb/db';
import { createTestDb } from '@pb/db/testing';
import definitions from '../../../../config/definitions.json' with { type: 'json' };
import pacingJson from '../../../../config/pacing.json' with { type: 'json' };
import { PacingService } from '../analytics/pacing.service.js';
import type { Logger } from '../common/logging.js';
import { DbService } from '../db/db.service.js';
import { openCommitmentPosition } from '../portfolio/commitment-position.js';
import { startOverConfig } from './config-copy.js';
import { startHarness } from './harness.js';
import type { Harness } from './harness.js';

const config = pacingConfig.parse(pacingJson);
const PROGRAM = 'Beach Primary Program';
const ACCOUNT = 'Client Gamma Separate Account';

/**
 * Builds the runtime over a record, with config/pacing.json's plans replaced by the ones given:
 * null when it starts, else what stopped it.
 */
const startWithPlans = (
  db: DbHandle,
  plans: readonly unknown[],
  logger?: Logger,
): Promise<unknown> =>
  startOverConfig(
    db,
    (dir) => writeFileSync(join(dir, 'pacing.json'), JSON.stringify({ ...pacingJson, plans })),
    logger,
  );

describe('config/pacing.json at startup, beside the record', () => {
  it('starts over a record with no vehicle yet, and says the vehicles of the plans were not checked', async () => {
    const lines: string[] = [];
    const logger = pino({ level: 'warn' }, { write: (line: string) => void lines.push(line) });
    const db = await createTestDb();
    try {
      expect(await startWithPlans(db, pacingJson.plans, logger)).toBeNull();
    } finally {
      await db.close();
    }
    const warned = lines
      .map((line) => JSON.parse(line) as { msg?: string; plans?: number })
      .filter((line) => line.msg?.includes('pacing plans'));
    expect(warned).toEqual([
      expect.objectContaining({
        plans: pacingJson.plans.length,
        msg: 'no vehicle on record, so the vehicles of the pacing plans were not checked at start; the pacing view checks them once vehicles are on record',
      }),
    ]);
  });

  it('reports no plan off the record from the view while the record holds no vehicle', async () => {
    // No book is loaded to hold the names yet, so a plan cannot be told to be misnamed.
    const lines: string[] = [];
    const logger = pino({ level: 'info' }, { write: (line: string) => void lines.push(line) });
    const operations: Principal = {
      userId: '7e000000-0000-4000-8000-000000000049',
      externalId: 'ops.empty',
      displayName: 'Operations on an empty record',
      roles: ['operations'],
      clientIds: [],
    };
    const db = await createTestDb();
    try {
      const service = new PacingService(new DbService(db), config, logger, definitions);
      expect((await service.view(operations, 'req-empty', '2025-12-31')).vehicles).toEqual([]);
    } finally {
      await db.close();
    }
    expect(lines).toEqual([]);
  });
});

describe('GET /analytics/pacing (M17, docs/08 section 14, decision 0033)', () => {
  let h: Harness;
  beforeAll(async () => {
    h = await startHarness();
  });
  afterAll(async () => {
    await h.close();
  });

  const get = async <T>(who: string, path: string, parse: (body: unknown) => T, requestId = 'r') =>
    parse(
      (
        await h
          .http()
          .get(`${path}?asOf=${h.dataset.asOf}`)
          .set('authorization', h.as(who))
          .set('x-request-id', requestId)
          .expect(200)
      ).body,
    );
  const pacingFor = (who: string, requestId = 'req-pacing'): Promise<PacingView> =>
    get(who, '/api/v1/analytics/pacing', (body) => pacingView.parse(body), requestId);
  const auditCount = async (action: string, requestId: string): Promise<number> => {
    const rows = await h.runtime.db.query<{ n: number }>(
      `select count(*)::int as n from audit.event where action = '${action}' and request_id = '${requestId}'`,
    );
    return rows[0]?.n ?? -1;
  };

  it('starts over a book whose vehicles are not those of config, and says each such plan by its path and never by the vehicle', async () => {
    // Somebody's own book keeps its plans on record: the plans of config are those of the made-up
    // one, and naming none of its vehicles is no fault of the book.
    const lines: string[] = [];
    const logger = pino({ level: 'info' }, { write: (line: string) => void lines.push(line) });
    const said = (): Record<string, unknown>[] =>
      lines
        .splice(0)
        .map((line) => JSON.parse(line) as Record<string, unknown>)
        .filter(({ file }) => file === 'pacing.json');
    // The seeded book holds the vehicle of every committed plan, and a client's own account is a
    // vehicle like any other.
    const account = { vehicle: ACCOUNT, currency: 'USD', years: { '2021': '9000000.00' } };
    expect(await startWithPlans(h.runtime.db, [...pacingJson.plans, account], logger)).toBeNull();
    expect(said()).toEqual([]);
    const typo = { vehicle: 'Beach Primary Programme', currency: 'USD', years: { '2024': '1.00' } };
    expect(await startWithPlans(h.runtime.db, [...pacingJson.plans, typo], logger)).toBeNull();
    const [line, ...others] = said();
    expect(others).toEqual([]);
    expect(line).toMatchObject({
      level: 40,
      path: 'plans.1.vehicle',
      msg: 'a pacing plan of config names a vehicle that is not on record, so nothing is set beside it',
    });
    expect(JSON.stringify(line)).not.toContain('Programme');
  });

  it('reports a plan whose vehicle is not on record once and by its path, when the book came after the start', async () => {
    // A start over a record with no vehicle yet checks no plan (the test above); once the book is
    // loaded, the view reads the vehicles the plans name for a reader entitled to every client,
    // and says the first time it finds a plan that names none. The API keeps serving.
    const principalOf = (externalId: string): Principal => {
      const user = h.dataset.users.find((u) => u.externalId === externalId)!;
      return {
        userId: user.id,
        externalId: user.externalId,
        displayName: user.displayName,
        roles: [...user.roles],
        clientIds: [...user.clientIds],
      };
    };
    const lines: string[] = [];
    const logger = pino({ level: 'info' }, { write: (line: string) => void lines.push(line) });
    const typo = { vehicle: 'Beach Primary Programme', currency: 'USD', years: { '2024': '1.00' } };
    const service = new PacingService(
      h.app.get(DbService),
      pacingConfig.parse({ ...pacingJson, plans: [...pacingJson.plans, typo] }),
      logger,
      definitions,
    );
    // A reader who is shown no plan of a vehicle without commitments reads no planned name.
    await service.view(principalOf('viewer.one'), 'req-off-record-0', h.dataset.asOf);
    expect(lines).toEqual([]);
    const ops = principalOf('ops.one');
    const first = await service.view(ops, 'req-off-record-1', h.dataset.asOf);
    await service.view(ops, 'req-off-record-2', h.dataset.asOf);
    expect(first.vehicles.map((v) => v.vehicleName)).toContain(PROGRAM);
    expect(lines.map((line) => JSON.parse(line) as Record<string, unknown>)).toEqual([
      expect.objectContaining({ level: 40, file: 'pacing.json', path: 'plans.1.vehicle' }),
    ]);
    expect(lines.join('\n')).not.toContain('Programme');
  });

  it('requires authentication, defaults the date to the clock and refuses unknown query keys', async () => {
    await h.http().get('/api/v1/analytics/pacing').expect(401);
    const res = await h
      .http()
      .get('/api/v1/analytics/pacing')
      .set('authorization', h.as('viewer.one'))
      .expect(200);
    expect(pacingView.parse(res.body).asOf).toBe(h.dataset.asOf);
    await h
      .http()
      .get('/api/v1/analytics/pacing?junk=1')
      .set('authorization', h.as('viewer.one'))
      .expect(400);
  });

  it('answers rule 14.1 over the commitments the caller may read, by vehicle, beside the plan of config', async () => {
    const asOfYear = Number(h.dataset.asOf.slice(0, 4));
    for (const who of ['viewer.one', 'ops.one', 'ir.one', 'ir.two']) {
      const view = await pacingFor(who);
      const list = await get(who, '/api/v1/commitments', (body) => commitmentList.parse(body));
      const names = [...new Set(list.items.map((r) => r.vehicleName))].sort();
      expect(
        view.vehicles.map((v) => v.vehicleName),
        who,
      ).toEqual(names);
      for (const vehicle of view.vehicles) {
        const rows = list.items.filter((r) => r.vehicleId === vehicle.vehicleId);
        const commitments = rows.map((r) => ({
          vintage: r.vintage,
          amount: r.amount!,
          currency: 'USD',
        }));
        const plan = pacingPlanFor(config, vehicle.vehicleName);
        const expected = pacingByVintage({ currency: 'USD', commitments, plan });
        // The total stops at the year of the date: a plan year that has not begun is not yet to be met.
        const toDate = pacingByVintage({
          currency: 'USD',
          commitments,
          plan:
            plan === null
              ? null
              : {
                  currency: plan.currency,
                  years: Object.fromEntries(
                    Object.entries(plan.years).filter(([year]) => Number(year) <= asOfYear),
                  ),
                },
        });
        expect(vehicle).toMatchObject({
          ...expected,
          // A plan year still ahead is compared with nothing, here and for every reader of the route.
          years: expected.years.map((year) =>
            year.year > asOfYear && year.planned !== null
              ? {
                  ...year,
                  difference: null,
                  shareOfPlan: null,
                  reason: 'plan_year_ahead',
                  ahead: true,
                }
              : { ...year, ahead: year.year > asOfYear },
          ),
          total: toDate.total,
          commitments: rows.length,
        });
        expect(vehicle.hasPlan).toBe(vehicle.vehicleName === PROGRAM);
        if (vehicle.hasPlan) {
          const ahead = vehicle.years.filter((year) => year.ahead);
          expect(ahead.length).toBeGreaterThan(0);
          for (const year of ahead)
            expect(year).toMatchObject({
              difference: null,
              shareOfPlan: null,
              reason: 'plan_year_ahead',
            });
          expect(vehicle.total.plannedYears).toBe(
            vehicle.years.filter((y) => !y.ahead && y.planned !== null).length,
          );
          expect(vehicle.total.plannedYears).toBeLessThan(expected.total.plannedYears);
        }
      }
    }
  });

  it('shows a vehicle with no plan as missing, never as zero, and a client account only to the entitled (SEC-5.2)', async () => {
    const viewer = await pacingFor('viewer.one', 'req-pacing-viewer');
    expect(viewer.vehicles.map((v) => v.vehicleName)).toEqual([PROGRAM]);
    expect(await auditCount('commitment.read', 'req-pacing-viewer')).toBe(0);
    expect(await auditCount('analytics.read', 'req-pacing-viewer')).toBe(1);

    const ops = await pacingFor('ops.one', 'req-pacing-ops');
    expect(ops.vehicles.map((v) => v.vehicleName)).toEqual([PROGRAM, ACCOUNT]);
    expect(await auditCount('commitment.read', 'req-pacing-ops')).toBe(1);
    const account = ops.vehicles.find((v) => v.vehicleName === ACCOUNT)!;
    expect(account.hasPlan).toBe(false);
    expect(account.years.length).toBeGreaterThan(0);
    for (const year of account.years)
      expect(year).toMatchObject({ planned: null, shareOfPlan: null, reason: 'no_plan' });
    expect(account.total).toMatchObject({ committed: null, planned: null, reason: 'no_plan' });
    // The program reads the same for both: a client's account is never added to it.
    expect(ops.vehicles.find((v) => v.vehicleName === PROGRAM)).toEqual(viewer.vehicles[0]);
  });

  it('answers rule 14.2 over the held NAV the caller may read: the shares of the Exposure tab, beside the ranges of config', async () => {
    for (const who of ['viewer.one', 'deal.three']) {
      const view = await pacingFor(who);
      const summary = await get(who, '/api/v1/analytics/summary', (body) =>
        analyticsSummary.parse(body),
      );
      expect(view.exposure.base).toBe('held_nav');
      expect(view.exposure.activePositions).toBe(summary.activeInvestments);
      expect(view.exposure.dimensions.map((d) => d.dimension)).toEqual([...EXPOSURE_DIMENSIONS]);
      for (const cut of view.exposure.dimensions) {
        const buckets = summary.exposures[cut.dimension];
        const ranges = config.exposure.ranges[cut.dimension];
        const held = buckets.reduce((sum, b) => (b.nav === null ? sum : sum.plus(b.nav)), D('0'));
        expect(D(view.exposure.heldNav!).eq(held), who).toBe(true);
        for (const bucket of buckets) {
          const line = cut.lines.find((l) => l.key === bucket.key)!;
          expect(line, bucket.key).toMatchObject({
            label: bucket.label,
            amount: bucket.nav,
            share: bucket.navShare,
          });
        }
        // Every code with a range has a line; nothing held there is a line of zero.
        for (const [code, range] of Object.entries(ranges)) {
          const line = cut.lines.find((l) => l.key === code)!;
          expect(line.reason, code).toBeNull();
          expect(D(line.low ?? '0').eq(range.low ?? '0')).toBe(true);
          expect(D(line.high ?? '1').eq(range.high ?? '1')).toBe(true);
          const share = D(line.share!);
          const status =
            range.low !== null && share.lt(range.low)
              ? 'below'
              : range.high !== null && share.gt(range.high)
                ? 'above'
                : 'within';
          expect(line.status, code).toBe(status);
        }
        // A bucket config gives no range shows its share alone (the seeded book has one by sector).
        const unranged = cut.lines.filter((l) => !(l.key in ranges));
        if (cut.dimension === 'sector') expect(unranged.length).toBeGreaterThan(0);
        for (const line of unranged)
          expect(line).toMatchObject({ status: null, low: null, high: null, reason: 'no_range' });
        expect(cut.outOfRange).toBe(
          cut.lines.filter((l) => l.status === 'below' || l.status === 'above').length,
        );
        if (cut.dimension === 'sector') expect(cut.outOfRange).toBeGreaterThan(0);
        const amounts = cut.lines.map((l) => (l.amount === null ? -1 : Number(l.amount)));
        expect(amounts).toEqual([...amounts].sort((a, b) => b - a));
      }
    }
  });

  it('builds the base only from the positions the caller may read, and tells a reader outside a wall nothing a reader inside is not told (SEC-5.3)', async () => {
    const raw = async (who: string): Promise<{ body: unknown; view: PacingView }> => {
      const res = await h
        .http()
        .get(`/api/v1/analytics/pacing?asOf=${h.dataset.asOf}`)
        .set('authorization', h.as(who))
        .expect(200);
      return { body: res.body, view: pacingView.parse(res.body) };
    };
    const outside = await raw('viewer.one');
    const inside = await raw('deal.three');
    expect(outside.view.exposure.activePositions).toBe(inside.view.exposure.activePositions - 1);
    expect(D(outside.view.exposure.heldNav!).lt(inside.view.exposure.heldNav!)).toBe(true);
    // What a reader outside the wall is not shown changes a flag: the figure is the reader's own.
    const flagged = (view: PacingView): number =>
      view.exposure.dimensions.find((d) => d.dimension === 'geography')!.outOfRange;
    expect(flagged(outside.view)).not.toBe(flagged(inside.view));
    // A wall never reveals that a record exists: the answer outside has the keys of the answer
    // inside and no mark of what is left out, on this date or an earlier one.
    const keysOf = (body: unknown): string[] =>
      Object.keys((body as { exposure: Record<string, unknown> }).exposure).sort();
    expect(keysOf(outside.body)).toEqual([
      'activePositions',
      'base',
      'dimensions',
      'heldNav',
      'withoutValue',
    ]);
    expect(keysOf(outside.body)).toEqual(keysOf(inside.body));
    expect(JSON.stringify(outside.body)).not.toContain('partial');
    const earlier = await h
      .http()
      .get('/api/v1/analytics/pacing?asOf=2020-12-31')
      .set('authorization', h.as('viewer.one'))
      .expect(200);
    expect(JSON.stringify(earlier.body)).not.toContain('partial');
  });
});

describe('GET /analytics/pacing when a commitment sits behind a wall', () => {
  let h: Harness;
  let hidden: { id: string; amount: string };
  beforeAll(async () => {
    h = await startHarness();
    const program = h.dataset.vehicles.find((v) => v.name === PROGRAM)!;
    hidden = h.dataset.commitments.find((c) => c.vehicleId === program.id && c.clientId === null)!;
    const ops = h.dataset.users.find((u) => u.externalId === 'ops.one')!;
    const principal: Principal = {
      userId: ops.id,
      externalId: ops.externalId,
      displayName: ops.displayName,
      roles: [...ops.roles],
      clientIds: [...ops.clientIds],
    };
    const opened = await h.app
      .get(DbService)
      .run(principal, 'req-pacing-open', (tx, audit) =>
        openCommitmentPosition(tx, audit, { id: hidden.id }, '2025-03-31'),
      );
    // A wall nobody belongs to: the commitment follows the wall of its position (migration 0025).
    const wall = '7e000000-0000-4000-8000-000000000043';
    await h.runtime.db.query(
      `insert into core.wall (id, name, description) values ('${wall}', 'Project Sandbar Forty Three', 'One fund position')`,
    );
    await h.runtime.db.query(
      `insert into core.walled_record (wall_id, entity, entity_id) values ('${wall}', 'investment', '${opened.investmentId}')`,
    );
  });
  afterAll(async () => {
    await h.close();
  });

  it('leaves the commitment out of every figure and says nothing of it, for every caller outside the wall (SEC-5.3)', async () => {
    for (const who of ['viewer.one', 'ops.one']) {
      const res = await h
        .http()
        .get(`/api/v1/analytics/pacing?asOf=${h.dataset.asOf}`)
        .set('authorization', h.as(who))
        .expect(200);
      const view = pacingView.parse(res.body);
      const program = view.vehicles.find((v) => v.vehicleName === PROGRAM)!;
      const all = h.dataset.commitments.filter(
        (c) => h.dataset.vehicles.find((v) => v.id === c.vehicleId)?.name === PROGRAM,
      );
      expect(program.commitments, who).toBe(all.length - 1);
      const whole = all.reduce((sum, c) => sum.plus(c.amount), D('0'));
      expect(
        D(program.committedAllYears)
          .plus(program.apart.noVintage.amount)
          .eq(whole.minus(hidden.amount)),
      ).toBe(true);
      expect(JSON.stringify(res.body)).not.toContain(hidden.id);
      // No mark of what is left out: a reader outside the wall is not told a record exists.
      expect(JSON.stringify(res.body)).not.toContain('partial');
    }
  });

  it('gives the plan of a vehicle only to a reader who reads a commitment of it or is entitled to every client (SEC-5.2)', async () => {
    const empty = h.dataset.vehicles.find(
      (v) => !h.dataset.commitments.some((c) => c.vehicleId === v.id),
    )!;
    const plans = h.runtime.pacing.plans;
    plans.push(
      { vehicle: ACCOUNT, currency: 'USD', years: { '2019': '7000000.00', '2021': '9000000.00' } },
      { vehicle: empty.name, currency: 'USD', years: { '2020': '5000000.00' } },
    );
    try {
      const read = async (who: string): Promise<{ text: string; view: PacingView }> => {
        const res = await h
          .http()
          .get(`/api/v1/analytics/pacing?asOf=${h.dataset.asOf}`)
          .set('authorization', h.as(who))
          .expect(200);
        return { text: JSON.stringify(res.body), view: pacingView.parse(res.body) };
      };
      // A viewer is entitled to no client: neither the account nor its plan is given, and a
      // planned vehicle the viewer reads nothing of is not listed with a zero it cannot prove.
      const viewer = await read('viewer.one');
      expect(viewer.view.vehicles.map((v) => v.vehicleName)).toEqual([PROGRAM]);
      expect(viewer.text).not.toContain(ACCOUNT);
      expect(viewer.text).not.toContain('7000000');
      expect(viewer.text).not.toContain(empty.name);
      // Operations reads every client: the account beside its plan, and the vehicle with a plan
      // and nothing committed yet, which is wholly under it.
      const ops = await read('ops.one');
      const account = ops.view.vehicles.find((v) => v.vehicleName === ACCOUNT)!;
      expect(account.hasPlan).toBe(true);
      expect(account.years.find((y) => y.year === 2019)).toMatchObject({ planned: '7000000' });
      const planned = ops.view.vehicles.find((v) => v.vehicleName === empty.name)!;
      expect(planned).toMatchObject({ hasPlan: true, commitments: 0 });
      expect(planned.total).toMatchObject({ committed: '0', planned: '5000000' });
      expect(D(planned.total.difference!).eq('-5000000')).toBe(true);
    } finally {
      plans.splice(-2);
    }
  });
});

describe('GET /analytics/pacing with plans on record (decision 0041, D22)', () => {
  let h: Harness;
  /** Two vehicles with no commitment of anybody's, which only a plan can bring on the page. */
  let empty: { id: string; name: string };
  let other: { id: string; name: string };
  const idOf = (name: string): string => h.dataset.vehicles.find((v) => v.name === name)!.id;
  beforeAll(async () => {
    h = await startHarness();
    const uncommitted = h.dataset.vehicles.filter(
      (v) => !h.dataset.commitments.some((c) => c.vehicleId === v.id),
    );
    empty = uncommitted[0]!;
    other = uncommitted[1]!;
  });
  afterAll(async () => {
    await h.close();
  });

  const write = (
    vehicleId: string,
    year: number,
    amount: string,
    { status = 'approved', currency = 'USD' } = {},
  ) =>
    h.runtime.db.query(
      `insert into mon.pacing_plan (vehicle_id, year, target_commitments, status, currency)
       values ('${vehicleId}', ${year}, ${amount}, 'record_status.${status}', '${currency}')`,
    );
  const read = async (who: string): Promise<PacingView> =>
    pacingView.parse(
      (
        await h
          .http()
          .get(`/api/v1/analytics/pacing?asOf=${h.dataset.asOf}`)
          .set('authorization', h.as(who))
          .expect(200)
      ).body,
    );
  const plannedIn = ({ vehicles }: PacingView, name: string): Record<number, string | null> =>
    Object.fromEntries(
      (vehicles.find((v) => v.vehicleName === name)?.years ?? []).map((y) => [y.year, y.planned]),
    );

  it('keeps the plan of config for a vehicle with none on record', async () => {
    const view = await read('ops.one');
    const program = view.vehicles.find((v) => v.vehicleName === PROGRAM)!;
    expect(program).toMatchObject({ hasPlan: true, planOnRecord: false });
    expect(plannedIn(view, PROGRAM)[2018]).toBe('100000000');
    expect(view.vehicles.find((v) => v.vehicleName === ACCOUNT)).toMatchObject({
      hasPlan: false,
      planOnRecord: false,
    });
  });

  it('sets the commitments beside the plan on record, whole and in force, in place of the one of config', async () => {
    await write(idOf(PROGRAM), 2018, '90000000.00', { status: 'superseded' });
    await write(idOf(PROGRAM), 2018, '80000000.00');
    await write(idOf(PROGRAM), 2024, '0.00');
    await write(idOf(PROGRAM), 2026, '60000000.00');
    for (const who of ['ops.one', 'viewer.one']) {
      const view = await read(who);
      const program = view.vehicles.find((v) => v.vehicleName === PROGRAM)!;
      expect(program, who).toMatchObject({ hasPlan: true, planOnRecord: true });
      const planned = plannedIn(view, PROGRAM);
      expect(planned).toMatchObject({ 2018: '80000000', 2024: '0', 2026: '60000000' });
      // A year config plans and the record does not has no plan: the two are never mixed.
      expect(planned[2022]).toBeNull();
      expect(program.total).toMatchObject({ planned: '80000000', plannedYears: 2 });
      expect(program.years.find((y) => y.year === 2026)).toMatchObject({
        reason: 'plan_year_ahead',
        ahead: true,
      });
    }
  });

  it('lists a vehicle with a plan and no commitment yet for whoever reads every client, and for nobody else', async () => {
    await write(empty.id, 2025, '40000000.00');
    await write(idOf(ACCOUNT), 2021, '9000000.00');
    const ops = await read('ops.one');
    expect(ops.vehicles.find((v) => v.vehicleName === empty.name)).toMatchObject({
      commitments: 0,
      hasPlan: true,
      planOnRecord: true,
      total: { committed: '0', planned: '40000000' },
    });
    expect(plannedIn(ops, ACCOUNT)[2021]).toBe('9000000');
    // A plan of a client's account is that client's matter (SEC-5.2), and the vehicle that only a
    // plan would show stands beside a zero this reader cannot be told of.
    const viewer = await read('viewer.one');
    expect(viewer.vehicles.map((v) => v.vehicleName)).toEqual([PROGRAM]);
    expect(JSON.stringify(viewer)).not.toContain('9000000');
    expect(JSON.stringify(viewer)).not.toContain(empty.name);
  });

  it('compares nothing with a plan that is in another currency than the vehicle', async () => {
    await write(other.id, 2025, '40000000.00', { currency: 'EUR' });
    const vehicle = (await read('ops.one')).vehicles.find((v) => v.vehicleName === other.name)!;
    expect(vehicle.total).toMatchObject({ planned: null, reason: 'plan_in_another_currency' });
  });
});

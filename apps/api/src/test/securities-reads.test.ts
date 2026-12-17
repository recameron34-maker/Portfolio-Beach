import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  auditPage,
  positionSecurities,
  securitiesAtMark,
  securitiesPayoff,
  securityClassRead,
} from '@pb/contracts';
import type { PositionSecurities, SecurityHolding } from '@pb/contracts';
import type { DbHandle } from '@pb/db';
import { createTestDb } from '@pb/db/testing';
import { startOverConfig } from './config-copy.js';
import { startHarness } from './harness.js';
import type { Harness } from './harness.js';
import {
  DRAFT_PERIOD,
  EARLY_MARK,
  EXAMPLE_13,
  EXAMPLE_14,
  EXAMPLE_14_QUARTER,
  GROWTH_DATE,
  LATER_PURCHASE,
  SECURITIES_KIT as K,
  withFixtureNames,
  writeGrowthStack,
} from './securities-kit.js';

/*
 * The reads of a position's securities (decision 0035, slice S9; docs/08 section 15). The growth
 * stack of worked examples 10, 13 and 14 is written onto a made-up co-investment from golden
 * fixtures 42 and 43, and the routes must give the fixtures' answers back from those records:
 * example 14 at the mark, example 13's curve, and example 15's cost per share. Every figure a
 * rule cannot give is null beside its reason; the walled follow-on on the same company shows that
 * no answer totals a company across positions (D21), and the roles that read no securities record
 * are refused.
 */

let h: Harness;
beforeAll(async () => {
  h = await startHarness();
  await writeGrowthStack(h);
}, 120_000);
afterAll(async () => {
  await h.close();
});

const get = (who: string, path: string) => h.http().get(path).set('authorization', h.as(who));
const open = `/api/v1/investments/${K.positionId}`;
const walled = `/api/v1/investments/${K.walledId}`;
const userOf = (externalId: string) => h.dataset.users.find((u) => u.externalId === externalId)!;
const userId = (externalId: string): string => userOf(externalId).id;
const userName = (externalId: string): string => userOf(externalId).displayName;
const classOf = (answer: PositionSecurities, name: string): SecurityHolding =>
  answer.classes.find((c) => c.classId === K.classIds[name])!;

/** A parse by the route's contract that keeps every field: nothing is sent the contract does not name. */
function conforms<T>(schema: { parse: (value: unknown) => T }, body: unknown): T {
  const parsed = schema.parse(body);
  expect(parsed).toEqual(body);
  return parsed;
}

/** The fields an answer of the library has, from a route's answer that carries more beside them. */
const fieldsOf = (answer: object, like: object): Record<string, unknown> =>
  Object.fromEntries(
    Object.keys(like).map((key) => [key, (answer as Record<string, unknown>)[key]]),
  );

describe('the reads reproduce the worked examples from the records', () => {
  it('at the mark: example 14 (fixture 43), on the stack and the quarter of its period end', async () => {
    const res = await get('deal.one', `${open}/securities/at-mark?periodEnd=${GROWTH_DATE}`).expect(
      200,
    );
    const answer = conforms(securitiesAtMark, res.body);
    expect(withFixtureNames(fieldsOf(answer, EXAMPLE_14 as object))).toEqual(EXAMPLE_14);
    expect(answer).toMatchObject({
      investmentId: K.positionId,
      periodEnd: GROWTH_DATE,
      ev: EXAMPLE_14_QUARTER.ev,
      netDebt: EXAMPLE_14_QUARTER.netDebt,
      tolerancePct: '0.01',
      toleranceUsd: '25000.00',
      impliedValue: '45673422.72',
      ties: true,
    });
  });

  it('the payoff curve: example 13 (fixture 42), with the reach of config/securities.json', async () => {
    const res = await get('ops.one', `${open}/securities/payoff?asOf=${GROWTH_DATE}`).expect(200);
    const answer = conforms(securitiesPayoff, res.body);
    expect(withFixtureNames(fieldsOf(answer, EXAMPLE_13 as object))).toEqual(EXAMPLE_13);
    expect(answer).toMatchObject({ investmentId: K.positionId, asOf: GROWTH_DATE, reach: '0.5' });
  });

  it('the holdings: our shares, the preference and conversion, cost per share and value at the mark (examples 10, 14 and 15)', async () => {
    const res = await get('audit.one', `${open}/securities?asOf=${GROWTH_DATE}`).expect(200);
    const answer = conforms(positionSecurities, res.body);
    expect(answer.mark).toEqual({
      periodEnd: GROWTH_DATE,
      mark: '3300000',
      impliedValue: '45673422.72',
      upperEnd: null,
      endless: false,
      reason: null,
    });
    // Every class recorded through the position, by short name.
    expect(answer.classes.map((c) => c.shortName)).toEqual([
      'Common',
      'Options at 2.00',
      'Options at 40.00',
      'Seed Preferred',
      'Series A Preferred',
      'Series B Preferred',
      'Series C Preferred',
    ]);
    // Example 15: Series C cost 25 a share and is worth 38 at the mark; common cost 4 and is worth 13.
    const seriesC = classOf(answer, 'series-c');
    expect(seriesC.holding).toEqual({
      direct: '80000',
      viaVehicle: '0',
      lookThrough: '0',
      held: '80000',
    });
    expect(seriesC.preference).toMatchObject({ perShare: '25', reason: null, missing: [] });
    expect(seriesC.conversion).toEqual({ perUnit: '1', words: '1:1', reason: null, missing: [] });
    expect(seriesC.cost).toMatchObject({ held: '80000', cost: '2000000', averageCost: '25' });
    expect(seriesC.cost.purchases.map((p) => p.pricePaid)).toEqual(['25']);
    expect(seriesC).toMatchObject({
      valuePerShare: '38',
      value: '3040000',
      valueReason: null,
      valueToCost: '1.52',
      valueToCostReason: null,
    });
    const common = classOf(answer, 'common');
    expect(common).toMatchObject({
      valuePerShare: '13',
      value: '260000',
      valueToCost: '3.25',
      preference: null,
      conversion: null,
    });
    expect(common.cost.averageCost).toBe('4');
    // Version 2 of common is the one in effect: the correction superseded version 1.
    expect(common.versionId).toBe(K.commonV2);
    // Example 10: Series A's preference with what it accrued; Series B converts 2:1 after its adjustment.
    const seriesA = classOf(answer, 'series-a');
    expect(seriesA.preference).toMatchObject({ perShare: '18.6048896', reason: null });
    expect(seriesA).toMatchObject({
      valuePerShare: '18.6048896',
      value: '0',
      valueToCost: null,
      valueToCostReason: 'no_shares_held',
    });
    expect(seriesA.cost.reason).toBe('no_shares_held');
    expect(classOf(answer, 'series-b').conversion).toMatchObject({ perUnit: '2', words: '2:1' });
    expect(classOf(answer, 'series-b').valuePerShare).toBe('26');
    expect(classOf(answer, 'options-2').valuePerShare).toBe('11');
    expect(classOf(answer, 'options-40').valuePerShare).toBe('0');
    // As converted (rule 15.6): common 1,000,000, A 700,000, B 800,000 and C 200,000; ours 100,000.
    expect(answer.ownership.asConverted).toMatchObject({
      total: '2700000',
      ours: '100000',
      reason: null,
    });
  });
});

describe('every figure a rule cannot give is null beside its reason', () => {
  it('the seed class records no terms: its preference and conversion name what is missing, and the mark pays it nothing', async () => {
    const answer = positionSecurities.parse(
      (await get('deal.one', `${open}/securities?asOf=${GROWTH_DATE}`).expect(200)).body,
    );
    const seed = classOf(answer, 'seed');
    expect(seed.preference).toMatchObject({ perShare: null, reason: 'term_missing' });
    expect(seed.preference!.missing).toEqual([
      expect.objectContaining({ record: 'class', key: K.classIds.seed }),
    ]);
    expect(seed.conversion).toEqual({
      perUnit: null,
      words: null,
      reason: 'term_missing',
      missing: [{ record: 'class', key: K.classIds.seed, terms: ['convertible'] }],
    });
    // Nothing of it is outstanding: the roll gives it no count, and the waterfall pays it nothing.
    expect(seed.ownership).toBeNull();
    expect(seed).toMatchObject({ valuePerShare: '0', value: '0', valueReason: null });
  });

  it('before the position held anything: no table, nothing held, and the mark of its period end has no holding', async () => {
    // The clock's date: the latest Locked mark on or before it is the early one, before any purchase.
    const answer = conforms(
      positionSecurities,
      (await get('deal.one', `${open}/securities`).expect(200)).body,
    );
    expect(answer.asOf).toBe(h.dataset.asOf);
    expect(answer.mark).toEqual({
      periodEnd: EARLY_MARK.periodEnd,
      mark: '1000000',
      impliedValue: null,
      upperEnd: null,
      endless: false,
      reason: 'no_shares_held',
    });
    for (const row of answer.classes) {
      expect(row.holding.held).toBe('0');
      expect(row).toMatchObject({
        valuePerShare: null,
        value: null,
        valueReason: 'no_shares_held',
      });
      expect(row.valueToCost).toBeNull();
      expect(row.valueToCostReason).not.toBeNull();
    }
    // Series C's terms take effect later: none is in effect on the date.
    expect(classOf(answer, 'series-c')).toMatchObject({
      versionId: null,
      version: null,
      terms: null,
    });
    expect(answer.ownership.tableDate).toBeNull();
    expect(answer.ownership.asConverted).toMatchObject({ total: null, ours: null });
    expect(answer.ownership.asConverted.reason).not.toBeNull();
  });

  it('at the mark: the latest Locked mark on or before today when none is named, and no quarter is borrowed from another period', async () => {
    const early = conforms(
      securitiesAtMark,
      (await get('deal.one', `${open}/securities/at-mark`).expect(200)).body,
    );
    expect(early).toMatchObject({
      periodEnd: EARLY_MARK.periodEnd,
      mark: '1000000',
      reason: 'no_shares_held',
      tieOutReason: 'no_shares_held',
      ev: null,
      netDebt: null,
      reportedValue: null,
      atImplied: null,
      ties: null,
    });
    // A period end with no Locked mark: no mark, and the quarter of example 14 is not read for it.
    const none = conforms(
      securitiesAtMark,
      (await get('deal.one', `${open}/securities/at-mark?periodEnd=2026-06-30`).expect(200)).body,
    );
    expect(none).toMatchObject({
      periodEnd: '2026-06-30',
      mark: null,
      reason: 'no_locked_mark',
      tieOutReason: 'no_locked_mark',
      ev: null,
      netDebt: null,
      reportedValue: null,
      impliedValue: null,
    });
    // A draft mark is no mark, and a draft quarter no reported value.
    const draft = conforms(
      securitiesAtMark,
      (await get('deal.one', `${open}/securities/at-mark?periodEnd=${DRAFT_PERIOD}`).expect(200))
        .body,
    );
    expect(draft).toMatchObject({
      periodEnd: DRAFT_PERIOD,
      mark: null,
      reason: 'no_locked_mark',
      ev: null,
      netDebt: null,
      reportedValue: null,
    });
  });

  it('the holdings value a share at the latest Locked mark on or before the date, passing over a draft', async () => {
    const answer = conforms(
      positionSecurities,
      (await get('deal.one', `${open}/securities?asOf=${DRAFT_PERIOD}`).expect(200)).body,
    );
    expect(answer.asOf).toBe(DRAFT_PERIOD);
    expect(answer.mark).toMatchObject({ periodEnd: GROWTH_DATE, mark: '3300000', reason: null });
    expect(classOf(answer, 'series-c')).toMatchObject({ valuePerShare: '38', value: '3040000' });
    // Common bought after the period end: held and cost on the date, value as the mark covers it
    // (the 20,000 held at its period end), and value to cost per share, 13 / 9.50.
    const common = classOf(answer, 'common');
    expect(common.holding.held).toBe('40000');
    expect(common.cost).toMatchObject({ held: '40000', cost: '380000', averageCost: '9.5' });
    expect(common.cost.purchases.map((p) => [p.movementDate, p.pricePaid])).toEqual([
      ['2026-02-15', '4'],
      [LATER_PURCHASE.movementDate, '15'],
    ]);
    expect(common).toMatchObject({
      valuePerShare: '13',
      value: '260000',
      valueToCost: '1.3684210526',
      valueToCostReason: null,
    });
  });

  it('a curve on a date with no table gives no point and says why', async () => {
    const answer = conforms(
      securitiesPayoff,
      (await get('deal.one', `${open}/securities/payoff?asOf=2025-06-30`).expect(200)).body,
    );
    expect(answer.points).toEqual([]);
    expect(answer.tableDate).toBeNull();
    expect(answer.reason).toBe('stack_incomplete');
  });
});

describe('the class page', () => {
  it('lists every version with who entered, changed and approved it, when and why', async () => {
    const res = await get('head.one', `/api/v1/security-classes/${K.classIds.common}`).expect(200);
    const answer = conforms(securityClassRead, res.body);
    expect(answer).toMatchObject({
      id: K.classIds.common,
      investmentId: K.positionId,
      shortName: 'Common',
      securityType: 'security_type.common',
    });
    expect(answer.versions.map((v) => [v.id, v.version, v.state])).toEqual([
      [K.commonV1, 1, 'Superseded'],
      [K.commonV2, 2, 'Current'],
    ]);
    const [first, second] = answer.versions;
    expect(first!.revisionReason).toBeNull();
    expect(second!.revisionReason).toBe('The name in the documents was read from the wrong page.');
    expect(second!.terms.nameInDocuments).toBe('Common Stock (synthetic)');
    expect(first!.terms.nameInDocuments).toBe('Common (synthetic)');
    expect(second!.enteredBy.id).toBe(userId('deal.one'));
    expect(second!.changedBy.map((p) => p.id)).toEqual([userId('ops.two')]);
    expect(second!.approvedBy.id).toBe(userId('ops.one'));
    for (const person of [second!.enteredBy, ...second!.changedBy, second!.approvedBy]) {
      expect(person.name.length).toBeGreaterThan(0);
    }
    expect(second!.source).toMatchObject({
      documentId: null,
      note: 'Synthetic terms written for a read test; no document.',
      extractionRunId: null,
    });
  });

  it('carries the rights of a version, with the page they were read on', async () => {
    const answer = securityClassRead.parse(
      (await get('deal.one', `/api/v1/security-classes/${K.classIds['series-c']}`).expect(200))
        .body,
    );
    expect(answer.versions).toHaveLength(1);
    expect(answer.versions[0]!.rights).toEqual([
      {
        id: K.seriesCRight,
        rightType: 'right_type.information',
        summary: 'Receives the quarterly accounts within 45 days of each quarter end.',
        affectsWaterfall: false,
        sourcePage: 4,
        sourceLocator: null,
      },
    ]);
    expect(answer.versions[0]!.terms).toMatchObject({
      seniorityRank: 1,
      participation: 'participation.capped',
      underlyingClassId: K.classIds.common,
    });
  });
});

describe('who reads the securities of a position', () => {
  const paths = [
    `${open}/securities`,
    `${open}/securities/payoff`,
    `${open}/securities/at-mark`,
    `/api/v1/security-classes/${K.classIds.common}`,
  ];

  it('the working roles read them; a viewer, investor relations and a platform admin are refused by role', async () => {
    for (const who of ['deal.one', 'ops.one', 'head.one', 'audit.one']) {
      for (const path of paths) await get(who, path).expect(200);
    }
    for (const who of ['viewer.one', 'ir.one', 'admin.one']) {
      for (const path of paths) await get(who, path).expect(403);
    }
  });

  it('a position or a class behind a wall is not found by a reader outside it, and is read by its members (SEC-5.3)', async () => {
    const walledPaths = [
      `${walled}/securities`,
      `${walled}/securities/payoff`,
      `${walled}/securities/at-mark`,
      `/api/v1/security-classes/${K.walledClassId}`,
    ];
    for (const who of ['deal.one', 'ops.one', 'audit.one']) {
      for (const path of walledPaths) {
        const res = await get(who, path).expect(404);
        expect(res.body.type).toMatch(/not-found$/);
      }
    }
    for (const who of ['deal.three', 'head.one']) {
      for (const path of walledPaths) await get(who, path).expect(200);
    }
  });

  it('an id that names nothing, or is not an id, is not found', async () => {
    const nothing = '5ec09000-0000-4000-8000-00000000ffff';
    for (const path of [
      `/api/v1/investments/${nothing}/securities`,
      `/api/v1/investments/${nothing}/securities/payoff`,
      `/api/v1/investments/${nothing}/securities/at-mark`,
      `/api/v1/security-classes/${nothing}`,
      '/api/v1/investments/not-an-id/securities',
      '/api/v1/security-classes/not-an-id',
    ]) {
      await get('deal.one', path).expect(404);
    }
  });

  it('a private credit position holds no securities: 422 validation (D1)', async () => {
    const credit = h.dataset.investments.find((i) => i.dealType === 'deal_type.private_credit');
    expect(credit).toBeDefined();
    for (const route of ['securities', 'securities/payoff', 'securities/at-mark']) {
      const res = await get('deal.one', `/api/v1/investments/${credit!.id}/${route}`).expect(422);
      expect(res.body.type).toMatch(/validation$/);
    }
  });

  it('every read is in the audit trail, under its own action, by the reader (SEC-11)', async () => {
    const reads = [
      [`${open}/securities`, 'investment.securities.read', K.positionId],
      [`${open}/securities/payoff`, 'investment.securities.payoff.read', K.positionId],
      [`${open}/securities/at-mark`, 'investment.securities.at_mark.read', K.positionId],
      [`/api/v1/security-classes/${K.classIds.common}`, 'security_class.read', K.classIds.common],
    ] as const;
    for (const [n, [path, action, entityId]] of reads.entries()) {
      const requestId = `req-securities-read-${n}`;
      await get('deal.one', path).set('x-request-id', requestId).expect(200);
      const page = auditPage.parse(
        (
          await get('ops.one', `/api/v1/audit/events?action=${action}&entityId=${entityId}`).expect(
            200,
          )
        ).body,
      );
      const event = page.items.find((e) => e.requestId === requestId);
      expect(event, action).toMatchObject({ actorName: userName('deal.one'), entityId });
    }
  });

  it('a malformed date is 400 validation', async () => {
    await get('deal.one', `${open}/securities?asOf=2026-02-30`).expect(400);
    await get('deal.one', `${open}/securities/at-mark?periodEnd=soon`).expect(400);
    await get('deal.one', `${open}/securities/payoff?asOf=2026-09-30&extra=1`).expect(400);
  });
});

describe('no answer totals a company across positions (D21)', () => {
  it('each position on one company reads its own records and nothing of the other', async () => {
    // A member of the wall reads both positions: each answer holds its own Series C alone.
    const openAnswer = positionSecurities.parse(
      (await get('deal.three', `${open}/securities?asOf=${GROWTH_DATE}`).expect(200)).body,
    );
    expect(classOf(openAnswer, 'series-c').holding.held).toBe('80000');
    expect(openAnswer.classes).toHaveLength(7);
    const walledAnswer = positionSecurities.parse(
      (await get('deal.three', `${walled}/securities?asOf=${GROWTH_DATE}`).expect(200)).body,
    );
    expect(walledAnswer.classes.map((c) => [c.classId, c.holding.held])).toEqual([
      [K.walledClassId, '10000'],
    ]);
    // Neither answer names a record or a position of the other.
    const openText = JSON.stringify(openAnswer);
    expect(openText).not.toContain(K.walledId);
    expect(openText).not.toContain(K.walledClassId);
    const walledText = JSON.stringify(walledAnswer);
    expect(walledText).not.toContain(K.positionId);
    for (const classId of Object.values(K.classIds)) expect(walledText).not.toContain(classId);
    // The follow-on records no table: its waterfall is not calculable, and none is borrowed.
    expect(walledAnswer.mark.reason).toBe('no_locked_mark');
    expect(walledAnswer.ownership.tableDate).toBeNull();
  });
});

describe('telemetry', () => {
  it('counts the waterfall by reason and the tie-out, with the latency and no business content', async () => {
    const info = vi.spyOn(h.runtime.logger, 'info');
    try {
      await get('deal.one', `${open}/securities/at-mark?periodEnd=${GROWTH_DATE}`).expect(200);
      await get('deal.one', `${open}/securities/payoff?asOf=2025-06-30`).expect(200);
      const lines = info.mock.calls
        .map((call) => call[0])
        .filter(
          (line): line is Record<string, unknown> =>
            typeof line === 'object' &&
            line !== null &&
            (line as { event?: unknown }).event === 'securities.read',
        );
      expect(lines.map(({ duration_ms: _ms, ...line }) => line)).toEqual([
        { event: 'securities.read', route: 'at_mark', result: 'calculated', tie_out: 'within' },
        { event: 'securities.read', route: 'payoff', result: 'stack_incomplete' },
      ]);
      for (const line of lines) expect(typeof line.duration_ms).toBe('number');
    } finally {
      info.mockRestore();
    }
  });
});

describe('config/securities.json at start', () => {
  let db: DbHandle;
  beforeAll(async () => {
    db = await createTestDb();
  });
  afterAll(async () => {
    await db.close();
  });
  const messageOf = (error: unknown): string =>
    error instanceof Error ? error.message : String(error);

  it('starts with the shipped file, and stops on a missing or malformed one', async () => {
    expect(await startOverConfig(db, () => undefined)).toBeNull();
    const missing = await startOverConfig(db, (dir) => rmSync(join(dir, 'securities.json')));
    expect(messageOf(missing)).toBe('config file is missing: securities.json');
    const malformed = await startOverConfig(db, (dir) => {
      const path = join(dir, 'securities.json');
      const file = JSON.parse(readFileSync(path, 'utf8')) as { payoffCurve: { reach: string } };
      file.payoffCurve.reach = 'half';
      writeFileSync(path, JSON.stringify(file));
    });
    expect(messageOf(malformed)).toMatch(
      /^config file is not valid \(securities\.json\): payoffCurve\.reach: /,
    );
  });
});

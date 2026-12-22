import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  auditPage,
  capitalStructure,
  companyClasses,
  investmentDetail,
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
  EXAMPLE_8,
  EXAMPLE_13,
  EXAMPLE_14,
  EXAMPLE_14_QUARTER,
  GROWTH_DATE,
  GROWTH_TABLE,
  HOLDER_GROUPS,
  LATE_FORFEITURE,
  LATER_PURCHASE,
  SECURITIES_KIT as K,
  SMALL_STACK,
  SOURCE_NOTE,
  VEHICLE_SHARE,
  withFixtureNames,
  writeGrowthStack,
  writeSmallStack,
} from './securities-kit.js';

/*
 * The reads of a position's securities (decision 0035, slices S9 and S9b; docs/08 section 15). The
 * growth stack of worked examples 10, 13 and 14 is written onto a made-up co-investment from golden
 * fixtures 42 and 43, and the routes must give the fixtures' answers back from those records:
 * example 14 at the mark, example 13's curve, example 15's cost per share, and example 8's shares
 * on a date (fixture 39) on the capital structure page. Every figure a
 * rule cannot give is null beside its reason; the walled follow-on on the same company shows that
 * no answer totals a company across positions (D21), and the roles that read no securities record
 * are refused.
 */

let h: Harness;
beforeAll(async () => {
  h = await startHarness();
  await writeGrowthStack(h);
  await writeSmallStack(h);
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

/** A figure as the database states it, without the trailing zeros of its column's scale. */
const plain = (figure: string | null): string | null =>
  figure?.includes('.') === true ? figure.replace(/\.?0+$/, '') : figure;
const byClass = (a: { classId: unknown }, b: { classId: unknown }): number =>
  String(a.classId).localeCompare(String(b.classId));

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
    expect(seriesC.conversion).toEqual({
      perUnit: '1',
      words: '1:1',
      stated: '1:1',
      reason: null,
      missing: [],
    });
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
    // Which comes with 80,000 Series C and 20,000 common.
    expect(seriesC.ownership?.part).toBe('0.0296296296');
    expect(common.ownership?.part).toBe('0.0074074074');
    expect(seriesA.ownership?.part).toBe('0');
    // Where a term that no version states is given: at the first one that stands.
    expect(common.firstVersionId).toBe(K.commonV2);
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
      stated: null,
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

describe('a small stack of its own: the quarter a mark is read against, and a class newer than the mark', () => {
  const S = SMALL_STACK;
  const atMark = async (periodEnd: string) =>
    conforms(
      securitiesAtMark,
      (
        await get(
          'deal.one',
          `/api/v1/investments/${S.positionId}/securities/at-mark?periodEnd=${periodEnd}`,
        ).expect(200)
      ).body,
    );
  const holdingsOn = async (asOf: string) =>
    conforms(
      positionSecurities,
      (
        await get('deal.one', `/api/v1/investments/${S.positionId}/securities?asOf=${asOf}`).expect(
          200,
        )
      ).body,
    );

  it('a quarter reported three days off its mark is the same quarter (docs/08 section 5), and a quarter end named finds the mark that reports for it', async () => {
    // We hold a tenth of the common, so a mark implies ten times itself; the tie-out runs on the quarter.
    expect(await atMark(S.early.mark.periodEnd)).toMatchObject({
      periodEnd: S.early.mark.periodEnd,
      mark: '500000',
      impliedValue: '5000000',
      ev: S.early.quarter.ev,
      netDebt: S.early.quarter.netDebt,
      reportedValue: '17000000',
      reason: null,
      tieOutReason: null,
      ties: false,
    });
    // The quarter end names the mark dated three days before it, as the mark's own date does.
    for (const named of [S.markEarly.quarter.periodEnd, S.markEarly.mark.periodEnd]) {
      expect(await atMark(named)).toMatchObject({
        periodEnd: S.markEarly.mark.periodEnd,
        mark: '600000',
        impliedValue: '6000000',
        ev: S.markEarly.quarter.ev,
        netDebt: S.markEarly.quarter.netDebt,
        reportedValue: '19500000',
        tieOutReason: null,
      });
    }
  });

  it('never a quarter past the tolerance, and never an entry snapshot, however near', async () => {
    expect(await atMark(S.tooEarly.mark.periodEnd)).toMatchObject({
      periodEnd: S.tooEarly.mark.periodEnd,
      mark: '700000',
      ev: null,
      netDebt: null,
      reportedValue: null,
      reason: null,
      tieOutReason: 'no_reported_value',
    });
    expect(await atMark(S.entry.mark.periodEnd)).toMatchObject({
      periodEnd: S.entry.mark.periodEnd,
      mark: '400000',
      ev: null,
      netDebt: null,
      reportedValue: null,
      reason: 'no_shares_held',
    });
  });

  it('a class whose terms take effect after the mark has no value there, and names its terms as what it lacks', async () => {
    const answer = await holdingsOn('2026-08-15');
    expect(answer.mark).toMatchObject({
      periodEnd: S.markEarly.mark.periodEnd,
      mark: '600000',
      reason: null,
    });
    const classOn = (a: PositionSecurities, classId: string) =>
      a.classes.find((c) => c.classId === classId)!;
    expect(classOn(answer, S.commonId)).toMatchObject({
      valuePerShare: '6',
      value: '600000',
      valueReason: null,
      valueMissing: [],
    });
    // A Locked mark is on record: what the mark lacks for this class is its terms at the period end.
    expect(classOn(answer, S.preferredId)).toMatchObject({
      version: 1,
      valuePerShare: null,
      value: null,
      valueReason: 'term_missing',
      valueMissing: [{ record: 'class', key: S.preferredId, terms: ['terms'] }],
    });
    // At the next mark its terms are in effect and none of it is issued: the mark pays it nothing.
    expect(classOn(await holdingsOn(S.tooEarly.mark.periodEnd), S.preferredId)).toMatchObject({
      valuePerShare: '0',
      value: '0',
      valueReason: null,
      valueMissing: [],
    });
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
    // Each version carries its own row version (docs/17 section 3): superseding version 1 moved it.
    expect(answer.versions.map((v) => [v.id, v.version, v.state, v.rowVersion])).toEqual([
      [K.commonV1, 1, 'Superseded', 2],
      [K.commonV2, 2, 'Current', 1],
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

  it('carries the rights of the class, each a record of its own with the page it was read on', async () => {
    const answer = conforms(
      securityClassRead,
      (await get('deal.one', `/api/v1/security-classes/${K.classIds['series-c']}`).expect(200))
        .body,
    );
    expect(answer.versions).toHaveLength(1);
    expect(answer.rights).toHaveLength(1);
    expect(answer.rights[0]).toMatchObject({
      id: K.seriesCRight,
      recordKey: K.seriesCRight,
      version: 1,
      rowVersion: 1,
      state: 'Current',
      rightType: 'right_type.information',
      summary: 'Receives the quarterly accounts within 45 days of each quarter end.',
      affectsWaterfall: false,
      source: { documentId: null, page: 4, locator: null, note: SOURCE_NOTE },
    });
    expect(answer.rights[0]!.enteredBy.id).toBe(userId('deal.one'));
    expect(answer.versions[0]!.terms).toMatchObject({
      seniorityRank: 1,
      participation: 'participation.capped',
      underlyingClassId: K.classIds.common,
    });
  });
});

describe('the records the holdings read, for the Securities tab (S13)', () => {
  /** The staged row and the row version a record holds, read as the owner. */
  const recorded = async (table: string, recordId: string) => {
    const [row] = await h.runtime.db.query<{ intake_row_id: string; row_version: number }>(
      `select intake_row_id, row_version from mon.${table} where id = $1`,
      [recordId],
    );
    return row!;
  };
  const noted = (intakeRowId: string) => ({
    documentId: null,
    page: null,
    locator: null,
    note: SOURCE_NOTE,
    intakeRowId,
    extractionRunId: null,
    promptVersion: null,
    modelId: null,
  });

  it('every Current movement on or before the date, oldest first, with its keys, row version and source', async () => {
    const answer = conforms(
      positionSecurities,
      (await get('deal.one', `${open}/securities?asOf=${GROWTH_DATE}`).expect(200)).body,
    );
    // The movements rule 15.10's purchases name by record key; the later purchase comes after the date.
    expect(answer.movements.map((m) => withFixtureNames(m.recordKey))).toEqual([
      'buy-c',
      'buy-common',
    ]);
    expect(answer.movements.map((m) => m.recordKey).sort()).toEqual(
      answer.classes.flatMap((c) => c.cost.purchases.map((p) => p.key)).sort(),
    );
    const [buyC, buyCommon] = answer.movements;
    expect(buyC).toMatchObject({
      id: K.keys['buy-c'],
      version: 1,
      rowVersion: 1,
      classId: K.classIds['series-c'],
      movementDate: '2026-02-15',
      movementKind: 'movement_kind.purchase',
      heldVia: 'held_via.direct',
      cashFlowId: null,
      capitalEventKey: null,
    });
    expect([plain(buyC!.shares), plain(buyC!.cost)]).toEqual(['80000', '2000000']);
    expect([buyCommon!.classId, plain(buyCommon!.shares), plain(buyCommon!.cost)]).toEqual([
      K.classIds.common,
      '20000',
      '80000',
    ]);
    for (const movement of answer.movements) {
      const row = await recorded('holding_movement', movement.id);
      expect(movement.source).toEqual(noted(row.intake_row_id));
      expect(movement.rowVersion).toBe(row.row_version);
    }
    // From its date the later purchase of common is read too, last.
    const later = conforms(
      positionSecurities,
      (await get('deal.one', `${open}/securities?asOf=${LATER_PURCHASE.movementDate}`).expect(200))
        .body,
    );
    expect(later.movements.map((m) => m.recordKey)).toEqual([
      K.keys['buy-c'],
      K.keys['buy-common'],
      K.laterPurchaseKey,
    ]);
  });

  it('our share of the vehicle names the record it was read from, with its source, from its date on', async () => {
    const before = conforms(
      positionSecurities,
      (await get('ops.one', `${open}/securities?asOf=2026-06-29`).expect(200)).body,
    );
    expect(before.vehicle).toEqual({ share: null, asOfDate: null, reason: null, record: null });
    const answer = conforms(
      positionSecurities,
      (await get('ops.one', `${open}/securities?asOf=${GROWTH_DATE}`).expect(200)).body,
    );
    const row = await recorded('vehicle_interest', K.vehicleShareId);
    expect(answer.vehicle).toEqual({
      share: VEHICLE_SHARE.shareOfVehicle,
      asOfDate: VEHICLE_SHARE.asOfDate,
      reason: null,
      record: {
        id: K.vehicleShareId,
        recordKey: K.vehicleShareId,
        version: 1,
        rowVersion: row.row_version,
        source: noted(row.intake_row_id),
      },
    });
    // Every movement is held directly, so the share moves no figure.
    for (const cls of answer.classes) {
      expect([cls.holding.viaVehicle, cls.holding.lookThrough]).toEqual(['0', '0']);
    }
  });
});

describe('the capital structure of a position (slice S9b)', () => {
  type Row = Record<string, unknown>;
  const example14 = EXAMPLE_14 as { atReported: { classes: Row[] } } & Row;
  /** What a class of the stack and a class of an allocation both state. */
  const STATED = [
    'classId',
    'securityType',
    'role',
    'units',
    'ours',
    'rank',
    'claim',
    'ratio',
    'strike',
  ];
  const stated = (row: Row): Row => Object.fromEntries(STATED.map((key) => [key, row[key]]));

  it('on the date of example 14: the table as recorded and rolled (example 8), the stack, the curve of example 13 and both waterfalls of example 14', async () => {
    const res = await get('deal.one', `${open}/capital-structure?asOf=${GROWTH_DATE}`).expect(200);
    const answer = conforms(capitalStructure, res.body);
    expect(answer).toMatchObject({ investmentId: K.positionId, asOf: GROWTH_DATE });
    // The Current table on or before the date as recorded, with who holds what where it says so.
    expect(answer.table).toMatchObject({
      id: K.tableId,
      version: 1,
      rowVersion: 1,
      asOfDate: GROWTH_TABLE.asOfDate,
      isComplete: true,
    });
    expect(plain(answer.table!.reservedUnissuedOptions)).toBe(GROWTH_TABLE.reservedUnissuedOptions);
    const lines = answer.table!.lines.map(
      (line) =>
        withFixtureNames({
          classId: line.classId,
          outstanding: plain(line.outstanding),
          heldBySponsor: plain(line.heldBySponsor),
          heldByManagement: plain(line.heldByManagement),
          heldByCoInvestors: plain(line.heldByCoInvestors),
          heldByOthers: plain(line.heldByOthers),
        }) as Row & { classId: string },
    );
    expect(lines.sort(byClass)).toEqual(
      [...GROWTH_TABLE.lines].sort(byClass).map((line) => ({
        classId: line.classId,
        outstanding: line.outstanding,
        heldBySponsor: HOLDER_GROUPS[line.classId]?.heldBySponsor ?? null,
        heldByManagement: HOLDER_GROUPS[line.classId]?.heldByManagement ?? null,
        heldByCoInvestors: HOLDER_GROUPS[line.classId]?.heldByCoInvestors ?? null,
        heldByOthers: HOLDER_GROUPS[line.classId]?.heldByOthers ?? null,
      })),
    );
    // Example 8: the table rolled to the date by the events after it.
    const { tableDate: rolledFrom, ...rolled } = EXAMPLE_8 as Row;
    expect(rolledFrom).toBe(GROWTH_TABLE.asOfDate);
    expect(withFixtureNames(answer.outstanding)).toEqual(rolled);
    // The stack the waterfall reads is the one example 14's allocation states, class by class,
    // with each claim's total: Series A's 18.6048896 a share on 700,000 shares.
    expect(answer).toMatchObject({ tableDate: GROWTH_TABLE.asOfDate, reason: null });
    const stack = withFixtureNames(answer.stack) as Row[];
    // Most senior first: Series C ranks 1, A and B rank 2, then common and the options over it.
    expect(stack.map((row) => row.classId)).toEqual([
      'series-c',
      'series-a',
      'series-b',
      'common',
      'options-2',
      'options-40',
    ]);
    expect(stack.map((row) => row.classId).sort()).toEqual(
      example14.atReported.classes.map((row) => row.classId).sort(),
    );
    for (const row of stack) {
      const paid = example14.atReported.classes.find((p) => p.classId === row.classId)!;
      expect(stated(row), String(row.classId)).toEqual(stated(paid));
    }
    const claimTotals = Object.fromEntries(stack.map((row) => [row.classId, row.claimTotal]));
    expect(claimTotals).toMatchObject({
      'series-a': '13023422.72',
      'series-c': '5000000',
      common: null,
      'options-2': null,
      'options-40': null,
    });
    for (const key of ['missing', 'notModeled', 'rightsNotModeled', 'findings']) {
      expect(withFixtureNames((answer as unknown as Row)[key]), key).toEqual(example14[key]);
    }
    // Example 13: the breakpoints of the curve, then its end point.
    const curve = EXAMPLE_13 as Row;
    expect(withFixtureNames(answer.curve)).toEqual({
      points: curve.points,
      oursReason: curve.oursReason,
      reason: curve.reason,
    });
    expect(answer.curve.points.length).toBeGreaterThan(2);
    // Example 14: the waterfall at the reported company value of the quarter, and at the mark's.
    expect(answer.reported).toMatchObject({
      periodEnd: GROWTH_DATE,
      ev: EXAMPLE_14_QUARTER.ev,
      netDebt: EXAMPLE_14_QUARTER.netDebt,
      value: example14.reportedValue,
      reason: null,
    });
    expect(withFixtureNames(answer.reported.waterfall)).toEqual(example14.atReported);
    expect(withFixtureNames(answer.mark)).toEqual({
      periodEnd: GROWTH_DATE,
      mark: example14.mark,
      impliedValue: example14.impliedValue,
      upperEnd: example14.upperEnd,
      endless: example14.endless,
      reason: example14.reason,
      atImplied: example14.atImplied,
      atUpperEnd: example14.atUpperEnd,
    });
  });

  it('later, each waterfall stays on the stack of its own period end, past a draft quarter and a draft mark', async () => {
    const answer = conforms(
      capitalStructure,
      (await get('ops.one', `${open}/capital-structure?asOf=${DRAFT_PERIOD}`).expect(200)).body,
    );
    // On the date, the stack counts the common bought after example 14's period end.
    expect(answer.stack.find((row) => row.classId === K.classIds.common)!.ours).toBe('40000');
    // The latest approved quarter and the latest Locked mark on or before the date are example
    // 14's, each read on the stack of its period end, when we held 20,000 common.
    expect(answer.reported).toMatchObject({
      periodEnd: GROWTH_DATE,
      ev: EXAMPLE_14_QUARTER.ev,
      netDebt: EXAMPLE_14_QUARTER.netDebt,
      value: example14.reportedValue,
    });
    expect(withFixtureNames(answer.reported.waterfall)).toEqual(example14.atReported);
    expect(answer.mark).toMatchObject({ periodEnd: GROWTH_DATE, mark: '3300000', reason: null });
    expect(withFixtureNames(answer.mark.atImplied)).toEqual(example14.atImplied);
  });

  it('on the day of a forfeiture whose notice gives no pool: the counts stand, and the pool is null beside the event that leaves it unknown', async () => {
    const answer = conforms(
      capitalStructure,
      (
        await get('deal.one', `${open}/capital-structure?asOf=${LATE_FORFEITURE.eventDate}`).expect(
          200,
        )
      ).body,
    );
    expect(answer.outstanding).toMatchObject({
      complete: true,
      pool: null,
      reason: null,
      missing: [],
    });
    expect(answer.outstanding.poolMissing).toEqual([
      { record: 'event', key: K.forfeitureKey, terms: ['poolAfter'] },
    ]);
    // 100,000 options at 40.00 less the 25,000 forfeited; the waterfall does not read the pool.
    const options40 = K.classIds['options-40'];
    expect(answer.outstanding.classes.find((row) => row.classId === options40)!.outstanding).toBe(
      '75000',
    );
    expect(answer.reason).toBeNull();
    expect(answer.stack.find((row) => row.classId === options40)!.units).toBe('75000');
  });

  it('before the table: no count, no stack and no curve; an entry snapshot is no reported value, and the early mark has no holding', async () => {
    const answer = conforms(
      capitalStructure,
      (await get('deal.one', `${open}/capital-structure`).expect(200)).body,
    );
    expect(answer).toMatchObject({
      asOf: h.dataset.asOf,
      table: null,
      outstanding: {
        complete: null,
        pool: null,
        classes: [],
        reason: 'stack_incomplete',
        missing: [],
        poolMissing: [],
        findings: [],
      },
      stack: [],
      tableDate: null,
      reason: 'stack_incomplete',
      curve: { points: [], oursReason: null, reason: 'stack_incomplete' },
      reported: {
        periodEnd: null,
        ev: null,
        netDebt: null,
        value: null,
        reason: 'no_reported_value',
        waterfall: null,
      },
      mark: {
        periodEnd: EARLY_MARK.periodEnd,
        mark: '1000000',
        impliedValue: null,
        reason: 'no_shares_held',
        atImplied: null,
        atUpperEnd: null,
      },
    });
  });
});

describe('a sale of the company on a date (decision 0041, D21)', () => {
  const structure = async (query: string, position = open) =>
    conforms(
      capitalStructure,
      (await get('deal.one', `${position}/capital-structure?${query}`).expect(200)).body,
    );
  const example14 = EXAMPLE_14 as { atReported: { ourPayout: string } };

  it('starts at the reported company value, says what our shares cost and what we receive over it', async () => {
    const { sale, rights } = await structure(`asOf=${GROWTH_DATE}`);
    expect(sale).toMatchObject({ value: '45000000', from: 'reported', multipleReason: null });
    expect(withFixtureNames(sale.waterfall)).toEqual(example14.atReported);
    // 2,000,000 of Series C and 80,000 of common, as example 15 has them.
    expect(sale.cost).toBe('2080000');
    expect(Number(sale.multiple)).toBeCloseTo(Number(example14.atReported.ourPayout) / 2080000, 9);
    // Its one right is to information: it changes nobody's payment, so nothing is left out.
    expect(rights).toEqual({ leftOut: false, changing: [] });
  });

  it('at a value asked for, on the stack of the date, with a curve that reaches it', async () => {
    const at = async (value: string) => structure(`asOf=${GROWTH_DATE}&value=${value}`);
    const low = await at('4000000.00');
    // Series C comes first and is owed 5,000,000: it takes it all, and 80,000 of its 200,000 are ours.
    expect(low.sale).toMatchObject({ value: '4000000', from: 'asked' });
    expect(low.sale.waterfall!.ourPayout).toBe('1600000');
    const high = await at('900000000');
    expect(Number(high.curve.points.at(-1)!.value)).toBeGreaterThan(900000000);
    expect(high.curve.points.slice(0, -1)).toEqual(low.curve.points.slice(0, -1));
    for (const bad of ['-1', '1e9', '12.345', 'soon', '']) {
      await get('deal.one', `${open}/capital-structure?value=${bad}`).expect(400);
    }
  });

  it('with no reported value and no mark there is no value to start from, and none is made up', async () => {
    const { sale } = await structure('asOf=2020-01-31');
    expect(sale).toMatchObject({ value: null, from: null, waterfall: null, multiple: null });
  });
});

describe('whether the classes on record are all the company has (decision 0041, D21)', () => {
  const small = `/api/v1/investments/${SMALL_STACK.positionId}`;
  const classIds = [SMALL_STACK.commonId, SMALL_STACK.preferredId];
  const say = (who: string, body: unknown, position = small) =>
    h
      .http()
      .post(`${position}/securities/class-list`)
      .set('authorization', h.as(who))
      .send(body as object);

  it('is said by a person in their own name, of the classes they saw, and is on record with its old value', async () => {
    const before = positionSecurities.parse(
      (await get('deal.one', `${small}/securities`).expect(200)).body,
    );
    expect(before.company).toMatchObject({ complete: false, said: null, addedSince: [] });
    const said = conforms(
      companyClasses,
      (await say('deal.one', { complete: true, classIds }).expect(200)).body,
    );
    expect(said).toMatchObject({
      complete: true,
      said: { complete: true, by: { id: userId('deal.one'), name: userName('deal.one') } },
      addedSince: [],
    });
    // Saying what stands says nothing new, whoever says it.
    expect((await say('ops.one', { complete: true, classIds }).expect(200)).body).toEqual(said);
    // Taken back by somebody else, in their own name.
    const back = companyClasses.parse(
      (await say('head.one', { complete: false, classIds: classIds.toReversed() }).expect(200))
        .body,
    );
    expect(back).toMatchObject({ complete: false, said: { complete: false } });
    expect(back.said!.by.id).toBe(userId('head.one'));
    const { items } = auditPage.parse(
      (await get('ops.one', '/api/v1/audit/events?action=security_class_list.record').expect(200))
        .body,
    );
    expect(items.map((e) => [e.actorName, e.record?.name, e.changes])).toEqual([
      [
        userName('head.one'),
        expect.stringContaining(SMALL_STACK.companyName),
        [{ field: 'allClassesOnRecord', before: 'true', after: 'false' }],
      ],
      [
        userName('deal.one'),
        expect.stringContaining(SMALL_STACK.companyName),
        [{ field: 'allClassesOnRecord', before: null, after: 'true' }],
      ],
    ]);
  });

  it('is refused of other classes than the ones on record, by a role that writes nothing, and behind a wall', async () => {
    const [one] = classIds;
    for (const named of [[one], [...classIds, K.classIds.common]]) {
      const res = await say('deal.one', { complete: true, classIds: named }).expect(409);
      expect(res.body.type).toMatch(/conflict$/);
      expect(res.body.detail).toMatch(/look at them again/);
    }
    await say('audit.one', { complete: true, classIds }).expect(403);
    await say('viewer.one', { complete: true, classIds }).expect(403);
    await say('deal.one', { complete: true, classIds: [] }).expect(400);
    await say('deal.one', { complete: true, classIds: [K.walledClassId] }, walled).expect(404);
  });
});

describe('what a position is held as, on its overview (decision 0041, D21)', () => {
  const heldAs = async (who: string, path: string) =>
    investmentDetail.parse((await get(who, path).expect(200)).body).heldAs;

  it('gives every class on record with what we hold of it on the date', async () => {
    const classes = (await heldAs('deal.one', `${open}?asOf=${GROWTH_DATE}`))!;
    // The classes and the shares the tab gives, from the same records.
    const tab = positionSecurities.parse(
      (await get('deal.one', `${open}/securities?asOf=${GROWTH_DATE}`).expect(200)).body,
    );
    expect(classes.map(({ classId, shortName, held }) => [classId, shortName, held])).toEqual(
      tab.classes.map((cls) => [cls.classId, cls.shortName, cls.holding.held]),
    );
    const common = classes.find((cls) => cls.classId === K.classIds.common)!;
    expect(common).toMatchObject({ securityType: 'security_type.common' });
    expect(Number(common.held)).toBeGreaterThan(0);
    // Of its terms only what the line of a page needs: how a note is counted, and what is paid first.
    expect(classes.map(({ terms }) => terms)).toEqual(
      tab.classes.map(({ terms }) =>
        terms === null
          ? null
          : { originalIssuePrice: terms.originalIssuePrice, seniorityRank: terms.seniorityRank },
      ),
    );
  });

  it('says none where none is on record, and nothing where a position holds none or a role reads none', async () => {
    const written = [
      K.positionId,
      K.walledId,
      SMALL_STACK.positionId,
      ...h.dataset.walls.flatMap(({ records }) => records.map(({ entityId }) => entityId)),
      ...(h.dataset.securityClasses ?? []).map(({ investmentId }) => investmentId),
    ];
    const of = (dealType: string) =>
      h.dataset.investments.find((i) => i.dealType === dealType && !written.includes(i.id))!;
    const bare = of('deal_type.co_invest_equity');
    expect(await heldAs('deal.one', `/api/v1/investments/${bare.id}`)).toEqual([]);
    const loan = of('deal_type.private_credit');
    expect(await heldAs('deal.one', `/api/v1/investments/${loan.id}`)).toBeNull();
    for (const who of ['viewer.one', 'ir.one'])
      expect(await heldAs(who, `${open}?asOf=${GROWTH_DATE}`), who).toBeNull();
  });
});

describe('who reads the securities of a position', () => {
  const paths = [
    `${open}/securities`,
    `${open}/securities/payoff`,
    `${open}/securities/at-mark`,
    `${open}/capital-structure`,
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
      `${walled}/capital-structure`,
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
      `/api/v1/investments/${nothing}/capital-structure`,
      `/api/v1/security-classes/${nothing}`,
      '/api/v1/investments/not-an-id/securities',
      '/api/v1/investments/not-an-id/capital-structure',
      '/api/v1/security-classes/not-an-id',
    ]) {
      await get('deal.one', path).expect(404);
    }
  });

  it('a private credit position holds no securities: 422 validation (D1)', async () => {
    const credit = h.dataset.investments.find((i) => i.dealType === 'deal_type.private_credit');
    expect(credit).toBeDefined();
    for (const route of [
      'securities',
      'securities/payoff',
      'securities/at-mark',
      'capital-structure',
    ]) {
      const res = await get('deal.one', `/api/v1/investments/${credit!.id}/${route}`).expect(422);
      expect(res.body.type).toMatch(/validation$/);
    }
  });

  it('every read is in the audit trail, under its own action, by the reader (SEC-11)', async () => {
    const reads = [
      [`${open}/securities`, 'investment.securities.read', K.positionId],
      [`${open}/securities/payoff`, 'investment.securities.payoff.read', K.positionId],
      [`${open}/securities/at-mark`, 'investment.securities.at_mark.read', K.positionId],
      [`${open}/capital-structure`, 'investment.capital_structure.read', K.positionId],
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
    await get('deal.one', `${open}/capital-structure?asOf=2026-13-01`).expect(400);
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

  it('the capital structure of one company is the one each position records, never the two put together', async () => {
    const openStructure = capitalStructure.parse(
      (await get('deal.three', `${open}/capital-structure?asOf=${GROWTH_DATE}`).expect(200)).body,
    );
    expect(openStructure.stack).toHaveLength(6);
    expect(JSON.stringify(openStructure)).not.toContain(K.walledClassId);
    const walledStructure = capitalStructure.parse(
      (await get('deal.three', `${walled}/capital-structure?asOf=${GROWTH_DATE}`).expect(200)).body,
    );
    // The follow-on records no table and no mark or quarter: nothing is borrowed from the other.
    expect(walledStructure).toMatchObject({
      table: null,
      stack: [],
      reason: 'stack_incomplete',
      reported: { periodEnd: null, reason: 'no_reported_value', waterfall: null },
      mark: { periodEnd: null, reason: 'no_locked_mark', atImplied: null },
    });
    const walledText = JSON.stringify(walledStructure);
    expect(walledText).not.toContain(K.positionId);
    for (const classId of Object.values(K.classIds)) expect(walledText).not.toContain(classId);
  });
});

describe('telemetry', () => {
  it('counts the waterfall by reason and the tie-out, with the latency and no business content', async () => {
    const info = vi.spyOn(h.runtime.logger, 'info');
    try {
      await get('deal.one', `${open}/securities/at-mark?periodEnd=${GROWTH_DATE}`).expect(200);
      await get('deal.one', `${open}/securities/payoff?asOf=2025-06-30`).expect(200);
      await get('deal.one', `${open}/capital-structure?asOf=${GROWTH_DATE}`).expect(200);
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
        { event: 'securities.read', route: 'capital_structure', result: 'calculated' },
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

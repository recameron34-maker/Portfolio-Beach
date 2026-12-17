import { Inject, Injectable } from '@nestjs/common';
import { asc, eq } from 'drizzle-orm';
import type { Principal } from '@pb/adapters';
import {
  addDays,
  alignedQuarterEnd,
  CALC_VERSION,
  commonSharesPerUnit,
  conversionRatioWords,
  costPerShare,
  figuresAsTheyTravel,
  holdingsOnDate,
  latestPeriod,
  latestQuarterEndOnOrBefore,
  lockedNear,
  markOnDate,
  ownershipOnDate,
  payoffCurveOnDate,
  reportedCompanyValue,
  restatedForSplits,
  securityPreference,
  sharesOutstanding,
  waterfallOnDate,
  waterfallStack,
  WATERFALL_ROLES,
  ZERO,
} from '@pb/calc';
import type {
  CapitalEvent,
  Decimal,
  MarkReason,
  MarkResult,
  PeriodRow,
  RecordLacking,
  WaterfallRole,
} from '@pb/calc';
import type {
  CapitalStructure,
  PositionSecurities,
  SecuritiesAtMark,
  SecuritiesConfig,
  SecuritiesPayoff,
  SecurityClassRead,
} from '@pb/contracts';
import { loadPeopleNames, loadPositionSecurities, loadSecurityClassHistory, schema } from '@pb/db';
import type { Tx } from '@pb/db';
import { EQUITY_DEAL_TYPES } from '@pb/workflows';
import { configInteger } from '../common/definitions.js';
import type { Logger } from '../common/logging.js';
import { ProblemError } from '../common/problem.js';
import { DEFINITIONS, LOGGER, SECURITIES_CONFIG } from '../common/tokens.js';
import { DbService } from '../db/db.service.js';
import { latestLockedValuation } from '../portfolio/metrics.js';
import type { ValuationRow } from '../portfolio/metrics.js';
import { stackOf, termsOf } from './records.js';
import type { StackRecords } from './records.js';

/*
 * The reads of the securities a position holds in its company (decision 0035, slice S9; docs/08
 * section 15). Every figure is worked out on read by the rules of @pb/calc from the Current
 * records entered through the one position named, and travels as a decimal string at ten places
 * or null beside the first reason its rule gives; nothing is stored. The records follow their
 * position: row-level security returns none to a caller outside its wall or of a role that reads
 * no securities record (migrations 0040 to 0042), and a position the caller cannot see is 404.
 * A response never totals a company across positions (D21): two positions on one company keep
 * two sets of records, each read alone.
 *
 * The mark (rule 15.9) is the position's own Locked fair value for a period end, set against the
 * stack rolled to that period end and the sponsor's reported company value of that same quarter,
 * never another period's (CLAUDE.md rule 10). A period end within the quarter-end tolerance of
 * docs/08 section 5 reports for its calendar quarter end (alignedQuarterEnd), as everywhere else
 * a mark meets a quarter: a sponsor closing its books a few days early or late is the same quarter.
 */

/** Calculation settings from config/definitions.json (docs/03 section 4); only the key this service reads. */
interface Definitions {
  priorYearPeriodEndToleranceDays?: unknown;
  [key: string]: unknown;
}

const INVESTMENT_NOT_FOUND = 'Investment not found';
const CLASS_NOT_FOUND = 'Security class not found';
const NO_SECURITIES =
  'Only a co-investment or a continuation vehicle holds securities of its company: a fund commitment or a private credit position has none to read';

const PREFERRED = 'security_type.preferred';
/** The classes rule 15.6 converts: a preferred class, a convertible note and a SAFE. */
const CONVERTING_TYPES: readonly string[] = [
  PREFERRED,
  'security_type.convertible_note',
  'security_type.safe',
];

/** A position that holds securities of its company, or the refusal (D1). */
async function positionOf(tx: Tx, id: string): Promise<{ id: string; dealType: string }> {
  const [row] = await tx
    .select({ id: schema.investment.id, dealType: schema.investment.dealType })
    .from(schema.investment)
    .where(eq(schema.investment.id, id));
  if (row === undefined) throw new ProblemError(404, 'not-found', INVESTMENT_NOT_FOUND);
  if (!EQUITY_DEAL_TYPES.includes(row.dealType)) {
    throw new ProblemError(422, 'validation', NO_SECURITIES);
  }
  return row;
}

/**
 * The position's Locked mark for a period end, or its latest on or before a date: the NAV date
 * rule the rest of the API reads (latestLockedValuation), so a share is valued at the mark the
 * position's NAV is. A quarter end named means the quarter, as on the valuation board: the Locked
 * mark that reports for it (lockedNear); any other date names the mark of that day.
 */
async function lockedMark(
  tx: Tx,
  investmentId: string,
  at: { periodEnd: string; toleranceDays: number } | { onOrBefore: string },
): Promise<ValuationRow | null> {
  const v = schema.valuation;
  const marks: ValuationRow[] = await tx
    .select({
      periodEnd: v.periodEnd,
      version: v.version,
      state: v.state,
      fairValue: v.fairValue,
      method: v.method,
    })
    .from(v)
    .where(eq(v.investmentId, investmentId))
    .orderBy(asc(v.periodEnd), asc(v.version));
  if ('onOrBefore' in at) return latestLockedValuation(marks, at.onOrBefore);
  const { periodEnd, toleranceDays } = at;
  if (latestQuarterEndOnOrBefore(periodEnd) === periodEnd) {
    return lockedNear(marks, periodEnd, toleranceDays);
  }
  return marks.find((m) => m.state === 'Locked' && m.periodEnd === periodEnd) ?? null;
}

/** A quarter of the position's sponsor-reported figures, as the period rules read it. */
interface Quarter extends PeriodRow {
  ev: string | null;
  netDebt: string | null;
}

/**
 * The position's quarterly rows, as the period rules of docs/08 sections 4 and 5 read them
 * (latestPeriod): only an approved row counts, and an entry snapshot never does.
 */
async function quartersOf(tx: Tx, investmentId: string): Promise<Quarter[]> {
  const q = schema.quarterlyPerformance;
  const rows = await tx
    .select({
      periodEnd: q.periodEnd,
      status: q.status,
      isEntrySnapshot: q.isEntrySnapshot,
      ev: q.ev,
      netDebt: q.netDebt,
    })
    .from(q)
    .where(eq(q.investmentId, investmentId));
  return rows.map((row) => ({ ...row, status: row.status.replace('record_status.', '') }));
}

/**
 * The reported quarter of a period end: an approved quarter that reports for the same calendar
 * quarter end (alignedQuarterEnd, within the tolerance of docs/08 section 5), never an entry
 * snapshot and never another quarter's (CLAUDE.md rule 10); the latest of them if there are two.
 * Every date that reports for a quarter end lies within the tolerance after it, so the period rule
 * (latestPeriod, approved only) reads them all up to that bound.
 */
function quarterFor(
  quarters: readonly Quarter[],
  periodEnd: string,
  toleranceDays: number,
): Quarter | null {
  const reportsFor = alignedQuarterEnd(periodEnd, toleranceDays);
  return latestPeriod(
    quarters.filter((q) => alignedQuarterEnd(q.periodEnd, toleranceDays) === reportsFor),
    addDays(reportsFor, toleranceDays),
  );
}

/** The reasons of a mark that name, record by record, what its stack lacks. */
const NAMES_LACKING: readonly (MarkReason | null)[] = ['stack_incomplete', 'term_missing'];

/** A class's role in the stack: rule 15.7 gives each class one of three, and no other. */
function roleOf(role: string): WaterfallRole {
  const known = WATERFALL_ROLES.find((r) => r === role);
  if (known === undefined) throw new Error(`Not a role of a waterfall: ${role}`);
  return known;
}

interface Seniority {
  rank: number | null;
  role: WaterfallRole;
  classId: string;
}
/**
 * The stack most senior first, as the capital structure page lists it: the claims by rank, then
 * the residual, then the classes over it, each by its id within its place.
 */
const bySeniority = (a: Seniority, b: Seniority): number =>
  (a.rank ?? Number.MAX_SAFE_INTEGER) - (b.rank ?? Number.MAX_SAFE_INTEGER) ||
  WATERFALL_ROLES.indexOf(a.role) - WATERFALL_ROLES.indexOf(b.role) ||
  (a.classId < b.classId ? -1 : a.classId > b.classId ? 1 : 0);

/** The version of a class in effect on a date: the latest Current one effective by then. */
function inEffectOn<V extends { effectiveFrom: string }>(versions: readonly V[], asOf: string) {
  return versions.filter((v) => v.effectiveFrom <= asOf).at(-1) ?? null;
}

const classLacking = (classId: string, terms: readonly RecordLacking['terms'][number][]) =>
  terms.length === 0 ? [] : [{ record: 'class' as const, key: classId, terms: [...terms] }];

/** Where a record was read (SEC-9.4): its document and page, or its note, its staged row and reading. */
const sourceOf = (row: {
  sourceDocumentId: string | null;
  sourcePage: number | null;
  sourceLocator: string | null;
  sourceNote: string | null;
  intakeRowId: string;
  extractionRunId: string | null;
  promptVersion: string | null;
  modelId: string | null;
}) => ({
  documentId: row.sourceDocumentId,
  page: row.sourcePage,
  locator: row.sourceLocator,
  note: row.sourceNote,
  intakeRowId: row.intakeRowId,
  extractionRunId: row.extractionRunId,
  promptVersion: row.promptVersion,
  modelId: row.modelId,
});

@Injectable()
export class SecuritiesService {
  constructor(
    private readonly db: DbService,
    @Inject(SECURITIES_CONFIG) private readonly config: SecuritiesConfig,
    @Inject(DEFINITIONS) private readonly definitions: Definitions,
    @Inject(LOGGER) private readonly logger: Logger,
  ) {}

  /** The quarter-end tolerance every read of a quarter shares (docs/08 section 5), the valuation board's. */
  private toleranceDays(): number {
    return configInteger(
      this.definitions.priorYearPeriodEndToleranceDays,
      'priorYearPeriodEndToleranceDays',
    );
  }

  /** Telemetry of a read: its route, the waterfall's result by reason code and its latency. */
  private told(route: string, started: number, fields: Record<string, string>): void {
    this.logger.info(
      {
        event: 'securities.read',
        route,
        ...fields,
        duration_ms: Math.round(performance.now() - started),
      },
      'securities read',
    );
  }

  /**
   * What a position holds in its company, class by class, on a date: every class recorded through
   * the position with the terms in effect, our shares, its preference and conversion (rules 15.1
   * and 15.3), ownership (15.6), cost per share (15.10), and the value of a share at the latest
   * Locked mark on or before the date (15.9).
   */
  async holdings(
    principal: Principal,
    requestId: string,
    id: string,
    asOf: string,
  ): Promise<PositionSecurities> {
    const started = performance.now();
    const answer = await this.db.run(principal, requestId, async (tx, audit) => {
      const position = await positionOf(tx, id);
      const records = await loadPositionSecurities(tx, position.id);
      const locked = await lockedMark(tx, position.id, { onOrBefore: asOf });
      await audit({
        action: 'investment.securities.read',
        entity: 'core.investment',
        entityId: position.id,
      });
      return this.holdingsOf(position.id, asOf, records, locked);
    });
    this.told('holdings', started, { result: answer.mark.reason ?? 'calculated' });
    return answer;
  }

  private holdingsOf(
    investmentId: string,
    asOf: string,
    records: Awaited<ReturnType<typeof loadPositionSecurities>>,
    locked: ValuationRow | null,
  ): PositionSecurities {
    const stack = stackOf(records);
    const input = { asOf, ...stack };
    const holdings = holdingsOnDate(input);
    const ownership = ownershipOnDate(input);
    // The mark is read on the stack and the holding of its own period end, as rule 15.9 reads it.
    const mark = markOnDate({
      asOf: locked?.periodEnd ?? asOf,
      ...stack,
      mark: locked?.fairValue ?? null,
      ev: null,
      netDebt: null,
      tolerancePct: this.config.tieOut.tolerancePct,
      toleranceUsd: this.config.tieOut.toleranceUsd,
    });
    const classes = new Map(stack.classes.map((c) => [c.id, c]));
    const eventsOf = (classId: string): CapitalEvent[] =>
      stack.events.filter((event) => event.classId === classId);

    const rows = records.classes.map((cls) => {
      const record = classes.get(cls.id)!;
      const version = inEffectOn(
        records.versions.filter((v) => v.classId === cls.id),
        asOf,
      );
      const held = holdings.classes.find((row) => row.classId === cls.id);
      const owned = ownership.classes.find((row) => row.classId === cls.id);
      // The value of a share at the mark (rule 15.9), read at the implied value. A class the mark's
      // stack leaves out (none outstanding at its period end) is paid nothing there, as the rule
      // says; a class whose terms took effect only after the period end has no terms on record at
      // that mark, so it has no value there (term_missing, naming the class), and none is borrowed
      // from another date.
      const paid = mark.atImplied?.classes.find((row) => row.classId === cls.id);
      const marked = locked === null ? null : inEffectOn(record.versions, locked.periodEnd);
      let atMark: { perUnit: Decimal; ourPayout: Decimal | null } | null = null;
      let valueReason: MarkReason | null = mark.reason;
      let valueMissing: RecordLacking[] = NAMES_LACKING.includes(mark.reason) ? mark.missing : [];
      if (valueReason === null) {
        if (paid !== undefined) atMark = paid;
        else if (marked !== null) atMark = { perUnit: ZERO, ourPayout: ZERO };
        else {
          valueReason = 'term_missing';
          valueMissing = classLacking(cls.id, ['terms']);
        }
      }
      const cost = costPerShare<MarkReason>({
        asOf,
        classId: cls.id,
        movements: stack.movements,
        events: stack.events,
        vehicleInterests: stack.vehicleInterests,
        valuePerShare:
          atMark === null
            ? { value: null, reason: valueReason ?? 'no_locked_mark' }
            : { value: atMark.perUnit, reason: null },
      });
      const { valueToCost, valueToCostReason, ...costFigures } = cost;
      return {
        classId: cls.id,
        shortName: cls.shortName,
        securityType: cls.securityType,
        versionId: version?.id ?? null,
        version: version?.version ?? null,
        terms: version === null ? null : termsOf(version),
        // A class with no movement on record holds nothing: rule 15.5 counts what is recorded.
        holding:
          held === undefined
            ? { direct: ZERO, viaVehicle: ZERO, lookThrough: ZERO, held: ZERO }
            : {
                direct: held.direct,
                viaVehicle: held.viaVehicle,
                lookThrough: held.lookThrough,
                held: held.held,
              },
        preference:
          cls.securityType === PREFERRED ? this.preferenceOf(record, eventsOf, asOf) : null,
        conversion: CONVERTING_TYPES.includes(cls.securityType)
          ? this.conversionOf(record, classes, eventsOf, asOf)
          : null,
        ownership:
          owned === undefined
            ? null
            : {
                outstanding: owned.outstanding,
                ratio: owned.ratio,
                asConverted: owned.asConverted,
                fullyDiluted: owned.fullyDiluted,
                ours: owned.ours,
              },
        cost: costFigures,
        valuePerShare: atMark?.perUnit ?? null,
        value: atMark?.ourPayout ?? null,
        valueReason,
        valueMissing,
        valueToCost,
        valueToCostReason,
      };
    });

    // The share of the vehicle the figures read: one Current record per position and date.
    const share =
      holdings.shareDate === null
        ? undefined
        : records.vehicleInterests.find((v) => v.asOfDate === holdings.shareDate);
    return figuresAsTheyTravel({
      investmentId,
      asOf,
      vehicle: {
        share: holdings.shareOfVehicle,
        asOfDate: holdings.shareDate,
        reason: holdings.reason,
        record:
          share === undefined
            ? null
            : {
                id: share.id,
                recordKey: share.recordKey,
                version: share.version,
                rowVersion: share.rowVersion,
                source: sourceOf(share),
              },
      },
      movements: records.movements
        .filter((m) => m.movementDate <= asOf)
        .map((m) => ({
          id: m.id,
          recordKey: m.recordKey,
          version: m.version,
          rowVersion: m.rowVersion,
          classId: m.securityClassId,
          movementDate: m.movementDate,
          movementKind: m.movementKind,
          heldVia: m.heldVia,
          shares: m.shares,
          cost: m.cost,
          cashFlowId: m.cashFlowId,
          capitalEventKey: m.capitalEventKey,
          source: sourceOf(m),
        })),
      ownership: {
        tableDate: ownership.tableDate,
        pool: ownership.pool,
        asConverted: ownership.asConverted,
        fullyDiluted: ownership.fullyDiluted,
        missing: ownership.missing,
        notModeled: ownership.notModeled,
        findings: ownership.findings,
      },
      mark: {
        periodEnd: locked?.periodEnd ?? null,
        mark: mark.mark,
        impliedValue: mark.impliedValue,
        upperEnd: mark.upperEnd,
        endless: mark.endless,
        reason: mark.reason,
      },
      classes: rows,
      calcVersion: CALC_VERSION,
    });
  }

  /** Rule 15.1 for a preferred class, with its terms restated for splits, as the waterfall reads it. */
  private preferenceOf(
    cls: StackRecords['classes'][number],
    eventsOf: (classId: string) => CapitalEvent[],
    asOf: string,
  ) {
    const none = (missing: RecordLacking[]) => ({
      perShare: null,
      accreted: null,
      accrued: null,
      reason: 'term_missing' as const,
      missing,
    });
    const current = inEffectOn(cls.versions, asOf);
    if (current === null) return none(classLacking(cls.id, ['terms']));
    const target = current.underlyingClassId;
    const restated = restatedForSplits({
      asOf,
      versions: cls.versions,
      events: eventsOf(cls.id),
      underlyingEvents: target === null ? [] : eventsOf(target),
    });
    if (restated.versions === null || restated.events === null) return none(restated.missing);
    const answer = securityPreference({
      asOf,
      versions: restated.versions,
      events: restated.events,
    });
    return {
      perShare: answer.value,
      accreted: answer.accrual.accreted,
      accrued: answer.accrual.accrued,
      reason: answer.reason,
      missing: classLacking(cls.id, answer.missing),
    };
  }

  /** Common shares a unit converts into (rules 15.3 and 15.6), with what stops the count. */
  private conversionOf(
    cls: StackRecords['classes'][number],
    classes: ReadonlyMap<string, StackRecords['classes'][number]>,
    eventsOf: (classId: string) => CapitalEvent[],
    asOf: string,
  ) {
    const unit = commonSharesPerUnit(cls, classes, eventsOf, asOf);
    const perUnit: Decimal | null = unit.perUnit;
    return {
      perUnit,
      words: perUnit === null || perUnit.isZero() ? null : conversionRatioWords(perUnit),
      reason:
        perUnit !== null
          ? null
          : unit.notModeled
            ? ('instrument_not_modeled' as const)
            : ('term_missing' as const),
      missing: [...unit.events, ...classLacking(cls.id, unit.terms)],
    };
  }

  /** Every version of a class, oldest first, with its rights, its source and who, when and why. */
  async securityClass(
    principal: Principal,
    requestId: string,
    id: string,
  ): Promise<SecurityClassRead> {
    const started = performance.now();
    const answer = await this.db.run(principal, requestId, async (tx, audit) => {
      const history = await loadSecurityClassHistory(tx, id);
      if (history === null) throw new ProblemError(404, 'not-found', CLASS_NOT_FOUND);
      const names = await loadPeopleNames(
        tx,
        history.versions.flatMap((v) => [v.enteredBy, ...v.changedBy, v.approvedBy]),
      );
      const person = (personId: string) => ({ id: personId, name: names.get(personId) ?? '' });
      await audit({
        action: 'security_class.read',
        entity: 'mon.security_class',
        entityId: history.cls.id,
      });
      return {
        id: history.cls.id,
        investmentId: history.cls.investmentId,
        shortName: history.cls.shortName,
        securityType: history.cls.securityType,
        versions: history.versions.map((v) => ({
          id: v.id,
          version: v.version,
          rowVersion: v.rowVersion,
          state: v.state,
          revisionReason: v.revisionReason,
          withdrawnReason: v.withdrawnReason,
          terms: termsOf(v),
          rights: history.rights
            .filter((r) => r.classVersionId === v.id)
            .map((r) => ({
              id: r.id,
              rightType: r.rightType,
              summary: r.summary,
              affectsWaterfall: r.affectsWaterfall,
              sourcePage: r.sourcePage,
              sourceLocator: r.sourceLocator,
            })),
          source: sourceOf(v),
          enteredBy: person(v.enteredBy),
          changedBy: v.changedBy.map(person),
          approvedBy: person(v.approvedBy),
          approvedAt: v.approvedAt.toISOString(),
        })),
      };
    });
    this.told('class', started, {});
    return answer;
  }

  /** Rule 15.8 for a position on a date: the curve of the stack it records. */
  async payoff(
    principal: Principal,
    requestId: string,
    id: string,
    asOf: string,
  ): Promise<SecuritiesPayoff> {
    const started = performance.now();
    const { reach } = this.config.payoffCurve;
    const answer = await this.db.run(principal, requestId, async (tx, audit) => {
      const position = await positionOf(tx, id);
      const records = await loadPositionSecurities(tx, position.id);
      await audit({
        action: 'investment.securities.payoff.read',
        entity: 'core.investment',
        entityId: position.id,
      });
      const curve = payoffCurveOnDate({ asOf, ...stackOf(records), reach });
      return {
        investmentId: position.id,
        asOf,
        reach,
        ...figuresAsTheyTravel(curve),
        calcVersion: CALC_VERSION,
      };
    });
    this.told('payoff', started, { result: answer.reason ?? 'calculated' });
    return answer;
  }

  /**
   * Rule 15.9 for a position: its Locked mark for the period end named (the latest on or before
   * today when none is), on the stack of that period end, against the waterfall at the reported
   * company value of the same quarter.
   */
  async atMark(
    principal: Principal,
    requestId: string,
    id: string,
    periodEnd: string | undefined,
    today: string,
  ): Promise<SecuritiesAtMark> {
    const started = performance.now();
    const { tolerancePct, toleranceUsd } = this.config.tieOut;
    const toleranceDays = this.toleranceDays();
    const answer = await this.db.run(principal, requestId, async (tx, audit) => {
      const position = await positionOf(tx, id);
      const records = await loadPositionSecurities(tx, position.id);
      const locked = await lockedMark(
        tx,
        position.id,
        periodEnd === undefined ? { onOrBefore: today } : { periodEnd, toleranceDays },
      );
      const read = locked?.periodEnd ?? periodEnd ?? null;
      const quarter =
        read === null ? null : quarterFor(await quartersOf(tx, position.id), read, toleranceDays);
      await audit({
        action: 'investment.securities.at_mark.read',
        entity: 'core.investment',
        entityId: position.id,
        ...(read === null ? {} : { details: { periodEnd: read } }),
      });
      const result: MarkResult = markOnDate({
        asOf: read ?? today,
        ...stackOf(records),
        mark: locked?.fairValue ?? null,
        ev: quarter?.ev ?? null,
        netDebt: quarter?.netDebt ?? null,
        tolerancePct,
        toleranceUsd,
      });
      return {
        investmentId: position.id,
        periodEnd: read,
        ev: quarter?.ev ?? null,
        netDebt: quarter?.netDebt ?? null,
        tolerancePct,
        toleranceUsd,
        ...figuresAsTheyTravel(result),
        calcVersion: CALC_VERSION,
      };
    });
    this.told('at_mark', started, {
      result: answer.reason ?? 'calculated',
      tie_out:
        answer.ties === null
          ? (answer.tieOutReason ?? 'not_calculable')
          : answer.ties
            ? 'within'
            : 'outside',
    });
    return answer;
  }

  /**
   * The company's capital structure as recorded through the position on a date (section 9 of the
   * specification): the Current table as recorded and rolled to the date (rule 15.5), the stack
   * the waterfall reads (15.7) and its payoff curve (15.8), and the waterfall at the position's
   * reported company value (the latest approved quarter on or before the date, docs/08 section 4)
   * and at the company value its latest Locked mark implies (15.9). Each of those two is read on
   * the stack of its own period end, as 15.9 reads a mark, never on another date's.
   */
  async capitalStructure(
    principal: Principal,
    requestId: string,
    id: string,
    asOf: string,
  ): Promise<CapitalStructure> {
    const started = performance.now();
    const answer = await this.db.run(principal, requestId, async (tx, audit) => {
      const position = await positionOf(tx, id);
      const records = await loadPositionSecurities(tx, position.id);
      const locked = await lockedMark(tx, position.id, { onOrBefore: asOf });
      const quarter = latestPeriod(await quartersOf(tx, position.id), asOf);
      await audit({
        action: 'investment.capital_structure.read',
        entity: 'core.investment',
        entityId: position.id,
      });
      return this.structureOf(position.id, asOf, records, locked, quarter);
    });
    this.told('capital_structure', started, { result: answer.reason ?? 'calculated' });
    return answer;
  }

  private structureOf(
    investmentId: string,
    asOf: string,
    records: Awaited<ReturnType<typeof loadPositionSecurities>>,
    locked: ValuationRow | null,
    quarter: Quarter | null,
  ): CapitalStructure {
    const stack = stackOf(records);
    // The stack's own date is the table's: tableDate travels once, beside the stack.
    const { tableDate, ...outstanding } = sharesOutstanding({ asOf, ...stack });
    const { classes, reason, ...notes } = waterfallStack({ asOf, ...stack });
    const curve = payoffCurveOnDate({ asOf, ...stack, reach: this.config.payoffCurve.reach });
    const table = records.tables.find((t) => t.table.asOfDate === tableDate) ?? null;
    const value = quarter === null ? null : reportedCompanyValue(quarter.ev, quarter.netDebt);
    const reported =
      quarter === null || value === null
        ? null
        : waterfallOnDate({ asOf: quarter.periodEnd, ...stack, value });
    const mark = markOnDate({
      asOf: locked?.periodEnd ?? asOf,
      ...stack,
      mark: locked?.fairValue ?? null,
      ev: null,
      netDebt: null,
      tolerancePct: this.config.tieOut.tolerancePct,
      toleranceUsd: this.config.tieOut.toleranceUsd,
    });
    return figuresAsTheyTravel({
      investmentId,
      asOf,
      table:
        table === null
          ? null
          : {
              id: table.table.id,
              version: table.table.version,
              rowVersion: table.table.rowVersion,
              asOfDate: table.table.asOfDate,
              isComplete: table.table.isComplete,
              reservedUnissuedOptions: table.table.reservedUnissuedOptions,
              lines: table.lines.map((line) => ({
                classId: line.securityClassId,
                outstanding: line.outstanding,
                heldBySponsor: line.heldBySponsor,
                heldByManagement: line.heldByManagement,
                heldByCoInvestors: line.heldByCoInvestors,
                heldByOthers: line.heldByOthers,
              })),
            },
      outstanding,
      stack: classes
        .map((row) => ({
          classId: row.classId,
          securityType: row.securityType,
          role: roleOf(row.role),
          units: row.units,
          ours: row.ours,
          rank: row.rank,
          claim: row.claim,
          claimTotal: row.claim === null ? null : row.claim.times(row.units),
          participation: row.participation,
          capBasis: row.capBasis,
          cap: row.cap,
          ratio: row.ratio,
          convertible: row.convertible,
          kept: row.kept,
          strike: row.strike,
        }))
        .sort(bySeniority),
      ...notes,
      reason,
      curve: { points: curve.points, oursReason: curve.oursReason, reason: curve.reason },
      reported: {
        periodEnd: quarter?.periodEnd ?? null,
        ev: quarter?.ev ?? null,
        netDebt: quarter?.netDebt ?? null,
        value,
        reason: value === null ? ('no_reported_value' as const) : null,
        waterfall:
          reported === null
            ? null
            : {
                price: reported.price,
                residual: reported.residual,
                converted: reported.converted,
                classes: reported.classes,
                ourPayout: reported.ourPayout,
                oursReason: reported.oursReason,
                reason: reported.reason,
              },
      },
      mark: {
        periodEnd: locked?.periodEnd ?? null,
        mark: mark.mark,
        impliedValue: mark.impliedValue,
        upperEnd: mark.upperEnd,
        endless: mark.endless,
        reason: mark.reason,
        atImplied: mark.atImplied,
        atUpperEnd: mark.atUpperEnd,
      },
      calcVersion: CALC_VERSION,
    });
  }
}

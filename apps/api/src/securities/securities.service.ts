import { Inject, Injectable } from '@nestjs/common';
import { and, asc, eq } from 'drizzle-orm';
import type { AdapterSet, Principal } from '@pb/adapters';
import {
  addDays,
  alignedQuarterEnd,
  CALC_VERSION,
  claimTotal,
  commonSharesPerUnit,
  conversionRatioWords,
  D,
  figuresAsTheyTravel,
  holdingsOnDate,
  latestLocked,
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
  ONE,
  ZERO,
} from '@pb/calc';
import type {
  CapitalEvent,
  Decimal,
  MarkReason,
  PayoffCurveResult,
  PeriodRow,
  RecordLacking,
  SecuritiesFinding,
  WaterfallAllocation,
  WaterfallRole,
} from '@pb/calc';
import { saleMultiple } from '@pb/contracts';
import type {
  CapitalStructure,
  ClassListBody,
  CompanyClasses,
  PositionSecurities,
  SecuritiesAtMark,
  SecuritiesConfig,
  SecuritiesPayoff,
  SecurityClassRead,
} from '@pb/contracts';
import { loadPeopleNames, loadPositionSecurities, loadSecurityClassHistory, schema } from '@pb/db';
import type {
  PositionSecurityRecords,
  SecurityClassVersionRow,
  SecurityRightRow,
  Tx,
} from '@pb/db';
import { CONVERTING_TYPES, SECURITY_TYPE } from '@pb/validation';
import { EQUITY_DEAL_TYPES } from '@pb/workflows';
import { lockBook } from '../book/lock.js';
import { configInteger } from '../common/definitions.js';
import type { Logger } from '../common/logging.js';
import { ProblemError } from '../common/problem.js';
import { ADAPTERS, DEFINITIONS, LOGGER, SECURITIES_CONFIG } from '../common/tokens.js';
import { DbService } from '../db/db.service.js';
import { loadPositionRecords } from '../portfolio/loaders.js';
import type { DatedPosition, ValuationRow } from '../portfolio/metrics.js';
import { asGiven } from '../portfolio/money.js';
import { costBeside, costHeld, costOf, stackOn, unpaidSince, wordOnClasses } from './records.js';
import type { StackOnDate } from './records.js';
import { onOrBefore, termsOf } from './terms.js';

/*
 * The reads of the securities a position holds in its company (decision 0035, slice S9; docs/08
 * section 15). Every figure is worked out on read by the rules of @pb/calc from the Current
 * records entered through the one position named, and travels as a decimal string at ten places
 * or null beside the first reason its rule gives; nothing is stored. The records follow their
 * position: row-level security returns none to a caller outside its wall or of a role that reads
 * no securities record (migrations 0060 to 0062), and a position the caller cannot see is 404.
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
const CLASSES_CHANGED =
  'The classes on record are not the ones you saw: look at them again, then say whether they are all the company has';
const NO_SECURITIES =
  'Only a co-investment or a continuation vehicle holds securities of its company: a fund commitment or a private credit position has none to read';

/** The common a class converts into, where the ratio of its terms is read and none is on record. */
const SOME_COMMON: StackOnDate['input']['classes'][number] = {
  id: 'common',
  securityType: SECURITY_TYPE.common,
  versions: [],
};

/** The position the classes are held in; every amount of theirs is in its currency. */
interface HeldIn extends Pick<DatedPosition, 'entryDate' | 'entryDateBasis' | 'exitDate'> {
  id: string;
  dealType: string;
  currency: string;
}

/** A position that holds securities of its company, or the refusal (D1). */
async function positionOf(tx: Tx, id: string): Promise<HeldIn> {
  const { dealType, currency, entryDate, entryDateBasis, exitDate } = schema.investment;
  const [row] = await tx
    .select({
      id: schema.investment.id,
      dealType,
      currency,
      entryDate,
      entryDateBasis,
      exitDate,
    })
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
 * rule the rest of the API reads (latestLocked), so a share is valued at the mark the position's
 * NAV starts from. A quarter end named means the quarter, as on the valuation board: the Locked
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
  if ('onOrBefore' in at) return latestLocked(marks, at.onOrBefore);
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
 * (latestPeriod): only an approved row counts, and an entry snapshot never does. The classes, their
 * terms and the marks are in the position's currency, so a quarter the company reports in another
 * one is not set against them (docs/08 rule 19.2).
 */
async function quartersOf(tx: Tx, { id, currency }: HeldIn): Promise<Quarter[]> {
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
    .where(and(eq(q.investmentId, id), eq(q.currency, currency)));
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

/** The name of whoever said that the classes on record are all the company has, or not. */
const saidBy = (tx: Tx, { classList }: PositionSecurityRecords): Promise<Map<string, string>> =>
  loadPeopleNames(tx, classList === null ? [] : [classList.statedBy]);

/** A waterfall with every class by the unit its records count. */
const inUnits = (
  stack: StackOnDate,
  answer: WaterfallAllocation | null,
): WaterfallAllocation | null =>
  answer === null ? null : { ...answer, classes: answer.classes.map(stack.inUnits) };

/** Rule 15.8 on a stack, with every class by the unit its records count. */
function curveOf(stack: StackOnDate, reach: string | Decimal): PayoffCurveResult {
  const curve = payoffCurveOnDate({ ...stack.input, reach });
  return {
    ...notesOf(stack, curve),
    points: curve.points.map((point) => ({ ...point, classes: point.classes.map(stack.inUnits) })),
  };
}

/** What a rule says of the records it read, as those records count and name their terms. */
const notesOf = <N extends { missing: RecordLacking[]; findings: SecuritiesFinding[] }>(
  stack: StackOnDate,
  notes: N,
): N => ({
  ...notes,
  missing: stack.lacking(notes.missing),
  findings: notes.findings.map(stack.inUnits),
});

/** The figures of a waterfall alone: what its records lack travels once, beside the stack. */
const allocationOf = (answer: WaterfallAllocation) => ({
  price: answer.price,
  residual: answer.residual,
  converted: answer.converted,
  classes: answer.classes,
  ourPayout: answer.ourPayout,
  oursReason: answer.oursReason,
  reason: answer.reason,
});

/** Our units of a class as converted, over all of the company as converted (rule 15.6). */
function partOf(
  {
    ours,
    outstanding,
    asConverted,
  }: Record<'ours' | 'asConverted', Decimal | null> & {
    outstanding: Decimal;
  },
  total: Decimal | null,
): Decimal | null {
  if (total === null || asConverted === null || ours === null) return null;
  return outstanding.isZero() ? ZERO : ours.times(asConverted).div(outstanding).div(total);
}

/** A sale of the company at a value: who is paid what, and what we receive over what our shares cost. */
function saleAt(records: PositionSecurityRecords, stack: StackOnDate, value: Decimal | null) {
  const cost = costHeld(records, stack);
  if (value === null) return { waterfall: null, cost, multiple: null, multipleReason: null };
  const waterfall = allocationOf(inUnits(stack, waterfallOnDate({ ...stack.input, value }))!);
  if (waterfall.reason !== null) return { waterfall, cost, multiple: null, multipleReason: null };
  return { waterfall, cost, ...saleMultiple(waterfall, cost) };
}

/** Whether the classes on record are the whole company, by whose word, and what is not counted. */
function companyOf(
  records: PositionSecurityRecords,
  stack: StackOnDate,
  names: ReadonlyMap<string, string>,
): CompanyClasses {
  const said = records.classList;
  return {
    ...wordOnClasses(records),
    said:
      said === null
        ? null
        : {
            complete: said.isComplete,
            by: { id: said.statedBy, name: names.get(said.statedBy) ?? '' },
            at: said.statedAt.toISOString(),
          },
    withoutCount: stack.counts.withoutCount,
  };
}

@Injectable()
export class SecuritiesService {
  constructor(
    private readonly db: DbService,
    @Inject(SECURITIES_CONFIG) private readonly config: SecuritiesConfig,
    @Inject(DEFINITIONS) private readonly definitions: Definitions,
    @Inject(LOGGER) private readonly logger: Logger,
    @Inject(ADAPTERS) private readonly adapters: AdapterSet,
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
      const names = await saidBy(tx, records);
      const { flows, statements, valuations } = (await loadPositionRecords(tx, [position.id]))(
        position.id,
      );
      const exchange = asGiven(position.currency);
      const own = { ...position, flows, statements, valuations, exchange };
      return this.holdingsOf(position.id, asOf, records, locked, names, own);
    });
    this.told('holdings', started, { result: answer.mark.reason ?? 'calculated' });
    return answer;
  }

  /**
   * What a position holds on a day, from its records alone: those of its classes and, where they
   * are given, those of its own cost, which the cost of its shares is set beside.
   */
  holdingsOf(
    investmentId: string,
    asOf: string,
    records: PositionSecurityRecords,
    locked: ValuationRow | null,
    names: ReadonlyMap<string, string>,
    own: DatedPosition | null = null,
  ): PositionSecurities {
    const stack = stackOn(records, asOf);
    const { input, byUnit } = stack;
    const holdings = holdingsOnDate(byUnit);
    const ownership = ownershipOnDate(input);
    const rolled = sharesOutstanding(byUnit);
    // The mark is read on the stack and the holding of its own period end, as rule 15.9 reads it.
    const markDate = locked?.periodEnd ?? asOf;
    const atMarkDate = markDate === asOf ? stack : stackOn(records, markDate);
    const mark = this.markOn(atMarkDate, locked, null);
    const eventsOf = (classId: string): CapitalEvent[] =>
      input.events.filter((event) => event.classId === classId);
    const recordOf = new Map(input.classes.map((cls) => [cls.id, cls]));

    // A class whose every version was taken out is no longer of the position.
    const rows = stack.classes
      .filter((cls) => cls.days.length > 0)
      .map((cls) => {
        const of = records.classes.find((row) => row.id === cls.id)!;
        const record = recordOf.get(cls.id)!;
        const held = holdings.classes.find((row) => row.classId === cls.id);
        const found = ownership.classes.find((row) => row.classId === cls.id);
        const owned = found === undefined ? undefined : stack.inUnits(found);
        const outstanding = rolled.classes.find((row) => row.classId === cls.id)?.outstanding;
        const countedOn = stack.counts.countedOn.get(cls.id);
        const ours = held === undefined ? ZERO : held.held;
        // The value of a share at the mark (rule 15.9), read at the implied value. A class the
        // mark's stack leaves out (none outstanding at its period end) is paid nothing there, as
        // the rule says; a class whose terms took effect only after the period end has no terms on
        // record at that mark, so it has no value there (term_missing, naming the class), and none
        // is borrowed from another date.
        const paid = mark.atImplied?.classes.find((row) => row.classId === cls.id);
        const marked = locked === null ? null : onOrBefore(cls.days, locked.periodEnd);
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
        const cost = costOf<MarkReason>(
          records,
          stack,
          cls.id,
          atMark === null
            ? { value: null, reason: valueReason ?? 'no_locked_mark' }
            : { value: atMark.perUnit, reason: null },
        );
        const { valueToCost, valueToCostReason, ...costFigures } = cost;
        return {
          classId: cls.id,
          shortName: of.shortName,
          securityType: cls.securityType,
          versionId: cls.now?.version.id ?? null,
          version: cls.now?.version.version ?? null,
          firstVersionId: cls.days[0]!.version.id,
          terms: cls.now?.terms ?? null,
          statedIn: { ...cls.now?.statedIn },
          settled: cls.now?.settled ?? [],
          note: cls.now?.version.note ?? null,
          source: cls.now === null ? null : sourceOf(cls.now.version),
          rights: records.rights
            .filter((right) => right.securityClassId === cls.id)
            .map((right) => ({
              id: right.id,
              version: right.version,
              rowVersion: right.rowVersion,
              rightType: right.rightType,
              summary: right.summary,
              affectsWaterfall: right.affectsWaterfall,
              note: right.note,
              source: sourceOf(right),
            })),
          count:
            outstanding === undefined || countedOn === undefined
              ? null
              : { outstanding, countedOn },
          // A count of too few would make our part of the class too large.
          ourPart:
            outstanding === undefined ||
            ours === null ||
            outstanding.lte(ZERO) ||
            stack.counts.withoutCount.includes(cls.id)
              ? null
              : ours.div(outstanding),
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
            cls.securityType === SECURITY_TYPE.preferred
              ? this.preferenceOf(record, eventsOf, asOf)
              : null,
          unpaidSince: unpaidSince(records, cls, asOf),
          conversion: CONVERTING_TYPES.includes(cls.securityType)
            ? this.conversionOf(stack, record, recordOf, eventsOf)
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
                  part: partOf(owned, ownership.asConverted.total),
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
        notModeled: ownership.notModeled,
        missing: stack.lacking(ownership.missing),
        findings: ownership.findings.map(stack.inUnits),
      },
      mark: {
        periodEnd: locked?.periodEnd ?? null,
        mark: mark.mark,
        impliedValue: mark.impliedValue,
        upperEnd: mark.upperEnd,
        endless: mark.endless,
        reason: mark.reason,
      },
      company: companyOf(records, stack, names),
      costApart: own === null ? null : costBeside(records, stack, own),
      classes: rows,
      calcVersion: CALC_VERSION,
    });
  }

  /** Rule 15.9 on a stack: a Locked mark, against the reported company value when one is asked for. */
  private markOn(stack: StackOnDate, locked: ValuationRow | null, quarter: Quarter | null) {
    const { tolerancePct, toleranceUsd } = this.config.tieOut;
    const result = markOnDate({
      ...stack.input,
      mark: locked?.fairValue ?? null,
      ev: quarter?.ev ?? null,
      netDebt: quarter?.netDebt ?? null,
      tolerancePct,
      toleranceUsd,
    });
    return {
      ...notesOf(stack, result),
      atImplied: inUnits(stack, result.atImplied),
      atUpperEnd: inUnits(stack, result.atUpperEnd),
      atReported: inUnits(stack, result.atReported),
    };
  }

  /** Rule 15.1 for a preferred class, with its terms restated for splits, as the waterfall reads it. */
  private preferenceOf(
    cls: StackOnDate['input']['classes'][number],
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
    const current = cls.versions.filter((version) => version.effectiveFrom <= asOf).at(-1);
    if (current === undefined) return none(classLacking(cls.id, ['terms']));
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
    stack: StackOnDate,
    cls: StackOnDate['input']['classes'][number],
    classes: ReadonlyMap<string, StackOnDate['input']['classes'][number]>,
    eventsOf: (classId: string) => CapitalEvent[],
  ) {
    const { asOf } = stack.input;
    const unit = commonSharesPerUnit(cls, classes, eventsOf, asOf);
    const perUnit = stack.inUnits({ classId: cls.id, ratio: unit.perUnit }).ratio;
    // What the terms state is the ratio of a share on which nothing accrues. It stands also while
    // the common it converts into is not on record: that class is what is missing, not the ratio.
    const nothing = { dividendRate: ZERO, accruedOnConversion: 'accrued_on_conversion.forfeited' };
    const bare = {
      ...cls,
      versions: cls.versions.map((v) => ({
        ...v,
        ...nothing,
        underlyingClassId: v.underlyingClassId ?? SOME_COMMON.id,
      })),
    };
    const beside = new Map([...classes, [SOME_COMMON.id, SOME_COMMON]]);
    const stated = commonSharesPerUnit(bare, beside, eventsOf, asOf).perUnit;
    const words = (ratio: Decimal | null): string | null =>
      ratio === null || ratio.isZero() ? null : conversionRatioWords(ratio);
    return {
      perUnit,
      words: words(perUnit),
      stated: words(stack.inUnits({ classId: cls.id, ratio: stated }).ratio),
      reason:
        perUnit !== null
          ? null
          : unit.notModeled
            ? ('instrument_not_modeled' as const)
            : ('term_missing' as const),
      missing: [...unit.events, ...stack.lacking(classLacking(cls.id, unit.terms))],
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
        [...history.versions, ...history.rights].flatMap((v) => [
          v.enteredBy,
          ...v.changedBy,
          v.approvedBy,
        ]),
      );
      const person = (personId: string) => ({ id: personId, name: names.get(personId) ?? '' });
      const lineOf = (v: SecurityClassVersionRow | SecurityRightRow) => ({
        id: v.id,
        version: v.version,
        rowVersion: v.rowVersion,
        state: v.state,
        revisionReason: v.revisionReason,
        withdrawnReason: v.withdrawnReason,
        source: sourceOf(v),
        enteredBy: person(v.enteredBy),
        changedBy: v.changedBy.map(person),
        approvedBy: person(v.approvedBy),
        approvedAt: v.approvedAt.toISOString(),
      });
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
        versions: history.versions.map((v) => ({ ...lineOf(v), note: v.note, terms: termsOf(v) })),
        rights: history.rights.map((r) => ({
          ...lineOf(r),
          recordKey: r.recordKey,
          rightType: r.rightType,
          summary: r.summary,
          affectsWaterfall: r.affectsWaterfall,
          note: r.note,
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
      const stack = stackOn(records, asOf);
      return {
        investmentId: position.id,
        asOf,
        reach,
        ...figuresAsTheyTravel(curveOf(stack, reach)),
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
        read === null ? null : quarterFor(await quartersOf(tx, position), read, toleranceDays);
      await audit({
        action: 'investment.securities.at_mark.read',
        entity: 'core.investment',
        entityId: position.id,
        ...(read === null ? {} : { details: { periodEnd: read } }),
      });
      const result = this.markOn(stackOn(records, read ?? today), locked, quarter);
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
   * specification): the table as recorded when one record holds it, the counts rolled to the date
   * (rule 15.5), the stack the waterfall reads (15.7) and its payoff curve (15.8), a sale at a value
   * asked for, and the waterfall at the position's reported company value (the latest approved
   * quarter on or before the date, docs/08 section 4) and at the company value its latest Locked
   * mark implies (15.9). Each of those two is read on the stack of its own period end, as 15.9
   * reads a mark, never on another date's; a sale is on the date asked for.
   */
  async capitalStructure(
    principal: Principal,
    requestId: string,
    id: string,
    asOf: string,
    asked: { value: string | null; leaveRightsOut: boolean },
  ): Promise<CapitalStructure> {
    const started = performance.now();
    const answer = await this.db.run(principal, requestId, async (tx, audit) => {
      const position = await positionOf(tx, id);
      const records = await loadPositionSecurities(tx, position.id);
      const locked = await lockedMark(tx, position.id, { onOrBefore: asOf });
      const quarter = latestPeriod(await quartersOf(tx, position), asOf);
      const names = await saidBy(tx, records);
      await audit({
        action: 'investment.capital_structure.read',
        entity: 'core.investment',
        entityId: position.id,
      });
      return this.structureOf(position.id, asOf, records, locked, quarter, names, asked);
    });
    this.told('capital_structure', started, { result: answer.reason ?? 'calculated' });
    return answer;
  }

  /** What a company has outstanding and what a sale of it pays, from the position's records alone. */
  structureOf(
    investmentId: string,
    asOf: string,
    records: PositionSecurityRecords,
    locked: ValuationRow | null,
    quarter: Quarter | null,
    names: ReadonlyMap<string, string>,
    asked: { value: string | null; leaveRightsOut: boolean },
  ): CapitalStructure {
    const { leaveRightsOut } = asked;
    const on = (date: string): StackOnDate => stackOn(records, date, { leaveRightsOut });
    const stack = on(asOf);
    // The stack's own date is the table's: tableDate travels once, beside the stack.
    const { tableDate: _counted, ...outstanding } = sharesOutstanding(stack.byUnit);
    const { classes, reason, ...notes } = waterfallStack(stack.input);
    const table = stack.counts.record;
    const value = quarter === null ? null : reportedCompanyValue(quarter.ev, quarter.netDebt);
    let reported: WaterfallAllocation | null = null;
    if (quarter !== null && value !== null) {
      const then = on(quarter.periodEnd);
      reported = inUnits(then, waterfallOnDate({ ...then.input, value }));
    }
    const mark = this.markOn(on(locked?.periodEnd ?? asOf), locked, null);

    const from =
      asked.value !== null
        ? ('asked' as const)
        : value !== null
          ? ('reported' as const)
          : mark.impliedValue !== null
            ? ('mark' as const)
            : null;
    const sold = asked.value !== null ? D(asked.value) : (value ?? mark.impliedValue);
    const curve = this.curveTo(stack, sold);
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
        .map((row) => {
          const { classId, units, ours, claim, cap, ratio, kept } = stack.inUnits(row);
          return {
            classId,
            securityType: row.securityType,
            role: roleOf(row.role),
            units,
            ours,
            rank: row.rank,
            claim,
            claimTotal: claimTotal(row),
            participation: row.participation,
            capBasis: row.capBasis,
            cap,
            ratio,
            convertible: row.convertible,
            kept,
            strike: row.strike,
          };
        })
        .sort(bySeniority),
      notBegun: stack.classes
        .filter((cls) => cls.days.length > 0 && cls.now === null)
        .map(({ id }) => id),
      ...notesOf(stack, notes),
      reason,
      curve: { points: curve.points, oursReason: curve.oursReason, reason: curve.reason },
      company: companyOf(records, stack, names),
      rights: { leftOut: leaveRightsOut, changing: stack.rights.map((right) => right.id) },
      sale: { value: sold, from, ...saleAt(records, stack, sold) },
      reported: {
        periodEnd: quarter?.periodEnd ?? null,
        ev: quarter?.ev ?? null,
        netDebt: quarter?.netDebt ?? null,
        value,
        reason: value === null ? ('no_reported_value' as const) : null,
        waterfall: reported === null ? null : allocationOf(reported),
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

  /** The payoff curve of a stack, taken far enough to hold a value: its reach past the last change. */
  private curveTo(stack: StackOnDate, value: Decimal | null): PayoffCurveResult {
    const { reach } = this.config.payoffCurve;
    const curve = curveOf(stack, reach);
    const [last, end] = curve.points.slice(-2);
    if (value === null || last === undefined || end === undefined || end.value.gte(value)) {
      return curve;
    }
    const past = ONE.plus(reach);
    return curveOf(stack, value.times(past).div(last.value).minus(ONE));
  }

  /**
   * A person's word on whether the classes on record are all the company has (decision 0041, D21).
   * It is said of the classes they saw: with others on record it is refused, and saying again what
   * stands changes nothing.
   */
  async sayClassList(
    principal: Principal,
    requestId: string,
    id: string,
    body: ClassListBody,
  ): Promise<CompanyClasses> {
    return this.db.run(principal, requestId, async (tx, audit) => {
      await lockBook(tx);
      const position = await positionOf(tx, id);
      const records = await loadPositionSecurities(tx, position.id);
      const onRecord = records.classes
        .filter((cls) => records.versions.some((version) => version.classId === cls.id))
        .map((cls) => cls.id);
      const seen = new Set(body.classIds);
      if (seen.size !== onRecord.length || onRecord.some((classId) => !seen.has(classId))) {
        throw new ProblemError(409, 'conflict', CLASSES_CHANGED);
      }
      const before = records.classList;
      const stands =
        before?.isComplete === body.complete &&
        before.classIds.length === onRecord.length &&
        onRecord.every((classId) => before.classIds.includes(classId));
      if (!stands) {
        const [said] = await tx
          .insert(schema.classListStatement)
          .values({
            investmentId: position.id,
            portfolioCompanyId: records.classes[0]!.portfolioCompanyId,
            isComplete: body.complete,
            classIds: onRecord,
            statedBy: principal.userId,
            statedAt: new Date(this.adapters.clock.now()),
            sequence: (before?.sequence ?? 0) + 1,
          })
          .returning();
        await audit({
          action: 'security_class_list.record',
          entity: 'mon.class_list_statement',
          entityId: said!.id,
          details: {
            investmentId: position.id,
            allClassesOnRecord: { before: before?.isComplete ?? null, after: body.complete },
            classIds: onRecord,
          },
        });
        records.classList = said!;
      }
      const stack = stackOn(records, this.adapters.clock.today());
      return companyOf(records, stack, await saidBy(tx, records));
    });
  }
}

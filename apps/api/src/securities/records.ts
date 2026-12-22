import type { WaterfallStackInput } from '@pb/calc';
import type { SecurityTerms } from '@pb/contracts';
import type { PositionSecurityRecords, SecurityClassVersionRow } from '@pb/db';

/*
 * A position's securities records as the rules of docs/08 section 15 read them (decision 0035,
 * slice S9). The rows come from the queries of @pb/db, Current versions only; this only renames
 * their columns into the inputs of @pb/calc, which works every figure out. Nothing here counts,
 * converts or rounds.
 */

/** Every term of one version of a class, as the record holds it. */
export function termsOf(v: SecurityClassVersionRow): SecurityTerms {
  return {
    effectiveFrom: v.effectiveFrom,
    nameInDocuments: v.nameInDocuments,
    currency: v.currency,
    votesPerShare: v.votesPerShare,
    votesAsConverted: v.votesAsConverted,
    parValue: v.parValue,
    originalIssuePrice: v.originalIssuePrice,
    underlyingClassId: v.underlyingClassId,
    seniorityRank: v.seniorityRank,
    preferenceMultiple: v.preferenceMultiple,
    preferenceBase: v.preferenceBase,
    preferenceStatedAmount: v.preferenceStatedAmount,
    participation: v.participation,
    participationCapMultiple: v.participationCapMultiple,
    participationCapBasis: v.participationCapBasis,
    minimumMultiple: v.minimumMultiple,
    minimumReturnRate: v.minimumReturnRate,
    dividendRate: v.dividendRate,
    dividendCumulative: v.dividendCumulative,
    dividendForm: v.dividendForm,
    dividendElectionDefault: v.dividendElectionDefault,
    compounding: v.compounding,
    dayCount: v.dayCount,
    accrualStartDate: v.accrualStartDate,
    firstCompoundingDate: v.firstCompoundingDate,
    accruedInPreference: v.accruedInPreference,
    pikIssuePrice: v.pikIssuePrice,
    fractionalShareRule: v.fractionalShareRule,
    fractionalPlaces: v.fractionalPlaces,
    convertible: v.convertible,
    conversionPrice: v.conversionPrice,
    conversionRatioStated: v.conversionRatioStated,
    conversionNumerator: v.conversionNumerator,
    accruedOnConversion: v.accruedOnConversion,
    conversionPricePlaces: v.conversionPricePlaces,
    antiDilution: v.antiDilution,
    antiDilutionCountsPreferred: v.antiDilutionCountsPreferred,
    antiDilutionCountsOptions: v.antiDilutionCountsOptions,
    antiDilutionCountsPool: v.antiDilutionCountsPool,
    antiDilutionCountsWarrants: v.antiDilutionCountsWarrants,
    exercisePrice: v.exercisePrice,
    expiryDate: v.expiryDate,
    participationThreshold: v.participationThreshold,
    maturityDate: v.maturityDate,
    saleRepaymentMultiple: v.saleRepaymentMultiple,
    saleConversionPrice: v.saleConversionPrice,
    valuationCap: v.valuationCap,
    discountRate: v.discountRate,
  };
}

/** A position's stack as the rules read it on any date: the caller names the date. */
export type StackRecords = Omit<WaterfallStackInput, 'asOf'>;

function groupBy<T>(rows: readonly T[], key: (row: T) => string): Map<string, T[]> {
  const groups = new Map<string, T[]>();
  for (const row of rows) groups.set(key(row), [...(groups.get(key(row)) ?? []), row]);
  return groups;
}

/** The Current records of a position as the inputs of rules 15.5 to 15.10. */
export function stackOf(records: PositionSecurityRecords): StackRecords {
  const rightsOf = groupBy(records.rights, (r) => r.classVersionId);
  const versionsOf = groupBy(records.versions, (v) => v.classId);
  return {
    // Every class entered through the position, one with no Current version among them: an event
    // or a table line may still name it, and the rules say what its terms lack.
    classes: records.classes.map((c) => ({
      id: c.id,
      securityType: c.securityType,
      versions: (versionsOf.get(c.id) ?? []).map((v) => ({
        ...termsOf(v),
        rights: (rightsOf.get(v.id) ?? []).map((r) => ({ affectsWaterfall: r.affectsWaterfall })),
      })),
    })),
    tables: records.tables.map(({ table, lines }) => ({
      asOfDate: table.asOfDate,
      isComplete: table.isComplete,
      reservedUnissuedOptions: table.reservedUnissuedOptions,
      lines: lines.map((line) => ({
        classId: line.securityClassId,
        outstanding: line.outstanding,
      })),
    })),
    events: records.events.map((e) => ({
      key: e.recordKey,
      eventDate: e.eventDate,
      eventKind: e.eventKind,
      sequence: e.sequence,
      classId: e.securityClassId,
      counterClassId: e.counterClassId,
      shares: e.shares,
      counterShares: e.counterShares,
      dividendPerShare: e.dividendPerShare,
      election: e.election,
      newConversionPrice: e.newConversionPrice,
      splitFrom: e.splitFrom,
      splitTo: e.splitTo,
      poolAfter: e.poolAfter,
    })),
    movements: records.movements.map((m) => ({
      key: m.recordKey,
      classId: m.securityClassId,
      movementDate: m.movementDate,
      movementKind: m.movementKind,
      heldVia: m.heldVia,
      shares: m.shares,
      cost: m.cost,
    })),
    vehicleInterests: records.vehicleInterests.map((v) => ({
      asOfDate: v.asOfDate,
      shareOfVehicle: v.shareOfVehicle,
    })),
  };
}

import {
  CalcError,
  D,
  PACKAGE_COLUMNS,
  ZERO,
  clientShareTotal,
  packageTotals,
  sinceInception,
  sinceInceptionTotal,
  toDecimalString,
} from '@pb/calc';
import type {
  Decimal,
  PackageColumn,
  PackageColumnTotals,
  PackageTotal,
  SinceInceptionFigures,
  TypedCashFlow,
} from '@pb/calc';
import type { QaFinding, QaLine } from './qa.js';

/*
 * A package's totals and since-inception figures (docs/08 section 17, decision 0031 S17): what
 * generation writes into the content beside the lines, and what QA-TOT-01 reads back. Every
 * figure is worked out by `@pb/calc` and nothing here adds a second rule: the content records
 * what the five rules answered, and the check asks them again over the stored lines.
 */

/** The totals of one vehicle of a package: its reference, the lines it holds and their totals. */
export interface VehicleTotals {
  vehicleRef: string;
  /** The position numbers of its lines, in number order. */
  refs: string[];
  totals: PackageColumnTotals;
}

/** What a content records of 17.1 and 17.3. */
export interface ContentTotals {
  overall: PackageColumnTotals;
  /** One entry per vehicle of the lines, in the order of the vehicles' references. */
  vehicles: VehicleTotals[];
  /** The total of the client's share of NAV: one entry per line, missing where a line has no client line. */
  clientShare: PackageTotal & { clientRef: string };
}

/** What 17.4 answers for one line, by its position number; the lines it lacks are its own. */
export type LineSinceInception = { ref: string } & Omit<SinceInceptionFigures, 'missing'>;

/** What a content records of 17.4 and 17.5. */
export interface ContentSinceInception {
  /** One entry per line, in the order of the lines. */
  lines: LineSinceInception[];
  total: SinceInceptionFigures;
}

/** Where a content's lines come from: the vehicle and the approved flows of each position. */
export interface TotalsSource {
  clientRef: string;
  periodEnd: string;
  /** By position number: the vehicle that holds it and every approved flow the preparer reads. */
  positions: ReadonlyMap<string, { vehicleRef: string; flows: readonly TypedCashFlow[] }>;
}

const byText = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

const DECIMAL = /^-?\d+(?:\.\d+)?$/;

/** A sum of stored figures as it travels; never a negative zero. */
const sumText = (values: readonly Decimal[]): string =>
  toDecimalString(values.reduce((sum, v) => sum.plus(v), ZERO).plus(ZERO)) ?? '0';

/**
 * The client's NAV of each line of a package for one client, or none: its client line, or the
 * exact sum of its client lines where two commitments to one vehicle give a position two.
 */
function clientShares(
  lines: readonly Pick<QaLine, 'ref'>[],
  clientLines: readonly { clientRef: string; ref: string; nav: string }[],
  clientRef: string,
): { ref: string; nav: string | null }[] {
  return lines.map((line) => {
    const mine = clientLines.filter((c) => c.clientRef === clientRef && c.ref === line.ref);
    if (mine.length === 0) return { ref: line.ref, nav: null };
    if (mine.length === 1) return { ref: line.ref, nav: mine[0]!.nav };
    // A figure that is not a decimal is refused by clientShareTotal, so it is passed on as it is.
    if (mine.some((c) => !DECIMAL.test(c.nav))) return { ref: line.ref, nav: mine[0]!.nav };
    return { ref: line.ref, nav: sumText(mine.map((c) => D(c.nav))) };
  });
}

/** 17.1 over the lines, each line in the vehicle the map gives it. */
function columnTotals(
  lines: readonly QaLine[],
  vehicleOf: (ref: string) => string,
): ReturnType<typeof packageTotals> {
  return packageTotals(
    lines.map((line) => ({
      ref: line.ref,
      vehicleRef: vehicleOf(line.ref),
      enteredInPeriod: line.enteredInPeriod,
      beginNav: line.beginNav,
      contributions: line.contributions,
      distributions: line.distributions,
      gainLoss: line.gainLoss,
      endNav: line.endNav,
    })),
  );
}

/**
 * The totals and since-inception figures of a package's lines (17.1, 17.3, 17.4, 17.5). Every
 * line is a position of the source, so each has its vehicle and its flows; the flows are those
 * the preparer reads, every approved one, and the rules read those dated on or before the period
 * end. The client's share counts one entry per line: a line with no client line (no end NAV, or
 * no ownership on record for its vehicle) makes that total missing and is named.
 */
export function packageFigures(
  lines: readonly QaLine[],
  clientLines: readonly { clientRef: string; ref: string; nav: string }[],
  source: TotalsSource,
): { totals: ContentTotals; sinceInception: ContentSinceInception } {
  const position = (ref: string) => {
    const found = source.positions.get(ref);
    // Every line is built from a position of the source, so this never happens.
    if (found === undefined) throw new Error(`the line ${ref} has no position`);
    return found;
  };
  const worked = columnTotals(lines, (ref) => position(ref).vehicleRef);
  const vehicles = worked.vehicles.map(({ vehicleRef, totals }) => ({
    vehicleRef,
    refs: lines
      .filter((line) => position(line.ref).vehicleRef === vehicleRef)
      .map((line) => line.ref)
      .sort(byText),
    totals,
  }));
  const inputs = lines.map((line) => ({
    ref: line.ref,
    endNav: line.endNav,
    flows: position(line.ref).flows,
  }));
  return {
    totals: {
      overall: worked.overall,
      vehicles,
      clientShare: {
        clientRef: source.clientRef,
        ...clientShareTotal(clientShares(lines, clientLines, source.clientRef)),
      },
    },
    sinceInception: {
      lines: inputs.map((input) => {
        const { missing: _missing, ...figures } = sinceInception(input, source.periodEnd);
        return { ref: input.ref, ...figures };
      }),
      total: sinceInceptionTotal(inputs, source.periodEnd),
    },
  };
}

/** The words of a column, for a finding a reviewer reads. */
const COLUMN_WORDS: Readonly<Record<PackageColumn, string>> = {
  beginNav: 'begin NAV',
  contributions: 'contributions',
  distributions: 'distributions',
  gainLoss: 'gain or loss',
  endNav: 'end NAV',
};

/** What QA-TOT-01 reads of a snapshot: its lines, client lines and the figures it records. */
export interface TotalsSnapshot {
  lines: readonly QaLine[];
  clientLines: readonly { clientRef: string; ref: string; nav: string }[];
  totals?: ContentTotals | undefined;
  sinceInception?: ContentSinceInception | undefined;
}

const RULE = 'QA-TOT-01';

const shown = (total: PackageTotal): string =>
  total.value ?? `missing for ${total.missing.join(', ')}`;

const same = (a: PackageTotal, b: PackageTotal): boolean =>
  a.value === b.value &&
  a.missing.length === b.missing.length &&
  a.missing.every((ref, i) => ref === b.missing[i]);


/**
 * QA-TOT-01 (docs/08 section 7): every total the snapshot records equals the sum of the stored
 * lines of its column, digit for digit, and is missing exactly when 17.1 (or 17.3, 17.5) says,
 * naming the same lines. One passing finding for the package when every total agrees; otherwise
 * one failing finding per total that does not, naming the column and both figures. A content of
 * a version that records no totals gets no finding.
 */
export function checkTotals(snapshot: TotalsSnapshot): QaFinding[] {
  const { totals, sinceInception: since } = snapshot;
  const out: QaFinding[] = [];
  const fail = (
    entityRef: string,
    detail: string,
    expected: string | null,
    actual: string | null,
  ) => {
    out.push({ rule: RULE, entityRef, passed: false, detail, expected, actual });
  };
  // A content of a version before 6 records no totals: there is nothing to read, and the rule
  // writes no finding rather than pass by default.
  if (totals === undefined && since === undefined) return [];
  if (totals === undefined || since === undefined) {
    fail(
      'package',
      'The package records its totals or its since-inception figures, not both: generate it again.',
      null,
      null,
    );
    return out;
  }
  const refs = snapshot.lines.map((line) => line.ref);
  try {
    // Each line in exactly one vehicle, and no vehicle holding a line the package does not.
    const vehicleOf = new Map<string, string>();
    let partition = true;
    for (const vehicle of totals.vehicles)
      for (const ref of vehicle.refs) {
        if (vehicleOf.has(ref) || !refs.includes(ref)) partition = false;
        vehicleOf.set(ref, vehicle.vehicleRef);
      }
    if (!partition || vehicleOf.size !== refs.length) {
      fail(
        'total:vehicles',
        'The vehicle totals do not hold each line of the package once: generate it again.',
        String(refs.length),
        String(vehicleOf.size),
      );
    } else {
      const worked = columnTotals(snapshot.lines, (ref) => vehicleOf.get(ref) ?? '');
      for (const column of PACKAGE_COLUMNS) {
        const want = worked.overall[column];
        const have = totals.overall[column];
        if (!same(want, have))
          fail(
            `total:${column}`,
            `The ${COLUMN_WORDS[column]} total is ${shown(have)}; its lines give ${shown(want)}.`,
            want.value,
            have.value,
          );
      }
      for (const vehicle of totals.vehicles) {
        const want = worked.vehicles.find((v) => v.vehicleRef === vehicle.vehicleRef)?.totals;
        for (const column of PACKAGE_COLUMNS) {
          const have = vehicle.totals[column];
          const expected = want?.[column] ?? { value: null, missing: [] };
          if (!same(expected, have))
            fail(
              `vehicle:${vehicle.vehicleRef}:${column}`,
              `The ${COLUMN_WORDS[column]} total of the vehicle holding ${vehicle.refs.join(', ')} is ${shown(have)}; its lines give ${shown(expected)}.`,
              expected.value,
              have.value,
            );
        }
      }
    }
    const share = clientShareTotal(
      clientShares(snapshot.lines, snapshot.clientLines, totals.clientShare.clientRef),
    );
    if (!same(share, totals.clientShare))
      fail(
        'total:clientShare',
        `The total of the client's share is ${shown(totals.clientShare)}; its client lines give ${shown(share)}.`,
        share.value,
        totals.clientShare.value,
      );
    // Since inception: one entry per line, and the total's sums the sums of the entries.
    const sinceRefs = since.lines.map((line) => line.ref);
    if (sinceRefs.length !== refs.length || sinceRefs.some((ref, i) => ref !== refs[i])) {
      fail(
        'total:sinceInception',
        'The since-inception figures do not hold each line of the package once: generate it again.',
        String(refs.length),
        String(sinceRefs.length),
      );
    } else {
      const sums: [keyof SinceInceptionFigures & ('invested' | 'distributions'), string][] = [
        ['invested', 'invested since inception'],
        ['distributions', 'distributions since inception'],
      ];
      for (const [field, words] of sums) {
        const want = sumText(since.lines.map((line) => D(line[field])));
        if (want !== since.total[field])
          fail(
            `total:${field}SinceInception`,
            `The total ${words} is ${since.total[field]}; its lines give ${want}.`,
            want,
            since.total[field],
          );
      }
      const lacking = since.lines
        .filter((line) => line.totalValue === null)
        .map((line) => line.ref)
        .sort(byText);
      const want: PackageTotal =
        lacking.length > 0
          ? { value: null, missing: lacking }
          : {
              value: sumText(since.lines.map((line) => D(line.totalValue ?? '0'))),
              missing: [],
            };
      const have: PackageTotal = { value: since.total.totalValue, missing: since.total.missing };
      if (!same(want, have))
        fail(
          'total:totalValue',
          `The total value since inception is ${shown(have)}; its lines give ${shown(want)}.`,
          want.value,
          have.value,
        );
    }
  } catch (error) {
    if (!(error instanceof CalcError)) throw error;
    fail('package', 'A figure the totals are taken over is not a number.', null, null);
  }
  if (out.length === 0)
    out.push({
      rule: RULE,
      entityRef: 'package',
      passed: true,
      detail: 'Every total equals the sum of its lines.',
      expected: null,
      actual: null,
    });
  return out;
}

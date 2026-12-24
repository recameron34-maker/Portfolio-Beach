import { D, ZERO, navRollForward, toCents, toDecimalString, valueChange } from '@pb/calc';
import type { Decimal, DecimalInput } from '@pb/calc';
import { hasEndNav, missingRatesWords, whyOpen } from './exchange.js';
import type { LineExchange, LineFigure } from './exchange.js';
import type { Realization } from './words.js';

/*
 * The report QA engine (docs/04 M14, docs/08 section 7): the release gate of a reporting package.
 * It reads one snapshot of a package and answers a finding per rule and entity. It changes
 * nothing and writes nothing; what a failed finding means for the package is the state machine's
 * business (docs/18 section 5). A rule that cannot be checked for want of a figure fails and says
 * which figure is missing: it never passes by default and never reads another period (rule 10).
 */

export const QA_RULES = [
  'QA-RDY-01',
  'QA-STALE-01',
  'QA-ASOF-01',
  'QA-QTD-01',
  'QA-RF-01',
  'QA-SIGN-01',
  'QA-TIE-01',
  'QA-MOV-01',
  'QA-LBL-01',
  'QA-CLI-01',
  'QA-OVR-01',
] as const;
export type QaRule = (typeof QA_RULES)[number];

/** The footnote a position carries when its mark is for an earlier period than the package. */
export const STALE_FOOTNOTE = 'stale_valuation';

/**
 * The realization a line shows (content version 4, decision 0031 D23): the override in force on
 * its element at generation, or else the outlook on record then.
 */
export interface LineRealization {
  value: Realization;
  source: 'record' | 'override';
}

/** One position of a package for one quarter: what the package shows, beside what is on record. */
export interface QaLine {
  /** The position's number. */
  ref: string;
  /**
   * Known to have been entered during the quarter: the line starts from zero and has no prior
   * quarter to tie to.
   */
  enteredInPeriod: boolean;
  /** As the package shows them. Amounts are decimal strings in the currency of the package. */
  beginNav: string | null;
  /**
   * What was paid in and received over the quarter; null where neither the payments on record nor
   * the totals of one source say it, and then the gain or loss is null too.
   */
  contributions: string | null;
  distributions: string | null;
  gainLoss: string | null;
  endNav: string | null;
  /**
   * The period the end NAV's mark is for: the calendar quarter end it reports for (a mark dated
   * within the tolerance of a quarter end reports for it), or its own date when it is near none.
   * Earlier than the package's period when the mark is stale. The package's own period for a
   * position sold and paid for: nothing is owed at its end.
   */
  endNavPeriodEnd: string | null;
  /**
   * The date of the mark the end NAV stands on: the day the sponsor closed its books, which may
   * sit a few days from the quarter end the mark reports for. Null when no mark stands behind
   * the end NAV (nothing is owed any more after a sale, or no end NAV).
   */
  endNavMarkDate: string | null;
  /**
   * On record: the Locked mark at the end of the prior quarter, or what was still owed then for a
   * position sold by that day. Null with neither, and while the money of its sale is missing.
   */
  recordedQuarterStartNav: string | null;
  /** The latest date of any figure the line uses (a mark, a flow, an entry snapshot). */
  latestFigureDate: string | null;
  /**
   * From content version 4: the realization the line shows, or null when no outlook was on
   * record and no override was in force. A line of an earlier version has none.
   */
  realization?: LineRealization | null | undefined;
  /**
   * From content version 6, for a position kept in another currency than the package's: the rates
   * its amounts were put into it at, and what waits for one.
   */
  exchange?: LineExchange | undefined;
}

export interface QaSnapshot {
  periodEnd: string;
  /** The date the package's data was read as of. */
  asOf: string;
  status: 'preliminary' | 'final' | null;
  basis: 'gross' | 'net' | null;
  /**
   * The currency of every amount, from content version 6. Absent where all of them and every
   * position are in the book's, as in every package before it.
   */
  currency?: string | undefined;
  lines: readonly QaLine[];
  /** The movers as the package shows them, in its order. */
  movers: readonly string[];
  /** Each commentary blurb with the key of the movers list it was written against (`moversKey`). */
  commentary: readonly { ref: string; moversKey: string }[];
  footnotes: readonly { ref: string; code: string }[];
  clientLines: readonly { clientRef: string; ref: string; ownershipPct: string; nav: string }[];
  /** The last released package for the same client and basis; null for the first one. */
  priorRelease: {
    endNav: Readonly<Record<string, string>>;
    explanations: Readonly<Record<string, string>>;
    /** Its currency, where that is another than this one's: its figures are then not set against these. */
    currency?: string | undefined;
  } | null;
}

export interface QaSettings {
  /** `rollForwardToleranceUsd` of config/definitions.json. */
  toleranceUsd: DecimalInput;
  /** `reporting.weeklyMoversCount`. */
  moversCount: number;
}

/**
 * What QA-OVR-01 reads beside the snapshot (decision 0031, D23): the overrides in force on the
 * package at generation, by element and value and never with their reasons, and what the files
 * of the package take.
 */
export interface QaOverrides {
  /** Each override in force: its element (`<kind>:<position number>`) and its value. */
  live: readonly { elementId: string; value: string }[];
  /** The kinds the templates of the package's files mark, each with the values they take (`overrideMarksOf`). */
  marks: Readonly<Record<string, readonly string[]>>;
  /** A position's company by its number, as the package last named it: for a position the snapshot does not hold. */
  companies: Readonly<Record<string, string>>;
}

const NO_OVERRIDES: QaOverrides = { live: [], marks: {}, companies: {} };

/** A key of a record of the caller's, and never one of every object's own. */
const ownValue = <T>(record: Readonly<Record<string, T>>, key: string): T | undefined =>
  Object.hasOwn(record, key) ? record[key] : undefined;

export interface QaFinding {
  rule: QaRule;
  /** A position number, "client:position", or "package", "status", "basis". */
  entityRef: string;
  expected: string | null;
  actual: string | null;
  passed: boolean;
  /** One sentence a reviewer can act on. */
  detail: string;
}

const DECIMAL = /^-?\d+(?:\.\d+)?$/;

/** A figure as a number; null when there is none; 'bad' when it is not a decimal. */
function read(value: string | null): Decimal | null | 'bad' {
  if (value === null) return null;
  return DECIMAL.test(value) ? D(value) : 'bad';
}

const text = (value: Decimal | null): string | null => toDecimalString(value);

/** What a finding says is missing, and what to add for it. */
interface Missing {
  what: string;
  add: string | null;
}

/**
 * What is missing where the position's own currency has a figure and the package's has none: the
 * exchange rates the line lacks, or the days of payments that are known as a total alone. The
 * subject is the start of a sentence, "The end NAV is".
 */
function missingInCurrency(line: QaLine, figure: LineFigure, subject: string): Missing | null {
  const why = whyOpen(line, figure);
  if (why === null || line.exchange === undefined) return null;
  const { from, ratesMissing } = line.exchange;
  if (why === 'no_day')
    return {
      what: `${subject} known in ${from} as a total, and a total has no day to take an exchange rate of.`,
      add: 'Add the payments with their days and generate the package again.',
    };
  const rates = ratesMissing.reduce((count, { days }) => count + days.length, 0);
  return {
    what: `${subject} known in ${from}, and no exchange rate for ${missingRatesWords(ratesMissing)} is on record.`,
    add: `Add ${rates === 1 ? 'it' : 'them'} and generate the package again.`,
  };
}

/** What is missing, and what to add for it, as one text. */
const told = ({ what, add }: Missing): string => (add === null ? what : `${what} ${add}`);

/** What the ranking reads of a line: a package's line, or a position of the weekly report. */
export type MoverLine = Pick<QaLine, 'ref' | 'beginNav' | 'endNav' | 'enteredInPeriod'>;

/** The movers of a set of lines: largest value change by size first, ties by position number. */
export function rankMovers(lines: readonly MoverLine[], count: number): string[] {
  const ranked: { ref: string; size: Decimal }[] = [];
  for (const line of lines) {
    if (line.enteredInPeriod) continue;
    const begin = read(line.beginNav);
    const end = read(line.endNav);
    if (begin === null || end === null || begin === 'bad' || end === 'bad') continue;
    const change = valueChange(end, begin);
    if (change !== null) ranked.push({ ref: line.ref, size: change.abs() });
  }
  return ranked
    .sort((a, b) => b.size.comparedTo(a.size) || (a.ref < b.ref ? -1 : a.ref > b.ref ? 1 : 0))
    .slice(0, Math.max(0, count))
    .map((r) => r.ref);
}

/** What a commentary blurb records about the movers list it was written against. */
export function moversKey(refs: readonly string[]): string {
  return refs.join('|');
}

/** A package may be released on its findings alone when none failed. */
export function qaPassed(findings: readonly QaFinding[]): boolean {
  return findings.every((f) => f.passed);
}

/**
 * Every finding of one snapshot, rule by rule in the order of QA_RULES, line by line within a
 * rule. With no overrides given, none is in force on the package.
 */
export function runReportQa(
  snapshot: QaSnapshot,
  settings: QaSettings,
  overrides: QaOverrides = NO_OVERRIDES,
): QaFinding[] {
  const tolerance = D(settings.toleranceUsd);
  const within = (difference: Decimal): boolean => difference.abs().lte(tolerance);
  const out: QaFinding[] = [];
  const add = (
    rule: QaRule,
    entityRef: string,
    passed: boolean,
    detail: string,
    expected: string | null = null,
    actual: string | null = null,
  ): void => {
    out.push({ rule, entityRef, expected, actual, passed, detail });
  };
  const stale = (line: QaLine): boolean =>
    hasEndNav(line) && (line.endNavPeriodEnd === null || line.endNavPeriodEnd < snapshot.periodEnd);
  const footnoted = (ref: string): boolean =>
    snapshot.footnotes.some((f) => f.ref === ref && f.code === STALE_FOOTNOTE);

  // QA-RDY-01: every position has an end NAV to report.
  for (const line of snapshot.lines) {
    const end = read(line.endNav);
    if (end === 'bad')
      add('QA-RDY-01', line.ref, false, 'The end NAV is not a number.', null, line.endNav);
    else if (end === null) {
      const waits = missingInCurrency(line, 'endNav', 'The end NAV is');
      add(
        'QA-RDY-01',
        line.ref,
        false,
        waits === null ? 'The position has no end NAV to report.' : told(waits),
      );
    } else add('QA-RDY-01', line.ref, true, 'The position has an end NAV.', null, text(end));
  }

  // QA-STALE-01: a mark for an earlier period carries the stale-valuation footnote.
  for (const line of snapshot.lines) {
    if (!stale(line))
      add(
        'QA-STALE-01',
        line.ref,
        true,
        hasEndNav(line)
          ? 'The mark is for the period of the package.'
          : 'There is no mark to be stale.',
        snapshot.periodEnd,
        line.endNavPeriodEnd,
      );
    else if (footnoted(line.ref))
      add(
        'QA-STALE-01',
        line.ref,
        true,
        'The mark is for an earlier period and carries the stale-valuation footnote.',
        snapshot.periodEnd,
        line.endNavPeriodEnd,
      );
    else
      add(
        'QA-STALE-01',
        line.ref,
        false,
        line.endNavPeriodEnd === null
          ? 'The period of the mark is not recorded, so it cannot be shown as current.'
          : 'The mark is for an earlier period and the stale-valuation footnote is missing.',
        snapshot.periodEnd,
        line.endNavPeriodEnd,
      );
  }

  // QA-ASOF-01: nothing in the package is dated after its as-of date.
  add(
    'QA-ASOF-01',
    'package',
    snapshot.periodEnd <= snapshot.asOf,
    snapshot.periodEnd <= snapshot.asOf
      ? 'The period ends on or before the as-of date.'
      : 'The period ends after the as-of date of the package.',
    snapshot.asOf,
    snapshot.periodEnd,
  );
  for (const line of snapshot.lines) {
    if (line.latestFigureDate === null)
      add(
        'QA-ASOF-01',
        line.ref,
        false,
        'The line carries no dated figure to check.',
        snapshot.asOf,
      );
    else {
      const ok = line.latestFigureDate <= snapshot.asOf;
      add(
        'QA-ASOF-01',
        line.ref,
        ok,
        ok
          ? 'Every figure of the line is dated on or before the as-of date.'
          : 'A figure of the line is dated after the as-of date of the package.',
        snapshot.asOf,
        line.latestFigureDate,
      );
    }
  }

  // QA-QTD-01: a line starts from the Locked mark at the end of the prior quarter, or from what
  // was still owed then for a position sold by that day.
  for (const line of snapshot.lines) {
    const begin = read(line.beginNav);
    const recorded = read(line.recordedQuarterStartNav);
    if (begin === 'bad' || recorded === 'bad') {
      add('QA-QTD-01', line.ref, false, 'The begin NAV is not a number.', null, line.beginNav);
    } else if (line.enteredInPeriod) {
      const fromZero = begin === null || begin.isZero();
      add(
        'QA-QTD-01',
        line.ref,
        fromZero,
        fromZero
          ? 'The position was entered in the quarter and starts from zero.'
          : 'The position was entered in the quarter, so its line starts from zero, not from a begin NAV.',
        '0',
        text(begin),
      );
    } else if (recorded === null) {
      const waits = missingInCurrency(
        line,
        'beginNav',
        'The value at the end of the prior quarter is',
      );
      add(
        'QA-QTD-01',
        line.ref,
        false,
        waits === null
          ? 'There is no Locked mark at the end of the prior quarter to start the quarter from. ' +
              'Add it, or the entry date if the position was entered in the quarter, and generate the package again.'
          : told(waits),
        null,
        text(begin),
      );
    } else if (begin === null) {
      add('QA-QTD-01', line.ref, false, 'The line shows no begin NAV.', text(recorded));
    } else {
      const ok = within(begin.minus(recorded));
      add(
        'QA-QTD-01',
        line.ref,
        ok,
        ok
          ? 'The line starts from the value on record at the end of the prior quarter.'
          : 'The line does not start from the value on record at the end of the prior quarter.',
        text(recorded),
        text(begin),
      );
    }
  }

  // What to add for it, once the payments of the quarter are not on record.
  const paymentsToAdd = (isPaidInOpen: boolean): string => {
    const add =
      'Add the payments, or a statement with the totals at the start and at the end of the quarter';
    return isPaidInOpen
      ? `${add}, and generate the package again.`
      : `${add}. For a sale that is not paid yet, add a value for what is still owed, or zero when nothing is. Then generate the package again.`;
  };

  // What of a line's cash is not known, and what to add for it; null when both amounts are.
  const cashNotKnown = (line: QaLine): Missing | null => {
    const sides = (['contributions', 'distributions'] as const).filter((f) => line[f] === null);
    const isOnRecord = (f: LineFigure): boolean => whyOpen(line, f) !== null;
    const words = (figures: readonly LineFigure[]): string =>
      `What was ${figures.map((f) => (f === 'contributions' ? 'paid in' : 'received')).join(' and ')} over the quarter is`;
    const notOnRecord = sides.filter((f) => !isOnRecord(f));
    const waiting = sides.filter(isOnRecord);
    // Both sides are open for one reason, or each for its own.
    const isOneReason = new Set(waiting.map((f) => whyOpen(line, f))).size === 1;
    const groups = isOneReason ? [waiting] : waiting.map((f) => [f]);
    const missing: Missing[] = [
      ...(notOnRecord.length === 0
        ? []
        : [
            {
              what: `${words(notOnRecord)} not on record.`,
              add: paymentsToAdd(notOnRecord.includes('contributions')),
            },
          ]),
      ...groups.flatMap((group) => missingInCurrency(line, group[0]!, words(group)) ?? []),
    ];
    if (missing.length === 0) return null;
    return {
      what: missing.map((m) => m.what).join(' '),
      add: missing.map((m) => m.add).join(' '),
    };
  };

  // The terms of a line's roll-forward, or what is missing or unreadable of them.
  const terms = (
    line: QaLine,
  ):
    | {
        begin: Decimal;
        contributions: Decimal;
        distributions: Decimal;
        gain: Decimal;
        end: Decimal;
      }
    | Missing => {
    const open =
      cashNotKnown(line) ??
      missingInCurrency(line, 'beginNav', 'The begin NAV is') ??
      missingInCurrency(line, 'endNav', 'The end NAV is');
    if (open !== null) return open;
    const named: [string, string | null][] = [
      ['begin NAV', line.enteredInPeriod ? (line.beginNav ?? '0') : line.beginNav],
      ['contributions', line.contributions],
      ['distributions', line.distributions],
      ['gain or loss', line.gainLoss],
      ['end NAV', line.endNav],
    ];
    const values: Decimal[] = [];
    for (const [name, raw] of named) {
      const value = read(raw);
      if (value === 'bad') return { what: `The ${name} is not a number.`, add: null };
      if (value === null) return { what: `The line has no ${name}.`, add: null };
      values.push(value);
    }
    const [begin, contributions, distributions, gain, end] = values as [
      Decimal,
      Decimal,
      Decimal,
      Decimal,
      Decimal,
    ];
    return { begin, contributions, distributions, gain, end };
  };

  // QA-RF-01: begin + contributions - distributions + gain or loss = end, within the tolerance.
  for (const line of snapshot.lines) {
    const t = terms(line);
    if ('what' in t) {
      add('QA-RF-01', line.ref, false, `The roll-forward cannot be checked. ${told(t)}`);
      continue;
    }
    const check = navRollForward(
      {
        beginNav: t.begin,
        contributions: t.contributions,
        distributions: t.distributions,
        gainLoss: t.gain,
        endNav: t.end,
      },
      tolerance,
    );
    add(
      'QA-RF-01',
      line.ref,
      check.passed,
      check.passed
        ? 'Begin NAV, flows and the gain or loss roll forward to the end NAV.'
        : 'Begin NAV, flows and the gain or loss do not roll forward to the end NAV.',
      text(t.end.minus(check.difference)),
      text(t.end),
    );
  }

  // QA-SIGN-01: the gain or loss has the sign the figures imply; flow totals are not negative.
  for (const line of snapshot.lines) {
    const t = terms(line);
    if ('what' in t) {
      add('QA-SIGN-01', line.ref, false, `The sign cannot be checked. ${t.what}`);
      continue;
    }
    if (t.contributions.lt(ZERO) || t.distributions.lt(ZERO)) {
      add(
        'QA-SIGN-01',
        line.ref,
        false,
        'Contributions and distributions are totals and cannot be negative.',
      );
      continue;
    }
    const implied = t.end.minus(t.begin).minus(t.contributions).plus(t.distributions);
    // A figure within the tolerance of zero has no sign to get wrong.
    const flat = within(implied) || within(t.gain);
    const ok = flat || implied.isNegative() === t.gain.isNegative();
    add(
      'QA-SIGN-01',
      line.ref,
      ok,
      ok
        ? 'The gain or loss has the sign the figures imply.'
        : implied.isNegative()
          ? 'The figures imply a loss and the package shows a gain.'
          : 'The figures imply a gain and the package shows a loss.',
      text(implied),
      text(t.gain),
    );
  }

  // QA-TIE-01: a begin NAV ties to the last released package, or an explanation is recorded.
  if (snapshot.priorRelease === null) {
    add('QA-TIE-01', 'package', true, 'No package was released before this one to tie to.');
  } else {
    const prior = snapshot.priorRelease;
    for (const line of snapshot.lines) {
      if (line.enteredInPeriod) {
        add(
          'QA-TIE-01',
          line.ref,
          true,
          'The position was entered in the quarter: nothing to tie to.',
        );
        continue;
      }
      const explained = (prior.explanations[line.ref] ?? '').trim().length > 0;
      const begin = read(line.beginNav);
      const last = read(prior.endNav[line.ref] ?? null);
      if (begin === 'bad' || last === 'bad') {
        add('QA-TIE-01', line.ref, false, 'A NAV of the tie-out is not a number.');
      } else if (begin?.isZero() === true && last === null) {
        add(
          'QA-TIE-01',
          line.ref,
          true,
          'The line starts from nothing and the last released package did not carry the position.',
          null,
          text(begin),
        );
      } else if (prior.currency !== undefined && last !== null) {
        // Two currencies have no difference to measure, and the amount of one is not the other's.
        add(
          'QA-TIE-01',
          line.ref,
          explained,
          `The last released package is in ${prior.currency}, so its end NAV cannot be set against the begin NAV of this one, and ${explained ? 'an' : 'no'} explanation is recorded.`,
          null,
          text(begin),
        );
      } else if (begin === null || last === null) {
        add(
          'QA-TIE-01',
          line.ref,
          explained,
          explained
            ? 'One side of the tie-out is missing and an explanation is recorded.'
            : last === null
              ? 'The last released package did not carry this position, and no explanation is recorded.'
              : whyOpen(line, 'beginNav') === null
                ? 'The line shows no begin NAV to tie to the last released package.'
                : 'The begin NAV waits for an exchange rate, so it cannot be tied to the last released package yet.',
          text(last),
          text(begin),
        );
      } else {
        const ties = within(begin.minus(last));
        add(
          'QA-TIE-01',
          line.ref,
          ties || explained,
          ties
            ? 'The begin NAV ties to the end NAV of the last released package.'
            : explained
              ? 'The begin NAV differs from the last released package and an explanation is recorded.'
              : 'The begin NAV differs from the end NAV of the last released package, and no explanation is recorded.',
          text(last),
          text(begin),
        );
      }
    }
  }

  // QA-MOV-01: the movers shown are the movers of the lines as they stand, and every blurb was written against them.
  const movers = rankMovers(snapshot.lines, settings.moversCount);
  const sameList =
    movers.length === snapshot.movers.length &&
    movers.every((ref, i) => ref === snapshot.movers[i]);
  add(
    'QA-MOV-01',
    'package',
    sameList,
    sameList
      ? 'The movers shown are the movers of the figures as they stand.'
      : 'The movers shown are not the movers of the figures as they stand.',
    movers.join(', '),
    snapshot.movers.join(', '),
  );
  const key = moversKey(movers);
  for (const blurb of snapshot.commentary) {
    const current = blurb.moversKey === key;
    add(
      'QA-MOV-01',
      blurb.ref,
      current,
      current
        ? 'The commentary was written against the current movers.'
        : 'The commentary was written against a superseded list of movers.',
      key,
      blurb.moversKey,
    );
  }

  // QA-LBL-01: preliminary or final, gross or net; never final over a stale mark.
  const anyStale = snapshot.lines.some(stale);
  if (snapshot.status === null)
    add(
      'QA-LBL-01',
      'status',
      false,
      'The package does not say whether it is preliminary or final.',
    );
  else if (snapshot.status === 'final' && anyStale)
    add(
      'QA-LBL-01',
      'status',
      false,
      'The package says final while a position carries a mark for an earlier period.',
      'preliminary',
      'final',
    );
  else
    add(
      'QA-LBL-01',
      'status',
      true,
      `The package is labelled ${snapshot.status}.`,
      null,
      snapshot.status,
    );
  if (snapshot.basis === null)
    add(
      'QA-LBL-01',
      'basis',
      false,
      'The package does not say whether its figures are gross or net.',
    );
  else
    add(
      'QA-LBL-01',
      'basis',
      true,
      `The figures are labelled ${snapshot.basis}.`,
      null,
      snapshot.basis,
    );

  // QA-CLI-01: a client line is its position's end NAV times the client's ownership share, to the cent.
  for (const client of snapshot.clientLines) {
    const entity = `${client.clientRef}:${client.ref}`;
    const line = snapshot.lines.find((l) => l.ref === client.ref);
    const end = line === undefined ? null : read(line.endNav);
    const share = read(client.ownershipPct);
    const nav = read(client.nav);
    if (line === undefined) {
      add(
        'QA-CLI-01',
        entity,
        false,
        'The client line names a position the package does not carry.',
      );
    } else if (
      end === 'bad' ||
      share === 'bad' ||
      nav === 'bad' ||
      share === null ||
      nav === null
    ) {
      add('QA-CLI-01', entity, false, 'A figure of the client line is not a number.');
    } else if (end === null) {
      add(
        'QA-CLI-01',
        entity,
        false,
        'The position has no end NAV to take a share of.',
        null,
        text(nav),
      );
    } else {
      const expected = toCents(end.times(share));
      const ok = within(nav.minus(expected));
      add(
        'QA-CLI-01',
        entity,
        ok,
        ok
          ? "The client line is the client's share of the position."
          : "The client line is not the client's share of the position.",
        text(expected),
        text(nav),
      );
    }
  }

  // QA-OVR-01: each override in force is on a position the package holds, is one its files take, and its line shows it.
  if (overrides.live.length === 0)
    add('QA-OVR-01', 'package', true, 'No override is in force on the package.');
  for (const override of overrides.live) {
    const colon = override.elementId.indexOf(':');
    const kind = override.elementId.slice(0, colon);
    const ref = override.elementId.slice(colon + 1);
    const line = snapshot.lines.find((l) => l.ref === ref);
    const shown = line?.realization ?? null;
    const taken = ownValue(overrides.marks, kind)?.includes(override.value) === true;
    if (line === undefined) {
      const company = ownValue(overrides.companies, ref);
      const named = company === undefined ? ref : `${ref} ${company}`;
      add(
        'QA-OVR-01',
        ref,
        false,
        `The ${kind} of ${named} is overridden, and this generation does not hold the position: withdraw the override or bring the position back.`,
        override.value,
      );
    } else if (!taken) {
      add(
        'QA-OVR-01',
        ref,
        false,
        'The files of the package do not take this override: withdraw it.',
        override.value,
        shown?.value ?? null,
      );
    } else {
      const ok = shown?.source === 'override' && shown.value === override.value;
      add(
        'QA-OVR-01',
        ref,
        ok,
        ok
          ? `The ${kind} of the position shows its override.`
          : `The ${kind} of the position does not show its override: generate the package again.`,
        override.value,
        shown?.value ?? null,
      );
    }
  }

  return out;
}

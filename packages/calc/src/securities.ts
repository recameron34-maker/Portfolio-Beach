import type { DecimalInput } from './decimal.js';
import {
  CalcError,
  D,
  Decimal,
  ONE,
  ZERO,
  heldAsItTravels,
  toCents,
  travels,
  wide,
} from './decimal.js';
import type { IsoDate } from './dates.js';
import { addMonths, daysBetween, daysInMonth, formatIso, parseIso } from './dates.js';
import type { PaymentFrequency } from './credit.js';
import { capitalizePik } from './credit.js';
import type {
  AccrualReason,
  AntiDilutionReason,
  Compounding,
  ConversionReason,
  DayCount,
  PikShareReason,
  PreferenceReason,
  SecuritiesTerm,
} from './terms.js';
import {
  ACCRUED_ON_CONVERSION,
  ANTI_DILUTION_TYPES,
  CAPITAL_EVENT_KINDS,
  COMPOUNDING_CODES,
  CONVERSION_NUMERATORS,
  DAY_COUNTS,
  DIVIDEND_FORMS,
  FRACTIONAL_RULES,
  PREFERENCE_BASES,
  RESIDUAL_SECURITY_TYPE,
  SECURITIES_TERMS,
} from './terms.js';

/*
 * Securities held in a company (docs/08 section 15, decision 0035): what a class of shares has
 * accrued and what it is owed first in a sale (15.1), a dividend paid in shares (15.2), the
 * conversion ratio (15.3) and the price an anti-dilution clause proposes (15.4). Nothing here is
 * a mark, and nothing is assumed: a term the record does not hold gives no figure, and the answer
 * names the term. Figures are answered at full precision, because the waterfall reads them
 * (15.7); `figuresAsTheyTravel` holds an answer to the ten places it travels with. A share count
 * is rounded only by a class's fractional rule, cash in lieu to the cent, and an adjusted price to
 * the place its class states.
 */

const SIMPLE = 'compounding.none';
const CASH = 'dividend_form.cash';
const ACCRETE = 'dividend_form.pik_accrete';
const SHARES = 'dividend_form.pik_shares';
const ELECTION = 'dividend_form.election';
const PAID_FORMS: readonly string[] = [CASH, ACCRETE, SHARES];
const STATED_AMOUNT = 'preference_base.stated_amount';
const ISSUE_PRICE_AND_ACCRUED = 'preference_base.issue_price_and_accrued';
const KEEP_FRACTIONS = 'fractional_rule.keep_fractions';
const ROUND_HALF_UP = 'fractional_rule.round_half_up';
const CONVERTS = 'accrued_on_conversion.converts';

const ISSUANCE = 'capital_event_kind.issuance';
const PIK_ISSUE = 'capital_event_kind.pik_shares';
const DECLARED = 'capital_event_kind.dividend_declared';
const PAID = 'capital_event_kind.dividend_paid';
const ELECTED = 'capital_event_kind.dividend_election';
const ADJUSTMENT = 'capital_event_kind.anti_dilution_adjustment';

/** A compounding class's period in the words of the PIK roll, and its length in months. */
const PERIODS: Record<Exclude<Compounding, 'compounding.none'>, [PaymentFrequency, number]> = {
  'compounding.monthly': ['monthly', 1],
  'compounding.quarterly': ['quarterly', 3],
  'compounding.semiannual': ['semiannual', 6],
  'compounding.annual': ['annual', 12],
};

const BASIS: Record<DayCount, number> = {
  'day_count.actual_365': 365,
  'day_count.actual_360': 360,
  'day_count.thirty_360': 360,
};

/** The dividend terms of one version of a class, as the record holds them: null is not recorded. */
export interface DividendTerms {
  /** The date these terms took effect. */
  effectiveFrom: IsoDate;
  /** The annual rate; zero is a class that pays no dividend, null a rate nobody recorded. */
  dividendRate: DecimalInput | null;
  dividendForm: string | null;
  /** The form of a period with no election made, for a class whose form is an election. */
  dividendElectionDefault: string | null;
  dividendCumulative: boolean | null;
  compounding: string | null;
  dayCount: string | null;
  accrualStartDate: IsoDate | null;
  firstCompoundingDate: IsoDate | null;
}

/** Dividend terms on a base the caller states (a loan note's unit of face amount, say). */
export interface AccrualTerms extends DividendTerms {
  base: DecimalInput | null;
}

/** The terms that say what a class's accrual grows from. */
export interface ClassBaseTerms extends DividendTerms {
  originalIssuePrice: DecimalInput | null;
  preferenceBase: string | null;
  preferenceStatedAmount: DecimalInput | null;
}

export interface PreferenceTerms extends ClassBaseTerms {
  preferenceMultiple: DecimalInput | null;
  accruedInPreference: boolean | null;
  minimumMultiple: DecimalInput | null;
  minimumReturnRate: DecimalInput | null;
}

export interface ConversionTerms extends ClassBaseTerms {
  conversionPrice: DecimalInput | null;
  conversionRatioStated: DecimalInput | null;
  conversionNumerator: string | null;
  accruedOnConversion: string | null;
}

/** A Current capital event of one class, with the fields rules 15.1 and 15.3 read. */
export interface SecurityEvent {
  /** The record's key: the last word on the order of two events of one date and sequence. */
  key: string;
  eventDate: IsoDate;
  eventKind: string;
  /** The order within a date, when the documents give one; events without one come last. */
  sequence?: number | null;
  dividendPerShare?: DecimalInput | null;
  /** The form a dividend election chooses. */
  election?: string | null;
  newConversionPrice?: DecimalInput | null;
}

export interface AccrualResult {
  /** The base grown by what has accreted to it. */
  accreted: Decimal | null;
  /** Everything accrued and not paid: the accretion, the unpaid cash balance and unissued shares. */
  accrued: Decimal | null;
  /** The unpaid balance of a cumulative cash dividend. */
  unpaid: Decimal | null;
  /** The dividend of a cumulative class paid in shares that is accrued and not yet issued. */
  unissued: Decimal | null;
  reason: AccrualReason | null;
  missing: SecuritiesTerm[];
}

export interface PreferenceResult {
  /** The preference per share: the greatest of the unfloored amount and the minimums. */
  value: Decimal | null;
  unfloored: Decimal | null;
  /** The accrued amount counted in the preference: zero when it is not in the preference. */
  accruedCounted: Decimal | null;
  declaredUnpaid: Decimal | null;
  minimumMultipleAmount: Decimal | null;
  minimumReturnAmount: Decimal | null;
  reason: PreferenceReason | null;
  missing: SecuritiesTerm[];
  /** The class's accrual on the date, which stands or fails by its own terms. */
  accrual: AccrualResult;
}

function refuse(message: string): never {
  throw new CalcError(message, 'invalid_securities_input');
}

function listed(missing: ReadonlySet<SecuritiesTerm>): SecuritiesTerm[] {
  return SECURITIES_TERMS.filter((term) => missing.has(term));
}

/** A figure of the record, never below zero. */
function figure(raw: DecimalInput, what: string): Decimal {
  const value = D(raw);
  if (value.lt(ZERO)) refuse(`${what} cannot be below zero`);
  return value;
}

/** A figure the record may not hold: nothing stays nothing. */
function amount(raw: DecimalInput | null | undefined, what: string): Decimal | null {
  return raw === null || raw === undefined ? null : figure(raw, what);
}

/** A price a rule divides by: above zero. */
function divisor(raw: DecimalInput | null | undefined, what: string): Decimal | null {
  const value = amount(raw, what);
  if (value?.isZero() === true) refuse(`${what} must be above zero`);
  return value;
}

function code<T extends string>(raw: string | null, among: readonly T[], what: string): T | null {
  if (raw === null) return null;
  const found = among.find((known) => known === raw);
  return found ?? refuse(`not a code of ${what}: ${raw}`);
}

function places(raw: number | null, most: number, what: string): number | null {
  if (raw === null) return null;
  if (!Number.isInteger(raw) || raw < 0 || raw > most) {
    refuse(`${what} must be a whole number from 0 to ${String(most)}`);
  }
  return raw;
}

function day(raw: IsoDate | null): IsoDate | null {
  if (raw !== null) parseIso(raw);
  return raw;
}

/** An answer with every figure as the decimal string it travels as; everything else as it is. */
export type AsItTravels<T> = T extends Decimal
  ? string
  : T extends readonly (infer U)[]
    ? AsItTravels<U>[]
    : T extends object
      ? { [K in keyof T]: AsItTravels<T[K]> }
      : T;

/**
 * An answer of these rules as it travels (docs/08 section 1): every figure held to ten places and
 * written as a decimal string. The API, the golden files and the cross-check read answers through
 * this one function; the waterfall reads the figures themselves.
 */
export function figuresAsTheyTravel<T>(answer: T): AsItTravels<T> {
  const walk = (value: unknown): unknown => {
    if (value === null || typeof value !== 'object') return value;
    if (Array.isArray(value)) return value.map(walk);
    if ('toFixed' in value) return travels(value as Decimal);
    return Object.fromEntries(Object.entries(value).map(([key, inner]) => [key, walk(inner)]));
  };
  // The mapped type says what the walk does, key by key; the compiler cannot follow the walk.
  return walk(answer) as AsItTravels<T>;
}

// ---- Dates: the day counts and the compounding dates of rule 15.1 ----

function isMonthEnd(iso: IsoDate): boolean {
  const d = parseIso(iso);
  return d.day === daysInMonth(d.year, d.month);
}

/** A date a number of months on, moved back to the last day of a shorter month. */
function stepped(iso: IsoDate, months: number, toMonthEnd: boolean): IsoDate {
  const moved = addMonths(iso, months);
  if (!toMonthEnd) return moved;
  const d = parseIso(moved);
  return formatIso({ ...d, day: daysInMonth(d.year, d.month) });
}

/** The numerator of a year fraction: the days from one date to another by the day count. */
function countedDays(dayCount: DayCount, start: IsoDate, end: IsoDate): number {
  if (dayCount !== 'day_count.thirty_360') return daysBetween(start, end);
  const a = parseIso(start);
  const b = parseIso(end);
  const first = Math.min(a.day, 30);
  const second = b.day === 31 && first === 30 ? 30 : b.day;
  return 360 * (b.year - a.year) + 30 * (b.month - a.month) + (second - first);
}

// ---- 15.1 Accrual, the accreted amount and the preference ----

/** The dividend terms of one version, with the base its accrual grows from. */
interface Terms {
  effectiveFrom: IsoDate;
  base: Decimal | null;
  /** The term to name when the base is not recorded. */
  baseTerm: SecuritiesTerm;
  rate: Decimal | null;
  form: string | null;
  electionDefault: string | null;
  cumulative: boolean | null;
  compounding: Compounding | null;
  dayCount: DayCount | null;
  start: IsoDate | null;
  first: IsoDate | null;
}

interface Schedule {
  start: IsoDate;
  compounding: Compounding;
  dayCount: DayCount;
  first: IsoDate | null;
}

interface Period {
  begin: IsoDate;
  to: IsoDate;
  /** The compounding date the period runs to; `to` is earlier in the period in progress. */
  nominal: IsoDate;
  kind: 'simple' | 'regular' | 'irregular';
}

/** What the accrual of a class comes to, or why it comes to nothing. */
interface Walk {
  missing: Set<SecuritiesTerm>;
  notModeled: boolean;
  base: Decimal;
  accreted: Decimal;
  unpaid: Decimal;
  unissued: Decimal;
  /** The places, in the events read, of those dated in a cumulative cash part of a period. */
  cashEvents: Set<number>;
}

function dividendTerms(raw: DividendTerms, base: Decimal | null, baseTerm: SecuritiesTerm): Terms {
  return {
    effectiveFrom: raw.effectiveFrom,
    base,
    baseTerm,
    rate: amount(raw.dividendRate, 'a dividend rate'),
    form: code(raw.dividendForm, DIVIDEND_FORMS, 'dividend_form'),
    electionDefault: code(raw.dividendElectionDefault, PAID_FORMS, "an election's default"),
    cumulative: raw.dividendCumulative,
    compounding: code(raw.compounding, COMPOUNDING_CODES, 'compounding'),
    dayCount: code(raw.dayCount, DAY_COUNTS, 'day_count'),
    start: day(raw.accrualStartDate),
    first: day(raw.firstCompoundingDate),
  };
}

/** The versions of a class in effect on a date, earliest first; one version a date. */
function inEffect<T extends { effectiveFrom: IsoDate }>(
  versions: readonly T[],
  asOf: IsoDate,
): T[] {
  parseIso(asOf);
  const dates = versions.map((version) => day(version.effectiveFrom));
  if (new Set(dates).size !== dates.length) refuse('two versions take effect on one date');
  // ISO dates of the calendar sort as text.
  return versions
    .filter((version) => version.effectiveFrom <= asOf)
    .sort((a, b) => (a.effectiveFrom < b.effectiveFrom ? -1 : 1));
}

/** The events dated on or before a date, in the order the record gives them. */
function read(events: readonly SecurityEvent[], asOf: IsoDate): SecurityEvent[] {
  for (const event of events) {
    parseIso(event.eventDate);
    code(event.eventKind, CAPITAL_EVENT_KINDS, 'capital_event_kind');
    amount(event.dividendPerShare, 'a dividend per share');
    divisor(event.newConversionPrice, 'a conversion price');
  }
  // Within a date the documents' sequence orders the events, those without one last; the record's
  // key settles what is left.
  const rank = (event: SecurityEvent): number => event.sequence ?? Number.POSITIVE_INFINITY;
  const before = (a: SecurityEvent, b: SecurityEvent): boolean =>
    a.eventDate !== b.eventDate
      ? a.eventDate < b.eventDate
      : rank(a) !== rank(b)
        ? rank(a) < rank(b)
        : a.key < b.key;
  return events
    .filter((event) => event.eventDate <= asOf)
    .sort((a, b) => (before(a, b) ? -1 : before(b, a) ? 1 : 0));
}

function formTerms(terms: Terms, missing: Set<SecuritiesTerm>): void {
  if (terms.form === null) {
    missing.add('dividendForm');
    return;
  }
  if (terms.form === ELECTION && terms.electionDefault === null) {
    missing.add('dividendElectionDefault');
  }
  if (terms.form !== ACCRETE && terms.cumulative === null) missing.add('dividendCumulative');
}

/** The periods of a schedule up to a date. */
function periodsOf(schedule: Schedule, end: IsoDate, holdsStart: boolean): Period[] {
  let begin = schedule.start;
  if (schedule.compounding === SIMPLE || schedule.first === null) {
    return end > begin || holdsStart ? [{ begin, to: end, nominal: end, kind: 'simple' }] : [];
  }
  const months = PERIODS[schedule.compounding][1];
  const oneOn = stepped(begin, months, isMonthEnd(begin));
  const firstKind = schedule.first === oneOn ? 'regular' : 'irregular';
  const monthEnd = isMonthEnd(schedule.first);
  const periods: Period[] = [];
  for (let number = 0; ; number += 1) {
    const nominal = stepped(schedule.first, months * number, monthEnd);
    const to = nominal < end ? nominal : end;
    if (to > begin || (holdsStart && number === 0)) {
      periods.push({ begin, to, nominal, kind: number === 0 ? firstKind : 'regular' });
    }
    if (nominal >= end) return periods;
    begin = nominal;
  }
}

/** Rule 15.1's two running amounts, period by period, over the versions in effect. */
function walkOf(versions: readonly Terms[], events: readonly SecurityEvent[], asOf: IsoDate): Walk {
  const walk: Walk = {
    missing: new Set(),
    notModeled: false,
    base: ZERO,
    accreted: ZERO,
    unpaid: ZERO,
    unissued: ZERO,
    cashEvents: new Set(),
  };
  const { missing } = walk;
  const current = versions.at(-1);
  if (current === undefined) {
    missing.add('terms');
    return walk;
  }
  if (versions.some((version) => version.rate === null)) {
    missing.add('dividendRate');
    return walk;
  }
  const accrues = (version: Terms): boolean => version.rate?.gt(ZERO) === true;
  const first = versions.findIndex(accrues);
  const anchor = versions[first];
  if (anchor === undefined) {
    // No dividend is a recorded rate of zero: the base stands and nothing else is read.
    if (current.base === null) missing.add(current.baseTerm);
    else walk.base = walk.accreted = current.base;
    return walk;
  }

  const later = versions.slice(first + 1);
  if (anchor.base === null) missing.add(anchor.baseTerm);
  formTerms(anchor, missing);
  if (anchor.compounding === null) missing.add('compounding');
  if (anchor.dayCount === null) missing.add('dayCount');
  if (anchor.start === null) missing.add('accrualStartDate');
  const compounds = anchor.compounding !== null && anchor.compounding !== SIMPLE;
  if (
    compounds &&
    (anchor.first === null || (anchor.start !== null && anchor.first <= anchor.start))
  ) {
    missing.add('firstCompoundingDate');
  }
  const schedules: Schedule[] = [];
  if (anchor.compounding !== null && anchor.dayCount !== null && anchor.start !== null) {
    schedules.push({
      start: anchor.start,
      compounding: anchor.compounding,
      dayCount: anchor.dayCount,
      first: anchor.first,
    });
  }
  for (const version of later) {
    if (!accrues(version)) continue;
    formTerms(version, missing);
    if (version.compounding === null) missing.add('compounding');
    if (version.dayCount === null) missing.add('dayCount');
    const running = schedules.at(-1);
    const opening = schedules[0];
    if (running === undefined || opening === undefined) continue;
    if (version.compounding === null || version.dayCount === null) continue;
    if (version.compounding === running.compounding && version.dayCount === running.dayCount) {
      continue;
    }
    // A change of compounding or day count closes the schedule on the effective date.
    const begin = version.effectiveFrom > opening.start ? version.effectiveFrom : opening.start;
    if (version.compounding !== SIMPLE && (version.first === null || version.first <= begin)) {
      missing.add('firstCompoundingDate');
    }
    if (begin === running.start) schedules.pop();
    schedules.push({
      start: begin,
      compounding: version.compounding,
      dayCount: version.dayCount,
      first: version.first,
    });
  }
  if (missing.size > 0 || anchor.base === null || anchor.start === null) return walk;

  const { base, start } = anchor;
  walk.base = walk.accreted = base;
  if (asOf < start) return walk;

  const termsAt = (date: IsoDate): Terms =>
    later.reduce((found, version) => (version.effectiveFrom <= date ? version : found), anchor);
  // The events are in date order, so the latest issue of shares is the last of them.
  const lastIssue = events.filter((e) => e.eventKind === PIK_ISSUE).at(-1)?.eventDate ?? null;
  let accreted = base;
  let unpaid = ZERO;
  let unissued = ZERO;
  schedules.forEach((schedule, number) => {
    const end = schedules[number + 1]?.start ?? asOf;
    const compounding = schedule.compounding === SIMPLE ? null : PERIODS[schedule.compounding];
    for (const period of periodsOf(schedule, end, number === 0)) {
      const { begin, to, nominal, kind } = period;
      const holdsStart = number === 0 && begin === start;
      const held = (date: IsoDate, after: IsoDate, upTo: IsoDate, opening: boolean): boolean =>
        (after < date && date <= upTo) || (opening && date === after);
      const inside = events
        .map((event, place) => ({ event, place }))
        .filter(({ event }) => held(event.eventDate, begin, to, holdsStart));
      // A version that takes effect inside the period cuts it into parts.
      const cuts = later.map((v) => v.effectiveFrom).filter((date) => begin < date && date < to);
      const parts = [begin, ...cuts].map((from, n) => ({
        from,
        to: cuts[n] ?? to,
        terms: termsAt(from),
      }));

      let elected: string | null = null;
      if (parts.some((part) => part.terms.form === ELECTION && accrues(part.terms))) {
        const latest = inside.filter(({ event }) => event.eventKind === ELECTED).at(-1)?.event;
        if (latest !== undefined) {
          // Simple accrual records no period an election could be made for.
          if (kind === 'simple') walk.notModeled = true;
          const choice = latest.election ?? null;
          if (choice !== null && PAID_FORMS.includes(choice)) elected = choice;
          else missing.add('election');
        }
      }

      // Each part's growth is its rate times its share of the period, measured from the period's
      // start so the parts of a period add up to the whole. The shares of one period are over one
      // count of days, so the sums are whole and each amount is divided once.
      const measure = (date: IsoDate): number => countedDays(schedule.dayCount, begin, date);
      const over =
        kind === 'regular' && compounding !== null
          ? (12 / compounding[1]) * measure(nominal)
          : BASIS[schedule.dayCount];
      let toAccreted = ZERO;
      let toUnpaid = ZERO;
      let toShares = ZERO;
      for (const part of parts) {
        const { terms } = part;
        if (terms.rate === null || !accrues(terms)) continue;
        const weight = terms.rate.times(measure(part.to) - measure(part.from));
        const form = terms.form === ELECTION ? (elected ?? terms.electionDefault) : terms.form;
        if (form === ACCRETE) {
          toAccreted = toAccreted.plus(weight);
        } else if (form === CASH && terms.cumulative === true) {
          toUnpaid = toUnpaid.plus(weight);
          const opening = holdsStart && part.from === begin;
          for (const { event, place } of inside) {
            if (held(event.eventDate, part.from, part.to, opening)) walk.cashEvents.add(place);
          }
        } else if (form === SHARES && terms.cumulative === true) {
          toShares = toShares.plus(weight);
        }
      }

      const earning = accreted.plus(unpaid);
      // The one rate of a whole regular period that no version cuts and that accretes or is owed.
      const [only] = parts.length === 1 && kind === 'regular' && to === nominal ? parts : [];
      const rolled = toAccreted.isZero() && toUnpaid.isZero() ? null : (only?.terms.rate ?? null);
      if (rolled !== null && compounding !== null) {
        // A whole regular period at one rate is the PIK roll of section 10, called, never copied.
        const grown = capitalizePik(earning, rolled, compounding[0]).minus(earning);
        if (toUnpaid.isZero()) accreted = accreted.plus(grown);
        else unpaid = unpaid.plus(grown);
      } else {
        accreted = accreted.plus(earning.times(toAccreted).div(over));
        unpaid = unpaid.plus(earning.times(toUnpaid).div(over));
      }
      if (!toShares.isZero()) {
        const owed = base.times(toShares).div(over);
        if (kind === 'simple') {
          // No period says which part of the accrual an issue of shares covered.
          if (inside.some(({ event }) => event.eventKind === PIK_ISSUE)) walk.notModeled = true;
          unissued = unissued.plus(owed);
        } else if ((to === asOf && to < nominal) || lastIssue === null || to > lastIssue) {
          unissued = unissued.plus(owed);
        }
      }
      let paid = ZERO;
      for (const { event } of inside) {
        if (event.eventKind !== PAID) continue;
        const perShare = amount(event.dividendPerShare, 'a dividend per share');
        if (perShare === null) missing.add('dividendPerShare');
        else paid = paid.plus(perShare);
      }
      unpaid = unpaid.gt(paid) ? unpaid.minus(paid) : ZERO;
    }
  });
  walk.accreted = accreted;
  walk.unpaid = unpaid;
  walk.unissued = unissued;
  return walk;
}

const accruedOf = (walk: Walk): Decimal =>
  walk.accreted.minus(walk.base).plus(walk.unpaid).plus(walk.unissued);

function accrualAnswer(walk: Walk): AccrualResult {
  const reason: AccrualReason | null =
    walk.missing.size > 0 ? 'term_missing' : walk.notModeled ? 'instrument_not_modeled' : null;
  const there = reason === null;
  return {
    accreted: there ? walk.accreted : null,
    accrued: there ? accruedOf(walk) : null,
    unpaid: there ? walk.unpaid : null,
    unissued: there ? walk.unissued : null,
    reason,
    missing: listed(walk.missing),
  };
}

export interface AccrualInput {
  asOf: IsoDate;
  /** Every Current version of the terms; those not yet in effect on the date are not read. */
  versions: readonly AccrualTerms[];
  /** The class's Current capital events; those dated after the date are not read. */
  events: readonly SecurityEvent[];
}

/** Rule 15.1 on a base the caller states: the accreted and the accrued amount per share. */
export function securityAccrual(input: AccrualInput): AccrualResult {
  const versions = inEffect(input.versions, input.asOf).map((raw) =>
    dividendTerms(raw, amount(raw.base, 'a base'), 'base'),
  );
  return accrualAnswer(walkOf(versions, read(input.events, input.asOf), input.asOf));
}

/** The dividend terms of a class version: its base is the stated amount or the issue price. */
function classTerms(raw: ClassBaseTerms): Terms {
  const kind = code(raw.preferenceBase, PREFERENCE_BASES, 'preference_base');
  if (kind === null) return dividendTerms(raw, null, 'preferenceBase');
  if (kind === STATED_AMOUNT) {
    const stated = amount(raw.preferenceStatedAmount, 'a stated amount');
    return dividendTerms(raw, stated, 'preferenceStatedAmount');
  }
  const issuePrice = amount(raw.originalIssuePrice, 'an issue price');
  return dividendTerms(raw, issuePrice, 'originalIssuePrice');
}

export interface PreferenceInput {
  asOf: IsoDate;
  versions: readonly PreferenceTerms[];
  events: readonly SecurityEvent[];
}

/** Rule 15.1 for a class as the record holds it: its accrual and its preference per share. */
export function securityPreference(input: PreferenceInput): PreferenceResult {
  const { asOf } = input;
  const rawVersions = inEffect(input.versions, asOf);
  const events = read(input.events, asOf);
  const walk = walkOf(rawVersions.map(classTerms), events, asOf);
  const answer: PreferenceResult = {
    value: null,
    unfloored: null,
    accruedCounted: null,
    declaredUnpaid: null,
    minimumMultipleAmount: null,
    minimumReturnAmount: null,
    reason: null,
    missing: [],
    accrual: accrualAnswer(walk),
  };
  const without = (
    reason: PreferenceReason,
    missing: ReadonlySet<SecuritiesTerm>,
  ): PreferenceResult => ({ ...answer, reason, missing: listed(missing) });

  const current = rawVersions.at(-1);
  if (current === undefined) return without('term_missing', new Set(['terms']));
  const missing = new Set<SecuritiesTerm>();
  const multiple = amount(current.preferenceMultiple, 'a preference multiple');
  const kind = current.preferenceBase;
  const issuePrice = amount(current.originalIssuePrice, 'an issue price');
  const stated = amount(current.preferenceStatedAmount, 'a stated amount');
  const floorMultiple = amount(current.minimumMultiple, 'a minimum multiple');
  const floorRate = amount(current.minimumReturnRate, 'a minimum return');
  const floored = floorMultiple !== null || floorRate !== null;
  if (multiple === null) missing.add('preferenceMultiple');
  if (kind === null) missing.add('preferenceBase');
  else if (kind === STATED_AMOUNT && stated === null) missing.add('preferenceStatedAmount');
  if ((floored || (kind !== null && kind !== STATED_AMOUNT)) && issuePrice === null) {
    missing.add('originalIssuePrice');
  }
  // The events are in date order, so the first issue is the first issuance among them.
  const firstIssue = events.find((e) => e.eventKind === ISSUANCE)?.eventDate ?? null;
  if (floorRate !== null && firstIssue === null) missing.add('firstIssue');
  const rates = rawVersions.map((raw) => amount(raw.dividendRate, 'a dividend rate'));
  let counts = false;
  if (rates.some((rate) => rate === null || rate.gt(ZERO))) {
    // A class that may have accrued must say whether what it accrued is paid first.
    if (current.accruedInPreference === null) missing.add('accruedInPreference');
    counts = current.accruedInPreference === true;
  }
  if (counts) for (const term of walk.missing) missing.add(term);
  let declared = ZERO;
  let paid = ZERO;
  let paidInAll = ZERO;
  events.forEach((event, n) => {
    if (event.eventKind !== DECLARED && event.eventKind !== PAID) return;
    const perShare = amount(event.dividendPerShare, 'a dividend per share');
    if (perShare === null) {
      missing.add('dividendPerShare');
      return;
    }
    if (event.eventKind === PAID) paidInAll = paidInAll.plus(perShare);
    // The unpaid balance of a cumulative cash dividend already holds the events of its periods.
    if (counts && walk.cashEvents.has(n)) return;
    if (event.eventKind === DECLARED) declared = declared.plus(perShare);
    else paid = paid.plus(perShare);
  });
  if (missing.size > 0 || multiple === null) return without('term_missing', missing);
  if (counts && walk.notModeled) return without('instrument_not_modeled', missing);
  if (floored && paidInAll.gt(ZERO)) return without('minimum_after_cash', missing);

  const accrued = counts ? accruedOf(walk) : ZERO;
  // The issue price is recorded wherever it is read: the checks above saw to that.
  const price = issuePrice ?? ZERO;
  const core =
    kind === STATED_AMOUNT && stated !== null
      ? multiple.times(stated).plus(accrued)
      : kind === ISSUE_PRICE_AND_ACCRUED
        ? multiple.times(price.plus(accrued))
        : multiple.times(price).plus(accrued);
  const declaredUnpaid = declared.gt(paid) ? declared.minus(paid) : ZERO;
  const unfloored = core.plus(declaredUnpaid);
  const byMultiple = floorMultiple === null ? null : floorMultiple.times(price);
  // The actual/365 basis section 3 uses for XIRR, from the class's first issue.
  const byReturn =
    floorRate === null || firstIssue === null
      ? null
      : price.times(ONE.plus(floorRate).pow(D(String(daysBetween(firstIssue, asOf))).div(365)));
  let value = unfloored;
  for (const floor of [byMultiple, byReturn]) if (floor?.gt(value) === true) value = floor;
  return {
    ...answer,
    value,
    unfloored,
    accruedCounted: accrued,
    declaredUnpaid,
    minimumMultipleAmount: byMultiple,
    minimumReturnAmount: byReturn,
  };
}

// ---- 15.2 Dividends paid in shares ----

export interface PikShareInput {
  /** The shares of one holding: the rule works one holding at a time, as the company does. */
  held: DecimalInput;
  base: DecimalInput | null;
  dividendRate: DecimalInput | null;
  /** The period's part of a year: 1 of 4 for a regular quarter, else the days over the basis. */
  fraction: { numerator: DecimalInput; denominator: DecimalInput };
  pikIssuePrice: DecimalInput | null;
  fractionalShareRule: string | null;
  /** The places a rule that rounds keeps: 0 is whole shares. Never assumed. */
  fractionalPlaces: number | null;
}

export interface PikShareResult {
  /** The dividend in money: held x base x rate x the period's fraction. */
  amount: Decimal | null;
  /** The shares that amount buys at the PIK issue price, before the fractional rule. */
  exact: Decimal | null;
  issued: Decimal | null;
  /** Cash for the fraction not issued, to the cent; zero under a rule that pays none. */
  cashInLieu: Decimal | null;
  reason: PikShareReason | null;
  missing: SecuritiesTerm[];
}

/** Rule 15.2: the shares one holding is issued for a period, and the cash in lieu. */
export function pikShareDividend(input: PikShareInput): PikShareResult {
  const held = figure(input.held, 'shares held');
  const part = D(input.fraction.numerator);
  const whole = D(input.fraction.denominator);
  if (part.lt(ZERO) || whole.lte(ZERO)) {
    refuse('the fraction of a period needs a part of zero or more of a whole');
  }
  const base = amount(input.base, 'a base');
  const rate = amount(input.dividendRate, 'a dividend rate');
  const price = divisor(input.pikIssuePrice, 'a PIK issue price');
  const rule = code(input.fractionalShareRule, FRACTIONAL_RULES, 'fractional_rule');
  const kept = places(input.fractionalPlaces, 8, 'the places of a fractional rule');

  const answer = (
    figures: [Decimal, Decimal, Decimal, Decimal] | null,
    missing: ReadonlySet<SecuritiesTerm>,
  ): PikShareResult => ({
    amount: figures?.[0] ?? null,
    exact: figures?.[1] ?? null,
    issued: figures?.[2] ?? null,
    cashInLieu: figures?.[3] ?? null,
    reason: missing.size > 0 ? 'term_missing' : null,
    missing: listed(missing),
  });

  if (rate === null) return answer(null, new Set(['dividendRate']));
  // A rate of zero issues nothing, whatever else is recorded.
  if (rate.isZero()) return answer([ZERO, ZERO, ZERO, ZERO], new Set());
  const missing = new Set<SecuritiesTerm>();
  if (base === null) missing.add('base');
  if (price === null) missing.add('pikIssuePrice');
  if (rule === null) missing.add('fractionalShareRule');
  else if (rule !== KEEP_FRACTIONS && kept === null) missing.add('fractionalPlaces');
  if (base === null || price === null || rule === null || missing.size > 0) {
    return answer(null, missing);
  }
  // Each figure is one exact product divided once, so a count that is whole is whole.
  const product = wide(held).times(base).times(rate).times(part);
  const owed = product.div(whole);
  const exact = product.div(wide(whole).times(price));
  if (rule === KEEP_FRACTIONS || kept === null) return answer([owed, exact, exact, ZERO], missing);
  if (rule === ROUND_HALF_UP) {
    return answer([owed, exact, exact.toDecimalPlaces(kept, Decimal.ROUND_HALF_UP), ZERO], missing);
  }
  const issued = exact.toDecimalPlaces(kept, Decimal.ROUND_DOWN);
  return answer([owed, exact, issued, toCents(owed.minus(issued.times(price)))], missing);
}

// ---- 15.3 Conversion ratio and as-converted shares ----

export interface ConversionInput {
  asOf: IsoDate;
  versions: readonly ConversionTerms[];
  events: readonly SecurityEvent[];
  /** The security type of the class received on conversion; null when no class is recorded. */
  targetSecurityType: string | null;
}

export interface ConversionResult {
  /** Common shares per share on the date. */
  ratio: Decimal | null;
  /** The conversion price in effect; null for a ratio the documents state. */
  price: Decimal | null;
  /** What the price divides: the issue price or the stated amount, plus accrued that converts. */
  numerator: Decimal | null;
  /** True when the ratio is the one the documents state. */
  stated: boolean | null;
  reason: ConversionReason | null;
  missing: SecuritiesTerm[];
}

/** Rule 15.3: common shares per share on a date, from a price or as the documents state it. */
export function conversionRatio(input: ConversionInput): ConversionResult {
  const { asOf } = input;
  const rawVersions = inEffect(input.versions, asOf);
  const events = read(input.events, asOf);
  const none = (
    reason: ConversionReason,
    missing: ReadonlySet<SecuritiesTerm>,
  ): ConversionResult => ({
    ratio: null,
    price: null,
    numerator: null,
    stated: null,
    reason,
    missing: listed(missing),
  });

  const current = rawVersions.at(-1);
  if (current === undefined) return none('term_missing', new Set(['terms']));
  let price = divisor(current.conversionPrice, 'a conversion price');
  const stated = divisor(current.conversionRatioStated, 'a stated conversion ratio');
  if (price !== null && stated !== null) {
    refuse('a class records a conversion price or a stated ratio, never both');
  }
  const treatment = code(
    current.accruedOnConversion,
    ACCRUED_ON_CONVERSION,
    'accrued_on_conversion',
  );
  const kind = code(current.conversionNumerator, CONVERSION_NUMERATORS, 'conversion_numerator');
  const issuePrice = amount(current.originalIssuePrice, 'an issue price');
  const statedAmount = amount(current.preferenceStatedAmount, 'a stated amount');
  const rates = rawVersions.map((raw) => amount(raw.dividendRate, 'a dividend rate'));
  const unrated = rates.some((rate) => rate === null);
  const accruing = rates.some((rate) => rate?.gt(ZERO) === true);
  // The latest adjustment states the price unless a later version of the terms restates it.
  const adjustment = events.filter((e) => e.eventKind === ADJUSTMENT).at(-1);
  const adjusted = adjustment !== undefined && adjustment.eventDate >= current.effectiveFrom;

  const missing = new Set<SecuritiesTerm>();
  if (price === null && stated === null) missing.add('conversionPrice');
  if (input.targetSecurityType === null) missing.add('underlyingClassId');
  if (treatment === null) {
    if (unrated) missing.add('dividendRate');
    if (accruing) missing.add('accruedOnConversion');
  }
  const converts = treatment === CONVERTS;
  let numerator: Decimal | null = null;
  let notModeled = false;
  if (stated !== null) {
    if (adjusted) missing.add('conversionRatioStated');
    if (converts) missing.add('conversionPrice');
  }
  if (price !== null) {
    if (adjusted) {
      price = divisor(adjustment.newConversionPrice, 'a conversion price');
      if (price === null) missing.add('newConversionPrice');
    }
    if (kind === null) {
      missing.add('conversionNumerator');
    } else if (kind === 'conversion_numerator.issue_price') {
      numerator = issuePrice;
      if (numerator === null) missing.add('originalIssuePrice');
    } else {
      numerator = statedAmount;
      if (numerator === null) missing.add('preferenceStatedAmount');
    }
    if (converts) {
      if (unrated) {
        missing.add('dividendRate');
      } else if (accruing) {
        const walk = walkOf(rawVersions.map(classTerms), events, asOf);
        for (const term of walk.missing) missing.add(term);
        notModeled = walk.notModeled;
        if (numerator !== null && walk.missing.size === 0)
          numerator = numerator.plus(accruedOf(walk));
      }
    }
  }
  // Common shares per share: as the documents state it, or the numerator over the price.
  const ratio = stated ?? (price === null || numerator === null ? null : numerator.div(price));
  if (missing.size > 0) return none('term_missing', missing);
  if (input.targetSecurityType !== RESIDUAL_SECURITY_TYPE || notModeled) {
    return none('instrument_not_modeled', missing);
  }
  return { ratio, price, numerator, stated: stated !== null, reason: null, missing: [] };
}

/** As-converted shares: the shares times the ratio, exact (a fractional rule is for a real conversion). */
export function asConvertedShares(shares: DecimalInput, ratio: Decimal): Decimal {
  return figure(shares, 'a share count').times(ratio);
}

/** A ratio as a page prints it: "2:1" when whole at the ten places it travels with, else to four decimals. */
export function conversionRatioWords(ratio: Decimal): string {
  const held = heldAsItTravels(ratio);
  return `${held.isInteger() ? held.toFixed(0) : held.toFixed(4)}:1`;
}

// ---- 15.4 Anti-dilution adjustment ----

export interface AntiDilutionInput {
  /** The conversion price before the issue (CP1). */
  conversionPrice: DecimalInput | null;
  /** What the price divides (15.3), for the ratio after. */
  numerator: DecimalInput | null;
  /** The new shares and the price each was issued at. */
  issue: { shares: DecimalInput; price: DecimalInput };
  antiDilution: string | null;
  antiDilutionCountsPreferred: boolean | null;
  antiDilutionCountsOptions: boolean | null;
  antiDilutionCountsPool: boolean | null;
  antiDilutionCountsWarrants: boolean | null;
  /** The counts immediately before the issue; one is read only when its flag counts it. */
  commonOutstanding: DecimalInput | null;
  preferredAsConverted: DecimalInput | null;
  optionsOutstanding: DecimalInput | null;
  unissuedPool: DecimalInput | null;
  warrantsOutstanding: DecimalInput | null;
  /** The place the class rounds an adjusted price to; null holds it to ten places. */
  conversionPricePlaces: number | null;
}

export interface AntiDilutionResult {
  /** The price the clause proposes (CP2); the price before when the clause does not apply. */
  priceAfter: Decimal | null;
  ratio: Decimal | null;
  /** True when the proposed price differs from the price before. */
  adjusted: boolean | null;
  /** The shares a weighted average counted before the issue (A); null when none was worked out. */
  countedBefore: Decimal | null;
  reason: AntiDilutionReason | null;
  missing: SecuritiesTerm[];
}

const COUNTS = [
  ['commonOutstanding', null],
  ['preferredAsConverted', 'antiDilutionCountsPreferred'],
  ['optionsOutstanding', 'antiDilutionCountsOptions'],
  ['unissuedPool', 'antiDilutionCountsPool'],
  ['warrantsOutstanding', 'antiDilutionCountsWarrants'],
] as const;

/** Rule 15.4: the conversion price a class's protection proposes after an issue. */
export function antiDilutionAdjustment(input: AntiDilutionInput): AntiDilutionResult {
  const before = divisor(input.conversionPrice, 'a conversion price');
  const numerator = amount(input.numerator, 'a conversion numerator');
  const issued = figure(input.issue.shares, 'the shares of an issue');
  const issuePrice = figure(input.issue.price, 'the price of an issue');
  const kind = code(input.antiDilution, ANTI_DILUTION_TYPES, 'anti_dilution');
  const kept = places(input.conversionPricePlaces, 10, 'the place of a conversion price');
  const counts = COUNTS.map(([name, flag]) => ({
    name,
    flag,
    count: amount(input[name], 'a share count'),
  }));

  const none = (
    reason: AntiDilutionReason,
    missing: ReadonlySet<SecuritiesTerm>,
  ): AntiDilutionResult => ({
    priceAfter: null,
    ratio: null,
    adjusted: null,
    countedBefore: null,
    reason,
    missing: listed(missing),
  });

  const missing = new Set<SecuritiesTerm>();
  if (before === null) missing.add('conversionPrice');
  if (numerator === null) missing.add('conversionNumerator');
  if (kind === null) missing.add('antiDilution');
  if (before === null || numerator === null || kind === null) return none('term_missing', missing);
  const proposed = (priceAfter: Decimal, countedBefore: Decimal | null): AntiDilutionResult => ({
    priceAfter,
    ratio: numerator.div(priceAfter),
    adjusted: !priceAfter.eq(before),
    countedBefore,
    reason: null,
    missing: [],
  });
  if (kind === 'anti_dilution.none' || issued.isZero() || issuePrice.gte(before)) {
    return proposed(before, null);
  }
  let counted: Decimal | null = null;
  let after = issuePrice;
  if (kind === 'anti_dilution.weighted_average') {
    let total = ZERO;
    for (const { name, flag, count } of counts) {
      // Common outstanding has no flag: every weighted average counts it.
      if (flag !== null && input[flag] === null) missing.add(flag);
      else if (flag !== null && input[flag] === false) continue;
      else if (count === null) missing.add(name);
      else total = total.plus(count);
    }
    if (missing.size > 0) return none('term_missing', missing);
    counted = total;
    // CP1 x (A + B) / (A + C) with B = C x issue price / CP1: one exact quotient, rounded once.
    const exact = wide(before)
      .times(total)
      .plus(wide(issued).times(issuePrice))
      .div(wide(total).plus(issued));
    after = D(exact.toDecimalPlaces(kept ?? 10, Decimal.ROUND_HALF_UP).toFixed());
  }
  // A price of nothing divides nothing: shares issued for nothing are not an issue this rule prices.
  if (after.isZero()) return none('instrument_not_modeled', missing);
  return proposed(after, counted);
}

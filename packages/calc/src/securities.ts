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
  CapitalEventKind,
  Compounding,
  ConversionReason,
  CostReason,
  DayCount,
  LackingRecord,
  OwnershipReason,
  PikShareReason,
  PreferenceReason,
  SecuritiesFindingCode,
  SecuritiesTerm,
  SharesReason,
  ValueToCostReason,
} from './terms.js';
import {
  ACCRUED_ON_CONVERSION,
  ANTI_DILUTION_TYPES,
  CAPITAL_EVENT_KINDS,
  CAPITAL_EVENT_ORDER,
  COMPOUNDING_CODES,
  CONVERSION_NUMERATORS,
  COUNT_CHANGING_EVENT_KINDS,
  DAY_COUNTS,
  DIVIDEND_FORMS,
  FRACTIONAL_RULES,
  HELD_VIA,
  LACKING_RECORDS,
  MOVEMENT_KINDS,
  PREFERENCE_BASES,
  RESIDUAL_SECURITY_TYPE,
  SECURITIES_TERMS,
  SECURITY_TYPES,
  SHARE_COUNT_PLACES,
} from './terms.js';

/*
 * Securities held in a company (docs/08 section 15, decision 0035): what a class of shares has
 * accrued and what it is owed first in a sale (15.1), a dividend paid in shares (15.2), the
 * conversion ratio (15.3), the price an anti-dilution clause proposes (15.4), the shares
 * outstanding and ours on a date (15.5), ownership (15.6) and cost per share (15.10). Nothing here
 * is a mark, and nothing is assumed: a term the record does not hold gives no figure, and the
 * answer names the term. Figures are answered at full precision, because the waterfall reads them
 * (15.7); `figuresAsTheyTravel` holds an answer to the ten places it travels with. A share count
 * is rounded only by a class's fractional rule, cash in lieu to the cent, and an adjusted price to
 * the place its class states; a count is set against zero, another count or a tolerance at the
 * eight places a count is recorded with.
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
const SPLIT = 'capital_event_kind.split';
const CONVERSION = 'capital_event_kind.conversion';
const GRANT = 'capital_event_kind.option_grant';
const EXERCISE = 'capital_event_kind.option_exercise';
const EXPIRY = 'capital_event_kind.option_expiry';
const FORFEITURE = 'capital_event_kind.option_forfeiture';
const POOL_CHANGE = 'capital_event_kind.pool_change';

const PREFERRED = 'security_type.preferred';
const LOAN_NOTE = 'security_type.shareholder_loan_note';
const OTHER = 'security_type.other';
/** The kinds counted one a unit when fully diluted: each is over the class its terms name. */
const UNITS_OVER_A_CLASS: readonly string[] = [
  'security_type.warrant',
  'security_type.option',
  'security_type.profits_interest',
];
const PURCHASE = 'movement_kind.purchase';
const VEHICLE = 'held_via.vehicle';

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
  /** The factors of a split: split_from shares become split_to. Both or neither. */
  splitFrom?: DecimalInput | null;
  splitTo?: DecimalInput | null;
  /** The unissued pool after an expiry, a forfeiture or a pool change, from the company's notice. */
  poolAfter?: DecimalInput | null;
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

/** The factors of a split, from and to; both or neither. */
function factorsOf(event: SecurityEvent): [Decimal, Decimal] | null {
  const from = divisor(event.splitFrom, 'a split factor');
  const to = divisor(event.splitTo, 'a split factor');
  if (from === null || to === null) {
    if (from !== null || to !== null) refuse('a split records both its factors or neither');
    return null;
  }
  return [from, to];
}

/** The events dated on or before a date, in the one order every rule reads them (rule 15.5). */
function read<E extends SecurityEvent>(events: readonly E[], asOf: IsoDate): E[] {
  for (const event of events) {
    parseIso(event.eventDate);
    code(event.eventKind, CAPITAL_EVENT_KINDS, 'capital_event_kind');
    amount(event.dividendPerShare, 'a dividend per share');
    divisor(event.newConversionPrice, 'a conversion price');
    amount(event.poolAfter, 'an unissued pool');
    factorsOf(event);
  }
  // Within a date the documents' sequence orders the events, those without one last; then the
  // kind, as rule 15.5 lists them; the record's key settles what is left.
  const rank = (event: E): number => event.sequence ?? Number.POSITIVE_INFINITY;
  const kind = (event: E): number =>
    CAPITAL_EVENT_ORDER.indexOf(event.eventKind as CapitalEventKind);
  const before = (a: E, b: E): boolean =>
    a.eventDate !== b.eventDate
      ? a.eventDate < b.eventDate
      : rank(a) !== rank(b)
        ? rank(a) < rank(b)
        : kind(a) !== kind(b)
          ? kind(a) < kind(b)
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

// ---- 15.5 Shares outstanding and holdings on a date ----

/** A record that lacks terms a rule needs: a table by its date, an event by its key, a class by its id. */
export interface RecordLacking {
  record: LackingRecord;
  key: string;
  terms: SecuritiesTerm[];
}

/** Something a record states that cannot be right; the answer is still given beside it. */
export interface SecuritiesFinding {
  code: SecuritiesFindingCode;
  classId: string | null;
  /** The event a finding is about, for a split staged without its companions. */
  eventKey: string | null;
  /** The count that is wrong, when the finding is about one. */
  shares: Decimal | null;
}

/** One class's line in a capitalization table. */
export interface CapitalTableLine {
  classId: string;
  outstanding: DecimalInput;
}

/** A Current capitalization table: its counts by class and its unissued pool, when it records one. */
export interface CapitalTable {
  asOfDate: IsoDate;
  /** False for a table that lists only the classes somebody knows. */
  isComplete: boolean;
  reservedUnissuedOptions: DecimalInput | null;
  lines: readonly CapitalTableLine[];
}

/** A Current capital event of a company's stack, with the fields the roll reads. */
export interface CapitalEvent extends SecurityEvent {
  /** The class the event changes; only a pool change names none. */
  classId: string | null;
  /** The class received in a conversion or an exercise. */
  counterClassId?: string | null;
  /** The signed change the event records to its class's count. */
  shares?: DecimalInput | null;
  /** The signed change to the class received. */
  counterShares?: DecimalInput | null;
}

/** What records lack, kept in one order: the table, then events, then classes, each by its key. */
class Lacks {
  private readonly found = new Map<
    string,
    { record: LackingRecord; key: string; terms: Set<SecuritiesTerm> }
  >();

  add(record: LackingRecord, key: string, ...terms: SecuritiesTerm[]): void {
    const id = `${record}\u0000${key}`;
    const row = this.found.get(id) ?? { record, key, terms: new Set<SecuritiesTerm>() };
    for (const term of terms) row.terms.add(term);
    this.found.set(id, row);
  }

  merge(rows: readonly RecordLacking[]): void {
    for (const row of rows) this.add(row.record, row.key, ...row.terms);
  }

  get any(): boolean {
    return this.found.size > 0;
  }

  list(): RecordLacking[] {
    const order = (record: LackingRecord): number => LACKING_RECORDS.indexOf(record);
    return [...this.found.values()]
      .sort((a, b) =>
        a.record !== b.record ? order(a.record) - order(b.record) : byText(a.key, b.key),
      )
      .map(({ record, key, terms }) => ({ record, key, terms: listed(terms) }));
  }
}

/** Text in the order of its code units, which is the order both implementations sort ids in. */
const byText = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/** A change the record states with its sign; nothing stays nothing. */
function signed(raw: DecimalInput | null | undefined): Decimal | null {
  return raw === null || raw === undefined ? null : D(raw);
}

/** A count at the eight places it is recorded with, to be set against zero or another count. */
const counted = (count: Decimal): Decimal =>
  count.toDecimalPlaces(SHARE_COUNT_PLACES, Decimal.ROUND_HALF_UP);

const finding = (
  found: SecuritiesFindingCode,
  classId: string | null,
  shares: Decimal | null,
  eventKey: string | null = null,
): SecuritiesFinding => ({ code: found, classId, eventKey, shares });

/** The events of a company's stack on or before a date, in the order of rule 15.5. */
function capitalEvents<E extends CapitalEvent>(events: readonly E[], asOf: IsoDate): E[] {
  for (const event of events) {
    if (event.classId === null && event.eventKind !== POOL_CHANGE) {
      refuse('an event names its class unless it is a pool change');
    }
  }
  return read(events, asOf);
}

interface Table {
  asOfDate: IsoDate;
  isComplete: boolean;
  pool: Decimal | null;
  counts: Map<string, Decimal>;
}

function tableOf(raw: CapitalTable): Table {
  parseIso(raw.asOfDate);
  const counts = new Map<string, Decimal>();
  for (const line of raw.lines) {
    if (counts.has(line.classId)) refuse('a table lists a class once, with its count');
    counts.set(line.classId, figure(line.outstanding, 'shares outstanding'));
  }
  const pool = amount(raw.reservedUnissuedOptions, 'an unissued pool');
  return { asOfDate: raw.asOfDate, isComplete: raw.isComplete, pool, counts };
}

/** The Current tables of a position, earliest first; one table a date. */
function tablesOf(raw: readonly CapitalTable[]): Table[] {
  const tables = raw.map(tableOf).sort((a, b) => byText(a.asOfDate, b.asOfDate));
  if (new Set(tables.map((table) => table.asOfDate)).size !== tables.length) {
    refuse('two tables are dated one day');
  }
  return tables;
}

export interface SharesOutstandingInput {
  asOf: IsoDate;
  /** Every Current table of the position; the latest on or before the date is the one rolled. */
  tables: readonly CapitalTable[];
  /** Every Current event of the company's stack; those dated after the date are not read. */
  events: readonly CapitalEvent[];
}

export interface SharesOutstandingResult {
  /** The date of the table that was rolled. */
  tableDate: IsoDate | null;
  /** False when that table is partial: a count is then given only for the classes it lists. */
  complete: boolean | null;
  classes: { classId: string; outstanding: Decimal }[];
  /** The unissued pool on the date; null when the record does not say. */
  pool: Decimal | null;
  reason: SharesReason | null;
  /** The events the roll could not read, with the terms each lacks. */
  missing: RecordLacking[];
  /** Why the pool is not known: the table or the notice that does not state it. */
  poolMissing: RecordLacking[];
  findings: SecuritiesFinding[];
}

/** A table rolled forward by the events after its date (the events are already up to a date). */
function rolled(table: Table, events: readonly CapitalEvent[]): SharesOutstandingResult {
  const counts = new Map(table.counts);
  const complete = table.isComplete;
  let pool = table.pool;
  let poolLacks = new Lacks();
  if (pool === null) poolLacks.add('table', table.asOfDate, 'reservedUnissuedOptions');
  const lacks = new Lacks();
  // A partial table gives a count only for the classes it lists.
  const known = (classId: string): boolean => complete || counts.has(classId);
  const change = (classId: string, by: Decimal): void => {
    if (known(classId)) counts.set(classId, (counts.get(classId) ?? ZERO).plus(by));
  };
  const changesCount: readonly string[] = COUNT_CHANGING_EVENT_KINDS;

  for (const event of events) {
    if (event.eventDate <= table.asOfDate) continue;
    const { eventKind: kind, key } = event;
    // Every kind but a pool change names its class (the events were read as a stack's).
    const classId = event.classId ?? '';
    if (kind === SPLIT) {
      const factors = factorsOf(event);
      if (factors === null) lacks.add('event', key, 'splitFrom', 'splitTo');
      else if (known(classId)) {
        // One exact product divided once, so a split and its inverse give the count back.
        const count = wide(counts.get(classId) ?? ZERO);
        counts.set(classId, count.times(factors[1]).div(factors[0]));
      }
    } else if (changesCount.includes(kind)) {
      const shares = signed(event.shares);
      if (shares === null) lacks.add('event', key, 'shares');
      else change(classId, shares);
      const counter = event.counterClassId ?? null;
      if (kind === CONVERSION && counter === null) lacks.add('event', key, 'counterClassId');
      if ((kind === CONVERSION || kind === EXERCISE) && counter !== null) {
        const received = signed(event.counterShares);
        if (received === null) lacks.add('event', key, 'counterShares');
        else change(counter, received);
      }
      if (kind === GRANT && pool !== null && shares !== null) pool = pool.minus(shares);
    }
    if (kind === EXPIRY || kind === FORFEITURE || kind === POOL_CHANGE) {
      // The pool is a level the company's notice states: unknown until one states it.
      pool = amount(event.poolAfter, 'an unissued pool');
      poolLacks = new Lacks();
      if (pool === null) poolLacks.add('event', key, 'poolAfter');
    }
  }

  const answer = { tableDate: table.asOfDate, complete };
  if (lacks.any) {
    return {
      ...answer,
      classes: [],
      pool: null,
      reason: 'term_missing',
      missing: lacks.list(),
      poolMissing: [],
      findings: [],
    };
  }
  const classes = [...counts.entries()]
    .sort(([a], [b]) => byText(a, b))
    .map(([classId, outstanding]) => ({ classId, outstanding }));
  const findings = classes
    .filter((row) => counted(row.outstanding).lt(ZERO))
    .map((row) => finding('class_below_zero', row.classId, row.outstanding));
  if (pool !== null && counted(pool).lt(ZERO)) {
    findings.push(finding('pool_below_zero', null, pool));
  }
  return {
    ...answer,
    classes,
    pool,
    reason: null,
    missing: [],
    poolMissing: poolLacks.list(),
    findings,
  };
}

/** Rule 15.5: the latest table on or before a date, rolled forward by the events after it. */
export function sharesOutstanding(input: SharesOutstandingInput): SharesOutstandingResult {
  const { asOf } = input;
  parseIso(asOf);
  const tables = tablesOf(input.tables).filter((table) => table.asOfDate <= asOf);
  const events = capitalEvents(input.events, asOf);
  const latest = tables.at(-1);
  if (latest === undefined) {
    return {
      tableDate: null,
      complete: null,
      classes: [],
      pool: null,
      reason: 'stack_incomplete',
      missing: [],
      poolMissing: [],
      findings: [],
    };
  }
  return rolled(latest, events);
}

export interface TieOutInput {
  /** The table being staged. */
  staged: CapitalTable;
  /** The most two counts may differ by and still tie (`securities.rollForward.toleranceShares`). */
  toleranceShares: DecimalInput;
  /** Every Current table of the position; the latest dated before the staged one is rolled. */
  tables: readonly CapitalTable[];
  events: readonly CapitalEvent[];
}

/** A count the staged table states against the count the record rolls to. */
export interface CountDifference {
  rolled: Decimal;
  stated: Decimal;
  /** Stated less rolled, at the eight places a count is recorded with. */
  difference: Decimal;
}

export interface TieOutResult {
  /** The date of the table that was rolled. */
  previousDate: IsoDate | null;
  ties: boolean | null;
  /** Every class that differs, by class. */
  differences: (CountDifference & { classId: string })[];
  poolDifference: CountDifference | null;
  /** The classes one of the two tables is partial about, which are not compared. */
  notCompared: string[];
  /** False when either pool is not known. */
  poolCompared: boolean;
  reason: SharesReason | null;
  missing: RecordLacking[];
}

/** Rule 15.5's tie-out: a staged table against the table before it, rolled to its date. */
export function tableTieOut(input: TieOutInput): TieOutResult {
  const staged = tableOf(input.staged);
  const tolerance = figure(input.toleranceShares, 'a tolerance');
  const earlier = tablesOf(input.tables).filter((table) => table.asOfDate < staged.asOfDate);
  const events = capitalEvents(input.events, staged.asOfDate);
  const none: TieOutResult = {
    previousDate: null,
    ties: null,
    differences: [],
    poolDifference: null,
    notCompared: [],
    poolCompared: false,
    reason: 'stack_incomplete',
    missing: [],
  };
  const previous = earlier.at(-1);
  if (previous === undefined) return none;
  const roll = rolled(previous, events);
  if (roll.reason !== null) {
    return { ...none, previousDate: previous.asOfDate, reason: roll.reason, missing: roll.missing };
  }
  const before = new Map(roll.classes.map((row) => [row.classId, row.outstanding]));
  const against = (rolledCount: Decimal, stated: Decimal): CountDifference | null => {
    const difference = counted(stated.minus(rolledCount));
    return difference.abs().gt(tolerance) ? { rolled: rolledCount, stated, difference } : null;
  };
  const differences: TieOutResult['differences'] = [];
  const notCompared: string[] = [];
  for (const classId of [...new Set([...before.keys(), ...staged.counts.keys()])].sort(byText)) {
    const was = before.get(classId) ?? (previous.isComplete ? ZERO : null);
    const now = staged.counts.get(classId) ?? (staged.isComplete ? ZERO : null);
    if (was === null || now === null) {
      notCompared.push(classId);
      continue;
    }
    const differs = against(was, now);
    if (differs !== null) differences.push({ classId, ...differs });
  }
  const poolCompared = roll.pool !== null && staged.pool !== null;
  const poolDifference =
    roll.pool !== null && staged.pool !== null ? against(roll.pool, staged.pool) : null;
  return {
    previousDate: previous.asOfDate,
    ties: differences.length === 0 && poolDifference === null,
    differences,
    poolDifference,
    notCompared,
    poolCompared,
    reason: null,
    missing: [],
  };
}

/** One of our Current movements of a class: signed shares and signed cost. */
export interface HoldingMovement {
  key: string;
  classId: string;
  movementDate: IsoDate;
  movementKind: string;
  heldVia: string;
  shares: DecimalInput;
  cost: DecimalInput;
}

/** Our share of the vehicle we hold through, as of a date. */
export interface VehicleInterest {
  asOfDate: IsoDate;
  shareOfVehicle: DecimalInput;
}

/** Our movements of one class to a date: held directly, and by the vehicle we hold through. */
interface Held {
  direct: Decimal;
  directCost: Decimal;
  vehicle: Decimal;
  vehicleCost: Decimal;
  throughVehicle: boolean;
}

const NOTHING_HELD: Held = {
  direct: ZERO,
  directCost: ZERO,
  vehicle: ZERO,
  vehicleCost: ZERO,
  throughVehicle: false,
};

/** Our Current movements on or before a date, by date and then record key. */
function movementsTo(movements: readonly HoldingMovement[], asOf: IsoDate): HoldingMovement[] {
  for (const movement of movements) {
    parseIso(movement.movementDate);
    code(movement.movementKind, MOVEMENT_KINDS, 'movement_kind');
    code(movement.heldVia, HELD_VIA, 'held_via');
    if (D(movement.shares).isZero()) refuse('a movement states its shares, which are not zero');
    D(movement.cost);
  }
  return movements
    .filter((movement) => movement.movementDate <= asOf)
    .sort((a, b) =>
      a.movementDate !== b.movementDate
        ? byText(a.movementDate, b.movementDate)
        : byText(a.key, b.key),
    );
}

function tally(movements: readonly HoldingMovement[]): Map<string, Held> {
  const held = new Map<string, Held>();
  for (const movement of movements) {
    const mine = held.get(movement.classId) ?? NOTHING_HELD;
    const shares = D(movement.shares);
    const cost = D(movement.cost);
    held.set(
      movement.classId,
      movement.heldVia === VEHICLE
        ? {
            ...mine,
            vehicle: mine.vehicle.plus(shares),
            vehicleCost: mine.vehicleCost.plus(cost),
            throughVehicle: true,
          }
        : { ...mine, direct: mine.direct.plus(shares), directCost: mine.directCost.plus(cost) },
    );
  }
  return held;
}

/** The latest Current share of the vehicle on or before a date, with its date. */
function shareOfVehicle(
  interests: readonly VehicleInterest[],
  asOf: IsoDate,
): { share: Decimal; asOfDate: IsoDate } | null {
  for (const interest of interests) parseIso(interest.asOfDate);
  if (new Set(interests.map((interest) => interest.asOfDate)).size !== interests.length) {
    refuse('two shares of the vehicle are dated one day');
  }
  for (const interest of interests) {
    const share = figure(interest.shareOfVehicle, 'a share of the vehicle');
    if (share.isZero() || share.gt(ONE)) refuse('a share of the vehicle is above 0 and at most 1');
  }
  const latest = interests
    .filter((interest) => interest.asOfDate <= asOf)
    .sort((a, b) => byText(a.asOfDate, b.asOfDate))
    .at(-1);
  return latest === undefined
    ? null
    : { share: D(latest.shareOfVehicle), asOfDate: latest.asOfDate };
}

export interface HoldingsInput {
  asOf: IsoDate;
  movements: readonly HoldingMovement[];
  vehicleInterests: readonly VehicleInterest[];
}

export interface ClassHolding {
  classId: string;
  /** The shares we hold ourselves. */
  direct: Decimal;
  /** The shares the vehicle holds. */
  viaVehicle: Decimal;
  /** Our part of the vehicle's shares; null with no share of the vehicle on or before the date. */
  lookThrough: Decimal | null;
  held: Decimal | null;
}

export interface HoldingsResult {
  classes: ClassHolding[];
  shareOfVehicle: Decimal | null;
  shareDate: IsoDate | null;
  reason: 'no_vehicle_share' | null;
}

/** Rule 15.5: our shares by class on a date, held directly and by look-through. */
export function holdingsOnDate(input: HoldingsInput): HoldingsResult {
  const { asOf } = input;
  parseIso(asOf);
  const held = tally(movementsTo(input.movements, asOf));
  const share = shareOfVehicle(input.vehicleInterests, asOf);
  const classes = [...held.entries()]
    .sort(([a], [b]) => byText(a, b))
    .map(([classId, mine]): ClassHolding => {
      const lookThrough = !mine.throughVehicle
        ? ZERO
        : share === null
          ? null
          : mine.vehicle.times(share.share);
      return {
        classId,
        direct: mine.direct,
        viaVehicle: mine.vehicle,
        lookThrough,
        held: lookThrough === null ? null : mine.direct.plus(lookThrough),
      };
    });
  return {
    classes,
    shareOfVehicle: share?.share ?? null,
    shareDate: share?.asOfDate ?? null,
    reason: classes.some((row) => row.held === null) ? 'no_vehicle_share' : null,
  };
}

/** A holding below zero, and one above what its class has outstanding (rule 15.5). */
export function holdingFindings(
  holdings: HoldingsResult,
  outstanding: SharesOutstandingResult | null,
): SecuritiesFinding[] {
  const findings: SecuritiesFinding[] = [];
  const counts =
    outstanding?.reason === null
      ? new Map(outstanding.classes.map((row) => [row.classId, row.outstanding]))
      : null;
  const complete = outstanding?.complete === true;
  for (const row of holdings.classes) {
    for (const shares of [row.direct, row.viaVehicle]) {
      if (counted(shares).lt(ZERO)) {
        findings.push(finding('holding_below_zero', row.classId, shares));
      }
    }
    if (counts === null) continue;
    const count = counts.get(row.classId) ?? (complete ? ZERO : null);
    // Ours and the vehicle's are each a holder's count on the register.
    const registered = row.direct.plus(row.viaVehicle);
    if (count !== null && counted(registered.minus(count)).gt(ZERO)) {
      findings.push(finding('holding_above_outstanding', row.classId, registered));
    }
  }
  return findings;
}

/** A split of a class: its date, and the factors a share count is multiplied and divided by. */
interface Split {
  day: IsoDate;
  from: Decimal;
  to: Decimal;
}

/** The splits of a class on or before a date, and those that state no factors. */
function splitsOf(
  events: readonly SecurityEvent[],
  asOf: IsoDate,
): { splits: Split[]; lacking: SecurityEvent[] } {
  const splits: Split[] = [];
  const lacking: SecurityEvent[] = [];
  for (const event of read(events, asOf)) {
    if (event.eventKind !== SPLIT) continue;
    const factors = factorsOf(event);
    if (factors === null) lacking.push(event);
    else splits.push({ day: event.eventDate, from: factors[0], to: factors[1] });
  }
  return { splits, lacking };
}

/**
 * Every split dated after a day, as one pair of factors: a share count dated that day is
 * multiplied by `to` over `from`, and a per-share amount by `from` over `to`.
 */
function since(splits: readonly Split[], dated: IsoDate): { from: Decimal; to: Decimal } {
  let from = wide(ONE);
  let to = wide(ONE);
  for (const split of splits) {
    if (dated < split.day) {
      from = from.times(split.from);
      to = to.times(split.to);
    }
  }
  return { from, to };
}

const OWN_PER_SHARE = [
  'originalIssuePrice',
  'preferenceStatedAmount',
  'pikIssuePrice',
  'exercisePrice',
  'participationThreshold',
] as const;

/** The per-share terms of a class version that a split restates; a version may hold any of them. */
export interface RestatableTerms {
  effectiveFrom: IsoDate;
  originalIssuePrice?: DecimalInput | null;
  preferenceStatedAmount?: DecimalInput | null;
  pikIssuePrice?: DecimalInput | null;
  exercisePrice?: DecimalInput | null;
  participationThreshold?: DecimalInput | null;
  conversionRatioStated?: DecimalInput | null;
  conversionPrice?: DecimalInput | null;
  saleConversionPrice?: DecimalInput | null;
}

export interface RestatedInput<V extends RestatableTerms, E extends SecurityEvent> {
  asOf: IsoDate;
  /** Every Current version of the class. */
  versions: readonly V[];
  /** The class's own Current events. */
  events: readonly E[];
  /** The Current events of the class it converts into; none when it converts into nothing. */
  underlyingEvents: readonly SecurityEvent[];
}

export interface RestatedResult<V, E> {
  /** The versions with every per-share figure in the shares of the date; null when a split states no factors. */
  versions: V[] | null;
  events: E[] | null;
  missing: RecordLacking[];
}

/**
 * Rule 15.5: the per-share terms and event figures of a class, restated for the splits on or
 * before a date. A class's own splits restate its per-share amounts and its stated ratio; the
 * splits of the class it converts into restate its conversion prices and its stated ratio. Only a
 * figure dated before a split is restated: a version by its effective date, an event by its own.
 */
export function restatedForSplits<V extends RestatableTerms, E extends SecurityEvent>(
  input: RestatedInput<V, E>,
): RestatedResult<V, E> {
  const { asOf } = input;
  parseIso(asOf);
  const own = splitsOf(input.events, asOf);
  const under = splitsOf(input.underlyingEvents, asOf);
  if (own.lacking.length > 0 || under.lacking.length > 0) {
    const lacks = new Lacks();
    for (const event of [...own.lacking, ...under.lacking]) {
      lacks.add('event', event.key, 'splitFrom', 'splitTo');
    }
    return { versions: null, events: null, missing: lacks.list() };
  }
  // A restated figure is one exact product divided once.
  const scaled = (
    raw: DecimalInput | null | undefined,
    what: string,
    times: Decimal,
    over: Decimal,
    divides = false,
  ): Decimal | null => {
    const value = (divides ? divisor : amount)(raw, what);
    return value === null ? null : wide(value).times(times).div(over);
  };
  const versions = input.versions.map((raw): V => {
    parseIso(raw.effectiveFrom);
    const mine = since(own.splits, raw.effectiveFrom);
    const theirs = since(under.splits, raw.effectiveFrom);
    const restated: RestatableTerms = { effectiveFrom: raw.effectiveFrom };
    for (const key of OWN_PER_SHARE) {
      if (key in raw) restated[key] = scaled(raw[key], 'a per-share amount', mine.from, mine.to);
    }
    if ('conversionRatioStated' in raw) {
      restated.conversionRatioStated = scaled(
        raw.conversionRatioStated,
        'a stated conversion ratio',
        mine.from.times(theirs.to),
        mine.to.times(theirs.from),
        true,
      );
    }
    for (const key of ['conversionPrice', 'saleConversionPrice'] as const) {
      if (key in raw) {
        restated[key] = scaled(raw[key], 'a conversion price', theirs.from, theirs.to, true);
      }
    }
    return { ...raw, ...restated };
  });
  const events = input.events.map((raw): E => {
    const mine = since(own.splits, raw.eventDate);
    const theirs = since(under.splits, raw.eventDate);
    const restated: Partial<SecurityEvent> = {};
    if ('dividendPerShare' in raw) {
      restated.dividendPerShare = scaled(
        raw.dividendPerShare,
        'a dividend per share',
        mine.from,
        mine.to,
      );
    }
    if ('newConversionPrice' in raw) {
      restated.newConversionPrice = scaled(
        raw.newConversionPrice,
        'a conversion price',
        theirs.from,
        theirs.to,
        true,
      );
    }
    return { ...raw, ...restated };
  });
  return { versions, events, missing: [] };
}

/** A class of a company's stack as the record holds it: its type and every Current version. */
export interface SecurityClassRecord<V extends { effectiveFrom: IsoDate }> {
  id: string;
  securityType: string;
  versions: readonly V[];
}

/** The classes of a stack by id; each of a type of its domain, once. */
function classesOf<C extends SecurityClassRecord<{ effectiveFrom: IsoDate }>>(
  raw: readonly C[],
): Map<string, C> {
  const classes = new Map<string, C>();
  for (const cls of raw) {
    code(cls.securityType, SECURITY_TYPES, 'security_type');
    if (classes.has(cls.id)) refuse('a class is on record once');
    classes.set(cls.id, cls);
  }
  return classes;
}

export interface SplitFindingsInput {
  classes: readonly SecurityClassRecord<{
    effectiveFrom: IsoDate;
    underlyingClassId: string | null;
  }>[];
  events: readonly CapitalEvent[];
}

/**
 * Rule 15.5: a split of a class without the same split (date and factor) of an option, a warrant
 * or a profits interest class over it. The class a version names on the split's date is the one
 * it is over.
 */
export function splitFindings(input: SplitFindingsInput): SecuritiesFinding[] {
  const classes = classesOf(input.classes);
  const splits = capitalEvents(input.events, '9999-12-31').filter(
    (event) => event.eventKind === SPLIT,
  );
  const ids = [...classes.keys()].sort(byText);
  const findings: SecuritiesFinding[] = [];
  for (const split of splits) {
    const factors = factorsOf(split);
    if (factors === null) continue;
    for (const classId of ids) {
      const cls = classes.get(classId);
      if (cls === undefined || !UNITS_OVER_A_CLASS.includes(cls.securityType)) continue;
      const current = inEffect(cls.versions, split.eventDate).at(-1);
      if (current?.underlyingClassId !== split.classId) continue;
      const matched = splits.some((other) => {
        if (other.classId !== classId || other.eventDate !== split.eventDate) return false;
        const theirs = factorsOf(other);
        // The same factor: to over from, compared as exact products.
        return theirs?.[1].times(factors[0]).eq(factors[1].times(theirs[0])) === true;
      });
      if (!matched) findings.push(finding('split_without_companion', classId, null, split.key));
    }
  }
  return findings;
}

// ---- 15.6 Fully diluted shares and ownership ----

/** The terms rule 15.6 reads from a version of a class. */
export interface OwnershipTerms extends ConversionTerms {
  /** Whether the holder may convert; null when not recorded. */
  convertible: boolean | null;
  /** The class received on conversion, or the class an option, a warrant or a profits interest is over. */
  underlyingClassId: string | null;
  /** What a note or a SAFE converts at in a sale, a price per common share. */
  saleConversionPrice: DecimalInput | null;
}

export interface OwnershipInput extends SharesOutstandingInput, HoldingsInput {
  classes: readonly SecurityClassRecord<OwnershipTerms>[];
}

export interface OwnershipClassRow {
  classId: string;
  securityType: string;
  outstanding: Decimal;
  /** Common shares per unit of a class that converts; null for every other class. */
  ratio: Decimal | null;
  asConverted: Decimal | null;
  fullyDiluted: Decimal | null;
  /** Our units of the class, look-through included; null with no share of the vehicle. */
  ours: Decimal | null;
}

/** One ownership measure: its total, our units in it and our fraction, or the first reason. */
export interface OwnershipMeasure {
  total: Decimal | null;
  ours: Decimal | null;
  ownership: Decimal | null;
  reason: OwnershipReason | null;
}

export interface OwnershipResult {
  tableDate: IsoDate | null;
  classes: OwnershipClassRow[];
  pool: Decimal | null;
  asConverted: OwnershipMeasure;
  fullyDiluted: OwnershipMeasure;
  /** Every record that lacks a term either measure needs. */
  missing: RecordLacking[];
  /** The classes the rules do not model. */
  notModeled: string[];
  findings: SecuritiesFinding[];
}

/** Common shares per unit of a class, with what stops the count when nothing can be given. */
interface PerUnit {
  perUnit: Decimal | null;
  terms: readonly SecuritiesTerm[];
  events: readonly RecordLacking[];
  notModeled: boolean;
}

/**
 * Common shares per unit of a preferred class, a convertible note or a SAFE on a date: zero for a
 * class that does not convert, rule 15.3 for a preferred class that does, and for a note or a SAFE
 * its unit of face amount and what it has accrued over its sale conversion price (rule 15.7).
 */
function perUnitOf(
  cls: SecurityClassRecord<OwnershipTerms>,
  classes: ReadonlyMap<string, SecurityClassRecord<OwnershipTerms>>,
  eventsOf: (classId: string) => CapitalEvent[],
  asOf: IsoDate,
): PerUnit {
  const stopped = (terms: readonly SecuritiesTerm[], notModeled = false): PerUnit => ({
    perUnit: null,
    terms,
    events: [],
    notModeled,
  });
  const current = inEffect(cls.versions, asOf).at(-1);
  if (current === undefined) return stopped(['terms']);
  const target = current.underlyingClassId;
  const targetType = (target === null ? undefined : classes.get(target))?.securityType ?? null;
  if (current.convertible === null) return stopped(['convertible']);
  if (!current.convertible) return { perUnit: ZERO, terms: [], events: [], notModeled: false };
  const preferred = cls.securityType === PREFERRED;
  if (!preferred && current.saleConversionPrice === null) return stopped([], true);
  const restated = restatedForSplits({
    asOf,
    versions: cls.versions,
    events: eventsOf(cls.id),
    underlyingEvents: target === null ? [] : eventsOf(target),
  });
  if (restated.versions === null || restated.events === null) {
    return { perUnit: null, terms: [], events: restated.missing, notModeled: false };
  }
  if (preferred) {
    const answer = conversionRatio({
      asOf,
      versions: restated.versions,
      events: restated.events,
      targetSecurityType: targetType,
    });
    return {
      perUnit: answer.ratio,
      terms: answer.missing,
      events: [],
      notModeled: answer.reason === 'instrument_not_modeled',
    };
  }
  // A note or a SAFE is counted in units of face amount: its accrual grows from 1 a unit.
  const accrual = securityAccrual({
    asOf,
    versions: restated.versions.map((version) => ({ ...version, base: ONE })),
    events: restated.events,
  });
  const terms: SecuritiesTerm[] = [...accrual.missing];
  if (target === null) terms.push('underlyingClassId');
  if (terms.length > 0) return stopped(terms);
  const price = divisor(
    inEffect(restated.versions, asOf).at(-1)?.saleConversionPrice,
    'a sale conversion price',
  );
  if (accrual.accrued === null || price === null || targetType !== RESIDUAL_SECURITY_TYPE) {
    return stopped([], true);
  }
  return {
    perUnit: ONE.plus(accrual.accrued).div(price),
    terms: [],
    events: [],
    notModeled: false,
  };
}

/** Rule 15.6: the as-converted and fully diluted totals of a stack and our two fractions. */
export function ownershipOnDate(input: OwnershipInput): OwnershipResult {
  const { asOf } = input;
  const classes = classesOf(input.classes);
  const outstanding = sharesOutstanding(input);
  const holdings = holdingsOnDate(input);
  const onRecord = (...names: (string | null | undefined)[]): void => {
    for (const name of names) {
      if (name !== null && name !== undefined && !classes.has(name)) {
        refuse('a record names a class that is not on record');
      }
    }
  };
  for (const table of input.tables) onRecord(...table.lines.map((line) => line.classId));
  for (const event of input.events) onRecord(event.classId, event.counterClassId);
  onRecord(...input.movements.map((movement) => movement.classId));
  for (const cls of classes.values()) {
    onRecord(...cls.versions.map((version) => version.underlyingClassId));
  }
  const held = new Map(holdings.classes.map((row) => [row.classId, row.held]));
  const eventsOf = (classId: string): CapitalEvent[] =>
    input.events.filter((event) => event.classId === classId);

  // What the as-converted measure lacks, and what the fully diluted one lacks beyond it.
  const lacks = new Lacks();
  const dilutedLacks = new Lacks();
  const notModeled = new Set<string>();
  const dilutedNotModeled = new Set<string>();
  lacks.merge(outstanding.missing);
  dilutedLacks.merge(outstanding.poolMissing);

  interface Row extends OwnershipClassRow {
    /** Common shares a unit counts as when converted, and what it adds when fully diluted. */
    converted: Decimal | null;
    beyond: Decimal | null;
  }
  const rows: Row[] = [];
  let common: Decimal = ZERO;
  // The classes with a count, in the roll's order: each is on record, or the input was refused.
  const counts = new Map(outstanding.classes.map((row) => [row.classId, row.outstanding]));
  for (const [classId, cls] of [...classes].sort(([a], [b]) => byText(a, b))) {
    const count = counts.get(classId);
    if (count === undefined) continue;
    const kind = cls.securityType;
    let converted: Decimal | null = ZERO;
    let beyond: Decimal | null = ZERO;
    let ratio: Decimal | null = null;
    if (counted(count).lte(ZERO) || kind === LOAN_NOTE) {
      // A class with no units outstanding is left out, and its terms are not needed.
    } else if (kind === RESIDUAL_SECURITY_TYPE) {
      converted = ONE;
      common = common.plus(count);
    } else if (kind === OTHER) {
      notModeled.add(classId);
      converted = null;
    } else if (UNITS_OVER_A_CLASS.includes(kind)) {
      beyond = null;
      const current = inEffect(cls.versions, asOf).at(-1);
      const target = current?.underlyingClassId ?? null;
      if (current === undefined) dilutedLacks.add('class', classId, 'terms');
      else if (target === null) dilutedLacks.add('class', classId, 'underlyingClassId');
      else if (classes.get(target)?.securityType !== RESIDUAL_SECURITY_TYPE) {
        dilutedNotModeled.add(classId);
      } else beyond = ONE;
    } else {
      const unit = perUnitOf(cls, classes, eventsOf, asOf);
      converted = unit.perUnit;
      if (unit.terms.length > 0) lacks.add('class', classId, ...unit.terms);
      lacks.merge(unit.events);
      if (unit.notModeled) notModeled.add(classId);
      ratio = converted === null || converted.isZero() ? null : converted;
    }
    rows.push({
      classId,
      securityType: kind,
      outstanding: count,
      ratio,
      asConverted: converted === null ? null : count.times(converted),
      fullyDiluted:
        converted === null || beyond === null ? null : count.times(converted.plus(beyond)),
      ours: held.has(classId) ? (held.get(classId) ?? null) : ZERO,
      converted,
      beyond,
    });
  }

  const { pool } = outstanding;
  if (pool !== null && counted(pool).lt(ZERO) && outstanding.tableDate !== null) {
    // A pool rolled below zero: the change that enlarged it is not on record.
    dilutedLacks.add('table', outstanding.tableDate, 'poolAfter');
  }
  const incomplete =
    outstanding.reason === 'stack_incomplete' ||
    outstanding.complete === false ||
    outstanding.findings.some((found) => found.code === 'class_below_zero');
  const first = (lacking: boolean, unmodeled: boolean): OwnershipReason | null =>
    incomplete
      ? 'stack_incomplete'
      : lacking
        ? 'term_missing'
        : unmodeled
          ? 'instrument_not_modeled'
          : common.isZero()
            ? 'no_residual_holder'
            : null;
  /** Our units of a class in a measure; a class that counts for nothing needs no holding. */
  const oursIn = (row: Row, perUnit: Decimal | null): Decimal | null =>
    perUnit === null || perUnit.isZero() ? ZERO : (row.ours?.times(perUnit) ?? null);
  const measure = (
    reason: OwnershipReason | null,
    units: readonly (Decimal | null)[],
    ours: readonly (Decimal | null)[],
  ): OwnershipMeasure => {
    if (reason !== null) return { total: null, ours: null, ownership: null, reason };
    // A class that could not be counted has already given the measure its reason.
    const total = units
      .filter((count): count is Decimal => count !== null)
      .reduce<Decimal>((sum, count) => sum.plus(count), ZERO);
    let mine: Decimal = ZERO;
    for (const count of ours) {
      if (count === null) return { total, ours: null, ownership: null, reason: 'no_vehicle_share' };
      mine = mine.plus(count);
    }
    return { total, ours: mine, ownership: mine.div(total), reason: null };
  };

  const asConverted = measure(
    first(lacks.any, notModeled.size > 0),
    rows.map((row) => row.asConverted),
    rows.map((row) => oursIn(row, row.converted)),
  );
  const fullyDiluted = measure(
    first(
      lacks.any || dilutedLacks.any || pool === null,
      notModeled.size > 0 || dilutedNotModeled.size > 0,
    ),
    [...rows.map((row) => row.fullyDiluted), pool],
    rows.flatMap((row) => [oursIn(row, row.converted), oursIn(row, row.beyond)]),
  );
  lacks.merge(dilutedLacks.list());
  return {
    tableDate: outstanding.tableDate,
    classes: rows.map(({ converted: _converted, beyond: _beyond, ...row }) => row),
    pool,
    asConverted,
    fullyDiluted,
    missing: lacks.list(),
    notModeled: [...notModeled, ...dilutedNotModeled].sort(byText),
    findings: [...outstanding.findings, ...holdingFindings(holdings, outstanding)],
  };
}

// ---- 15.10 Cost per share and value to cost ----

export interface CostInput<R extends string> {
  asOf: IsoDate;
  classId: string;
  /** Our Current movements; those of other classes are not read. */
  movements: readonly HoldingMovement[];
  /** The Current events of the company's stack; a split of the class restates a purchase before it. */
  events: readonly CapitalEvent[];
  vehicleInterests: readonly VehicleInterest[];
  /** The value of a share of the class at the mark (15.9), or the reason there is none. */
  valuePerShare: { value: DecimalInput; reason: null } | { value: null; reason: R };
}

/** One purchase of the class: what it cost a share, then and in the shares of the date. */
export interface PurchasePrice {
  key: string;
  movementDate: IsoDate;
  heldVia: string;
  shares: Decimal;
  cost: Decimal;
  pricePaid: Decimal;
  /** What the share count is multiplied by for the splits after the purchase; null when one states no factors. */
  splitFactor: Decimal | null;
  restatedShares: Decimal | null;
  restatedPrice: Decimal | null;
}

export interface CostResult<R extends string> {
  purchases: PurchasePrice[];
  /** Our shares of the class and their cost, look-through included. */
  held: Decimal | null;
  cost: Decimal | null;
  averageCost: Decimal | null;
  valueToCost: Decimal | null;
  reason: CostReason | null;
  valueToCostReason: ValueToCostReason | R | null;
  /** The splits that state no factors. */
  missing: RecordLacking[];
}

/**
 * Rule 15.10: what each purchase of a class cost a share, the average cost of a share held and
 * the value of a share at the mark over it.
 */
export function costPerShare<R extends string>(input: CostInput<R>): CostResult<R> {
  const { asOf, classId } = input;
  parseIso(asOf);
  const movements = movementsTo(input.movements, asOf).filter(
    (movement) => movement.classId === classId,
  );
  capitalEvents(input.events, asOf);
  const { splits, lacking } = splitsOf(
    input.events.filter((event) => event.classId === classId),
    asOf,
  );
  const share = shareOfVehicle(input.vehicleInterests, asOf);
  const { value: rawValue, reason: valueReason } = input.valuePerShare;
  const value = amount(rawValue, 'a value per share');
  // The type says one or the other; a caller that reads a record may still hold both or neither.
  if ((value === null) === (valueReason === null)) {
    refuse('a value per share, or the reason there is none');
  }

  const purchases = movements
    .filter((movement) => movement.movementKind === PURCHASE)
    .map((movement): PurchasePrice => {
      const shares = D(movement.shares);
      const cost = D(movement.cost);
      // Every split after the purchase, as one exact product divided once.
      const after = lacking.length > 0 ? null : since(splits, movement.movementDate);
      const restatedShares = after === null ? null : wide(shares).times(after.to).div(after.from);
      return {
        key: movement.key,
        movementDate: movement.movementDate,
        heldVia: movement.heldVia,
        shares,
        cost,
        pricePaid: cost.div(shares),
        splitFactor: after === null ? null : after.to.div(after.from),
        restatedShares,
        restatedPrice: restatedShares === null ? null : cost.div(restatedShares),
      };
    });
  const lacks = new Lacks();
  for (const event of lacking) lacks.add('event', event.key, 'splitFrom', 'splitTo');
  const none: CostResult<R> = {
    purchases,
    held: null,
    cost: null,
    averageCost: null,
    valueToCost: null,
    reason: null,
    valueToCostReason: null,
    missing: lacks.list(),
  };
  const mine = tally(movements).get(classId) ?? NOTHING_HELD;
  if (mine.throughVehicle && share === null) {
    return { ...none, reason: 'no_vehicle_share', valueToCostReason: 'no_vehicle_share' };
  }
  const part = share?.share ?? ZERO;
  const held = mine.direct.plus(mine.vehicle.times(part));
  const cost = mine.directCost.plus(mine.vehicleCost.times(part));
  if (counted(held).lte(ZERO)) {
    return { ...none, held, cost, reason: 'no_shares_held', valueToCostReason: 'no_shares_held' };
  }
  const averageCost = cost.div(held);
  const answer = { ...none, held, cost, averageCost };
  if (heldAsItTravels(averageCost).lte(ZERO)) return { ...answer, valueToCostReason: 'no_cost' };
  if (value === null) return { ...answer, valueToCostReason: valueReason };
  return { ...answer, valueToCost: value.div(averageCost) };
}

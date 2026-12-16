import type { Decimal, DecimalInput } from './decimal.js';
import { ONE, ZERO, narrow, wide } from './decimal.js';
import type { IsoDate } from './dates.js';
import type { RecordLacking, SecurityClassRecord } from './securities-record.js';
import {
  Lacks,
  amount,
  byText,
  classesOf,
  code,
  counted,
  divisor,
  inEffect,
  namedOnRecord,
  refuse,
  signed,
} from './securities-record.js';
import type {
  CapitalEvent,
  HoldingsInput,
  OwnershipTerms,
  PreferenceTerms,
  SecuritiesFinding,
  SharesOutstandingInput,
} from './securities.js';
import {
  commonSharesPerUnit,
  holdingFindings,
  holdingsOnDate,
  restatedForSplits,
  securityAccrual,
  securityPreference,
  sharesOutstanding,
} from './securities.js';
import type { Participation, SecuritiesTerm, WaterfallReason, WaterfallRole } from './terms.js';
import {
  CAP_BASES,
  PARTICIPATION_CODES,
  RESIDUAL_SECURITY_TYPE,
  WATERFALL_ROLES,
} from './terms.js';

/*
 * The waterfall at one company value (docs/08 rule 15.7, decision 0035): who converts, the price
 * per common share, and what each class and our holding are paid. `allocateWaterfall` works a
 * stack somebody has prepared, class by class; `waterfallStack` prepares one from a company's
 * record on a date; `waterfallOnDate` does both. Nothing here is a mark: a waterfall says what a
 * value would pay, never what the value is. An allocation is worked in the wide arithmetic, so a
 * rank paid in proportion and a price found on a segment are each one exact quotient, and every
 * figure answered is brought back to the 34 digits the library holds.
 */

const CLAIM = 'claim';
const RESIDUAL = 'residual';
const THRESHOLD = 'threshold';
const NO_PARTICIPATION = 'participation.none';
const FULL_PARTICIPATION = 'participation.full';
const CAPPED_PARTICIPATION = 'participation.capped';
const CAP_ON_TOTAL = 'cap_basis.total';

const PREFERRED = 'security_type.preferred';
const LOAN_NOTE = 'security_type.shareholder_loan_note';
const OTHER = 'security_type.other';
const PROFITS_INTEREST = 'security_type.profits_interest';
/** The kinds that take what the price per common share is above a threshold. */
const UNITS_OVER_A_CLASS: readonly string[] = [
  'security_type.warrant',
  'security_type.option',
  PROFITS_INTEREST,
];
const ISSUANCE = 'capital_event_kind.issuance';
const GRANT = 'capital_event_kind.option_grant';
const PAID = 'capital_event_kind.dividend_paid';
const PAID_ON_CONVERSION = 'accrued_on_conversion.paid';

const NOTHING = wide('0');
/**
 * How near its threshold a class is read as exactly at it, as a part of the company value. A ratio
 * the record gives as a quotient is held to 34 digits, so a value somebody chose to sit exactly on
 * a threshold lands a hair to one side of it; the tie rule reads it as the tie it is.
 */
const TIE = wide('1e-30');
/** The digits two thresholds are compared at when the candidates are put in order. */
const ORDER_DIGITS = 30;

const most = (a: Decimal, b: Decimal): Decimal => (a.gte(b) ? a : b);
const least = (a: Decimal, b: Decimal): Decimal => (a.lte(b) ? a : b);
const sum = (figures: readonly Decimal[]): Decimal =>
  figures.reduce((total, each) => total.plus(each), NOTHING);

/**
 * One class of a stack as the allocation reads it. A claim states its rank, its claim a unit, how
 * it participates and whether it converts; a class that converts or participates states its ratio,
 * a capped one its cap and what the cap is on, and a class that takes what is above a threshold
 * states the threshold. What a role does not read may be left null.
 */
export interface WaterfallClass<F = DecimalInput> {
  classId: string;
  /** The class's type in the record; an allocation carries it and does not read it. */
  securityType: string | null;
  /** `claim`, `residual` or `threshold`. */
  role: string;
  /** The units outstanding; a class with none is left out of the allocation. */
  units: F;
  /** Our units of the class, look-through included; null with no share of the vehicle. */
  ours: F | null;
  /** A claim's rank, 1 the most senior; classes of one rank are paid side by side. */
  rank: number | null;
  /** What a unit of a claim is owed before the residual is shared. */
  claim: F | null;
  participation: string | null;
  capBasis: string | null;
  /** The cap a unit, on everything it receives or on its participation alone. */
  cap: F | null;
  /** Common shares a unit converts into, or shares beside while it participates. */
  ratio: F | null;
  convertible: boolean;
  /** The claim a unit keeps when it converts: its accrued dividends, when they are paid. */
  kept: F | null;
  /** The price per common share above which a unit of a threshold class takes. */
  strike: F | null;
}

export interface WaterfallAllocationInput {
  /** The value available to the recorded instruments. */
  value: DecimalInput;
  classes: readonly WaterfallClass[];
}

/** What one class is paid at a company value. */
export interface WaterfallClassPayout {
  classId: string;
  securityType: string | null;
  role: WaterfallRole;
  units: Decimal;
  rank: number | null;
  claim: Decimal | null;
  ratio: Decimal | null;
  strike: Decimal | null;
  /** The price per common share above which the class converts; null for one that never does or always does. */
  convertsAbove: Decimal | null;
  /** The price at which a capped class stops sharing while it is not converted. */
  sharesUpTo: Decimal | null;
  converted: boolean;
  /** What the class is paid on its claim, and what it takes of the residual. */
  claimPaid: Decimal;
  shared: Decimal;
  payout: Decimal;
  perUnit: Decimal;
  ours: Decimal | null;
  ourPayout: Decimal | null;
}

export interface WaterfallAllocation {
  /** The price per common share; null when the stack gives no waterfall. */
  price: Decimal | null;
  /** What is left for the sharers once the claims are paid. */
  residual: Decimal | null;
  /** The classes converted, in the order they converted. */
  converted: string[];
  classes: WaterfallClassPayout[];
  ourPayout: Decimal | null;
  /** Why our total has no figure beside a waterfall that is there. */
  oursReason: 'no_vehicle_share' | null;
  reason: WaterfallReason | null;
}

interface Layer {
  classId: string;
  securityType: string | null;
  role: WaterfallRole;
  units: Decimal;
  ours: Decimal | null;
  /** A claim's rank; a class that is no claim has none and is given zero. */
  rank: number;
  claim: Decimal;
  participation: Participation;
  /** What a capped class may take beyond its claim; nothing for a class with no cap. */
  headroom: Decimal | null;
  ratio: Decimal | null;
  convertible: boolean;
  kept: Decimal;
  strike: Decimal;
}

/** Converted at every value: what the class keeps when converted is more than its whole claim. */
const alwaysConverted = (layer: Layer): boolean => layer.convertible && layer.kept.gt(layer.claim);

/**
 * The price above which a class converts; nothing for a class that never converts (it does not
 * convert, or it shares in full and would give up a claim to do it) and for one converted at every
 * value.
 */
function thresholdOf(layer: Layer): Decimal | null {
  if (!layer.convertible || alwaysConverted(layer) || layer.ratio === null) return null;
  if (layer.participation === FULL_PARTICIPATION) return null;
  return layer.claim
    .plus(layer.headroom ?? NOTHING)
    .minus(layer.kept)
    .div(layer.ratio);
}

/** The price at which a capped class stops sharing while it is not converted. */
const stopsAt = (layer: Layer): Decimal | null =>
  layer.headroom === null || layer.ratio === null ? null : layer.headroom.div(layer.ratio);

function rankOf(raw: number | null): number | null {
  if (raw === null) return null;
  if (!Number.isInteger(raw) || raw < 1) refuse('a rank is a whole number from 1');
  return raw;
}

/** A class of a prepared stack: what its role needs is stated, and no figure is below zero. */
function layerOf(raw: WaterfallClass): Layer {
  const role = code(raw.role, WATERFALL_ROLES, 'the roles of a waterfall');
  const units = amount(raw.units, 'units outstanding');
  if (role === null || units === null) {
    refuse('a class of a waterfall states its role and its units');
  }
  const ours = signed(raw.ours);
  const layer: Layer = {
    classId: raw.classId,
    securityType: raw.securityType,
    role,
    units: wide(units),
    ours: ours === null ? null : wide(ours),
    rank: 0,
    claim: NOTHING,
    participation: NO_PARTICIPATION,
    headroom: null,
    ratio: null,
    convertible: false,
    kept: NOTHING,
    strike: NOTHING,
  };
  if (role === RESIDUAL) return layer;
  if (role === THRESHOLD) {
    const strike = amount(raw.strike, 'a threshold');
    if (strike === null) refuse('a class that takes what is above a threshold states it');
    return { ...layer, strike: wide(strike) };
  }
  const rank = rankOf(raw.rank);
  const claim = amount(raw.claim, 'a claim');
  const participation = code(raw.participation, PARTICIPATION_CODES, 'participation');
  const { convertible } = raw;
  if (
    rank === null ||
    claim === null ||
    participation === null ||
    typeof convertible !== 'boolean'
  ) {
    refuse('a claim states its rank, its amount, its participation and whether it converts');
  }
  const ratio = divisor(raw.ratio, 'a ratio');
  if (ratio === null && (convertible || participation !== NO_PARTICIPATION)) {
    refuse('a class that converts or participates states its ratio');
  }
  let headroom: Decimal | null = null;
  if (participation === CAPPED_PARTICIPATION) {
    const cap = amount(raw.cap, 'a cap');
    const basis = code(raw.capBasis, CAP_BASES, 'cap_basis');
    if (cap === null || basis === null) {
      refuse('a capped class states its cap and what the cap is on');
    }
    headroom = basis === CAP_ON_TOTAL ? most(wide(cap).minus(claim), NOTHING) : wide(cap);
  }
  const kept = amount(raw.kept, 'an amount kept on conversion');
  return {
    ...layer,
    rank,
    claim: wide(claim),
    participation,
    headroom,
    ratio: ratio === null ? null : wide(ratio),
    convertible,
    kept: kept === null ? NOTHING : wide(kept),
  };
}

/**
 * Step 1 of an allocation: what each claim is paid, rank by rank, and the residual. A converted
 * class claims only what it keeps; a rank that cannot be paid in full is paid in proportion to the
 * amounts claimed.
 */
function claimsPaid(
  value: Decimal,
  layers: readonly Layer[],
  converted: ReadonlySet<string>,
): { paid: Map<string, Decimal>; residual: Decimal } {
  const claims = layers
    .filter((layer) => layer.role === CLAIM)
    .map((layer) => ({
      layer,
      claimed: layer.units.times(converted.has(layer.classId) ? layer.kept : layer.claim),
    }));
  const paid = new Map<string, Decimal>();
  let left = value;
  for (const rank of [...new Set(claims.map(({ layer }) => layer.rank))].sort((a, b) => a - b)) {
    const members = claims.filter(({ layer }) => layer.rank === rank);
    const total = sum(members.map(({ claimed }) => claimed));
    const whole = total.lte(left);
    for (const { layer, claimed } of members) {
      paid.set(layer.classId, whole ? claimed : claimed.times(left).div(total));
    }
    left = whole ? left.minus(total) : NOTHING;
  }
  return { paid, residual: left };
}

/** One who shares the residual: a weight, the price it starts at and the price it stops at. */
interface Part {
  weight: Decimal;
  start: Decimal;
  stop: Decimal | null;
}

/** A class as step 2 reads it: nothing for a class that takes its claim alone. */
function partOf(layer: Layer, converted: ReadonlySet<string>): Part | null {
  if (layer.role === RESIDUAL) return { weight: layer.units, start: NOTHING, stop: null };
  if (layer.role === THRESHOLD) return { weight: layer.units, start: layer.strike, stop: null };
  const isConverted = converted.has(layer.classId);
  if (layer.ratio === null || (!isConverted && layer.participation === NO_PARTICIPATION)) {
    return null;
  }
  const weight = layer.units.times(layer.ratio);
  return isConverted || layer.participation === FULL_PARTICIPATION
    ? { weight, start: NOTHING, stop: null }
    : { weight, start: NOTHING, stop: stopsAt(layer) };
}

/** What one participant takes at a price: its weight on the price above where it starts, up to where it stops. */
function shareOf(part: Part | null, price: Decimal): Decimal {
  if (part === null) return NOTHING;
  const reach = part.stop === null ? price : least(price, part.stop);
  return part.weight.times(most(reach.minus(part.start), NOTHING));
}

/**
 * The price per common share at which the participants take the residual: walk the segments
 * between the kinks up from zero and solve on the first one whose end reaches it.
 */
function priceOf(parts: readonly (Part | null)[], residual: Decimal): Decimal {
  if (residual.isZero()) return NOTHING;
  const sharing = parts.filter((part): part is Part => part !== null);
  const kinks: Decimal[] = [];
  for (const kink of sharing
    .flatMap((part) => (part.stop === null ? [part.start] : [part.start, part.stop]))
    .filter((each) => each.gt(NOTHING))
    .sort((a, b) => a.cmp(b))) {
    if (kinks.at(-1)?.eq(kink) !== true) kinks.push(kink);
  }
  let taken = NOTHING;
  let low = NOTHING;
  for (const kink of kinks) {
    const from = low;
    const slope = sum(
      sharing
        .filter((part) => part.start.lte(from) && (part.stop === null || part.stop.gt(from)))
        .map((part) => part.weight),
    );
    const reach = taken.plus(slope.times(kink.minus(low)));
    if (reach.gte(residual)) return low.plus(residual.minus(taken).div(slope));
    taken = reach;
    low = kink;
  }
  // Past the last kink every participant without a cap shares, the common shares among them.
  const slope = sum(sharing.filter((part) => part.stop === null).map((part) => part.weight));
  return low.plus(residual.minus(taken).div(slope));
}

/**
 * Whether the price for a set of converted classes is above a threshold. The sharers' take rises
 * with the price, so the price is above the threshold exactly when the residual holds more than
 * they take at it; within the tie's reach the class is at its threshold and does not convert.
 */
function priceIsAbove(
  threshold: Decimal,
  value: Decimal,
  layers: readonly Layer[],
  converted: ReadonlySet<string>,
): boolean {
  const { residual } = claimsPaid(value, layers, converted);
  const taken = sum(layers.map((layer) => shareOf(partOf(layer, converted), threshold)));
  return residual.minus(taken).gt(value.times(TIE));
}

/** The answer of a stack that gives no waterfall: the reason, and no part of an allocation. */
const noAllocation = (reason: WaterfallReason): WaterfallAllocation => ({
  price: null,
  residual: null,
  converted: [],
  classes: [],
  ourPayout: null,
  oursReason: null,
  reason,
});

/**
 * Rule 15.7 on a prepared stack: who converts at a company value, the price per common share, and
 * what each class and our holding are paid.
 */
export function allocateWaterfall(input: WaterfallAllocationInput): WaterfallAllocation {
  const stated = amount(input.value, 'a company value');
  if (stated === null) refuse('a waterfall states the company value');
  const value = wide(stated);
  const layers: Layer[] = [];
  const seen = new Set<string>();
  for (const raw of input.classes) {
    if (seen.has(raw.classId)) refuse('a class is in a waterfall once');
    seen.add(raw.classId);
    const layer = layerOf(raw);
    // A class with no units outstanding is left out.
    if (layer.units.gt(NOTHING)) layers.push(layer);
  }
  if (!layers.some((layer) => layer.role === RESIDUAL)) return noAllocation('no_residual_holder');

  const bySeniority = (a: Layer, b: Layer): number =>
    a.rank !== b.rank ? a.rank - b.rank : byText(a.classId, b.classId);
  const converted = layers
    .filter(alwaysConverted)
    .sort(bySeniority)
    .map((layer) => layer.classId);
  const candidates = layers
    .flatMap((layer) => {
      const threshold = thresholdOf(layer);
      return threshold === null
        ? []
        : [{ layer, threshold, placed: threshold.toSignificantDigits(ORDER_DIGITS) }];
    })
    .sort((a, b) => a.placed.cmp(b.placed) || bySeniority(a.layer, b.layer));
  for (const { layer, threshold } of candidates) {
    // A class exactly at its threshold does not convert, and no later one does.
    if (!priceIsAbove(threshold, value, layers, new Set(converted))) break;
    converted.push(layer.classId);
  }
  const set = new Set(converted);
  const { paid, residual } = claimsPaid(value, layers, set);
  const price = priceOf(
    layers.map((layer) => partOf(layer, set)),
    residual,
  );

  let ourTotal: Decimal | null = NOTHING;
  const classes: WaterfallClassPayout[] = [];
  for (const layer of layers) {
    const shared = shareOf(partOf(layer, set), price);
    // A class that is no claim is paid nothing on one.
    const claimPaid = paid.get(layer.classId) ?? NOTHING;
    const payout = claimPaid.plus(shared);
    const ours = layer.ours === null ? null : payout.times(layer.ours).div(layer.units);
    // A class held through a vehicle with no share leaves our total without a figure.
    ourTotal = ours === null || ourTotal === null ? null : ourTotal.plus(ours);
    const threshold = thresholdOf(layer);
    const stop = stopsAt(layer);
    const isClaim = layer.role === CLAIM;
    classes.push({
      classId: layer.classId,
      securityType: layer.securityType,
      role: layer.role,
      units: narrow(layer.units),
      rank: isClaim ? layer.rank : null,
      claim: isClaim ? narrow(layer.claim) : null,
      ratio: layer.ratio === null ? null : narrow(layer.ratio),
      strike: layer.role === THRESHOLD ? narrow(layer.strike) : null,
      convertsAbove: threshold === null ? null : narrow(threshold),
      sharesUpTo: stop === null ? null : narrow(stop),
      converted: set.has(layer.classId),
      claimPaid: narrow(claimPaid),
      shared: narrow(shared),
      payout: narrow(payout),
      perUnit: narrow(payout.div(layer.units)),
      ours: layer.ours === null ? null : narrow(layer.ours),
      ourPayout: ours === null ? null : narrow(ours),
    });
  }
  return {
    price: narrow(price),
    residual: narrow(residual),
    converted,
    classes,
    ourPayout: ourTotal === null ? null : narrow(ourTotal),
    oursReason: ourTotal === null ? 'no_vehicle_share' : null,
    reason: null,
  };
}

// ---- The stack of a company's record ----

/** A right of a class as the record holds it: whether it changes what the waterfall pays. */
export interface WaterfallRight {
  affectsWaterfall: boolean;
}

/** The terms rule 15.7 reads from a version of a class. */
export interface WaterfallTerms extends OwnershipTerms, PreferenceTerms {
  /** 1 is paid first; classes of one rank are paid side by side. */
  seniorityRank: number | null;
  participation: string | null;
  /** The cap as a multiple of the issue price, and what it is a cap on. */
  participationCapMultiple: DecimalInput | null;
  participationCapBasis: string | null;
  /** What an option or a warrant pays to become a common share. */
  exercisePrice: DecimalInput | null;
  /** What a common unit must be paid before a profits interest takes anything. */
  participationThreshold: DecimalInput | null;
  /** What a loan note, a convertible note or a SAFE is repaid in a sale, as a multiple of what it is owed. */
  saleRepaymentMultiple: DecimalInput | null;
  /** The Current rights of this version of the class. */
  rights: readonly WaterfallRight[];
}

export interface WaterfallStackInput extends SharesOutstandingInput, HoldingsInput {
  classes: readonly SecurityClassRecord<WaterfallTerms>[];
}

export interface WaterfallStack {
  tableDate: IsoDate | null;
  /** Every class with units outstanding as the allocation reads it; none when a reason is given. */
  classes: WaterfallClass<Decimal>[];
  reason: WaterfallReason | null;
  /** Every record that lacks a term the waterfall needs. */
  missing: RecordLacking[];
  /** The classes the rule does not model, and those with a right that changes the waterfall. */
  notModeled: string[];
  rightsNotModeled: string[];
  findings: SecuritiesFinding[];
}

type Classes = ReadonlyMap<string, SecurityClassRecord<WaterfallTerms>>;
type EventsOf = (classId: string) => CapitalEvent[];

/** What keeps a stack from a waterfall: the terms records lack and the classes no rule models. */
class Gaps {
  readonly lacks = new Lacks();
  readonly notModeled = new Set<string>();

  lack(classId: string, ...terms: readonly SecuritiesTerm[]): void {
    if (terms.length > 0) this.lacks.add('class', classId, ...terms);
  }
}

/** The version in effect on a date of a class that has one: the last of those in effect. */
const latest = <V extends { effectiveFrom: IsoDate }>(versions: readonly V[], asOf: IsoDate): V =>
  inEffect(versions, asOf).reduce((_earlier, later) => later);

/**
 * What an option, a warrant or a profits interest takes the price above: its exercise price, or
 * for a profits interest its threshold less what the class it shares with was paid a unit after
 * the profits interest was first issued, never below zero.
 */
function strikeOf(
  cls: SecurityClassRecord<WaterfallTerms>,
  classes: Classes,
  eventsOf: EventsOf,
  asOf: IsoDate,
  gaps: Gaps,
): Decimal | null {
  if (inEffect(cls.versions, asOf).length === 0) {
    gaps.lack(cls.id, 'terms');
    return null;
  }
  const restated = restatedForSplits({
    asOf,
    versions: cls.versions,
    events: eventsOf(cls.id),
    underlyingEvents: [],
  });
  if (restated.versions === null) {
    gaps.lacks.merge(restated.missing);
    return null;
  }
  const current = latest(restated.versions, asOf);
  const profits = cls.securityType === PROFITS_INTEREST;
  const term = profits ? 'participationThreshold' : 'exercisePrice';
  const stated = amount(current[term], 'a threshold');
  const target = current.underlyingClassId;
  if (stated === null) gaps.lack(cls.id, term);
  if (target === null) {
    gaps.lack(cls.id, 'underlyingClassId');
    return null;
  }
  if (classes.get(target)?.securityType !== RESIDUAL_SECURITY_TYPE) {
    gaps.notModeled.add(cls.id);
    return null;
  }
  if (stated === null || !profits) return stated;
  const theirs = restatedForSplits({
    asOf,
    versions: [],
    events: eventsOf(target),
    underlyingEvents: [],
  });
  if (theirs.events === null) {
    gaps.lacks.merge(theirs.missing);
    return null;
  }
  const paid = theirs.events.filter((event) => event.eventDate <= asOf && event.eventKind === PAID);
  if (paid.length === 0) return stated;
  const issued = eventsOf(cls.id)
    .filter(
      (event) =>
        event.eventDate <= asOf && (event.eventKind === ISSUANCE || event.eventKind === GRANT),
    )
    .map((event) => event.eventDate)
    .sort(byText)
    .at(0);
  if (issued === undefined) {
    gaps.lack(cls.id, 'firstIssue');
    return null;
  }
  let distributed: Decimal | null = NOTHING;
  for (const event of paid) {
    // A distribution on or before the day the units were issued was not theirs to wait for.
    if (event.eventDate <= issued) continue;
    const perUnit = amount(event.dividendPerShare, 'a dividend per share');
    if (perUnit === null) {
      gaps.lacks.add('event', event.key, 'dividendPerShare');
      distributed = null;
    } else if (distributed !== null) distributed = distributed.plus(perUnit);
  }
  return distributed === null ? null : narrow(most(wide(stated).minus(distributed), NOTHING));
}

/**
 * A loan note, a preferred class, a convertible note or a SAFE as the allocation reads it: its
 * rank, its claim a unit, how it participates and what it converts into.
 */
function claimOf(
  cls: SecurityClassRecord<WaterfallTerms>,
  classes: Classes,
  eventsOf: EventsOf,
  asOf: IsoDate,
  gaps: Gaps,
  row: WaterfallClass<Decimal>,
): void {
  const kind = cls.securityType;
  const raw = inEffect(cls.versions, asOf).at(-1);
  if (raw === undefined) {
    gaps.lack(cls.id, 'terms');
    return;
  }
  const target = raw.underlyingClassId;
  const restated = restatedForSplits({
    asOf,
    versions: cls.versions,
    events: eventsOf(cls.id),
    underlyingEvents: target === null ? [] : eventsOf(target),
  });
  if (restated.versions === null || restated.events === null) {
    gaps.lacks.merge(restated.missing);
    return;
  }
  const current = latest(restated.versions, asOf);
  row.rank = rankOf(current.seniorityRank);
  if (row.rank === null) gaps.lack(cls.id, 'seniorityRank');
  const participation = code(current.participation, PARTICIPATION_CODES, 'participation');
  const { convertible } = current;

  const converts = (): void => {
    const unit = commonSharesPerUnit(cls, classes, eventsOf, asOf);
    gaps.lack(cls.id, ...unit.terms);
    gaps.lacks.merge(unit.events);
    // A unit that converts into nothing is no conversion a rule models.
    if (unit.notModeled || unit.perUnit?.isZero() === true) gaps.notModeled.add(cls.id);
    else if (unit.perUnit !== null) {
      row.ratio = unit.perUnit;
      row.convertible = true;
    }
  };

  if (kind !== PREFERRED) {
    const multiple = divisor(current.saleRepaymentMultiple, 'a sale repayment multiple');
    if (multiple === null) gaps.lack(cls.id, 'saleRepaymentMultiple');
    // A note and a SAFE are counted in units of face amount: the base of the accrual is 1.
    const accrual = securityAccrual({
      asOf,
      versions: restated.versions.map((version) => ({ ...version, base: ONE })),
      events: restated.events,
    });
    gaps.lack(cls.id, ...accrual.missing);
    if (
      accrual.reason === 'instrument_not_modeled' ||
      (participation !== null && participation !== NO_PARTICIPATION)
    ) {
      gaps.notModeled.add(cls.id);
    } else if (accrual.accrued !== null && multiple !== null) {
      row.claim = ONE.plus(accrual.accrued).times(multiple);
    }
    row.participation = NO_PARTICIPATION;
    if (kind !== LOAN_NOTE) {
      if (convertible === null) gaps.lack(cls.id, 'convertible');
      else if (convertible) converts();
    }
    return;
  }

  const preference = securityPreference({
    asOf,
    versions: restated.versions,
    events: restated.events,
  });
  if (preference.reason === 'term_missing') gaps.lack(cls.id, ...preference.missing);
  // An accrual no rule models, or a minimum return after cash was paid.
  else if (preference.reason !== null) gaps.notModeled.add(cls.id);
  row.claim = preference.value;
  row.participation = participation;
  if (participation === null) gaps.lack(cls.id, 'participation');
  else if (participation === CAPPED_PARTICIPATION) {
    const multiple = divisor(current.participationCapMultiple, 'a cap multiple');
    const basis = code(current.participationCapBasis, CAP_BASES, 'cap_basis');
    const issuePrice = amount(current.originalIssuePrice, 'an issue price');
    if (multiple === null) gaps.lack(cls.id, 'participationCapMultiple');
    if (basis === null) gaps.lack(cls.id, 'participationCapBasis');
    if (issuePrice === null) gaps.lack(cls.id, 'originalIssuePrice');
    if (multiple !== null && issuePrice !== null) {
      row.capBasis = basis;
      row.cap = multiple.times(issuePrice);
      if (
        basis === CAP_ON_TOTAL &&
        preference.accruedCounted !== null &&
        preference.declaredUnpaid !== null
      ) {
        // A cap on the total counts the dividends the preference counts.
        row.cap = row.cap.plus(preference.accruedCounted).plus(preference.declaredUnpaid);
      }
    }
  }
  if (convertible === null) gaps.lack(cls.id, 'convertible');
  else if (convertible) {
    converts();
    if (current.accruedOnConversion === PAID_ON_CONVERSION) {
      const { accrual } = preference;
      gaps.lack(cls.id, ...accrual.missing);
      if (accrual.reason === 'instrument_not_modeled') gaps.notModeled.add(cls.id);
      else if (accrual.accrued !== null) row.kept = accrual.accrued;
    }
  } else if (participation === FULL_PARTICIPATION || participation === CAPPED_PARTICIPATION) {
    // A class that shares without converting shares at the ratio its documents state.
    const ratio = divisor(current.conversionRatioStated, 'a stated conversion ratio');
    if (ratio === null) gaps.lack(cls.id, 'conversionRatioStated');
    if (target === null) gaps.lack(cls.id, 'underlyingClassId');
    else if (classes.get(target)?.securityType !== RESIDUAL_SECURITY_TYPE) {
      gaps.notModeled.add(cls.id);
    } else row.ratio = ratio;
  }
}

/**
 * Rule 15.7's stack on a date: every class with units outstanding as the allocation reads it, with
 * our units, or the first reason the stack gives no waterfall.
 */
export function waterfallStack(input: WaterfallStackInput): WaterfallStack {
  const { asOf } = input;
  const classes = classesOf(input.classes);
  const outstanding = sharesOutstanding(input);
  const holdings = holdingsOnDate(input);
  namedOnRecord(classes, input);
  const held = new Map(holdings.classes.map((row) => [row.classId, row.held]));
  const eventsOf: EventsOf = (classId) => input.events.filter((event) => event.classId === classId);

  const gaps = new Gaps();
  gaps.lacks.merge(outstanding.missing);
  const rights = new Set<string>();
  const rows: WaterfallClass<Decimal>[] = [];
  // The classes with a count, in the roll's order: each is on record, or the input was refused.
  const counts = new Map(outstanding.classes.map((row) => [row.classId, row.outstanding]));
  for (const [classId, cls] of [...classes].sort(([a], [b]) => byText(a, b))) {
    const count = counts.get(classId);
    // A class with no units outstanding is left out, and its terms are not needed.
    if (count === undefined || counted(count).lte(ZERO)) continue;
    const kind = cls.securityType;
    const row: WaterfallClass<Decimal> = {
      classId,
      securityType: kind,
      role: CLAIM,
      units: count,
      ours: held.has(classId) ? (held.get(classId) ?? null) : ZERO,
      rank: null,
      claim: null,
      participation: null,
      capBasis: null,
      cap: null,
      ratio: null,
      convertible: false,
      kept: null,
      strike: null,
    };
    for (const right of inEffect(cls.versions, asOf).at(-1)?.rights ?? []) {
      if (typeof right.affectsWaterfall !== 'boolean') {
        refuse('a right states whether it changes the waterfall');
      }
      if (right.affectsWaterfall) rights.add(classId);
    }
    if (kind === RESIDUAL_SECURITY_TYPE) row.role = RESIDUAL;
    else if (kind === OTHER) gaps.notModeled.add(classId);
    else if (UNITS_OVER_A_CLASS.includes(kind)) {
      row.role = THRESHOLD;
      row.strike = strikeOf(cls, classes, eventsOf, asOf, gaps);
    } else claimOf(cls, classes, eventsOf, asOf, gaps, row);
    rows.push(row);
  }

  const incomplete =
    outstanding.reason === 'stack_incomplete' ||
    outstanding.complete === false ||
    outstanding.findings.some((found) => found.code === 'class_below_zero');
  const reason: WaterfallReason | null = incomplete
    ? 'stack_incomplete'
    : gaps.lacks.any
      ? 'term_missing'
      : gaps.notModeled.size > 0
        ? 'instrument_not_modeled'
        : rights.size > 0
          ? 'right_not_modeled'
          : rows.some((row) => row.role === RESIDUAL)
            ? null
            : 'no_residual_holder';
  return {
    tableDate: outstanding.tableDate,
    classes: reason === null ? rows : [],
    reason,
    missing: gaps.lacks.list(),
    notModeled: [...gaps.notModeled].sort(byText),
    rightsNotModeled: [...rights].sort(byText),
    findings: [...outstanding.findings, ...holdingFindings(holdings, outstanding)],
  };
}

export interface WaterfallInput extends WaterfallStackInput {
  /** The value available to the recorded instruments. */
  value: DecimalInput;
}

export interface WaterfallResult extends WaterfallAllocation {
  tableDate: IsoDate | null;
  value: Decimal;
  missing: RecordLacking[];
  notModeled: string[];
  rightsNotModeled: string[];
  findings: SecuritiesFinding[];
}

/**
 * Rule 15.7 for a company as the record holds it: the stack on a date, allocated at one company
 * value. A stack that gives no waterfall gives no part of one.
 */
export function waterfallOnDate(input: WaterfallInput): WaterfallResult {
  const value = amount(input.value, 'a company value');
  if (value === null) refuse('a waterfall states the company value');
  const { tableDate, classes, reason, ...beside } = waterfallStack(input);
  const allocation = reason === null ? allocateWaterfall({ value, classes }) : noAllocation(reason);
  return { tableDate, value, ...allocation, ...beside };
}

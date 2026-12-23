import type { Decimal, DecimalInput } from './decimal.js';
import { ONE, ZERO, narrow, toCents, wide } from './decimal.js';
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
import type {
  ImpliedValueReason,
  MarkReason,
  Participation,
  PayoffChangeCode,
  SecuritiesTerm,
  TieOutReason,
  WaterfallReason,
  WaterfallRole,
} from './terms.js';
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
 * record on a date; `waterfallOnDate` does both. An allocation is worked in the wide arithmetic,
 * so a rank paid in proportion and a price found on a segment are each one exact quotient, and
 * every figure answered is brought back to the 34 digits the library holds.
 *
 * The payoff curve (rule 15.8) is the same allocation at every company value where a payout
 * changes slope: `payoffCurve` on a prepared stack, `payoffCurveOnDate` on a record. The mark
 * (rule 15.9) reads a Locked fair value against it: `impliedCompanyValue` is the company value at
 * which our holding is paid the mark, and `markOnDate` adds the waterfall there and the mark
 * against the waterfall at the sponsor's reported company value. None of them sets a mark: a
 * waterfall says what a value would pay, and the mark stays the valuation workflow's.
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

/** The classes of a prepared stack that have units outstanding, each in it once. */
function layersOf(classes: readonly WaterfallClass[]): Layer[] {
  const layers: Layer[] = [];
  const seen = new Set<string>();
  for (const raw of classes) {
    if (seen.has(raw.classId)) refuse('a class is in a waterfall once');
    seen.add(raw.classId);
    const layer = layerOf(raw);
    // A class with no units outstanding is left out.
    if (layer.units.gt(NOTHING)) layers.push(layer);
  }
  return layers;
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
  const layers = layersOf(input.classes);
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

/**
 * A claim's total (rule 15.7): what one class of a prepared stack is owed in all before the
 * residual is shared, its units times its claim a unit (n x L), worked as step 1 of an allocation
 * works it, so a claim paid whole and not converted is paid exactly this. A class that is no claim
 * has none, whatever claim it states, as the allocation reads it.
 */
export function claimTotal(row: Pick<WaterfallClass, 'role' | 'units' | 'claim'>): Decimal | null {
  const role = code(row.role, WATERFALL_ROLES, 'the roles of a waterfall');
  const units = amount(row.units, 'units outstanding');
  if (role === null || units === null) {
    refuse('a class of a waterfall states its role and its units');
  }
  if (role !== CLAIM) return null;
  const claim = amount(row.claim, 'a claim');
  if (claim === null) refuse('a claim states its amount');
  return narrow(wide(units).times(wide(claim)));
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

// ---- The payoff curve (rule 15.8) ----

/** What changes at a breakpoint: the code, and the class or the rank it is about. */
export interface PayoffChange {
  code: PayoffChangeCode;
  classId: string | null;
  rank: number | null;
}

/** One class at a breakpoint of the curve. */
export interface PayoffClassPoint {
  classId: string;
  converted: boolean;
  payout: Decimal;
  perUnit: Decimal;
  ourPayout: Decimal | null;
}

/** One breakpoint: the company value, the price per common share there, and who is paid what. */
export interface PayoffPoint {
  value: Decimal;
  price: Decimal;
  /** What changes at this value, in the order of `PAYOFF_CHANGES` and then of the stack. */
  changes: PayoffChange[];
  classes: PayoffClassPoint[];
  ourPayout: Decimal | null;
}

export interface PayoffCurve {
  /** Every breakpoint, each value once and increasing, then the end point; none when a reason is given. */
  points: PayoffPoint[];
  /** Why our payout has no figure at any point of a curve that is there. */
  oursReason: 'no_vehicle_share' | null;
  reason: WaterfallReason | null;
}

export interface PayoffCurveInput {
  classes: readonly WaterfallClass[];
  /** How far past the last breakpoint the end point is, as a part of it (`securities.payoffCurve.reach`). */
  reach: DecimalInput;
}

/** A breakpoint as the curve is worked, in the wide arithmetic: what each class is paid, by id. */
interface Knot {
  value: Decimal;
  price: Decimal;
  converted: ReadonlySet<string>;
  payouts: ReadonlyMap<string, Decimal>;
  changes: PayoffChange[];
}

const change = (
  code: PayoffChangeCode,
  classId: string | null = null,
  rank: number | null = null,
): PayoffChange => ({ code, classId, rank });

/** A price as two prices are compared: at the digits the candidates of 15.7 are put in order at. */
const placed = (price: Decimal): Decimal => price.toSignificantDigits(ORDER_DIGITS);

/**
 * The classes converted at a price: those converted at every value, and each candidate whose
 * threshold is below the price. One exactly at its threshold has not converted.
 */
function convertedAt(layers: readonly Layer[], price: Decimal): Set<string> {
  const at = placed(price);
  const converted = new Set<string>();
  for (const layer of layers) {
    const threshold = thresholdOf(layer);
    if (alwaysConverted(layer) || (threshold !== null && placed(threshold).lt(at))) {
      converted.add(layer.classId);
    }
  }
  return converted;
}

/**
 * V(P) of rule 15.8: every claim whole (a converted class claims what it keeps) and the
 * participants' take at the price, class by class.
 */
function paidAt(layers: readonly Layer[], price: Decimal): Knot {
  const converted = convertedAt(layers, price);
  const payouts = new Map<string, Decimal>();
  for (const layer of layers) {
    const claimed =
      layer.role === CLAIM
        ? layer.units.times(converted.has(layer.classId) ? layer.kept : layer.claim)
        : NOTHING;
    payouts.set(layer.classId, claimed.plus(shareOf(partOf(layer, converted), price)));
  }
  return { value: sum([...payouts.values()]), price, converted, payouts, changes: [] };
}

/**
 * The breakpoints of a stack with a residual holder, each value once and increasing: zero, each
 * rank whole with nothing converted but a class converted at every value, and V(P) at zero, every
 * strike, every cap reached and every conversion threshold.
 */
function breakpointsOf(layers: readonly Layer[]): Knot[] {
  const always = new Set(layers.filter(alwaysConverted).map((layer) => layer.classId));
  let last: Knot = {
    value: NOTHING,
    price: NOTHING,
    converted: always,
    payouts: new Map(),
    changes: [change('start')],
  };
  const knots = [last];
  const place = (knot: Knot, changes: readonly PayoffChange[]): void => {
    if (knot.value.eq(last.value)) last.changes.push(...changes);
    else {
      last = { ...knot, changes: [...changes] };
      knots.push(last);
    }
  };

  const claims = layers.filter((layer) => layer.role === CLAIM);
  let total = NOTHING;
  for (const rank of [...new Set(claims.map((layer) => layer.rank))].sort((a, b) => a - b)) {
    total = total.plus(
      sum(
        claims
          .filter((layer) => layer.rank === rank)
          .map((layer) => layer.units.times(always.has(layer.classId) ? layer.kept : layer.claim)),
      ),
    );
    const { paid } = claimsPaid(total, layers, always);
    place({ value: total, price: NOTHING, converted: always, payouts: paid, changes: [] }, [
      change('rank_whole', null, rank),
    ]);
  }

  const kinks = [{ price: NOTHING, at: NOTHING, changes: [change('residual_starts')] }];
  const kink = (code: PayoffChangeCode, layer: Layer, price: Decimal | null): void => {
    if (price === null) return;
    const at = placed(price);
    const found = kinks.find((each) => each.at.eq(at));
    if (found === undefined) kinks.push({ price, at, changes: [change(code, layer.classId)] });
    else found.changes.push(change(code, layer.classId));
  };
  for (const layer of layers) {
    kink('takes_above', layer, layer.role === THRESHOLD ? layer.strike : null);
  }
  for (const layer of layers) {
    kink('cap_reached', layer, alwaysConverted(layer) ? null : stopsAt(layer));
  }
  for (const layer of layers) kink('converts_above', layer, thresholdOf(layer));
  for (const each of kinks.sort((a, b) => a.at.cmp(b.at))) {
    place(paidAt(layers, each.price), each.changes);
  }
  return knots;
}

/** Our part of a class's payout: the payout times our units over the class's units. */
const oursOf = (layer: Layer, knot: Knot): Decimal | null =>
  layer.ours === null
    ? null
    : (knot.payouts.get(layer.classId) ?? NOTHING).times(layer.ours).div(layer.units);

/**
 * Rule 15.8 on a prepared stack: every company value where a payout changes slope, with each
 * class's payout and our holding's there, and one point past the last. Every payout is linear
 * between two points that follow each other.
 */
export function payoffCurve(input: PayoffCurveInput): PayoffCurve {
  const reach = divisor(input.reach, 'the reach of a payoff curve');
  if (reach === null) refuse('a payoff curve states its reach');
  const layers = layersOf(input.classes);
  if (!layers.some((layer) => layer.role === RESIDUAL)) {
    return { points: [], oursReason: null, reason: 'no_residual_holder' };
  }
  const knots = breakpointsOf(layers);
  const last = knots.at(-1);
  if (last?.value.gt(NOTHING) === true) {
    // Past the last breakpoint every payout is linear in the price, and so is the value.
    const step = paidAt(layers, last.price.plus(ONE)).value.minus(last.value);
    const value = wide(reach).plus(ONE).times(last.value);
    const end = paidAt(layers, last.price.plus(value.minus(last.value).div(step)));
    knots.push({ ...end, changes: [change('end')] });
  }
  const points = knots.map((knot): PayoffPoint => {
    let ourTotal: Decimal | null = NOTHING;
    const classes = layers.map((layer): PayoffClassPoint => {
      const payout = knot.payouts.get(layer.classId) ?? NOTHING;
      const ours = oursOf(layer, knot);
      // A class held through a vehicle with no share leaves our total without a figure.
      ourTotal = ours === null || ourTotal === null ? null : ourTotal.plus(ours);
      return {
        classId: layer.classId,
        converted: knot.converted.has(layer.classId),
        payout: narrow(payout),
        perUnit: narrow(payout.div(layer.units)),
        ourPayout: ours === null ? null : narrow(ours),
      };
    });
    return {
      value: narrow(knot.value),
      price: narrow(knot.price),
      changes: knot.changes,
      classes,
      ourPayout: ourTotal === null ? null : narrow(ourTotal),
    };
  });
  return {
    points,
    oursReason: layers.some((layer) => layer.ours === null) ? 'no_vehicle_share' : null,
    reason: null,
  };
}

export interface PayoffCurveOnDateInput extends WaterfallStackInput {
  /** How far past the last breakpoint the end point is (`securities.payoffCurve.reach`). */
  reach: DecimalInput;
}

export interface PayoffCurveResult extends PayoffCurve {
  tableDate: IsoDate | null;
  missing: RecordLacking[];
  notModeled: string[];
  rightsNotModeled: string[];
  findings: SecuritiesFinding[];
}

/**
 * Rule 15.8 for a company as the record holds it: the curve of the stack on a date. A stack that
 * gives no waterfall gives no part of a curve.
 */
export function payoffCurveOnDate(input: PayoffCurveOnDateInput): PayoffCurveResult {
  if (divisor(input.reach, 'the reach of a payoff curve') === null) {
    refuse('a payoff curve states its reach');
  }
  const { tableDate, classes, reason, ...beside } = waterfallStack(input);
  const curve: PayoffCurve =
    reason === null
      ? payoffCurve({ classes, reach: input.reach })
      : { points: [], oursReason: null, reason };
  return { tableDate, ...curve, ...beside };
}

// ---- The mark: implied company value, value per share and the tie-out (rule 15.9) ----

export interface ImpliedValueInput {
  classes: readonly WaterfallClass[];
  /** What our holding is marked at. */
  mark: DecimalInput;
}

export interface ImpliedValue {
  /** The lowest company value at which our holding is paid the mark. */
  impliedValue: Decimal | null;
  /** Where a stretch on which our payout is level at the mark ends; null for one value and for a stretch that never ends. */
  upperEnd: Decimal | null;
  /** The stretch never ends: the company is worth at least the implied value, and no upper figure is given. */
  endless: boolean;
  reason: ImpliedValueReason | null;
}

/** A breakpoint as the mark reads it: the company value, our payout, and our payout at the digits an answer holds. */
interface Rung {
  value: Decimal;
  ours: Decimal;
  held: Decimal;
}

const noImpliedValue = (reason: ImpliedValueReason): ImpliedValue => ({
  impliedValue: null,
  upperEnd: null,
  endless: false,
  reason,
});

/**
 * Where our payout is the mark, from the breakpoints and one point past the last: the lower end,
 * the upper end of a level stretch that ends, and whether the stretch never ends. Nothing when no
 * company value pays the mark. Two payouts are compared at the 34 digits an answer holds, and a
 * value on a segment is its exact quotient in the wide arithmetic.
 */
function impliedOn(
  rungs: readonly Rung[],
  beyond: Rung,
  mark: Decimal,
): { low: Decimal; high: Decimal | null; endless: boolean } | null {
  const final = rungs.at(-1);
  if (final === undefined) return null;
  const levelBeyond = beyond.held.eq(final.held);
  // The stretches on which our payout is level, in the order of the curve.
  const stretches: Rung[][] = [];
  for (const rung of rungs) {
    const open = stretches.at(-1);
    if (open?.[0]?.held.eq(rung.held) === true) open.push(rung);
    else stretches.push([rung]);
  }
  // A mark of zero is paid at a company value of zero, where nothing is paid: the stretch from it
  // when our payout stays nothing, never a later level that only rounds to nothing.
  const opening = stretches[0];
  if (mark.isZero() && opening?.[0] !== undefined) {
    const endless = stretches.length === 1 && levelBeyond;
    const level = opening.length > 1 || endless;
    const end = opening.at(-1);
    return {
      low: opening[0].value,
      high: level && !endless && end !== undefined ? end.value : null,
      endless,
    };
  }
  // A mark is recorded to the cent: a level stretch is read as marked when its level is the mark,
  // exactly or once rounded to the cent.
  for (const [n, stretch] of stretches.entries()) {
    const first = stretch[0];
    const last = stretch.at(-1);
    if (first === undefined || last === undefined) continue;
    const endless = n === stretches.length - 1 && levelBeyond;
    if ((stretch.length > 1 || endless) && (first.held.eq(mark) || toCents(first.held).eq(mark))) {
      return { low: first.value, high: endless ? null : last.value, endless };
    }
  }
  // Otherwise the lowest value where it equals the mark, exact on its segment.
  const point = (low: Decimal): { low: Decimal; high: null; endless: false } => ({
    low,
    high: null,
    endless: false,
  });
  const onSegment = (from: Rung, to: Rung): Decimal =>
    from.value.plus(
      wide(mark).minus(from.ours).times(to.value.minus(from.value)).div(to.ours.minus(from.ours)),
    );
  let low: Rung | null = null;
  for (const high of rungs) {
    if (low !== null) {
      if (low.held.eq(mark)) return point(low.value);
      if (low.held.minus(mark).times(high.held.minus(mark)).lt(ZERO)) {
        return point(onSegment(low, high));
      }
    }
    low = high;
  }
  if (final.held.eq(mark)) return point(final.value);
  // The last segment, extended without limit.
  if (!levelBeyond && mark.minus(final.held).times(beyond.held.minus(final.held)).gt(ZERO)) {
    return point(onSegment(final, beyond));
  }
  return null;
}

/**
 * Rule 15.9 on a prepared stack: the lowest company value at which our holding is paid the mark,
 * and the range when our payout is level there. The last segment of the curve is extended without
 * limit; the curve's end point only bounds a drawing.
 */
export function impliedCompanyValue(input: ImpliedValueInput): ImpliedValue {
  const mark = amount(input.mark, 'a mark');
  if (mark === null) refuse('an implied company value states the mark');
  const layers = layersOf(input.classes);
  if (!layers.some((layer) => layer.role === RESIDUAL)) return noImpliedValue('no_residual_holder');
  if (layers.some((layer) => layer.ours === null)) return noImpliedValue('no_vehicle_share');
  const rung = (knot: Knot): Rung => {
    const ours = sum(layers.map((layer) => oursOf(layer, knot) ?? NOTHING));
    return { value: knot.value, ours, held: narrow(ours) };
  };
  const knots = breakpointsOf(layers);
  const last = knots.at(-1);
  if (last === undefined) return noImpliedValue('mark_above_payoff');
  const found = impliedOn(knots.map(rung), rung(paidAt(layers, last.price.plus(ONE))), mark);
  if (found === null) return noImpliedValue('mark_above_payoff');
  return {
    impliedValue: narrow(found.low),
    upperEnd: found.high === null ? null : narrow(found.high),
    endless: found.endless,
    reason: null,
  };
}

/**
 * The sponsor's reported company value: enterprise value less net debt, never below zero. Nothing
 * when either is not recorded: net debt that is not recorded is never read as zero.
 */
export function reportedCompanyValue(
  ev: DecimalInput | null,
  netDebt: DecimalInput | null,
): Decimal | null {
  const value = signed(ev);
  const debt = signed(netDebt);
  if (value === null || debt === null) return null;
  const equity = value.minus(debt);
  return equity.gt(ZERO) ? equity : ZERO;
}

export interface MarkInput extends WaterfallStackInput {
  /** The position's Locked fair value for the period end; null when none is Locked. */
  mark: DecimalInput | null;
  /** The approved quarterly enterprise value and net debt for the period; null when not recorded. */
  ev: DecimalInput | null;
  netDebt: DecimalInput | null;
  /** The share of the mark a tie-out may differ by (`securities.tieOut.tolerancePct`). */
  tolerancePct: DecimalInput;
  /** The dollar floor of that tolerance (`securities.tieOut.toleranceUsd`). */
  toleranceUsd: DecimalInput;
}

export interface MarkResult extends Omit<ImpliedValue, 'reason'> {
  tableDate: IsoDate | null;
  mark: Decimal | null;
  /** The waterfall at the implied value, where the value per share of every class is read. */
  atImplied: WaterfallAllocation | null;
  /** The waterfall at the upper end of a range that has one. */
  atUpperEnd: WaterfallAllocation | null;
  reason: MarkReason | null;
  /** Enterprise value less net debt, never below zero; stated whenever both are on record. */
  reportedValue: Decimal | null;
  /** The waterfall at the reported company value. */
  atReported: WaterfallAllocation | null;
  /** Our payout at the reported value less the mark, and that difference as a part of the mark. */
  difference: Decimal | null;
  differenceOfMark: Decimal | null;
  /** The greater of the percentage tolerance times the mark and the dollar tolerance. */
  tolerance: Decimal | null;
  ties: boolean | null;
  tieOutReason: TieOutReason | null;
  missing: RecordLacking[];
  notModeled: string[];
  rightsNotModeled: string[];
  findings: SecuritiesFinding[];
}

/**
 * Rule 15.9 for a company as the record holds it: the company value a Locked mark implies, the
 * waterfall there, and the mark against the waterfall at the reported company value. A difference
 * outside the tolerance is shown, never adjusted.
 */
export function markOnDate(input: MarkInput): MarkResult {
  const mark = amount(input.mark, 'a mark');
  const share = amount(input.tolerancePct, 'a tolerance');
  const floor = amount(input.toleranceUsd, 'a tolerance');
  if (share === null || floor === null) refuse('a tie-out states both tolerances');
  const reportedValue = reportedCompanyValue(input.ev, input.netDebt);
  const { tableDate, classes, reason: stackReason, ...beside } = waterfallStack(input);
  const held = holdingsOnDate(input).classes.map((row) => row.held);
  const answer: MarkResult = {
    tableDate,
    mark,
    impliedValue: null,
    upperEnd: null,
    endless: false,
    atImplied: null,
    atUpperEnd: null,
    reason: null,
    reportedValue,
    atReported: null,
    difference: null,
    differenceOfMark: null,
    tolerance: null,
    ties: null,
    tieOutReason: null,
    ...beside,
  };
  // What both answers wait on, in the order of the rule.
  let reason: (TieOutReason & MarkReason) | null = null;
  if (mark === null) reason = 'no_locked_mark';
  // No unit of any class is ours: the mark has no holding to be read against.
  else if (held.every((units) => units !== null && counted(units).lte(ZERO))) {
    reason = 'no_shares_held';
  } else if (stackReason !== null) reason = stackReason;
  else if (classes.some((row) => row.ours === null)) reason = 'no_vehicle_share';
  if (reason !== null || mark === null) return { ...answer, reason, tieOutReason: reason };

  const at = (value: Decimal): WaterfallAllocation => allocateWaterfall({ value, classes });
  const implied = impliedCompanyValue({ classes, mark });
  const marked: MarkResult = {
    ...answer,
    ...implied,
    atImplied: implied.impliedValue === null ? null : at(implied.impliedValue),
    atUpperEnd: implied.upperEnd === null ? null : at(implied.upperEnd),
  };
  if (reportedValue === null) return { ...marked, tieOutReason: 'no_reported_value' };
  const atReported = at(reportedValue);
  if (atReported.ourPayout === null) return { ...marked, tieOutReason: 'no_vehicle_share' };
  const difference = atReported.ourPayout.minus(mark);
  const percentage = share.times(mark);
  const tolerance = percentage.gt(floor) ? percentage : floor;
  return {
    ...marked,
    atReported,
    difference,
    differenceOfMark: mark.isZero() ? null : difference.div(mark),
    tolerance,
    ties: difference.abs().lte(tolerance),
  };
}

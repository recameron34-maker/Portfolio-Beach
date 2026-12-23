import { D } from '@pb/calc';
import type { BookFinding } from '@pb/contracts';
import type { schema, SecurityClassVersionRow } from '@pb/db';
import {
  CLAIM_TYPES,
  CONVERTING_TYPES,
  NOTE_TYPES,
  SECURITY_TERM_FIELDS,
  SECURITY_TERM_OF,
  SECURITY_TYPE,
  TYPES_OVER_A_CLASS,
  bookField,
} from '@pb/validation';
import type { SecurityTermField } from '@pb/validation';
import { fmtDate } from '../common/dates.js';
import { fmtPerShare, fmtPct, joinList } from '../common/format.js';
import { SHARES_IN_WHAT_IS_LEFT } from '../securities/terms.js';
import type { Facts, Text } from './model.js';
import { plain } from './record.js';

/*
 * The terms of a class of shares as a row of the book gives them (decision 0041, D21): the column
 * that keeps each one, what two terms of one class say against each other, and what a class cannot
 * be worked out without. A row is told in plain words and beside the field, before anyone approves
 * it. A term nobody gives is never filled in with a usual value.
 */

const typeOf = (field: string): string | undefined => bookField('security', field)?.type;
const labelOf = (field: string): string => bookField('security', field)?.label ?? field;
const inSentence = (field: string): string => labelOf(field).toLowerCase();

/** The terms a version states, by field, as a form shows them; `convertsInto` holds the id of the class. */
export function factsOfTerms(
  version: Pick<SecurityClassVersionRow, (typeof SECURITY_TERM_OF)[SecurityTermField]>,
): Record<SecurityTermField, Text> {
  const facts = {} as Record<SecurityTermField, Text>;
  for (const field of SECURITY_TERM_FIELDS) {
    const held = version[SECURITY_TERM_OF[field]];
    const type = typeOf(field);
    facts[field] =
      held === null
        ? null
        : typeof held === 'string' &&
            (type === 'quantity' || type === 'multiple' || type === 'percent')
          ? plain(held)
          : String(held);
  }
  return facts;
}

/** The columns those terms fill, each as its column keeps it. */
export function columnsOfTerms(
  terms: Readonly<Facts>,
): Partial<typeof schema.securityClassVersion.$inferInsert> {
  const columns: Partial<typeof schema.securityClassVersion.$inferInsert> = {};
  for (const field of SECURITY_TERM_FIELDS) {
    const value = terms[field];
    if (value === undefined) continue;
    const type = typeOf(field);
    Object.assign(columns, {
      [SECURITY_TERM_OF[field]]:
        value === null
          ? null
          : type === 'flag'
            ? value === 'true'
            : type === 'count'
              ? Number(value)
              : value,
    });
  }
  return columns;
}

/** The two ways to state one conversion: a row that gives one of them ends the other. */
const OTHER_WAY: Partial<Record<SecurityTermField, SecurityTermField>> = {
  conversionPrice: 'conversionRatio',
  conversionRatio: 'conversionPrice',
};

/** Terms of a later day laid over those before it: what is given takes the place, a gap leaves what was. */
export function laidOver(before: Readonly<Facts>, later: Readonly<Facts>): Facts {
  const terms = { ...before };
  for (const [field, value] of Object.entries(later)) {
    if (value === null) continue;
    terms[field] = value;
    const other = OTHER_WAY[field as SecurityTermField];
    if (other !== undefined) terms[other] = null;
  }
  return terms;
}

/* ---- What a row is told ---- */

export type Told = Pick<BookFinding, 'severity' | 'code' | 'message'> & { field: string };

export interface TermsGiven {
  /** What the row states, by field: null for a term that its form takes out. */
  stated: Readonly<Facts>;
  /** What the version it goes into states already, on record or by a row before it. */
  held: Readonly<Facts>;
  /** What is in effect from the versions before it. */
  before: Readonly<Facts>;
  securityType: string;
  /** The label of a code, as the lists have it. */
  label: (code: string) => string;
  /** A number of shares was written as an amount of money: the face amount of a note. */
  inMoney: boolean;
}

/** A row's terms while they are read: what it will write, and what it is told. */
class Reading {
  readonly terms: Facts;
  readonly told: Told[] = [];

  constructor(readonly given: TermsGiven) {
    this.terms = { ...given.stated };
  }

  /** A term as the version will state it once the row is in. */
  own(field: SecurityTermField): Text {
    const { [field]: said } = this.terms;
    return said === undefined ? (this.given.held[field] ?? null) : said;
  }

  /** A term as it is in effect from that day. */
  effective(field: SecurityTermField): Text {
    return this.own(field) ?? this.given.before[field] ?? null;
  }

  say(severity: Told['severity'], code: string, field: SecurityTermField, message: string): void {
    this.told.push({ severity, code, field, message });
  }

  /** The label of a code in quotes, as a person picks it from the list. */
  choice(code: string): string {
    return `"${this.given.label(code)}"`;
  }

  get type(): string {
    return this.given.securityType;
  }
}

/**
 * The terms of a row as its version keeps them, with what follows from them, and what the row is
 * told. What contradicts itself is an error, judged on what the version itself would say; what is
 * missing is a warning, judged on everything in effect from that day.
 */
export function readTerms(given: TermsGiven): { terms: Facts; told: Told[] } {
  const reading = new Reading(given);
  faceAmount(reading);
  size(reading);
  pairs(reading);
  conversion(reading);
  if (!reading.told.some(({ severity }) => severity === 'error')) {
    sinceTheFirst(reading);
    lostOrAdded(reading);
    missing(reading);
    ofAnotherType(reading);
  }
  return { terms: reading.terms, told: reading.told };
}

/** A note whose holding is written in dollars is counted in dollars: one of them is one unit of it. */
function faceAmount(r: Reading): void {
  if (!r.given.inMoney || !NOTE_TYPES.includes(r.type) || r.effective('issuePrice') !== null)
    return;
  r.terms.issuePrice = '1';
  r.say(
    'note',
    'face_unit',
    'issuePrice',
    'The amount held is given in dollars, so one dollar of it is one unit of this note, and its issue price is 1.',
  );
}

const ABOVE_ZERO = [
  'issuePrice',
  'statedAmount',
  'participationCap',
  'conversionPrice',
  'conversionRatio',
] as const satisfies readonly SecurityTermField[];
/** Above this a figure is no multiple of the issue price any more: it is the amount of a share. */
const MULTIPLE_MAX = 10;
/** The highest that preferences are commonly given at; more is as likely an amount a share. */
const MULTIPLE_SEEN = 3;

/** Figures that cannot be what they stand for: nought, less than nought, or written in another unit. */
function size(r: Reading): void {
  for (const field of ABOVE_ZERO) {
    const value = r.terms[field] ?? null;
    if (value !== null && D(value).lte(0))
      r.say(
        'error',
        'not_above_zero',
        field,
        `The ${inSentence(field)} must be more than zero. Leave it empty when nobody has said.`,
      );
  }
  const times = r.terms.preferenceMultiple ?? null;
  const price = r.effective('issuePrice');
  if (times !== null && D(times).isNegative())
    r.say(
      'error',
      'negative',
      'preferenceMultiple',
      'A liquidation preference cannot be negative. Write 0 when the class has none.',
    );
  else if (times !== null && D(times).gt(MULTIPLE_MAX))
    r.say(
      'error',
      'preference_scale',
      'preferenceMultiple',
      `A liquidation preference of ${D(times).toFixed()}x is more than ten times what it is on. Give it as a multiple, such as 1. For an amount of money a share, choose ${r.choice(ON_STATED_AMOUNT)} under "${labelOf('preferenceBase')}" and give it under "${labelOf('statedAmount')}".`,
    );
  else if (times !== null && price !== null && D(times).gte(2) && D(price).eq(times))
    r.say(
      'warning',
      'preference_scale',
      'preferenceMultiple',
      `The liquidation preference reads as ${D(times).toFixed()}x, the same number as the issue price. If ${fmtPerShare(price)} a share is meant, that is 1x.`,
    );
  else if (times !== null && D(times).gt(MULTIPLE_SEEN)) {
    const known =
      price !== null && D(price).gt(0) && r.effective('preferenceBase') !== ON_STATED_AMOUNT;
    r.say(
      'warning',
      'preference_scale',
      'preferenceMultiple',
      known
        ? `The liquidation preference reads as ${D(times).toFixed()}x, so each is paid ${fmtPerShare(D(price).times(times).toFixed())} before anything behind it. If ${fmtPerShare(times)} a share is meant, that is ${short(D(times).div(price))}x.`
        : `The liquidation preference reads as ${D(times).toFixed()}x what was paid for the class. If ${fmtPerShare(times)} a share is meant, divide it by the issue price.`,
    );
  }
  const cap = r.terms.participationCap ?? null;
  if (cap !== null && D(cap).gt(MULTIPLE_MAX))
    r.say(
      'warning',
      'cap_scale',
      'participationCap',
      `The participation cap reads as ${D(cap).toFixed()}x the issue price. If ${fmtPerShare(cap)} a share is meant, ${price === null || D(price).lte(0) ? 'divide it by the issue price' : `that is ${short(D(cap).div(price))}x`}.`,
    );
  const rate = r.terms.dividendRate ?? null;
  if (rate !== null && D(rate).isNegative())
    r.say(
      'error',
      'negative',
      'dividendRate',
      'A rate cannot be negative. Write 0 when there is none.',
    );
  else if (rate !== null && D(rate).gt(1))
    r.say(
      'warning',
      'rate_scale',
      'dividendRate',
      `The rate reads as ${fmtPct(rate)} a year. If ${D(rate).toFixed()}% is meant, correct it.`,
    );
}

/** Terms that only go with another one: a cap, a stated amount, a choice that nobody made, a date after a date. */
function pairs(r: Reading): void {
  const cap = (['participationCap', 'capCounts'] as const).find((field) => r.own(field) !== null);
  const participation = r.own('participation');
  if (cap !== undefined && participation === null && r.effective('participation') !== CAPPED) {
    r.terms.participation = CAPPED;
    r.say(
      'note',
      'read_as_capped',
      cap,
      `A cap is given, so the participation of the class is read as ${r.choice(CAPPED)}.`,
    );
  } else if (cap !== undefined && participation !== null && participation !== CAPPED)
    r.say(
      'error',
      'cap_without_participation',
      cap,
      `A cap goes with ${r.choice(CAPPED)}, and the participation of this class is ${r.choice(participation)}. Correct one of the two.`,
    );

  const base = r.own('preferenceBase');
  const onAmount = r.own('statedAmount') !== null;
  if (onAmount && base === null && r.effective('preferenceBase') !== ON_STATED_AMOUNT) {
    r.terms.preferenceBase = ON_STATED_AMOUNT;
    r.say(
      'note',
      'read_as_stated_amount',
      'preferenceBase',
      `A stated amount is given, so the preference is read as one on ${r.choice(ON_STATED_AMOUNT)}.`,
    );
  } else if (onAmount && base !== null && base !== ON_STATED_AMOUNT)
    r.say(
      'error',
      'stated_amount_unused',
      'statedAmount',
      `A stated amount goes with a preference on ${r.choice(ON_STATED_AMOUNT)}, and this one is on ${r.choice(base)}. Correct one of the two.`,
    );

  const unlessChosen = r.own('formUnlessChosen');
  const form = r.own('dividendForm');
  if (unlessChosen === CHOSEN)
    r.say(
      'error',
      'form_unless_chosen',
      'formUnlessChosen',
      `Say what the dividend is when nobody chooses: ${r.choice(CHOSEN)} does not tell.`,
    );
  else if (unlessChosen !== null && form !== null && form !== CHOSEN)
    r.say(
      'error',
      'form_unless_chosen',
      'formUnlessChosen',
      `"${labelOf('formUnlessChosen')}" goes with ${r.choice(CHOSEN)}, and this dividend is ${r.choice(form)}. Correct one of the two.`,
    );

  const [from, first] = [r.own('accruesFrom'), r.own('firstCompounding')];
  if (from !== null && first !== null && first <= from)
    r.say(
      'error',
      'compounding_order',
      'firstCompounding',
      `The first compounding date, ${fmtDate(first)}, must be after the day the dividend accrues from, ${fmtDate(from)}.`,
    );
}

/**
 * What a row of a later day cannot say on its own (docs/08 rule 15.1). A class has one issue price
 * on a day, so another one is that of the earlier shares too; and what has built up is counted from
 * the day the first terms with a rate give, whatever a later row says. Said once, when it is new.
 */
function sinceTheFirst(r: Reading): void {
  const { before, held } = r.given;
  const [price, was] = [r.terms.issuePrice ?? null, before.issuePrice ?? null];
  if (price !== null && was !== null && price !== held.issuePrice && !D(price).eq(was)) {
    const now = fmtPerShare(price);
    r.say(
      'warning',
      'issue_price_moves',
      'issuePrice',
      `The issue price of this class was ${fmtPerShare(was)} before this day and is ${now} from it on, for every share of it: a sale then owes the earlier ones by ${now} as well. After a split that is right. If only later shares were issued at ${now}, record them as a class of their own. If it is what was paid for them, give it under "${bookField('security', 'costPerShare')?.label ?? ''}" and leave the issue price empty.`,
    );
  }
  const [from, first] = [r.terms.accruesFrom ?? null, before.accruesFrom ?? null];
  if (from === null || from === held.accruesFrom || from === first || !isSome(before.dividendRate))
    return;
  r.say(
    'warning',
    'accrues_from_first_terms',
    'accruesFrom',
    first === null
      ? 'What has built up is counted from the day the first terms of this class give, and they give none. Give it there: the day here is not used.'
      : `What has built up is counted from ${fmtDate(first)}, which the first terms of this class give, at the rate of each day. The day here does not move it: if nothing was owed on ${fmtDate(from)} any more, correct the day in those terms.`,
  );
}

const ADDED_TO_WHAT_IS_OWED = 'dividend_form.pik_accrete';

/** A dividend that is lost when it is not paid, and is never paid but added: the rules read the second. */
function lostOrAdded(r: Reading): void {
  const gives = r.own('cumulative') !== null || r.own('dividendForm') !== null;
  if (!gives || r.effective('cumulative') !== 'false' || !isSome(r.effective('dividendRate')))
    return;
  if (r.effective('dividendForm') !== ADDED_TO_WHAT_IS_OWED) return;
  r.say(
    'warning',
    'lost_or_added',
    'cumulative',
    `"${labelOf('cumulative')}" says no, so a dividend that is not paid is lost, and "${labelOf('dividendForm')}" is ${r.choice(ADDED_TO_WHAT_IS_OWED)}, which adds each one to what is owed. A sale counts them as added. Correct one of the two.`,
  );
}

/** One common share for how many, or at what price: one of the two, wherever the other was stated. */
function conversion(r: Reading): void {
  const [price, ratio] = [r.terms.conversionPrice ?? null, r.terms.conversionRatio ?? null];
  if (price !== null && ratio === null) r.terms.conversionRatio = null;
  if (ratio !== null && price === null) r.terms.conversionPrice = null;
  const given = (['conversionPrice', 'conversionRatio'] as const).find((f) => r.own(f) !== null);
  const isShared = onlyShares(r);
  if (given !== undefined && r.own('convertible') === 'false') {
    const says = `"${labelOf('convertible')}" says no, and a ${inSentence(given)} is given.`;
    if (!isShared) r.say('error', 'not_convertible', given, `${says} Correct one of the two.`);
    else if (given === 'conversionPrice')
      r.say(
        'error',
        'not_convertible',
        given,
        `${says} This class shares in what is left all the same: give as how many common shares each of its own counts under "${labelOf('conversionRatio')}" instead.`,
      );
  }
  if (isShared && ratio !== null)
    r.say(
      'note',
      'ratio_to_share',
      'conversionRatio',
      'This class does not convert, so its ratio is read as how many common shares each of its own counts as while it shares in what is left.',
    );
  if (TYPES_OVER_A_CLASS.includes(r.type) && ratio !== null && !D(ratio).eq(1))
    // The rules count these by the shares they buy, so another ratio would be read as if it were one.
    r.say(
      'error',
      'counted_by_shares',
      'conversionRatio',
      `${named(r)} is counted by the shares it buys. Give those under "Shares held" and "Shares outstanding", the price of one share under "${labelOf('exercisePrice')}", and leave the conversion ratio out.`,
    );
  else if (price !== null && ratio !== null) priceAndRatio(r, price, ratio);
  else if (ratio !== null && D(ratio).gt(0) && D(ratio).lt(1))
    r.say(
      'warning',
      'ratio_below_one',
      'conversionRatio',
      `One share ${isShared ? 'counts as' : 'converts into'} ${D(ratio).toFixed()} of a common share. If it is one common share that takes that many of these, write ${short(D('1').div(ratio))}.`,
    );
}

/**
 * Whether a class shares in what is left and is never converted: its documents still say as how
 * many common shares each of its own counts, and the ratio is the term that holds it (docs/08 15.7).
 */
const onlyShares = (r: Reading): boolean =>
  r.effective('convertible') === 'false' &&
  SHARES_IN_WHAT_IS_LEFT.includes(r.effective('participation'));

/** A price and a ratio on one row say one thing twice: they are held against what the class was issued at. */
function priceAndRatio(r: Reading, price: string, ratio: string): void {
  const onStated = r.effective('preferenceBase') === ON_STATED_AMOUNT;
  const numerator = r.effective(onStated ? 'statedAmount' : 'issuePrice');
  if (D(price).lte(0) || D(ratio).lte(0)) return;
  if (numerator === null)
    return r.say(
      'error',
      'price_or_ratio',
      'conversionRatio',
      `A conversion price and a conversion ratio are both given, and there is no ${onStated ? 'stated amount' : 'issue price'} to hold one against the other. Give that, or leave one of the two out.`,
    );
  const follows = short(D(numerator).div(price));
  if (!agree(numerator, price, ratio))
    return r.say(
      'error',
      'price_or_ratio',
      'conversionRatio',
      `The conversion price and the ratio do not agree: ${fmtPerShare(numerator)} over ${fmtPerShare(price)} is ${follows}, and the ratio says ${D(ratio).toFixed()}. Correct one of the two, or leave it out.`,
    );
  r.terms.conversionRatio = null;
  r.say(
    'note',
    'ratio_from_price',
    'conversionRatio',
    `The conversion price is kept, and the ratio follows from it: ${follows}.`,
  );
}

/** What the class cannot be worked out without: said while nobody has given it, never filled in. */
function missing(r: Reading): void {
  const absent = (field: SecurityTermField): boolean => r.effective(field) === null;
  const times = r.effective('preferenceMultiple');
  if (r.type === SECURITY_TYPE.preferred && times === null)
    r.say(
      'warning',
      'no_preference',
      'preferenceMultiple',
      'This class is preferred, and no liquidation preference is given. Give it, or 0 when it has none: until then nobody can say what each class receives in a sale.',
    );
  if (NOTE_TYPES.includes(r.type)) noteRepaid(r, times);
  const rate = r.effective('dividendRate');
  if (CLAIM_TYPES.includes(r.type) && isSome(rate) && absent('dividendForm'))
    r.say(
      'warning',
      'rate_without_form',
      'dividendForm',
      'A rate is given, and not whether it is paid in cash, in shares, or added to what is owed. Until then what has built up is not worked out.',
    );
  if (
    CLAIM_TYPES.includes(r.type) &&
    isSome(rate) &&
    PAID_IN_SHARES.has(r.effective('dividendForm')) &&
    r.effective('compounding') === NOT_COMPOUNDED
  )
    r.say(
      'warning',
      'paid_how_often',
      'compounding',
      `A dividend paid in shares is paid every so often, and ${r.choice(NOT_COMPOUNDED)} does not say how often. Choose that here: once the shares are counted again, a sale of the company is not worked out without it.`,
    );
  if (
    (r.type === SECURITY_TYPE.warrant || r.type === SECURITY_TYPE.option) &&
    absent('exercisePrice')
  )
    r.say(
      'warning',
      'no_exercise_price',
      'exercisePrice',
      `${named(r)} has an exercise price, and none is given. Until then what it is worth in a sale is not worked out.`,
    );
  if (
    CONVERTING_TYPES.includes(r.type) &&
    r.effective('convertible') === 'true' &&
    absent('conversionPrice') &&
    absent('conversionRatio')
  )
    r.say(
      'warning',
      'no_conversion_terms',
      'conversionRatio',
      'The class converts, and neither a conversion price nor a ratio is given. Until then what it converts into is not worked out.',
    );
  if (onlyShares(r) && absent('conversionRatio'))
    r.say(
      'warning',
      'no_ratio_to_share',
      'conversionRatio',
      `This class shares in what is left and does not convert, and nothing says as how many common shares each of its own counts. Give that under "${labelOf('conversionRatio')}", 1 when it counts as one: until then nobody can say what each class receives in a sale.`,
    );
}

/**
 * What a note is owed is its face amount and its interest, so a sale repays it a multiple of both
 * (docs/08 rule 15.7). A multiple of the face amount alone is the same when it is one, or when there
 * is no interest; else it is asked about.
 */
function noteRepaid(r: Reading, times: Text): void {
  if (times === null || D(times).isZero())
    return r.say(
      'warning',
      'no_preference',
      'preferenceMultiple',
      `This is a note, and ${times === null ? 'nothing says what it is repaid in a sale' : 'a liquidation preference of 0 says that it is repaid nothing in a sale'}. Give 1 when that is its face amount and its interest once: until then nobody can say what each class receives.`,
    );
  const [base, rate] = [r.effective('preferenceBase'), r.effective('dividendRate')];
  const about = (message: string): void =>
    r.say('warning', 'note_on_its_face', 'preferenceBase', message);
  if (base === ON_STATED_AMOUNT)
    return about(
      'A note is repaid its face amount and its interest, and this one is repaid a stated amount. It is kept as it is given, and a sale of the company is not worked out with it.',
    );
  if (base === ON_BOTH || D(times).eq(1) || (rate !== null && D(rate).isZero())) return;
  const owed = `A note is owed its face amount and its interest, and this one is repaid ${D(times).toFixed()}x`;
  about(
    base === null
      ? `${owed}. Say what that is on: ${r.choice(ON_BOTH)}, or ${r.choice(ON_ISSUE_PRICE)} when its interest is paid on top. Until then nobody can say what each class receives in a sale.`
      : `${owed} its face amount. If that is on both, choose ${r.choice(ON_BOTH)}. With the interest on top a sale of the company is not worked out.`,
  );
}

/** A term that counts for another type of class is kept and counts for nothing: most often the type is the slip. */
function ofAnotherType(r: Reading): void {
  if (r.type === SECURITY_TYPE.other) return;
  const unused = SECURITY_TERM_FIELDS.filter((field) => {
    const value = r.given.stated[field] ?? null;
    // "None", "No" and nought say that there is none, which is true of any class.
    const says = value !== null && !SAYS_NONE.has(value) && !/^0(?:\.0+)?$/.test(value);
    // One for one is what an option over a class is counted as.
    if (field === 'conversionRatio' && TYPES_OVER_A_CLASS.includes(r.type)) return false;
    // What a note is repaid instead of its face amount has its own words.
    if (field === 'statedAmount' && NOTE_TYPES.includes(r.type)) return false;
    if (!says || TRUE_OF_ANY.has(field)) return false;
    return bookField('security', field)?.forTypes?.includes(r.type) === false;
  });
  const [first] = unused;
  if (first === undefined) return;
  const [is, count, it] = unused.length === 1 ? ['is', 'counts', 'It'] : ['are', 'count', 'They'];
  r.say(
    'warning',
    'term_of_another_type',
    first,
    `The type of this class is ${r.choice(r.type)}, and ${joinList(unused.map(inSentence))} ${count} for another type. ${it} ${is} kept, and ${count} for nothing in a sale. Correct the type if it is another.`,
  );
}

export const isSome = (figure: Text | undefined): boolean =>
  figure !== null && figure !== undefined && !D(figure).isZero();

const CAPPED = 'participation.capped';
const CHOSEN = 'dividend_form.election';
const NOT_COMPOUNDED = 'compounding.none';
/** What a dividend that may be paid in shares is called. */
export const PAID_IN_SHARES: ReadonlySet<Text> = new Set(['dividend_form.pik_shares', CHOSEN]);
const ON_ISSUE_PRICE = 'preference_base.issue_price';
const ON_BOTH = 'preference_base.issue_price_and_accrued';
const ON_STATED_AMOUNT = 'preference_base.stated_amount';
const SAYS_NONE: ReadonlySet<string> = new Set([
  'false',
  'participation.none',
  'anti_dilution.none',
  'compounding.none',
  'accrued_on_conversion.forfeited',
]);

/** What says something true of a class of any type: a rank puts common last, a preferred can have a day it is redeemed. */
const TRUE_OF_ANY: ReadonlySet<SecurityTermField> = new Set([
  'issuePrice',
  'seniorityRank',
  'maturityDate',
  'votesPerShare',
]);

/** Half of the last place a figure is written to: what it may be off by. */
function halfAPlace(value: string, least: number): string {
  const places = Math.max(value.split('.')[1]?.length ?? 0, least);
  return `0.${'0'.repeat(places)}5`;
}

/** Whether a price and a ratio can both be right, each rounded as it is written. */
function agree(numerator: string, price: string, ratio: string): boolean {
  const [offPrice, offRatio] = [halfAPlace(price, 2), halfAPlace(ratio, 0)];
  const lowest = D(numerator).div(D(price).plus(offPrice));
  const below = D(price).minus(offPrice);
  if (D(ratio).plus(offRatio).lt(lowest)) return false;
  return below.lte(0) || D(ratio).minus(offRatio).lte(D(numerator).div(below));
}

/** The type with its article, at the head of a sentence. */
const named = (r: Reading): string => {
  const type = r.given.label(r.type).toLowerCase();
  return `${/^[aeiou]/.test(type) ? 'An' : 'A'} ${type}`;
};

/** A ratio to four places, without the zeros behind it. */
const short = (ratio: ReturnType<typeof D>): string => ratio.toDecimalPlaces(4).toFixed();

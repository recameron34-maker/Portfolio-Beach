import {
  costPerShare,
  D,
  figuresAsTheyTravel,
  holdingsOnDate,
  isStatedTotal,
  latestStatement,
  SECURITIES_TERMS,
  sharesOutstanding,
  summarizeFlows,
  ZERO,
} from '@pb/calc';
import type {
  CapitalEvent,
  CostInput,
  CostResult,
  Decimal,
  DecimalInput,
  PurchasePrice,
  RecordLacking,
  SecuritiesTerm,
  WaterfallStackInput,
} from '@pb/calc';
import type { Principal } from '@pb/adapters';
import { SECURITIES_READ_ROLES } from '@pb/contracts';
import type { ClassHeld } from '@pb/contracts';
import type { CapitalTableRecord, PositionSecurityRecords, SecurityRightRow } from '@pb/db';
import { hasExpired, NOTE_TYPES } from '@pb/validation';
import { positionFigures, typedFlows } from '../portfolio/metrics.js';
import type { DatedPosition } from '../portfolio/metrics.js';
import {
  interestConverts,
  noteLacks,
  onOrBefore,
  owedInCashSince,
  repaidByNoRule,
  termsOnDate,
} from './terms.js';
import type { ClassTerms } from './terms.js';

/*
 * A position's securities records as the rules of docs/08 section 15 read them on a date (decision
 * 0035, slice S9; decision 0041, D21). The rows come from the queries of @pb/db, Current versions
 * only, and @pb/calc works every figure out. What is done here is what a record leaves to its
 * reader:
 *
 * - The terms in effect, and what their own words settle (terms.ts).
 * - The counts. A row of the sheet counts one class on one day, so the table the rules read is put
 *   together from the latest count of each class. It is the whole company only when a person said
 *   that these are all the classes and each of them has a count.
 * - Dividends paid in shares. A count holds those paid by its day, so only what is earned after it is
 *   still owed; and shares paid to us after it say that it is a count of too few.
 * - What has expired. A sheet says until when a warrant or an option can be exercised and has no
 *   line for the day it was not, so from the day after there are none of it in a sale.
 * - Notes. A sheet counts them by the note and the rules by what they are owed, so their counts go
 *   in at the face amount of one note and the answers come back by the note.
 */

type Table = WaterfallStackInput['tables'][number];

const ON_ISSUE_PRICE = 'preference_base.issue_price';
const SHARES_IN_FULL = 'participation.full';
/** The forms of a dividend that is paid in more of the class, always or when that is chosen. */
const PAID_IN_SHARES: readonly (string | null)[] = [
  'dividend_form.pik_shares',
  'dividend_form.election',
];
/** The same dividend as an event of the company, and as a change to what we hold. */
const ISSUED_AS_DIVIDEND = 'capital_event_kind.pik_shares';
const RECEIVED_AS_DIVIDEND = 'movement_kind.pik_shares';
const PAID_OUT = 'capital_event_kind.dividend_paid';

const given = <T>(value: T | null | undefined): value is T => value !== null && value !== undefined;
const isNought = (value: string | null): boolean => value !== null && D(value).isZero();
const isSome = (value: string | null): boolean => value !== null && !D(value).isZero();

/** Whether a person reads classes at all: another role is told nothing of them, not that there are none. */
export const readsClasses = ({ roles }: Pick<Principal, 'roles'>): boolean =>
  SECURITIES_READ_ROLES.some((role) => roles.includes(role));

/** Whether a person's word that the classes on record are all the company has still holds. */
export function wordOnClasses(
  records: Pick<PositionSecurityRecords, 'classes' | 'versions' | 'classList'>,
): {
  complete: boolean;
  addedSince: string[];
} {
  const said = records.classList;
  if (said === null) return { complete: false, addedSince: [] };
  const addedSince = records.classes
    .filter((cls) => records.versions.some((version) => version.classId === cls.id))
    .filter((cls) => !said.classIds.includes(cls.id))
    .map((cls) => cls.id);
  return { complete: said.isComplete && addedSince.length === 0, addedSince };
}

/** The counts of a company on a date, as one table the rules can roll. */
interface Counts {
  tables: Table[];
  /** The one record the counts come from; null when they come from several, or from none. */
  record: CapitalTableRecord | null;
  /** The day each class was counted. */
  countedOn: Map<string, string>;
  /** The classes in effect with no count by the date, or one of too few (`isOutgrown`). */
  withoutCount: string[];
  /** What an event that changes a count does not say, when that is why a class has none. */
  missing: RecordLacking[];
}

/** Whether nothing of a class is left on a date, by the last day its terms in effect give it. */
const isOver = ({ securityType, now }: ClassTerms, asOf: string): boolean =>
  hasExpired(securityType, now?.terms.expiryDate, asOf);

/** The last day by a date on which shares of a class were paid to us as a dividend. */
const lastPaidToUs = (
  { movements }: PositionSecurityRecords,
  classId: string,
  asOf: string,
): string | null =>
  movements
    .filter((m) => m.securityClassId === classId && m.movementKind === RECEIVED_AS_DIVIDEND)
    .map((m) => m.movementDate)
    .filter((day) => day <= asOf)
    .sort()
    .at(-1) ?? null;

/**
 * Whether a class has more shares than its latest count says: some were paid to us as a dividend
 * after it, so others were to every holder, and no issue on record since says how many.
 */
function isOutgrown(
  records: PositionSecurityRecords,
  events: readonly CapitalEvent[],
  counted: { classId: string; day: string },
  asOf: string,
): boolean {
  const { classId } = counted;
  const paid = lastPaidToUs(records, classId, asOf);
  const isIssued = events.some(
    (event) =>
      event.classId === classId &&
      event.eventKind === ISSUED_AS_DIVIDEND &&
      paid !== null &&
      paid <= event.eventDate &&
      event.eventDate <= asOf,
  );
  return paid !== null && counted.day < paid && !isIssued;
}

/**
 * The counts of the classes on a date: the latest of each, rolled to the day of the newest of them.
 * A table that says it is the whole company is read as it stands while it is the latest (rule
 * 15.5); after that it counts nothing of a class it could have listed and does not.
 */
function countsOnDate(
  records: PositionSecurityRecords,
  events: readonly CapitalEvent[],
  classes: readonly ClassTerms[],
  asOf: string,
): Counts {
  const tables = records.tables.filter(({ table }) => table.asOfDate <= asOf);
  const inEffect = classes.filter((cls) => cls.now !== null);
  const counts: Counts = {
    tables: [],
    record: null,
    countedOn: new Map(),
    withoutCount: [],
    missing: [],
  };
  const newest = tables.at(-1);
  // Nobody has to count what has expired.
  const isAsked = (cls: ClassTerms): boolean => !isOver(cls, asOf);
  if (newest === undefined)
    return { ...counts, withoutCount: inEffect.filter(isAsked).map((cls) => cls.id) };
  const day = newest.table.asOfDate;
  const tooFew = (classId: string, countedOn: string): boolean =>
    isOutgrown(records, events, { classId, day: countedOn }, asOf);
  if (
    newest.table.isComplete &&
    tables.at(-2)?.table.asOfDate !== day &&
    !newest.lines.some((line) => tooFew(line.securityClassId, day))
  ) {
    for (const line of newest.lines) counts.countedOn.set(line.securityClassId, day);
    const { asOfDate, isComplete, reservedUnissuedOptions } = newest.table;
    const lines = newest.lines.map((line) => ({
      classId: line.securityClassId,
      outstanding: line.outstanding,
    }));
    return {
      ...counts,
      record: newest,
      tables: [{ asOfDate, isComplete, reservedUnissuedOptions, lines }],
    };
  }

  const whole = tables.filter(({ table }) => table.isComplete).at(-1)?.table.asOfDate ?? null;
  const lines: { classId: string; outstanding: string }[] = [];
  for (const cls of inEffect) {
    let from: { day: string; outstanding: string } | null = null;
    // Nothing of a class the whole company's table could have listed and does not.
    if (whole !== null && onOrBefore(cls.days, whole) !== null) {
      from = { day: whole, outstanding: '0' };
    }
    for (const { table, lines: listed } of tables) {
      const line = listed.find((of) => of.securityClassId === cls.id);
      if (line !== undefined && (from === null || table.asOfDate >= from.day)) {
        from = { day: table.asOfDate, outstanding: line.outstanding };
      }
    }
    const one = from === null ? [] : [{ classId: cls.id, outstanding: from.outstanding }];
    const rolled = sharesOutstanding({
      asOf: day,
      tables: [
        {
          asOfDate: from?.day ?? day,
          isComplete: false,
          reservedUnissuedOptions: null,
          lines: one,
        },
      ],
      events,
    });
    const count = rolled.classes.find((row) => row.classId === cls.id);
    counts.missing.push(...rolled.missing);
    if (from === null || count === undefined) {
      if (isAsked(cls)) counts.withoutCount.push(cls.id);
      continue;
    }
    // A count of too few is still shown as what was counted that day, and nothing is made of it.
    if (tooFew(cls.id, from.day)) counts.withoutCount.push(cls.id);
    counts.countedOn.set(cls.id, from.day);
    lines.push({ classId: cls.id, outstanding: count.outstanding.toFixed() });
  }
  const known = whole !== null || wordOnClasses(records).complete;
  const isComplete = known && counts.withoutCount.length === 0;
  counts.tables = [{ asOfDate: day, isComplete, reservedUnissuedOptions: null, lines }];
  return counts;
}

/**
 * A dividend paid in shares as the rules read it. They count what is not yet issued from the latest
 * issue on record (rule 15.1), and a sheet has no line for one: it counts the class again, and says
 * how many of it we hold since. So a class is given an issue on the last of those days, of no
 * shares, since they are in the count. On the day the dividend starts, or before it, there is none.
 */
function issuedBy(
  records: PositionSecurityRecords,
  classes: readonly ClassTerms[],
  countedOn: ReadonlyMap<string, string>,
  asOf: string,
): CapitalEvent[] {
  return classes.flatMap(({ id, days }) => {
    const known = [countedOn.get(id), lastPaidToUs(records, id, asOf)].filter(given);
    const day = known.sort().at(-1);
    const start = days.find(({ terms }) => isSome(terms.dividendRate))?.terms.accrualStartDate;
    if (day === undefined || !given(start) || day <= start) return [];
    if (!days.some(({ terms }) => PAID_IN_SHARES.includes(terms.dividendForm))) return [];
    return [
      {
        key: `${id} as of ${day}`,
        eventDate: day,
        eventKind: ISSUED_AS_DIVIDEND,
        classId: id,
        shares: '0',
      },
    ];
  });
}

/**
 * Since when what a class pays in cash counts as owed in full (`owedInCashSince`): null once a
 * payment of it is on record, because the rules then take off what was paid.
 */
export const unpaidSince = (
  { events }: PositionSecurityRecords,
  { id, securityType, days }: ClassTerms,
  asOf: string,
): string | null =>
  events.some(
    (event) =>
      event.securityClassId === id && event.eventKind === PAID_OUT && event.eventDate <= asOf,
  )
    ? null
    : owedInCashSince(
        securityType,
        days.map(({ terms }) => terms),
        asOf,
      );

/** What counts the units of a class, and what is for each of them. */
const COUNTS = ['units', 'outstanding', 'ours', 'shares'] as const;
const FOR_EACH = ['perUnit', 'claim', 'ratio', 'kept', 'cap'] as const;
type OfUnits = { classId: string | null } & Partial<
  Record<(typeof COUNTS)[number] | (typeof FOR_EACH)[number], Decimal | null>
>;

/** A position's stack on a date as the rules read it, and their answers as the sheet counts. */
export interface StackOnDate {
  /** The records as the rules read them: notes by their face amount, and none of what has expired. */
  input: WaterfallStackInput;
  /** The same with every class by its units: what a holding, a count and a cost are read from. */
  byUnit: Omit<WaterfallStackInput, 'classes'>;
  classes: ClassTerms[];
  counts: Omit<Counts, 'tables'>;
  /** The rights that change who is paid what: said to, or not said, which is read as one that does. */
  rights: SecurityRightRow[];
  /** A row of an answer by the note, when its class is one of notes. */
  inUnits: <R extends OfUnits>(row: R) => R;
  /** What records lack, with what a note lacks beside what the rules name. */
  lacking: (missing: readonly RecordLacking[]) => RecordLacking[];
}

/** The Current records of a position on a date, as the inputs of rules 15.5 to 15.10. */
export function stackOn(
  records: PositionSecurityRecords,
  asOf: string,
  { leaveRightsOut = false }: { leaveRightsOut?: boolean } = {},
): StackOnDate {
  const classes = termsOnDate(records, asOf);
  const rights = records.rights.filter((right) => right.affectsWaterfall !== false);
  const face = new Map<string, Decimal>();
  const lacks = new Map<string, SecuritiesTerm[]>();
  for (const { id, securityType, now } of classes) {
    if (now === null || !NOTE_TYPES.includes(securityType)) continue;
    const own = noteLacks(securityType, now.terms);
    if (own.length > 0) lacks.set(id, own);
    const { originalIssuePrice } = now.terms;
    if (originalIssuePrice !== null) face.set(id, D(originalIssuePrice));
  }

  const events: CapitalEvent[] = records.events.map((e) => ({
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
  }));
  const movements = records.movements.map((m) => ({
    key: m.recordKey,
    classId: m.securityClassId,
    movementDate: m.movementDate,
    movementKind: m.movementKind,
    heldVia: m.heldVia,
    shares: m.shares,
    // A cost nobody gave: only the shares are counted here, and costOf says what is not known.
    cost: m.cost ?? '0',
  }));
  const vehicleInterests = records.vehicleInterests.map((v) => ({
    asOfDate: v.asOfDate,
    shareOfVehicle: v.shareOfVehicle,
  }));
  const { tables, ...counts } = countsOnDate(records, events, classes, asOf);

  const expired = new Set(classes.filter((cls) => isOver(cls, asOf)).map(({ id }) => id));
  /** A count of a class as the rules read it: of notes, what they are owed; none of what has expired. */
  const asRead = <T extends DecimalInput>(classId: string, count: T): T | Decimal => {
    const each = face.get(classId);
    if (expired.has(classId)) return ZERO;
    return each === undefined ? count : D(count).times(each);
  };
  return {
    input: {
      asOf,
      classes: classes.map(({ id, securityType, days }) => ({
        id,
        securityType,
        versions: days.map(({ terms }) => ({
          ...terms,
          // Where the ratio gave the price, the rules read the price: they take one or the other.
          ...(given(terms.conversionPrice) ? { conversionRatioStated: null } : {}),
          // A preference of nought is nought of anything, and the rules ask what it is on.
          ...(isNought(terms.preferenceMultiple) && terms.preferenceBase === null
            ? { preferenceBase: ON_ISSUE_PRICE }
            : {}),
          // A note repaid in a way no rule works out is given to them as one that shares in what is
          // left, which is a note they do not model either.
          ...(repaidByNoRule(securityType, terms)
            ? { saleRepaymentMultiple: terms.preferenceMultiple, participation: SHARES_IN_FULL }
            : {}),
          // A note that lacks what no rule asks for gives no figure: it is given up here on terms
          // the rules do ask for, and `lacking` names what is missing.
          ...(lacks.has(id) ? { saleRepaymentMultiple: null, convertible: null } : {}),
          // One whose interest does not convert with it is a note no rule converts.
          ...(NOTE_TYPES.includes(securityType) && interestConverts(securityType, terms) === false
            ? { saleConversionPrice: null }
            : {}),
          rights: rights
            .filter((right) => right.securityClassId === id)
            .map(() => ({ affectsWaterfall: !leaveRightsOut })),
        })),
      })),
      tables: tables.map((table) => ({
        ...table,
        lines: table.lines.map((line) => ({
          ...line,
          outstanding: asRead(line.classId, line.outstanding),
        })),
      })),
      events: [...events, ...issuedBy(records, classes, counts.countedOn, asOf)].map((event) => {
        const {
          classId,
          counterClassId: received,
          shares,
          counterShares,
          dividendPerShare,
        } = event;
        const each = given(classId) ? face.get(classId) : undefined;
        return {
          ...event,
          ...(given(classId) && given(shares) ? { shares: asRead(classId, shares) } : {}),
          ...(given(received) && given(counterShares)
            ? { counterShares: asRead(received, counterShares) }
            : {}),
          ...(each !== undefined && given(dividendPerShare)
            ? { dividendPerShare: D(dividendPerShare).div(each) }
            : {}),
        };
      }),
      movements: movements
        .filter((m) => !expired.has(m.classId))
        .map((m) => ({ ...m, shares: asRead(m.classId, m.shares) })),
      vehicleInterests,
    },
    byUnit: { asOf, tables, events, movements, vehicleInterests },
    classes,
    counts,
    rights,
    inUnits: (row) => {
      const each = given(row.classId) ? face.get(row.classId) : undefined;
      if (each === undefined || each.isZero()) return row;
      const changed: Partial<OfUnits> = {};
      for (const key of COUNTS) {
        const count = row[key];
        if (given(count)) changed[key] = count.div(each);
      }
      for (const key of FOR_EACH) {
        const figure = row[key];
        if (given(figure)) changed[key] = figure.times(each);
      }
      return { ...row, ...changed };
    },
    lacking: (missing) =>
      missing.map((row) => {
        const own = row.record === 'class' ? lacks.get(row.key) : undefined;
        const cls = classes.find(({ id }) => id === row.key);
        const terms = cls?.now?.terms;
        if (own === undefined || terms === undefined) return row;
        const givenUp = (term: SecuritiesTerm): boolean =>
          ((term === 'saleRepaymentMultiple' || term === 'convertible') && given(terms[term])) ||
          (term === 'saleRepaymentMultiple' && repaidByNoRule(cls?.securityType ?? '', terms));
        const named = [...row.terms.filter((term) => !givenUp(term)), ...own];
        return { ...row, terms: SECURITIES_TERMS.filter((term) => named.includes(term)) };
      }),
  };
}

/** What is held of each class on a date: what a line beside the position's other facts says. */
export function classesHeld(records: PositionSecurityRecords, asOf: string): ClassHeld[] {
  const { byUnit, classes } = stackOn(records, asOf);
  const held = new Map(holdingsOnDate(byUnit).classes.map((row) => [row.classId, row.held]));
  const names = new Map(records.classes.map((cls) => [cls.id, cls.shortName]));
  return classes
    .filter((cls) => cls.days.length > 0)
    .map(({ id, securityType, now }) => ({
      classId: id,
      shortName: names.get(id) ?? '',
      securityType,
      terms:
        now === null
          ? null
          : {
              originalIssuePrice: now.terms.originalIssuePrice,
              seniorityRank: now.terms.seniorityRank,
            },
      held: figuresAsTheyTravel(held.has(id) ? (held.get(id) ?? null) : ZERO),
    }));
}

/** A purchase and a holding as costPerShare gives them, where a cost may not be on record. */
type Costs<R extends string> = Omit<CostResult<R>, 'purchases' | 'reason' | 'valueToCostReason'> & {
  purchases: (Omit<PurchasePrice, 'cost' | 'pricePaid' | 'restatedPrice'> & {
    cost: Decimal | null;
    pricePaid: Decimal | null;
    restatedPrice: Decimal | null;
  })[];
  reason: CostResult<R>['reason'] | 'cost_not_recorded';
  valueToCostReason: CostResult<R>['valueToCostReason'] | 'cost_not_recorded';
};

/**
 * Rule 15.10 for a class, whose purchases may not all say what they cost: the ones that do keep
 * their price, and what the shares held cost is not known while one of them does not say.
 */
export function costOf<R extends string>(
  records: PositionSecurityRecords,
  stack: StackOnDate,
  classId: string,
  valuePerShare: CostInput<R>['valuePerShare'],
): Costs<R> {
  const { asOf, movements, events, vehicleInterests } = stack.byUnit;
  const answer = costPerShare<R>({
    asOf,
    classId,
    movements,
    events,
    vehicleInterests,
    valuePerShare,
  });
  const silent = new Set(
    records.movements
      .filter((m) => m.securityClassId === classId && m.movementDate <= asOf && m.cost === null)
      .map((m) => m.recordKey),
  );
  if (silent.size === 0) return answer;
  const why = answer.reason ?? 'cost_not_recorded';
  return {
    ...answer,
    purchases: answer.purchases.map((purchase) =>
      silent.has(purchase.key)
        ? { ...purchase, cost: null, pricePaid: null, restatedPrice: null }
        : purchase,
    ),
    cost: null,
    averageCost: null,
    valueToCost: null,
    reason: why,
    valueToCostReason: why,
  };
}

/** What our shares of every class cost in all, null while one of them does not say; none is 0. */
export function costHeld(records: PositionSecurityRecords, stack: StackOnDate): Decimal | null {
  let cost: Decimal | null = ZERO;
  for (const { id } of stack.classes) {
    const held = costOf(records, stack, id, { value: null, reason: 'no_locked_mark' });
    if (held.reason === 'no_shares_held') continue;
    cost = held.cost === null || cost === null ? null : cost.plus(held.cost);
  }
  return cost;
}

/**
 * What our shares cost beside what the position has at cost by its own record, while the two are
 * apart (docs/08 rule 15.10): what the latest schedule or capital account says is left, with what
 * was paid in since, else what was paid in. Money that came back takes some of the cost with it
 * and nobody says how much, so nothing is said after it. A statement may count a payment made
 * after its day (rule 18.2), so its cost is held against ours without the later ones as well.
 */
export function costBeside(
  records: PositionSecurityRecords,
  stack: StackOnDate,
  position: DatedPosition,
): { classes: Decimal; onRecord: Decimal; statedOn: string | null } | null {
  const { asOf } = stack.byUnit;
  const holds = holdingsOnDate(stack.byUnit).classes.some(({ held }) => held?.gt(ZERO) === true);
  const classes = costHeld(records, stack);
  if (!holds || classes === null) return null;
  const said = latestStatement(position.statements, asOf, ({ cost }) => cost !== null);
  if (said === null) {
    const { invested, distributions } = positionFigures(position, asOf);
    if (invested === null || distributions === null || !D(distributions).isZero()) return null;
    const onRecord = D(invested);
    return isStatedTotal(onRecord, classes) ? null : { classes, onRecord, statedOn: null };
  }
  const since = summarizeFlows(
    typedFlows(position.flows).filter(({ date }) => said.asOf < date && date <= asOf),
  );
  if (!since.distributions.isZero()) return null;
  const stated = D(said.cost ?? ZERO);
  const onRecord = stated.plus(since.contributions);
  return [stated, onRecord].some((cost) => isStatedTotal(cost, classes))
    ? null
    : { classes, onRecord, statedOn: said.asOf };
}

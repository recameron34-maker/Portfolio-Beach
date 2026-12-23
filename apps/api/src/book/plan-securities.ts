import type { BookKind } from '@pb/contracts';
import {
  bookField,
  CLAIM_TYPES,
  hasExpired,
  normalizeName,
  NOTE_TYPES,
  SECURITY_TYPE,
} from '@pb/validation';
import { fmtDate } from '../common/dates.js';
import { inItsCurrency } from '../common/format.js';
import { owedInCashSince } from '../securities/terms.js';
import { isEquity } from './finish.js';
import { linkFigure } from './holders.js';
import { listNames } from './links.js';
import { FIRST_ON_RECORD, factNow, finding, hasError, holderName } from './model.js';
import type { DraftRow, Facts, Position, TermsOnRecord } from './model.js';
import { afterItEnded, beforeItBegan } from './plan-positions.js';
import { sameRecord } from './plan-stated.js';
import type { KindPlanner, Plan } from './plan.js';
import { classesOf, everyClassLookup, typeOfClass } from './security-classes.js';
import type { ClassHere, PositionClasses } from './security-classes.js';
import { readClass, saidOf } from './security-days.js';
import type { ClassRead } from './security-days.js';
import { columnsOfTerms, isSome } from './security-terms.js';

/*
 * A class of shares or notes of a company, as a row of the book gives it (decision 0041, D21): what
 * it entitles to from a day on, what one investment of ours holds of it, and how many shares there
 * are. The record is that version of its terms: a row for a later day is the next one, and the same
 * row again changes nothing. A class of which none is ours is taken in too, because it stands
 * before us or after us in a sale.
 */

export const SECURITY_PLANNERS = {
  security: { link: linkSecurity, compare: compareSecurity, settle: settleSecurities },
} satisfies Partial<Record<BookKind, KindPlanner>>;

/** As long as a name of the book, and as the column of the class keeps it. */
const LONGEST_NAME = 300;

/* ---- Whose class, and from which day ---- */

function linkSecurity(plan: Plan, row: DraftRow): void {
  plan.notYet(row, 'termsFrom');
  linkFigure(plan, row, row.values.termsFrom ?? null);
  isOfCompany(row);
}

/** Classes are those of a company that one of our vehicles holds itself; the row is told otherwise. */
export function isOfCompany(row: DraftRow): void {
  const { subject } = row;
  if (subject?.kind === 'commitment')
    finding(
      row,
      'error',
      'not_a_company',
      `${holderName(subject)} is a commitment to a fund. Classes of shares are kept for a company that one of our vehicles holds itself.`,
      (row.values.company ?? null) === null ? 'investmentNumber' : 'company',
    );
  else if (subject?.kind === 'investment' && !isEquity(subject))
    finding(
      row,
      'error',
      'is_loan',
      `${holderName(subject)} is a loan, and a loan has no classes of shares. If it is an investment in the company's shares, correct its deal type first.`,
      (row.values.company ?? null) === null ? 'investmentNumber' : 'company',
    );
}

/** The investment whose classes a row is about; null when they cannot be read, for which the row has the reason. */
export function classesFor(plan: Plan, row: DraftRow, what: string): PositionClasses | null {
  const { subject } = row;
  if (row.done || subject?.kind !== 'investment' || !isEquity(subject)) return null;
  // Only the place is held against the record here: a day may be put right.
  const place = { what, date: '', field: 'company', held: '' };
  return sameRecord(plan, row, place) ? classesOf(plan, subject) : null;
}

function compareSecurity(plan: Plan, row: DraftRow): void {
  const classes = classesFor(plan, row, 'class');
  const here = classes === null ? null : classOf(plan, row, classes);
  if (classes === null || here === null) return;
  here.rows.push(row);
  if (!here.cls.onRecord) row.opens.add(here.cls);
  plan.fact(row, here.cls, 'securityType', { firm: true });
  isOver(plan, row, here);
  const own = dayOf(plan, row, here);
  row.figure = own?.id ?? null;
  row.figureIsNew = own === null;
}

/** A last day that has passed is kept as it is given, and the row says what a sale makes of it. */
function isOver(plan: Plan, row: DraftRow, { cls }: ClassHere): void {
  const last = row.values.expiryDate ?? null;
  if (!hasExpired(typeOfClass(cls), last, plan.input.today)) return;
  finding(
    row,
    'warning',
    'has_expired',
    `The last day of ${cls.name}, ${fmtDate(last ?? '')}, has passed: a sale of the company after it pays nothing for them. If that day was moved, give the new one. Shares that were bought with them are counted in the class they are of.`,
    'expiryDate',
  );
}

/** Whether a name can stand for a class. */
export function isClassName(row: DraftRow, name: string): boolean {
  const problem =
    name.length > LONGEST_NAME
      ? `The name of the class is longer than ${LONGEST_NAME} characters.`
      : normalizeName(name) === ''
        ? `${name} holds no letter and no digit, so it names no class.`
        : null;
  if (problem !== null) finding(row, 'error', 'class_name', problem, 'securityClass');
  return problem === null;
}

/** The class of a row: the one its form changes, the one of that name, or one that it opens. */
function classOf(plan: Plan, row: DraftRow, classes: PositionClasses): ClassHere | null {
  const own = row.recordId === null ? undefined : classes.ofTerms(row.recordId)?.here;
  const name = row.values.securityClass ?? null;
  if (name === null || !isClassName(row, name)) return own ?? null;
  const named = classes.named(name);
  if (own !== undefined) {
    if (named !== null && named !== own)
      finding(
        row,
        'error',
        'class_name',
        `${named.cls.name} is another class of ${holderName(classes.position)}. Give this one a name of its own.`,
        'securityClass',
      );
    else if (row.given.has('securityClass')) plan.fact(row, own.cls, 'securityClass');
    return own;
  }
  const here = named ?? classes.open(name);
  // What a new class is called is said by whichever row opens it, as the first one writes it.
  if (!here.cls.onRecord) plan.fact(row, here.cls, 'securityClass', { after: here.cls.name });
  if (named === null) opensClass(row, classes, here);
  return here;
}

/** What a row that opens a class is told: a class it may well be, and that the list of them grows. */
function opensClass(row: DraftRow, classes: PositionClasses, { cls }: ClassHere): void {
  const type = row.values.securityType ?? '';
  const close = classes
    .closeTo(cls.name)
    .filter((other) => (typeOfClass(other.cls) || type) === type)
    .map((other) => other.cls.name);
  if (close.length > 0)
    finding(
      row,
      'warning',
      'close_name',
      `${holderName(classes.position)} has ${listNames(close)}. ${cls.name} is added as another class: if it is the same one, write its name as it is there.`,
      'securityClass',
    );
  if (classes.saidToBeAll)
    finding(
      row,
      'note',
      'class_list_ends',
      `Somebody said that every class of this company was on record. ${cls.name} is a new one, so say it again on the Securities tab once all of them are.`,
      'securityClass',
    );
}

/** The version of the terms a row is about, once its day is known; null for one that is not on record. */
function dayOf(plan: Plan, row: DraftRow, here: ClassHere): TermsOnRecord | null {
  const terms = here.on?.terms ?? [];
  const date = row.values.termsFrom ?? null;
  const isSaid = row.given.has('termsFrom') && date !== null;
  if (row.recordId !== null) {
    const own = terms.find(({ id }) => id === row.recordId) ?? null;
    if (date === null)
      finding(
        row,
        'error',
        'missing',
        `Give the day from which these terms hold.${own === null ? '' : ` On record it is ${fmtDate(own.from)}.`}`,
        'termsFrom',
      );
    else if (own !== null) mayMove(row, terms, own, date);
    return own;
  }
  if (isSaid) return terms.find(({ from }) => from === date) ?? null;
  const { position } = here.cls;
  const began = factNow(position, 'entryDate');
  const known = terms.find(({ from }) => from === began) ?? terms[0] ?? null;
  const day = known?.from ?? began;
  row.values.termsFrom = day;
  if (day === null)
    finding(
      row,
      'error',
      'missing',
      `Give the day from which these terms hold: ${holderName(position)} has no investment date yet to take in its place. Add that date, or the cash of the investment, and it is used.`,
      'termsFrom',
    );
  else
    finding(
      row,
      'note',
      'terms_from_taken',
      known !== null
        ? `No day is given: this is read as the terms from ${fmtDate(day)}, which are on record.`
        : factNow(position, 'entryDateBasis') === FIRST_ON_RECORD
          ? `No day is given: ${fmtDate(day)} is used, the earliest date known for the investment.`
          : `No day is given: the investment date is used, ${fmtDate(day)}.`,
      'termsFrom',
    );
  return known;
}

/** The day of a record is put right within its place in the row of days: past another one it is no correction. */
function mayMove(
  row: DraftRow,
  terms: readonly TermsOnRecord[],
  own: TermsOnRecord,
  date: string,
): void {
  const [first, last] = own.from < date ? [own.from, date] : [date, own.from];
  const other = terms.find((t) => t !== own && t.from >= first && t.from <= last);
  if (other === undefined) return;
  finding(
    row,
    'error',
    'day_taken',
    other.from === date
      ? `The record has terms of this class from ${fmtDate(date)} already. Change those in their own form.`
      : `The record has other terms of this class from ${fmtDate(other.from)}, between the two days. Add the terms from ${fmtDate(date)} as new ones, and leave these as they are.`,
    'termsFrom',
  );
}

/* ---- What it would change ---- */

/** The classes are read once every row is compared: a class may convert into one that a later row opens. */
function settleSecurities(plan: Plan): void {
  for (const classes of everyClassLookup(plan)) {
    const read = new Map(classes.all.map((here) => [here, settleClass(plan, classes, here)]));
    for (const here of classes.all) {
      sideBySide(classes, here, read);
      owedInCash(plan, here, read);
    }
  }
}

/** The label of a code of any list. */
const labelIn =
  (plan: Plan) =>
  (code: string): string =>
    plan.input.record.lists.get(code.split('.')[0] ?? '')?.find((t) => t.code === code)?.label ??
    code;

/**
 * Reads the rows of a class as they stand together. The first by its day that cannot be read is
 * told why and left out, and the others are read again as if it were not there.
 */
function settleClass(plan: Plan, classes: PositionClasses, here: ClassHere): ClassRead {
  const { taking } = plan.input;
  let rows = here.rows.filter((row) => !hasError(row) && (taking?.has(row.no) ?? true));
  for (;;) {
    const read = readClass(classes, here, rows, labelIn(plan));
    const tell = (row: DraftRow): void => {
      const said = (message: string): string =>
        inItsCurrency(message, row.currency ?? plan.input.currency);
      for (const { severity, code, message, field } of read.found.get(row)?.told ?? [])
        finding(row, severity, code, said(message), field);
    };
    const failing = byDay(rows).find((row) =>
      read.found.get(row)?.told.some(({ severity }) => severity === 'error'),
    );
    if (failing !== undefined) {
      tell(failing);
      rows = rows.filter((row) => row !== failing);
      continue;
    }
    for (const [row, { changes, writes, needs, worked }] of read.found) {
      tell(row);
      row.changes.push(...changes);
      row.writes.push(...writes);
      for (const cls of needs) row.needs.add(cls);
      Object.assign(row.values, worked);
      withinTheHolding(row, here.cls.position);
    }
    return read;
  }
}

const byDay = (rows: readonly DraftRow[]): DraftRow[] => {
  const dayOfRow = (row: DraftRow): string => row.values.termsFrom ?? '';
  return [...rows].sort((a, b) =>
    dayOfRow(a) === dayOfRow(b) ? a.no - b.no : dayOfRow(a) < dayOfRow(b) ? -1 : 1,
  );
};

/** What a row says of a dividend or an interest that is paid in cash. */
const PAYS_BY = ['dividendRate', 'cumulative', 'dividendForm', 'formUnlessChosen', 'accruesFrom'];

/**
 * A dividend or an interest that is paid in cash and stays owed until it is. No row says that it was
 * paid, so a sale would pay it a second time: whoever gives its terms is asked up to when it was.
 */
function owedInCash(plan: Plan, here: ClassHere, reads: ReadonlyMap<ClassHere, ClassRead>): void {
  const { found = new Map<DraftRow, unknown>(), inEffect = [] } = reads.get(here) ?? {};
  const row = byDay([...found.keys()])
    .filter(({ values }) => PAYS_BY.some((field) => (values[field] ?? null) !== null))
    .at(-1);
  const type = typeOfClass(here.cls);
  const days = inEffect.map(({ from, terms }) => ({
    ...columnsOfTerms(terms),
    effectiveFrom: from,
  }));
  const since = owedInCashSince(type, days, plan.input.today);
  if (row === undefined || since === null) return;
  const first = inEffect.find(({ terms }) => isSome(terms.dividendRate));
  const field = 'accruesFrom';
  const label = bookField('security', field)?.label ?? field;
  const there =
    first === undefined || first.from === row.values.termsFrom
      ? ''
      : ` in the terms from ${fmtDate(first.from)}`;
  // Where it was added to what is owed first, the day it accrues from holds the years of that too.
  const asks =
    first?.terms.accruesFrom === since
      ? ` If it was paid since, give the last day it was paid up to under "${label}"${there}.`
      : '';
  finding(
    row,
    'warning',
    'owed_in_cash',
    `This ${NOTE_TYPES.includes(type) ? 'interest' : 'dividend'} is paid in cash, and a payment of it has no place in this sheet: a sale counts all of it since ${fmtDate(since)} as still owed.${asks}`,
    field,
  );
}

/** Shares held before the investment began, or after it ended, are more often a slip in a date. */
function withinTheHolding(row: DraftRow, position: Position): void {
  const { termsFrom = null, sharesHeld = null } = row.values;
  if (termsFrom === null || sharesHeld === null || /^[0.]+$/.test(sharesHeld)) return;
  beforeItBegan(row, position, termsFrom, 'termsFrom');
  afterItEnded(row, position, { date: termsFrom, field: 'termsFrom', what: 'figure' });
}

/* ---- Who is paid first ---- */

/** The types that are paid before the common shares, in the order of their rank. */
const isRanked = (here: ClassHere): boolean => CLAIM_TYPES.includes(typeOfClass(here.cls));

const inEffectOn = (read: ClassRead | undefined, date: string): Facts | null =>
  read?.inEffect.filter(({ from }) => from <= date).at(-1)?.terms ?? null;

/** What is lent to the company. A SAFE is not: it becomes shares, and stands beside them. */
const LOANS: readonly string[] = [SECURITY_TYPE.loanNote, SECURITY_TYPE.convertibleNote];
const isLoan = (here: ClassHere): boolean => LOANS.includes(typeOfClass(here.cls));
const givesRank = (row: DraftRow): boolean => (saidOf(row, 'seniorityRank') ?? null) !== null;

/**
 * Shares that are paid before a loan: ranks that were counted from the last one paid look like
 * that, and each class would get what another is owed. Said once, on the last row to give a rank.
 */
function paidBeforeLoan(
  row: DraftRow,
  here: ClassHere,
  others: readonly ClassHere[],
  rankOf: (of: ClassHere) => string | null | undefined,
): void {
  const mine = rankOf(here) ?? null;
  if (mine === null || !givesRank(row)) return;
  const turned = others.filter((other) => {
    const theirs = rankOf(other) ?? null;
    if (theirs === null || isLoan(other) === isLoan(here)) return false;
    if (other.rows.some((after) => after.no > row.no && !hasError(after) && givesRank(after)))
      return false;
    const [loan, share] = isLoan(here) ? [mine, theirs] : [theirs, mine];
    return Number(share) < Number(loan);
  });
  if (turned.length === 0) return;
  const [loans, shares] = isLoan(here) ? [[here], turned] : [turned, [here]];
  const names = (of: readonly ClassHere[]): string => listNames(of.map(({ cls }) => cls.name));
  finding(
    row,
    'warning',
    'shares_before_loan',
    `By these ranks ${names(shares)} ${shares.length === 1 ? 'is' : 'are'} paid in a sale before ${names(loans)}, and a loan is usually repaid before any share: 1 is paid first. If the ranks were counted from the last, turn them round.`,
    'seniorityRank',
  );
}

/** Classes of one rank are paid side by side, and of several without one nobody knows the order. */
function sideBySide(
  classes: PositionClasses,
  here: ClassHere,
  read: ReadonlyMap<ClassHere, ClassRead>,
): void {
  if (!isRanked(here)) return;
  for (const row of here.rows) {
    const date = row.values.termsFrom ?? null;
    if (hasError(row) || date === null) continue;
    const rankOf = (other: ClassHere): string | null | undefined => {
      const terms = inEffectOn(read.get(other), date);
      return terms === null ? undefined : (terms.seniorityRank ?? null);
    };
    const rank = rankOf(here);
    const others = classes.all.filter(
      (other) => other !== here && isRanked(other) && rankOf(other) !== undefined,
    );
    if (rank === null && others.length > 0)
      finding(
        row,
        'warning',
        'no_rank',
        `${listNames(others.map(({ cls }) => cls.name))} ${others.length === 1 ? 'is' : 'are'} paid before the common shares too, and no rank says where this class stands. Give it: 1 is paid first. Until then nobody can say what each class receives in a sale.`,
        'seniorityRank',
      );
    paidBeforeLoan(row, here, others, rankOf);
    const beside = others.filter((other) => rank !== null && rankOf(other) === rank);
    if (beside.length > 0 && givesRank(row))
      finding(
        row,
        'note',
        'rank_shared',
        `Rank ${rank ?? ''} is that of ${listNames(beside.map(({ cls }) => cls.name))} too: they are paid side by side.`,
        'seniorityRank',
      );
  }
}

import { randomUUID } from 'node:crypto';
import { D, daysBetween } from '@pb/calc';
import type { Decimal } from '@pb/calc';
import type { BookKind, UnderwritingCaseBody, UnderwritingVersionRef } from '@pb/contracts';
import {
  UNDERWRITING_MAX_POINTS,
  isCaseDateAllowed,
  underwritingBodyIssues,
  underwritingCaseBody,
} from '@pb/contracts';
import { fmtDate } from '../common/dates.js';
import { fmtPct, joinList } from '../common/format.js';
import { underwritingFormOf } from '../underwriting/comparison.js';
import { dealTypeNow } from './finish.js';
import { linkFigure } from './holders.js';
import { showLink } from './links.js';
import { factNow, finding, hasError, holderName, labelOf, planKey, rowWords } from './model.js';
import type { BaseCase, DraftRow, Facts, Holder, Position, Text } from './model.js';
import type { KindPlanner, Plan } from './plan.js';
import { inOneUnit } from './plan-quarters.js';
import { keptAsOne } from './stated.js';
import { legible } from './values.js';

/*
 * The base case of an investment (decision 0041, D22): its terms on one sheet and its plan by date
 * on another, or either from its own form. Together they are one draft, which is worked out here
 * once every row is read and written whole by one of them; a second person confirms it like every
 * other (docs/18 section 13). A case that is confirmed is never written over: figures that differ
 * for its date make a correction and a later date a new underwriting, and both say why. What the
 * rules of a case refuse is asked of the contract, so a row is told what the investment's own page
 * would say.
 */

export const BASE_CASE_PLANNERS = {
  base_case: { link: linkCase, compare: compareCase, settle: settleCases },
  base_case_year: {
    link: linkYear,
    compare: compareYear,
    settle: (plan) => {
      // Once for both sheets: with the cases when the file has any.
      if (!plan.rows.some((row) => row.kind === 'base_case')) settleCases(plan);
    },
  },
} satisfies Partial<Record<BookKind, KindPlanner>>;

/* ---- Which case ---- */

function linkCase(plan: Plan, row: DraftRow): void {
  plan.notYet(row, 'caseDate');
  if (row.recordId !== null) return asHeld(plan, row, (kase) => kase.id === row.recordId);
  const { caseDate = null } = row.values;
  const position = positionOf(plan, row);
  if (position === null || caseDate === null) return;
  const known = onRecord(plan, position, caseDate);
  if (known !== null) {
    row.subject = known;
    return;
  }
  // One that was taken in and withdrawn since is not opened again by the row it came from.
  if (row.done) return;
  const key = pairKey(position, caseDate);
  const opened = plan.newPairs.get(key) ?? newCase(position, caseDate);
  plan.newPairs.set(key, opened);
  row.subject = opened;
  row.opens.add(opened);
}

function linkYear(plan: Plan, row: DraftRow): void {
  const { recordId } = row;
  if (recordId !== null)
    return asHeld(plan, row, ({ years }) => [...years.values()].includes(recordId));
  const { caseDate = null } = row.values;
  const position = positionOf(plan, row);
  if (position === null || caseDate === null) return;
  const known = onRecord(plan, position, caseDate);
  const opened = known ?? plan.newPairs.get(pairKey(position, caseDate));
  if (opened?.kind !== 'base_case') return caseMissing(plan, row, position, caseDate);
  row.subject = opened;
  if (!opened.onRecord) row.needs.add(opened);
}

/** The investment a row names. */
function positionOf(plan: Plan, row: DraftRow): Position | null {
  const holder = linkFigure(plan, row, row.values.caseDate ?? null);
  if (holder === null || !holdsBaseCase(row, holder)) return null;
  return holder;
}

/** A fund has no base case, and a loan's is another one (docs/03): the row says so once. */
function holdsBaseCase(row: DraftRow, holder: Holder): holder is Position {
  const refuse = (code: string, message: string): false => {
    finding(row, 'error', code, message, (row.values.company ?? null) === null ? null : 'company');
    return false;
  };
  const form = holder.kind === 'commitment' ? null : underwritingFormOf(dealTypeNow(holder));
  if (form === null)
    return refuse(
      'not_a_company',
      `${holderName(holder)} is a commitment to a fund. A base case is of one company: leave this row out.`,
    );
  return (
    form === 'equity' ||
    refuse(
      'is_loan',
      `${holderName(holder)} is a loan. The base case of a loan has a yield, which this sheet does not ask for: record it on the investment\u2019s page, under Performance.`,
    )
  );
}

const casesOf = (plan: Plan, position: Position): BaseCase[] =>
  plan.input.record.baseCases.filter((kase) => kase.position === position);

/** The case of a date that rows speak of: the draft that waits, else the one that is confirmed. */
function onRecord(plan: Plan, position: Position, caseDate: string): BaseCase | null {
  const dated = casesOf(plan, position).filter((kase) => kase.caseDate === caseDate);
  return (
    dated.find(({ state }) => state === 'Draft') ??
    dated.find(({ state }) => state === 'Confirmed') ??
    null
  );
}

const pairKey = (position: Position, caseDate: string): string =>
  `base_case|${position.id}|${caseDate}`;

const newCase = (position: Position, caseDate: string): BaseCase => ({
  kind: 'base_case',
  id: randomUUID(),
  onRecord: false,
  facts: {},
  said: new Map(),
  position,
  caseDate,
  state: null,
  version: 0,
  years: new Map(),
  source: { documentId: null, page: null, locator: null, note: null },
  rowVersion: 0,
});

/** A year stands under a case. One whose case nobody gave is told which there are. */
function caseMissing(plan: Plan, row: DraftRow, position: Position, caseDate: string): void {
  const inFile = [...plan.newPairs.values()].filter(
    (entity) => entity.kind === 'base_case' && entity.position === position,
  );
  const known = casesOf(plan, position).filter(
    ({ state }) => state === 'Draft' || state === 'Confirmed',
  );
  const dates = [...known, ...inFile].flatMap((k) => (k.kind === 'base_case' ? k.caseDate : []));
  const named = [...new Set(dates)].sort().map(fmtDate);
  const isForm = plan.input.isForm === true;
  const add = isForm ? 'add the base case first' : 'add a row to Base cases';
  finding(
    row,
    'error',
    'case_missing',
    named.length === 0
      ? `${holderName(position)} has no base case yet. ${isForm ? 'Add it first' : 'Add its row to Base cases'}, with its date, its exit and its returns.`
      : `No base case of ${holderName(position)} is dated ${fmtDate(caseDate)}. ${
          named.length === 1
            ? `The one there is has the date ${named[0] ?? ''}: give that date`
            : `Those there are have the dates ${joinList(named)}: give one of them`
        }, or ${add}.`,
    'caseDate',
  );
}

/** A form is about the case it was opened on, and that case stays with its investment. */
function asHeld(plan: Plan, row: DraftRow, isIt: (kase: BaseCase) => boolean): void {
  const kase = plan.input.record.baseCases.find(isIt);
  if (kase === undefined)
    return finding(
      row,
      'error',
      'gone',
      'This base case was changed since. Open the records again.',
    );
  const { position } = kase;
  row.subject = kase;
  row.holders.push(position);
  showLink(row, 'investment', position.number ?? '', position);
  const isYear = row.kind === 'base_case_year';
  const own: Readonly<Record<string, Text>> = {
    investmentNumber: position.number,
    company: position.company.name,
    vehicle: position.vehicle.name,
    // The date of a case that is confirmed is what it is known by; a year belongs to its case.
    ...(isYear || kase.state === 'Confirmed' ? { caseDate: kase.caseDate } : {}),
  };
  for (const [field, value] of Object.entries(own))
    if (row.given.has(field) && (row.values[field] ?? null) !== value)
      return finding(row, 'error', 'other_record', staysWith(kase, isYear, field), field);
}

function staysWith(kase: BaseCase, isYear: boolean, field: string): string {
  if (isYear)
    return 'A plan date stays with its base case. Add the one of another base case as a new one.';
  return field === 'caseDate'
    ? `The base case of ${fmtDate(kase.caseDate)} is confirmed and keeps its date. Add a case of another date as a new one.`
    : 'A base case stays with its investment. Add the case of another investment as a new one.';
}

/* ---- What the rows say of it ---- */

const TERMS = ['caseDate', 'plannedExit', 'exitMultiple', 'moic', 'irr'] as const;
const PLAN_FIGURES = ['revenueLtm', 'ebitdaLtm', 'netDebt'] as const;
/** The longest note a case keeps (underwritingCaseBody). */
const MAX_NOTE = 2000;

function compareCase(plan: Plan, row: DraftRow): void {
  const kase = row.subject;
  // What kind of deal a new investment is has been said by now, by its own row.
  if (kase?.kind !== 'base_case' || !holdsBaseCase(row, kase.position)) return;
  for (const field of TERMS)
    if (plan.speaks(row, field)) plan.fact(row, kase, field, { firm: true });
  const { note = null } = row.values;
  if ((note?.length ?? 0) > MAX_NOTE)
    finding(row, 'error', 'value', `The note is longer than ${MAX_NOTE} characters.`, 'note');
  // What is confirmed is not changed for a note: there it says why, when the case changes with it.
  else if (kase.state !== 'Confirmed' && plan.speaks(row, 'note')) plan.fact(row, kase, 'note');
  const twin = plan.twinOf(row, kase.id);
  if (twin !== null) keptAsOne(row, twin, 'base case');
  plan.returnScale(row, 'irr', 'gross IRR');
  returnsGoTogether(plan, row, kase);
}

/**
 * The money goes in from the day of the case, or of the investment, and is back by the exit. So a
 * multiple above one is at least so much a year, and more when some of it comes back early: a
 * return below that says that one of the three is wrong, or that two columns changed places.
 */
function returnsGoTogether(plan: Plan, row: DraftRow, kase: BaseCase): void {
  const [moic, irr] = [factNow(kase, 'moic'), factNow(kase, 'irr')];
  const exit = factNow(kase, 'plannedExit');
  if (moic === null || irr === null || exit === null) return;
  if (row.findings.some(({ code }) => code === 'irr_scale')) return;
  const caseDate = factNow(kase, 'caseDate') ?? kase.caseDate;
  // The first date known of an investment counts too: the money was in by then.
  const began = factNow(kase.position, 'entryDate') ?? caseDate;
  const days = daysBetween(began < caseDate ? began : caseDate, exit);
  if (days <= 0) return;
  const aYear = (multiple: Decimal): Decimal => multiple.pow(D('365').div(days)).minus(1);
  const multiple = D(moic);
  // It is given to a tenth or finer, so it may be half of that less.
  const lowest = multiple.minus(D('0.5').div(D('10').pow(Math.max(1, multiple.dp()))));
  if (lowest.lte(1) || D(irr).plus(plan.input.irrTolerance).gte(aYear(lowest))) return;
  finding(
    row,
    'warning',
    'returns_apart',
    `A gross multiple of ${multiple.toFixed()}x by ${fmtDate(exit)} is ${fmtPct(aYear(multiple).toFixed())} a year or more, and this gives ${fmtPct(irr)}. Check the multiple, the return and the dates.`,
    'irr',
  );
}

function compareYear(plan: Plan, row: DraftRow): void {
  const kase = row.subject;
  const { periodEnd: date = null } = row.values;
  if (kase?.kind !== 'base_case' || date === null) return;
  const held = [...kase.years].find(([, id]) => id === row.recordId)?.[0] ?? date;
  if (held !== date && !movesTo(plan, row, kase, held, date)) return;
  const isNew = !kase.years.has(held);
  row.figure = kase.years.get(held) ?? null;
  row.figureIsNew = isNew;
  const about = `the base case of ${holderName(kase.position)} at ${fmtDate(date)}`;
  for (const field of PLAN_FIGURES) {
    if (!plan.speaks(row, field)) continue;
    const key = planKey(date, field);
    const after = row.values[field] ?? null;
    const label = labelOf(row, field);
    if (!plan.agrees(row, `${kase.id}|${key}`, after, { field, label, about })) continue;
    plan.fact(row, kase, key, { from: field, silent: isNew || held !== date });
    // One that moved with its date is shown when it changed as well.
    const before = kase.facts[planKey(held, field)] ?? null;
    if (held !== date && before !== after) row.changes.push({ label, field, before, after });
  }
  const twin = plan.twinOf(row, `${kase.id}|${date}`);
  if (twin !== null) keptAsOne(row, twin, 'plan date');
  inOneUnit(plan, row);
}

/** The form of a plan date moves it: what stood at the old date goes. Not onto another one of the plan. */
function movesTo(plan: Plan, row: DraftRow, kase: BaseCase, from: string, to: string): boolean {
  if (kase.years.has(to)) {
    const message = `The plan has figures at ${fmtDate(to)} already. Change those in their own form.`;
    finding(row, 'error', 'other_record', message, 'periodEnd');
    return false;
  }
  for (const field of PLAN_FIGURES)
    plan.fact(row, kase, planKey(from, field), { from: field, after: null, silent: true });
  row.changes.push({
    label: labelOf(row, 'periodEnd'),
    field: 'periodEnd',
    before: from,
    after: to,
  });
  return true;
}

/* ---- What becomes of each case ---- */

/** The rows about one case, its own first (book-kind order). */
interface Told {
  kase: BaseCase;
  rows: DraftRow[];
}

/** Whether taking the row in would write anything: it reads well, waits, and is among those approved. */
const counts = (plan: Plan, row: DraftRow): boolean =>
  !row.done && !hasError(row) && (plan.input.taking?.has(row.no) ?? true);

const changes = (row: DraftRow, kase: BaseCase): boolean =>
  row.writes.some((write) => write.what === 'fact' && write.entity === kase);

/**
 * An investment has one draft at a time, so of what the file says of it one case is written: the
 * draft that waits, else the earliest. The others are told what they wait for.
 */
function settleCases(plan: Plan): void {
  const told = new Map<Position, Map<BaseCase, DraftRow[]>>();
  for (const row of plan.rows) {
    if (row.subject?.kind !== 'base_case') continue;
    const cases = told.get(row.subject.position) ?? new Map<BaseCase, DraftRow[]>();
    told.set(row.subject.position, cases);
    cases.set(row.subject, [...(cases.get(row.subject) ?? []), row]);
  }
  for (const [position, cases] of told) {
    const versions = casesOf(plan, position);
    const draft = versions.find(({ state }) => state === 'Draft');
    const writing = [...cases]
      .map(([kase, rows]): Told => ({ kase, rows }))
      .filter((one) => isWritten(plan, one))
      .sort((a, b) => (a.kase.caseDate < b.kase.caseDate ? -1 : 1));
    const stands = draft === undefined ? writing[0] : writing.find(({ kase }) => kase === draft);
    for (const one of writing) if (one !== stands) waits(plan, one, stands, draft);
    if (stands !== undefined) settleCase(plan, stands, versions);
    for (const { kase, rows } of [...cases].map(([kase, rows]) => ({ kase, rows })))
      noteStays(kase, rows);
  }
}

/** A new case is written by its row, also one with a problem: it holds its place until that is settled. */
const isWritten = (plan: Plan, { kase, rows }: Told): boolean =>
  kase.onRecord
    ? rows.some((row) => counts(plan, row) && changes(row, kase))
    : rows.some((row) => !row.done && row.kind === 'base_case');

/** Said on each row that would write the case. The years of a new one wait for its own row by themselves. */
function refuse(
  plan: Plan,
  { kase, rows }: Told,
  code: string,
  field: string,
  words: (row: DraftRow) => string,
): void {
  for (const row of rows)
    if (counts(plan, row) && (kase.onRecord ? changes(row, kase) : row.kind === 'base_case'))
      finding(row, 'error', code, words(row), row.values[field] === undefined ? null : field);
}

function waits(plan: Plan, one: Told, stands: Told | undefined, draft: BaseCase | undefined): void {
  const of = holderName(one.kase.position);
  if (draft !== undefined)
    return refuse(
      plan,
      one,
      'draft_waits',
      'caseDate',
      () =>
        `A draft base case dated ${fmtDate(draft.caseDate)} waits for ${of}, and one waits at a time. Confirm or withdraw it under Monitoring, or change its date in its own form, then add this one.`,
    );
  const first = stands?.rows[0];
  if (first === undefined) return;
  refuse(
    plan,
    one,
    'earlier_case_first',
    'caseDate',
    (row) =>
      `${rowWords(first, row)} gives an earlier base case of ${of}, and one waits at a time. Take that one in and have it confirmed, then add this file again.`,
  );
}

const refsOf = (versions: readonly BaseCase[]): UnderwritingVersionRef[] =>
  versions.flatMap(({ version, state, caseDate }) =>
    state === null ? [] : [{ version, state, caseDate }],
  );

/** One case as every row about it leaves it: written once, or refused on the row that is in the way. */
function settleCase(plan: Plan, one: Told, versions: readonly BaseCase[]): void {
  const { kase, rows } = one;
  // A draft is written over; what is confirmed gets a new version beside it.
  const others = versions.filter((version) => version !== kase || kase.state !== 'Draft');
  for (;;) {
    const counted = rows.filter((row) => counts(plan, row));
    const own = counted.find((row) => row.kind === 'base_case');
    const changing = counted.filter((row) => changes(row, kase));
    // The row of the case carries it, also when only its plan changes: it says where the case is from.
    const carrier = own ?? changing[0];
    if (carrier === undefined || (kase.onRecord ? changing.length === 0 : own === undefined))
      return;
    const facts = factsNow(kase, counted);
    if (!isCaseDateAllowed(facts.caseDate ?? kase.caseDate, refsOf(others)))
      return earlierThanConfirmed(plan, one, others);
    const why = isMadeAgain(kase, others) ? whyOf(plan, one, versions) : null;
    if (why === null && isMadeAgain(kase, others)) return askWhy(plan, one);
    // The version a correction makes says why with its own note, and not with that of the one it corrects.
    if (kase.state === 'Confirmed') facts.note = why?.note ?? null;
    const said = bodyOf(facts, why?.reason ?? null);
    if ('body' in said) {
      const body = said.body;
      const issues = underwritingBodyIssues('equity', body, plan.input.revenueBounds);
      if (issues.length === 0) {
        carrier.writes.push({ what: 'case', kase, body });
        return tell(plan, one, carrier, changing, body);
      }
      for (const { path, message } of issues)
        refuseIssue(kase, counted, carrier, said.dates, path, message);
    } else
      for (const { path, message } of said.issues)
        refuseIssue(kase, counted, carrier, said.dates, path, message);
  }
}

/** The facts of a case as the rows that count leave them. */
function factsNow(kase: BaseCase, rows: readonly DraftRow[]): Facts {
  const facts: Facts = { ...kase.facts };
  for (const row of rows)
    for (const write of row.writes)
      if (write.what === 'fact' && write.entity === kase) facts[write.field] = write.after;
  return facts;
}

interface Issue {
  path: string;
  message: string;
}

/** The case as the investment's own page would send it, with the dates of its plan in their order. */
function bodyOf(
  facts: Facts,
  revisionReason: Text,
): { dates: string[] } & ({ body: UnderwritingCaseBody } | { issues: Issue[] }) {
  const figureAt = (date: string, field: string): Text => facts[planKey(date, field)] ?? null;
  const dates = [...new Set(Object.keys(facts).flatMap((key) => PLAN_KEY.exec(key)?.[1] ?? []))]
    .filter((date) => PLAN_FIGURES.some((field) => figureAt(date, field) !== null))
    .sort();
  const parsed = underwritingCaseBody.safeParse({
    caseDate: facts.caseDate,
    plannedExitDate: facts.plannedExit,
    currency: facts.currency ?? undefined,
    exitMultiple: facts.exitMultiple ?? undefined,
    grossMoic: facts.moic,
    grossIrr: facts.irr,
    points: dates.map((periodEnd) => ({
      periodEnd,
      revenueLtm: figureAt(periodEnd, 'revenueLtm'),
      ebitdaLtm: figureAt(periodEnd, 'ebitdaLtm'),
      netDebt: figureAt(periodEnd, 'netDebt'),
    })),
    note: facts.note ?? undefined,
    revisionReason: revisionReason ?? undefined,
  });
  return parsed.success
    ? { dates, body: parsed.data }
    : {
        dates,
        issues: parsed.error.issues.map(({ path, message }) => ({ path: path.join('.'), message })),
      };
}
/** The date in the key of a figure of the plan (planKey). */
const PLAN_KEY = /^(\d{4}-\d{2}-\d{2}) /;

/** The field of the sheet that gives each part of the body. */
const FIELD_OF: Readonly<Record<string, string>> = {
  caseDate: 'caseDate',
  plannedExitDate: 'plannedExit',
  currency: 'currency',
  exitMultiple: 'exitMultiple',
  grossMoic: 'moic',
  grossIrr: 'irr',
  note: 'note',
  revisionReason: 'note',
};
/** What is said of one figure alone, which its name comes before. */
const OF_ONE_FIGURE: ReadonlySet<string> = new Set(['exitMultiple', 'moic', 'irr', 'note']);

/**
 * What the rules of a case do not take, on the row and the field it came from. Two dates that do
 * not go together are both given: over a row, the rule alone reads as if it said what is wrong.
 */
function refuseIssue(
  kase: BaseCase,
  rows: readonly DraftRow[],
  carrier: DraftRow,
  dates: readonly string[],
  path: string,
  message: string,
): void {
  const say = (row: DraftRow, field: string, words: string): void => {
    const sentence = words.endsWith('.') ? words : `${words}.`;
    finding(row, 'error', 'case_rule', sentence, row.values[field] === undefined ? null : field);
  };
  const [part = '', at = '', figure = ''] = path.split('.');
  const { caseDate = null, plannedExit = null } = factsNow(kase, rows);
  const exit = plannedExit === null ? '' : fmtDate(plannedExit);
  const correct = 'Correct one of the two dates.';
  if (path === 'points')
    return say(carrier, 'caseDate', `A plan has ${UNDERWRITING_MAX_POINTS} dates at most.`);
  if (part === 'plannedExitDate' && caseDate !== null)
    return say(
      carrier,
      'plannedExit',
      `The planned exit, ${exit}, is not after the case date, ${fmtDate(caseDate)}. ${correct}`,
    );
  if (part !== 'points') {
    const field = FIELD_OF[part] ?? 'caseDate';
    const words = OF_ONE_FIGURE.has(field) ? `${labelOf(carrier, field)}: ${message}` : message;
    return say(carrier, field, words);
  }
  const date = dates[Number(at)] ?? '';
  const year = rows.find((row) => row.kind === 'base_case_year' && row.values.periodEnd === date);
  if (year !== undefined && figure === 'periodEnd')
    return say(year, figure, `${fmtDate(date)} is after the planned exit, ${exit}. ${correct}`);
  if (year !== undefined) return say(year, figure === '' ? 'periodEnd' : figure, message);
  // Only an exit that moved can be before a plan date that was on record.
  say(
    carrier,
    'plannedExit',
    `The plan of ${holderName(kase.position)} has figures at ${fmtDate(date)}, after this exit. Take that date out of the plan on the investment\u2019s page first, or give the exit it was made for.`,
  );
}

function earlierThanConfirmed(plan: Plan, one: Told, others: readonly BaseCase[]): void {
  const confirmed = others.filter(({ state }) => state === 'Confirmed').map((c) => c.caseDate);
  const named = [...new Set(confirmed)].sort().map(fmtDate);
  const single = named.length === 1;
  refuse(
    plan,
    one,
    'case_date',
    'caseDate',
    () =>
      `The confirmed base case${single ? '' : 's'} of ${holderName(one.kase.position)} ${single ? 'is' : 'are'} dated ${joinList(named)}. A new one has ${single ? 'that date, which corrects it,' : 'one of those dates, which corrects that one,'} or a later one.`,
  );
}

/* ---- Why it is made again ---- */

/** One that corrects a confirmed case, or that is not the first of its investment, has a reason. */
const isMadeAgain = (kase: BaseCase, others: readonly BaseCase[]): boolean =>
  kase.state === 'Draft' ? kase.version > 1 : others.length > 0;

/** The longest reason a version keeps; its note has the whole of a longer one. */
const MAX_REASON = 500;

interface Why {
  reason: string;
  /** The note that says it; null when a draft keeps the reason it was made with. */
  note: Text;
}

/**
 * Why a case is made again, from the note of its own row. A note that some case of the investment
 * has already says where that one is kept, and no reason. The draft of a revision keeps the reason
 * it was made with until another note is given.
 */
function whyOf(plan: Plan, { kase, rows }: Told, versions: readonly BaseCase[]): Why | null {
  const known = new Set(versions.map(({ facts }) => facts.note ?? null));
  for (const row of rows) {
    if (row.kind !== 'base_case' || !(row.done || counts(plan, row))) continue;
    const { note = null } = row.values;
    if (note === null || note.trim().length < 3 || known.has(note)) continue;
    return { reason: legible(note.trim().slice(0, MAX_REASON)), note };
  }
  const { reason = null } = kase.facts;
  return kase.state === 'Draft' && reason !== null ? { reason, note: null } : null;
}

function askWhy(plan: Plan, one: Told): void {
  const { kase, rows } = one;
  const changed = `This changes the confirmed base case of ${fmtDate(kase.caseDate)}.`;
  const confirms = 'a second person confirms the correction.';
  /** The row that says why, when it is not taken in with these or has a problem of its own. */
  const own = rows.find((row) => row.kind === 'base_case' && (row.values.note ?? null) !== null);
  const saysWhy = own !== undefined && own.values.note !== kase.facts.note && !counts(plan, own);
  for (const row of rows) {
    if (!counts(plan, row)) continue;
    if (row.kind === 'base_case') {
      if (kase.onRecord && !changes(row, kase)) continue;
      const words = kase.onRecord
        ? `${changed} Say why in the note: ${confirms}`
        : 'The investment has a base case already. Say in the note why it is made again.';
      finding(row, 'error', 'reason_missing', words, 'note');
    } else if (changes(row, kase))
      finding(
        row,
        'error',
        'reason_missing',
        plan.input.isForm === true
          ? `The base case of ${fmtDate(kase.caseDate)} is confirmed. Revise it on the investment\u2019s page, under Performance, where a correction says why.`
          : saysWhy
            ? `${changed} ${rowWords(own, row)} says why${hasError(own) ? ', and has a problem. Settle that one first.' : ': approve it with this one.'}`
            : `${changed} Say why in the note of its row on Base cases: ${confirms}`,
        'caseDate',
      );
  }
}

/* ---- What the person is told of it ---- */

function tell(
  plan: Plan,
  { kase }: Told,
  carrier: DraftRow,
  changing: readonly DraftRow[],
  body: UnderwritingCaseBody,
): void {
  if (kase.state === 'Confirmed') {
    const before = kase.facts.note ?? null;
    const after = body.note ?? null;
    if (carrier.kind === 'base_case' && carrier.values.note !== before && carrier.values.note)
      carrier.changes.push({ label: labelOf(carrier, 'note'), field: 'note', before, after });
    finding(
      changing[0] ?? carrier,
      'note',
      'corrects_case',
      `This corrects the confirmed base case of ${fmtDate(kase.caseDate)}. That one stays in force until a second person confirms the correction.`,
    );
  }
  if (plan.input.isForm === true && sourceNoteOf(body) === null && kase.source.note === null)
    if (kase.source.documentId === null)
      finding(
        carrier,
        'note',
        'no_source',
        carrier.kind === 'base_case'
          ? 'The note is empty, so the case names no source yet. It is confirmed once its note says where it is kept.'
          : 'The base case names no source yet. It is confirmed once the note in its own form says where it is kept.',
        'note',
      );
}

/** Where a case from a form is kept, as its note says it: the record wants three characters or more. */
export const sourceNoteOf = ({ note }: Pick<UnderwritingCaseBody, 'note'>): Text => {
  const said = note?.trim() ?? '';
  return said.length < 3 ? null : said.slice(0, 500);
};

/** Another note alone changes nothing of a case that is confirmed, and the row says so. */
function noteStays(kase: BaseCase, rows: readonly DraftRow[]): void {
  if (kase.state !== 'Confirmed') return;
  if (rows.some((row) => row.writes.some((write) => write.what === 'case'))) return;
  for (const row of rows) {
    const { note = null } = row.values;
    if (row.kind !== 'base_case' || row.done || hasError(row) || changes(row, kase)) continue;
    if (note !== null && note !== kase.facts.note)
      finding(
        row,
        'note',
        'note_not_kept',
        'The base case is confirmed as it is here: it is not changed for a note alone.',
        'note',
      );
  }
}

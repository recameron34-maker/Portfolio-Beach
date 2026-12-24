import { D } from '@pb/calc';
import { bookField, bookFieldsOf } from '@pb/validation';
import { VALUATION_IN_FLIGHT_STATES, periodOfValue } from '@pb/workflows';
import { fmtDate } from '../common/dates.js';
import { fmtAmount, joinList } from '../common/format.js';
import { factNow, finding, hasError, holderName, labelOf, positionOf, rowWords } from './model.js';
import type {
  DraftRow,
  Facts,
  Holder,
  Position,
  StatementKind,
  StatementOnRecord,
  Text,
  ValueOnRecord,
} from './model.js';
import type { Plan } from './plan.js';

/*
 * What others state about a position at a date (decision 0041, D8 and D9), held against what is on
 * record for that date: the figures of a statement one by one, and the value, which is the one
 * locked for the date. Each figure that differs is a change the person sees before it is written.
 * A gap says nothing; a form that empties a figure takes it out.
 */

/** The figures a statement keeps (mon.position_statement), by the field that gives each. */
export const STATED_FIGURES: ReadonlySet<string> = new Set([
  'committed',
  'cost',
  'paidIn',
  'distributions',
  'recallable',
  'unfunded',
  'opening',
  'contributionsInPeriod',
  'distributionsInPeriod',
  'feesInPeriod',
  'gainInPeriod',
  'value',
  'ownership',
  'statedMultiple',
  'statedIrr',
  'shareSold',
  'costSold',
]);
/** What it says of a part of the position that was sold on its day. */
export const PART_SOLD = ['shareSold', 'costSold'] as const;
/** What it keeps beside them. */
const BESIDE = new Set(['periodStart', 'note']);
/** The method of a value nobody here worked out: what the sponsor says it is worth. */
export const AS_STATED = 'valuation_method.sponsor_mark';

export interface StatedAt {
  holder: Holder;
  /** Null for a value alone, which is no statement. */
  kind: StatementKind | null;
  asOf: string;
  /** Figures of the row that are kept with the position and not with the date. */
  except?: readonly string[];
  /** The row is about this one record, a value or a statement, and not about the position. */
  own?: true;
}

export function compareStated(plan: Plan, row: DraftRow, at: StatedAt): void {
  const { holder, kind, asOf } = at;
  const own = at.own === true;
  const on = fmtDate(asOf);
  const statement = plan.figures.statements
    .get(holder.id)
    ?.find((s) => s.kind === kind && s.asOf === asOf);
  const position =
    holder.kind === 'commitment' ? plan.positions.positionFor(holder) : positionOf(holder);
  const locked = position === null ? undefined : lockedAt(plan, position, asOf);
  const valueBefore = locked?.value ?? statement?.figures.value ?? null;

  const given: Facts = {};
  const differs = new Set<string>();
  const changes: DraftRow['changes'] = [];
  for (const { key, label } of bookFieldsOf(row.kind)) {
    if (!STATED_FIGURES.has(key) && !(kind !== null && BESIDE.has(key))) continue;
    if (at.except?.includes(key) === true || !plan.speaks(row, key)) continue;
    // The form of a statement leaves alone what it was not told: its value may be another's by now.
    if (own && kind !== null && row.recordId !== null && !row.given.has(key)) continue;
    const after = row.values[key] ?? null;
    if (!agrees(plan, row, at, { key, label, after })) continue;
    given[key] = after;
    const before = key === 'value' ? valueBefore : (statement?.figures[key] ?? null);
    if (before === after) continue;
    differs.add(key);
    changes.push({ label: `${label} at ${on}`, field: key, before, after });
  }
  // A figure that was not there is new, unless it takes the place of a value that is.
  const isNew =
    kind === null
      ? locked === undefined
      : statement === undefined && (locked === undefined || !differs.has('value'));
  if (own) {
    row.figureIsNew = isNew;
    row.figure = (kind === null ? locked : statement)?.id ?? null;
  }
  if (own ? !isNew : holder.onRecord) row.changes.push(...changes);
  const twin = own ? plan.twinOf(row, `${kind ?? 'value'}|${holder.id}|${asOf}`) : null;
  if (twin !== null) keptAsOne(row, twin, kind === null ? 'value' : 'statement');
  if (kind !== null) keepStatement(plan, row, { ...at, kind }, { given, differs, position });

  const { value = null, paidIn = null, distributions: back = null, statedIrr: irr = null } = given;
  // A 0 in the place of what is not known makes the first call to come all that was ever paid in.
  const isAbove0 = (amount: string | null): amount is string => amount !== null && D(amount).gt(0);
  if (paidIn !== null && D(paidIn).isZero() && (isAbove0(value) || isAbove0(back)))
    finding(
      row,
      'warning',
      'nothing_paid_in',
      `It says that nothing was paid in by ${on} and ${isAbove0(value) ? `gives a value of ${fmtAmount(value)}` : `that ${fmtAmount(back ?? '0')} was received`}. If what was paid in is not known, leave it empty: a 0 says that nothing was.`,
      'paidIn',
    );
  if (irr !== null) plan.returnScale(row, 'statedIrr', 'stated IRR');
  askBelowZero(row, holder, given);
  if (kind === 'schedule') askOfPart(plan, row, at, { ...statement?.figures, ...given });
  if (value === null) {
    if (differs.has('value') && locked !== undefined)
      finding(
        row,
        'error',
        'value_emptied',
        `The value at ${on} is locked, so it cannot be emptied. Give the right value: an approver changes it, with a reason.`,
        'value',
      );
    return;
  }
  if (D(value).isNegative())
    finding(
      row,
      'warning',
      'value_negative',
      'The value is less than zero. Check its sign.',
      'value',
    );
  if (position === null) return onlyStated(row, kind);
  const named = row.values.method ?? null;
  if (named !== null) {
    const method = { key: 'method', label: 'Method', after: named };
    if (!agrees(plan, row, at, method)) return;
  }
  // A method that is given and differs is a new version too: a locked one never changes in place.
  const method = named ?? AS_STATED;
  const otherMethod =
    locked !== undefined && method !== locked.method && (named !== null || differs.has('value'));
  const shown = bookField(row.kind, 'method') !== undefined;
  if (otherMethod && shown)
    row.changes.push({
      label: `Method at ${on}`,
      field: 'method',
      before: locked.method,
      after: method,
    });
  if (own && kind === null) plan.noteOf(row);
  if (!differs.has('value') && !otherMethod) return;
  if (!mayLock(plan, row, position, asOf)) return;
  if (locked !== undefined)
    finding(
      row,
      'warning',
      'value_locked',
      `The value at ${on} is locked${otherMethod && !shown ? `, worked out by ${methodName(plan, locked.method)}` : ''}. An approver changes it, with a reason, and the version on record is kept.`,
      'value',
    );
  if (holder.onRecord && !position.onRecord)
    finding(
      row,
      'note',
      'position_opened',
      'This commitment has no position on record yet: one is opened to carry its value.',
    );
  row.writes.push({
    what: 'value',
    holder,
    asOf,
    value,
    method: named,
    note: row.values.note ?? null,
    replaces: locked ?? null,
  });
}

/** Less than nothing is left to call only once more was called than was committed, or by a wrong sign. */
function askBelowZero(
  row: DraftRow,
  holder: Holder,
  { unfunded = null, paidIn = null, recallable = null }: Facts,
): void {
  if (unfunded === null || !D(unfunded).isNegative()) return;
  const onRecord = holder.kind === 'commitment' ? factNow(holder, 'committed') : null;
  const committed = row.values.committed ?? onRecord;
  const isKnown = committed !== null && paidIn !== null;
  if (
    isKnown &&
    D(paidIn)
      .minus(recallable ?? '0')
      .gt(committed)
  )
    return;
  const here = isKnown ? ` Here ${fmtAmount(paidIn)} of ${fmtAmount(committed)} was paid in.` : '';
  finding(
    row,
    'warning',
    'unfunded_below_zero',
    `What is left to call is below zero, as it is once more was called than was committed.${here} Check its sign.`,
    'unfunded',
  );
}

const OF_A_PART = [...PART_SOLD, 'cost'] as const;

/**
 * A part sold is three figures of one day (docs/08 rule 27.2): the share that went, what it had cost
 * and what is left at cost. Two of them would leave a sale that nobody can work a multiple from, or
 * the cost of before it. A cost of a later date counts from its day on, so one that does not know of
 * the sale, or of the part that is taken out, is brought up.
 */
function askOfPart(plan: Plan, row: DraftRow, { holder, asOf }: StatedAt, figures: Facts): void {
  if (!OF_A_PART.some((key) => plan.speaks(row, key))) return;
  const { shareSold: share = null, costSold = null, cost = null } = figures;
  const schedules = (plan.figures.statements.get(holder.id) ?? []).filter(
    ({ kind }) => kind === 'schedule',
  );
  const later = schedules.filter((s) => s.asOf > asOf && (s.figures.cost ?? null) !== null);
  if (share === null && costSold === null) {
    const isTakenOut = schedules.some(
      (s) => s.asOf === asOf && (s.figures.shareSold ?? null) !== null,
    );
    if (isTakenOut) askOfNextPart(row, later[0], cost);
    return;
  }
  const lacking = OF_A_PART.filter((key) => (figures[key] ?? null) === null);
  const [first] = lacking;
  if (first !== undefined) {
    const [name = '', ...names] = lacking.map((key) => labelOf(row, key));
    const what = joinList([name, ...names.map((other) => other.toLowerCase())]);
    return finding(
      row,
      'error',
      'part_incomplete',
      `A part sold needs three figures of the day: the part, its cost and the cost of what is left. ${what} ${lacking.length === 1 ? 'is' : 'are'} missing.`,
      first,
    );
  }
  if (D(share ?? '0').lte(0) || D(share ?? '0').gte(1))
    return finding(
      row,
      'error',
      'part_of_it',
      'A part is more than nothing and less than all of it. When all of it was sold, give the exit date and leave this empty.',
      'shareSold',
    );
  const isSaid = askOfNextPart(row, later[0], cost);
  const more = later.find(
    (s) => !(isSaid && s === later[0]) && D(s.figures.cost ?? '0').gt(cost ?? '0'),
  );
  if (more !== undefined)
    finding(
      row,
      'warning',
      'later_cost',
      `The record has a cost of ${fmtAmount(more.figures.cost ?? '0')} at ${fmtDate(more.asOf)}, more than what is left after this sale. From that day on it is the one that counts, so correct it too if it was stated without the sale.`,
      'cost',
    );
}

/**
 * The next cost on record may be that of a part sold later, taken from what was held just before it:
 * from what this row leaves, then, and from nothing else. Says whether it was another cost.
 */
function askOfNextPart(row: DraftRow, next: StatementOnRecord | undefined, cost: Text): boolean {
  const { cost: left = null, costSold = null } = next?.figures ?? {};
  if (next === undefined || left === null || costSold === null) return false;
  const held = D(left).plus(costSold);
  if (cost !== null && held.eq(cost)) return false;
  finding(
    row,
    'warning',
    'later_cost',
    `The part sold on ${fmtDate(next.asOf)} was taken from a cost of ${fmtAmount(held.toFixed())}, and ${cost === null ? 'this part is taken out' : `this leaves ${fmtAmount(cost)}`}. Its own cost of what is left counts from that day on: correct that one too, unless money was paid in or came back in between.`,
    'cost',
  );
  return true;
}

/** The statement of the date is written when the row gives more than a value, or restates one that is there. */
function keepStatement(
  plan: Plan,
  row: DraftRow,
  at: StatedAt & { kind: StatementKind },
  { given, differs, position }: { given: Facts; differs: Set<string>; position: Position | null },
): void {
  const { holder, kind, asOf } = at;
  const own = at.own === true;
  const replaces =
    plan.figures.statements.get(holder.id)?.find((s) => s.kind === kind && s.asOf === asOf) ?? null;
  if (differs.size === 0 && (!own || replaces !== null)) return;
  const gives = Object.keys(given).filter((key) => given[key] !== null);
  if (replaces === null) {
    // A note with no figure to stand beside stays on its row, and is shown from there (notes.ts).
    if (!gives.some((key) => STATED_FIGURES.has(key))) return;
    // A value alone in a schedule is locked and is no statement, unless there is nothing to lock it on.
    if (!own && position !== null && gives.every((key) => key === 'value')) return;
  }
  // With the part goes what it was paid by; the row that records a sale names both (book/sale.ts).
  const isNoPart = given.shareSold === null;
  const links = isNoPart ? { saleFlowId: null, saleNoticeId: null } : row.beside;
  row.writes.push({
    what: 'statement',
    holder,
    kind,
    asOf,
    figures: { ...given, ...links },
    replaces,
  });
}

/** Two rows of a file that speak of one record add up to it, and the later one says so. */
export function keptAsOne(row: DraftRow, twin: DraftRow, what: string): void {
  if (hasError(row)) return;
  const message = `${rowWords(twin, row)} is about the same ${what}: the two are kept as one.`;
  finding(row, 'note', 'same_record', message);
}

/** Figures belong to a date: without one they cannot be kept, and the row says which are waiting for it. */
export function dateOfFigures(plan: Plan, row: DraftRow, except: readonly string[] = []): Text {
  const asOf = row.values.asOf ?? null;
  if (asOf !== null) return asOf;
  const given = bookFieldsOf(row.kind).filter(
    ({ key }) =>
      STATED_FIGURES.has(key) && !except.includes(key) && (row.values[key] ?? null) !== null,
  );
  if (row.findings.some((f) => f.field === 'asOf' && f.severity === 'error')) return null;
  if (given.length > 0)
    finding(
      row,
      'error',
      'missing',
      `As of is missing: ${joinList(given.map((f) => f.label.toLowerCase()))} ${given.length === 1 ? 'is' : 'are'} for a date. Give it here, or once for the whole sheet.`,
      'asOf',
    );
  else plan.noteOf(row);
  return null;
}

/** What a client's own account is worth is what was stated: nothing of it is locked or counted in the book. */
function onlyStated(row: DraftRow, kind: StatementKind | null): void {
  if (kind === null)
    finding(
      row,
      'error',
      'client_account',
      "A client's own account carries no value of its own. Put it in as a capital account statement.",
      'value',
    );
  else
    finding(
      row,
      'warning',
      'value_in_statement_only',
      "This is a client's own account: its value is kept as stated and is not counted in the vehicle's.",
      'value',
    );
}

const methodName = (plan: Plan, code: string): string => {
  const term = plan.input.record.lists.get('valuation_method')?.find((t) => t.code === code);
  return (term?.label ?? code).toLowerCase();
};

const lockedAt = (plan: Plan, position: Position, asOf: string): ValueOnRecord | undefined =>
  plan.figures.values.get(position.id)?.find((v) => v.asOf === asOf && v.state === 'Locked');

const saidSold = new WeakMap<Plan, ReadonlyMap<string, readonly string[]>>();

/** The days the rows of the file say a position was sold on, by its id: worked out once for all of them. */
function daysSaidSold(plan: Plan): ReadonlyMap<string, readonly string[]> {
  const known = saidSold.get(plan);
  if (known !== undefined) return known;
  const days = new Map<string, string[]>();
  for (const { kind, subject, values } of plan.rows) {
    if (kind !== 'holding' || subject === null) continue;
    const { exitDate = null, asOf = null, shareSold = null } = values;
    const of = [exitDate, shareSold === null ? null : asOf].filter((day) => day !== null);
    if (of.length > 0) days.set(subject.id, [...(days.get(subject.id) ?? []), ...of]);
  }
  saidSold.set(plan, days);
  return days;
}

/** The days a position was sold on, all of it or a part, by the record and by the file. */
function saleDaysOf(plan: Plan, position: Position): ReadonlySet<string> {
  const { exitDate = null } = position.facts;
  const parts = (plan.figures.statements.get(position.id) ?? []).flatMap((s) =>
    (s.figures.shareSold ?? null) === null ? [] : [s.asOf],
  );
  return new Set([
    ...(exitDate === null ? [] : [exitDate]),
    ...parts,
    ...(daysSaidSold(plan).get(position.id) ?? []),
  ]);
}

/**
 * One quarter has one value (docs/18 section 1): not while one is worked on, and not at another of
 * its days. The value of a day the position was sold on is that day's own, beside the quarter's.
 */
function mayLock(plan: Plan, row: DraftRow, position: Position, asOf: string): boolean {
  const saleDays = saleDaysOf(plan, position);
  const quarterOf = (date: string): string =>
    periodOfValue(date, saleDays, plan.input.quarterTolerance);
  const quarter = quarterOf(asOf);
  const inFlight = (v: ValueOnRecord): boolean =>
    VALUATION_IN_FLIGHT_STATES.some((state) => state === v.state);
  const same = (plan.figures.values.get(position.id) ?? []).filter(
    (v) => quarterOf(v.asOf) === quarter,
  );
  const working = same.find(inFlight);
  if (working !== undefined) {
    finding(
      row,
      'error',
      'value_in_progress',
      `A valuation for ${fmtDate(working.asOf)} is being worked on. Finish it under Valuations first.`,
      'value',
    );
    return false;
  }
  const other = same.find((v) => v.asOf !== asOf && v.state === 'Locked');
  if (other !== undefined) {
    finding(
      row,
      'error',
      'value_same_quarter',
      `The value of this quarter is locked at ${fmtDate(other.asOf)}, and a quarter has one. Give this one at that date.`,
      'asOf',
    );
    return false;
  }
  const key = `${position.id}|quarter|${quarter}`;
  const said = plan.figuresSaid.get(key);
  if (said === undefined || hasError(said.row)) plan.figuresSaid.set(key, { value: asOf, row });
  else if (said.value !== null && said.value !== asOf) {
    finding(
      row,
      'error',
      'value_same_quarter',
      `${rowWords(said.row, row)} gives the value of the same quarter at ${fmtDate(said.value)}, and a quarter has one. Leave one of the two out.`,
      'asOf',
    );
    return false;
  }
  return true;
}

/** Whether the rows of the file agree on a figure of this date. */
function agrees(
  plan: Plan,
  row: DraftRow,
  { holder, kind, asOf }: StatedAt,
  { key, label, after }: { key: string; label: string; after: Text },
): boolean {
  // The value is one, whoever states it. Every other figure belongs to its own source.
  const of = key === 'value' ? (positionOf(holder)?.id ?? holder.id) : `${holder.id}|${kind ?? ''}`;
  return plan.agrees(row, `${of}|${asOf}|${key}`, after, {
    field: key,
    label,
    about: `${holderName(holder)} at ${fmtDate(asOf)}`,
    isText: key === 'note',
    ...(row.kind === 'holding'
      ? { hint: ' If they are two investments, give each its own investment number.' }
      : {}),
  });
}

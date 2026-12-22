import { D, addDays } from '@pb/calc';
import type { BookKind } from '@pb/contracts';
import { bookFieldsOf } from '@pb/validation';
import { fmtDate } from '../common/dates.js';
import { fmtAmount, plural } from '../common/format.js';
import { FLOW_FIELDS, LedgerSigns, asKept, isTotal, partsOf, sortOf } from './flows.js';
import type { Part } from './flows.js';
import { linkFigure } from './holders.js';
import { finding, hasError, holderName, isHolder, mention, rowWords } from './model.js';
import type { DraftRow, FlowOnRecord, FlowWrite, Facts, Holder, NAMING, Text } from './model.js';
import { afterItEnded, beforeItBegan } from './plan-positions.js';
import type { KindPlanner, Plan } from './plan.js';
import { isWalled } from './record.js';

/*
 * The rows of a ledger (decision 0041, D6 and D7). A flow is known by its position, its date, its
 * type and its amount: one that is on record already is not added again, and two equal rows of one
 * file are two flows, matched with as many on record. What a ledger leaves unsaid is asked, and
 * what may be the same money twice is pointed out; nothing is dropped without a word.
 */

export const FLOW_PLANNERS = {
  cash_flow: { link: linkFlow, compare: compareFlow, settle: settleFlows },
} satisfies Partial<Record<BookKind, KindPlanner>>;

/* ---- What the row says moved ---- */

/** What a ledger's own signs say, and the rows that were read by them. */
interface Ledger {
  signs: LedgerSigns;
  bySign: Set<DraftRow>;
}
const ledgers = new WeakMap<Plan, Ledger>();

/** Read once for the file, when its rows are linked and before any of them is given a type. */
function ledgerOf(plan: Plan): Ledger {
  const known = ledgers.get(plan);
  if (known !== undefined) return known;
  const ledger = {
    signs: new LedgerSigns(plan.rows, plan.input.sameFlowDays),
    bySign: new Set<DraftRow>(),
  };
  ledgers.set(plan, ledger);
  return ledger;
}

function linkFlow(plan: Plan, row: DraftRow): void {
  plan.notYet(row, 'date');
  linkFigure(plan, row, row.values.date ?? null);
  noteStaysBehind(row, 'a cash flow');
}

/** What is said beside a flow or a notice is in the file and in the audit trail, and not on the record. */
export function noteStaysBehind(row: DraftRow, what: string): void {
  if ((row.values.note ?? null) === null) return;
  const message = `The note stays with this file: ${what} keeps none of its own.`;
  finding(row, 'note', 'note_not_kept', message, 'note');
}

/** What each amount of the row was, as far as the ledger says it. */
function readAmounts(plan: Plan, row: DraftRow): void {
  const ledger = ledgerOf(plan);
  for (const { field, type, amount } of partsOf(row.values))
    if (type === null) typeFromSign(plan, row, amount, ledger);
    else oddSign(plan, row, { field, type, amount }, ledger.signs);
  besideColumns(plan, row);
}

const OTHERS = {
  paid: { one: 'another contribution', many: 'other contributions' },
  received: { one: 'another amount received', many: 'other amounts received' },
  cost: { one: 'another fee or expense', many: 'other fees and expenses' },
};
const GIVEN_BACK = {
  paid: 'If the money was given back, record it as a distribution or a recallable distribution.',
  received: 'If the money was paid back, record it as a contribution.',
  cost: 'If the money was given back, record it as a distribution.',
};

/** A sign that says something else than the type, going by the rest of the sheet, is asked about. */
function oddSign(
  plan: Plan,
  row: DraftRow,
  { field, type, amount }: Part & { type: string },
  signs: LedgerSigns,
): void {
  const what = plan.term('flow_type', type);
  const negative = D(amount).isNegative();
  const others = signs.against(row, type, amount);
  if (others > 0) {
    const sort = sortOf(type);
    const { one, many } = OTHERS[sort];
    finding(
      row,
      'error',
      'sign_differs',
      `The ${what} is ${negative ? 'negative' : 'positive'}, and ${others === 1 ? `${one} of this sheet is` : `${others} ${many} of this sheet are`} ${negative ? 'positive' : 'negative'}. If it takes another row back, leave both out. ${GIVEN_BACK[sort]}`,
      field,
    );
  } else if (signs.readsAsPaid(row, type, amount))
    finding(
      row,
      'error',
      'sign_differs',
      `The ${what} is negative, and so are the contributions of this sheet, so it reads as money paid. If it was received, give it without the sign. If it was paid back, record it as a contribution.`,
      field,
    );
}

const WHY_NOT = {
  one_way:
    'Give the type: none is given and no amount is negative, so nothing tells money in from money out.',
  beside_typed:
    'The type is missing, and other rows of this sheet have one. Give the type of this amount.',
  unclear:
    'Give the type: none is given, and the signs of this sheet mean one thing for one investment and the opposite for another.',
};

/** One column of amounts and no type: money out is negative, unless the sheet itself proves the opposite. */
function typeFromSign(plan: Plan, row: DraftRow, amount: string, { signs, bySign }: Ledger): void {
  const read = signs.bySign(row, amount);
  if (typeof read === 'string')
    return finding(row, 'error', 'type_missing', WHY_NOT[read], 'flowType');
  // Kept on the row, so whoever approves it reads the type it was compared with.
  row.values.flowType = read.type;
  const what = `No type is given: read as a ${plan.term('flow_type', read.type)}`;
  const by = read.turnedBy;
  if (by === null) bySign.add(row);
  finding(
    row,
    'note',
    'type_from_sign',
    by === null
      ? `${what}, because the amount is ${D(amount).isNegative() ? 'negative' : 'positive'}.`
      : // Said on every row of the sheet, so what stands behind a wall is not named in it.
        `${what}. This sheet writes what is paid in as positive: its first amount for ${isWalled(plan.input.record, by) ? `one ${by.kind}` : holderName(by)}, on the day of the ${by.kind}, is positive.`,
    'flowType',
  );
}

/** The type, the total and the parts of a row that has a column for each type. */
function besideColumns(plan: Plan, row: DraftRow): void {
  const { values } = row;
  const total = isTotal(values);
  if (total === true)
    finding(
      row,
      'note',
      'amount_is_total',
      'The amount is the total of the others in the row, so it is not counted again.',
      'amount',
    );
  if (total === false)
    finding(
      row,
      'error',
      'amount_not_total',
      `The amount, ${fmtAmount(values.amount ?? '0')}, is not the total of the others in the row. Correct one of them, or leave the amount out.`,
      'amount',
    );
  const parts = partsOf(values).filter((part) => part.field !== 'amount');
  const { flowType = null } = values;
  if (flowType !== null && parts.length > 0 && !parts.some((part) => part.type === flowType))
    finding(
      row,
      'warning',
      'type_differs',
      `The type says ${plan.term('flow_type', flowType)}, and the amount stands under ${plan.term('flow_type', parts[0]?.type ?? '')}: it is kept as that.`,
      'flowType',
    );
  const { distribution, recallable } = Object.fromEntries(parts.map((p) => [p.field, p.amount]));
  if (distribution !== undefined && recallable !== undefined)
    finding(
      row,
      'warning',
      'counted_apart',
      `The distribution and the recallable distribution are both counted, ${fmtAmount(D(distribution).abs().plus(D(recallable).abs()).toFixed(2))} in all. If one is part of the other, correct the row first.`,
      'recallable',
    );
}

/* ---- What of it is on record ---- */

const unsigned = (amount: string): string => D(amount).abs().toFixed(2);

/** The first flow on record of a position that a row speaks of and no other row has: it is this one's from here on. */
function take(
  plan: Plan,
  holder: Holder,
  is: (flow: FlowOnRecord) => boolean,
): FlowOnRecord | undefined {
  const found = plan.figures.flows.get(holder.id)?.find((f) => !plan.taken.has(f.id) && is(f));
  if (found !== undefined) plan.taken.add(found.id);
  return found;
}

function compareFlow(plan: Plan, row: DraftRow): void {
  // The form of a flow on record starts from its type and its amount.
  if (row.recordId === null) readAmounts(plan, row);
  const holder = row.subject;
  const date = row.values.date ?? null;
  if (holder === null || !isHolder(holder) || date === null) return;
  if (row.recordId !== null) return compareForm(plan, row, holder, date);
  const parts = partsOf(row.values);
  if (parts.length === 0) {
    row.figureIsNew = false;
    if (FLOW_FIELDS.some((field) => (row.values[field] ?? null) !== null))
      finding(
        row,
        'note',
        'no_amount',
        'Every amount of this row is zero, so there is no flow to record.',
      );
    return;
  }
  // A row that is asked about leaves the flow on record to one that reads well (settleFlows).
  if (hasError(row) && !row.done) return;
  for (const { type, amount: written } of parts) {
    if (type === null) continue;
    const amount = asKept(date, type, written);
    const twin = plan.twinOf(row, `${holder.id}|${date}|${type}|${amount}`);
    const isThis = (f: FlowOnRecord): boolean =>
      f.date === date && f.type === type && f.amount === amount;
    const same = take(plan, holder, isThis);
    if (same !== undefined) {
      row.figure ??= same.id;
      continue;
    }
    if (twin !== null) givenTwice(row, twin, 'flow');
    if (plan.figures.takenOut.get(holder.id)?.some(isThis) === true)
      finding(
        row,
        'warning',
        'taken_out',
        'This flow was on record and somebody took it out. Reject this row if it is not to count again.',
      );
    row.writes.push({ what: 'flow', holder, date, type, amount, corrects: null, movedFrom: null });
  }
  const added = row.writes.filter((write) => write.what === 'flow');
  row.figureIsNew = added.length > 0;
  if (added.length > 0) beforeItBegan(row, holder, date, 'date');
  if (added.some(({ type }) => sortOf(type) === 'paid')) afterItEnded(row, holder, date, 'date');
  if (added.length > 0 && added.length < parts.length)
    finding(
      row,
      'note',
      'part_on_record',
      `Part of this row is on record already: ${plural(added.length, 'flow')} of its ${parts.length} ${added.length === 1 ? 'is' : 'are'} added.`,
    );
}

/** Two rows that say the same are two flows, and a new one says which row it equals. */
export function givenTwice(row: DraftRow, first: DraftRow, what: 'flow' | 'notice'): void {
  finding(
    row,
    'warning',
    `same_${what}`,
    `${rowWords(first, row)} gives the same ${what}, and both are counted. Reject one of the two if it is the same money.`,
  );
}

/** The form of a flow on record: its date, its type, its amount, and where it belongs. */
function compareForm(plan: Plan, row: DraftRow, holder: Holder, date: string): void {
  const from = row.holders.at(-1) ?? holder;
  const flow = plan.figures.flows.get(from.id)?.find((f) => f.id === row.recordId);
  if (flow === undefined) return;
  row.figure = flow.id;
  row.figureIsNew = false;
  const [part, second] = partsOf(row.values);
  if (second !== undefined)
    return finding(
      row,
      'error',
      'several_flows',
      'This form is about one flow. Add the other amount as a new one.',
      second.field,
    );
  besideColumns(plan, row);
  if ((part?.type ?? row.values.flowType ?? null) === null)
    finding(
      row,
      'note',
      'type_kept',
      'A flow always has a type, so the one on record is kept.',
      'flowType',
    );
  const type = part?.type ?? row.values.flowType ?? flow.type;
  const amount = part === undefined ? '0.00' : asKept(date, type, part.amount);
  const out = part === undefined;
  const moved = from !== holder;
  compareFields(
    row,
    { date: flow.date, flowType: flow.type, amount: unsigned(flow.amount) },
    { date, flowType: type, amount: unsigned(amount) },
    { from, to: holder },
  );
  if (row.changes.length === 0) return;
  if (out)
    finding(
      row,
      'warning',
      'flow_taken_out',
      'An amount of zero takes this flow out of the record: it counts nowhere any more, and its history is kept.',
      'amount',
    );
  else {
    beforeItBegan(row, holder, date, 'date');
    if (sortOf(type) === 'paid') afterItEnded(row, holder, date, 'date');
    const equal = plan.figures.flows
      .get(holder.id)
      ?.some((f) => f.id !== flow.id && f.date === date && f.type === type && f.amount === amount);
    if (equal === true)
      finding(
        row,
        'warning',
        'same_flow',
        'The record has another flow with this date, type and amount, and both are counted.',
      );
  }
  if (flow.noticeId !== null)
    finding(
      row,
      'warning',
      'from_notice',
      'A capital notice booked this flow and keeps its own date and amount. Correct the notice too if it was wrong.',
    );
  row.writes.push({
    what: 'flow',
    holder,
    date,
    type,
    amount,
    corrects: flow,
    movedFrom: moved ? from : null,
  });
}

/** What the form of a flow or a notice changes, each under the label of its field, and where it belongs. */
export function compareFields(
  row: DraftRow,
  was: Facts,
  is: Facts,
  { from, to }: { from: Holder; to: Holder },
): void {
  const [before, after] =
    from === to
      ? [was, is]
      : [
          { ...was, ...namesOf(from) },
          { ...is, ...namesOf(to) },
        ];
  const labels = new Map(bookFieldsOf(row.kind).map(({ key, label }) => [key, label]));
  for (const [field, now = null] of Object.entries(after)) {
    const [label, old = null] = [labels.get(field), before[field]];
    if (label !== undefined && old !== now)
      row.changes.push({ label, field, before: old, after: now });
  }
}

/** The names a figure is found by, as its form shows them. */
function namesOf(holder: Holder): Record<(typeof NAMING)[number], Text> {
  const own = holder.kind === 'commitment';
  return {
    investmentNumber: (own ? holder.position : holder)?.number ?? null,
    company: own ? null : holder.company.name,
    fund: holder.fund?.name ?? null,
    vehicle: holder.vehicle.name,
    client: own ? (holder.client?.name ?? null) : null,
  };
}

/* ---- What may be a slip, once every row is compared ---- */

function settleFlows(plan: Plan): void {
  // Once every row that reads well has its flow, one that is asked about still speaks of the day and the amount.
  for (const row of plan.rows) {
    const { subject: holder } = row;
    if (row.kind !== 'cash_flow' || row.done || !hasError(row)) continue;
    if (holder === null || !isHolder(holder)) continue;
    for (const part of partsOf(row.values))
      take(
        plan,
        holder,
        (f) => f.date === row.values.date && unsigned(f.amount) === unsigned(part.amount),
      );
  }
  leftOut(plan, sameMoney(plan));
  comesInFirst(plan);
}

/** Every position begins with money paid in, so a first flow that comes in may be read the wrong way round. */
function comesInFirst(plan: Plan): void {
  const { bySign } = ledgerOf(plan);
  const first = new Map<Holder, { date: string; row: DraftRow }>();
  for (const row of bySign)
    for (const write of row.writes) {
      if (write.what !== 'flow' || hasError(row)) continue;
      const known = first.get(write.holder);
      if (known === undefined || write.date < known.date)
        first.set(write.holder, { date: write.date, row });
    }
  for (const [holder, { date, row }] of first) {
    if (row.writes.some((w) => w.what === 'flow' && D(w.amount).isNegative())) continue;
    if (plan.figures.flows.get(holder.id)?.some((flow) => flow.date <= date) === true) continue;
    finding(
      row,
      'warning',
      'comes_in_first',
      `This is the first flow known for ${holderName(holder)}, and it is read as money coming in. If this sheet writes what is paid in as positive, give the type of each amount.`,
      'amount',
    );
  }
}

/** A flow on record that no row of the file gives, and where it stands. */
interface Left {
  holder: Holder;
  flow: FlowOnRecord;
}

/**
 * A corrected ledger comes back with a date, an amount, a type or an investment put right. The
 * flow it had before is still on record and no row gives it any more, so the two would count
 * twice: the row says so. Answers the flows on record that were asked about.
 */
function sameMoney(plan: Plan): Set<string> {
  const { sameFlowDays, record } = plan.input;
  /** By the day and the amount, whatever the type and wherever they stand. */
  const byMoney = new Map<string, Left[]>();
  const moneyOf = ({ date, amount }: { date: string; amount: string }): string =>
    `${date}|${unsigned(amount)}`;
  for (const holder of new Set(plan.rows.map((row) => row.subject))) {
    if (holder === null || !isHolder(holder)) continue;
    for (const flow of plan.figures.flows.get(holder.id) ?? []) {
      if (plan.taken.has(flow.id)) continue;
      const list = byMoney.get(moneyOf(flow));
      if (list === undefined) byMoney.set(moneyOf(flow), [{ holder, flow }]);
      else list.push({ holder, flow });
    }
  }
  const slipOf = (write: FlowWrite): Left | undefined => {
    const { holder } = write;
    const alike = (plan.figures.flows.get(holder.id) ?? []).filter(
      (f) => f.type === write.type && !plan.taken.has(f.id),
    );
    const [from, to] = [addDays(write.date, -sameFlowDays), addDays(write.date, sameFlowDays)];
    const flow =
      alike.find((f) => f.amount === write.amount && f.date >= from && f.date <= to) ??
      alike.find((f) => f.date === write.date);
    if (flow !== undefined) return { holder, flow };
    const money = byMoney.get(moneyOf(write)) ?? [];
    return (
      money.find((left) => left.holder === holder) ??
      // One that stands behind a wall is never brought up beside another investment.
      money.find((left) => !isWalled(record, left.holder))
    );
  };
  const asked = new Set<string>();
  for (const row of plan.rows) {
    if (row.kind !== 'cash_flow' || row.done || hasError(row)) continue;
    for (const write of row.writes) {
      if (write.what !== 'flow' || write.corrects !== null) continue;
      const slip = slipOf(write);
      if (slip === undefined) continue;
      const { holder, flow } = slip;
      asked.add(flow.id);
      if (holder !== write.holder) mention(row, holder);
      finding(
        row,
        'warning',
        'same_money',
        `On record for ${fmtDate(flow.date)}${holder === write.holder ? '' : ` under ${holderName(holder)}`}: ${plan.term('flow_type', flow.type)}, ${fmtAmount(unsigned(flow.amount))}. If this is the same money, keep one of the two, because both count.`,
      );
    }
  }
  return asked;
}

/** The days a sheet runs over, the types it gives, and a row to say something of each position beside. */
interface Covered {
  from: string;
  to: string;
  types: Set<string>;
  rows: Map<Holder, DraftRow>;
}
/** How many flows one sentence lists. */
const LISTED = 5;

/**
 * What a corrected ledger no longer gives is still on record, and still counts. So every flow on
 * record within the days of a sheet, of a type the sheet gives, that no row gives and nobody was
 * asked about is said beside a row of its investment.
 */
function leftOut(plan: Plan, asked: ReadonlySet<string>): void {
  const sheets = new Map<string, Covered>();
  for (const row of plan.rows) {
    const { date = null } = row.values;
    if (row.kind !== 'cash_flow' || row.recordId !== null || date === null) continue;
    const sheet = sheets.get(row.sheet) ?? {
      from: date,
      to: date,
      types: new Set(),
      rows: new Map<Holder, DraftRow>(),
    };
    sheets.set(row.sheet, sheet);
    if (date < sheet.from) sheet.from = date;
    if (date > sheet.to) sheet.to = date;
    for (const { type } of partsOf(row.values)) if (type !== null) sheet.types.add(type);
    const { subject: holder } = row;
    if (row.done || holder === null || !isHolder(holder)) continue;
    // A row that adds a flow is the one a person looks at.
    if (row.writes.length > 0 || (sheet.rows.get(holder)?.writes.length ?? 0) === 0)
      sheet.rows.set(holder, row);
  }
  for (const { from, to, types, rows } of sheets.values())
    for (const [holder, row] of from === to ? [] : rows) {
      const left = (plan.figures.flows.get(holder.id) ?? []).filter(
        (f) =>
          !plan.taken.has(f.id) &&
          !asked.has(f.id) &&
          types.has(f.type) &&
          f.date >= from &&
          f.date <= to,
      );
      if (left.length === 0) continue;
      const list = left
        .slice(0, LISTED)
        .map(
          (f) =>
            `${plan.term('flow_type', f.type)}, ${fmtAmount(unsigned(f.amount))}, ${fmtDate(f.date)}`,
        )
        .join('; ');
      const more = left.length > LISTED ? `; and ${left.length - LISTED} more` : '';
      const one = left.length === 1;
      finding(
        row,
        'warning',
        'left_out_of_sheet',
        `The record has ${one ? 'a flow' : plural(left.length, 'flow')} of ${holderName(holder)} that this sheet does not give: ${list}${more}. ${one ? 'It still counts' : 'They still count'}. If the ledger was corrected, correct ${one ? 'it in its form, or set its amount to zero to take it out' : 'them in their form, or set their amount to zero to take them out'}.`,
      );
    }
}

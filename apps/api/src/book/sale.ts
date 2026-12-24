import { randomUUID } from 'node:crypto';
import {
  D,
  ZERO,
  addDays,
  isStatedTotal,
  latestLocked,
  partSold,
  saleOfAll,
  statementInForce,
  summarizeFlows,
} from '@pb/calc';
import type { DecimalValue } from '@pb/calc';
import { STALE_ROW_VERSION_CODE } from '@pb/contracts';
import type { BookFinding, BookKind, BookSaleBody, BookValues } from '@pb/contracts';
import { SALE_SPECS } from '@pb/validation';
import type { BookLists } from '@pb/validation';
import { fmtDate } from '../common/dates.js';
import { fmtAmount, fmtShare } from '../common/format.js';
import { compareText } from '../common/order.js';
import { ProblemError } from '../common/problem.js';
import type { InvestmentBaseRow } from '../portfolio/loaders.js';
import { typedFlows } from '../portfolio/metrics.js';
import { costBefore, partsIn, partsSoldBy, takenByParts } from '../portfolio/parts-sold.js';
import type { HeldPosition, SaleMoney } from '../portfolio/parts-sold.js';
import { rowOfForm, toCorrect, undated } from './form.js';
import type { Facts, PlannedRow, Text } from './model.js';
import type { RowInput } from './plan.js';
import { checkFields, fieldMissing } from './values.js';

/*
 * A sale that a person records (decision 0041, D27; docs/08 section 27). The few answers of its
 * form become the rows a file would have said it in: the exit date or the part sold, the payment,
 * the notice of what is still to come and the value of what is owed. Those go through the plan and
 * the writing that every row goes through, so nothing here writes; and what the plan finds wrong
 * with one of them is said beside the answer it came from.
 */

export const SALE_FORM = 'Sale form';

const FLOW_TYPE = 'flow_type.distribution';
const NOTICE_TYPE = 'notice_type.distribution';
/** Later than every day of the record. */
export const EVER = '9999-12-31';

/** An investment about to be recorded as sold: how it stands on record, and what it received. */
export interface SoldPosition {
  row: InvestmentBaseRow;
  held: HeldPosition;
  money: SaleMoney;
  /** As its form shows it. */
  record: BookValues;
}

/** Money of the sale: on record already, or recorded with it under the id it is given here. */
interface Payment {
  id: string;
  date: string;
  amount: string;
  isNew: boolean;
}
interface Awaited {
  id: string;
  issueDate: string;
  dueDate: string;
  amount: string;
  isNew: boolean;
}

interface Sale {
  body: BookSaleBody;
  values: BookValues;
  soldOn: string;
  position: SoldPosition;
  today: string;
  /** The payments and notices that are the money of a part sold before. */
  taken: ReadonlySet<string>;
}

/** Stops with what has to be put right, beside the answer it is about. */
function refuse(field: string, message: string): never {
  throw toCorrect([{ code: 'sale', severity: 'error', message, field, cell: null }]);
}

/** What the form says, each answer checked the way every field of the book is. */
function answersOf(
  { sort, values, paymentId, noticeId }: BookSaleBody,
  lists: BookLists,
): BookValues {
  const { fields } = SALE_SPECS[sort];
  const checked = checkFields({ fields, of: 'sale' }, values, lists);
  const isGiven = (key: string): boolean =>
    (checked.values[key] ?? null) !== null || checked.findings.some(({ field }) => field === key);
  // What is on record is not asked again, and is not said a second way.
  const known = [
    ...(paymentId === undefined ? [] : ['received', 'receivedOn']),
    ...(noticeId === undefined ? [] : ['toCome', 'expectedOn']),
  ];
  const twice = known.find(isGiven);
  if (twice !== undefined)
    refuse(twice, 'What you chose on record says this already. Leave it empty, or choose nothing.');
  const lacking = fields.filter(
    ({ key, required }) => required === true && !known.includes(key) && !isGiven(key),
  );
  const findings = [...checked.findings, ...lacking.map(fieldMissing)];
  if (findings.length > 0) throw toCorrect(findings);
  return checked.values;
}

/** Whether it can have been sold on that day, by what the record says of it. */
function requireHeldThen({ body, soldOn, position, today }: Sale): void {
  const { entryDate, entryDateBasis, exitDate } = position.row;
  if (soldOn > today)
    refuse(
      'soldOn',
      `It lies ahead of today, ${fmtDate(today)}. Record it once that day has come.`,
    );
  if (soldOn < entryDate)
    refuse(
      'soldOn',
      entryDateBasis === 'stated'
        ? `It is before the investment date, ${fmtDate(entryDate)}. Correct one of the two.`
        : `It is before ${fmtDate(entryDate)}, the first day known for this investment. Check the year, or give the investment date in the form of the holding first.`,
    );
  const part = partsIn(position.held.statements).find(({ asOf }) => asOf > soldOn);
  if (body.sort === 'whole' && part !== undefined)
    refuse(
      'soldOn',
      `A part sold on ${fmtDate(part.asOf)} is on record, so not all of it was gone by then. Give a later day, or correct that part in the form of the holding first.`,
    );
  if (exitDate === null) return;
  if (body.sort === 'whole' && exitDate !== soldOn)
    refuse(
      'soldOn',
      `It is on record as sold on ${fmtDate(exitDate)}. Give that day, or correct the exit date in the form of the holding first.`,
    );
  if (exitDate > soldOn) return;
  if (body.sort === 'part')
    refuse(
      'soldOn',
      `It is on record as sold on ${fmtDate(exitDate)}, so no part of it is left to sell. If only a part was sold that day, take the exit date out in the form of the holding first.`,
    );
  if (body.sort === 'write_off')
    refuse(
      'soldOn',
      `It is on record as sold on ${fmtDate(exitDate)}. When nothing more is coming for it, give it a value of zero for a day from then on.`,
    );
}

/** What it brought so far; null when nothing came. A payment on record is taken, and none is added beside it. */
function receivedFor({ body, values, soldOn, position, today, taken }: Sale): Payment | null {
  const { receipts } = position.money;
  if (body.paymentId !== undefined) {
    const named = receipts.find(({ id }) => id === body.paymentId);
    if (named === undefined || named.date < soldOn || taken.has(named.id))
      refuse(
        'received',
        'The payment you chose is not one of this investment from the day of the sale on, or it is the money of a part sold before. Choose another.',
      );
    return { id: named.id, date: named.date, amount: named.amount, isNew: false };
  }
  const { receivedOn = null } = values;
  const amount = D(values.received ?? '0');
  if (amount.isZero()) {
    if (receivedOn !== null)
      refuse('receivedOn', 'Nothing was received by what you say, so leave this day empty.');
    return null;
  }
  const date = receivedOn ?? soldOn;
  if (date < soldOn)
    refuse(
      'receivedOn',
      'It is before the day of the sale. Give the earlier of the two as the day it was sold.',
    );
  if (date > today)
    refuse(
      'receivedOn',
      `It lies ahead of today, ${fmtDate(today)}. Give what has not come yet as still to come, with the day you expect it.`,
    );
  const equal = receipts.filter(
    (one) => one.date === date && one.flowType === FLOW_TYPE && D(one.amount).eq(amount),
  );
  const same = equal.find(({ id }) => !taken.has(id));
  if (same !== undefined) return { id: same.id, date, amount: same.amount, isNew: false };
  if (equal.length > 0)
    refuse(
      'received',
      `The ${fmtAmount(amount.toFixed())} received on ${fmtDate(date)} is on record as the money of a part sold before. If this is another payment, give the day it came.`,
    );
  return { id: randomUUID(), date, amount: amount.toFixed(2), isNew: true };
}

/** What is still to come for it; null when nothing is. */
function awaitedFor(sale: Sale, received: Payment | null): Awaited | null {
  const { body, values, soldOn, position, taken } = sale;
  const open = position.money.notices.filter((notice) => notice.isOpen && !taken.has(notice.id));
  if (body.noticeId !== undefined) {
    const named = open.find(({ id }) => id === body.noticeId);
    if (named === undefined)
      refuse(
        'toCome',
        'The notice you chose is not one this investment still waits for, or it is the money of a part sold before. Choose another.',
      );
    return { ...named, isNew: false };
  }
  const { expectedOn = null } = values;
  const amount = D(values.toCome ?? '0');
  if (amount.isZero()) {
    if (expectedOn !== null)
      refuse('toCome', 'Give what is still to come on that day, or leave the day empty.');
    return null;
  }
  if (expectedOn === null)
    refuse('expectedOn', 'Give the day you expect the rest, so that it is waited for.');
  if (received === null && expectedOn < soldOn)
    refuse('expectedOn', 'It is before the day of the sale. Give the day you expect the money.');
  if (received !== null && expectedOn <= received.date)
    refuse(
      'expectedOn',
      `The rest comes after what was received on ${fmtDate(received.date)}. Give a later day.`,
    );
  // From the day after the money that came: a rest of the same amount is not paid by that.
  const issueDate = received === null ? soldOn : addDays(received.date, 1);
  const same = open.find(
    (one) => one.issueDate === issueDate && one.dueDate === expectedOn && D(one.amount).eq(amount),
  );
  if (same !== undefined) return { ...same, isNew: false };
  return {
    id: randomUUID(),
    issueDate,
    dueDate: expectedOn,
    amount: amount.toFixed(2),
    isNew: true,
  };
}

/* ---- What a part of it cost ---- */

const costWords = (amount: Text): string => (amount === null ? 'not on record' : fmtAmount(amount));

/** The cost of the part and of what is left, held against what was at cost just before. */
function costOfPart({ body, values, soldOn, position }: Sale): Facts {
  const { shareSold = null, costSold = null, costLeft = null } = values;
  if (shareSold === null || costSold === null) throw new Error('a part was not read to its end');
  if (D(shareSold).lte(0) || D(shareSold).gte(1))
    refuse(
      'shareSold',
      'A part is more than nothing and less than all of it. For the whole, choose All of it.',
    );
  const ofTheDay = partsIn(position.held.statements).find(({ asOf }) => asOf === soldOn);
  if (ofTheDay !== undefined)
    refuse(
      'soldOn',
      `A part sold on ${fmtDate(soldOn)} is on record: ${fmtShare(ofTheDay.shareSold)} of it, at a cost of ${fmtAmount(ofTheDay.costSold)}. Give this one another day, or correct that one in the form of the holding.`,
    );
  const { amount: held } = costBefore(position.held, soldOn);
  const { costShown } = body;
  const isAsShown =
    costShown === undefined ||
    (held === null || costShown === null ? held === costShown : D(held).eq(costShown));
  if (!isAsShown)
    throw new ProblemError(
      412,
      STALE_ROW_VERSION_CODE,
      'Someone changed the record after the form was opened, so nothing was written.',
      [
        {
          path: 'values.costSold',
          message: `What was held at cost is ${costWords(held)} by now, and was ${costWords(costShown)} when the form was opened. Look at it again.`,
        },
      ],
    );
  if (held === null) {
    if (costLeft === null)
      refuse(
        'costLeft',
        'The record does not say what was invested, so give the cost of what is left too.',
      );
    return { shareSold, costSold, cost: costLeft };
  }
  if (D(costSold).gt(held))
    refuse(
      'costSold',
      `The record has ${fmtAmount(held)} at cost just before, so the part cannot have cost more.`,
    );
  const { costLeft: left } = partSold({
    costHeld: held,
    shareSold,
    costSold,
    received: null,
    toCome: '0',
  });
  const cost = D(left ?? '0').toFixed(2);
  if (costLeft !== null && !D(costLeft).eq(cost))
    refuse(
      'costLeft',
      `The record has ${fmtAmount(held)} at cost just before, which leaves ${fmtAmount(cost)}. Leave this empty, or correct the cost of the part.`,
    );
  return { shareSold, costSold, cost };
}

/** Whether a total stated to its last digit is short of what came in. */
const lacks = (stated: DecimalValue, came: DecimalValue): boolean =>
  stated.lt(came) && !isStatedTotal(stated, came);

/**
 * What a schedule of the day itself has to say once the sale is on record. It holds the money of
 * its own day, so what it says was received takes in the payment that is added; and one that says
 * nothing had come back gives its cost for what was paid in (docs/08 rule 18.3), which a cost that
 * a part was taken from is not any more.
 */
function scheduleOfTheDay({ body, soldOn, position }: Sale, received: Payment | null): Facts {
  const said = position.held.statements.find((s) => s.source === 'schedule' && s.asOf === soldOn);
  if (said === undefined || said.distributions === null) return {};
  const facts: Record<string, string> = {};
  if (received?.isNew === true && received.date === soldOn) {
    const onRecord = typedFlows(position.held.flows).filter(({ date }) => date <= soldOn);
    const came = summarizeFlows(onRecord).distributions.plus(received.amount);
    if (lacks(D(said.distributions), came))
      facts.distributions = D(said.distributions).plus(received.amount).toFixed(2);
  }
  const saysPaidIn = said.paidIn === null && said.cost !== null && D(said.distributions).isZero();
  if (body.sort === 'part' && saysPaidIn && said.cost !== null)
    facts.paidIn = D(said.cost).toFixed(2);
  return facts;
}

/* ---- What it is worth from that day on ---- */

interface Worth {
  /** The value to keep for the day; null when the record says it without one. */
  value: Text;
  note: Text;
  /** What the record says beside it that cannot be so too. */
  warnings: BookFinding[];
}
const warn = (code: string, field: string, message: string): BookFinding => ({
  code,
  severity: 'warning',
  message,
  field,
  cell: null,
});

/** What is still to come for the parts sold before, as it was at the end of a day. */
const owedForParts = ({ position }: Sale, asOf: string): DecimalValue =>
  partsSoldBy(position.held.statements, position.money, asOf).reduce(
    (sum, { part }) => sum.plus(part.toCome),
    ZERO,
  );

function worthOfRest(
  sale: Sale,
  received: Payment | null,
  awaited: Awaited | null,
  schedule: Facts,
): Worth {
  const { body, values, soldOn, position } = sale;
  const { flows, statements, valuations: marks } = position.held;
  if (body.sort === 'write_off') {
    const owed = owedForParts(sale, soldOn);
    return {
      value: '0.00',
      note: body.reason ?? null,
      warnings: owed.isZero()
        ? []
        : [
            warn(
              'owed_for_part',
              'value',
              `The record still waits for ${fmtAmount(owed.toFixed())} for a part sold before, and a value of zero counts that as lost too. If it is still expected, give it as the value of this day.`,
            ),
          ],
    };
  }
  if (body.sort === 'part') {
    const { valueLeft = null } = values;
    const ofTheDay = latestLocked(
      marks.filter((mark) => mark.periodEnd === soldOn),
      soldOn,
    );
    if (valueLeft === null) {
      if (ofTheDay !== null)
        refuse(
          'valueLeft',
          `A value of ${fmtAmount(ofTheDay.fairValue)} is on record for ${fmtDate(soldOn)}, the day of the sale. Give the value of what is left: it takes the place of that one, with a reason.`,
        );
      return { value: null, note: null, warnings: [] };
    }
    // A value holds the money of its own day; what came for the part later was still owed then.
    const value = D(valueLeft)
      .plus(awaited?.amount ?? 0)
      .plus(received !== null && received.date > soldOn ? received.amount : 0)
      .plus(owedForParts(sale, soldOn));
    return {
      value: value.toFixed(2),
      note: `What was left after the part sold on ${fmtDate(soldOn)}, with what was still to come for it.`,
      warnings: [],
    };
  }
  const { value, saidLater } = saleOfAll({
    flows: typedFlows(flows),
    marks,
    statements: statements.map((said) =>
      said.source === 'schedule' && said.asOf === soldOn ? { ...said, ...schedule } : said,
    ),
    soldOn,
    received: received?.isNew === true ? received : null,
    toCome: owedForParts(sale, EVER).plus(awaited?.amount ?? 0),
  });
  return {
    value: value === null ? null : D(value).toFixed(2),
    note:
      value === null
        ? null
        : `What was owed for the sale of ${fmtDate(soldOn)}, with the money of that day.`,
    warnings:
      saidLater === null
        ? []
        : [
            warn(
              LATER_VALUE,
              'exitDate',
              `The record has a value of ${fmtAmount(saidLater.value)} at ${fmtDate(saidLater.date)}, after the sale, and from that day on it counts as what is still owed. By what you entered that is ${fmtAmount(saidLater.owed)}. Correct the value if it was given without the sale.`,
            ),
          ],
  };
}

/** What the plan says of any exit date with a value after it: the sale says it with both amounts. */
const LATER_VALUE = 'after_it_ended';

/**
 * A total stated for a later day takes the place of the payments up to then (docs/08 rule 18.3), so
 * one that does not know of the sale leaves its money out from that day on.
 */
function totalsWithoutIt({ position }: Sale, received: Payment | null): BookFinding[] {
  if (received?.isNew !== true) return [];
  const { flows, statements } = position.held;
  const later = statements
    .filter(({ asOf }) => asOf > received.date)
    .sort((a, b) => compareText(a.asOf, b.asOf));
  for (const { asOf, ...said } of later) {
    const total = statementInForce([{ ...said, asOf }], asOf)?.distributions ?? null;
    const onRecord = summarizeFlows(typedFlows(flows).filter(({ date }) => date <= asOf));
    if (total === null || !lacks(total, onRecord.distributions.plus(received.amount))) continue;
    return [
      warn(
        'later_total',
        'distributions',
        `What is on record for ${fmtDate(asOf)} says that ${fmtAmount(total.toFixed())} had been received by then, less than the payments with this one. From that day on it is the one that counts, so correct it too if it was stated without the sale.`,
      ),
    ];
  }
  return [];
}

/* ---- The rows ---- */

export interface SaleRows {
  rows: RowInput[];
  /** The notice of what is still to come, when there is one. */
  noticeId: Text;
  /** Leaves on the compared rows what is news to the person, in the words of a sale. */
  tidy: (rows: readonly PlannedRow[]) => void;
  /** What is wrong with the compared rows, each beside the answer it came from. */
  wrongIn: (rows: readonly PlannedRow[]) => BookFinding[];
}

/** The answer each field of a row was made from; what is made from none is said of the whole form. */
const ANSWER_OF: Partial<Record<BookKind, Readonly<Record<string, string>>>> = {
  holding: {
    exitDate: 'soldOn',
    asOf: 'soldOn',
    shareSold: 'shareSold',
    costSold: 'costSold',
    cost: 'costLeft',
    distributions: 'received',
  },
  cash_flow: { date: 'receivedOn', amount: 'received' },
  notice: { dueDate: 'expectedOn', amount: 'toCome' },
  mark: { asOf: 'soldOn', value: 'valueLeft' },
};

export function rowsOfSale(
  body: BookSaleBody,
  position: SoldPosition,
  { lists, today }: { lists: BookLists; today: string },
): SaleRows {
  const values = answersOf(body, lists);
  const { row, held, record } = position;
  const sale: Sale = {
    body,
    values,
    soldOn: values.soldOn ?? '',
    position,
    today,
    taken: takenByParts(partsIn(held.statements)),
  };
  const { soldOn } = sale;
  requireHeldThen(sale);
  const isWriteOff = body.sort === 'write_off';
  if (isWriteOff && body.reason === undefined) throw noReason();
  const received = isWriteOff ? null : receivedFor(sale);
  const awaited = isWriteOff ? null : awaitedFor(sale, received);
  if (received === null && awaited === null) requireNothingCame(sale);
  const part = body.sort === 'part' ? costOfPart(sale) : {};
  const schedule = scheduleOfTheDay(sale, received);
  const worth = worthOfRest(sale, received, awaited, schedule);
  const { value, note } = worth;
  const warnings = [...worth.warnings, ...totalsWithoutIt(sale, received)];

  const made: Omit<RowInput, 'no' | 'row' | 'sheet' | 'cells'>[] = [];
  const add = (kind: BookKind, sent: BookValues, more: Partial<RowInput> = {}): void => {
    const isHolding = kind === 'holding';
    const form = { kind, sent, held: isHolding ? undated('holding', record) : null };
    made.push({ kind, recordId: isHolding ? row.id : null, ...rowOfForm(form, lists), ...more });
  };
  const { investmentNumber, vehicleName: vehicle } = row;
  if (!isWriteOff) {
    const figures = { ...schedule, ...part };
    add(
      'holding',
      {
        ...(body.sort === 'whole' ? { exitDate: soldOn } : {}),
        ...(Object.keys(figures).length === 0 ? {} : { asOf: soldOn, ...figures }),
      },
      { beside: { saleFlowId: received?.id ?? null, saleNoticeId: awaited?.id ?? null } },
    );
  }
  if (received?.isNew === true)
    add(
      'cash_flow',
      { investmentNumber, date: received.date, flowType: FLOW_TYPE, amount: received.amount },
      { newId: received.id },
    );
  if (awaited?.isNew === true) {
    const { issueDate, dueDate, amount } = awaited;
    add(
      'notice',
      { noticeType: NOTICE_TYPE, investmentNumber, vehicle, issueDate, dueDate, amount },
      { newId: awaited.id },
    );
  }
  if (value !== null) add('mark', { investmentNumber, asOf: soldOn, value, note });

  const answerTo = ({ kind }: PlannedRow, field: Text): Text => {
    const answer = ANSWER_OF[kind]?.[field ?? ''] ?? null;
    const isAsked = SALE_SPECS[body.sort].fields.some(({ key }) => key === answer);
    if (answer === 'receivedOn' && (values.receivedOn ?? null) === null) return 'soldOn';
    return isAsked ? answer : kind === 'mark' ? 'soldOn' : null;
  };
  return {
    rows: made.map((one, at) => ({ ...one, no: at + 1, row: at + 1, sheet: SALE_FORM, cells: {} })),
    noticeId: awaited?.id ?? null,
    tidy: (rows) => {
      for (const { kind, no, findings } of rows) {
        const said = findings.filter(({ code, field }) =>
          kind === 'holding'
            ? code !== LATER_VALUE
            : // The day a notice of a sale starts from is ours, and no answer.
              !(kind === 'notice' && code === 'date_ahead' && field === 'issueDate'),
        );
        findings.splice(0, findings.length, ...said, ...(no === 1 ? warnings : []));
      }
    },
    wrongIn: (rows) =>
      rows.flatMap((one) =>
        one.findings
          .filter(({ severity }) => severity === 'error')
          .map((finding) => ({ ...finding, field: answerTo(one, finding.field) })),
      ),
  };
}

function noReason(): ProblemError {
  const message = 'Say why it is worth nothing: the reason is kept with the value.';
  return new ProblemError(400, 'validation', message, [{ path: 'reason', message }]);
}

/** No money at all is a loss of everything: it is said in so many words, or it is an answer forgotten. */
function requireNothingCame({ body, values }: Sale): void {
  if (body.sort === 'part')
    refuse('received', 'Give what was received for the part, or what is still to come.');
  if (body.sort === 'whole' && (values.toCome ?? null) === null)
    refuse(
      'toCome',
      'Nothing came, and nothing is said to be on its way. Give what is still to come, or 0 when it was sold for nothing.',
    );
}

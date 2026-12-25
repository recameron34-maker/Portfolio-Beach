import { D } from '@pb/calc';
import { z } from 'zod';
import { dealNextBody, dealNextShape } from './deal-next.js';
import * as s from './schemas.js';

/**
 * The Phase 3 controls (decision 0013): the valuation workflow commands (M10), capital notice
 * commands with the wire register and trade tickets (M16, SEC-12), deal change requests (M11),
 * the pipeline's opportunity record with its stage commands (M5 skeleton) and the closing record
 * with its checklist, allocations and legal terms (M8, M22). Bodies are strict; money travels as
 * decimal strings; reasons are bounded plain text. The route table these serve is CONTROL_ROUTES
 * (routes-controls.ts): the preview simulates them client side through @pb/workflows until the
 * API serves them (wave 2).
 */

/* ---- Shared shapes ---- */

/**
 * The person, wire instruction and trade ticket shapes live in schemas.ts, since the notice
 * detail carries them (M16); they are re-exported here so the imports written against this file
 * keep working.
 */
import {
  callbackNumberSource,
  callbackResult,
  capitalNoticeAlert,
  person,
  releaseBlocker,
  tradeTicketRow,
  tradeTicketState,
  wireCallback,
  wireCounterparty,
  wireInstructionRow,
  wireInstructionState,
} from './schemas.js';

export {
  callbackNumberSource,
  callbackResult,
  capitalNoticeAlert,
  person,
  releaseBlocker,
  tradeTicketRow,
  tradeTicketState,
  wireCallback,
  wireCounterparty,
  wireInstructionRow,
  wireInstructionState,
};
export type {
  CallbackNumberSource,
  CallbackResult,
  CapitalNoticeAlert,
  Person,
  ReleaseBlocker,
  TradeTicketRow,
  TradeTicketState,
  WireCallback,
  WireCounterparty,
  WireInstructionRow,
  WireInstructionState,
} from './schemas.js';

/** A record another one points at by id, with its display name. */
const namedRef = z.object({ id: s.uuid, name: z.string() });

/** A reason a person writes on a command: at least a few words, bounded, no control characters. */
const reason = s.plainText(500).min(3);

/** A decimal string strictly above zero (an amount, a commitment). */
export const positiveDecimal = s.decimalString.refine(
  (value) => !value.startsWith('-') && /[1-9]/.test(value),
  'Must be above zero',
);

/** Money as numeric(20,2) stores it: at most 18 digits before the decimal point and two after. */
const MONEY_PATTERN = /^\d{1,18}(\.\d{1,2})?$/;

/**
 * Money above zero that the database stores exactly as sent (mon.valuation.fair_value is
 * numeric(20,2)): a third decimal would be rounded and a nineteenth digit would overflow, so
 * both are refused at the boundary and what is audited is what was sent and what is stored.
 */
export const positiveMoney = z
  .string()
  .regex(
    MONEY_PATTERN,
    'An amount above zero: at most 18 digits before the decimal point and two after',
  )
  .refine((value) => !MONEY_PATTERN.test(value) || /[1-9]/.test(value), 'Must be above zero');

/** The same with zero: the fair value of a version, which fairValueRefusal holds to its position. */
export const fairValueMoney = z
  .string()
  .regex(MONEY_PATTERN, 'An amount in digits: at most 18 before the decimal point and two after');

/**
 * Why a version may not carry a fair value, null when it may. The mark of a position still held
 * is above zero. From the day it was sold a mark says what is still owed for it, and that may be
 * nothing (docs/08 section 2, "After a sale").
 */
export function fairValueRefusal(
  fairValue: string,
  { periodEnd, exitDate }: { periodEnd: string; exitDate: string | null },
): string | null {
  const value = D(fairValue);
  const soldByThen = exitDate !== null && exitDate <= periodEnd;
  return value.gt(0) || (value.isZero() && soldByThen) ? null : 'Must be above zero';
}

/** A decimal string of zero or more (an allocation requested or received). */
export const nonNegativeDecimal = s.decimalString.refine(
  (value) => !value.startsWith('-'),
  'Must not be negative',
);

const timestamp = z.string();

/* ---- Valuations (M10, docs/18 section 1) ---- */

export const valuationCommand = z.enum([
  'prepare',
  'sendBack',
  'dealTeamApprove',
  'lock',
  'reopen',
]);
export type ValuationCommand = z.infer<typeof valuationCommand>;

/** The method inputs a version carries (mon.valuation.inputs): plain names to numbers or text. */
export const valuationInputs = z.record(
  z.string().min(1).max(100),
  z.union([z.string(), z.number()]),
);

/** The "(new) to Draft" row of docs/18 section 1: operations starts a version for a period. */
export const valuationCreateBody = z
  .object({
    investmentId: s.uuid,
    periodEnd: s.isoDate,
    method: z.string().min(1),
    fairValue: fairValueMoney,
    inputs: valuationInputs.optional(),
  })
  .strict();
export type ValuationCreateBody = z.infer<typeof valuationCreateBody>;

/**
 * The correction of a Draft (docs/18 section 1): any of the method, the fair value and the
 * method inputs, at least one. A version is corrected while it is a Draft, before it is
 * prepared; a Locked one is reopened into a new Draft first (SEC-9.3), which this then edits.
 * Inputs replace the stored ones whole; an empty record clears them.
 */
export const valuationEditBody = z
  .object({
    method: z.string().min(1).optional(),
    fairValue: fairValueMoney.optional(),
    inputs: valuationInputs.optional(),
  })
  .strict()
  .refine(
    (body) => Object.keys(body).length > 0,
    'Give at least one of method, fairValue and inputs',
  );
export type ValuationEditBody = z.infer<typeof valuationEditBody>;

export const valuationCommandBody = z
  .object({ command: valuationCommand, reason: reason.optional() })
  .strict();
export type ValuationCommandBody = z.infer<typeof valuationCommandBody>;

/** The batch approval screen (docs/04 M10): the two approvals, never a lock reopen or a send back. */
export const valuationBatchCommand = z.enum(['dealTeamApprove', 'lock']);
export type ValuationBatchCommand = z.infer<typeof valuationBatchCommand>;

export const valuationBatchCommandBody = z
  .object({
    command: valuationBatchCommand,
    ids: z.array(s.uuid).min(1).max(100),
    reason: reason.optional(),
  })
  .strict();
export type ValuationBatchCommandBody = z.infer<typeof valuationBatchCommandBody>;

/** One result per id, in the order sent: the new state, or the problem that refused this one. */
export const valuationBatchResult = z.object({
  results: z.array(
    z.object({
      id: s.uuid,
      ok: z.boolean(),
      state: s.valuationState.optional(),
      problem: z
        .object({ status: z.number().int(), code: z.string(), detail: z.string() })
        .optional(),
    }),
  ),
});
export type ValuationBatchResult = z.infer<typeof valuationBatchResult>;

export const valuationApprovalStep = z.enum(['ops_prepared', 'deal_team', 'final', 'reopen']);
export const valuationApprovalDecision = z.enum(['approve', 'reject', 'reopen']);

/** One row of mon.valuation_approval: who decided what at which step, and why. */
export const valuationApproval = z.object({
  id: s.uuid,
  step: valuationApprovalStep,
  decision: valuationApprovalDecision,
  actorId: s.uuid,
  actorName: z.string(),
  at: timestamp,
  reason: z.string().nullable(),
});
export type ValuationApproval = z.infer<typeof valuationApproval>;

/* ---- Deal change requests (M11, docs/18 section 8) ---- */

export const changeRequestState = z.enum([
  'Submitted',
  'Routed',
  'InProgress',
  'Applied',
  'Rejected',
]);
export type ChangeRequestState = z.infer<typeof changeRequestState>;

export const changeRequestCommand = z.enum(['route', 'start', 'apply', 'reject']);
export type ChangeRequestCommand = z.infer<typeof changeRequestCommand>;

/** A core.taxonomy_term code of the change_type domain, such as change_type.add_on_acquisition. */
export const changeTypeCode = s.taxonomyCodeOf('change_type');

/** The form's fields as plain text by name (mon.deal_change_request.details). */
export const changeRequestDetails = z.record(z.string().min(1).max(100), s.plainText(2000));

export const changeRequestRow = z.object({
  id: s.uuid,
  investmentId: s.uuid,
  investmentName: z.string(),
  changeType: changeTypeCode,
  effectiveDate: s.isoDate,
  summary: z.string(),
  details: changeRequestDetails,
  owner: person.nullable(),
  submittedBy: person,
  state: changeRequestState,
  /** The quarter end the change was applied in; null until Applied. */
  appliedPeriod: s.isoDate.nullable(),
  appliedBy: person.nullable(),
  rejectionReason: z.string().nullable(),
  createdAt: timestamp,
  rowVersion: z.number().int(),
});
export type ChangeRequestRow = z.infer<typeof changeRequestRow>;

export const changeRequestCreateBody = z
  .object({
    investmentId: s.uuid,
    changeType: changeTypeCode,
    effectiveDate: s.isoDate,
    summary: s.plainText(200).min(3),
    details: changeRequestDetails.default({}),
  })
  .strict();
export type ChangeRequestCreateBody = z.infer<typeof changeRequestCreateBody>;

/**
 * route names the operations owner; apply names the quarter end the change was applied in
 * (docs/04 M11: an applied-in-period value before quarter close); reject needs a reason.
 */
export const changeRequestCommandBody = z.discriminatedUnion('command', [
  z.object({ command: z.literal('route'), ownerId: s.uuid }).strict(),
  z.object({ command: z.literal('start') }).strict(),
  z.object({ command: z.literal('apply'), appliedPeriod: s.quarterEndDate }).strict(),
  z.object({ command: z.literal('reject'), reason }).strict(),
]);
export type ChangeRequestCommandBody = z.infer<typeof changeRequestCommandBody>;

export const changeRequestListQuery = s.pageQuery.extend({
  investmentId: s.uuid.optional(),
  state: changeRequestState.optional(),
});

export const changeRequestPage = z.object({
  items: z.array(changeRequestRow),
  nextCursor: z.string().nullable(),
});
export type ChangeRequestPage = z.infer<typeof changeRequestPage>;

/** The quarter-end check (docs/18 section 8): every request not Applied opens a data exception. */
export const quarterEndCheckBody = z.object({ periodEnd: s.quarterEndDate }).strict();
export type QuarterEndCheckBody = z.infer<typeof quarterEndCheckBody>;

export const quarterEndCheckResult = z.object({
  periodEnd: s.isoDate,
  /** The unapplied requests the caller may see, earliest effective date first. */
  unapplied: z.array(changeRequestRow),
  /** Unapplied requests on positions not visible to the caller; never a reason to show them. */
  hidden: z.number().int().min(0),
  /** Exceptions this run opened, for the listed and the hidden requests alike. */
  exceptionsOpened: z.number().int(),
});
export type QuarterEndCheckResult = z.infer<typeof quarterEndCheckResult>;

/**
 * The method inputs as a version holds them (mon.valuation.inputs): a record always, empty when
 * the version has none. What the API writes is valuationInputs (names to text or numbers); a
 * version loaded another way may hold a nested value, which the lock text covers all the same,
 * so the read side takes any JSON under a name.
 */
export const valuationStoredInputs = z.record(z.string(), z.unknown());
export type ValuationStoredInputs = z.infer<typeof valuationStoredInputs>;

/** The valuation screen: the version, its method inputs, its approval trail, the open change requests (M11) and the lock text. */
export const valuationDetail = s.valuationRow.extend({
  /**
   * The stored method inputs, `{}` when none: what an edit of the Draft starts from (a PATCH
   * replaces them whole) and what the lock will cover, shown before the version is Locked.
   */
  inputs: valuationStoredInputs,
  approvals: z.array(valuationApproval),
  openChangeRequests: z.array(changeRequestRow),
  /**
   * The exact text the lock hash covers (lock.ts valuationLockText: the identity, the method,
   * the method inputs and the value); null unless the version is Locked.
   */
  lockText: z.string().nullable(),
});
export type ValuationDetail = z.infer<typeof valuationDetail>;

/* ---- Wire instruction register (M16, SEC-12.2) ---- */

const digits = (min: number, max: number): z.ZodString =>
  // eslint-disable-next-line security/detect-non-literal-regexp -- two numbers written in this file
  z.string().regex(new RegExp(`^\\d{${min},${max}}$`), `${min} to ${max} digits`);

/**
 * Bank details as a person types them from a verified source (SEC-12.1: never from a document or
 * a model). Stored encrypted at the application layer and read back only by operations and
 * approvers; every other reader gets the masked form.
 */
export const bankDetails = z
  .object({
    bankName: s.plainText(200).min(1),
    accountName: s.plainText(200).min(1),
    accountNumber: digits(6, 20),
    routingCode: digits(6, 20),
    reference: s.plainText(200).min(1).optional(),
  })
  .strict();
export type BankDetails = z.infer<typeof bankDetails>;

/** The row plus the bank details in clear: null for every role but operations and approver. */
export const wireInstructionDetail = wireInstructionRow.extend({
  bankDetails: bankDetails.nullable(),
});
export type WireInstructionDetail = z.infer<typeof wireInstructionDetail>;

/** A new version for a counterparty (a sponsor fund or an investment, exactly one). */
export const wireInstructionProposeBody = z
  .object({
    sponsorFundId: s.uuid.optional(),
    investmentId: s.uuid.optional(),
    counterpartyName: s.plainText(200).min(1),
    bankDetails,
    /** How the instruction reached us, in plain words: never a document or email body. */
    sourceNote: s.plainText(500).optional(),
  })
  .strict()
  .refine((body) => (body.sponsorFundId === undefined) !== (body.investmentId === undefined), {
    message: 'Exactly one of sponsorFundId and investmentId is required',
    path: ['investmentId'],
  });
export type WireInstructionProposeBody = z.infer<typeof wireInstructionProposeBody>;

/**
 * verify records a confirming callback by a person other than the proposer (the machine refuses
 * the proposer); reject needs a reason and may record the callback that failed to confirm. A
 * callback is logged whole or not at all (SEC-12.2: date, number source and result): the result
 * and the number source travel together.
 */
export const wireInstructionCommandBody = z.discriminatedUnion('command', [
  z
    .object({
      command: z.literal('verify'),
      callbackNumberSource,
      callbackResult: z.literal('confirmed'),
    })
    .strict(),
  z
    .object({
      command: z.literal('reject'),
      callbackNumberSource: callbackNumberSource.optional(),
      callbackResult: z.literal('not_confirmed').optional(),
      reason,
    })
    .strict()
    .refine(
      (body) => body.callbackResult === undefined || body.callbackNumberSource !== undefined,
      {
        message: 'The number source is required with a callback result',
        path: ['callbackNumberSource'],
      },
    )
    .refine(
      (body) => body.callbackNumberSource === undefined || body.callbackResult !== undefined,
      {
        message: 'The callback result is required with a number source',
        path: ['callbackResult'],
      },
    ),
]);
export type WireInstructionCommandBody = z.infer<typeof wireInstructionCommandBody>;

export const wireInstructionListQuery = s.pageQuery.extend({
  investmentId: s.uuid.optional(),
  sponsorFundId: s.uuid.optional(),
  state: wireInstructionState.optional(),
});

export const wireInstructionPage = z.object({
  items: z.array(wireInstructionRow),
  nextCursor: z.string().nullable(),
});
export type WireInstructionPage = z.infer<typeof wireInstructionPage>;

/* ---- Trade tickets (M16, SEC-12.3) ---- */

export const tradeTicketListQuery = s.pageQuery.extend({ state: tradeTicketState.optional() });

export const tradeTicketPage = z.object({
  items: z.array(tradeTicketRow),
  nextCursor: z.string().nullable(),
});
export type TradeTicketPage = z.infer<typeof tradeTicketPage>;

/* ---- Capital notice commands (M16, docs/18 section 3) ---- */

export const capitalNoticeCommand = z.enum([
  'extract',
  'review',
  'draftTicket',
  'approveTicket',
  'wireChanged',
  'confirmFunding',
  'reconcile',
  'settle',
  'reopen',
]);
export type CapitalNoticeCommand = z.infer<typeof capitalNoticeCommand>;

const plainNoticeCommand = <C extends string>(command: C) =>
  z.object({ command: z.literal(command), reason: reason.optional() }).strict();

/**
 * draftTicket may name the funding date and amount (the notice's due date and amount otherwise);
 * wireChanged is fired by the service when a new instruction version is proposed, and a person
 * firing it may say why; settle names the cash flows that were the payment (the detail's
 * `payments`), and reopen says why they were not; every other command takes an optional reason.
 */
export const capitalNoticeCommandBody = z.discriminatedUnion('command', [
  plainNoticeCommand('extract'),
  plainNoticeCommand('review'),
  z
    .object({
      command: z.literal('draftTicket'),
      fundingDate: s.isoDate.optional(),
      amount: positiveDecimal.optional(),
      reason: reason.optional(),
    })
    .strict(),
  plainNoticeCommand('approveTicket'),
  plainNoticeCommand('wireChanged'),
  plainNoticeCommand('confirmFunding'),
  plainNoticeCommand('reconcile'),
  z
    .object({
      command: z.literal('settle'),
      cashFlowIds: z.array(s.uuid).min(1).max(100),
      reason: reason.optional(),
    })
    .strict(),
  z.object({ command: z.literal('reopen'), reason }).strict(),
]);
export type CapitalNoticeCommandBody = z.infer<typeof capitalNoticeCommandBody>;

/**
 * The notice detail with the ticket, the counterparty's active instruction (masked) and the
 * alerts is capitalNoticeDetail itself (schemas.ts), now that the API serves them on the read
 * route too; this name stays as an alias of it for the routes and tests written against it.
 */
export const capitalNoticeControlDetail = s.capitalNoticeDetail;
export type CapitalNoticeControlDetail = s.CapitalNoticeDetail;

/* ---- Pipeline: opportunities (M5 skeleton, docs/18 section 4) ---- */

/** The stages are dealStage of schemas.ts, which the weekly report's pipeline section reads too. */
const dealStage = s.dealStage;

export const dealTypeCode = s.taxonomyCodeOf('deal_type');
export const passReasonCode = s.taxonomyCodeOf('pass_reason');
export const diligenceWorkstreamCode = s.taxonomyCodeOf('diligence_workstream');
export const legalTermTypeCode = s.taxonomyCodeOf('legal_term_type');

export const diligenceTaskStatus = z.enum(['open', 'done', 'waived']);

export const diligenceTask = z.object({
  id: s.uuid,
  workstream: diligenceWorkstreamCode,
  title: z.string(),
  owner: person.nullable(),
  dueDate: s.isoDate.nullable(),
  status: diligenceTaskStatus,
  requiredForIc: z.boolean(),
  evidenceDocumentId: s.uuid.nullable(),
  waivedReason: z.string().nullable(),
  /** How often the team commented on it; null for a reader who is not shown what was said. */
  comments: z.number().int().nonnegative().nullable(),
  /** The task of a background check: it closes through the check, and no command of its own moves it. */
  isBackgroundCheck: z.boolean().default(false),
});
export type DiligenceTask = z.infer<typeof diligenceTask>;

export const icDecisionOutcome = z.enum(['approved', 'declined', 'deferred']);

export const icDecision = z.object({
  id: s.uuid,
  decisionDate: s.isoDate,
  decision: icDecisionOutcome,
  amount: s.decimalString.nullable(),
  conditions: z.array(z.string()),
  /** The paper the committee decided on. */
  memoDocumentId: s.uuid.nullable().default(null),
  recordedBy: person,
});
export type IcDecision = z.infer<typeof icDecision>;

/** Requested against received by vehicle and client (M5, M22). */
export const allocationRow = z.object({
  id: s.uuid,
  vehicle: namedRef,
  client: namedRef.nullable(),
  requested: s.decimalString,
  received: s.decimalString.nullable(),
});
export type AllocationRow = z.infer<typeof allocationRow>;

export const closingState = z.enum(['Open', 'OpsConfirmed']);
export type ClosingState = z.infer<typeof closingState>;

/**
 * The allocation tie-out (M22): allocations must equal the closing commitment or closing cannot
 * complete. `allocated` is the sum of the received amounts alone: a requested amount never stands
 * in for a received one, so a line with no received amount keeps `tiedOut` false whatever the sum.
 * The figures are computed over every line of the deal, whoever asks, so they read the same for
 * every reader; `hiddenLines` is the number of lines of the deal the caller is not shown (a client
 * line follows the client's entitlement, SEC-5.2): 0 for a caller shown every line.
 */
export const allocationTieOut = z.object({
  commitment: s.decimalString,
  allocated: s.decimalString,
  difference: s.decimalString,
  tiedOut: z.boolean(),
  hiddenLines: z.number().int().min(0),
});
export type AllocationTieOut = z.infer<typeof allocationTieOut>;

/**
 * The totals of every allocation line of a deal, answered at every stage, with or without a
 * closing record, and the same for every reader: how many lines the deal has, how many of them
 * the caller is not shown, the sums of the requested and of the received amounts (a line with no
 * received amount adds nothing) and how many lines have no received amount. A deal with no line
 * answers zeros. Only these figures describe a line the caller is not shown.
 */
export const allocationTotals = z.object({
  lines: z.number().int().min(0),
  hiddenLines: z.number().int().min(0),
  requested: s.decimalString,
  received: s.decimalString,
  missingReceived: z.number().int().min(0),
});
export type AllocationTotals = z.infer<typeof allocationTotals>;

export const closingSummary = z.object({
  id: s.uuid,
  /** The single source of every close date (docs/04 M8). */
  closeDate: s.isoDate,
  commitmentAmount: s.decimalString,
  currency: z.string(),
  state: closingState,
  opsConfirmedBy: person.nullable(),
  opsConfirmedAt: timestamp.nullable(),
  itemsOpen: z.number().int(),
  itemsRequiredOpen: z.number().int(),
  allocationTieOut,
});
export type ClosingSummary = z.infer<typeof closingSummary>;

/** The measures, in the order they are answered and drawn (FIT_MEASURES of @pb/calc). */
export const FIT_MEASURE_KEYS = [
  'sponsor_relationship',
  'track_record',
  'fund_relationship',
  'sector_room',
  'sponsor_room',
  'geography_room',
  'size_fit',
] as const;
export const fitMeasureKey = z.enum(FIT_MEASURE_KEYS);
export type FitMeasureKey = z.infer<typeof fitMeasureKey>;

export const opportunityRow = z.object({
  id: s.uuid,
  name: z.string(),
  companyName: z.string(),
  sponsor: namedRef,
  sponsorFund: namedRef.nullable(),
  dealType: dealTypeCode,
  sector: z.string().nullable(),
  geography: z.string().nullable(),
  stage: dealStage,
  owner: person.nullable(),
  receivedDate: s.isoDate,
  targetCommitment: s.decimalString.nullable(),
  currency: z.string(),
  /**
   * The day the current stage was entered (the received date before any stage move): for a passed
   * deal, the day it was passed. For one brought in with its answer it is `decidedOn`, or the day
   * it was brought in when that is not known.
   */
  stageEnteredOn: s.isoDate,
  /**
   * The deal was brought in at this stage and has not moved since, so it entered it on that day or
   * before: when, nobody told us.
   */
  broughtIn: z.boolean().default(false),
  /** Days since the stage was entered, against config pipeline.stageAgingDays. */
  daysInStage: z.number().int(),
  passReasonCode: passReasonCode.nullable(),
  /** The investment the opportunity became on close. */
  investmentId: s.uuid.nullable(),
  rowVersion: z.number().int(),
  ...dealNextShape,
});
export type OpportunityRow = z.infer<typeof opportunityRow>;

export const stageHistoryEntry = z.object({
  fromStage: dealStage.nullable(),
  toStage: dealStage,
  command: z.string(),
  reason: z.string().nullable(),
  changedBy: person,
  changedAt: timestamp,
});
export type StageHistoryEntry = z.infer<typeof stageHistoryEntry>;

/**
 * The gates the stage commands check (docs/18 section 4), shown before a person tries them.
 * `diligence.carriedOver` counts the tasks required for IC that were done or waived before the
 * deal was last reopened from Passed: the work stands, and the gate says it predates the reopen.
 * `icDecision.ok` reads the decisions recorded since the deal last entered IC: one from before a
 * pass never opens Approved. `closing.confirmed` is the operations confirmation of the closing
 * record (docs/18 section 12), and `closing.ok` needs it with the checklist and the tie-out.
 * `fundCommitment` stands for a deal into a fund from Approved until it closes, and is null
 * otherwise: whether the commitments it becomes can be written, and the reason when they cannot.
 * `conflict` is the look for a conflict (docs/18 section 4.1): what was said last of the deal as it
 * is named now, and whether the deal may go on by it. It defaults on parse so answers recorded
 * before it still read.
 */
export const conflictResult = z.enum(['none', 'cleared_with_conditions', 'not_cleared']);
export type ConflictResult = z.infer<typeof conflictResult>;

export const opportunityGates = z.object({
  diligence: z.object({
    requiredOpen: z.number().int(),
    ok: z.boolean(),
    carriedOver: z.number().int(),
  }),
  icDecision: z.object({ ok: z.boolean() }),
  closing: z.object({
    checklistComplete: z.boolean(),
    allocationTiedOut: z.boolean(),
    confirmed: z.boolean(),
    ok: z.boolean(),
  }),
  fundCommitment: z.object({ ok: z.boolean(), reason: z.string().nullable() }).nullable(),
  conflict: z
    .object({ required: z.boolean(), ok: z.boolean(), result: conflictResult.nullable() })
    .default({ required: false, ok: true, result: null }),
});
export type OpportunityGates = z.infer<typeof opportunityGates>;

/**
 * One position a closed deal became (docs/18 section 4): one for each vehicle that received
 * something of it. A position is opened with no payment and no value, because an allocation proves
 * neither; `hasPayments` and `hasValue` say what is on record for it by now.
 */
export const dealPosition = z.object({
  investmentId: s.uuid,
  investmentNumber: z.string(),
  /** The commitment to the fund that the position carries, for a deal into a fund. */
  commitmentId: s.uuid.nullable(),
  vehicle: namedRef,
  /** What the vehicle received of the deal, over every line, shown to the caller or not. */
  amount: s.decimalString,
  hasPayments: z.boolean(),
  /** A Locked value: one still in review is not on record. */
  hasValue: z.boolean(),
});
export type DealPosition = z.infer<typeof dealPosition>;

export const opportunityDetail = opportunityRow.extend({
  source: z.string().nullable(),
  passNote: z.string().nullable(),
  stageHistory: z.array(stageHistoryEntry),
  diligenceTasks: z.array(diligenceTask),
  icDecisions: z.array(icDecision),
  /** The lines the caller is shown: a client line follows the client's entitlement (SEC-5.2). */
  allocations: z.array(allocationRow),
  /** The totals of every line, shown to the caller or not. */
  allocationTotals,
  closing: closingSummary.nullable(),
  gates: opportunityGates,
  /** What the deal became when it closed, by vehicle name; empty before. */
  positions: z.array(dealPosition),
});
export type OpportunityDetail = z.infer<typeof opportunityDetail>;

/* ---- Deal fit (docs/08 section 8, decision 0018): a draft set of measures for the radar chart ---- */

/** Why a measure has no score (FitMissing of @pb/calc). */
export const fitMissing = z.enum([
  'tier_not_scored',
  'no_track_record',
  'no_exposure_figure',
  'unplaced_exposure',
  'no_target_commitment',
  'no_comparable_position',
]);
export type FitMissing = z.infer<typeof fitMissing>;

export const fundCommitmentKind = z.enum(['fund', 'otherFund', 'none']);

export const fitMeasure = z.object({
  key: fitMeasureKey,
  /** 0 to 100, higher a better fit; null with the reason in `missing`, never a guess. */
  score: s.decimalString.nullable(),
  missing: fitMissing.nullable(),
});
export type FitMeasure = z.infer<typeof fitMeasure>;

/** The thresholds the scores were worked out with, as config/definitions.json `dealFit` has them. */
export const fitThresholds = z.object({
  tierScores: z.record(z.string(), s.decimalString),
  trackRecord: z.object({ zeroAtMoic: s.decimalString, fullAtMoic: s.decimalString }),
  fundRelationship: z.object({
    fund: s.decimalString,
    otherFund: s.decimalString,
    none: s.decimalString,
  }),
  caps: z.object({
    sector: s.decimalString,
    sponsor: s.decimalString,
    geography: s.decimalString,
  }),
  size: z.object({ low: s.decimalString, high: s.decimalString, limit: s.decimalString }),
});
export type FitThresholds = z.infer<typeof fitThresholds>;

/**
 * How an opportunity sits against the portfolio the caller may see, as of a date: the seven
 * scores, the recorded figures each was worked out from and the thresholds, so a reader can
 * check any score by hand. Shares are of held NAV, rates between 0 and 1.
 */
export const opportunityFit = z.object({
  opportunityId: s.uuid,
  asOf: s.isoDate,
  measures: z.array(fitMeasure),
  inputs: z.object({
    sponsorTier: z.string().nullable(),
    /** Our positions with the sponsor, held and realized, and their pooled gross MOIC. */
    sponsorPositions: z.number().int(),
    sponsorMoic: s.decimalString.nullable(),
    /**
     * What those positions leave open and what the rest come to (docs/08 section 18); null when
     * each has all of it. This, the two shares not on record and the two counts below take their
     * defaults on parse, so answers recorded before the fields existed still read.
     */
    sponsorCoverage: s.poolCoverage.nullable().default(null),
    commitment: fundCommitmentKind,
    sector: z.string().nullable(),
    sectorShare: s.decimalString.nullable(),
    /** The share in positions with no sector on record, which may be in the deal's as well. */
    sectorUnplaced: s.decimalString.default('0'),
    sponsorShare: s.decimalString.nullable(),
    geography: z.string().nullable(),
    geographyShare: s.decimalString.nullable(),
    geographyUnplaced: s.decimalString.default('0'),
    /** Held positions with no Locked valuation: in none of the three shares. */
    withoutValue: z.number().int().default(0),
    /** Held positions whose value waits for an exchange rate, in none of them either; left out at none. */
    withoutRate: z.number().int().optional(),
    /** As recorded on the deal, in its own currency. */
    targetCommitment: s.decimalString.nullable(),
    currency: z.string(),
    /**
     * The target in the book's currency at the last exchange rate by the date (docs/08 rule 19.4),
     * which is what is compared; left out where the deal is in the book's.
     */
    converted: z
      .object({
        targetCommitment: s.decimalString.nullable(),
        openAt: z.array(s.rateUsed),
        ratesMissing: z.array(s.ratesMissing).optional(),
      })
      .strict()
      .optional(),
    /**
     * What the target is set against, and its median: the held positions of the deal's type with
     * invested capital, by what each has paid in; for a fund commitment deal, the pooled
     * commitments that have a position, by their amounts (decision 0027).
     */
    comparablePositions: z.number().int(),
    /** Held positions of that type left out of the median: payments are missing from the record. */
    comparableMissing: z.number().int().default(0),
    /** Those left out because their amount waits for an exchange rate; left out at none. */
    comparableWithoutRate: z.number().int().optional(),
    medianPosition: s.decimalString.nullable(),
    /**
     * The target as a multiple of that median, the figure the size score reads; null with no
     * target, no median, or a target that waits for an exchange rate.
     */
    sizeRatio: s.decimalString.nullable(),
  }),
  thresholds: fitThresholds,
  calcVersion: z.string(),
});
export type OpportunityFit = z.infer<typeof opportunityFit>;

export const opportunityCreateBody = z
  .object({
    name: s.plainText(200).min(1),
    companyName: s.plainText(200).min(1),
    sponsorId: s.uuid,
    sponsorFundId: s.uuid.optional(),
    dealType: dealTypeCode,
    sector: s.taxonomyCodeOf('sector').optional(),
    geography: s.taxonomyCodeOf('geography').optional(),
    receivedDate: s.isoDate,
    targetCommitment: positiveDecimal.optional(),
    /** What every amount of the deal is in; the currency of the book when left out. */
    currency: s.currencyCode.optional(),
    source: s.plainText(500).optional(),
    ...dealNextBody,
    /** Where the deal stands already; Sourced when not given. Approved and after are refused (docs/18 section 4). */
    stage: dealStage.optional(),
    /** Kept with that first stage: for a deal that was passed, why. */
    note: s.plainText(2000).optional(),
  })
  .strict();
export type OpportunityCreateBody = z.infer<typeof opportunityCreateBody>;

export const opportunityCommand = z.enum(['advance', 'pass', 'reopen']);
export type OpportunityCommand = z.infer<typeof opportunityCommand>;

/**
 * advance moves to the next stage; from Approved to Closing it opens the closing record, so the
 * close date and the commitment amount travel together (the API requires both on that step and
 * ignores them elsewhere). pass needs a reason code (docs/04 M5); reopen (Passed to Screening)
 * needs a reason.
 */
export const opportunityCommandBody = z
  .discriminatedUnion('command', [
    z
      .object({
        command: z.literal('advance'),
        reason: reason.optional(),
        closeDate: s.isoDate.optional(),
        commitmentAmount: positiveDecimal.optional(),
      })
      .strict(),
    z
      .object({
        command: z.literal('pass'),
        passReasonCode,
        note: s.plainText(2000).optional(),
      })
      .strict(),
    z.object({ command: z.literal('reopen'), reason }).strict(),
  ])
  .superRefine((body, ctx) => {
    if (body.command !== 'advance') return;
    if ((body.closeDate === undefined) !== (body.commitmentAmount === undefined))
      ctx.addIssue({
        code: 'custom',
        path: [body.closeDate === undefined ? 'closeDate' : 'commitmentAmount'],
        message: 'A close date and a commitment amount are given together',
      });
  });
export type OpportunityCommandBody = z.infer<typeof opportunityCommandBody>;

export const diligenceTaskCommandBody = z.discriminatedUnion('command', [
  z.object({ command: z.literal('complete'), evidenceDocumentId: s.uuid.optional() }).strict(),
  z.object({ command: z.literal('waive'), reason }).strict(),
  z.object({ command: z.literal('reopen') }).strict(),
  // Who sees to it and until when; its status stays as it is, and so does what is not said here.
  z
    .object({
      command: z.literal('assign'),
      ownerId: s.uuid.nullable().optional(),
      dueDate: s.isoDate.nullable().optional(),
    })
    .strict(),
]);
export type DiligenceTaskCommandBody = z.infer<typeof diligenceTaskCommandBody>;

export const diligenceTaskCreateBody = z
  .object({
    workstream: diligenceWorkstreamCode,
    title: s.plainText(200).min(1),
    ownerId: s.uuid.optional(),
    dueDate: s.isoDate.optional(),
    requiredForIc: z.boolean(),
  })
  .strict();
export type DiligenceTaskCreateBody = z.infer<typeof diligenceTaskCreateBody>;

const conditionText = s.plainText(500).min(1);

/** A condition of a decision: its words alone, or with who sees to it and until when. */
export const icConditionInput = z.union([
  conditionText,
  z
    .object({ text: conditionText, ownerId: s.uuid.optional(), dueDate: s.isoDate.optional() })
    .strict(),
]);
export type IcConditionInput = z.infer<typeof icConditionInput>;

export const icDecisionBody = z
  .object({
    decisionDate: s.isoDate,
    decision: icDecisionOutcome,
    amount: positiveDecimal.optional(),
    conditions: z.array(icConditionInput).max(50),
    /** The paper the committee decided on: one of the deal's, or one that is no deal's. */
    memoDocumentId: s.uuid.optional(),
  })
  .strict();
export type IcDecisionBody = z.infer<typeof icDecisionBody>;

/** The whole allocation list at once: what is sent replaces what was there. */
export const allocationsPutBody = z
  .object({
    allocations: z
      .array(
        z
          .object({
            vehicleId: s.uuid,
            clientId: s.uuid.optional(),
            requested: nonNegativeDecimal,
            received: nonNegativeDecimal.optional(),
          })
          .strict(),
      )
      .max(200),
  })
  .strict();
export type AllocationsPutBody = z.infer<typeof allocationsPutBody>;

/**
 * What the deals may be asked for (decisions 0033 and 0041, D31): words of the deal name and the
 * company name, each by how it begins, the sponsor, the pass reason code, and the day the current
 * stage was entered, both ends included (with stage Passed, the day of the pass). Every filter given
 * must hold.
 */
export const opportunityListQuery = s.pageQuery.extend({
  stage: dealStage.optional(),
  ownerId: s.uuid.optional(),
  q: s.filterText.optional(),
  sponsorId: s.uuid.optional(),
  passReasonCode: passReasonCode.optional(),
  enteredFrom: s.isoDate.optional(),
  enteredTo: s.isoDate.optional(),
});

/**
 * A row of the board: the opportunity with its fund-fit flag (docs/08 section 8, decision 0033),
 * the fit measures that sit at or below their configured floor against the book the caller may
 * see today. A draft measure, like the scores it reads. Empty when no measure does; null when the
 * flag is not worked out (a settled deal, Closed or Passed). The flag is the reader's own, so it
 * travels on the list and not on the record.
 */
export const opportunityBoardRow = opportunityRow.extend({
  fitFlags: z.array(fitMeasureKey).nullable(),
});
export type OpportunityBoardRow = z.infer<typeof opportunityBoardRow>;

/** The board groups rows by stage client side. */
export const opportunityPage = z.object({
  items: z.array(opportunityBoardRow),
  nextCursor: z.string().nullable(),
});
export type OpportunityPage = z.infer<typeof opportunityPage>;

/* ---- Closing (M8) and legal terms (M22) ---- */

export const closingItemStatus = z.enum(['open', 'received', 'waived']);

/** One required-document checklist item (config/closing_checklist.json). */
export const closingItem = z.object({
  id: s.uuid,
  itemCode: z.string(),
  label: z.string(),
  required: z.boolean(),
  documentId: s.uuid.nullable(),
  status: closingItemStatus,
  waivedReason: z.string().nullable(),
  /** Who signed the paper and on which day, once somebody said so. */
  signedBy: z.string().nullable().default(null),
  signedOn: s.isoDate.nullable().default(null),
});
export type ClosingItem = z.infer<typeof closingItem>;

export const closingItemCommandBody = z.discriminatedUnion('command', [
  z
    .object({
      command: z.literal('receive'),
      documentId: s.uuid,
      signedBy: s.trimmedText(200).min(1).optional(),
      signedOn: s.isoDate.optional(),
    })
    .strict(),
  // Who signed a paper that is in, said or put right later.
  z
    .object({
      command: z.literal('sign'),
      signedBy: s.trimmedText(200).min(1),
      signedOn: s.isoDate,
    })
    .strict(),
  z.object({ command: z.literal('waive'), reason }).strict(),
  z.object({ command: z.literal('reopen') }).strict(),
]);
export type ClosingItemCommandBody = z.infer<typeof closingItemCommandBody>;

export const closingCommand = z.enum(['confirm', 'changeCloseDate', 'reopen']);
export type ClosingCommand = z.infer<typeof closingCommand>;

/**
 * confirm is the operations confirmation; changeCloseDate after it needs a reason and
 * re-confirmation (docs/04 M8). reopen returns a confirmed closing to Open with a reason, the one
 * way its checklist items and allocation lines change after confirmation (docs/18 section 12).
 */
export const closingCommandBody = z.discriminatedUnion('command', [
  z.object({ command: z.literal('confirm') }).strict(),
  z.object({ command: z.literal('changeCloseDate'), closeDate: s.isoDate, reason }).strict(),
  z.object({ command: z.literal('reopen'), reason }).strict(),
]);
export type ClosingCommandBody = z.infer<typeof closingCommandBody>;

export const legalTermStatus = z.enum(['draft', 'confirmed']);

/** A term's structured value by field name (deal.legal_term.value). */
export const legalTermValue = z.record(
  z.string().min(1).max(100),
  z.union([z.string(), z.number(), z.boolean()]),
);

export const legalTerm = z.object({
  id: s.uuid,
  termType: legalTermTypeCode,
  value: legalTermValue,
  sourceDocumentId: s.uuid.nullable(),
  status: legalTermStatus,
  confirmedBy: person.nullable(),
});
export type LegalTerm = z.infer<typeof legalTerm>;

export const legalTermCreateBody = z
  .object({
    termType: legalTermTypeCode,
    value: legalTermValue,
    sourceDocumentId: s.uuid.optional(),
  })
  .strict();
export type LegalTermCreateBody = z.infer<typeof legalTermCreateBody>;

export const legalTermCommandBody = z.object({ command: z.literal('confirm') }).strict();
export type LegalTermCommandBody = z.infer<typeof legalTermCommandBody>;

export const closingDetail = closingSummary.extend({
  opportunityId: s.uuid,
  investmentId: s.uuid.nullable(),
  items: z.array(closingItem),
  legalTerms: z.array(legalTerm),
  allocations: z.array(allocationRow),
  rowVersion: z.number().int(),
});
export type ClosingDetail = z.infer<typeof closingDetail>;

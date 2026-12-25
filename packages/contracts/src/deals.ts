import { z } from 'zod';
import { calendarMonth } from './calendar.js';
import * as c from './controls.js';
import { offerTerm } from './deal-next.js';
import * as s from './schemas.js';
import { givenTo } from './tasks.js';

/*
 * A deal from the first word to the decision, and what is learned from it (docs/04 M5, decision
 * 0041 D33): what stands beside the deal on its page, the log of what each sponsor offered, every
 * decision in one list, and the funds that come back to the market.
 */

const namedRef = z.object({ id: s.uuid, name: z.string() });
const timestamp = z.string();
const words = (max: number): z.ZodString => s.trimmedText(max).min(1);

/* ---- What was offered, and where each term was read ---- */

export const offerSource = z.object({
  term: offerTerm,
  /** What the person or the row said it was read in. */
  from: z.string().nullable(),
  fileName: z.string().nullable(),
  sheet: z.string().nullable(),
  row: z.number().int().nullable(),
  on: s.isoDate,
});
export type OfferSource = z.infer<typeof offerSource>;

export const dealOffer = z.object({
  /** A strategy.* code. */
  strategy: z.string().nullable(),
  roundSize: s.decimalString.nullable(),
  offeredAmount: s.decimalString.nullable(),
  /** Rates and shares of the whole: 0.0125 is 1.25%. */
  offeredFee: s.decimalString.nullable(),
  offeredCarry: s.decimalString.nullable(),
  offeredCostShare: s.decimalString.nullable(),
  termsFrom: z.string().nullable(),
  sources: z.array(offerSource),
});
export type DealOffer = z.infer<typeof dealOffer>;

/* ---- How it ended, and what became of it ---- */

export const dealFollowUp = z.object({
  id: s.uuid,
  knownOn: s.isoDate,
  what: z.string(),
  source: z.string(),
  recordedBy: c.person,
});
export type DealFollowUp = z.infer<typeof dealFollowUp>;

export const dealFollowUpBody = z
  .object({ knownOn: s.isoDate, what: words(500), source: words(300) })
  .strict();
export type DealFollowUpBody = z.infer<typeof dealFollowUpBody>;

export const dealAnswer = z.enum(['open', 'taken', 'passed']);
export type DealAnswer = z.infer<typeof dealAnswer>;

/* ---- What we know from before ---- */

/** How two deals share a company or a sponsor: by the record itself, or by a name it goes by. */
export const sharedBy = z.enum(['sponsor', 'company', 'company_name', 'company_other_name']);
export type SharedBy = z.infer<typeof sharedBy>;

export const earlierDeal = z.object({
  id: s.uuid,
  name: z.string(),
  companyName: z.string(),
  sponsor: namedRef,
  dealType: z.string(),
  sharedBy: z.array(sharedBy),
  receivedDate: s.isoDate,
  stage: s.dealStage,
  answer: dealAnswer,
  /** Null when nobody said on which day. */
  answeredOn: s.isoDate.nullable(),
  passReasonCode: z.string().nullable(),
  passNote: z.string().nullable(),
  /** Of the last committee decision on it. */
  conditions: z.array(z.string()),
  followUp: dealFollowUp.nullable(),
});
export type EarlierDeal = z.infer<typeof earlierDeal>;

export const dealMemory = z.object({
  deals: z.array(earlierDeal),
  /** Our positions with the sponsor on the as-of date, and what they come to together. */
  positions: z.array(s.investmentSummary),
  metrics: s.pooledMetrics,
});
export type DealMemory = z.infer<typeof dealMemory>;

/* ---- A fund, and the ones before it ---- */

/** What is known of a fund for the day its manager raises the next one. */
export const fundComingBack = z.object({
  nextRaiseOn: s.isoDate.nullable(),
  investedShare: s.decimalString.nullable(),
  investedAsOf: s.isoDate.nullable(),
  decidedBy: z.string().nullable(),
  wantedToSee: z.string().nullable(),
});
export type FundComingBack = z.infer<typeof fundComingBack>;

/** How the last deal into a fund was answered, by whom, and the committee's last conditions on it. */
export const fundLastDecision = z.object({
  opportunityId: s.uuid,
  dealName: z.string(),
  answer: dealAnswer,
  decidedOn: s.isoDate.nullable(),
  recordedBy: c.person.nullable(),
  conditions: z.array(z.string()),
  passReasonCode: z.string().nullable(),
});
export type FundLastDecision = z.infer<typeof fundLastDecision>;

/** One commitment of ours in the currency it was made in, which need not be the one of the fund. */
export const ownCommitment = s.fundCommitmentRow
  .omit({ converted: true })
  .extend({ currency: z.string() });
export type OwnCommitment = z.infer<typeof ownCommitment>;

export const earlierFund = fundComingBack.extend({
  id: s.uuid,
  name: z.string(),
  vintage: z.number().int().nullable(),
  strategy: z.string().nullable(),
  size: s.decimalString.nullable(),
  currency: z.string(),
  /** True for the fund this one follows. */
  isPrevious: z.boolean(),
  lastDecision: fundLastDecision.nullable(),
  /** Our commitments to it, with what each has returned. */
  commitments: z.array(ownCommitment),
});
export type EarlierFund = z.infer<typeof earlierFund>;

export const earlierFunds = z.object({
  /** How the fund before it is known: somebody said so, or it is the only one it can be. */
  previousBy: z.enum(['stated', 'vintage']).nullable(),
  funds: z.array(earlierFund),
});
export type EarlierFunds = z.infer<typeof earlierFunds>;

export const comingBackRow = fundComingBack.extend({
  fund: namedRef,
  vintage: z.number().int().nullable(),
  sponsor: namedRef,
  /** What we committed to it, added up by the currency it was committed in; empty for nothing. */
  ourCommitments: z.array(z.object({ currency: z.string(), amount: s.decimalString })),
  /** Past, within the months config pipeline.comingBack names, later, or no day on record. */
  when: z.enum(['due', 'soon', 'later', 'unknown']),
  lastDecision: fundLastDecision.nullable(),
  /** The deal that is already here for the fund after it. */
  nextDeal: namedRef.nullable(),
});
export type ComingBackRow = z.infer<typeof comingBackRow>;

export const comingBackList = z.object({
  asOf: s.isoDate,
  soonMonths: z.number().int(),
  items: z.array(comingBackRow),
});
export type ComingBackList = z.infer<typeof comingBackList>;

/* ---- Is there a conflict? (docs/18 section 4.1) ---- */

export const conflictEntity = z.enum([
  'investment',
  'opportunity',
  'fund_holding',
  'restricted_name',
]);
export type ConflictEntity = z.infer<typeof conflictEntity>;

export const conflictMatch = z.object({
  entity: conflictEntity,
  entityId: s.uuid,
  /** The name on record that is the same. */
  name: z.string(),
  /** Where it stands: the vehicle or the fund that holds it, the sponsor that offered it, or why it is restricted. */
  where: z.string(),
  /** The day a position was sold or another deal was received; null for one held now, and for the rest. */
  on: s.isoDate.nullable(),
  /** Which name of the deal it is the same as. */
  matched: z.enum(['company', 'sponsor', 'fund']),
  by: z.enum(['record', 'name', 'other_name']),
  /** Where its page is: a position or a deal. */
  recordId: s.uuid.nullable(),
});
export type ConflictMatch = z.infer<typeof conflictMatch>;

/** One of those records and nothing else of it. */
const namedRecord = z.object({ entity: conflictEntity, entityId: s.uuid });

export const conflictCheck = z.object({
  id: s.uuid,
  result: c.conflictResult,
  conditions: z.string().nullable(),
  note: z.string().nullable(),
  checkedBy: c.person,
  checkedAt: timestamp,
  /** How many of the records the approver had before them the reader may read. */
  matches: z.array(namedRecord),
});
export type ConflictCheck = z.infer<typeof conflictCheck>;

export const dealConflicts = z.object({
  /** False where config pipeline.conflictCheck does not ask for one before the committee. */
  isRequired: z.boolean(),
  /** What the names of the deal are the same as today, as far as the reader may read it. */
  matches: z.array(conflictMatch),
  /** Whether the register of restricted names was compared for this reader. */
  readsRestrictedNames: z.boolean(),
  /**
   * Newest first. The gate of the deal says whether the first is in force: one from before the deal
   * was last reopened is not.
   */
  checks: z.array(conflictCheck),
});
export type DealConflicts = z.infer<typeof dealConflicts>;

export const conflictCheckBody = z
  .object({
    result: c.conflictResult,
    conditions: words(1000).optional(),
    note: words(1000).optional(),
    /** What the page showed: an answer is refused when a record it did not show matches by now. */
    seen: z.array(namedRecord).max(2000).optional(),
  })
  .strict()
  .superRefine((body, ctx) => {
    if ((body.result === 'cleared_with_conditions') !== (body.conditions !== undefined))
      ctx.addIssue({
        code: 'custom',
        path: ['conditions'],
        message:
          body.conditions === undefined
            ? 'Say under which conditions it is cleared'
            : 'Conditions are said of a deal cleared with conditions alone',
      });
    if (body.result === 'not_cleared' && body.note === undefined)
      ctx.addIssue({ code: 'custom', path: ['note'], message: 'Say why it is not cleared' });
  });
export type ConflictCheckBody = z.infer<typeof conflictCheckBody>;

/* ---- The committee and its votes (docs/18 section 4.2) ---- */

export const icVoteChoice = z.enum(['for', 'against', 'abstain', 'aside']);
export type IcVoteChoice = z.infer<typeof icVoteChoice>;

export const committee = z.object({
  /** Empty for a team without one: one recorded decision is enough. */
  members: z.array(c.person),
  quorum: z.number().int(),
  setBy: c.person.nullable(),
  setAt: timestamp.nullable(),
  /** What the quorum is when nobody says another: more than this share of the members. */
  quorumAbove: s.decimalString,
});
export type Committee = z.infer<typeof committee>;

export const committeeBody = z
  .object({
    memberIds: z.array(s.uuid).max(30),
    quorum: z.number().int().min(1).max(30).optional(),
  })
  .strict();
export type CommitteeBody = z.infer<typeof committeeBody>;

export const icVote = z.object({
  id: s.uuid,
  member: c.person,
  vote: icVoteChoice,
  comment: z.string(),
  votedAt: timestamp,
  /** The committee paper that was in force when it was given; null when none had been sent. */
  paperVersion: z.number().int().nullable(),
  /** False for one that a later vote of the same member took the place of, or an earlier round. */
  counts: z.boolean(),
});
export type IcVote = z.infer<typeof icVote>;

export const icTally = z.object({
  quorum: z.number().int(),
  members: z.number().int(),
  for: z.number().int(),
  against: z.number().int(),
  abstain: z.number().int(),
  aside: z.number().int(),
  /** Members with no vote yet, and which of them cannot open the deal, so cannot vote on it. */
  waiting: z.array(givenTo),
  /** What the votes allow: approve, decline, or neither yet. */
  carries: z.enum(['approved', 'declined']).nullable(),
  /** The same in words, for the page and for a refusal. */
  says: z.string(),
});
export type IcTallyAnswer = z.infer<typeof icTally>;

export const dealVotes = z.object({
  /** Whether this reader may vote now. */
  mayVote: z.boolean(),
  votes: z.array(icVote),
  /** Null without a committee, and once the round is decided. */
  tally: icTally.nullable(),
});
export type DealVotes = z.infer<typeof dealVotes>;

export const icVoteBody = z.object({ vote: icVoteChoice, comment: words(2000) }).strict();
export type IcVoteBody = z.infer<typeof icVoteBody>;

/* ---- How a deal is shared between our vehicles (docs/18 section 4.3) ---- */

export const splitBasis = z.enum(['capital_left', 'asked']);
export type SplitBasis = z.infer<typeof splitBasis>;
/** Our commitment on the closing, what the committee approved, what we were offered, or our target. */
export const splitAmountFrom = z.enum(['closing', 'approved', 'offered', 'target']);
export type SplitAmountFrom = z.infer<typeof splitAmountFrom>;
export const splitState = z.enum(['Sent', 'Approved', 'Returned', 'Withdrawn']);
export type SplitState = z.infer<typeof splitState>;

export const splitLine = z.object({
  vehicle: namedRef,
  asked: s.decimalString,
  capitalLeft: s.decimalString.nullable(),
  /** What the policy gives it; null where it could give no shares. */
  proposed: s.decimalString.nullable(),
  amount: s.decimalString,
});
export type SplitLine = z.infer<typeof splitLine>;

export const splitVersion = z.object({
  id: s.uuid,
  version: z.number().int(),
  state: splitState,
  amount: s.decimalString,
  basis: splitBasis.nullable(),
  followsPolicy: z.boolean(),
  reason: z.string().nullable(),
  lines: z.array(splitLine),
  preparedBy: c.person,
  preparedAt: timestamp,
  decidedBy: c.person.nullable(),
  decidedAt: timestamp.nullable(),
  decisionNote: z.string().nullable(),
});
export type SplitVersion = z.infer<typeof splitVersion>;

export const splitPolicy = z.object({
  /** What the shares are worked out from: the first of these every vehicle has. */
  order: z.array(splitBasis),
  /** Shares are rounded down to this, and what is left goes to the largest remainders. */
  roundTo: s.decimalString,
});
export type SplitPolicy = z.infer<typeof splitPolicy>;

export const dealSplit = z.object({
  policy: splitPolicy,
  /** What there is to share, and what says so. */
  amount: s.decimalString.nullable(),
  amountFrom: splitAmountFrom.nullable(),
  /** The vehicles on the deal, with what each asked for and has left where that is on record. */
  vehicles: z.array(
    z.object({
      id: s.uuid,
      name: z.string(),
      asked: s.decimalString,
      capitalLeft: s.decimalString.nullable(),
    }),
  ),
  /** Newest first. */
  versions: z.array(splitVersion),
});
export type DealSplit = z.infer<typeof dealSplit>;

export const splitBody = z
  .object({
    amount: c.positiveMoney,
    lines: z
      .array(
        z
          .object({
            vehicleId: s.uuid,
            /** What was asked for on its behalf; left out, it is what its line on the deal says. */
            asked: c.nonNegativeDecimal.optional(),
            amount: c.nonNegativeDecimal,
          })
          .strict(),
      )
      .min(1)
      .max(50),
    /** Needed where the shares are not the ones the policy gives. */
    reason: words(500).optional(),
  })
  .strict();
export type SplitBody = z.infer<typeof splitBody>;

export const splitCommandBody = z.discriminatedUnion('command', [
  z.object({ command: z.literal('approve'), note: words(500).optional() }).strict(),
  z.object({ command: z.literal('return'), note: words(500) }).strict(),
  z.object({ command: z.literal('withdraw') }).strict(),
]);
export type SplitCommandBody = z.infer<typeof splitCommandBody>;

/* ---- That a background check was made (docs/18 section 4.4) ---- */

export const backgroundSubject = z.enum(['contact', 'sponsor', 'company']);
export type BackgroundSubject = z.infer<typeof backgroundSubject>;
export const backgroundOutcome = z.enum(['clear', 'accepted_with_conditions', 'not_accepted']);
export type BackgroundOutcome = z.infer<typeof backgroundOutcome>;
export const backgroundCheckState = z.enum(['Open', 'Recorded', 'Cancelled']);

export const backgroundCheck = z.object({
  id: s.uuid,
  subject: backgroundSubject,
  /** Of the person, the sponsor or the company it is about. */
  name: z.string(),
  state: backgroundCheckState,
  madeBy: z.string().nullable(),
  madeOn: s.isoDate.nullable(),
  outcome: backgroundOutcome.nullable(),
  requestedBy: c.person,
  reviewedBy: c.person.nullable(),
});
export type BackgroundCheck = z.infer<typeof backgroundCheck>;

export const dealBackground = z.object({
  isRequired: z.boolean(),
  /** Who a check can be asked for on this deal; without the ones that have an open check. */
  subjects: z.array(
    z.object({ kind: backgroundSubject, contactId: s.uuid.nullable(), name: z.string() }),
  ),
  checks: z.array(backgroundCheck),
});
export type DealBackground = z.infer<typeof dealBackground>;

export const backgroundCheckBody = z
  .object({ subject: backgroundSubject, contactId: s.uuid.optional() })
  .strict()
  .refine((body) => (body.subject === 'contact') === (body.contactId !== undefined), {
    path: ['contactId'],
    message: 'A contact is named for a check on a person, and for no other',
  });
export type BackgroundCheckBody = z.infer<typeof backgroundCheckBody>;

export const backgroundCheckCommandBody = z.discriminatedUnion('command', [
  z
    .object({
      command: z.literal('record'),
      madeBy: words(200),
      madeOn: s.isoDate,
      outcome: backgroundOutcome,
    })
    .strict(),
  z.object({ command: z.literal('cancel') }).strict(),
]);
export type BackgroundCheckCommandBody = z.infer<typeof backgroundCheckCommandBody>;

/* ---- Papers from the record ---- */

export const dealPaperKind = z.enum(['committee', 'first_look']);
export type DealPaperKind = z.infer<typeof dealPaperKind>;

export const paperPart = z.object({
  /** A key of config/deal_papers.json. */
  part: z.string(),
  title: z.string(),
  /** What belongs in it, for the person who writes it. */
  help: z.string(),
  papers: z.array(dealPaperKind),
  words: z.string().nullable(),
  writtenBy: c.person.nullable(),
  writtenAt: timestamp.nullable(),
  /** Null while nobody wrote it. */
  rowVersion: z.number().int().nullable(),
});
export type PaperPart = z.infer<typeof paperPart>;

export const paperVersion = z.object({
  id: s.uuid,
  kind: dealPaperKind,
  version: z.number().int(),
  fileName: z.string(),
  byteSize: z.number().int(),
  sha256: z.string(),
  sentBy: c.person,
  sentAt: timestamp,
  /** False for a reader who may not read something it names, as after a wall went up around it. */
  mayOpen: z.boolean(),
});
export type PaperVersion = z.infer<typeof paperVersion>;

export const dealPapers = z.object({
  parts: z.array(paperPart),
  /** Newest first. */
  versions: z.array(paperVersion),
});
export type DealPapers = z.infer<typeof dealPapers>;

/** The sections a paper fills from the record; every other one is a part a person writes. */
export const PAPER_SECTIONS = [
  'deal',
  'terms',
  'fit',
  'shares',
  'conflict',
  'conditions',
  'earlier_deals',
  'positions',
  'earlier_funds',
] as const;
export type PaperSectionKey = (typeof PAPER_SECTIONS)[number];
export const isPaperSection = (key: string): key is PaperSectionKey =>
  (PAPER_SECTIONS as readonly string[]).includes(key);

const paperKey = z.string().regex(/^[a-z][a-z_]{1,59}$/);
const paperSpec = z
  .object({ title: words(80), sections: z.array(paperKey).min(1).max(40) })
  .strict();

/**
 * config/deal_papers.json: the report templates the papers take their look from, the sections of
 * each paper in order, and the parts that need a person's judgement. A section is one the record
 * fills or a part; a part that stands in no paper would be written for nobody.
 */
export const dealPapersConfig = z
  .object({
    _note: z.string().optional(),
    look: z.object({ document: z.string().min(1), deck: z.string().min(1) }).strict(),
    papers: z.object({ committee: paperSpec, first_look: paperSpec }).strict(),
    parts: z.record(paperKey, z.object({ title: words(80), help: words(300) }).strict()),
  })
  .strict()
  .superRefine((file, ctx) => {
    const used = new Set<string>();
    for (const [kind, { sections }] of Object.entries(file.papers))
      sections.forEach((key, i) => {
        if (sections.indexOf(key) !== i || (!isPaperSection(key) && !(key in file.parts)))
          ctx.addIssue({
            code: 'custom',
            path: ['papers', kind, 'sections', i],
            message: 'Each section is one the record fills or a part of this file, and stands once',
          });
        used.add(key);
      });
    for (const key of Object.keys(file.parts))
      if (isPaperSection(key) || !used.has(key))
        ctx.addIssue({
          code: 'custom',
          path: ['parts', key],
          message: 'A part stands in a paper and takes no name of a section the record fills',
        });
  });
export type DealPapersConfig = z.infer<typeof dealPapersConfig>;

export const paperPartBody = z
  .object({
    words: s.trimmedText(20_000),
    /** The version of the part the writer had before them; null when nobody had written it. */
    basedOn: z.number().int().nullable(),
  })
  .strict();
export type PaperPartBody = z.infer<typeof paperPartBody>;
export const paperBody = z.object({ kind: dealPaperKind }).strict();
export type PaperBody = z.infer<typeof paperBody>;
export const paperDraftQuery = z.object({ kind: dealPaperKind }).strict();

/* ---- What stands beside a deal on its page ---- */

export const dealDossier = z.object({
  opportunityId: s.uuid,
  /** So that a command's answer says by itself which deal it was about. */
  dealName: z.string(),
  asOf: s.isoDate,
  offer: dealOffer,
  /** What was asked for and received, stated on a deal brought in finished. */
  askedAmount: s.decimalString.nullable(),
  receivedAmount: s.decimalString.nullable(),
  followUps: z.array(dealFollowUp),
  memory: dealMemory,
  /** Null for a deal that is not a fund. */
  earlierFunds: earlierFunds.nullable(),
  conflicts: dealConflicts,
  committee,
  votes: dealVotes,
  split: dealSplit,
  /** Null for a reader who reads no background check. */
  background: dealBackground.nullable(),
  papers: dealPapers,
});
export type DealDossier = z.infer<typeof dealDossier>;

/* ---- The log of what each sponsor offered ---- */

export const offerAmounts = z.object({
  currency: z.string(),
  /** Null when no offer in the currency says it. */
  asked: s.decimalString.nullable(),
  received: s.decimalString.nullable(),
});

export const offerSummary = z.object({
  offers: z.number().int(),
  open: z.number().int(),
  taken: z.number().int(),
  passed: z.number().int(),
  /** Of the answered ones whose day is known; a half between two of them. */
  medianDays: z.number().nullable(),
  daysKnown: z.number().int(),
  /** Sums by currency over the offers that say what was asked for or received. */
  amounts: z.array(offerAmounts),
  /** Deals we took that do not say what we received: the sum of it is short by them. */
  takenWithoutAmount: z.number().int(),
});
export type OfferSummary = z.infer<typeof offerSummary>;

export const offerRow = z.object({
  opportunityId: s.uuid,
  name: z.string(),
  companyName: z.string(),
  sponsor: namedRef,
  dealType: z.string(),
  offeredOn: s.isoDate,
  answer: dealAnswer,
  answeredOn: s.isoDate.nullable(),
  days: z.number().int().nullable(),
  passReasonCode: z.string().nullable(),
  passNote: z.string().nullable(),
  currency: z.string(),
  offered: s.decimalString.nullable(),
  asked: s.decimalString.nullable(),
  received: s.decimalString.nullable(),
  /** The clients that took part, as far as the reader may read them. */
  clients: z.array(namedRef),
  /** True when a client took part that the reader may not read. */
  hasOtherClients: z.boolean(),
  followUp: dealFollowUp.nullable(),
});
export type OfferRow = z.infer<typeof offerRow>;

export const offerLogQuery = z
  .object({ sponsorId: s.uuid.optional(), from: s.isoDate.optional(), to: s.isoDate.optional() })
  .strict();
export type OfferLogQuery = z.infer<typeof offerLogQuery>;

export const offerLog = z.object({
  total: offerSummary,
  sponsors: z.array(z.object({ sponsor: namedRef, summary: offerSummary })),
  items: z.array(offerRow),
});
export type OfferLog = z.infer<typeof offerLog>;

/* ---- Every decision ---- */

export const decisionWord = z.enum(['approved', 'declined', 'deferred', 'passed', 'taken']);
export type DecisionWord = z.infer<typeof decisionWord>;

export const decisionRow = z.object({
  /** Of the committee's decision, of the move that passed the deal, or of a deal brought in finished. */
  id: s.uuid,
  opportunityId: s.uuid,
  dealName: z.string(),
  companyName: z.string(),
  sponsor: namedRef,
  dealType: z.string(),
  decision: decisionWord,
  decidedOn: s.isoDate.nullable(),
  /** The day it was recorded here, for a decision whose own day nobody gave: it was made by then. */
  recordedOn: s.isoDate.nullable(),
  by: c.person.nullable(),
  amount: s.decimalString.nullable(),
  currency: z.string(),
  conditions: z.array(z.string()),
  passReasonCode: z.string().nullable(),
  note: z.string().nullable(),
  votes: z
    .object({
      for: z.number().int(),
      against: z.number().int(),
      abstain: z.number().int(),
      aside: z.number().int(),
    })
    .nullable(),
});
export type DecisionRow = z.infer<typeof decisionRow>;

export const decisionQuery = s.pageQuery.extend({
  q: s.filterText.optional(),
  sponsorId: s.uuid.optional(),
  decision: decisionWord.optional(),
  passReasonCode: c.passReasonCode.optional(),
  from: s.isoDate.optional(),
  to: s.isoDate.optional(),
});
export type DecisionQuery = z.infer<typeof decisionQuery>;

export const decisionList = z.object({
  items: z.array(decisionRow),
  nextCursor: z.string().nullable(),
  /** How many the search found, on this page and on the ones after it. */
  found: z.number().int(),
  /** How many there are without a search, and what can be searched by. */
  total: z.number().int(),
  sponsors: z.array(namedRef),
  passReasons: z.array(z.string()),
});
export type DecisionList = z.infer<typeof decisionList>;

/* ---- The deals closed in a month, to confirm ---- */

/** With no month named, the answer is the newest one with a closing to confirm, else the newest. */
export const closingMonthQuery = z.object({ month: calendarMonth.optional() }).strict();
export type ClosingMonthQuery = z.infer<typeof closingMonthQuery>;

export const closingMonthRow = z.object({
  closingId: s.uuid,
  opportunityId: s.uuid.nullable(),
  dealName: z.string(),
  companyName: z.string(),
  sponsor: namedRef,
  closeDate: s.isoDate,
  commitmentAmount: s.decimalString,
  currency: z.string(),
  state: c.closingState,
  vehicles: z.array(z.string()),
  /** The last look at it, and whether its date and amount are still what was looked at. */
  confirmed: z
    .object({
      by: c.person,
      at: timestamp,
      closedOn: s.isoDate,
      commitmentAmount: s.decimalString,
      isCurrent: z.boolean(),
    })
    .nullable(),
});
export type ClosingMonthRow = z.infer<typeof closingMonthRow>;

export const closingMonth = z.object({
  month: z.string(),
  items: z.array(closingMonthRow),
  /** The months with a closing, newest first, with how many of each are still to confirm. */
  months: z.array(
    z.object({ month: z.string(), closings: z.number().int(), open: z.number().int() }),
  ),
});
export type ClosingMonth = z.infer<typeof closingMonth>;

/** What the person had before them: a change since refuses the confirmation. */
export const closingConfirmBody = z
  .object({ closeDate: s.isoDate, commitmentAmount: c.positiveMoney })
  .strict();
export type ClosingConfirmBody = z.infer<typeof closingConfirmBody>;

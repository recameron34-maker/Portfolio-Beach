import { positionOnDate, summarizeFlows } from '@pb/calc';
import type {
  MissingPayments,
  PaymentsBasis,
  PositionOnDate,
  StatedFacts,
  TypedCashFlow,
} from '@pb/calc';
import { BOOK_NEEDS, entryCaseOf } from '@pb/contracts';
import type {
  BookKind,
  BookNeed,
  BookValues,
  FundCommitmentRow,
  HeldBack,
  MissingItem,
  UnderwritingVersionRef,
} from '@pb/contracts';
import { PAYMENTS_MISSING } from '../analytics/analytics.service.js';
import type { QuarterRow } from '../analytics/analytics.service.js';
import { coversDealType, entryAndCurrent, lackingFigures } from '../analytics/value-creation.js';
import { STATED } from '../book/model.js';
import { plain } from '../book/record.js';
import { fmtDate } from '../common/dates.js';
import { FUND_COMMITMENT_DEAL_TYPE } from '../portfolio/commitment-position.js';
import type { LoadedCommitment } from '../portfolio/commitments.js';
import { figuresInput } from '../portfolio/loaders.js';
import type { LoadedPosition } from '../portfolio/loaders.js';
import { onDate, typedFlows } from '../portfolio/metrics.js';
import type { ValuationRow } from '../portfolio/metrics.js';
import type { StatementRow } from '../portfolio/statements.js';
import { noCaseReason, underwritingFormOf } from '../underwriting/comparison.js';

/*
 * What each position, commitment and client share needs to have on record (docs/04 M1, decision
 * 0041 D17), pure: the service loads the rows under the caller's row-level security. Nothing here
 * has a rule of its own for whether something is missing. A gap is a figure the pages cannot show,
 * the reason that value creation or the base case gives, a date that is only the first one known,
 * or a field with nothing in it. What is late is not missing: the watchlist says that (D15).
 */

/** Everything that rests on each, whether or not anything lacks it. */
export const RESTS_ON: Record<BookNeed, readonly HeldBack[]> = {
  value: ['value', 'multiple', 'irr'],
  payments: ['paid_in', 'received', 'multiple', 'irr', 'holding_period', 'unfunded'],
  received: ['received', 'multiple'],
  entry_date: ['holding_period', 'vintage', 'earlier_dates'],
  quarter: ['company_figures', 'value_creation', 'plan'],
  entry_quarter: ['value_creation', 'entry_metrics'],
  company: ['sector', 'geography'],
  commitment_amount: ['unfunded'],
  commitment_date: ['earlier_dates'],
  client_share: ['client_figures'],
  base_case: ['plan'],
  fund_terms: ['fund_terms'],
};

/** Whose record names what a new one is about: that of an investment, or of a commitment. */
export interface HolderRecord {
  kind: 'holding' | 'commitment';
  id: string;
}

/** The record that closes a gap: one to complete, by its id, or one to add with what is known of it. */
export type RecordWanted = { kind: BookKind; missing: readonly string[] } & (
  { id: string } | { id: null; holder: HolderRecord; known: BookValues }
);

export interface Gap {
  about: Omit<MissingItem, 'why' | 'holdsBack' | 'record'>;
  why: string | null;
  holdsBack: HeldBack[];
  /** Null when no form of the book closes it. */
  record: RecordWanted | null;
}

export interface NeedJudged {
  need: BookNeed;
  /** How many need it. */
  of: number;
  gaps: Gap[];
}

/** A visible position with the rows its needs are judged by beside its figures. */
export interface PositionFacts extends LoadedPosition {
  quarters: readonly QuarterRow[];
  versions: readonly UnderwritingVersionRef[];
}

/** What a client committed to a vehicle, and the share of the vehicle that is. */
export interface ClientShare {
  id: string;
  clientName: string;
  vehicleName: string;
  commitmentDate: string;
  finalCloseDate: string | null;
  ownershipPct: string | null;
}

export interface BookFacts {
  asOf: string;
  positions: readonly PositionFacts[];
  commitments: readonly LoadedCommitment[];
  shares: readonly ClientShare[];
}

/* ---- A position, or a commitment that has none, as the pages show it on the date ---- */

interface Held {
  about: Gap['about'];
  holder: HolderRecord;
  /** A client's own account: no value of ours is Locked for it, a statement gives it. */
  clientsOwn: boolean;
  /** The figures as shown, by what they are; one that no page shows of it is not here. */
  shown: Partial<Record<HeldBack, string | null>>;
  payments: PaymentsBasis;
  /** What shows that payments are missing; null when nothing does. */
  missing: MissingPayments | null;
  /** The statement in force. */
  stated: StatedFacts | null;
  /** Whether any payment into it is on record by the date. */
  paidInto: boolean;
  statements: readonly StatementRow[];
  valuations: readonly ValuationRow[];
}

const lacking = (held: Held, figures: readonly HeldBack[]): HeldBack[] =>
  figures.filter((figure) => held.shown[figure] === null);

/** Held or committed since: the day somebody stated, else the first payment while all are on record. */
const sinceOf = (
  date: string,
  basis: string,
  { payments, totals }: PositionOnDate,
): string | null =>
  basis === STATED ? date : payments === 'dated' ? totals.firstContributionDate : null;

const hasPaidInto = (flows: readonly TypedCashFlow[], asOf: string): boolean =>
  summarizeFlows(flows.filter(({ date }) => date <= asOf)).firstContributionDate !== null;

function heldPosition(
  p: PositionFacts,
  commitment: LoadedCommitment | undefined,
  asOf: string,
): Held {
  const { row, summary } = p;
  const on = onDate(figuresInput(p), asOf);
  return {
    about: {
      investmentId: row.id,
      commitmentId: row.commitmentId,
      number: row.investmentNumber,
      name: row.commitmentId === null ? row.companyName : (row.sponsorFundName ?? row.companyName),
      vehicleName: row.vehicleName,
      clientName: commitment?.row.clientName ?? null,
      since: sinceOf(row.entryDate, row.entryDateBasis, on),
    },
    // The position of a commitment is named, and changed, as the commitment.
    holder:
      row.commitmentId === null
        ? { kind: 'holding', id: row.id }
        : { kind: 'commitment', id: row.commitmentId },
    clientsOwn: false,
    shown: {
      value: summary.nav,
      paid_in: summary.invested,
      received: summary.distributions,
      multiple: summary.grossMoic,
      irr: summary.grossIrr,
      holding_period: summary.holdingPeriodYears,
      ...(commitment === undefined ? {} : { unfunded: commitment.row.unfunded }),
    },
    payments: on.payments,
    missing: on.missing,
    stated: summary.stated,
    paidInto: hasPaidInto(typedFlows(p.flows), asOf),
    statements: p.statements,
    valuations: p.valuations,
  };
}

/** A commitment by its own row, for one whose first date is all that is known of its day. */
const namedBy = (row: FundCommitmentRow): Gap['about'] => ({
  investmentId: row.positionId,
  commitmentId: row.id,
  number: row.investmentNumber,
  name: row.sponsorFundName,
  vehicleName: row.vehicleName,
  clientName: row.clientName,
  since: null,
});

function heldCommitment(
  { row, dateBasis }: LoadedCommitment,
  own: NonNullable<LoadedCommitment['own']>,
  asOf: string,
): Held {
  const on = positionOnDate({ ...own, asOf, isActive: true });
  return {
    about: { ...namedBy(row), since: sinceOf(row.commitmentDate, dateBasis, on) },
    holder: { kind: 'commitment', id: row.id },
    clientsOwn: row.clientName !== null,
    shown: {
      value: row.nav,
      paid_in: row.called,
      received: row.distributed,
      multiple: row.tvpi,
      irr: row.irr,
      unfunded: row.unfunded,
    },
    payments: on.payments,
    missing: on.missing,
    stated: row.stated,
    paidInto: hasPaidInto(own.flows, asOf),
    statements: own.statements,
    valuations: [],
  };
}

/* ---- The needs ---- */

const PAID_IN = 'flow_type.contribution';
const RECEIVED = 'flow_type.distribution';
const gapOf = (
  { about }: Held,
  gap: Omit<Gap, 'about' | 'why'> & Partial<Pick<Gap, 'why'>>,
): Gap => ({ about, why: null, ...gap });
const sourceWords = ({ source, asOf }: StatedFacts): string =>
  `${source === 'schedule' ? 'schedule' : 'statement'} of ${fmtDate(asOf)}`;

/** No value on the date: one to add, unless a valuation is on its way through its approvals. */
function valueGap(held: Held, asOf: string): Gap | null {
  if (held.shown.value !== null) return null;
  const holdsBack = lacking(held, RESTS_ON.value);
  const open = held.valuations
    .filter(({ periodEnd, state }) => periodEnd <= asOf && state !== 'Locked')
    .at(-1);
  if (open !== undefined)
    return gapOf(held, {
      why: `The valuation for ${fmtDate(open.periodEnd)} is not Locked yet.`,
      holdsBack,
      record: null,
    });
  // The manager's statement of a commitment says what was paid in and came back beside the value.
  const { holder, shown } = held;
  const beside = [
    ...(shown.paid_in === null ? ['paidIn'] : []),
    ...(shown.received === null ? ['distributions'] : []),
  ];
  const byStatement = held.clientsOwn || (holder.kind === 'commitment' && beside.length > 0);
  return gapOf(held, {
    holdsBack,
    record: {
      kind: byStatement ? 'statement' : 'mark',
      id: null,
      holder,
      known: {},
      missing: ['asOf', 'value', ...(byStatement ? beside : [])],
    },
  });
}

/** What shows that payments are not all on record with their days; null when they are. */
function paymentsWords(held: Held): string | null {
  const { payments, missing, stated } = held;
  if (missing !== null)
    return held.clientsOwn && missing.shownBy === 'mark'
      ? `The statement of ${fmtDate(missing.date)} gives a value and not what was paid in.`
      : `${PAYMENTS_MISSING[missing.shownBy](fmtDate(missing.date))}.`;
  if (payments === 'stated' && stated !== null)
    return `What was paid in is known as a total only, from the ${sourceWords(stated)}.`;
  // A statement may say that nothing was called: then nothing is missing.
  return held.paidInto || stated !== null ? null : 'No payment is on record.';
}

/** Which way the first payment that is missing went, where the record tells: the form asks otherwise. */
function wayOf({ paidInto, missing, shown }: Held): string | null {
  if (!paidInto) return PAID_IN;
  // A statement holds more than the record does: paid in or received, it does not say which.
  if (missing === null || missing.shownBy === 'statement') return null;
  return shown.paid_in === null ? PAID_IN : RECEIVED;
}

function paymentsGap(held: Held): Gap | null {
  const why = paymentsWords(held);
  if (why === null) return null;
  // What is known in total lacks its days alone. What it does not say has a gap of its own.
  const rests: readonly HeldBack[] =
    held.payments === 'stated' ? ['irr', 'holding_period'] : RESTS_ON.payments;
  const flowType = wayOf(held);
  return gapOf(held, {
    why,
    holdsBack: lacking(held, rests),
    record: {
      kind: 'cash_flow',
      id: null,
      holder: held.holder,
      known: { flowType },
      missing: ['date', ...(flowType === null ? ['flowType'] : []), 'amount'],
    },
  });
}

/** The figures of a schedule, as the form of an investment or a commitment gives them. */
const scheduleFigures = (said: StatementRow, value: string | null): BookValues => ({
  asOf: said.asOf,
  committed: said.committed,
  cost: said.cost,
  paidIn: said.paidIn,
  distributions: said.distributions,
  recallable: said.recallable,
  unfunded: said.unfunded,
  value,
  ownership: plain(said.ownership),
  statedMultiple: plain(said.statedMultiple),
  statedIrr: plain(said.statedIrr),
  note: said.note,
});

/** A source states what was paid in and leaves out what came back. */
function receivedGap(held: Held): Gap | null {
  const { stated, holder, shown } = held;
  if (shown.received !== null) return null;
  const said = held.statements.find((s) => s.asOf === stated?.asOf && s.source === stated.source);
  const missing = ['distributions'];
  let record: RecordWanted | null = null;
  if (said?.source === 'capital_account') record = { kind: 'statement', id: said.id, missing };
  else if (said !== undefined) {
    const locked = held.valuations.find((v) => v.periodEnd === said.asOf && v.state === 'Locked');
    const known = scheduleFigures(said, locked?.fairValue ?? said.value);
    record = { kind: holder.kind, id: null, holder, known, missing };
  }
  return gapOf(held, {
    why: stated === null ? null : `The ${sourceWords(stated)} does not say what was received.`,
    holdsBack: lacking(held, RESTS_ON.received),
    record,
  });
}

const QUARTER_FIGURES = ['revenueLtm', 'ebitdaLtm', 'ev', 'netDebt'] as const;
const FIGURE_WORDS: Record<(typeof QUARTER_FIGURES)[number], string> = {
  revenueLtm: 'revenue',
  ebitdaLtm: 'EBITDA',
  ev: 'enterprise value',
  netDebt: 'net debt',
};
const listed = (words: readonly string[]): string =>
  words.length < 2 ? words.join('') : `${words.slice(0, -1).join(', ')} and ${words.at(-1) ?? ''}`;

/** The company's quarters of a position that value creation covers: the latest, and the one at entry. */
function quarterGaps(p: PositionFacts, held: Held, asOf: string): Partial<Record<BookNeed, Gap>> {
  const { entry, current, forwardDated } = entryAndCurrent(p.quarters, asOf, p.row.exitDate);
  const compared = entryCaseOf(p.versions) !== null;
  const toAdd = (atEntry: string | null): RecordWanted => ({
    kind: 'quarter',
    id: null,
    holder: held.holder,
    known: { atEntry },
    missing: ['periodEnd', ...QUARTER_FIGURES],
  });
  const lacks = (quarter: QuarterRow, figures: (keyof typeof FIGURE_WORDS)[], name: string) => ({
    why: `${name} to ${fmtDate(quarter.periodEnd)} lacks the ${listed(figures.map((f) => FIGURE_WORDS[f]))}.`,
    record: { kind: 'quarter' as const, id: quarter.id, missing: figures },
  });
  const gaps: Partial<Record<BookNeed, Gap>> = {};

  if (current === null)
    gaps.quarter = gapOf(held, {
      why: entry === null ? null : 'Only its quarter at entry is on record.',
      holdsBack: ['company_figures', 'value_creation', ...(compared ? ['plan' as const] : [])],
      record: toAdd(null),
    });
  else {
    const figures = QUARTER_FIGURES.filter((figure) => current[figure] === null);
    // The base case is a plan of every one of them but the enterprise value.
    const plan = compared && figures.some((figure) => figure !== 'ev');
    if (figures.length > 0)
      gaps.quarter = gapOf(held, {
        ...lacks(current, figures, 'Its quarter'),
        holdsBack: [
          'company_figures',
          ...(lackingFigures(current).length > 0 ? ['value_creation' as const] : []),
          ...(plan ? ['plan' as const] : []),
        ],
      });
  }

  const holdsBack = [...RESTS_ON.entry_quarter];
  if (entry === null) {
    const dated = forwardDated ? p.quarters.find((q) => q.isEntrySnapshot) : undefined;
    gaps.entry_quarter = gapOf(held, {
      holdsBack,
      ...(dated === undefined
        ? { record: toAdd('true') }
        : {
            why: `Its quarter at entry is to ${fmtDate(dated.periodEnd)}, after ${fmtDate(asOf)}.`,
            record: null,
          }),
    });
  } else {
    const figures = lackingFigures(entry);
    if (figures.length > 0)
      gaps.entry_quarter = gapOf(held, {
        ...lacks(entry, figures, 'Its quarter at entry'),
        holdsBack,
      });
  }
  return gaps;
}

const CASE_TERMS = ['caseDate', 'plannedExit', 'exitMultiple', 'moic', 'irr'] as const;

function baseCaseGap(p: PositionFacts, held: Held): Gap | null {
  if (entryCaseOf(p.versions) !== null) return null;
  const form = underwritingFormOf(p.row.dealType);
  const drafted = noCaseReason(form, p.versions) === 'draft_only';
  return gapOf(held, {
    why: drafted ? 'A draft of it waits for a second person to confirm it.' : null,
    holdsBack: ['plan'],
    // The book has no row for the case of a loan: its own page has the form.
    record:
      drafted || form !== 'equity'
        ? null
        : { kind: 'base_case', id: null, holder: held.holder, known: {}, missing: CASE_TERMS },
  });
}

/**
 * Each fund with a commitment that has none of its terms on record. One of them is enough: what
 * else a fund charges, or whether it has a preferred return at all, its documents may not say.
 */
function fundTerms(commitments: readonly LoadedCommitment[]): { of: number; gaps: Gap[] } {
  const funds = new Map<string, FundCommitmentRow[]>();
  for (const { row } of commitments)
    funds.set(row.sponsorFundId, [...(funds.get(row.sponsorFundId) ?? []), row]);
  const gaps = [...funds].flatMap(([id, rows]): Gap[] => {
    const [{ terms, sponsorFundName: name }] = rows as [FundCommitmentRow];
    if (Object.values(terms).some((term) => term !== null)) return [];
    return [
      {
        about: {
          investmentId: null,
          commitmentId: null,
          number: null,
          name,
          vehicleName: listed([...new Set(rows.map(({ vehicleName }) => vehicleName))]),
          clientName: null,
          since: null,
        },
        why: null,
        holdsBack: ['fund_terms'],
        record: { kind: 'fund', id, missing: Object.keys(terms) },
      },
    ];
  });
  return { of: funds.size, gaps };
}

function companyGap({ row }: PositionFacts, held: Held): Gap | null {
  const absent = (['sector', 'geography'] as const).filter((field) => row[field] === null);
  if (absent.length === 0) return null;
  return gapOf(held, {
    why:
      absent.length === 1
        ? `The ${absent.join('')} is not on record.`
        : 'Neither the sector nor the geography is on record.',
    holdsBack: absent,
    record: { kind: 'company', id: row.companyId, missing: absent },
  });
}

/** A date that is only the first one on record: nobody has said when it began. */
const firstKnown = (date: string): string => `The first date on record for it is ${fmtDate(date)}.`;

/** With every payment on record the first of them says when it was bought (docs/08 rule 18.8). */
const entryDateGap = ({ row }: PositionFacts, held: Held): Gap | null =>
  held.about.since !== null
    ? null
    : gapOf(held, {
        why: firstKnown(row.entryDate),
        holdsBack: [...lacking(held, ['holding_period']), 'vintage', 'earlier_dates'],
        record: { ...held.holder, missing: ['entryDate'] },
      });

/** A commitment is made before anything is called, so no payment says when. */
const commitmentDateGap = (
  { row, dateBasis }: LoadedCommitment,
  about: Gap['about'],
): Gap | null =>
  dateBasis === STATED
    ? null
    : {
        about,
        why: firstKnown(row.commitmentDate),
        holdsBack: ['earlier_dates'],
        record: { kind: 'commitment', id: row.id, missing: ['commitmentDate'] },
      };

/** A client's share is final once its vehicle is, and is not asked for before that day. */
const isAsked = ({ ownershipPct, finalCloseDate }: ClientShare, asOf: string): boolean =>
  ownershipPct !== null || finalCloseDate === null || finalCloseDate <= asOf;

const shareGap = (share: ClientShare): Gap => ({
  about: {
    investmentId: null,
    commitmentId: null,
    number: null,
    name: share.clientName,
    vehicleName: share.vehicleName,
    clientName: null,
    since: share.commitmentDate,
  },
  why:
    share.finalCloseDate === null
      ? 'No final close of the vehicle is on record.'
      : `The final close was on ${fmtDate(share.finalCloseDate)}.`,
  holdsBack: ['client_figures'],
  record: { kind: 'client_commitment', id: share.id, missing: ['ownership'] },
});

const mostFirst = (a: Gap, b: Gap): number => b.holdsBack.length - a.holdsBack.length;

/**
 * Every need in the order the page lists it, with how many positions, commitments or shares have
 * it: those entered or committed to by the date. In each, the one that holds back most first.
 */
export function judgeNeeds({ asOf, positions, commitments, shares }: BookFacts): NeedJudged[] {
  const commitmentOf = new Map(commitments.map((c) => [c.row.id, c]));
  const held = positions.map((p) => ({
    p,
    held: heldPosition(p, commitmentOf.get(p.row.commitmentId ?? ''), asOf),
  }));
  const all = [
    ...held.map((one) => one.held),
    ...commitments.flatMap((c) => (c.own === null ? [] : [heldCommitment(c, c.own, asOf)])),
  ];
  const aboutOf = new Map(all.map(({ about }) => [about.commitmentId, about]));
  const known = all.filter((one) => one.payments !== 'missing' && one.shown.paid_in !== null);
  const direct = held.filter(({ p }) => p.row.commitmentId === null);
  const companies = held.filter(({ p }) => p.row.dealType !== FUND_COMMITMENT_DEAL_TYPE);
  const reporting = held.filter(({ p }) => coversDealType(p.row.dealType));
  const quarters = reporting.map((one) => quarterGaps(one.p, one.held, asOf));
  const planned = held.filter(({ p }) => underwritingFormOf(p.row.dealType) !== null);
  const asked = shares.filter((share) => isAsked(share, asOf));

  const judged: Record<BookNeed, { of: number; gaps: (Gap | null | undefined)[] }> = {
    value: { of: all.length, gaps: all.map((one) => valueGap(one, asOf)) },
    payments: { of: all.length, gaps: all.map(paymentsGap) },
    received: { of: known.length, gaps: known.map(receivedGap) },
    entry_date: { of: direct.length, gaps: direct.map((one) => entryDateGap(one.p, one.held)) },
    quarter: { of: reporting.length, gaps: quarters.map((gaps) => gaps.quarter) },
    entry_quarter: { of: reporting.length, gaps: quarters.map((gaps) => gaps.entry_quarter) },
    company: { of: companies.length, gaps: companies.map((one) => companyGap(one.p, one.held)) },
    commitment_amount: { of: commitments.length, gaps: [] },
    commitment_date: {
      of: commitments.length,
      gaps: commitments.map((c) => commitmentDateGap(c, aboutOf.get(c.row.id) ?? namedBy(c.row))),
    },
    client_share: {
      of: asked.length,
      gaps: asked.map((share) => (share.ownershipPct === null ? shareGap(share) : null)),
    },
    base_case: { of: planned.length, gaps: planned.map((one) => baseCaseGap(one.p, one.held)) },
    fund_terms: fundTerms(commitments),
  };
  return BOOK_NEEDS.map((need) => ({
    need,
    of: judged[need].of,
    gaps: judged[need].gaps.flatMap((gap) => gap ?? []).sort(mostFirst),
  }));
}

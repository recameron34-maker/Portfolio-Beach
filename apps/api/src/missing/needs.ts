import { latestQuarterEndOnOrBefore, positionOnDate, summarizeFlows } from '@pb/calc';
import type { DayOfEach, PositionOnDate, StatementInForce, TypedCashFlow } from '@pb/calc';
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
import { EQUITY_DEAL_TYPES, VALUATION_IN_FLIGHT_STATES } from '@pb/workflows';
import { paymentsMissing } from '../analytics/analytics.service.js';
import type { QuarterRow } from '../analytics/analytics.service.js';
import { coversDealType, entryAndCurrent, lackingFigures } from '../analytics/value-creation.js';
import { STATED } from '../book/model.js';
import { plain } from '../book/record.js';
import { fmtDate } from '../common/dates.js';
import { currencyWords } from '../common/format.js';
import { FUND_COMMITMENT_DEAL_TYPE } from '../portfolio/commitment-position.js';
import type { LoadedCommitment } from '../portfolio/commitments.js';
import { figuresInput } from '../portfolio/loaders.js';
import type { LoadedPosition } from '../portfolio/loaders.js';
import { onDate, typedFlows } from '../portfolio/metrics.js';
import type { ValuationRow } from '../portfolio/metrics.js';
import type { StatementRow } from '../portfolio/statements.js';
import { noCaseReason, underwritingFormOf } from '../underwriting/comparison.js';
import { rateName, ratesAsked } from './rates.js';
import type { InAnotherCurrency, RateRules } from './rates.js';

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
  exchange_rate: [
    'value',
    'paid_in',
    'received',
    'multiple',
    'irr',
    'nav_by_quarter',
    'committed',
    'unfunded',
    'value_creation',
  ],
  entry_date: ['holding_period', 'vintage', 'earlier_dates'],
  quarter: ['company_figures', 'value_creation', 'plan'],
  entry_quarter: ['value_creation', 'entry_metrics'],
  company: ['sector', 'geography'],
  commitment_amount: ['unfunded'],
  commitment_date: ['holding_period', 'earlier_dates'],
  client_share: ['client_figures'],
  base_case: ['plan'],
  fund_terms: ['fund_terms'],
  securities: ['sale_proceeds'],
};

/** Whose record names what a new one is about: that of an investment, or of a commitment. */
export interface HolderRecord {
  kind: 'holding' | 'commitment';
  id: string;
}

/**
 * The record that closes a gap: one to complete, by its id, or one to add with what is known of it.
 * An exchange rate is nobody's, so no other record names what it is about.
 */
export type RecordWanted = { kind: BookKind; missing: readonly string[] } & (
  { id: string } | { id: null; holder: HolderRecord | null; known: BookValues }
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
  /** What it committed, in the currency of the vehicle. */
  amount: string;
  currency: string;
  commitmentDate: string;
  finalCloseDate: string | null;
  ownershipPct: string | null;
}

/** What the figures of a book of more than one currency are put into, and by which rules. */
export interface CurrencyFacts extends RateRules {
  /** The currency of whatever covers more than one vehicle. */
  bookCurrency: string;
  /** Each vehicle's own, by its id: what its own page is in. */
  vehicleCurrency: ReadonlyMap<string, string>;
}

export interface BookFacts {
  asOf: string;
  positions: readonly PositionFacts[];
  commitments: readonly LoadedCommitment[];
  shares: readonly ClientShare[];
  /** The positions with a class of shares or notes on record; null for a person who reads none. */
  withClasses: ReadonlySet<string> | null;
  /** Null where everything the person sees is in the book's currency. */
  currencies: CurrencyFacts | null;
}

/* ---- A position, or a commitment that has none, as the pages show it on the date ---- */

interface Held {
  about: Gap['about'];
  holder: HolderRecord;
  /** A client's own account: no value of ours is Locked for it, a statement gives it. */
  clientsOwn: boolean;
  /** The figures as shown, by what they are; one that no page shows of it is not here. */
  shown: Partial<Record<HeldBack, string | null>>;
  /** What the rules work them out from, and what they say of the record on the way. */
  on: PositionOnDate;
  /** The other currencies a page shows it in: the book's, and that of its vehicle. */
  shownIn: readonly string[];
  /** Whether any payment into it is on record by the date. */
  paidInto: boolean;
  statements: readonly StatementRow[];
  valuations: readonly ValuationRow[];
}

const lacking = (held: Held, figures: readonly HeldBack[]): HeldBack[] =>
  figures.filter((figure) => held.shown[figure] === null);

/** Since when something is committed, as its own page has it: a first call is not that day. */
const committedSince = (row: LoadedCommitment['row']): string | null =>
  row.commitmentDateKnown ? row.commitmentDate : null;

const hasPaidInto = (flows: readonly TypedCashFlow[], asOf: string): boolean =>
  summarizeFlows(flows.filter(({ date }) => date <= asOf)).firstContributionDate !== null;

/** The currencies a page shows an amount in beside its own; none in a book of one. */
function shownBeside(
  currencies: CurrencyFacts | null,
  currency: string,
  vehicleId: string | null,
): string[] {
  if (currencies === null) return [];
  const { bookCurrency, vehicleCurrency } = currencies;
  const each = new Set([bookCurrency, vehicleCurrency.get(vehicleId ?? '') ?? bookCurrency]);
  return [...each].filter((other) => other !== currency);
}

function heldPosition(
  p: PositionFacts,
  commitment: LoadedCommitment | undefined,
  { asOf, currencies }: BookFacts,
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
      since:
        commitment !== undefined
          ? committedSince(commitment.row)
          : summary.entryDateKnown
            ? summary.entryDate
            : null,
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
    on,
    shownIn: shownBeside(currencies, row.currency, row.vehicleId),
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
  { row, exchange }: LoadedCommitment,
  own: NonNullable<LoadedCommitment['own']>,
  { asOf, currencies }: BookFacts,
): Held {
  const on = positionOnDate({ ...own, asOf, exitDate: null });
  return {
    about: { ...namedBy(row), since: committedSince(row) },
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
    on,
    shownIn: shownBeside(currencies, exchange.from, row.vehicleId),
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
const sourceWords = ({ source, asOf }: StatementInForce): string =>
  `${source === 'schedule' ? 'schedule' : 'statement'} of ${fmtDate(asOf)}`;

/** A figure of the statement in force stands in the place of the record's, which falls short of it. */
const onTotals = ({ on }: Held): boolean => on.addedAfter !== null;

/**
 * Every payment is on record, and no day has all that the statement or else the value counts (docs/08
 * rules 18.2 and 18.5): the IRR comes back with the next one. In words, and null when it does not wait.
 */
function waitsForNext(held: Held): string | null {
  const { payments, shortOf, stated, reported } = held.on;
  if (payments !== 'stated' || shortOf.paidIn !== null || shortOf.received !== null) return null;
  const [counts, next] =
    onTotals(held) && stated !== null
      ? [`The ${sourceWords(stated)}`, 'statement']
      : [`The value for ${fmtDate(reported?.date ?? '')}`, 'value'];
  return `${counts} counts one payment made after that day and leaves out another: the IRR has to wait for the next ${next}.`;
}

const isInFlight = ({ state }: ValuationRow): boolean =>
  VALUATION_IN_FLIGHT_STATES.some((one) => one === state);

/** No value on the date, or none an IRR can end in: one to add, unless one is on its way to Locked. */
function valueGap(held: Held, asOf: string): Gap | null {
  const { holder, shown, on } = held;
  const why = waitsForNext(held);
  if (shown.value !== null && why === null) return null;
  const holdsBack = lacking(held, RESTS_ON.value);
  // On totals the next value alone brings no IRR back: a statement gives both.
  const byTotals = why !== null && onTotals(held);
  const after = on.reported?.date ?? '';
  const open = held.valuations
    .filter((one) => one.periodEnd > after && one.periodEnd <= asOf && isInFlight(one))
    .at(-1);
  if (open !== undefined && !byTotals)
    return gapOf(held, {
      why: `The valuation for ${fmtDate(open.periodEnd)} is not Locked yet.`,
      holdsBack,
      record: null,
    });
  // The manager's statement of a commitment says what was paid in and came back beside the value.
  const beside = [
    ...(shown.paid_in === null || byTotals ? ['paidIn'] : []),
    ...(shown.received === null || byTotals ? ['distributions'] : []),
  ];
  const byStatement =
    held.clientsOwn || byTotals || (holder.kind === 'commitment' && beside.length > 0);
  return gapOf(held, {
    why,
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

/** The totals no page shows, because a statement gives more of them than anybody knows of. */
const contradicted = ({ shown, on: { shortOf } }: Held): DayOfEach => ({
  paidIn: shown.paid_in === null ? shortOf.paidIn : null,
  received: shown.received === null ? shortOf.received : null,
});

/** What shows that payments are not all on record with their days; null when they are. */
function paymentsWords(held: Held): string | null {
  const { missing, shortOf, stated } = held.on;
  if (missing !== null && missing.shownBy !== 'statement')
    return held.clientsOwn && missing.shownBy === 'mark'
      ? `The statement of ${fmtDate(missing.date)} gives a value and not what was paid in.`
      : `${paymentsMissing(missing, shortOf)}.`;
  // A statement may say that nothing was called: then nothing is missing.
  if (shortOf.paidIn === null && shortOf.received === null)
    return held.paidInto || stated !== null ? null : 'No payment is on record.';
  const open = contradicted(held);
  const known = [
    ...(shortOf.paidIn !== null && open.paidIn === null ? ['paid in'] : []),
    ...(shortOf.received !== null && open.received === null ? ['received'] : []),
  ];
  const asTotals =
    known.length === 2
      ? 'What was paid in and what was received are known as totals'
      : `What was ${known.join('')} is known as a total`;
  // A total without days is put into no other currency (docs/08 rule 19.5).
  const inOthers = held.shownIn.map(currencyWords).join(' or ');
  return [
    ...(known.length === 0 || stated === null
      ? []
      : [
          `${asTotals} only, from the ${sourceWords(stated)}.`,
          ...(inOthers === ''
            ? []
            : [
                `Until every payment has its day, what was paid in and received is not shown in ${inOthers}.`,
              ]),
        ]),
    ...[...new Set([open.paidIn, open.received])].flatMap((date) =>
      date === null ? [] : [`${paymentsMissing({ shownBy: 'statement', date }, open)}.`],
    ),
  ].join(' ');
}

/** Which way the first payment that is missing went; null where some of each is, and the form asks. */
function wayOf({ paidInto, on: { missing, shortOf }, shown }: Held): string | null {
  if (missing !== null && missing.shownBy !== 'statement')
    return shown.paid_in === null ? PAID_IN : RECEIVED;
  if (shortOf.received === null) return PAID_IN;
  if (shortOf.paidIn === null) return RECEIVED;
  return paidInto ? null : PAID_IN;
}

function paymentsGap(held: Held): Gap | null {
  const why = paymentsWords(held);
  if (why === null) return null;
  // What is known in total lacks its days alone. What a statement leaves out has a gap of its own.
  const rests: readonly HeldBack[] =
    held.on.payments !== 'stated'
      ? RESTS_ON.payments
      : [
          ...(contradicted(held).received === null ? [] : (['received', 'multiple'] as const)),
          'irr',
          'holding_period',
        ];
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

/**
 * The figures of a schedule, as the form of an investment or a commitment gives them. What was
 * committed to a fund the commitment itself says.
 */
const scheduleFigures = (
  said: StatementRow,
  value: string | null,
  of: HolderRecord['kind'],
): BookValues => ({
  asOf: said.asOf,
  ...(of === 'commitment' ? {} : { committed: said.committed }),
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

/** The totals are those of a statement, and it gives what was paid in and leaves out what came back. */
const isSilent = (held: Held): boolean => onTotals(held) && held.on.stated?.distributions === null;

function receivedGap(held: Held): Gap | null {
  if (!isSilent(held)) return null;
  const { holder, on } = held;
  const { stated } = on;
  const said = held.statements.find((s) => s.asOf === stated?.asOf && s.source === stated.source);
  const missing = ['distributions'];
  let record: RecordWanted | null = null;
  if (said?.source === 'capital_account') record = { kind: 'statement', id: said.id, missing };
  else if (said !== undefined) {
    const locked = held.valuations.find((v) => v.periodEnd === said.asOf && v.state === 'Locked');
    const known = scheduleFigures(said, locked?.fairValue ?? said.value, holder.kind);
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

/**
 * No quarter ended while a company was held that was bought since the last one did, so there is none
 * to add. The day has to be known: the first date on record says only that it was held by then.
 */
const isTooNew = ({ summary, quarters, row }: PositionFacts, asOf: string): boolean =>
  summary.entryDateKnown &&
  summary.entryDate !== null &&
  summary.entryDate > latestQuarterEndOnOrBefore(asOf) &&
  entryAndCurrent(quarters, asOf, row.exitDate).current === null;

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

/**
 * A commitment is made before anything is called, so no payment says when. Its position is held
 * since that day where the payments do not all have theirs, as an investment is since its own.
 */
const commitmentDateGap = (
  { row, dateBasis }: LoadedCommitment,
  held: Held | undefined,
): Gap | null =>
  dateBasis === STATED
    ? null
    : {
        about: held?.about ?? namedBy(row),
        why: firstKnown(row.commitmentDate),
        holdsBack: [
          ...(held === undefined ? [] : lacking(held, ['holding_period'])),
          'earlier_dates',
        ],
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

/* ---- The exchange rates ---- */

/** The figures of a holding whose own currency need not be the one a page shows them in. */
const FIGURES = ['value', 'paid_in', 'received', 'multiple', 'irr'] as const;

const figuresOf = (held: Held, flows: readonly TypedCashFlow[]): InAnotherCurrency['figures'] => ({
  on: held.on,
  flows,
  known: FIGURES.filter((figure) => (held.shown[figure] ?? null) !== null),
});

/** The company's quarter at entry, where value creation has to put it into the position's currency. */
function entryQuarterOf(p: PositionFacts, asOf: string): InAnotherCurrency['entryQuarter'] {
  if (!coversDealType(p.row.dealType)) return null;
  const { entry, current } = entryAndCurrent(p.quarters, asOf, p.row.exitDate);
  return entry === null || current === null || entry.currency === p.row.currency
    ? null
    : { day: entry.periodEnd, currency: entry.currency };
}

/**
 * Every rate that a figure in another currency stands on, wherever a page shows it: the figures of
 * each position in the book's currency and in its vehicle's, its NAV by quarter, what is still open
 * of each commitment and what each client committed.
 */
function exchangeRates(
  facts: BookFacts,
  held: readonly { p: PositionFacts; held: Held }[],
): { of: number; gaps: Gap[] } {
  const { asOf, commitments, shares, currencies } = facts;
  if (currencies === null) return { of: 0, gaps: [] };
  const each: InAnotherCurrency[] = [
    ...held.map(({ p, held: one }) => ({
      name: p.row.investmentNumber,
      vehicleName: p.row.vehicleName,
      currency: p.row.currency,
      shownIn: one.shownIn,
      figures: figuresOf(one, typedFlows(p.flows)),
      marks: p.valuations
        .filter(({ state, periodEnd }) => state === 'Locked' && periodEnd <= asOf)
        .map(({ periodEnd, fairValue }) => ({ day: periodEnd, value: fairValue })),
      committed: null,
      entryQuarter: entryQuarterOf(p, asOf),
    })),
    ...commitments.map((c) => {
      const { row, own, exchange } = c;
      return {
        name: row.sponsorFundName,
        vehicleName: row.vehicleName,
        currency: exchange.from,
        shownIn: shownBeside(currencies, exchange.from, row.vehicleId),
        figures: own === null ? null : figuresOf(heldCommitment(c, own, facts), own.flows),
        marks: [],
        committed: { amount: row.amount ?? '0', unfunded: row.unfunded !== null },
        entryQuarter: null,
      };
    }),
    ...shares.map(({ clientName, vehicleName, amount, currency }) => ({
      name: clientName,
      vehicleName,
      currency,
      shownIn: shownBeside(currencies, currency, null),
      figures: null,
      marks: [],
      committed: { amount, unfunded: false },
      entryQuarter: null,
    })),
  ];
  const asked = ratesAsked(each, asOf, currencies, RESTS_ON.exchange_rate);
  return {
    of: asked.length,
    gaps: asked
      .filter(({ isKnown }) => !isKnown)
      .map((rate) => ({
        about: {
          investmentId: null,
          commitmentId: null,
          number: null,
          name: rateName(rate),
          vehicleName: listed(rate.vehicleNames),
          clientName: null,
          since: null,
        },
        why: rate.why,
        holdsBack: rate.holdsBack,
        record: {
          kind: 'exchange_rate',
          id: null,
          holder: null,
          known: { currency: rate.currency, date: rate.day },
          missing: [...(rate.day === null ? ['date'] : []), 'dollars'],
        },
      })),
  };
}

/** What is held of a company, by its classes. Their terms come with them, as far as known. */
const classesGap = (held: Held): Gap =>
  gapOf(held, {
    holdsBack: [...RESTS_ON.securities],
    record: {
      kind: 'security',
      id: null,
      holder: held.holder,
      known: {},
      missing: ['securityClass', 'securityType', 'sharesHeld', 'cost'],
    },
  });

const mostFirst = (a: Gap, b: Gap): number => b.holdsBack.length - a.holdsBack.length;

/**
 * Every need in the order the page lists it, with how many positions, commitments or shares have
 * it: those entered or committed to by the date. In each, the one that holds back most first.
 */
export function judgeNeeds(facts: BookFacts): NeedJudged[] {
  const { asOf, positions, commitments, shares, withClasses } = facts;
  const commitmentOf = new Map(commitments.map((c) => [c.row.id, c]));
  const held = positions.map((p) => ({
    p,
    held: heldPosition(p, commitmentOf.get(p.row.commitmentId ?? ''), facts),
  }));
  const all = [
    ...held.map((one) => one.held),
    ...commitments.flatMap((c) => (c.own === null ? [] : [heldCommitment(c, c.own, facts)])),
  ];
  const heldFor = new Map(all.map((one) => [one.about.commitmentId, one]));
  // Where a statement says that more came back than is on record, what is asked for is the payment.
  const told = all.filter(
    (one) => one.shown.paid_in !== null && (one.shown.received !== null || isSilent(one)),
  );
  const direct = held.filter(({ p }) => p.row.commitmentId === null);
  const companies = held.filter(({ p }) => p.row.dealType !== FUND_COMMITMENT_DEAL_TYPE);
  const reporting = held.filter(({ p }) => coversDealType(p.row.dealType));
  const quarters = reporting.map((one) => ({
    ...quarterGaps(one.p, one.held, asOf),
    isTooNew: isTooNew(one.p, asOf),
  }));
  const reported = quarters.filter((one) => !one.isTooNew);
  const planned = held.filter(({ p }) => underwritingFormOf(p.row.dealType) !== null);
  const asked = shares.filter((share) => isAsked(share, asOf));
  // Of a company that was sold nobody asks any more what a sale would bring.
  const inClasses =
    withClasses === null
      ? []
      : held.filter(({ p }) => p.row.isActive && EQUITY_DEAL_TYPES.includes(p.row.dealType));

  const judged: Record<BookNeed, { of: number; gaps: (Gap | null | undefined)[] }> = {
    value: { of: all.length, gaps: all.map((one) => valueGap(one, asOf)) },
    payments: { of: all.length, gaps: all.map(paymentsGap) },
    received: { of: told.length, gaps: told.map(receivedGap) },
    exchange_rate: exchangeRates(facts, held),
    entry_date: { of: direct.length, gaps: direct.map((one) => entryDateGap(one.p, one.held)) },
    quarter: { of: reported.length, gaps: reported.map((gaps) => gaps.quarter) },
    entry_quarter: { of: reporting.length, gaps: quarters.map((gaps) => gaps.entry_quarter) },
    company: { of: companies.length, gaps: companies.map((one) => companyGap(one.p, one.held)) },
    commitment_amount: { of: commitments.length, gaps: [] },
    commitment_date: {
      of: commitments.length,
      gaps: commitments.map((c) => commitmentDateGap(c, heldFor.get(c.row.id))),
    },
    client_share: {
      of: asked.length,
      gaps: asked.map((share) => (share.ownershipPct === null ? shareGap(share) : null)),
    },
    base_case: { of: planned.length, gaps: planned.map((one) => baseCaseGap(one.p, one.held)) },
    fund_terms: fundTerms(commitments),
    securities: {
      of: inClasses.length,
      gaps: inClasses.map((one) => (withClasses?.has(one.p.row.id) ? null : classesGap(one.held))),
    },
  };
  return BOOK_NEEDS.map((need) => ({
    need,
    of: judged[need].of,
    gaps: judged[need].gaps.flatMap((gap) => gap ?? []).sort(mostFirst),
  }));
}

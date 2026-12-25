import { addMonths, D, daysBetween, median, ZERO } from '@pb/calc';
import type { Decimal } from '@pb/calc';
import { namesHold } from './words.js';

/*
 * What a set of deals teaches (docs/04 M5, decision 0041 D33): what each was answered and how
 * fast, which fund comes back to the market and which came before it, and whether the date and the
 * amount somebody confirmed are still those of the closing. The API works these out over what it
 * reads from the record, and the preview over what it was recorded.
 */

const byText = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

export type DealAnswer = 'open' | 'taken' | 'passed';

const TAKEN_STAGES: readonly string[] = ['Approved', 'Closing', 'Closed'];

/**
 * What a deal was answered, and on which day. A deal brought in finished has the day its row gives,
 * or none. Any other was taken on the day of the committee's approval and passed on the day it was
 * passed.
 */
export function answerGiven(deal: {
  stage: string;
  outcome: string | null;
  decidedOn: string | null;
  /** The day it came to its present stage. */
  stageEnteredOn: string;
  /** The date of the committee's last approval. */
  approvedOn: string | null;
}): { answer: DealAnswer; answeredOn: string | null } {
  const stated = deal.outcome !== null;
  if (deal.stage === 'Passed')
    return { answer: 'passed', answeredOn: stated ? deal.decidedOn : deal.stageEnteredOn };
  if (TAKEN_STAGES.includes(deal.stage))
    return { answer: 'taken', answeredOn: stated ? deal.decidedOn : deal.approvedOn };
  return { answer: 'open', answeredOn: null };
}

/** The days from the offer to the answer; null when a day is missing or they are the wrong way round. */
export function daysToAnswer(offeredOn: string, answeredOn: string | null): number | null {
  return answeredOn === null || answeredOn < offeredOn ? null : daysBetween(offeredOn, answeredOn);
}

export interface AnswerSummary {
  offers: number;
  open: number;
  taken: number;
  passed: number;
  /** Of those whose days are known; null without any. */
  medianDays: number | null;
  daysKnown: number;
}

export function summarizeAnswers(
  offers: readonly { answer: DealAnswer; days: number | null }[],
): AnswerSummary {
  const count = (answer: DealAnswer): number => offers.filter((o) => o.answer === answer).length;
  const days = offers.flatMap((o) => (o.days === null ? [] : [D(String(o.days))]));
  return {
    offers: offers.length,
    open: count('open'),
    taken: count('taken'),
    passed: count('passed'),
    medianDays: median(days)?.toNumber() ?? null,
    daysKnown: days.length,
  };
}

export interface OfferAnswer {
  sponsor: { id: string; name: string };
  answer: DealAnswer;
  days: number | null;
  currency: string;
  asked: string | null;
  received: string | null;
}
export interface OfferTotals extends AnswerSummary {
  /** What was asked for and received in each currency; null where no deal says. */
  amounts: { currency: string; asked: string | null; received: string | null }[];
  /** Deals we took that do not say what we received: the sum of it is short by them. */
  takenWithoutAmount: number;
}

/** What a set of offers comes to: the answers, and the amounts of each currency by themselves. */
export function sumOffers(rows: readonly OfferAnswer[]): OfferTotals {
  const sums = new Map<string, { asked: Decimal | null; received: Decimal | null }>();
  const add = (sum: Decimal | null, value: string | null): Decimal | null =>
    value === null ? sum : (sum ?? ZERO).plus(value);
  for (const row of rows) {
    if (row.asked === null && row.received === null) continue;
    const held = sums.get(row.currency) ?? { asked: null, received: null };
    sums.set(row.currency, {
      asked: add(held.asked, row.asked),
      received: add(held.received, row.received),
    });
  }
  return {
    ...summarizeAnswers(rows),
    amounts: [...sums]
      .sort(([a], [b]) => byText(a, b))
      .map(([currency, { asked, received }]) => ({
        currency,
        asked: asked?.toFixed(2) ?? null,
        received: received?.toFixed(2) ?? null,
      })),
    takenWithoutAmount: rows.filter((o) => o.answer === 'taken' && o.received === null).length,
  };
}

/** The offers with what they come to, together and for each sponsor: the one with the most first. */
export function logOffers<T extends OfferAnswer>(
  items: T[],
): { total: OfferTotals; sponsors: { sponsor: T['sponsor']; summary: OfferTotals }[]; items: T[] } {
  const bySponsor = new Map<string, T[]>();
  for (const row of items)
    bySponsor.set(row.sponsor.id, [...(bySponsor.get(row.sponsor.id) ?? []), row]);
  return {
    total: sumOffers(items),
    sponsors: [...bySponsor.values()]
      .flatMap((rows) =>
        rows[0] === undefined ? [] : [{ sponsor: rows[0].sponsor, summary: sumOffers(rows) }],
      )
      .sort(
        (a, b) => b.summary.offers - a.summary.offers || byText(a.sponsor.name, b.sponsor.name),
      ),
    items,
  };
}

export type RaiseWhen = 'due' | 'soon' | 'later' | 'unknown';

/** How near the day is on which a fund's manager is expected to raise again. */
export function raiseWhen(on: string | null, today: string, soonMonths: number): RaiseWhen {
  if (on === null) return 'unknown';
  if (on <= today) return 'due';
  return on <= addMonths(today, soonMonths) ? 'soon' : 'later';
}

export interface FundOfSponsor {
  id: string;
  vintage: number | null;
  strategy: string | null;
}

/**
 * The fund before this one, where the record leaves no doubt: of the funds of the same sponsor with
 * an earlier vintage, and not said to be of another strategy, the one with the latest. Null when two
 * share that vintage, or when a vintage that is needed is not on record: then a person says it.
 */
export function fundBefore(fund: FundOfSponsor, others: readonly FundOfSponsor[]): string | null {
  const { vintage, strategy } = fund;
  if (vintage === null) return null;
  const same = others.filter(
    (f) =>
      f.id !== fund.id && (f.strategy === null || strategy === null || f.strategy === strategy),
  );
  if (same.some((f) => f.vintage === null)) return null;
  const earlier = same.filter((f) => (f.vintage ?? vintage) < vintage);
  const latest = Math.max(...earlier.map((f) => f.vintage ?? 0));
  const last = earlier.filter((f) => f.vintage === latest);
  return last.length === 1 ? (last[0]?.id ?? null) : null;
}

interface NamedFund extends FundOfSponsor {
  name: string;
}

/** The fund somebody said came before the one of the deal: never that one itself, which two entries joined into one can leave. */
const statedBefore = (fundId: string | null, stated: string | null): string | null =>
  stated === fundId ? null : stated;

/**
 * The funds of a sponsor to set beside a deal into one of them: the one it follows first, then the
 * newest. The one before it is the one somebody said, else the only one it can be. A deal whose
 * fund is not on record yet is taken as the newest of all, and a fund without a vintage is among
 * them, since nothing says that it came later.
 */
export function fundsBefore<T extends NamedFund>(
  fundId: string | null,
  stated: string | null,
  funds: readonly T[],
): { previousId: string | null; previousBy: 'stated' | 'vintage' | null; funds: T[] } {
  const own = funds.find((f) => f.id === fundId);
  const newest = { id: '', vintage: 9999, strategy: null };
  const vintage = own?.vintage ?? newest.vintage;
  const said = statedBefore(fundId, stated);
  const found = said ?? fundBefore(own ?? newest, funds);
  const previousId = funds.some((f) => f.id === found) ? found : null;
  return {
    previousId,
    previousBy: previousId === null ? null : said === null ? 'vintage' : 'stated',
    funds: funds
      .filter(
        (f) =>
          f.id !== own?.id && (f.id === previousId || f.vintage === null || f.vintage < vintage),
      )
      .sort(
        (a, b) =>
          Number(b.id === previousId) - Number(a.id === previousId) ||
          (b.vintage ?? 0) - (a.vintage ?? 0) ||
          byText(a.name, b.name),
      ),
  };
}

/** A deal into a fund that is still open. */
export interface OpenFundDeal {
  id: string;
  name: string;
  sponsorFundId: string | null;
  previousFundId: string | null;
}

/**
 * The funds whose manager may raise again, by the day it is expected and those without a day last,
 * each with the deal that is already here for the fund after it. One that was followed by a later
 * fund on record has been back already, unless that deal is still open.
 */
export function fundsComingBack<
  T extends NamedFund & { sponsorId: string; nextRaiseOn: string | null },
>(
  funds: readonly T[],
  open: readonly OpenFundDeal[],
): { fund: T; nextDeal: { id: string; name: string } | null }[] {
  const ofSponsor = new Map<string, T[]>();
  for (const fund of funds)
    ofSponsor.set(fund.sponsorId, [...(ofSponsor.get(fund.sponsorId) ?? []), fund]);
  const before = new Map(
    funds.map((fund) => [fund.id, fundBefore(fund, ofSponsor.get(fund.sponsorId) ?? [])]),
  );
  const followed = new Set(before.values());
  return funds
    .flatMap((fund) => {
      const next = open.find(
        ({ sponsorFundId, previousFundId }) =>
          (statedBefore(sponsorFundId, previousFundId) ?? before.get(sponsorFundId ?? '')) ===
          fund.id,
      );
      return followed.has(fund.id) && next === undefined
        ? []
        : [{ fund, nextDeal: next === undefined ? null : { id: next.id, name: next.name } }];
    })
    .sort(
      ({ fund: a }, { fund: b }) =>
        byText(a.nextRaiseOn ?? '9999-12-31', b.nextRaiseOn ?? '9999-12-31') ||
        byText(a.name, b.name),
    );
}

export interface DecisionSearch {
  /** Words of the deal, the company, the sponsor, the note or a condition, as every list looks for them. */
  q?: string | undefined;
  sponsorId?: string | undefined;
  decision?: string | undefined;
  passReasonCode?: string | undefined;
  /** The day of the decision, both ends included: a decision without a day is in no range. */
  from?: string | undefined;
  to?: string | undefined;
}

/** Whether a decision answers a search; every part given must hold (as opportunityMatches). */
export function decisionMatches(
  row: {
    dealName: string;
    companyName: string;
    sponsor: { id: string; name: string };
    decision: string;
    decidedOn: string | null;
    passReasonCode: string | null;
    note: string | null;
    conditions: readonly string[];
  },
  search: DecisionSearch,
): boolean {
  const said = [row.dealName, row.companyName, row.sponsor.name, row.note, ...row.conditions];
  if (search.q !== undefined && !namesHold(said, search.q)) return false;
  if (search.sponsorId !== undefined && row.sponsor.id !== search.sponsorId) return false;
  if (search.decision !== undefined && row.decision !== search.decision) return false;
  if (search.passReasonCode !== undefined && row.passReasonCode !== search.passReasonCode)
    return false;
  if (search.from !== undefined && (row.decidedOn === null || row.decidedOn < search.from))
    return false;
  if (search.to !== undefined && (row.decidedOn === null || row.decidedOn > search.to))
    return false;
  return true;
}

interface Decided {
  id: string;
  dealName: string;
  companyName: string;
  sponsor: { id: string; name: string };
  decision: string;
  decidedOn: string | null;
  passReasonCode: string | null;
  note: string | null;
  conditions: readonly string[];
}

/**
 * The decisions a search finds, newest first and those without a day last, with what there is to
 * search by. Of a long list this is a part: at most `limit` of them, after the one that `after`
 * names. Null when that one is not among them.
 */
export function findDecisions<T extends Decided>(
  all: readonly T[],
  search: DecisionSearch,
  { limit, after }: { limit: number; after?: string | undefined },
): {
  items: T[];
  /** The last of these while there are more: the next part comes after it. */
  last: T | null;
  found: number;
  total: number;
  sponsors: { id: string; name: string }[];
  passReasons: string[];
} | null {
  const found = all
    .filter((row) => decisionMatches(row, search))
    .sort(
      (a, b) =>
        byText(b.decidedOn ?? '', a.decidedOn ?? '') ||
        byText(a.dealName, b.dealName) ||
        byText(a.id, b.id),
    );
  const start = after === undefined ? 0 : found.findIndex(({ id }) => id === after) + 1;
  if (after !== undefined && start === 0) return null;
  const items = found.slice(start, start + limit);
  const sponsors = new Map(all.map((row) => [row.sponsor.id, row.sponsor]));
  return {
    items,
    last: found.length > start + limit ? (items.at(-1) ?? null) : null,
    found: found.length,
    total: all.length,
    sponsors: [...sponsors.values()].sort((a, b) => byText(a.name, b.name)),
    passReasons: [...new Set(all.flatMap((row) => row.passReasonCode ?? []))].sort(byText),
  };
}

export interface ClosedDeal {
  closingId: string;
  dealName: string;
  closeDate: string;
  /** Null while nobody confirmed it; not current once its date or its amount moved since. */
  confirmed: { isCurrent: boolean } | null;
}

const monthOf = (day: string): string => day.slice(0, 7);

/**
 * The closings of one month, by their day, and which months have any with how many are to confirm.
 * Where no month is asked for it is the newest with one to confirm, else the newest with one, else
 * the month of `today`.
 */
export function closingsOfMonth<T extends ClosedDeal>(
  all: readonly T[],
  asked: string | undefined,
  today: string,
): { month: string; items: T[]; months: { month: string; closings: number; open: number }[] } {
  const counted = new Map<string, { closings: number; open: number }>();
  for (const row of all) {
    const held = counted.get(monthOf(row.closeDate)) ?? { closings: 0, open: 0 };
    counted.set(monthOf(row.closeDate), {
      closings: held.closings + 1,
      open: held.open + (row.confirmed?.isCurrent === true ? 0 : 1),
    });
  }
  const months = [...counted]
    .map(([month, counts]) => ({ month, ...counts }))
    .sort((a, b) => byText(b.month, a.month));
  const month = asked ?? (months.find((m) => m.open > 0) ?? months[0])?.month ?? monthOf(today);
  return {
    month,
    items: all
      .filter((row) => monthOf(row.closeDate) === month)
      .sort(
        (a, b) =>
          byText(a.closeDate, b.closeDate) ||
          byText(a.dealName, b.dealName) ||
          byText(a.closingId, b.closingId),
      ),
    months,
  };
}

/** Whether what somebody confirmed of a closing is still what it says. */
export function confirmationStands(
  closing: { closeDate: string; commitmentAmount: string },
  confirmed: { closedOn: string; commitmentAmount: string },
): boolean {
  return (
    confirmed.closedOn === closing.closeDate &&
    D(confirmed.commitmentAmount).eq(D(closing.commitmentAmount))
  );
}

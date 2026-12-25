import { asc, eq, inArray } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import { D, ZERO } from '@pb/calc';
import type {
  ComingBackList,
  ComingBackRow,
  EarlierFund,
  EarlierFunds,
  FundLastDecision,
  OwnCommitment,
} from '@pb/contracts';
import { schema } from '@pb/db';
import type { Tx } from '@pb/db';
import { fundsBefore, fundsComingBack, isLiveStage, raiseWhen } from '@pb/workflows';
import { compareText } from '../common/order.js';
import { loadCommitments } from '../portfolio/commitments.js';
import { IN_ITS_OWN } from '../portfolio/money.js';
import type { LoadedOpportunity } from '../pipeline/rows.js';
import type { AnsweredDeal } from './answers.js';
import { isFundDeal } from './names.js';

/*
 * A fund and the ones before it (docs/04 M5, decision 0041 D33): which funds of a sponsor came
 * before the one a deal is for, with our record in each, and which managers are expected back in
 * the market. What nobody said of a fund stays unsaid: the page asks for it.
 */

const f = schema.sponsorFund;

interface FundRow {
  id: string;
  name: string;
  sponsorId: string;
  sponsorName: string;
  vintage: number | null;
  strategy: string | null;
  size: string | null;
  currency: string;
  nextRaiseOn: string | null;
  investedShare: string | null;
  investedAsOf: string | null;
  decidedBy: string | null;
  wantedToSee: string | null;
}

/** The funds of the sponsors the caller may read, oldest first; the ones without a vintage last. */
async function loadFunds(tx: Tx, sponsorId?: string): Promise<FundRow[]> {
  const rows = await tx
    .select({
      id: f.id,
      name: f.name,
      sponsorId: f.sponsorId,
      sponsorName: schema.sponsor.name,
      vintage: f.vintage,
      strategy: f.strategy,
      sizeTarget: f.sizeTarget,
      sizeFinal: f.sizeFinal,
      currency: f.currency,
      nextRaiseOn: f.nextRaiseOn,
      investedShare: f.investedShare,
      investedAsOf: f.investedAsOf,
      decidedBy: f.decidedBy,
      wantedToSee: f.wantedToSee,
    })
    .from(f)
    .innerJoin(schema.sponsor, eq(schema.sponsor.id, f.sponsorId))
    .where(sponsorId === undefined ? undefined : eq(f.sponsorId, sponsorId))
    .orderBy(asc(f.vintage), asc(f.name), asc(f.id));
  return rows.map(({ sizeTarget, sizeFinal, ...row }) => ({
    ...row,
    size: sizeFinal ?? sizeTarget,
  }));
}

/** How the last deal into each fund was answered, of those that are no longer open. */
function lastDecisions(answers: readonly AnsweredDeal[]): Map<string, FundLastDecision> {
  const out = new Map<string, FundLastDecision>();
  const dayOf = (a: AnsweredDeal): string => a.answeredOn ?? '';
  const decided = answers
    .filter((a) => a.answer !== 'open' && isFundDeal(a.deal) && a.deal.sponsorFundId !== null)
    .sort((a, b) => compareText(dayOf(b), dayOf(a)));
  for (const { deal, answer, answeredOn, answeredBy, last } of decided) {
    const fundId = deal.sponsorFundId ?? '';
    if (out.has(fundId)) continue;
    out.set(fundId, {
      opportunityId: deal.id,
      dealName: deal.name,
      answer,
      decidedOn: answeredOn,
      recordedBy: answeredBy,
      conditions: last?.conditions ?? [],
      passReasonCode: deal.passReasonCode,
    });
  }
  return out;
}

const comingBackOf = (
  row: FundRow,
): Pick<
  EarlierFund,
  'nextRaiseOn' | 'investedShare' | 'investedAsOf' | 'decidedBy' | 'wantedToSee'
> => ({
  nextRaiseOn: row.nextRaiseOn,
  investedShare: row.investedShare,
  investedAsOf: row.investedAsOf,
  decidedBy: row.decidedBy,
  wantedToSee: row.wantedToSee,
});

/**
 * Our commitments by fund, each in the currency it was made in: it needs no exchange rate to be
 * told, and nothing here adds up two currencies (docs/08 rule 19.2).
 */
async function loadOwnByFund(
  tx: Tx,
  asOf: string,
  where?: SQL,
): Promise<Map<string, OwnCommitment[]>> {
  const out = new Map<string, OwnCommitment[]>();
  for (const { row, exchange } of await loadCommitments(tx, asOf, IN_ITS_OWN, where)) {
    const own = { ...row, currency: exchange.from };
    out.set(row.sponsorFundId, [...(out.get(row.sponsorFundId) ?? []), own]);
  }
  return out;
}

/** What was committed, added up by currency. */
function byCurrency(commitments: readonly OwnCommitment[]): ComingBackRow['ourCommitments'] {
  const sums = new Map<string, ReturnType<typeof D>>();
  for (const { currency, amount } of commitments)
    if (amount !== null) sums.set(currency, (sums.get(currency) ?? ZERO).plus(D(amount)));
  return [...sums]
    .sort(([a], [b]) => compareText(a, b))
    .map(([currency, amount]) => ({ currency, amount: amount.toFixed(2) }));
}

/**
 * The record of the earlier funds beside a deal into a fund; null for a deal into a company. The
 * fund before it is the one somebody said, else the only one it can be (fundBefore). A deal whose
 * fund is not on record yet is taken as the newest of its sponsor's.
 */
export async function loadEarlierFunds(
  tx: Tx,
  deal: LoadedOpportunity,
  answers: readonly AnsweredDeal[],
  asOf: string,
): Promise<EarlierFunds | null> {
  if (!isFundDeal(deal)) return null;
  const {
    previousId,
    previousBy,
    funds: earlier,
  } = fundsBefore(deal.sponsorFundId, deal.previousFundId, await loadFunds(tx, deal.sponsorId));
  const commitments =
    earlier.length === 0
      ? new Map<string, OwnCommitment[]>()
      : await loadOwnByFund(
          tx,
          asOf,
          inArray(
            schema.commitment.sponsorFundId,
            earlier.map((row) => row.id),
          ),
        );
  const last = lastDecisions(answers);
  return {
    previousBy,
    funds: earlier.map((row) => ({
      id: row.id,
      name: row.name,
      vintage: row.vintage,
      strategy: row.strategy,
      size: row.size,
      currency: row.currency,
      ...comingBackOf(row),
      isPrevious: row.id === previousId,
      lastDecision: last.get(row.id) ?? null,
      commitments: commitments.get(row.id) ?? [],
    })),
  };
}

/**
 * The funds whose manager may raise again (fundsComingBack): every fund we are committed to, and
 * every one somebody said something of for that day.
 */
export async function loadComingBack(
  tx: Tx,
  answers: readonly AnsweredDeal[],
  asOf: string,
  soonMonths: number,
): Promise<ComingBackList> {
  const commitments = await loadOwnByFund(tx, asOf);
  const last = lastDecisions(answers);
  const open = answers
    .map((a) => a.deal)
    .filter((deal) => isFundDeal(deal) && isLiveStage(deal.stage));
  return {
    asOf,
    soonMonths,
    items: fundsComingBack(await loadFunds(tx), open).flatMap(({ fund, nextDeal }) => {
      const own = commitments.get(fund.id) ?? [];
      const facts = comingBackOf(fund);
      if (own.length === 0 && Object.values(facts).every((value) => value === null)) return [];
      return [
        {
          ...facts,
          fund: { id: fund.id, name: fund.name },
          vintage: fund.vintage,
          sponsor: { id: fund.sponsorId, name: fund.sponsorName },
          ourCommitments: byCurrency(own),
          when: raiseWhen(fund.nextRaiseOn, asOf, soonMonths),
          lastDecision: last.get(fund.id) ?? null,
          nextDeal,
        },
      ];
    }),
  };
}

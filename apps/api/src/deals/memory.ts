import { eq } from 'drizzle-orm';
import type { DealMemory, EarlierDeal, SharedBy } from '@pb/contracts';
import { schema } from '@pb/db';
import type { Tx } from '@pb/db';
import { figuresInput, loadInvestmentsWithMetrics } from '../portfolio/loaders.js';
import { pooledPositionMetrics } from '../portfolio/metrics.js';
import type { BookCurrency } from '../portfolio/money.js';
import { NOT_VISIBLE, stageOf } from '../pipeline/rows.js';
import type { LoadedOpportunity } from '../pipeline/rows.js';
import type { AnsweredDeal } from './answers.js';
import { isFundDeal, sameName, targetNames } from './names.js';
import type { NameIndex } from './names.js';

/*
 * What we know from before when a deal comes in (docs/04 M5, decision 0041 D33): the other deals of
 * the same sponsor or into the same company, with what was decided and why, and our positions with
 * that sponsor with what they returned.
 */

/** How another deal is related to this one: by the sponsor, and by what it is into. */
export function sharedWith(
  deal: LoadedOpportunity,
  other: LoadedOpportunity,
  companies: NameIndex,
  funds: NameIndex,
): SharedBy[] {
  const shared: SharedBy[] = [];
  if (other.sponsorId === deal.sponsorId) shared.push('sponsor');
  // A company and a fund are never one thing, whatever they are called.
  if (isFundDeal(deal) !== isFundDeal(other)) return shared;
  const [mine, theirs] = isFundDeal(deal)
    ? [deal.sponsorFundId, other.sponsorFundId]
    : [deal.portfolioCompanyId, other.portfolioCompanyId];
  if (mine !== null && mine === theirs) return [...shared, 'company'];
  const by = sameName(targetNames(deal, companies, funds), targetNames(other, companies, funds));
  if (by !== null) shared.push(by === 'name' ? 'company_name' : 'company_other_name');
  return shared;
}

export const earlierDealOf = (
  { deal, answer, answeredOn, last, followUp }: AnsweredDeal,
  sharedBy: SharedBy[],
): EarlierDeal => ({
  id: deal.id,
  name: deal.name,
  companyName: deal.companyName,
  sponsor: { id: deal.sponsorId, name: deal.sponsorName ?? NOT_VISIBLE },
  dealType: deal.dealType,
  sharedBy,
  receivedDate: deal.receivedDate,
  stage: stageOf(deal.stage),
  answer,
  answeredOn,
  passReasonCode: deal.passReasonCode,
  passNote: deal.passNote,
  conditions: last?.conditions ?? [],
  followUp,
});

export async function loadMemory(
  tx: Tx,
  deal: LoadedOpportunity,
  answers: readonly AnsweredDeal[],
  companies: NameIndex,
  funds: NameIndex,
  asOf: string,
  asked: BookCurrency,
): Promise<DealMemory> {
  const deals = answers
    .filter((a) => a.deal.id !== deal.id)
    .map((a) => earlierDealOf(a, sharedWith(deal, a.deal, companies, funds)))
    .filter((d) => d.sharedBy.length > 0);
  // In the currency of the book, as the sponsor's page has them.
  const positions = await loadInvestmentsWithMetrics(
    tx,
    asOf,
    asked,
    eq(schema.investment.sponsorId, deal.sponsorId),
  );
  return {
    deals,
    positions: positions.map((p) => p.summary),
    metrics: pooledPositionMetrics(positions.map(figuresInput), asOf),
  };
}

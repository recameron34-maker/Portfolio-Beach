import { schema } from '@pb/db';
import type { Tx } from '@pb/db';
import { answeredStage } from '@pb/workflows';
import { inChunks } from '../common/batch.js';
import type { AuditWriter } from '../db/db.service.js';
import { ENTITY } from './rows.js';

/*
 * The one way a deal enters the pipeline (docs/18 section 4): at Sourced, led by the person who
 * adds it unless another is named, with its first stage history row and an audit event. One that
 * was over before it was on record enters at Closed or Passed, with its answer (section 4.5). The
 * pipeline's own form calls it for one deal and the book for the deals of a file (decision 0041),
 * so both start alike.
 */

type Columns = typeof schema.opportunity.$inferInsert;
/** What comes next, what is offered, the fund before it and how it ended: each only when it is given. */
const MORE = [
  'answerBy',
  'expectedClose',
  'parkedUntil',
  'nextStep',
  'strategy',
  'roundSize',
  'offeredAmount',
  'offeredFee',
  'offeredCarry',
  'offeredCostShare',
  'termsFrom',
  'termSources',
  'previousFundId',
  'outcome',
  'decidedOn',
  'passReasonCode',
  'askedAmount',
  'receivedAmount',
] as const satisfies readonly (keyof Columns)[];
export type DealMore = Partial<Pick<Columns, (typeof MORE)[number]>>;

export interface NewOpportunity extends DealMore {
  id: string;
  name: string;
  companyName: string;
  sponsorId: string;
  sponsorFundId: string | null;
  dealType: string;
  sector: string | null;
  geography: string | null;
  receivedDate: string;
  targetCommitment: string | null;
  currency: string;
  source: string | null;
  /** Who leads it, when it is somebody other than the person who adds it. */
  ownerId?: string | null;
  /** What the audit event carries beyond the deal: the file and the row it came from. */
  details?: Record<string, unknown>;
}

/** What a deal was given beyond what it is, for its audit event: a gap is not listed. */
const given = (deal: DealMore): Record<string, unknown> =>
  Object.fromEntries(
    MORE.map((key) => [key, deal[key] ?? null] as const).filter(
      ([, value]) => value !== null && (typeof value === 'string' || Object.keys(value).length > 0),
    ),
  );

const entersAt = ({ outcome }: DealMore): 'Sourced' | 'Closed' | 'Passed' =>
  outcome === undefined || outcome === null ? 'Sourced' : answeredStage(outcome);

export async function openOpportunities(
  tx: Tx,
  audit: AuditWriter,
  deals: readonly NewOpportunity[],
  actorId: string,
): Promise<void> {
  for (const batch of inChunks(deals)) {
    await tx.insert(schema.opportunity).values(
      batch.map(({ details: _details, ...deal }) => ({
        ...deal,
        portfolioCompanyId: null,
        stage: entersAt(deal),
        ownerId: deal.ownerId ?? actorId,
      })),
    );
    await tx.insert(schema.opportunityStageHistory).values(
      batch.map((deal) => ({
        opportunityId: deal.id,
        fromStage: null,
        toStage: entersAt(deal),
        command: 'create',
        reason: null,
        changedBy: actorId,
      })),
    );
  }
  await audit(
    deals.map((deal) => ({
      action: 'opportunity.create',
      entity: ENTITY,
      entityId: deal.id,
      details: {
        name: deal.name,
        companyName: deal.companyName,
        sponsorId: deal.sponsorId,
        sponsorFundId: deal.sponsorFundId,
        dealType: deal.dealType,
        stage: entersAt(deal),
        receivedDate: deal.receivedDate,
        targetCommitment: deal.targetCommitment,
        ...given(deal),
        ...deal.details,
      },
    })),
  );
}

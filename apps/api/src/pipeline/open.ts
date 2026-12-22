import { schema } from '@pb/db';
import type { Tx } from '@pb/db';
import { inChunks } from '../common/batch.js';
import type { AuditWriter } from '../db/db.service.js';
import { ENTITY } from './rows.js';

/*
 * The one way a deal enters the pipeline (docs/18 section 4): at Sourced, led by the person who
 * adds it, with its first stage history row and an audit event. The pipeline's own form calls it
 * for one deal and the book for the deals of a file (decision 0041), so both start alike.
 */

export interface NewOpportunity {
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
  /** What the audit event carries beyond the deal: the file and the row it came from. */
  details?: Record<string, unknown>;
}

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
        stage: 'Sourced' as const,
        ownerId: actorId,
      })),
    );
    await tx.insert(schema.opportunityStageHistory).values(
      batch.map((deal) => ({
        opportunityId: deal.id,
        fromStage: null,
        toStage: 'Sourced' as const,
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
        stage: 'Sourced',
        receivedDate: deal.receivedDate,
        targetCommitment: deal.targetCommitment,
        ...deal.details,
      },
    })),
  );
}

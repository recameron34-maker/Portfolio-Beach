import type { DiligenceTemplates } from '@pb/contracts';
import { schema } from '@pb/db';
import type { Tx } from '@pb/db';
import { dealEntry } from '@pb/workflows';
import type { DealEntryStage } from '@pb/workflows';
import { inChunks } from '../common/batch.js';
import type { AuditWriter } from '../db/db.service.js';
import { createTemplateTasks } from './diligence.js';
import { ENTITY } from './rows.js';

/*
 * The one way a deal enters the pipeline (docs/18 section 4): at the stage it stands at already,
 * Sourced for most, led by the person who adds it, with its first stage history row and an audit
 * event. The pipeline's own form calls it for one deal and the book for the deals of a file
 * (decision 0041), so both start alike. Which stages those are is asked of `dealEntryRefusal`
 * before it is called.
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
  stage: DealEntryStage;
  /** Kept with its first stage; for a passed deal, why it was. */
  note: string | null;
  /** What the audit event carries beyond the deal: the file and the row it came from. */
  details?: Record<string, unknown>;
}

export async function openOpportunities(
  tx: Tx,
  audit: AuditWriter,
  deals: readonly NewOpportunity[],
  actorId: string,
  templates: DiligenceTemplates,
): Promise<void> {
  for (const batch of inChunks(deals)) {
    await tx.insert(schema.opportunity).values(
      batch.map(({ details: _details, note, ...deal }) => {
        const { passReasonCode, passNote } = dealEntry(deal.stage, note);
        return { ...deal, portfolioCompanyId: null, ownerId: actorId, passReasonCode, passNote };
      }),
    );
    await tx.insert(schema.opportunityStageHistory).values(
      batch.map((deal) => ({
        opportunityId: deal.id,
        fromStage: null,
        toStage: deal.stage,
        command: 'create',
        reason: dealEntry(deal.stage, deal.note).reason,
        changedBy: actorId,
      })),
    );
  }
  await audit(
    deals.map((deal) => {
      const { reason } = dealEntry(deal.stage, deal.note);
      return {
        action: 'opportunity.create',
        entity: ENTITY,
        entityId: deal.id,
        ...(reason === null ? {} : { reason }),
        details: {
          name: deal.name,
          companyName: deal.companyName,
          sponsorId: deal.sponsorId,
          sponsorFundId: deal.sponsorFundId,
          dealType: deal.dealType,
          stage: deal.stage,
          receivedDate: deal.receivedDate,
          targetCommitment: deal.targetCommitment,
          ...deal.details,
        },
      };
    }),
  );
  // A deal has its diligence tasks from the day it is at Diligence here, however it came to it.
  for (const { id, dealType, stage } of deals)
    if (stage === 'Diligence')
      await createTemplateTasks(tx, audit, { id, dealType, ownerId: actorId }, templates);
}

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
 * Sourced for most, led by the person who adds it unless another is named, with its first stage
 * history row and an audit event. One that was over before it was on record enters at Passed or
 * at Closed, with its answer (section 4.5). The pipeline's own form calls it for one deal and the
 * book for the deals of a file (decision 0041), so both start alike. Which stages those are is
 * asked of `dealEntryRefusal` before it is called.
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
  /** Closed only for one that was brought in as taken. */
  stage: DealEntryStage | 'Closed';
  /** Kept with its first stage; for a passed deal, why it was. */
  note: string | null;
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

export async function openOpportunities(
  tx: Tx,
  audit: AuditWriter,
  deals: readonly NewOpportunity[],
  actorId: string,
  templates: DiligenceTemplates,
): Promise<void> {
  const entering = deals.map((deal) => ({
    deal: { ...deal, ownerId: deal.ownerId ?? actorId },
    entry: dealEntry(deal.stage, deal.note, deal.passReasonCode),
  }));
  for (const batch of inChunks(entering)) {
    await tx.insert(schema.opportunity).values(
      batch.map(({ deal: { details: _details, note: _note, ...deal }, entry }) => {
        const { reason: _reason, ...answer } = entry;
        return { ...deal, ...answer, portfolioCompanyId: null };
      }),
    );
    await tx.insert(schema.opportunityStageHistory).values(
      batch.map(({ deal, entry }) => ({
        opportunityId: deal.id,
        fromStage: null,
        toStage: deal.stage,
        command: 'create',
        reason: entry.reason,
        changedBy: actorId,
      })),
    );
  }
  await audit(
    entering.map(({ deal, entry: { reason, ...answer } }) => ({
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
        ...given({ ...deal, ...answer }),
        ...deal.details,
      },
    })),
  );
  // A deal has its diligence tasks from the day it is at Diligence here, however it came to it.
  for (const { deal } of entering)
    if (deal.stage === 'Diligence') await createTemplateTasks(tx, audit, deal, templates);
}

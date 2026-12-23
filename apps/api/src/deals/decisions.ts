import { and, desc, eq } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import type { DecisionList, DecisionQuery, DecisionRow } from '@pb/contracts';
import { schema } from '@pb/db';
import type { Tx } from '@pb/db';
import { DEAL_TAKEN, findDecisions } from '@pb/workflows';
import { dayOnRecord } from '../common/dates.js';
import { outcomeOf, votesCounted } from '../pipeline/committee.js';
import { NOT_VISIBLE, conditionsOf } from '../pipeline/rows.js';
import type { LoadedOpportunity } from '../pipeline/rows.js';
import type { AnsweredDeal } from './answers.js';

/*
 * Every decision in one list (docs/04 M5, decision 0041 D33): what the committee decided on each
 * deal, every pass, and the answer of a deal brought in finished. A pass that was reopened stays:
 * it was a decision, and its words are the ones the stage history kept.
 */

const d = schema.icDecision;
const h = schema.opportunityStageHistory;
const recorder = alias(schema.appUser, 'decision_recorder');
const passer = alias(schema.appUser, 'passer');

const dealParts = (
  deal: LoadedOpportunity,
): Pick<
  DecisionRow,
  'opportunityId' | 'dealName' | 'companyName' | 'sponsor' | 'dealType' | 'currency'
> => ({
  opportunityId: deal.id,
  dealName: deal.name,
  companyName: deal.companyName,
  sponsor: { id: deal.sponsorId, name: deal.sponsorName ?? NOT_VISIBLE },
  dealType: deal.dealType,
  currency: deal.currency,
});

async function allDecisions(
  tx: Tx,
  answers: readonly AnsweredDeal[],
  zone: string,
): Promise<DecisionRow[]> {
  const deals = new Map(answers.map(({ deal }) => [deal.id, deal]));
  const rows: DecisionRow[] = [];

  const decided = await tx
    .select({
      id: d.id,
      opportunityId: d.opportunityId,
      decision: d.decision,
      decisionDate: d.decisionDate,
      amount: d.amount,
      currency: d.currency,
      conditions: d.conditions,
      tally: d.tally,
      byId: d.recordedBy,
      byName: recorder.displayName,
    })
    .from(d)
    .leftJoin(recorder, eq(recorder.id, d.recordedBy));
  for (const row of decided) {
    const deal = deals.get(row.opportunityId);
    if (deal === undefined) continue;
    rows.push({
      ...dealParts(deal),
      id: row.id,
      decision: outcomeOf(row.decision),
      decidedOn: row.decisionDate,
      recordedOn: null,
      by: { id: row.byId, name: row.byName ?? NOT_VISIBLE },
      amount: row.amount,
      currency: row.currency,
      conditions: conditionsOf(row.conditions),
      passReasonCode: null,
      note: null,
      votes: votesCounted(row.tally),
    });
  }

  const passes = await tx
    .select({
      id: h.id,
      opportunityId: h.opportunityId,
      command: h.command,
      reason: h.reason,
      passedOn: dayOnRecord(h.changedAt, zone),
      byId: h.changedBy,
      byName: passer.displayName,
    })
    .from(h)
    .leftJoin(passer, eq(passer.id, h.changedBy))
    .where(and(eq(h.toStage, 'Passed'), eq(h.command, 'pass')))
    .orderBy(desc(h.changedAt), desc(h.id));
  const seen = new Set<string>();
  for (const pass of passes) {
    const deal = deals.get(pass.opportunityId);
    if (deal === undefined) continue;
    // Newest first: the first pass of a deal that is passed now is the one its reason belongs to.
    const isNow = deal.stage === 'Passed' && deal.outcome === null && !seen.has(deal.id);
    seen.add(deal.id);
    rows.push({
      ...dealParts(deal),
      id: pass.id,
      decision: 'passed',
      decidedOn: pass.passedOn,
      recordedOn: null,
      by: { id: pass.byId, name: pass.byName ?? NOT_VISIBLE },
      amount: null,
      conditions: [],
      passReasonCode: isNow ? deal.passReasonCode : null,
      note: isNow ? deal.passNote : pass.reason,
      votes: null,
    });
  }

  for (const { deal } of answers) {
    if (deal.outcome === null) continue;
    const isTaken = deal.outcome === DEAL_TAKEN;
    rows.push({
      ...dealParts(deal),
      id: deal.id,
      decision: isTaken ? 'taken' : 'passed',
      decidedOn: deal.decidedOn,
      recordedOn: deal.decidedOn === null ? deal.stageEnteredOn : null,
      by: null,
      amount: isTaken ? deal.receivedAmount : null,
      conditions: [],
      passReasonCode: deal.passReasonCode,
      note: deal.passNote,
      votes: null,
    });
  }
  return rows;
}

/** The decisions a search finds, newest first and those without a day last. */
export async function loadDecisions(
  tx: Tx,
  answers: readonly AnsweredDeal[],
  query: DecisionQuery,
  zone: string,
): Promise<DecisionList> {
  const { limit, ...search } = query;
  return findDecisions(await allDecisions(tx, answers, zone), search, limit);
}

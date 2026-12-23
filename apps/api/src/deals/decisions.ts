import { eq } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import type { DecisionList, DecisionQuery, DecisionRow } from '@pb/contracts';
import { schema } from '@pb/db';
import type { Tx } from '@pb/db';
import { DEAL_TAKEN, findDecisions } from '@pb/workflows';
import { decodeCursor, encodeCursor } from '../common/cursor.js';
import { ProblemError } from '../common/problem.js';
import { outcomeOf, votesCounted } from '../pipeline/committee.js';
import { NOT_VISIBLE, conditionsOf } from '../pipeline/rows.js';
import type { LoadedOpportunity } from '../pipeline/rows.js';
import { loadPasses } from './answers.js';
import type { AnsweredDeal } from './answers.js';

/*
 * Every decision in one list (docs/04 M5, decision 0041 D33): what the committee decided on each
 * deal, every pass, and the answer of a deal brought in finished. A pass that was reopened stays:
 * it was a decision, and its words are the ones the stage history kept.
 */

const d = schema.icDecision;
const recorder = alias(schema.appUser, 'decision_recorder');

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

  const seen = new Set<string>();
  for (const pass of await loadPasses(tx, zone)) {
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
      by: pass.by,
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

/** A page goes on after a decision, by its id. */
const CURSOR = /^([0-9a-f-]{36})$/;

/** The decisions a search finds, newest first and those without a day last. */
export async function loadDecisions(
  tx: Tx,
  answers: readonly AnsweredDeal[],
  query: DecisionQuery,
  zone: string,
): Promise<DecisionList> {
  const { limit, cursor, ...search } = query;
  const after = cursor === undefined ? undefined : decodeCursor(cursor, CURSOR)[0];
  const found = findDecisions(await allDecisions(tx, answers, zone), search, { limit, after });
  if (found === null) throw new ProblemError(400, 'validation', 'Invalid cursor');
  const { last, ...list } = found;
  return { ...list, nextCursor: last === null ? null : encodeCursor([last.id]) };
}

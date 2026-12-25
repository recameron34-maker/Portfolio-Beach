import { and, desc, eq, gte, inArray, isNull, lte, or } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import type { Principal } from '@pb/adapters';
import { conflictEntity, conflictResult } from '@pb/contracts';
import type { ConflictCheckBody, ConflictMatch, DealConflicts } from '@pb/contracts';
import { schema } from '@pb/db';
import type { Tx } from '@pb/db';
import {
  attempt,
  conflictCheckMachine,
  conflictCommandOf,
  conflictStateOf,
  NEW_NAMES_REFUSAL,
  newNames,
} from '@pb/workflows';
import { ProblemError, workflowProblem } from '../common/problem.js';
import type { AuditWriter } from '../db/db.service.js';
import { FUND_COMMITMENT_DEAL_TYPE } from '../portfolio/commitment-position.js';
import { loadInvestmentRows } from '../portfolio/loaders.js';
import { loadConflictGate, lookedAt } from '../pipeline/conflict-check.js';
import { NOT_VISIBLE } from '../pipeline/rows.js';
import type { LoadedOpportunity } from '../pipeline/rows.js';
import { isFundDeal, loadSponsorNames, sameName, targetNames } from './names.js';
import type { NameIndex, Names } from './names.js';

/*
 * Is there a conflict? (docs/18 section 4.1, decision 0041 D33.) The names of a deal are compared
 * with what we hold, the other deals, what the funds hold and the register of restricted names, by
 * the record or by any name it goes by. The names are compared at every read and under the reader's
 * own access, so nobody learns of a walled record, and only an approver or the auditor that a name
 * is restricted. What it means is for a person to say: an approver who does not lead the deal.
 */

const check = schema.conflictCheck;
const match = schema.conflictMatch;
const restricted = schema.restrictedName;
const checker = alias(schema.appUser, 'conflict_checker');

/** Who reads the register of restricted names (migration 0108, pb.restricted_name_readable). */
const READS_RESTRICTED: readonly string[] = ['approver', 'auditor', 'service'];

type Matched = ConflictMatch['matched'];

/** The names of a deal the register is compared with, each with what it names. */
function namesOfDeal(
  deal: LoadedOpportunity,
  target: Names,
  sponsor: Names,
): { matched: Matched; names: Names }[] {
  return [
    { matched: isFundDeal(deal) ? 'fund' : 'company', names: target },
    { matched: 'sponsor', names: sponsor },
  ];
}

/** Every record whose name is the deal's, as far as the caller may read it. */
export async function loadConflictMatches(
  tx: Tx,
  deal: LoadedOpportunity,
  others: readonly LoadedOpportunity[],
  companies: NameIndex,
  funds: NameIndex,
  asOf: string,
): Promise<ConflictMatch[]> {
  const target = targetNames(deal, companies, funds);
  const isFund = isFundDeal(deal);
  const matched: Matched = isFund ? 'fund' : 'company';
  const recordId = isFund ? deal.sponsorFundId : deal.portfolioCompanyId;
  const same = (isFund ? funds : companies).same(target);
  const by = (id: string | null): ConflictMatch['by'] =>
    id === recordId ? 'record' : (same.get(id ?? '') ?? 'name');
  if (recordId !== null) same.set(recordId, 'name');
  const ids = [...same.keys()];
  const found: ConflictMatch[] = [];

  if (ids.length > 0) {
    const inv = schema.investment;
    const positions = await loadInvestmentRows(tx, {
      where: isFund
        ? and(inArray(inv.sponsorFundId, ids), eq(inv.dealType, FUND_COMMITMENT_DEAL_TYPE))
        : inArray(inv.portfolioCompanyId, ids),
    });
    for (const p of positions)
      found.push({
        entity: 'investment',
        entityId: p.id,
        name: isFund ? (p.sponsorFundName ?? p.companyName) : p.companyName,
        where: p.vehicleName,
        on: p.exitDate !== null && p.exitDate <= asOf ? p.exitDate : null,
        matched,
        by: by(isFund ? p.sponsorFundId : p.companyId),
        recordId: p.id,
      });
  }

  for (const other of others) {
    if (other.id === deal.id || isFundDeal(other) !== isFund) continue;
    const otherId = isFund ? other.sponsorFundId : other.portfolioCompanyId;
    const how =
      recordId !== null && otherId === recordId
        ? 'record'
        : sameName(target, targetNames(other, companies, funds));
    if (how === null) continue;
    found.push({
      entity: 'opportunity',
      entityId: other.id,
      name: other.name,
      where: other.sponsorName ?? NOT_VISIBLE,
      on: other.receivedDate,
      matched,
      by: how,
      recordId: other.id,
    });
  }

  if (!isFund && ids.length > 0) {
    const h = schema.fundHolding;
    const holdings = await tx
      .select({
        id: h.id,
        companyId: h.portfolioCompanyId,
        companyName: schema.portfolioCompany.name,
        fundName: schema.sponsorFund.name,
      })
      .from(h)
      .innerJoin(schema.portfolioCompany, eq(schema.portfolioCompany.id, h.portfolioCompanyId))
      .innerJoin(schema.sponsorFund, eq(schema.sponsorFund.id, h.sponsorFundId))
      // A fund of a sponsor the caller may not read is not named to them.
      .innerJoin(schema.sponsor, eq(schema.sponsor.id, schema.sponsorFund.sponsorId))
      .where(inArray(h.portfolioCompanyId, ids))
      .orderBy(schema.sponsorFund.name, h.id);
    for (const row of holdings)
      found.push({
        entity: 'fund_holding',
        entityId: row.id,
        name: row.companyName,
        where: row.fundName,
        on: null,
        matched,
        by: by(row.companyId),
        recordId: null,
      });
  }

  // The policy of the register returns no row to anybody else.
  const register = await tx
    .select({ id: restricted.id, name: restricted.name, reason: restricted.reason })
    .from(restricted)
    .where(
      and(
        or(isNull(restricted.startsOn), lte(restricted.startsOn, asOf)),
        or(isNull(restricted.endsOn), gte(restricted.endsOn, asOf)),
      ),
    )
    .orderBy(restricted.name, restricted.id);
  if (register.length > 0) {
    const sponsor = await loadSponsorNames(tx, deal.sponsorId);
    for (const row of register) {
      const names = { own: [row.name], others: [] };
      for (const { matched: what, names: own } of namesOfDeal(deal, target, sponsor)) {
        const how = sameName(own, names);
        if (how === null) continue;
        found.push({
          entity: 'restricted_name',
          entityId: row.id,
          name: row.name,
          where: row.reason,
          on: null,
          matched: what,
          by: how,
          recordId: null,
        });
        break;
      }
    }
  }
  return found;
}

/** What the names of a deal match today, and what was said of a conflict, newest first. */
export async function loadDealConflicts(
  tx: Tx,
  opportunityId: string,
  matches: ConflictMatch[],
  principal: Principal,
  isRequired: boolean,
): Promise<DealConflicts> {
  const rows = await tx
    .select({
      id: check.id,
      result: check.result,
      conditions: check.conditions,
      note: check.note,
      checkedById: check.checkedBy,
      checkedByName: checker.displayName,
      checkedAt: check.createdAt,
    })
    .from(check)
    .leftJoin(checker, eq(checker.id, check.checkedBy))
    .where(eq(check.opportunityId, opportunityId))
    .orderBy(desc(check.createdAt), desc(check.id));
  const held =
    rows.length === 0
      ? []
      : await tx
          .select({
            checkId: match.conflictCheckId,
            entity: match.entity,
            entityId: match.entityId,
          })
          .from(match)
          .where(
            inArray(
              match.conflictCheckId,
              rows.map((r) => r.id),
            ),
          )
          .orderBy(match.entity, match.entityId);
  return {
    isRequired,
    matches,
    readsRestrictedNames: principal.roles.some((role) => READS_RESTRICTED.includes(role)),
    checks: rows.map(({ checkedById, checkedByName, checkedAt, ...row }) => ({
      ...row,
      result: conflictResult.parse(row.result),
      checkedBy: { id: checkedById, name: checkedByName ?? NOT_VISIBLE },
      checkedAt: checkedAt.toISOString(),
      matches: held
        .filter((m) => m.checkId === row.id)
        .map(({ entity, entityId }) => ({ entity: conflictEntity.parse(entity), entityId })),
    })),
  };
}

/**
 * Records what an approver who does not lead the deal said of a conflict, with the records they
 * had before them. The words of the check are read by everybody who reads the deal, and so is what
 * it said in the audit event: that names no record, and does not say how many there were either,
 * because whoever sees fewer would know of one they may not see.
 */
export async function recordConflictCheck(
  tx: Tx,
  audit: AuditWriter,
  principal: Principal,
  deal: LoadedOpportunity,
  body: ConflictCheckBody,
  isRequired: boolean,
  loadMatches: () => Promise<ConflictMatch[]>,
): Promise<void> {
  const opportunityId = deal.id;
  const { result: before } = await loadConflictGate(tx, deal, isRequired);
  const words = body.conditions ?? body.note;
  const result = attempt(
    conflictCheckMachine,
    conflictStateOf(deal.stage, before),
    conflictCommandOf(body.result),
    {
      actorId: principal.userId,
      actorRoles: principal.roles,
      ...(words === undefined ? {} : { reason: words }),
      record: { leadId: deal.ownerId },
    },
  );
  if (!result.ok) throw workflowProblem(result);
  const matches = await loadMatches();
  if (newNames(matches, body.seen ?? matches).length > 0)
    throw new ProblemError(409, 'conflict', NEW_NAMES_REFUSAL);
  const id = (
    await tx
      .insert(check)
      .values({
        opportunityId,
        ...lookedAt(deal),
        result: body.result,
        conditions: body.conditions ?? null,
        note: body.note ?? null,
        checkedBy: principal.userId,
      })
      .returning()
  )[0]?.id;
  if (id === undefined) throw new ProblemError(500, 'internal', 'conflict check: not recorded');
  if (matches.length > 0)
    await tx
      .insert(match)
      .values(matches.map(({ entity, entityId }) => ({ conflictCheckId: id, entity, entityId })));
  await audit({
    action: 'conflict_check.record',
    entity: 'deal.conflict_check',
    entityId: id,
    details: { opportunityId, result: { before, after: body.result } },
  });
}

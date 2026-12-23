import { and, desc, eq, inArray } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import type { Principal } from '@pb/adapters';
import type { ClosingConfirmBody, ClosingMonth, ClosingMonthRow } from '@pb/contracts';
import { asSystemActor, schema } from '@pb/db';
import type { Tx } from '@pb/db';
import {
  CLOSING_NOT_IN_FORCE_REFUSAL,
  closesByClosing,
  closingsOfMonth,
  confirmationStands,
  vehiclesTakingPart,
} from '@pb/workflows';
import { CLOSING_NOT_FOUND, closingStateOf } from '../closing/summary.js';
import { ProblemError } from '../common/problem.js';
import { requireUuid } from '../common/validate.js';
import type { AuditWriter } from '../db/db.service.js';
import { NOT_VISIBLE, requireMoney } from '../pipeline/rows.js';

/*
 * The deals closed in a month, each for a person to confirm (docs/04 M8, decision 0041 D33). A look
 * at a closing says that its date and its amount are right as they stand; when either changes
 * later the look no longer stands and the closing is to confirm again.
 */

const c = schema.closing;
const seen = schema.closingConfirmation;
const viaDeal = alias(schema.sponsor, 'deal_sponsor');
const viaPosition = alias(schema.sponsor, 'position_sponsor');
const confirmer = alias(schema.appUser, 'month_confirmer');

/** Whether a closing counts: it is of no deal, or its deal closes by it (closesByClosing). */
const isInForce = (dealStage: string | null): boolean =>
  dealStage === null || closesByClosing(dealStage);

/** Every closing in force that the caller may see, with its last look. */
async function loadRows(tx: Tx): Promise<(ClosingMonthRow & { positionVehicle: string | null })[]> {
  const o = schema.opportunity;
  const inv = schema.investment;
  const rows = await tx
    .select({
      id: c.id,
      opportunityId: c.opportunityId,
      closeDate: c.closeDate,
      commitmentAmount: c.commitmentAmount,
      currency: c.currency,
      state: c.state,
      dealName: o.name,
      dealStage: o.stage,
      dealCompany: o.companyName,
      dealSponsorId: o.sponsorId,
      dealSponsor: viaDeal.name,
      positionCompany: schema.portfolioCompany.name,
      positionSponsorId: inv.sponsorId,
      positionSponsor: viaPosition.name,
      positionVehicle: schema.vehicle.name,
    })
    .from(c)
    .leftJoin(o, eq(o.id, c.opportunityId))
    .leftJoin(viaDeal, eq(viaDeal.id, o.sponsorId))
    .leftJoin(inv, eq(inv.id, c.investmentId))
    .leftJoin(schema.portfolioCompany, eq(schema.portfolioCompany.id, inv.portfolioCompanyId))
    .leftJoin(viaPosition, eq(viaPosition.id, inv.sponsorId))
    .leftJoin(schema.vehicle, eq(schema.vehicle.id, inv.vehicleId));
  const looks = await tx
    .select({
      closingId: seen.closingId,
      closedOn: seen.closedOn,
      commitmentAmount: seen.commitmentAmount,
      byId: seen.confirmedBy,
      byName: confirmer.displayName,
      at: seen.createdAt,
    })
    .from(seen)
    .leftJoin(confirmer, eq(confirmer.id, seen.confirmedBy))
    .orderBy(desc(seen.createdAt), desc(seen.id));
  const lastLook = new Map<string, (typeof looks)[number]>();
  for (const look of looks) if (!lastLook.has(look.closingId)) lastLook.set(look.closingId, look);
  return rows.flatMap((row) => {
    const look = lastLook.get(row.id);
    const companyName = row.dealCompany ?? row.positionCompany ?? NOT_VISIBLE;
    const sponsorId = row.dealSponsorId ?? row.positionSponsorId;
    if (!isInForce(row.dealStage) || sponsorId === null) return [];
    return [
      {
        closingId: row.id,
        opportunityId: row.opportunityId,
        dealName: row.dealName ?? companyName,
        companyName,
        sponsor: {
          id: sponsorId,
          name: row.dealSponsor ?? row.positionSponsor ?? NOT_VISIBLE,
        },
        closeDate: row.closeDate,
        commitmentAmount: row.commitmentAmount,
        currency: row.currency,
        state: closingStateOf(row.state),
        vehicles: [],
        positionVehicle: row.positionVehicle,
        confirmed:
          look === undefined
            ? null
            : {
                by: { id: look.byId, name: look.byName ?? NOT_VISIBLE },
                at: look.at.toISOString(),
                closedOn: look.closedOn,
                commitmentAmount: look.commitmentAmount,
                isCurrent: confirmationStands(row, look),
              },
      },
    ];
  });
}

/**
 * The vehicles that take part in each of these deals, read over all of their lines, since a line
 * may be a client's that the caller is not shown. Nothing but the names of vehicles is answered.
 */
async function loadVehicles(
  tx: Tx,
  opportunityIds: readonly string[],
): Promise<Map<string, string[]>> {
  if (opportunityIds.length === 0) return new Map();
  const a = schema.allocation;
  const lines = await asSystemActor(tx, (sys) =>
    sys
      .select({ of: a.opportunityId, vehicle: schema.vehicle.name, received: a.received })
      .from(a)
      .innerJoin(schema.vehicle, eq(schema.vehicle.id, a.vehicleId))
      .where(inArray(a.opportunityId, [...opportunityIds])),
  );
  return new Map(
    opportunityIds
      .map((id) => [id, lines.filter((line) => line.of === id)] as const)
      .filter(([, own]) => own.length > 0)
      .map(([id, own]) => [id, vehiclesTakingPart(own)]),
  );
}

/** The closings of one month, and which months have any: the one that asks for somebody first. */
export async function loadClosingMonth(
  tx: Tx,
  asked: string | undefined,
  today: string,
): Promise<ClosingMonth> {
  const { month, items, months } = closingsOfMonth(await loadRows(tx), asked, today);
  const vehicles = await loadVehicles(
    tx,
    items.flatMap((row) => row.opportunityId ?? []),
  );
  return {
    month,
    items: items.map(({ positionVehicle, ...row }) => ({
      ...row,
      vehicles:
        vehicles.get(row.opportunityId ?? '') ??
        (positionVehicle === null ? [] : [positionVehicle]),
    })),
    months,
  };
}

/**
 * Confirms one closing as the person has it before them. Operations confirm that the money and the
 * papers are in (docs/18 section 12); this comes after, and says that the month's list is right.
 * A date or an amount that moved since the page was read refuses it. Answers with its month.
 */
export async function confirmClosing(
  tx: Tx,
  audit: AuditWriter,
  principal: Principal,
  id: string,
  body: ClosingConfirmBody,
): Promise<string> {
  requireUuid(id, CLOSING_NOT_FOUND);
  requireMoney(body.commitmentAmount, 'commitmentAmount');
  const held = (
    await tx
      .select({
        closeDate: c.closeDate,
        commitmentAmount: c.commitmentAmount,
        state: c.state,
        dealStage: schema.opportunity.stage,
      })
      .from(c)
      .leftJoin(schema.opportunity, eq(schema.opportunity.id, c.opportunityId))
      .where(and(eq(c.id, id)))
  )[0];
  if (held === undefined) throw new ProblemError(404, 'not-found', CLOSING_NOT_FOUND);
  if (
    !confirmationStands(held, {
      closedOn: body.closeDate,
      commitmentAmount: body.commitmentAmount,
    })
  )
    throw new ProblemError(
      409,
      'conflict',
      'closing: its date or its amount changed since you opened the list; look at it again',
    );
  if (!isInForce(held.dealStage))
    throw new ProblemError(422, 'workflow-precondition', CLOSING_NOT_IN_FORCE_REFUSAL);
  if (closingStateOf(held.state) !== 'OpsConfirmed')
    throw new ProblemError(
      422,
      'workflow-precondition',
      'operations confirm the closing itself first (docs/18 section 12)',
    );
  const written = await tx
    .insert(seen)
    .values({
      closingId: id,
      closedOn: held.closeDate,
      commitmentAmount: held.commitmentAmount,
      confirmedBy: principal.userId,
    })
    .returning();
  await audit({
    action: 'closing.month_confirm',
    entity: 'deal.closing_confirmation',
    entityId: written[0]?.id ?? null,
    details: {
      closingId: id,
      closeDate: held.closeDate,
      commitmentAmount: held.commitmentAmount,
    },
  });
  return held.closeDate.slice(0, 7);
}

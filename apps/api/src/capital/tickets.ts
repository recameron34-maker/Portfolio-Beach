import { and, asc, desc, eq, inArray } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import type { Principal } from '@pb/adapters';
import { tradeTicketState } from '@pb/contracts';
import type { ReleaseBlocker, TradeTicketRow, TradeTicketState } from '@pb/contracts';
import { schema } from '@pb/db';
import type { Tx } from '@pb/db';
import { releaseOf as releaseFor } from '@pb/workflows';
import { ProblemError } from '../common/problem.js';
import { systemStep } from '../common/system-step.js';
import { keyOf, loadRegisters, readsRegister } from './register.js';
import type { CounterpartyKeys, RegisterView } from './register.js';

/*
 * Trade tickets (docs/04 M16, SEC-12.3): one per capital notice, prepared by one person and
 * approved by another against the counterparty's active Verified instruction. The release check
 * on every row is computed from the same record capitalNoticeMachine judges approveTicket on
 * (capital.service.ts), so what the ticket shows is what the command will say: the check itself
 * is the shared pure rule of @pb/workflows (controls-capital.ts releaseOf), which the preview
 * simulation reads too. Rows read under the caller's row-level security: a ticket follows its
 * notice, so a walled notice's ticket is simply absent (404 on the detail).
 */

const ticket = schema.tradeTicket;
const notice = schema.capitalNotice;
const wire = schema.wireInstruction;
const preparer = alias(schema.appUser, 'ticket_preparer');
const approver = alias(schema.appUser, 'ticket_approver');

/** The ticket list order: latest funding date first, then id (the cursor key). */
export const TICKET_ORDER: readonly SQL[] = [desc(ticket.fundingDate), asc(ticket.id)];

export interface TicketContext {
  /** The date the hold window is judged on: today for a command, the as-of date for a read. */
  asOf: string;
  holdDays: number;
  /**
   * Who is looking: the preparer sees same_person on their own ticket, and the proposer or the
   * verifier of a change inside the hold window sees verifier_within_hold. The counterparty's
   * register is read as a system step on their behalf: the release check and the hold are facts
   * of the ticket its readers (TICKET_ROLES) see, while the register's own rows, the version the
   * ticket was approved against included, go to the register's readers only (readsRegister).
   */
  principal: Principal;
}

export interface TicketRowOptions {
  orderBy?: readonly SQL[];
  limit?: number;
}

/**
 * Why a ticket cannot be released by the caller now (SEC-12.3), in the contract's order. Only a
 * Drafted ticket awaits release; an Approved one awaits funding and reports the same checks so a
 * change after approval shows at once; a Funded or Withdrawn one has nothing to release.
 */
export function releaseOf(
  row: { state: TradeTicketState; preparedBy: string },
  register: RegisterView,
  ctx: TicketContext,
): { allowed: boolean; blockers: ReleaseBlocker[] } {
  return releaseFor(row, register, {
    userId: ctx.principal.userId,
    asOf: ctx.asOf,
    holdDays: ctx.holdDays,
  });
}

/** Tickets as contract rows with their counterparty's register judged for release. */
export async function buildTicketRows(
  tx: Tx,
  ctx: TicketContext,
  where?: SQL,
  options: TicketRowOptions = {},
): Promise<TradeTicketRow[]> {
  const query = tx
    .select({
      id: ticket.id,
      capitalNoticeId: ticket.capitalNoticeId,
      amount: ticket.amount,
      currency: ticket.currency,
      fundingDate: ticket.fundingDate,
      preparedBy: ticket.preparedBy,
      preparerName: preparer.displayName,
      preparedAt: ticket.preparedAt,
      approvedBy: ticket.approvedBy,
      approverName: approver.displayName,
      approvedAt: ticket.approvedAt,
      state: ticket.state,
      rowVersion: ticket.rowVersion,
      wireId: wire.id,
      wireVersion: wire.version,
      wireState: wire.state,
      wireMasked: wire.bankDetailsMasked,
      noticeInvestmentId: notice.investmentId,
      investmentFundId: schema.investment.sponsorFundId,
      commitmentFundId: schema.commitment.sponsorFundId,
    })
    .from(ticket)
    .innerJoin(notice, eq(notice.id, ticket.capitalNoticeId))
    .innerJoin(preparer, eq(preparer.id, ticket.preparedBy))
    .leftJoin(approver, eq(approver.id, ticket.approvedBy))
    .leftJoin(wire, eq(wire.id, ticket.wireInstructionId))
    .leftJoin(schema.investment, eq(schema.investment.id, notice.investmentId))
    .leftJoin(schema.commitment, eq(schema.commitment.id, notice.commitmentId))
    .where(where)
    .orderBy(...(options.orderBy ?? TICKET_ORDER));
  const rows = await (options.limit === undefined ? query : query.limit(options.limit));
  if (rows.length === 0) return [];

  const keysOf = (r: (typeof rows)[number]): CounterpartyKeys => ({
    investmentId: r.noticeInvestmentId,
    sponsorFundId: r.investmentFundId ?? r.commitmentFundId,
  });
  const registers = await systemStep(tx, ctx.principal, () => loadRegisters(tx, rows.map(keysOf)));
  // The register's policy already hides the joined version from other roles; said here as well so
  // the rule does not rest on the join running under the reader's own roles.
  const showVersion = readsRegister(ctx.principal);
  return rows.map((r) => {
    const state = tradeTicketState.parse(r.state);
    const register = registers.get(keyOf(keysOf(r))) ?? { versions: [], active: null };
    return {
      id: r.id,
      capitalNoticeId: r.capitalNoticeId,
      amount: r.amount,
      currency: r.currency,
      fundingDate: r.fundingDate,
      preparedBy: { id: r.preparedBy, name: r.preparerName },
      preparedAt: r.preparedAt.toISOString(),
      approvedBy:
        r.approvedBy !== null && r.approverName !== null
          ? { id: r.approvedBy, name: r.approverName }
          : null,
      approvedAt: r.approvedAt === null ? null : r.approvedAt.toISOString(),
      wireInstruction:
        showVersion &&
        r.wireId !== null &&
        r.wireVersion !== null &&
        r.wireState !== null &&
        r.wireMasked !== null
          ? {
              id: r.wireId,
              version: r.wireVersion,
              state: r.wireState,
              bankDetailsMasked: r.wireMasked,
            }
          : null,
      state,
      release: releaseOf({ state, preparedBy: r.preparedBy }, register, ctx),
      rowVersion: r.rowVersion,
    };
  });
}

/* ---- The ticket a command writes ---- */

/** Another command got there first: the whole command stops, and nothing is written. */
export const conflict = (what: string): ProblemError =>
  new ProblemError(
    409,
    'conflict',
    `${what}: another command changed the record first; open it again`,
  );

/** The ticket as locked with its notice. */
export interface LockedTicket {
  id: string;
  state: TradeTicketState;
  amount: string;
  fundingDate: string;
  preparedBy: string;
  approvedBy: string | null;
  wireInstructionId: string | null;
  rowVersion: number;
}
const LOCKED = {
  id: ticket.id,
  state: ticket.state,
  amount: ticket.amount,
  fundingDate: ticket.fundingDate,
  preparedBy: ticket.preparedBy,
  approvedBy: ticket.approvedBy,
  wireInstructionId: ticket.wireInstructionId,
  rowVersion: ticket.rowVersion,
};

/** The tickets of some notices, locked for the transaction, by notice. */
export async function lockTickets(
  tx: Tx,
  noticeIds: readonly string[],
): Promise<Map<string, LockedTicket>> {
  if (noticeIds.length === 0) return new Map();
  const rows = await tx
    .select({ noticeId: ticket.capitalNoticeId, locked: LOCKED })
    .from(ticket)
    .where(inArray(ticket.capitalNoticeId, [...noticeIds]))
    .orderBy(asc(ticket.id))
    .for('update');
  return new Map(rows.map(({ noticeId, locked }) => [noticeId, locked]));
}
export const lockTicket = async (tx: Tx, noticeId: string): Promise<LockedTicket | null> =>
  (await lockTickets(tx, [noticeId])).get(noticeId) ?? null;

/** The one write of a ticket, on the row as it was locked; nothing written is a conflict. */
export async function writeTicket(
  tx: Tx,
  locked: LockedTicket,
  patch: Partial<typeof ticket.$inferInsert>,
): Promise<LockedTicket> {
  const [row] = await tx
    .update(ticket)
    .set(patch)
    .where(
      and(
        eq(ticket.id, locked.id),
        eq(ticket.state, locked.state),
        eq(ticket.rowVersion, locked.rowVersion),
      ),
    )
    .returning();
  if (row === undefined) throw conflict('trade_ticket');
  return {
    id: row.id,
    state: row.state,
    amount: row.amount,
    fundingDate: row.fundingDate,
    preparedBy: row.preparedBy,
    approvedBy: row.approvedBy,
    wireInstructionId: row.wireInstructionId,
    rowVersion: row.rowVersion,
  };
}

/** What an audit event records of a ticket: ids, the figure and the people, never bank details. */
export function ticketImage(locked: LockedTicket | null): Record<string, unknown> | null {
  if (locked === null) return null;
  const { rowVersion: _rowVersion, ...image } = locked;
  return image;
}

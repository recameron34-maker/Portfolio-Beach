import { Inject, Injectable } from '@nestjs/common';
import { and, asc, desc, eq, inArray } from 'drizzle-orm';
import type { AdapterSet, Principal } from '@pb/adapters';
import {
  STATISTIC_READERS,
  STATISTIC_REFUSALS,
  registeredStatistic,
  statisticUnit,
} from '@pb/contracts';
import type {
  ApprovedStatistic,
  StatisticCommandBody,
  StatisticPosition,
  StatisticProposalBody,
  StatisticRegister,
} from '@pb/contracts';
import { asSystemActor, schema } from '@pb/db';
import type { Tx } from '@pb/db';
import { approvedStatisticMachine, attempt, statisticCommandRecord } from '@pb/workflows';
import { isUniqueViolationOn } from '../common/pg-errors.js';
import { ProblemError, workflowProblem } from '../common/problem.js';
import { requireFreshRow } from '../common/row-version.js';
import { ADAPTERS } from '../common/tokens.js';
import { requireUuid } from '../common/validate.js';
import { DbService } from '../db/db.service.js';

const { approvedStatistic: register } = schema;
type Row = typeof register.$inferSelect;

const ENTITY = 'rpt.approved_statistic';
const READERS: readonly string[] = STATISTIC_READERS;

const notFound = (): ProblemError =>
  new ProblemError(404, 'not-found', STATISTIC_REFUSALS.notFound);

/** The names of the people who proposed, approved and withdrew the statistics, read once. */
async function namesOf(tx: Tx, rows: readonly Row[]): Promise<Map<string, string>> {
  const ids = [
    ...new Set(
      rows
        .flatMap((r) => [r.proposedBy, r.approverId, r.withdrawnBy])
        .filter((id): id is string => id !== null),
    ),
  ];
  if (ids.length === 0) return new Map();
  const people = await tx
    .select({ id: schema.appUser.id, name: schema.appUser.displayName })
    .from(schema.appUser)
    .where(inArray(schema.appUser.id, ids));
  return new Map(people.map((p) => [p.id, p.name]));
}

const personOf = (id: string | null, names: Map<string, string>) =>
  id === null ? null : { id, name: names.get(id) ?? '' };

function statisticOf(row: Row, names: Map<string, string>): ApprovedStatistic {
  return {
    id: row.id,
    name: row.name,
    queryCode: row.queryCode,
    value: row.value,
    unit: statisticUnit.parse(row.unit),
    asOf: row.asOf,
    expiresAt: row.expiresAt,
    state: row.state,
    proposedBy: { id: row.proposedBy, name: names.get(row.proposedBy) ?? '' },
    proposedAt: row.proposedAt.toISOString(),
    approvedBy: personOf(row.approverId, names),
    approvedAt: row.approvedAt?.toISOString() ?? null,
    withdrawnBy: personOf(row.withdrawnBy, names),
    withdrawnAt: row.withdrawnAt?.toISOString() ?? null,
    withdrawReason: row.withdrawReason,
    rowVersion: row.rowVersion,
  };
}

/**
 * The positions the register's rules read, each with whether a wall covers it. The system reads
 * them, so every proposer counts the same positions whatever walls they are on; a rule counts
 * only the positions on no wall, so a value shows nothing of a walled one (SEC-5.3).
 */
const statisticPositions = (tx: Tx): Promise<StatisticPosition[]> =>
  asSystemActor(tx, async (system) => {
    const walls = await system
      .select({ id: schema.walledRecord.entityId })
      .from(schema.walledRecord)
      .where(eq(schema.walledRecord.entity, 'investment'));
    const walled = new Set(walls.map((w) => w.id));
    const positions = await system
      .select({
        id: schema.investment.id,
        dealType: schema.investment.dealType,
        entryDate: schema.investment.entryDate,
      })
      .from(schema.investment);
    return positions.map((p) => ({
      dealType: p.dealType,
      entryDate: p.entryDate,
      walled: walled.has(p.id),
    }));
  });

/**
 * The approved statistics register (docs/18 section 21, decision 0031 D26). Investor relations,
 * approvers, operations and the auditor read it, and anyone else gets 404; row-level security
 * decides again what each caller reads and who writes, and the transition table decides each
 * move. The database guards the figures, the two people and one live statistic per name and
 * date again (migration 0037). Audit events name the statistic and its date, never a reason.
 */
@Injectable()
export class StatisticsService {
  constructor(
    private readonly db: DbService,
    @Inject(ADAPTERS) private readonly adapters: AdapterSet,
  ) {}

  /** Every statistic, the newest as-of date first, read on the clock's day. */
  async list(principal: Principal, requestId: string): Promise<StatisticRegister> {
    if (!principal.roles.some((role) => READERS.includes(role))) throw notFound();
    return this.db.run(principal, requestId, async (tx) => {
      const rows = await tx
        .select()
        .from(register)
        .orderBy(desc(register.asOf), asc(register.name), desc(register.proposedAt));
      const names = await namesOf(tx, rows);
      return {
        asOf: this.adapters.clock.today(),
        statistics: rows.map((row) => statisticOf(row, names)),
      };
    });
  }

  /**
   * A statistic of the register in the proposer's own name, its value the register's rule at its
   * as-of date over the positions as they stand, computed now: nobody types it.
   */
  async propose(
    principal: Principal,
    requestId: string,
    body: StatisticProposalBody,
  ): Promise<ApprovedStatistic> {
    const step = attempt(approvedStatisticMachine, 'NotProposed', 'propose', {
      actorId: principal.userId,
      actorRoles: principal.roles,
      record: {
        ...statisticCommandRecord(
          { proposedBy: principal.userId, asOf: body.asOf, expiresAt: body.expiresAt },
          this.adapters.clock.today(),
        ),
      },
    });
    if (!step.ok) throw workflowProblem(step);
    const entry = registeredStatistic(body.name);
    if (entry === null) throw new Error(`the contract admitted ${body.name}, outside the register`);
    try {
      return await this.db.run(principal, requestId, async (tx, audit) => {
        const value = entry.valueAt(await statisticPositions(tx), body.asOf);
        const row = (
          await tx
            .insert(register)
            .values({
              name: entry.name,
              queryCode: entry.queryCode,
              value,
              unit: entry.unit,
              asOf: body.asOf,
              expiresAt: body.expiresAt,
              proposedBy: principal.userId,
              proposedAt: new Date(this.adapters.clock.now()),
            })
            .returning()
        )[0];
        if (row === undefined) throw new Error('the insert of a statistic returned no row');
        await audit({
          action: 'statistic.propose',
          entity: ENTITY,
          entityId: row.id,
          details: { name: row.name, asOf: row.asOf },
        });
        return statisticOf(row, await namesOf(tx, [row]));
      });
    } catch (error) {
      if (isUniqueViolationOn(error, 'approved_statistic_live'))
        throw new ProblemError(409, 'conflict', STATISTIC_REFUSALS.live(body.name, body.asOf));
      throw error;
    }
  }

  /**
   * approve and withdraw, through approvedStatisticMachine on the clock's day. An approval names
   * the caller, never the proposer, while the expiry has not passed; a withdrawal names the
   * caller and keeps the reason on the row.
   */
  async command(
    principal: Principal,
    requestId: string,
    id: string,
    body: StatisticCommandBody,
    ifMatch: readonly number[] | undefined,
  ): Promise<ApprovedStatistic> {
    requireUuid(id, STATISTIC_REFUSALS.notFound);
    return this.db.run(principal, requestId, async (tx, audit) => {
      const target = (await tx.select().from(register).where(eq(register.id, id)))[0];
      if (target === undefined) throw notFound();
      requireFreshRow(ifMatch, target.rowVersion, 'statistic');
      const result = attempt(approvedStatisticMachine, target.state, body.command, {
        actorId: principal.userId,
        actorRoles: principal.roles,
        record: { ...statisticCommandRecord(target, this.adapters.clock.today()) },
        ...(body.command === 'withdraw' ? { reason: body.reason } : {}),
      });
      if (!result.ok) throw workflowProblem(result);
      const after = result.to;
      if (after === 'NotProposed') throw new Error('no command moves a statistic to NotProposed');
      const at = new Date(this.adapters.clock.now());
      const written = (
        await tx
          .update(register)
          .set(
            body.command === 'approve'
              ? { state: after, approverId: principal.userId, approvedAt: at }
              : {
                  state: after,
                  withdrawnBy: principal.userId,
                  withdrawnAt: at,
                  withdrawReason: body.reason,
                },
          )
          .where(
            and(
              eq(register.id, id),
              eq(register.state, target.state),
              eq(register.rowVersion, target.rowVersion),
            ),
          )
          .returning()
      )[0];
      if (written === undefined)
        throw new ProblemError(409, 'workflow-transition', STATISTIC_REFUSALS.raced);
      await audit({
        action: `statistic.${body.command}`,
        entity: ENTITY,
        entityId: id,
        details: { name: target.name, asOf: target.asOf, state: { before: target.state, after } },
      });
      return statisticOf(written, await namesOf(tx, [written]));
    });
  }
}

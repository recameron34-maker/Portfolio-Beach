import { Inject, Injectable } from '@nestjs/common';
import { desc, eq, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import type { AdapterSet, Principal } from '@pb/adapters';
import { DOUBLES_SHOWN, doubleKind, doubleWhat, takeBackState } from '@pb/contracts';
import type {
  DoubleCommandBody,
  DoubleItem,
  DoubleKind,
  DoublePair,
  DoubleRequest,
  Doubles,
} from '@pb/contracts';
import { schema } from '@pb/db';
import type { Tx } from '@pb/db';
import { attempt, bookCorrectionMachine } from '@pb/workflows';
import type { BookCorrectionCommand } from '@pb/workflows';
import { lockBook } from '../book/lock.js';
import { companiesPastWalls } from '../book/record.js';
import { correctionStep } from '../common/correction-step.js';
import { isUniqueViolation } from '../common/pg-errors.js';
import { ProblemError, workflowProblem } from '../common/problem.js';
import { ADAPTERS } from '../common/tokens.js';
import { requireUuid } from '../common/validate.js';
import { DbService } from '../db/db.service.js';
import type { AuditWriter } from '../db/db.service.js';
import { changedMeanwhile } from '../take-back/write.js';
import { standsNowFor } from './closed.js';
import { likelyDoubles } from './likely.js';
import { planPart } from './part.js';
import type { PartPlan } from './part.js';
import { planJoin } from './plan.js';
import type { JoinPlan } from './plan.js';
import { sidesOf } from './read.js';
import type { Side } from './read.js';
import { RECORD_TABLE } from './tables.js';
import { namedPairs } from './told.js';
import { viewOfJoin, viewOfPart } from './view.js';
import type { Shown } from './view.js';
import { carryOutJoin, carryOutPart } from './write.js';

/*
 * Two records that are one (decision 0041 D39, docs/18 section 28). As when a file is taken back,
 * what joining them would do is worked out anew each time it is shown, asked for and approved, and
 * one short sum of it goes along: a second person approves what the first one asked for and what
 * the book still says, or nothing. A pair is one pair whichever of the two is named first: while a
 * request waits, or once they are joined, it is shown the way it was asked.
 */

type Correction = typeof schema.bookCorrection.$inferSelect;

/** What was asked about a pair, with what whoever asked was shown. */
interface Asked {
  of: Correction;
  request: DoubleRequest;
}

/** A pair as it stands, with the zone the days of its page are counted in. */
type Look = { kind: DoubleKind; asked: readonly Asked[]; open: Asked | null; zone: string } & (
  { what: 'join'; plan: JoinPlan } | { what: 'part'; plan: PartPlan }
);

const c = schema.bookCorrection;
const asker = alias(schema.appUser, 'asker');
const decider = alias(schema.appUser, 'decider');

const NOT_FOUND = 'Record not found';
const THEY_ARE_TWO = 'They are two.';

const missing = (path: 'reason' | 'digest' | 'takes', message: string): ProblemError =>
  new ProblemError(400, 'validation', 'Invalid command', [{ path, message }]);
const refused = (message: string): ProblemError =>
  new ProblemError(422, 'workflow-precondition', message);

@Injectable()
export class DoublesService {
  constructor(
    private readonly db: DbService,
    @Inject(ADAPTERS) private readonly adapters: AdapterSet,
  ) {}

  /** Two records side by side, with what joining them would do, or undoing it. */
  async show(
    principal: Principal,
    requestId: string,
    kind: string,
    ids: readonly [string, string],
  ): Promise<DoublePair> {
    const of = kindOf(kind, ids);
    return this.db.run(principal, requestId, async (tx) =>
      answer(tx, await look(tx, principal, of, ids, this.adapters.clock.zone)),
    );
  }

  async command(
    principal: Principal,
    requestId: string,
    kind: string,
    ids: readonly [string, string],
    body: DoubleCommandBody,
  ): Promise<DoublePair> {
    const of = kindOf(kind, ids);
    try {
      return await this.db.run(principal, requestId, async (tx, audit) => {
        await lockBook(tx);
        const { clock } = this.adapters;
        const now = await look(tx, principal, of, ids, clock.zone);
        const at = new Date(clock.now());
        const { command } = body;
        if (command === 'ask') await ask(tx, audit, principal, now, body, at);
        else if (command === 'apart') await apart(tx, audit, principal, now, body, at);
        else await decide(tx, audit, principal, now, { ...body, command }, at);
        return answer(tx, await look(tx, principal, of, ids, clock.zone));
      });
    } catch (error) {
      // A name or a place was taken by something that came in at the same moment.
      if (isUniqueViolation(error)) throw changedMeanwhile();
      throw error;
    }
  }

  /** What is likely one, what waits for a decision and what was joined. */
  async list(principal: Principal, requestId: string): Promise<Doubles> {
    return this.db.run(principal, requestId, async (tx) => {
      const likely = await likelyDoubles(tx);
      return {
        likely: likely.slice(0, DOUBLES_SHOWN),
        likelyInAll: likely.length,
        waiting: (await pairsAsked(tx, principal.userId)).map(({ item, request }) => {
          const { what, reason, askedBy, isOwn, askedAt } = request;
          return { ...item, what, reason, askedBy, isOwn, askedAt };
        }),
        ...(await joinedBefore(tx, principal.userId)),
      };
    });
  }
}

function kindOf(kind: string, [a, b]: readonly [string, string]): DoubleKind {
  const known = doubleKind.safeParse(kind);
  if (!known.success || a === b) throw new ProblemError(404, 'not-found', NOT_FOUND);
  requireUuid(a, NOT_FOUND);
  requireUuid(b, NOT_FOUND);
  return known.data;
}

/** Everything that was asked about corrections of two records, the newest first, as the person may read it. */
async function askedAbout(tx: Tx, readerId: string, where: ReturnType<typeof sql>) {
  const found = await tx
    .select({ of: c, askedBy: asker.displayName, decidedBy: decider.displayName })
    .from(c)
    .leftJoin(asker, eq(asker.id, c.askedBy))
    .leftJoin(decider, eq(decider.id, c.decidedBy))
    .where(sql`${c.kind} <> 'take_back' and ${where}`)
    .orderBy(desc(c.askedAt), desc(c.createdAt));
  return found.map(({ of, askedBy, decidedBy }): Asked => ({
    of,
    request: {
      id: of.id,
      what: doubleWhat.parse(of.kind),
      state: takeBackState.parse(of.state),
      reason: of.reason,
      stays: of.staysId ?? '',
      takes: of.takes,
      apart: of.apart,
      askedBy,
      isOwn: of.askedBy === readerId,
      askedAt: of.askedAt.toISOString(),
      decidedBy,
      decidedAt: of.decidedAt?.toISOString() ?? null,
      decisionReason: of.decisionReason,
    },
  }));
}

/** The join of these that was done and not undone. */
function inForce(asked: readonly Asked[]): Correction | null {
  const undone = new Set(
    asked.flatMap(({ of }) => (of.kind === 'part' && of.state === 'Done' ? [of.undoes] : [])),
  );
  return (
    asked.find(({ of }) => of.kind === 'join' && of.state === 'Done' && !undone.has(of.id))?.of ??
    null
  );
}

/** The records of a pair as the person reads them: of one they may not see they learn nothing. */
async function sidesFor(
  tx: Tx,
  kind: DoubleKind,
  ids: readonly string[],
): Promise<ReadonlyMap<string, Side>> {
  const sides = await sidesOf(tx, kind, ids);
  const hidden = kind === 'company' ? await companiesPastWalls(tx) : new Set<string>();
  if (ids.some((id) => !sides.has(id) || hidden.has(id)))
    throw new ProblemError(404, 'not-found', NOT_FOUND);
  return sides;
}

async function look(
  tx: Tx,
  principal: Principal,
  kind: DoubleKind,
  [a, b]: readonly [string, string],
  zone: string,
): Promise<Look> {
  const asked = await askedAbout(
    tx,
    principal.userId,
    sql`${c.recordKind} = ${kind} and least(${c.staysId}, ${c.leavesId}) = least(${a}::uuid, ${b}::uuid)
      and greatest(${c.staysId}, ${c.leavesId}) = greatest(${a}::uuid, ${b}::uuid)`,
  );
  const open = asked.find(({ of }) => of.state === 'Asked') ?? null;
  const join = inForce(asked);
  if (join !== null) {
    const { id, staysId, leavesId, moved } = join;
    if (staysId === null || leavesId === null) throw new Error('a join names two records');
    // One that was joined with a third one since is read by whoever reads that one.
    await sidesFor(tx, kind, [(await standsNowFor(tx, [staysId])).get(staysId) ?? staysId]);
    const plan = await correctionStep(tx, () =>
      planPart(tx, { id, kind, staysId, leavesId, moved }),
    );
    return { kind, asked, open, zone, what: 'part', plan };
  }
  const [staysId, leavesId] = [open?.of.staysId ?? a, open?.of.leavesId ?? b];
  const sides = await sidesFor(tx, kind, [staysId, leavesId]);
  const [stays, leaves] = [sides.get(staysId), sides.get(leavesId)];
  if (stays === undefined || leaves === undefined)
    throw new ProblemError(404, 'not-found', NOT_FOUND);
  const plan = await correctionStep(tx, () => planJoin(tx, kind, stays, leaves));
  return { kind, asked, open, zone, what: 'join', plan };
}

const shownOf = (tx: Tx, now: Look): Promise<Shown> =>
  now.what === 'part'
    ? viewOfPart(tx, now.plan, now.zone)
    : viewOfJoin(tx, now.plan, now.open?.of.takes ?? [], now.zone);

async function answer(tx: Tx, now: Look): Promise<DoublePair> {
  const { kind, asked, open, what, plan } = now;
  return {
    kind,
    ...(await shownOf(tx, now)),
    isJoined: what === 'part',
    open: open === null ? null : { ...open.request, changed: open.of.shown !== plan.digest },
    earlier: asked.flatMap(({ request }) => (request.state === 'Asked' ? [] : [request])),
  };
}

/** What every event about a pair names: the two records by their ids, and nothing of a person (SEC-9.3). */
const eventOf = ({ kind, plan }: Look) => ({
  entity: RECORD_TABLE[kind],
  entityId: plan.stays.id,
  details: { kind, staysId: plan.stays.id, leavesId: plan.leaves.id },
});

async function ask(
  tx: Tx,
  audit: AuditWriter,
  principal: Principal,
  now: Look,
  { reason, digest, takes = [] }: DoubleCommandBody,
  at: Date,
): Promise<void> {
  const { kind, open, what, plan } = now;
  if (reason === undefined)
    throw missing('reason', what === 'join' ? 'Say why they are one' : 'Say why it is undone');
  if (digest === undefined) throw missing('digest', 'Name what was shown');
  if (open !== null)
    throw new ProblemError(
      409,
      'conflict',
      'This was asked for already, and waits for a decision.',
    );
  const choices = new Set(
    now.what === 'join'
      ? now.plan.choices.flatMap(({ choice, what: is }) => (is === 'differs' ? [choice] : []))
      : [],
  );
  if (takes.some((choice) => !choices.has(choice)))
    throw missing('takes', 'Choose among the fields in which the two differ');
  if (digest !== plan.digest) throw changedMeanwhile();
  if (plan.stops.length > 0) throw refused((await shownOf(tx, now)).stops[0] ?? '');
  await tx.insert(c).values({
    kind: what,
    recordKind: kind,
    staysId: plan.stays.id,
    leavesId: plan.leaves.id,
    takes: [...new Set(takes)].sort(),
    undoes: now.what === 'part' ? now.plan.joinId : null,
    reason,
    shown: plan.digest,
    askedBy: principal.userId,
    askedAt: at,
  });
  await audit({ ...eventOf(now), action: `record.${what}_ask`, reason });
}

async function decide(
  tx: Tx,
  audit: AuditWriter,
  principal: Principal,
  now: Look,
  {
    command,
    digest,
    reason,
    isApart = false,
  }: DoubleCommandBody & { command: BookCorrectionCommand; isApart?: boolean },
  at: Date,
): Promise<void> {
  const { open, what, plan } = now;
  if (open === null)
    throw new ProblemError(409, 'conflict', 'Nothing waits for a decision here any more.');
  const { of } = open;
  const decided = attempt(bookCorrectionMachine, 'Asked', command, {
    actorId: principal.userId,
    actorRoles: principal.roles,
    ...(reason === undefined ? {} : { reason }),
    record: {
      askedBy: of.askedBy,
      askers: [of.askedBy],
      asAsked: of.shown === plan.digest,
      asShown: digest === plan.digest,
      nothingRestsOnIt: true,
    },
  });
  if (!decided.ok) throw workflowProblem(decided);
  if (command === 'approve' && plan.stops.length > 0)
    throw refused((await shownOf(tx, now)).stops[0] ?? '');
  await tx
    .update(c)
    .set({
      state: decided.to,
      decidedBy: principal.userId,
      decidedAt: at,
      decisionReason: reason ?? null,
      apart: isApart,
    })
    .where(eq(c.id, of.id));
  if (command !== 'approve') {
    await audit({
      ...eventOf(now),
      action: isApart ? 'record.apart' : `record.${what}_${command}`,
      reason: reason ?? of.reason,
    });
    return;
  }
  const request = { id: of.id, reason: of.reason, takes: of.takes };
  if (now.what === 'join') await carryOutJoin(tx, audit, request, now.plan);
  else await carryOutPart(tx, audit, request, now.plan);
}

/** They are two: said of a pair nobody asked about, or by whoever may let the request about it go. */
async function apart(
  tx: Tx,
  audit: AuditWriter,
  principal: Principal,
  now: Look,
  { reason = THEY_ARE_TWO }: DoubleCommandBody,
  at: Date,
): Promise<void> {
  const { kind, open, plan } = now;
  if (now.what === 'part')
    throw refused('These two were joined. Ask to undo that: then they are two again.');
  if (open !== null) {
    const command = open.request.isOwn ? 'withdraw' : 'refuse';
    await decide(tx, audit, principal, now, { command, reason, isApart: true }, at);
    return;
  }
  const [asked] = await tx
    .insert(c)
    .values({
      kind: 'join',
      recordKind: kind,
      staysId: plan.stays.id,
      leavesId: plan.leaves.id,
      reason,
      shown: plan.digest,
      askedBy: principal.userId,
      askedAt: at,
    })
    .returning();
  if (asked === undefined) throw new Error('a request was not kept');
  await tx
    .update(c)
    .set({ state: 'Withdrawn', decidedBy: principal.userId, decidedAt: at, apart: true })
    .where(eq(c.id, asked.id));
  await audit({ ...eventOf(now), action: 'record.apart', reason });
}

/** Requests with the two records of each by name, of the pairs whose records the person reads. */
async function withPairs(
  tx: Tx,
  asked: readonly Asked[],
): Promise<(Asked & { item: DoubleItem })[]> {
  if (asked.length === 0) return [];
  const itemOf = await namedPairs(
    tx,
    asked.map(({ of }) => of),
  );
  return asked.flatMap((one) => {
    const item = itemOf(one.of);
    return item === null ? [] : [{ ...one, item }];
  });
}

/** What was asked about two records and waits for a decision, the oldest first. */
export async function pairsAsked(
  tx: Tx,
  readerId: string,
): Promise<(Asked & { item: DoubleItem })[]> {
  return withPairs(tx, (await askedAbout(tx, readerId, sql`${c.state} = 'Asked'`)).reverse());
}

/** What was joined and not undone since, the newest first. */
async function joinedBefore(
  tx: Tx,
  readerId: string,
): Promise<Pick<Doubles, 'joined' | 'joinedInAll'>> {
  const done = await askedAbout(tx, readerId, sql`${c.state} = 'Done'`);
  const undone = new Set(done.map(({ of }) => of.undoes));
  const joins = done
    .filter(({ of }) => of.kind === 'join' && !undone.has(of.id))
    .sort((a, b) => (b.of.decidedAt?.getTime() ?? 0) - (a.of.decidedAt?.getTime() ?? 0));
  const joined = (await withPairs(tx, joins)).map(({ item, request }) => {
    const { decidedAt, decidedBy, askedAt } = request;
    return { ...item, at: decidedAt ?? askedAt, by: decidedBy };
  });
  return { joined: joined.slice(0, DOUBLES_SHOWN), joinedInAll: joined.length };
}

import { Inject, Injectable } from '@nestjs/common';
import { asc, desc, eq, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import type { AdapterSet, Principal } from '@pb/adapters';
import { takeBackResult, takeBackState } from '@pb/contracts';
import type {
  BookKind,
  BookOrigins,
  TakeBack,
  TakeBackCommandBody,
  TakeBackRequest,
  TakeBacksWaiting,
} from '@pb/contracts';
import { schema } from '@pb/db';
import type { Tx } from '@pb/db';
import { attempt, bookCorrectionMachine } from '@pb/workflows';
import type { BookCorrectionCommand } from '@pb/workflows';
import { refreshStatus } from '../book/commands.js';
import { lockBook } from '../book/lock.js';
import { loadLists } from '../book/record.js';
import { correctionStep } from '../common/correction-step.js';
import { isUniqueViolation } from '../common/pg-errors.js';
import { ProblemError, workflowProblem } from '../common/problem.js';
import { ADAPTERS } from '../common/tokens.js';
import { requireUuid } from '../common/validate.js';
import { DbService } from '../db/db.service.js';
import type { AuditWriter } from '../db/db.service.js';
import { NOT_FOUND, countsByFile, filesHeldBack } from '../intake/stage.js';
import { closedFor } from '../join/closed.js';
import { SuggestionDerivationService } from '../suggestions/derivation.service.js';
import { asArray, micros, named, writtenAt } from './catalog.js';
import { whatIsInTheWay } from './fits.js';
import { planOf } from './plan.js';
import type { Plan } from './plan.js';
import { TABLE_OF } from './tables.js';
import { isRestedOn, viewOf } from './view.js';
import { carryOut, changedMeanwhile, positionsTouched } from './write.js';

/*
 * Taking back what a file or a form wrote (decision 0041 D39, docs/18 section 28). It is worked out
 * anew each time it is shown, asked for and approved, and one short sum of it goes along: what a
 * second person approves is what the first one asked for and what the book still says, or nothing.
 */

/** A file of the book as the person reads it, and what became of its rows. */
interface FileFacts {
  id: string;
  fileName: string;
  source: 'book' | 'entry';
  isOut: boolean;
  /** It was taken back, and something of it stayed: what a row brought along has no row of its own. */
  isPart: boolean;
  read: number;
  waiting: number;
  inTheBook: number;
  hidden: number;
}

/** What taking the file back would do now; null with the reason when there is nothing to ask for. */
type Look = { file: FileFacts } & (
  { plan: Plan; stops: string | null } | { plan: null; stops: string }
);

const c = schema.bookCorrection;
const f = schema.intakeFile;
const asker = alias(schema.appUser, 'asker');
const decider = alias(schema.appUser, 'decider');

const NOTHING = { leaves: [], goesBack: [], goingBack: 0, stays: [], digest: '' };
const HIDDEN =
  'Some rows of this file are not shown to you. Someone who may see all of them can take it back.';
const NOT_ALL_KNOWN = 'Something this file wrote cannot be taken back here yet.';
const ALL_RESTED_ON =
  'Something rests on everything this file added. Take that back first, then this file.';
const REST_ONLY =
  'Something in the book rests on part of what this file added. Take that back first, or ask to take back the rest only.';

function whyNothing({ isOut, waiting }: FileFacts): string {
  if (isOut) return 'This file was taken back. Nothing of it is in the book.';
  return waiting > 0
    ? 'Nothing of this file is in the book yet. Turn its rows down instead.'
    : 'Nothing of this file is in the book.';
}

const missing = (path: 'reason' | 'digest', message: string): ProblemError =>
  new ProblemError(400, 'validation', 'Invalid command', [{ path, message }]);

@Injectable()
export class TakeBackService {
  constructor(
    private readonly db: DbService,
    @Inject(ADAPTERS) private readonly adapters: AdapterSet,
    private readonly suggestions: SuggestionDerivationService,
  ) {}

  /** What taking a file or a form back would do, and what was asked and decided about it. */
  async show(principal: Principal, requestId: string, fileId: string): Promise<TakeBack> {
    requireUuid(fileId, NOT_FOUND);
    return this.db.run(principal, requestId, async (tx) =>
      answer(
        tx,
        principal,
        await look(tx, fileId, this.adapters.clock.zone),
        this.adapters.clock.zone,
      ),
    );
  }

  async command(
    principal: Principal,
    requestId: string,
    fileId: string,
    body: TakeBackCommandBody,
  ): Promise<TakeBack> {
    requireUuid(fileId, NOT_FOUND);
    try {
      return await this.db.run(principal, requestId, async (tx, audit) => {
        await lockBook(tx);
        const { zone } = this.adapters.clock;
        const now = await look(tx, fileId, zone);
        const at = new Date(this.adapters.clock.now());
        if (body.command === 'ask') await this.ask(tx, audit, principal, now, body, at);
        else await this.decide(tx, audit, principal, now, { ...body, command: body.command }, at);
        const then = body.command === 'approve' ? await look(tx, fileId, zone) : now;
        return answer(tx, principal, then, zone);
      });
    } catch (error) {
      // The place of what goes back was taken by something no row of the file knows of.
      if (isUniqueViolation(error)) throw changedMeanwhile();
      throw error;
    }
  }

  private async ask(
    tx: Tx,
    audit: AuditWriter,
    principal: Principal,
    { file, plan, stops }: Look,
    { reason, digest, restOnly = false }: TakeBackCommandBody,
    at: Date,
  ): Promise<void> {
    if (reason === undefined) throw missing('reason', 'Say why the file is taken back');
    if (digest === undefined) throw missing('digest', 'Name what was shown');
    if ((await openOf(tx, file.id)) !== null)
      throw new ProblemError(
        409,
        'conflict',
        'Taking this file back was asked for already, and waits for a decision.',
      );
    if (plan === null || stops !== null)
      throw new ProblemError(422, 'workflow-precondition', stops ?? NOT_ALL_KNOWN);
    if (digest !== plan.digest) throw changedMeanwhile();
    if (isRestedOn(plan) && !restOnly)
      throw new ProblemError(422, 'workflow-precondition', REST_ONLY);
    await tx.insert(c).values({
      intakeFileId: file.id,
      restOnly,
      reason,
      shown: plan.digest,
      askedBy: principal.userId,
      askedAt: at,
    });
    await audit({
      action: 'intake.take_back_ask',
      entity: 'stg.intake_file',
      entityId: file.id,
      reason,
      details: { fileName: file.fileName, restOnly },
    });
  }

  private async decide(
    tx: Tx,
    audit: AuditWriter,
    principal: Principal,
    { file, plan, stops }: Look,
    body: TakeBackCommandBody & { command: BookCorrectionCommand },
    at: Date,
  ): Promise<void> {
    const { command, digest, reason } = body;
    const open = await openOf(tx, file.id);
    if (open === null)
      throw new ProblemError(409, 'conflict', 'Nothing waits for a decision here any more.');
    // Nobody decides about records they are not shown, and what it would do is not worked out for
    // them; whoever asked may still let it go.
    const isHidden = file.hidden > 0;
    const decided = attempt(bookCorrectionMachine, 'Asked', command, {
      actorId: principal.userId,
      actorRoles: principal.roles,
      ...(reason === undefined ? {} : { reason }),
      record: {
        askedBy: open.askedBy,
        askers: [open.askedBy],
        asAsked: isHidden || open.shown === plan?.digest,
        asShown: isHidden || digest === plan?.digest,
        nothingRestsOnIt: isHidden || (plan !== null && (open.restOnly || !isRestedOn(plan))),
      },
    });
    if (!decided.ok) throw workflowProblem(decided);
    if (isHidden && command !== 'withdraw')
      throw new ProblemError(422, 'workflow-precondition', HIDDEN);
    await tx
      .update(c)
      .set({
        state: decided.to,
        decidedBy: principal.userId,
        decidedAt: at,
        decisionReason: reason ?? null,
      })
      .where(eq(c.id, open.id));
    const event = { entity: 'stg.intake_file', entityId: file.id } as const;
    const said = { reason: reason ?? open.reason, details: { fileName: file.fileName } };
    if (command !== 'approve') {
      await audit({ ...event, ...said, action: `intake.take_back_${command}` });
      return;
    }
    if (plan === null || stops !== null)
      throw new ProblemError(422, 'workflow-precondition', stops ?? NOT_ALL_KNOWN);
    const correction = { id: open.id, fileId: file.id, reason: open.reason, plan };
    const { left, wentBack, stayed } = await carryOut(tx, audit, principal, correction, at);
    await refreshStatus(tx, principal, file.id);
    for (const position of positionsTouched(plan))
      await this.suggestions.refreshPosition(tx, audit, position);
    const all = (groups: typeof left): number => groups.reduce((n, { count }) => n + count, 0);
    await audit({
      ...event,
      action: 'intake.take_back',
      reason: open.reason,
      details: {
        fileName: file.fileName,
        askedBy: open.askedBy,
        left: all(left),
        wentBack,
        stayed: all(stayed),
      },
    });
  }

  /** What was asked to be taken back and waits for a decision, the oldest first. */
  async waiting(principal: Principal, requestId: string): Promise<TakeBacksWaiting> {
    const asked = await this.db.run(principal, requestId, (tx) =>
      takeBacksAsked(tx, principal.userId),
    );
    return {
      items: asked.map(({ askerId, askedAt, source, ...one }) => ({
        ...one,
        source: source === 'entry' ? ('entry' as const) : ('book' as const),
        isOwn: askerId === principal.userId,
        askedAt: askedAt.toISOString(),
      })),
    };
  }

  /** The files and forms a record came from or was changed by, as far as the person may open them. */
  async origins(
    principal: Principal,
    requestId: string,
    kind: BookKind,
    recordId: string,
  ): Promise<BookOrigins> {
    requireUuid(recordId, 'Record not found');
    const items = await this.db.run(principal, requestId, (tx) => originsOf(tx, kind, recordId));
    return { kind, recordId, items };
  }
}

/** A file or a form somebody asked to take back, with who did. */
export interface TakeBackAsked {
  fileId: string;
  source: string;
  fileName: string;
  reason: string;
  askedBy: string | null;
  askerId: string;
  askedAt: Date;
}

/**
 * What was asked to be taken back and waits for a decision, the oldest first: what the person asked
 * for, and every other file they read whole, because only then they can decide on it.
 */
export async function takeBacksAsked(tx: Tx, readerId: string): Promise<TakeBackAsked[]> {
  const asked = await tx
    .select({
      fileId: f.id,
      source: f.source,
      fileName: f.fileName,
      reason: c.reason,
      askedBy: asker.displayName,
      askerId: c.askedBy,
      askedAt: c.askedAt,
    })
    .from(c)
    .innerJoin(f, eq(f.id, c.intakeFileId))
    .leftJoin(asker, eq(asker.id, c.askedBy))
    .where(eq(c.state, 'Asked'))
    .orderBy(asc(c.askedAt), asc(c.id));
  const heldBack = await filesHeldBack(
    tx,
    asked.map(({ fileId }) => fileId),
  );
  return asked.filter(({ fileId, askerId }) => askerId === readerId || !heldBack.has(fileId));
}

/** The newest files that said something of one record; more than a page of them helps nobody. */
const ORIGINS = 20;

/**
 * A record comes from the row that is about it, or along with one: a holding brings its company and
 * its sponsor, and then it is the time it was written at that says which file did. What wrote a
 * record that was joined with this one since wrote this one too.
 */
async function originsOf(tx: Tx, kind: BookKind, recordId: string): Promise<BookOrigins['items']> {
  const table = TABLE_OF[kind];
  // Read as the person who asks: of a record they may not see, nothing is said.
  const record = await tx.execute(sql`
    select 1 from ${named(table)} t where t.id = ${recordId}::uuid and t.taken_out_by is null`);
  if (record.rows.length === 0) return [];
  const ids = asArray([recordId, ...((await closedFor(tx, [recordId])).get(recordId) ?? [])]);
  const broughtBy = await correctionStep(tx, async () => {
    const found = await tx.execute<{ id: string }>(sql`
      select distinct e.entity_id::text as id from audit.event e
       where e.entity = 'stg.intake_file' and e.entity_id is not null
         and e.action in ('intake.approve', 'intake.enter')
         and ${micros('e.at')} in (
           select ${micros(`t.${writtenAt(table)}`)} from ${named(table)} t where t.id = any(${ids}::uuid[]))`);
    return found.rows.map(({ id }) => id);
  });
  const found = await tx.execute<BookOrigins['items'][number]>(sql`
    with said as (
      select r.intake_file_id as id, r.payload ->> 'effect' = 'new' as added
        from stg.intake_row r
       where r.target_id = any(${ids}::uuid[]) and r.status = 'promoted' and r.taken_out_by is null
         and r.payload ->> 'effect' <> 'unchanged'
      union all
      select unnest(${asArray(broughtBy)}::uuid[]), true),
    files as (select id, bool_or(added) as added from said where id is not null group by id)
    select f.id::text as "fileId", f.source, f.file_name as "fileName",
        to_char(f.received_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as at,
        u.display_name as by, x.added,
        (select count(*)::int from stg.intake_row r
          where r.intake_file_id = f.id and r.status = 'promoted' and r.taken_out_by is null) as "rows"
      from files x
      join stg.intake_file f on f.id = x.id and f.source in ('book', 'entry')
      left join core.app_user u on u.id = f.received_by
     order by f.received_at desc, f.id
     limit ${ORIGINS}`);
  return found.rows;
}

async function factsOf(tx: Tx, fileId: string): Promise<FileFacts> {
  const found = await tx.execute<Omit<FileFacts, 'hidden'>>(sql`
    select f.id::text as id, f.file_name as "fileName", f.source, f.taken_out_by is not null as "isOut",
        exists (select 1 from core.book_correction c
                 where c.id = f.taken_out_by and c.result -> 'stayed' <> '[]'::jsonb) as "isPart",
        count(r.id)::int as read,
        count(r.id) filter (where r.status in ('validated', 'flagged'))::int as waiting,
        count(r.id) filter (where r.status = 'promoted' and r.taken_out_by is null)::int as "inTheBook"
      from stg.intake_file f left join stg.intake_row r on r.intake_file_id = f.id
     where f.id = ${fileId}::uuid and f.source in ('book', 'entry')
     group by f.id`);
  const [file] = found.rows;
  if (file === undefined) throw new ProblemError(404, 'not-found', NOT_FOUND);
  const counts = (await countsByFile(tx, [fileId])).get(fileId);
  const total = counts === undefined ? 0 : Object.values(counts).reduce((a, b) => a + b, 0);
  return { ...file, hidden: total - file.read };
}

async function look(tx: Tx, fileId: string, zone: string): Promise<Look> {
  const file = await factsOf(tx, fileId);
  if (file.hidden > 0) return { file, plan: null, stops: HIDDEN };
  if (file.inTheBook === 0 && !file.isPart) return { file, plan: null, stops: whyNothing(file) };
  const plan = await correctionStep(tx, () => planOf(tx, fileId));
  if (plan.written.elsewhere.length > 0) return { file, plan: null, stops: NOT_ALL_KNOWN };
  // One that found everything as it stood moves nothing, and is taken back all the same: until then
  // what it says holds on to the records of whichever file wrote them.
  const moves = plan.leaves.size + plan.returns.size + plan.restored.length;
  const stops =
    moves === 0 && isRestedOn(plan)
      ? ALL_RESTED_ON
      : await whatIsInTheWay(tx, plan, await loadLists(tx), zone);
  return { file, plan, stops };
}

/** The request about a file that waits for a decision. */
async function openOf(tx: Tx, fileId: string): Promise<typeof c.$inferSelect | null> {
  const found = await tx
    .select()
    .from(c)
    .where(sql`${c.intakeFileId} = ${fileId}::uuid and ${c.state} = 'Asked'`);
  return found[0] ?? null;
}

/** What was asked about a file, the newest first, each with what the person who asked was shown. */
async function requestsOf(
  tx: Tx,
  userId: string,
  fileId: string,
): Promise<{ shown: string; request: TakeBackRequest }[]> {
  const found = await tx
    .select({ of: c, askedBy: asker.displayName, decidedBy: decider.displayName })
    .from(c)
    .leftJoin(asker, eq(asker.id, c.askedBy))
    .leftJoin(decider, eq(decider.id, c.decidedBy))
    .where(eq(c.intakeFileId, fileId))
    .orderBy(desc(c.askedAt), desc(c.createdAt));
  return found.map(({ of, askedBy, decidedBy }) => ({
    shown: of.shown,
    request: {
      id: of.id,
      state: takeBackState.parse(of.state),
      reason: of.reason,
      restOnly: of.restOnly,
      askedBy,
      isOwn: of.askedBy === userId,
      askedAt: of.askedAt.toISOString(),
      decidedBy,
      decidedAt: of.decidedAt?.toISOString() ?? null,
      decisionReason: of.decisionReason,
      result: of.result === null ? null : takeBackResult.parse(of.result),
    },
  }));
}

async function answer(
  tx: Tx,
  { userId }: Principal,
  { file, plan, stops }: Look,
  zone: string,
): Promise<TakeBack> {
  // What was written about a file may be about the rows of it that are not shown (SEC-5.3): it is
  // told to those who read all of it, and to whoever wrote it.
  const requests = (await requestsOf(tx, userId, file.id)).filter(
    ({ request }) => file.hidden === 0 || request.isOwn,
  );
  const open = requests.find(({ request }) => request.state === 'Asked');
  return {
    fileId: file.id,
    fileName: file.fileName,
    source: file.source,
    ...(plan === null ? NOTHING : await viewOf(tx, plan, await loadLists(tx), zone)),
    stops,
    open: open === undefined ? null : { ...open.request, changed: open.shown !== plan?.digest },
    earlier: requests.flatMap(({ request }) => (request.state === 'Asked' ? [] : [request])),
  };
}

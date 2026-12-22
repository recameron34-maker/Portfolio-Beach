import { randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { and, asc, eq, inArray } from 'drizzle-orm';
import type { AdapterSet, Principal } from '@pb/adapters';
import { addDays } from '@pb/calc';
import type {
  ExpectedDocumentGenerateBody,
  ExpectedDocumentGenerateResult,
  ExpectedDocumentPage,
  ExpectedReminderBody,
  ExpectedReminderResult,
  LateDocuments,
  expectedDocumentListQuery,
} from '@pb/contracts';
import { asSystemActor, schema } from '@pb/db';
import type { Tx } from '@pb/db';
import {
  FUND_COMMITMENT_DEAL_TYPE,
  REMINDER_REFUSALS,
  lateByManager,
  rowsOfPosition,
} from '@pb/workflows';
import type { z } from 'zod';
import { inChunks } from '../common/batch.js';
import { decodeCursor, encodeCursor } from '../common/cursor.js';
import { ProblemError } from '../common/problem.js';
import { ADAPTERS, DEFINITIONS } from '../common/tokens.js';
import { DbService } from '../db/db.service.js';
import { loadExpected, loadFollowed, loadLate } from './expected.js';
import type { LoadedExpected } from './expected.js';

/*
 * The expected-document tracker (docs/04 M3, docs/18 section 6, decision 0041 D32): what each
 * quarter waits for, what of it has come, and whom to ask for the rest. A quarter is followed by
 * itself from the day after it ends, so nothing has to be started; the one thing a person opens is
 * a quarter from before the book was kept here, whose lines are then stored. What was asked of a
 * manager is recorded here and sent by the person, from their own mail.
 */

export type ExpectedListOptions = z.infer<typeof expectedDocumentListQuery>;

const x = schema.expectedDocument;
const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
/** "dueDate|id" of the last row of a page. */
const DUE_ID_CURSOR = new RegExp(`^(\\d{4}-\\d{2}-\\d{2})\\|(${UUID})$`);

@Injectable()
export class ExpectedDocumentsService {
  constructor(
    private readonly db: DbService,
    @Inject(ADAPTERS) private readonly adapters: AdapterSet,
    @Inject(DEFINITIONS) private readonly definitions: unknown,
  ) {}

  /**
   * The lines of the quarters followed, or of one of them, newest due date first and paged on
   * (dueDate, id), each as it stands on the day asked (the clock's today otherwise).
   */
  list(
    principal: Principal,
    requestId: string,
    opts: ExpectedListOptions,
  ): Promise<ExpectedDocumentPage> {
    const asOf = opts.asOf ?? this.adapters.clock.today();
    const after =
      opts.cursor === undefined ? null : decodeCursor(opts.cursor, DUE_ID_CURSOR, [1]).join('|');
    return this.db.run(principal, requestId, async (tx) => {
      const { quarters, from } = await loadFollowed(tx, asOf);
      const loaded = await loadExpected(tx, this.definitions, {
        asOf,
        quarters: quarters.filter((q) => opts.periodEnd === undefined || q === opts.periodEnd),
      });
      const all = loaded.map(({ row }) => row);
      const about =
        opts.investmentId === undefined
          ? all
          : rowsOfPosition(all, {
              investmentId: opts.investmentId,
              fundId: await this.fundOf(tx, opts.investmentId),
            });
      const rows = about.filter(
        (row) =>
          (opts.status === undefined || row.status === opts.status) &&
          (opts.sponsorFundId === undefined || row.sponsorFundId === opts.sponsorFundId) &&
          (opts.sponsorId === undefined || row.sponsorId === opts.sponsorId) &&
          (after === null || `${row.dueDate}|${row.id}` < after),
      );
      const items = rows.slice(0, opts.limit);
      const last = items.at(-1);
      return {
        items,
        nextCursor:
          rows.length > items.length && last !== undefined
            ? encodeCursor([last.dueDate, last.id])
            : null,
        followedFrom: from,
      };
    });
  }

  /** The fund of a fund commitment's position; null for any other, which waits for no fund's papers. */
  private async fundOf(tx: Tx, investmentId: string): Promise<string | null> {
    const i = schema.investment;
    const [position] = await tx
      .select({ sponsorFundId: i.sponsorFundId })
      .from(i)
      .where(and(eq(i.id, investmentId), eq(i.dealType, FUND_COMMITMENT_DEAL_TYPE)));
    return position?.sponsorFundId ?? null;
  }

  /** What is late or missing, by the manager to ask, the one with the longest wait first. */
  late(principal: Principal, requestId: string): Promise<LateDocuments> {
    const asOf = this.adapters.clock.today();
    return this.db.run(principal, requestId, async (tx) => {
      const late = lateByManager(
        (await loadLate(tx, this.definitions, asOf)).map(({ row }) => row),
      );
      const k = schema.contact;
      const contacts =
        late.length === 0
          ? []
          : await tx
              .select({
                id: k.id,
                sponsorId: k.sponsorId,
                fullName: k.fullName,
                title: k.title,
                email: k.email,
              })
              .from(k)
              .where(
                inArray(
                  k.sponsorId,
                  late.map(({ sponsorId }) => sponsorId),
                ),
              )
              .orderBy(asc(k.fullName), asc(k.id));
      return {
        asOf,
        managers: late.map((manager) => ({
          ...manager,
          contacts: contacts
            .filter(({ sponsorId }) => sponsorId === manager.sponsorId)
            .map(({ id, fullName, title, email }) => ({ id, fullName, title, email })),
        })),
      };
    });
  }

  /**
   * That a person asked a manager for papers. Only what is late now and that manager's is
   * recorded, as the caller sees it: a paper that came in the meantime needs no reminder, and a
   * line of another manager was not asked of this one.
   */
  remind(
    principal: Principal,
    requestId: string,
    body: ExpectedReminderBody,
  ): Promise<ExpectedReminderResult> {
    const today = this.adapters.clock.today();
    // A reader ahead of the clock's time zone is a day ahead of it.
    if (body.sentOn > addDays(today, 1))
      throw new ProblemError(400, 'validation', REMINDER_REFUSALS.notSentYet, [
        { path: 'sentOn', message: REMINDER_REFUSALS.dayAhead },
      ]);
    return this.db.run(principal, requestId, async (tx, audit) => {
      const asked = new Set(body.lines);
      const late = (await loadLate(tx, this.definitions, today)).filter(
        ({ row }) => asked.has(row.id) && row.sponsorId === body.sponsorId,
      );
      if (late.length < asked.size)
        throw new ProblemError(409, 'conflict', REMINDER_REFUSALS.notLate);
      if (body.contactId !== null) {
        const [contact] = await tx
          .select({ sponsorId: schema.contact.sponsorId })
          .from(schema.contact)
          .where(eq(schema.contact.id, body.contactId));
        if (contact?.sponsorId !== body.sponsorId)
          throw new ProblemError(400, 'validation', REMINDER_REFUSALS.noContact, [
            { path: 'contactId', message: REMINDER_REFUSALS.chooseContact },
          ]);
      }
      const sendingId = randomUUID();
      for (const chunk of inChunks(late))
        await tx.insert(schema.expectedReminder).values(
          chunk.map(({ row, source }) => ({
            sendingId,
            sponsorId: body.sponsorId,
            contactId: body.contactId,
            ...source,
            periodEnd: row.periodEnd,
            docType: row.docType,
            sentOn: body.sentOn,
            createdBy: principal.userId,
          })),
        );
      await audit({
        action: 'expected_documents.remind',
        entity: 'doc.expected_reminder',
        entityId: sendingId,
        details: { sponsorId: body.sponsorId, sentOn: body.sentOn, documents: late.length },
      });
      return { sendingId, sentOn: body.sentOn, recorded: late.length };
    });
  }

  /**
   * Follow a quarter that is not followed by itself (operations): its lines are stored, for every
   * position and commitment held on its last day, walled ones included, so it is done as the system
   * actor, with the clients the person sees (operations: all of them). What is stored says that the
   * quarter is asked for; how each line stands is worked out when it is read, like that of every
   * other quarter. Done again, or twice at once, it stores nothing more. Audited with the counts
   * only.
   */
  generate(
    principal: Principal,
    requestId: string,
    { periodEnd }: ExpectedDocumentGenerateBody,
  ): Promise<ExpectedDocumentGenerateResult> {
    const asOf = this.adapters.clock.today();
    return this.db.run(principal, requestId, async (tx, audit) => {
      const clients = await tx.select({ id: schema.client.id }).from(schema.client);
      const store = async (stx: Tx): Promise<{ created: number; existing: number }> => {
        const lines = await loadExpected(stx, this.definitions, { asOf, quarters: [periodEnd] });
        const { quarters } = await loadFollowed(stx, asOf);
        if (quarters.includes(periodEnd) && !(await this.isStored(stx, periodEnd)))
          return { created: 0, existing: lines.length };
        const created = await this.store(stx, lines);
        return { created, existing: lines.length - created };
      };
      const outcome = await asSystemActor(tx, store, { clientIds: clients.map(({ id }) => id) });
      await audit({
        action: 'expected_documents.generate',
        entity: 'doc.expected_document',
        details: { periodEnd, ...outcome },
      });
      return { periodEnd, ...outcome };
    });
  }

  private async isStored(stx: Tx, periodEnd: string): Promise<boolean> {
    const rows = await stx.select({ id: x.id }).from(x).where(eq(x.periodEnd, periodEnd)).limit(1);
    return rows.length > 0;
  }

  private async store(stx: Tx, lines: readonly LoadedExpected[]): Promise<number> {
    let created = 0;
    for (const chunk of inChunks(lines)) {
      const inserted = await stx
        .insert(x)
        .values(
          chunk.map(({ row, source }) => ({
            id: row.id,
            ...source,
            periodEnd: row.periodEnd,
            docType: row.docType,
            dueDate: row.dueDate,
          })),
        )
        .onConflictDoNothing()
        .returning();
      created += inserted.length;
    }
    return created;
  }
}

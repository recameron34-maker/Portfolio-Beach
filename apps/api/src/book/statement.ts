import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { schema } from '@pb/db';
import { inChunks, updateEach } from '../common/batch.js';
import { holderName } from './model.js';
import type { Facts, StatementWrite } from './model.js';
import { STATED_FIGURES } from './stated.js';
import { notWritten } from './work.js';
import type { ApprovedRow, Work } from './work.js';

/*
 * What others state about a position at a date, written to mon.position_statement (docs/03
 * section 3, decision 0041 D8). There is one approved statement for a position, a date and a
 * source. The rows of a file that speak of the same one add up to it; one that is there already is
 * superseded, never changed, and the new one carries what it said and nobody restated.
 */

interface Statement {
  id: string;
  /** Null once a form has emptied every figure of it: then there is nothing left to state. */
  figures: Facts | null;
  write: StatementWrite;
  /** Each figure with the first row that gives it, for the audit trail. */
  given: Map<ApprovedRow, Record<string, { before: string | null; after: string | null }>>;
}

const keyOf = (write: StatementWrite): string => `${write.holder.id}|${write.kind}|${write.asOf}`;

/** One statement for each position, date and source, from every approved row that speaks of it. */
function gather(work: Work): Statement[] {
  const all = new Map<string, Statement>();
  for (const row of work.approval.rows)
    for (const write of row.writes) {
      if (write.what !== 'statement') continue;
      const statement: Statement = all.get(keyOf(write)) ?? {
        id: randomUUID(),
        figures: { ...write.replaces?.figures },
        write,
        given: new Map(),
      };
      all.set(keyOf(write), statement);
      const before = write.replaces?.figures ?? {};
      const said = new Set([...statement.given.values()].flatMap((g) => Object.keys(g)));
      const mine: Record<string, { before: string | null; after: string | null }> = {};
      for (const [field, after] of Object.entries(write.figures)) {
        if (statement.figures !== null) statement.figures[field] = after;
        if ((before[field] ?? null) !== after && !said.has(field))
          mine[field] = { before: before[field] ?? null, after };
      }
      statement.given.set(row, mine);
      if (row.kind === 'statement') work.figures.set(row, statement.id);
    }
  for (const statement of all.values()) {
    const { figures } = statement;
    if (figures !== null && ![...STATED_FIGURES].some((field) => (figures[field] ?? null) !== null))
      statement.figures = null;
  }
  return [...all.values()];
}

/** Writes every statement of the approval, inside the system step. */
export async function writeStatements(work: Work): Promise<void> {
  const { tx, currency, principal, at, reason } = work.approval;
  const statements = gather(work);
  const superseded = statements.flatMap(({ write }) => write.replaces?.id ?? []);
  const changed = await updateEach(
    tx,
    (list) => sql`
      update mon.position_statement s
         set status = 'record_status.superseded'
        from jsonb_to_recordset(${list}) as x(id uuid)
       where s.id = x.id and s.status = 'record_status.approved'
      returning s.id`,
    superseded.map((id) => ({ id })),
  );
  if (changed !== superseded.length) throw notWritten('A statement');

  const kept = statements.flatMap((statement) =>
    statement.figures === null ? [] : [{ ...statement, figures: statement.figures }],
  );
  for (const batch of inChunks(kept))
    await tx.insert(schema.positionStatement).values(
      batch.map(({ id, write, figures, given }) => {
        const [first] = given.keys();
        return {
          ...figures,
          id,
          investmentId: write.holder.kind === 'investment' ? write.holder.id : null,
          commitmentId: write.holder.kind === 'commitment' ? write.holder.id : null,
          asOf: write.asOf,
          sourceKind: write.kind,
          currency,
          status: 'record_status.approved',
          approvedBy: principal.userId,
          approvedAt: at,
          approvalReason: reason,
          sourceLocator: first === undefined ? null : work.locator(first),
        };
      }),
    );
  for (const { id, figures, write, given } of statements)
    for (const [row, changes] of given)
      work.event(
        // What a form empties for good has no new statement: the event is on the one it ends.
        figures === null ? 'position_statement.supersede' : 'position_statement.create',
        'mon.position_statement',
        figures === null ? (write.replaces?.id ?? id) : id,
        row,
        {
          about: holderName(write.holder),
          asOf: write.asOf,
          sourceKind: write.kind,
          ...changes,
          ...(write.replaces === null ? {} : { supersedes: write.replaces.id }),
        },
      );
}

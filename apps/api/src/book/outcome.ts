import { and, asc, desc, eq, ne, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { takeBackResult } from '@pb/contracts';
import type { BookFile, BookRow } from '@pb/contracts';
import { schema } from '@pb/db';
import type { Tx } from '@pb/db';
import { filesHeldBack } from '../intake/stage.js';
import type { Text } from './model.js';
import type { StagedBookRow } from './staged.js';

/*
 * What became of a file after it was taken in (decision 0041 D39): what it wrote was taken back, a
 * newer reading of it took its place, a row of it was turned down. The file and its rows stay on
 * their page and say so, by whom and when. Also where the same file is under another name.
 */

type Decided = NonNullable<BookRow['decided']>;

export interface Outcome {
  file: Pick<BookFile, 'takenBack' | 'takeBackAsked' | 'setAside' | 'sameAs'>;
  /** The rows that were turned down, by their ids. */
  decided: ReadonlyMap<string, Decided>;
}

/** The same bytes are added again rarely; what is named here is enough to find them. */
const SAME_SHOWN = 10;

const f = schema.intakeFile;
const c = schema.bookCorrection;
const person = alias(schema.appUser, 'person');

async function takenBackOf(tx: Tx, fileId: string): Promise<BookFile['takenBack']> {
  const [last] = await tx
    .select({ at: c.decidedAt, by: person.displayName, reason: c.reason, result: c.result })
    .from(c)
    .leftJoin(person, eq(person.id, c.askedBy))
    .where(and(eq(c.intakeFileId, fileId), eq(c.state, 'Done')))
    .orderBy(desc(c.decidedAt), desc(c.updatedAt))
    .limit(1);
  if (last === undefined || last.at === null) return undefined;
  return {
    at: last.at.toISOString(),
    by: last.by,
    reason: (await filesHeldBack(tx, [fileId])).has(fileId) ? null : last.reason,
    isPart: takeBackResult.parse(last.result).stayed.length > 0,
  };
}

/** Whether taking it back was asked for and waits for somebody to decide. */
async function isAsked(tx: Tx, fileId: string): Promise<boolean> {
  const found = await tx
    .select({ id: c.id })
    .from(c)
    .where(and(eq(c.intakeFileId, fileId), eq(c.state, 'Asked')))
    .limit(1);
  return found.length > 0;
}

async function setAsideOf(tx: Tx, fileId: string): Promise<BookFile['setAside']> {
  const [found] = await tx
    .select({ at: f.setAsideAt, by: person.displayName, replacedBy: f.replacedByFileId })
    .from(f)
    .leftJoin(person, eq(person.id, f.setAsideBy))
    .where(eq(f.id, fileId));
  if (found === undefined || found.at === null) return undefined;
  return { at: found.at.toISOString(), by: found.by, replacedBy: found.replacedBy };
}

async function sameAs(tx: Tx, fileId: string, fileHash: string): Promise<BookFile['sameAs']> {
  const found = await tx
    .select({ id: f.id, fileName: f.fileName, receivedAt: f.receivedAt })
    .from(f)
    .where(
      and(eq(f.source, 'book'), ne(f.id, fileId), sql`${f.reading} ->> 'fileHash' = ${fileHash}`),
    )
    .orderBy(asc(f.receivedAt), asc(f.id))
    .limit(SAME_SHOWN);
  return found.length === 0
    ? undefined
    : found.map((one) => ({ ...one, receivedAt: one.receivedAt.toISOString() }));
}

async function turnedDown(tx: Tx, fileId: string): Promise<Map<string, Decided>> {
  const r = schema.intakeRow;
  const found = await tx
    .select({ id: r.id, at: r.decidedAt, by: person.displayName, reason: r.decision })
    .from(r)
    .leftJoin(person, eq(person.id, r.reviewerId))
    .where(and(eq(r.intakeFileId, fileId), eq(r.status, 'rejected')));
  return new Map(
    found.flatMap(({ id, at, by, reason }) =>
      at === null ? [] : [[id, { at: at.toISOString(), by, reason }] as const],
    ),
  );
}

export async function outcomeOf(
  tx: Tx,
  fileId: string,
  fileHash: Text,
  rows: readonly StagedBookRow[],
): Promise<Outcome> {
  const takenBack = await takenBackOf(tx, fileId);
  const setAside = await setAsideOf(tx, fileId);
  const same = fileHash === null ? undefined : await sameAs(tx, fileId, fileHash);
  return {
    file: {
      ...(takenBack === undefined ? {} : { takenBack }),
      ...((await isAsked(tx, fileId)) ? { takeBackAsked: true } : {}),
      ...(setAside === undefined ? {} : { setAside }),
      ...(same === undefined ? {} : { sameAs: same }),
    },
    decided: rows.some(({ status }) => status === 'rejected')
      ? await turnedDown(tx, fileId)
      : new Map(),
  };
}

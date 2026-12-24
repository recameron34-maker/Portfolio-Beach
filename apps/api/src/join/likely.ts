import { sql } from 'drizzle-orm';
import { doubleKind } from '@pb/contracts';
import type { DoubleItem, DoubleKind, DoubleRecord } from '@pb/contracts';
import { schema } from '@pb/db';
import type { Tx } from '@pb/db';
import { NameBook, areLikelyOne } from '../book/names.js';
import type { NameGuard } from '../book/names.js';
import { companiesPastWalls } from '../book/record.js';
import { named } from '../take-back/catalog.js';
import { isARecord, nameColumn } from './read.js';
import { NAMES_IN, RECORD_TABLE } from './tables.js';

/*
 * Which records on file are likely one (decision 0041 D39): by the rule names are compared by
 * (book/names.ts), without the legal form, spaces and punctuation, or with a slip of the hand. Of
 * funds and people only those with one sponsor are held against each other: "Fund IV" of two
 * sponsors is two funds. A pair that was said to be two, on the list of names that never match, or
 * joined and parted again, is not offered. It is read as the person who asks, and only named.
 */

interface OnFile extends DoubleRecord {
  sponsorId: string | null;
  otherNames: string[];
}

/** The records of a kind a person may read, the first on file first. */
async function recordsOf(tx: Tx, kind: DoubleKind): Promise<OnFile[]> {
  const kept = NAMES_IN[kind];
  const isOfASponsor = kind === 'fund' || kind === 'contact';
  const found = await tx.execute<Record<keyof OnFile, string> & { otherNames: string[] }>(sql`
    select t.id::text as id, t.${named(nameColumn(kind))} as name,
        ${isOfASponsor ? sql`t.sponsor_id::text` : sql`null`} as "sponsorId",
        ${isOfASponsor ? sql`(select s.name from core.sponsor s where s.id = t.sponsor_id)` : sql`null`} as sponsor,
        ${
          kept === null
            ? sql`'{}'::text[]`
            : sql`array(select a.alias from ${named(kept.table)} a where a.${named(kept.column)} = t.id order by a.alias)`
        } as "otherNames"
      from ${named(RECORD_TABLE[kind])} t where ${isARecord(kind)} order by t.created_at, t.id`);
  const hidden = kind === 'company' ? await companiesPastWalls(tx) : new Set<string>();
  return found.rows.filter(({ id }) => !hidden.has(id));
}

const pairOf = (a: string, b: string): string => (a < b ? `${a}|${b}` : `${b}|${a}`);

/** The pairs nobody is asked about again: they are two, they were parted, or it is asked already. */
async function settledPairs(tx: Tx): Promise<ReadonlySet<string>> {
  const found = await tx.execute<{ stays: string; leaves: string }>(sql`
    select c.stays_id::text as stays, c.leaves_id::text as leaves from core.book_correction c
     where c.kind <> 'take_back' and (c.apart or c.state = 'Asked' or (c.kind = 'part' and c.state = 'Done'))`);
  return new Set(found.rows.map(({ stays, leaves }) => pairOf(stays, leaves)));
}

/** The likely pairs among some records, each once, the one that was on file first as the one that stays. */
export function likelyAmong(
  records: readonly OnFile[],
  guards: readonly NameGuard[],
  isSettled: (a: string, b: string) => boolean,
): [OnFile, OnFile][] {
  const names = new NameBook<OnFile>(guards);
  const namesOf = (record: OnFile): string[] => [record.name, ...record.otherNames];
  return records.flatMap((record) => {
    const close = new Set<OnFile>();
    for (const name of namesOf(record)) {
      for (const known of names.exact(name)) close.add(known);
      for (const { record: known, guard } of names.near(name))
        if (guard === null && namesOf(known).some((other) => areLikelyOne(name, other)))
          close.add(known);
    }
    for (const name of namesOf(record)) names.add(record, name);
    return [...close].flatMap((known): [OnFile, OnFile][] =>
      isSettled(known.id, record.id) ? [] : [[known, record]],
    );
  });
}

const shown = ({ id, name, sponsor }: OnFile): DoubleRecord => ({ id, name, sponsor });

export async function likelyDoubles(tx: Tx): Promise<DoubleItem[]> {
  const g = schema.matchGuard;
  const guards = await tx.select({ nameA: g.nameA, nameB: g.nameB, reason: g.reason }).from(g);
  const settled = await settledPairs(tx);
  const out: DoubleItem[] = [];
  for (const kind of doubleKind.options) {
    const bySponsor = new Map<string | null, OnFile[]>();
    for (const record of await recordsOf(tx, kind)) {
      const known = bySponsor.get(record.sponsorId);
      if (known === undefined) bySponsor.set(record.sponsorId, [record]);
      else known.push(record);
    }
    for (const records of bySponsor.values())
      for (const [stays, leaves] of likelyAmong(records, guards, (a, b) =>
        settled.has(pairOf(a, b)),
      ))
        out.push({ kind, stays: shown(stays), leaves: shown(leaves) });
  }
  return out;
}

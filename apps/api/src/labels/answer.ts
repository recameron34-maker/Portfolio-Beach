import { inArray } from 'drizzle-orm';
import type { RememberedLabel } from '@pb/contracts';
import { schema } from '@pb/db';
import type { Tx } from '@pb/db';
import { z } from 'zod';
import type { KeptTrial } from './trial.js';
import { fieldOf, paperLabel } from './words.js';

/*
 * A label as it is answered (docs/18 section 29): its manager, its people and the papers it names,
 * each by the name whoever asks may read. A paper they may not open is counted and not named.
 */

type Row = typeof schema.rememberedLabel.$inferSelect;

const count = z.number().int().nonnegative();
/** What came of trying a label, as its row keeps it. */
export const keptTrial: z.ZodType<KeptTrial> = z.object({
  at: z.string(),
  ...{ tried: count, silent: count, right: count, same: count, unread: count, beyond: count },
  more: z.array(
    z.object({ documentId: z.uuid(), page: z.number().int().nullable(), field: z.string() }),
  ),
});

export async function answered(tx: Tx, rows: readonly Row[]): Promise<RememberedLabel[]> {
  if (rows.length === 0) return [];
  const { sponsor: s, appUser: u, document: d } = schema;
  const read = rows.map((row) => ({ row, trial: keptTrial.parse(row.trial) }));
  const named = async (
    ids: readonly (string | null)[],
    load: (ids: string[]) => Promise<{ id: string; name: string }[]>,
  ): Promise<ReadonlyMap<string, string>> => {
    const asked = [...new Set(ids.flatMap((id) => id ?? []))];
    return new Map(asked.length === 0 ? [] : (await load(asked)).map(({ id, name }) => [id, name]));
  };
  const managers = await named(
    rows.map(({ sponsorId }) => sponsorId),
    (ids) => tx.select({ id: s.id, name: s.name }).from(s).where(inArray(s.id, ids)),
  );
  const people = await named(
    rows.flatMap(({ proposedBy, decidedBy }) => [proposedBy, decidedBy]),
    (ids) => tx.select({ id: u.id, name: u.displayName }).from(u).where(inArray(u.id, ids)),
  );
  const papers = await named(
    read.flatMap(({ row, trial }) => [
      row.documentId,
      ...trial.more.map(({ documentId }) => documentId),
    ]),
    (ids) => tx.select({ id: d.id, name: d.title }).from(d).where(inArray(d.id, ids)),
  );
  const paperOf = (documentId: string | null, page: number | null): RememberedLabel['seenOn'] => {
    const title = papers.get(documentId ?? '');
    return documentId === null || title === undefined ? null : { documentId, title, page };
  };
  const personOf = (id: string): { id: string; name: string } => ({
    id,
    name: people.get(id) ?? '',
  });
  return read.map(({ row, trial: { more, ...counts } }) => {
    const shown = more.flatMap(({ documentId, page, field }) => {
      const paper = paperOf(documentId, page);
      return paper === null ? [] : [{ ...paper, field: fieldOf(row.paperKind, field) }];
    });
    return {
      id: row.id,
      manager: { id: row.sponsorId, name: managers.get(row.sponsorId) ?? '' },
      paperKind: row.paperKind,
      paper: paperLabel(row.paperKind),
      label: row.label,
      readsAs: row.readsAs,
      field: fieldOf(row.paperKind, row.field),
      seenOn: paperOf(row.documentId, row.page),
      state: row.state,
      trial: { ...counts, more: shown, moreHidden: more.length - shown.length },
      proposedBy: personOf(row.proposedBy),
      proposedAt: row.proposedAt.toISOString(),
      decidedBy: row.decidedBy === null ? null : personOf(row.decidedBy),
      decidedAt: row.decidedAt?.toISOString() ?? null,
      decisionReason: row.decisionReason,
      rowVersion: row.rowVersion,
    };
  });
}

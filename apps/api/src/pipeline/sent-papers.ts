import { desc, eq } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { asSystemActor, schema } from '@pb/db';
import type { Tx } from '@pb/db';
import { instantOf } from './rows.js';

/*
 * That a paper of a deal was sent (docs/04 M7, decision 0041 D33, migration 0108): its kind and
 * number, its hash, by whom and when. Everybody who can open the deal is told, so a vote and a
 * decision say on which paper they stand and no number is missing from the list. What a paper says
 * opens only for whoever may read everything it names, by the rule of the table: a wall may have
 * gone up around one of those records since.
 */

export interface SentPaper {
  id: string;
  kind: string;
  version: number;
  fileName: string;
  byteSize: number;
  sha256: string;
  sentById: string;
  sentByName: string | null;
  sentAt: Date;
  /** The same instant as the stage history gives its own, to be compared with it. */
  at: string;
}

/** Every paper sent on a deal the caller was shown, the last one first. */
export async function loadSentPapers(tx: Tx, opportunityId: string): Promise<SentPaper[]> {
  const p = schema.paper;
  const sender = alias(schema.appUser, 'paper_sender');
  return asSystemActor(tx, (sys) =>
    sys
      .select({
        id: p.id,
        kind: p.kind,
        version: p.version,
        fileName: p.fileName,
        byteSize: p.byteSize,
        sha256: p.sha256,
        sentById: p.sentBy,
        sentByName: sender.displayName,
        sentAt: p.createdAt,
        at: instantOf(p.createdAt),
      })
      .from(p)
      .leftJoin(sender, eq(sender.id, p.sentBy))
      .where(eq(p.opportunityId, opportunityId))
      .orderBy(desc(p.createdAt), desc(p.version)),
  );
}

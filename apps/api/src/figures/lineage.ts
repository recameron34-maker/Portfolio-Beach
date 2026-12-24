import { eq, inArray } from 'drizzle-orm';
import type { TraceLine } from '@pb/contracts';
import { schema } from '@pb/db';
import type { Tx } from '@pb/db';
import { VALUE_ORIGIN } from '../book/records-figures.js';
import { originsOf } from '../book/records.js';

/*
 * Where the records behind a figure came from, in the words the book has for it (book/records.ts):
 * the file with its sheet and row, the paper with its page, the form, or the notice that was
 * booked. Read as the person who asks: a file or a document they may not open is not named.
 */

type Payment = Extract<TraceLine, { kind: 'payment' }>;
export type Origin = Pick<Payment, 'source' | 'document' | 'row'>;
export interface Lineage {
  originOf: (id: string) => Origin;
  noticeOf: (id: string) => Payment['notice'];
}

const cf = schema.cashFlow;
const cn = schema.capitalNotice;
const ps = schema.positionStatement;
const val = schema.valuation;

export async function lineageOf(
  tx: Tx,
  records: {
    payments: readonly string[];
    statements: readonly string[];
    marks: readonly string[];
    /** The position the values are of and the commitment that names it: a row about either may state one. */
    givenWith: readonly string[];
  },
): Promise<Lineage> {
  const { payments, statements, marks, givenWith } = records;
  const paid =
    payments.length === 0
      ? []
      : await tx
          .select({
            id: cf.id,
            locator: cf.sourceLocator,
            documentId: cf.sourceDocumentId,
            page: cf.sourcePage,
            noticeId: cn.id,
            noticeType: cn.noticeType,
            dueDate: cn.dueDate,
            paper: cn.sourceDocumentId,
          })
          .from(cf)
          .leftJoin(cn, eq(cn.id, cf.sourceNoticeId))
          .where(inArray(cf.id, [...payments]));
  const stated =
    statements.length === 0
      ? []
      : await tx
          .select({
            id: ps.id,
            locator: ps.sourceLocator,
            documentId: ps.sourceDocumentId,
            page: ps.sourcePage,
          })
          .from(ps)
          .where(inArray(ps.id, [...statements]));
  const valued =
    marks.length === 0
      ? []
      : await tx
          .select({ id: val.id, on: val.periodEnd, ...VALUE_ORIGIN })
          .from(val)
          .where(inArray(val.id, [...marks]));
  const origins = await originsOf(tx, [
    ...paid.map(({ id, locator, documentId, page, paper }) => ({
      id,
      locator,
      // One that a notice booked stands on the paper of the notice.
      document:
        documentId === null && locator === null
          ? { id: paper, page: null }
          : { id: documentId, page },
    })),
    ...stated.map(({ id, locator, documentId, page }) => ({
      id,
      locator,
      document: { id: documentId, page },
    })),
    ...valued.map(({ on, ...value }) => ({ ...value, givenWith: { ids: givenWith, on } })),
  ]);
  const notices = new Map(
    paid.map(({ id, noticeId, noticeType, dueDate }) => [
      id,
      noticeId === null || noticeType === null || dueDate === null
        ? null
        : { id: noticeId, noticeType, dueDate },
    ]),
  );
  return {
    originOf: (id) => {
      const document = origins.documents.get(id);
      const row = origins.rows.get(id);
      return {
        source: origins.words.get(id) ?? null,
        ...(document === undefined ? {} : { document }),
        ...(row === undefined ? {} : { row }),
      };
    },
    noticeOf: (id) => notices.get(id) ?? null,
  };
}

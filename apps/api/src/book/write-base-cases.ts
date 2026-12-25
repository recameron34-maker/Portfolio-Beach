import { eq } from 'drizzle-orm';
import type { UnderwritingCaseBody } from '@pb/contracts';
import { schema } from '@pb/db';
import {
  CASE_ENTITY,
  checkEdit,
  checkNewDraft,
  insertDraft,
  rewriteDraft,
} from '../underwriting/drafts.js';
import type { CaseWriter } from '../underwriting/drafts.js';
import { dealTypeNow } from './finish.js';
import type { BaseCase, CaseWrite, Text } from './model.js';
import { sourceNoteOf } from './plan-base-cases.js';
import { cameFrom, placeOf } from './staged.js';
import { notWritten } from './work.js';
import type { ApprovedRow, Work } from './work.js';
import { afterwards } from './write-positions.js';

/*
 * The base cases of an approval, each written once with its whole plan, as the person who approves
 * them: they are who entered it, so a second person confirms it (SEC-5.6). The rules of a new
 * Draft and of an edit are the underwriting service's own (underwriting/drafts.ts).
 */

const kaseTable = schema.underwritingCase;
const pointTable = schema.underwritingCasePoint;

export async function writeBaseCases(work: Work): Promise<void> {
  for (const row of work.approval.rows)
    for (const write of row.writes)
      if (write.what === 'case') await writeBaseCase(work, row, write);
}

async function writeBaseCase(work: Work, row: ApprovedRow, write: CaseWrite): Promise<void> {
  const { tx, principal, at, revenueBounds } = work.approval;
  const { kase } = write;
  const about = work.approval.rows.filter((other) => other.subject === kase);
  const years = about.filter((other) => other.kind === 'base_case_year');
  const writer: CaseWriter = {
    tx,
    userId: principal.userId,
    at,
    audit: ({ action, entityId, details, reason }) => {
      const from = years.map(({ values, sheet, row: line }) => ({
        periodEnd: values.periodEnd ?? null,
        sheet,
        row: line,
      }));
      work.event(
        action,
        CASE_ENTITY,
        entityId ?? kase.id,
        row,
        { ...details, ...(from.length === 0 ? {} : { years: from }) },
        reason ?? work.approval.reason,
      );
      return Promise.resolve();
    },
  };
  const body = withSource(work, row, write);
  const id =
    kase.state === 'Draft'
      ? await editDraft(writer, kase, body, revenueBounds)
      : await newDraft(work, writer, kase, body);
  const points = new Map(
    (
      await tx
        .select({ id: pointTable.id, periodEnd: pointTable.periodEnd })
        .from(pointTable)
        .where(eq(pointTable.caseId, id))
    ).map((point) => [point.periodEnd, point.id]),
  );
  for (const other of about) {
    const own = other.kind === 'base_case' ? id : points.get(other.values.periodEnd ?? '');
    if (own !== undefined) work.figures.set(other, own);
  }
}

/** A new case, a correction of the one that is confirmed, or a new underwriting: the next version. */
async function newDraft(
  work: Work,
  writer: CaseWriter,
  { position }: BaseCase,
  body: UnderwritingCaseBody,
): Promise<string> {
  const of = {
    id: position.id,
    investmentNumber: afterwards(work, position, 'investmentNumber') ?? '',
    dealType: dealTypeNow(position),
    // One in another currency says so (currency.ts).
    currency: work.approval.currency,
  };
  const checked = await checkNewDraft(writer.tx, of, body, work.approval.revenueBounds);
  return (await insertDraft(writer, of, checked, body)).id;
}

async function editDraft(
  writer: CaseWriter,
  kase: BaseCase,
  body: UnderwritingCaseBody,
  bounds: Parameters<typeof checkEdit>[3],
): Promise<string> {
  const [locked] = await writer.tx
    .select()
    .from(kaseTable)
    .where(eq(kaseTable.id, kase.id))
    .for('update');
  if (locked?.rowVersion !== kase.rowVersion) throw notWritten('A base case');
  await rewriteDraft(writer, locked, await checkEdit(writer.tx, locked, body, bounds), body);
  return kase.id;
}

/**
 * Where the figures come from (SEC-9.4): the row of the file, or what the note of the form says. A
 * Draft that a document was named for keeps it, and one whose plan alone changes keeps all of it.
 */
function withSource(work: Work, row: ApprovedRow, { kase, body }: CaseWrite): UnderwritingCaseBody {
  const { file } = work.approval;
  const { documentId, page, locator, note } = kase.source;
  const isEdit = kase.state === 'Draft';
  const kept: Text = isEdit ? note : null;
  const said =
    file.source === 'entry'
      ? row.kind === 'base_case'
        ? sourceNoteOf(body)
        : null
      : row.kind === 'base_case' || kept === null
        ? cameFrom(file, placeOf(row))
        : null;
  return {
    ...body,
    sourceNote: said ?? kept ?? undefined,
    ...(isEdit
      ? {
          sourceDocumentId: documentId ?? undefined,
          sourcePage: page ?? undefined,
          sourceLocator: locator ?? undefined,
        }
      : {}),
  };
}

import { eq, inArray } from 'drizzle-orm';
import type { Clock, Principal } from '@pb/adapters';
import type { ClosingChecklist, ClosingItem, LegalTerm } from '@pb/contracts';
import { schema } from '@pb/db';
import type { Tx } from '@pb/db';
import { DOCX_MEDIA_TYPE, paperDocument } from '@pb/report-engine';
import type { DealPaper, PaperBlock, PaperLook } from '@pb/report-engine';
import { CLOSING_NOT_FOUND, loadClosingView } from '../closing/summary.js';
import type { ClosingView } from '../closing/summary.js';
import type { KeptFile } from '../common/attachment.js';
import { fmtDate } from '../common/dates.js';
import { joinList } from '../common/format.js';
import { ProblemError } from '../common/problem.js';
import { requireUuid } from '../common/validate.js';
import { allocationsOf, loadVehicleShares } from '../pipeline/allocations.js';
import { NOT_VISIBLE, loadOpportunities, loadTasks } from '../pipeline/rows.js';
import { loadSentPapers } from '../pipeline/sent-papers.js';
import { loadInvestmentRows } from '../portfolio/loaders.js';
import { GAP, amountOf, labelOf, quiet } from './paper-sections.js';
import { fileStem, loadLabels } from './papers.js';

/*
 * The memo of a closing (docs/04 M8, decision 0041 D33): what closed, how it was shared, who signed
 * each paper and when, the terms, and the index of the documents behind them. It is made from the
 * record each time it is asked for, with what the one who asks may read.
 */

const STANDS: Record<ClosingItem['status'], string> = {
  open: 'Open',
  received: 'In',
  waived: 'Waived',
};

interface ClosedDeal {
  name: string;
  companyName: string;
  sponsorName: string;
}

/** What closed: the deal, or the position of a closing that has no deal. */
async function closedDealOf(
  tx: Tx,
  { closing }: ClosingView,
  zone: string,
): Promise<ClosedDeal | null> {
  if (closing.opportunityId !== null) {
    const deal = (
      await loadOpportunities(tx, {
        zone,
        where: eq(schema.opportunity.id, closing.opportunityId),
      })
    )[0];
    if (deal !== undefined)
      return {
        name: deal.name,
        companyName: deal.companyName,
        sponsorName: deal.sponsorName ?? NOT_VISIBLE,
      };
  }
  if (closing.investmentId === null) return null;
  const position = (
    await loadInvestmentRows(tx, { where: eq(schema.investment.id, closing.investmentId) })
  )[0];
  return position === undefined
    ? null
    : {
        name: `${position.companyName}, ${position.vehicleName}`,
        companyName: position.companyName,
        sponsorName: position.sponsorName,
      };
}

interface IndexedDocument {
  id: string;
  /** What each record names it for. */
  uses: string[];
}

/** Every document the closing and the reviews before it name, in the order they name them. */
function documentsNamed(
  items: readonly ClosingItem[],
  terms: readonly LegalTerm[],
  tasks: readonly { title: string; evidenceDocumentId: string | null }[],
  labels: ReadonlyMap<string, string>,
): IndexedDocument[] {
  const named = new Map<string, string[]>();
  const add = (id: string | null, use: string): void => {
    if (id === null) return;
    named.set(id, [...(named.get(id) ?? []), use]);
  };
  for (const item of items) add(item.documentId, item.label);
  for (const term of terms) add(term.sourceDocumentId, `Term: ${labelOf(labels, term.termType)}`);
  for (const task of tasks) add(task.evidenceDocumentId, `Review: ${task.title}`);
  return [...named].map(([id, uses]) => ({ id, uses }));
}

const termWords = (value: LegalTerm['value']): string =>
  Object.entries(value)
    .map(([key, said]) =>
      Object.keys(value).length === 1 ? String(said) : `${key}: ${String(said)}`,
    )
    .join('; ');

export async function closingMemo(
  tx: Tx,
  principal: Principal,
  closingId: string,
  checklist: ClosingChecklist,
  look: PaperLook,
  clock: Clock,
): Promise<KeptFile> {
  requireUuid(closingId, CLOSING_NOT_FOUND);
  const view = await loadClosingView(tx, eq(schema.closing.id, closingId), checklist);
  const deal = view === null ? null : await closedDealOf(tx, view, clock.zone);
  if (view === null || deal === null) throw new ProblemError(404, 'not-found', CLOSING_NOT_FOUND);
  const { closing, items, legalTerms, summary } = view;
  const labels = await loadLabels(tx);
  const shares = await loadVehicleShares(
    tx,
    allocationsOf(closing.opportunityId, closing.investmentId),
  );
  const tasks = closing.opportunityId === null ? [] : await loadTasks(tx, closing.opportunityId);
  const named = documentsNamed(items, legalTerms, tasks, labels);
  const doc = schema.document;
  const found =
    named.length === 0
      ? []
      : await tx
          .select({
            id: doc.id,
            title: doc.title,
            fileName: doc.fileName,
            docType: doc.docType,
            receivedAt: doc.receivedAt,
          })
          .from(doc)
          .where(
            inArray(
              doc.id,
              named.map((one) => one.id),
            ),
          );
  const documents = new Map(found.map((row) => [row.id, row]));
  const placeOf = new Map(named.map((one, i) => [one.id, String(i + 1)]));
  const papers =
    closing.opportunityId === null ? [] : await loadSentPapers(tx, closing.opportunityId);

  const dayOfInstant = (at: Date): string => fmtDate(clock.dayOf(at));
  const shareBlocks: PaperBlock[] =
    shares.length === 0
      ? [quiet('No vehicle has a received amount on record.')]
      : [
          {
            kind: 'table',
            columns: [
              { label: 'Vehicle', width: 6 },
              { label: 'Received', width: 3, align: 'right' },
            ],
            rows: shares.map((s) => [s.vehicle.name, amountOf(s.amount, closing.currency)]),
          },
          ...(summary.allocationTieOut.tiedOut
            ? []
            : [quiet('The shares do not add up to the commitment yet.')]),
        ];
  const memo: DealPaper = {
    title: `Closing memo: ${deal.name}`,
    lead: [`Made from the record by ${principal.displayName} on ${fmtDate(clock.today())}.`],
    sections: [
      {
        heading: 'The closing',
        blocks: [
          {
            kind: 'fields',
            rows: [
              { label: 'Company or fund', value: deal.companyName },
              { label: 'Sponsor', value: deal.sponsorName },
              {
                label: summary.opsConfirmedBy === null ? 'Closes on' : 'Closed on',
                value: fmtDate(closing.closeDate),
              },
              { label: 'Commitment', value: amountOf(closing.commitmentAmount, closing.currency) },
              {
                label: 'Operations',
                value:
                  summary.opsConfirmedBy === null || closing.opsConfirmedAt === null
                    ? 'Not confirmed yet'
                    : `Confirmed by ${summary.opsConfirmedBy.name} on ${dayOfInstant(closing.opsConfirmedAt)}`,
              },
            ],
          },
        ],
      },
      { heading: 'Shares between our vehicles', blocks: shareBlocks },
      {
        heading: 'Papers of the closing and who signed them',
        blocks: [
          {
            kind: 'table',
            columns: [
              { label: 'Paper', width: 5 },
              { label: 'Stands', width: 2 },
              { label: 'Signed by', width: 4 },
              { label: 'Signed on', width: 2 },
              { label: 'In the index', width: 1, align: 'right' },
            ],
            rows: items.map((item) => [
              item.label,
              item.status === 'waived' && item.waivedReason !== null
                ? `Waived: ${item.waivedReason}`
                : STANDS[item.status],
              // Nobody signs a paper that was waived, so its name is not a gap.
              item.signedBy ?? (item.status === 'waived' ? '' : GAP),
              item.signedOn === null ? '' : fmtDate(item.signedOn),
              item.documentId === null ? '' : (placeOf.get(item.documentId) ?? ''),
            ]),
          },
        ],
      },
      {
        heading: 'Terms',
        blocks:
          legalTerms.length === 0
            ? [quiet('No term of the closing is on record.')]
            : [
                {
                  kind: 'table',
                  columns: [
                    { label: 'Term', width: 3 },
                    { label: 'What it says', width: 5 },
                    { label: 'Checked by', width: 3 },
                    { label: 'In the index', width: 1, align: 'right' },
                  ],
                  rows: legalTerms.map((term) => [
                    labelOf(labels, term.termType),
                    termWords(term.value),
                    term.confirmedBy?.name ?? 'Nobody yet',
                    term.sourceDocumentId === null
                      ? ''
                      : (placeOf.get(term.sourceDocumentId) ?? ''),
                  ]),
                },
              ],
      },
      {
        heading: 'Index of documents',
        blocks:
          named.length === 0
            ? [quiet('No document is linked to the checklist, the terms or the reviews yet.')]
            : [
                {
                  kind: 'table',
                  columns: [
                    { label: 'No.', width: 1, align: 'right' },
                    { label: 'Document', width: 5 },
                    { label: 'Type', width: 3 },
                    { label: 'Received', width: 2 },
                    { label: 'What it is for', width: 4 },
                  ],
                  rows: named.map((one, i) => {
                    const held = documents.get(one.id);
                    return [
                      String(i + 1),
                      held === undefined ? NOT_VISIBLE : `${held.title} (${held.fileName})`,
                      held === undefined ? '' : labelOf(labels, held.docType),
                      held === undefined ? '' : dayOfInstant(held.receivedAt),
                      joinList(one.uses),
                    ];
                  }),
                },
              ],
      },
      {
        heading: 'Papers sent through the portal',
        blocks:
          papers.length === 0
            ? [quiet('No paper was sent.')]
            : [
                {
                  kind: 'table',
                  columns: [
                    { label: 'Paper', width: 5 },
                    { label: 'Sent', width: 2 },
                    { label: 'SHA-256', width: 6 },
                  ],
                  rows: [...papers]
                    .reverse()
                    .map((p) => [p.fileName, dayOfInstant(p.sentAt), p.sha256]),
                },
              ],
      },
    ],
  };
  return {
    fileName: `${fileStem(deal.name)}-closing-memo.docx`,
    mediaType: DOCX_MEDIA_TYPE,
    bytes: paperDocument(memo, look.document),
  };
}

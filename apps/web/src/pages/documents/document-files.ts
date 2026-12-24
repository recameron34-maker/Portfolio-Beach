import type { DocumentSummary, ExpectedDocument } from '@pb/contracts';
import { privateMode } from '../../app/env.js';
import { dayOf } from '../../lib/day.js';
import { runStateWord } from '../../lib/states.js';
import type { FileColumn } from '../../lib/table-file.js';
import {
  ageTitle,
  docTypeLabel,
  expectedWord,
  reviewWord,
  statementHoldLine,
  subjectOf,
} from './documents.js';

/* The documents and what is still to come as columns (decision 0041, D31). */

export const DOCUMENTS: readonly FileColumn<DocumentSummary>[] = [
  ['Title', 'text', (d) => d.title],
  ['File name', 'text', (d) => d.fileName],
  ['Type', 'text', (d) => docTypeLabel(d.docType)],
  ['Company, fund or deal', 'text', (d) => subjectOf(d).text],
  ['Inv #', 'text', (d) => d.investmentNumber],
  ['Period', 'day', (d) => d.periodEnd],
  ['Status', 'text', (d) => reviewWord(d.reviewStatus)],
  ['To settle', 'text', statementHoldLine],
  ['Received', 'day', (d) => dayOf(d.receivedAt)],
  ...(privateMode
    ? []
    : ([
        ['Confidence', 'percent', (d: DocumentSummary) => d.classificationConfidence],
        [
          'Latest run',
          'text',
          (d: DocumentSummary) => d.latestRun && runStateWord(d.latestRun.state),
        ],
      ] as const)),
];

/** What answered a line, in words: a document, or figures on record without one. */
function answerOf({ receivedDocumentId, receivedOn, fundOnly }: ExpectedDocument): string | null {
  if (receivedDocumentId === null) return receivedOn === null ? null : 'Figures on record';
  return fundOnly ? 'On record, names the fund and not whose account it is' : 'On record';
}
/** What is known of a paper only for as long as it is waited for. */
const waitedFor = <T>(row: ExpectedDocument, said: T): T | null =>
  row.status === 'received' ? null : said;

export const EXPECTED: readonly FileColumn<ExpectedDocument>[] = [
  ['Company or fund', 'text', (row) => row.sponsorFundName ?? row.companyName],
  ['Inv #', 'text', (row) => row.investmentNumber],
  ['Vehicle', 'text', (row) => row.vehicleName],
  ['Sponsor', 'text', (row) => row.sponsorName],
  ['Type', 'text', (row) => docTypeLabel(row.docType)],
  ['Period', 'day', (row) => row.periodEnd],
  ['Due', 'day', (row) => row.dueDate],
  ['Usually comes', 'day', (row) => waitedFor(row, row.usualOn)],
  ['Status', 'text', (row) => expectedWord(row.status)],
  ['Timing', 'text', ageTitle],
  ['Days from the due date', 'count', (row) => row.ageDays],
  ['Last asked', 'day', (row) => waitedFor(row, row.reminded?.on)],
  ['Asked by', 'text', (row) => waitedFor(row, row.reminded?.by)],
  ['Received', 'day', (row) => row.receivedOn],
  ['Document', 'text', answerOf],
];

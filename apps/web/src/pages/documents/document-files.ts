import type { DocumentSummary, ExpectedDocument } from '@pb/contracts';
import { privateMode } from '../../app/env.js';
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
  ['Received', 'day', (d) => d.receivedAt.slice(0, 10)],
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

export const EXPECTED: readonly FileColumn<ExpectedDocument>[] = [
  ['Company or fund', 'text', (row) => row.companyName ?? row.sponsorFundName],
  ['Inv #', 'text', (row) => row.investmentNumber],
  ['Type', 'text', (row) => docTypeLabel(row.docType)],
  ['Period', 'day', (row) => row.periodEnd],
  ['Due', 'day', (row) => row.dueDate],
  ['Status', 'text', (row) => expectedWord(row.status)],
  ['Timing', 'text', ageTitle],
  ['Days from the due date', 'count', (row) => row.ageDays],
  ['Document', 'text', (row) => (row.receivedDocumentId === null ? null : 'On record')],
];

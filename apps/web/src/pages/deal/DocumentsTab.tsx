import type { ReactNode } from 'react';
import { privateMode } from '../../app/env.js';
import { DocumentsCard } from '../documents/DocumentsCard.js';
import { useDealId } from './data.js';

const NONE = 'No documents for this position';

function emptyLine(adds: boolean): { title: string; detail: string } {
  if (!privateMode)
    return {
      title: NONE,
      detail:
        'Quarterly reports, notices and other files appear here once operations indexes the document store and they are linked to this position.',
    };
  return {
    title: NONE,
    detail: adds
      ? 'A statement, a notice or a report added under Add files is kept here with the figures read from it. Any other file is added here.'
      : 'Statements, notices, reports and other files about this position are kept here once they are added.',
  };
}

/** Documents tab: the documents of this position, those of the deal it came from among them. */
export function DocumentsTab(): ReactNode {
  return (
    <DocumentsCard home={{ investmentId: useDealId() }} empty={emptyLine} testId="deal-documents" />
  );
}

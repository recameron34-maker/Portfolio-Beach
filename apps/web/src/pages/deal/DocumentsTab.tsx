import type { ReactNode } from 'react';
import { Link } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import { privateMode } from '../../app/env.js';
import { expectedDocumentsQuery } from '../../app/queries.js';
import { UnavailableState } from '../../components/UnavailableState.js';
import { Card, SectionHeader } from '../../components/ui.js';
import { plural } from '../../lib/format.js';
import { tableFile } from '../../lib/table-file.js';
import { EXPECTED } from '../documents/document-files.js';
import { DocumentsCard } from '../documents/DocumentsCard.js';
import { ExpectedTable } from '../documents/ExpectedDocuments.js';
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

/** How many of its lines a position shows: about a year of a company, and the last ones of a fund. */
const LINES_SHOWN = 6;

/** What the last quarters wait for from this company or fund, the newest first (decision 0041 D32). */
function WaitingFor({ id }: { id: string }): ReactNode {
  const q = useQuery(expectedDocumentsQuery({ investmentId: id }));
  const items = q.data?.items ?? [];
  if (q.isLoadingError)
    return (
      <Card testId="deal-expected">
        <SectionHeader>Expected documents</SectionHeader>
        <UnavailableState inline error={q.error} subject="Expected documents" />
      </Card>
    );
  if (items.length === 0) return null;
  return (
    <Card testId="deal-expected">
      <SectionHeader>Expected documents</SectionHeader>
      <ExpectedTable
        items={items.slice(0, LINES_SHOWN)}
        busy={false}
        file={tableFile('deal.expected', EXPECTED, items)}
        ofOne
      />
      <p className="pb-note">
        <Link to="/documents/expected">Every expected document</Link>
        {items.length > LINES_SHOWN
          ? `, with ${plural(items.length - LINES_SHOWN, 'earlier one')} of this position.`
          : null}
      </p>
    </Card>
  );
}

/**
 * Documents tab: the documents of this position, those of the deal it came from among them, and
 * what is still waited for.
 */
export function DocumentsTab(): ReactNode {
  const id = useDealId();
  return (
    <>
      <DocumentsCard home={{ investmentId: id }} empty={emptyLine} testId="deal-documents" />
      <WaitingFor id={id} />
    </>
  );
}

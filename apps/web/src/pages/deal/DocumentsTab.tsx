import type { ReactNode } from 'react';
import { Link } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import type { DocumentPage, DocumentSummary } from '@pb/contracts';
import { previewMode, privateMode } from '../../app/env.js';
import {
  documentsOfInvestmentQuery,
  documentsPage,
  LIST_LIMIT,
  meQuery,
} from '../../app/queries.js';
import { UnavailableState } from '../../components/UnavailableState.js';
import {
  Badge,
  Card,
  EmptyState,
  RowsSkeleton,
  SectionHeader,
  TableWrap,
} from '../../components/ui.js';
import { ActionStatus } from '../../components/WorkflowActions.js';
import { formatDate, labelOf, MISSING, plural } from '../../lib/format.js';
import { humanizeState, reviewStatusTone, runStateTone } from '../../lib/states.js';
import { everyRow } from '../../lib/pages.js';
import { tableFile } from '../../lib/table-file.js';
import type { FileColumn } from '../../lib/table-file.js';
import { useActionLog } from '../../lib/workflow.js';
import { AddDocument } from '../documents/AddDocument.js';
import { mayAdd } from '../documents/documents.js';
import { datePart, documentHref, runHref, useDealId } from './data.js';
import { HubLink } from './parts.js';
import './deal.css';

const DOCUMENTS: readonly FileColumn<DocumentSummary>[] = [
  ['Document', 'text', (d) => d.title],
  ['File name', 'text', (d) => d.fileName],
  ['Type', 'text', (d) => labelOf(d.docType)],
  ['Period', 'day', (d) => d.periodEnd],
  ['Status', 'text', (d) => humanizeState(d.reviewStatus)],
  ['Extraction', 'text', (d) => (d.latestRun === null ? null : humanizeState(d.latestRun.state))],
  ['Received', 'day', (d) => datePart(d.receivedAt)],
];

function DocumentsTable({
  page,
  investmentId,
}: {
  page: DocumentPage;
  investmentId: string;
}): ReactNode {
  const { items } = page;
  const file = tableFile('deal.documents', DOCUMENTS, () =>
    everyRow([page], (cursor) => documentsPage({ investmentId }, cursor)),
  );
  return (
    <TableWrap label="Documents" file={file}>
      <table className="pb-table pb-deal-documents" aria-label="Documents">
        <thead>
          <tr>
            <th>Document</th>
            <th>Type</th>
            <th>Period</th>
            <th>Status</th>
            <th>Received</th>
          </tr>
        </thead>
        <tbody>
          {items.map((d) => (
            <tr key={d.id}>
              <td>
                <span className="pb-deal-document">
                  <HubLink href={documentHref(d.id)}>{d.title}</HubLink>
                  <span className="pb-meta">{d.fileName}</span>
                </span>
              </td>
              <td>{d.docType === null ? MISSING : labelOf(d.docType)}</td>
              <td className="pb-nowrap">
                {d.periodEnd === null ? MISSING : formatDate(d.periodEnd)}
              </td>
              <td>
                <span className="pb-deal-stack">
                  <Badge tone={reviewStatusTone(d.reviewStatus)}>
                    {humanizeState(d.reviewStatus)}
                  </Badge>
                  {d.latestRun === null ? null : (
                    <HubLink href={runHref(d.latestRun.id)} className="pb-deal-run-link">
                      <Badge tone={runStateTone(d.latestRun.state)}>
                        <span className="pb-visually-hidden">Extraction</span>{' '}
                        {humanizeState(d.latestRun.state)}
                      </Badge>
                    </HubLink>
                  )}
                </span>
              </td>
              <td className="pb-nowrap">{formatDate(datePart(d.receivedAt))}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </TableWrap>
  );
}

/** What the tab says while it holds nothing, to a person who can add to it and to one who cannot. */
function emptyLine(adds: boolean): string {
  if (!privateMode)
    return 'Quarterly reports, notices and other files appear here once operations indexes the document store and they are linked to this position.';
  return adds
    ? 'A statement, a notice or a report added under Add files is kept here with the figures read from it. Any other file is added here.'
    : 'Statements, notices, reports and other files about this position are kept here once they are added.';
}

/**
 * Documents tab (docs/04 M3): the documents the hub has linked to this position, newest first,
 * with the type and period the classifier or a reviewer set, the review status, the latest
 * extraction run and a link to each document. Only what the caller may see arrives (SEC-8.5).
 */
export function DocumentsTab(): ReactNode {
  const id = useDealId();
  const me = useQuery(meQuery);
  const q = useQuery(documentsOfInvestmentQuery(id));
  const log = useActionLog();
  const n = q.data?.items.length ?? 0;
  const adds = !previewMode && mayAdd(me.data?.roles ?? []);
  return (
    <Card testId="deal-documents">
      <SectionHeader aside={n > 0 ? `${plural(n, 'document')}, newest first` : undefined}>
        Documents
      </SectionHeader>
      {adds ? (
        <>
          <div className="pb-deal-actions">
            <AddDocument investmentId={id} onSaid={(words) => log.record('good', words)} />
          </div>
          <ActionStatus latest={log.latest} testId="deal-documents-status" />
        </>
      ) : null}
      {q.isPending ? <RowsSkeleton rows={3} label="Loading documents" /> : null}
      {q.isLoadingError ? (
        <UnavailableState
          inline
          error={q.error}
          subject="Documents"
          notReady={{ title: 'The document hub is not available in this build' }}
          testId="deal-documents-unavailable"
        />
      ) : null}
      {q.data !== undefined ? (
        n === 0 ? (
          <EmptyState
            title="No documents for this position"
            detail={emptyLine(adds)}
            testId="deal-documents-empty"
          />
        ) : (
          <>
            <DocumentsTable page={q.data} investmentId={id} />
            {q.data.nextCursor !== null ? (
              <p className="pb-meta pb-deal-note">
                Showing the first {LIST_LIMIT} documents; the document hub lists every document.
              </p>
            ) : null}
          </>
        )
      ) : null}
      <p className="pb-meta pb-deal-note">
        {privateMode ? (
          <Link to="/documents">All documents</Link>
        ) : (
          <>
            <Link to="/documents">Open the document hub</Link> for every document, the review queue
            and the expected-document tracker.
          </>
        )}
      </p>
    </Card>
  );
}

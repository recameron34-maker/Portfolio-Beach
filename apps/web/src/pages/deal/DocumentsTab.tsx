import type { ReactNode } from 'react';
import { Link } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import type { DocumentSummary } from '@pb/contracts';
import { previewMode, privateMode } from '../../app/env.js';
import {
  documentsOfInvestmentQuery,
  expectedDocumentsQuery,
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
import { useActionLog } from '../../lib/workflow.js';
import { AddDocument } from '../documents/AddDocument.js';
import { ExpectedTable } from '../documents/ExpectedDocuments.js';
import { mayAdd } from '../documents/documents.js';
import { datePart, documentHref, runHref, useDealId } from './data.js';
import { HubLink } from './parts.js';
import './deal.css';

function DocumentsTable({ items }: { items: readonly DocumentSummary[] }): ReactNode {
  return (
    <TableWrap label="Documents">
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
      <ExpectedTable items={items.slice(0, LINES_SHOWN)} busy={false} ofOne />
      <p className="pb-meta pb-deal-note">
        <Link to="/documents/expected">Every expected document</Link>
        {items.length > LINES_SHOWN
          ? `, with ${plural(items.length - LINES_SHOWN, 'earlier one')} of this position.`
          : null}
      </p>
    </Card>
  );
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
    <>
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
              <DocumentsTable items={q.data.items} />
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
              <Link to="/documents">Open the document hub</Link> for every document and the review
              queue.
            </>
          )}
        </p>
      </Card>
      <WaitingFor id={id} />
    </>
  );
}

import type { ReactNode } from 'react';
import { Link } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import type { DocumentPage, DocumentSummary, ListName } from '@pb/contracts';
import { previewMode, privateMode } from '../../app/env.js';
import { documentsOfQuery, documentsPage, LIST_LIMIT, meQuery } from '../../app/queries.js';
import type { DocumentHome } from '../../app/queries.js';
import { UnavailableState } from '../../components/UnavailableState.js';
import { TableWrap } from '../../components/TableWrap.js';
import { Badge, Card, EmptyState, RowsSkeleton, SectionHeader } from '../../components/ui.js';
import { ActionStatus } from '../../components/WorkflowActions.js';
import { formatDate } from '../../lib/format.js';
import { everyRow } from '../../lib/pages.js';
import { reviewStatusTone, runStateTone, runStateWord } from '../../lib/states.js';
import { tableFile } from '../../lib/table-file.js';
import { useActionLog } from '../../lib/workflow.js';
import type { ActionLog } from '../../lib/workflow.js';
import { AddDocument } from './AddDocument.js';
import { DOCUMENTS } from './document-files.js';
import { countLine, dayOf, docTypeLabel, mayAdd, reviewWord } from './documents.js';
import './documents.css';

/** What the card is of: where a document is kept, or a company, whose positions and deals keep them. */
type DocumentsOwner = DocumentHome | { companyId: string };
const isOfCompany = (home: DocumentsOwner): home is { companyId: string } => 'companyId' in home;
/** Whose table it is, for its file. */
const listOf = (home: DocumentsOwner): ListName =>
  isOfCompany(home)
    ? 'company.documents'
    : 'investmentId' in home
      ? 'deal.documents'
      : 'opportunity.documents';

/**
 * Where a document is kept, when that is not the record whose page this is: the deal a position
 * came from, or whichever position or deal of a company has it.
 */
function KeptWith({
  document: d,
  home,
}: {
  document: DocumentSummary;
  home: DocumentsOwner;
}): ReactNode {
  if ('opportunityId' in home) return null;
  if (d.opportunityId !== null)
    return (
      <span className="pb-meta">
        Kept with the deal{' '}
        <Link to="/pipeline/$id" params={{ id: d.opportunityId }}>
          {d.opportunityName}
        </Link>
      </span>
    );
  return d.investmentId === null || !isOfCompany(home) ? null : (
    <span className="pb-meta">
      Kept with{' '}
      <Link to="/portfolio/$id" params={{ id: d.investmentId }}>
        {d.investmentNumber}
      </Link>
    </span>
  );
}

/** The documents of one record. */
function DocumentsOf({ page, home }: { page: DocumentPage; home: DocumentsOwner }): ReactNode {
  const { items } = page;
  return (
    <TableWrap
      label="Documents"
      file={tableFile(listOf(home), DOCUMENTS, () =>
        everyRow([page], (cursor) => documentsPage(home, cursor)),
      )}
    >
      <table className="pb-table" aria-label="Documents">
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
                <span className="pb-document-name">
                  <Link to="/documents/$id" params={{ id: d.id }}>
                    {d.title}
                  </Link>
                  {d.fileName === d.title ? null : <span className="pb-meta">{d.fileName}</span>}
                  <KeptWith document={d} home={home} />
                </span>
              </td>
              <td>{docTypeLabel(d.docType)}</td>
              <td className="pb-nowrap">{formatDate(d.periodEnd)}</td>
              <td>
                <span className="pb-document-states">
                  <Badge tone={reviewStatusTone(d.reviewStatus)}>
                    {reviewWord(d.reviewStatus)}
                  </Badge>
                  {d.latestRun === null ? null : (
                    <Link to="/documents/extraction/$id" params={{ id: d.latestRun.id }}>
                      <Badge tone={runStateTone(d.latestRun.state)}>
                        <span className="pb-visually-hidden">Extraction</span>{' '}
                        {runStateWord(d.latestRun.state)}
                      </Badge>
                    </Link>
                  )}
                </span>
              </td>
              <td className="pb-nowrap">{dayOf(d.receivedAt)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </TableWrap>
  );
}

/**
 * The documents of a position, of a deal or of a company (docs/04 M3), newest first, with the type
 * and period the classifier or a person set, the review status and the latest extraction run, and
 * the way to add one: to a position or a deal, for a company keeps none itself. Only what the
 * caller may see arrives (SEC-8.5).
 */
export function DocumentsCard({
  home,
  empty,
  onSaid,
  testId,
}: {
  home: DocumentsOwner;
  /** What it says while it holds nothing, to a person who can add to it and to one who cannot. */
  empty: (adds: boolean) => { title: string; detail: string };
  /** What was done, for a page that lists all that was done on it. */
  onSaid?: ActionLog['list'];
  testId: string;
}): ReactNode {
  const me = useQuery(meQuery);
  const q = useQuery(documentsOfQuery(home));
  const log = useActionLog();
  const n = q.data?.items.length ?? 0;
  const more = q.data !== undefined && q.data.nextCursor !== null;
  const adds = !previewMode && !isOfCompany(home) && mayAdd(me.data?.roles ?? []);
  return (
    <Card testId={testId}>
      <SectionHeader
        aside={n > 0 ? `${countLine(n, more)}, newest first` : undefined}
        actions={
          adds ? (
            <AddDocument
              home={home}
              onSaid={(tone, words) => {
                log.record(tone, words);
                onSaid?.(tone, words);
              }}
            />
          ) : undefined
        }
      >
        Documents
      </SectionHeader>
      {adds ? <ActionStatus latest={log.latest} testId={`${testId}-status`} /> : null}
      {q.isPending ? <RowsSkeleton rows={3} label="Loading documents" /> : null}
      {q.isLoadingError ? (
        <UnavailableState
          inline
          error={q.error}
          subject="Documents"
          notReady={{ title: 'The document hub is not available in this build' }}
          testId={`${testId}-unavailable`}
        />
      ) : null}
      {q.data === undefined ? null : n === 0 ? (
        <EmptyState {...empty(adds)} testId={`${testId}-empty`} />
      ) : (
        <>
          <DocumentsOf page={q.data} home={home} />
          {more ? (
            <p className="pb-note">
              Showing the first {LIST_LIMIT} documents; the document hub lists every document.
            </p>
          ) : null}
        </>
      )}
      <p className="pb-note">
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

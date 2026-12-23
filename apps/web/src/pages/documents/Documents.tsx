import { useId } from 'react';
import type { ReactNode } from 'react';
import { useNavigate } from '@tanstack/react-router';
import { keepPreviousData, useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { Button, Dropdown, Label, Option } from '@fluentui/react-components';
import { previewMode, privateMode } from '../../app/env.js';
import { describeActionError, useIndexDocuments } from '../../app/mutations.js';
import { DOCUMENTS_TABS } from '../../app/nav.js';
import {
  documentsPage,
  documentsQuery,
  LIST_LIMIT,
  meQuery,
  taxonomyQuery,
} from '../../app/queries.js';
import type { DocumentFilters } from '../../app/queries.js';
import { DayFilter } from '../../components/DayFilter.js';
import { ListBar } from '../../components/ListBar.js';
import { ListSearch } from '../../components/ListSearch.js';
import { UnavailableState } from '../../components/UnavailableState.js';
import {
  Card,
  EmptyState,
  Field,
  PageHeader,
  PageSkeleton,
  RowsSkeleton,
  SectionHeader,
  SimulatedBadge,
  TabNav,
} from '../../components/ui.js';
import { ActionStatus } from '../../components/WorkflowActions.js';
import { useListAddress } from '../../lib/list-address.js';
import { everyRow, isBehind } from '../../lib/pages.js';
import { DOCUMENT_FOUND_BY } from '../../lib/search.js';
import { tableFile, underFilters } from '../../lib/table-file.js';
import { resultSuffix, useActionLog } from '../../lib/workflow.js';
import {
  countLine,
  docTypeLabel,
  docTypeOptions,
  DOCUMENTS_META,
  HUB_READ_ONLY,
  indexResultText,
  mayAdd,
  mayIndex,
  NO_DOCUMENTS,
  REVIEW_STATUSES,
  reviewWord,
} from './documents.js';
import { DocumentsTable } from './DocumentsTable.js';
import { DOCUMENTS } from './document-files.js';
import './documents.css';

/** What the reader may do here besides reading. */
interface HubWrites {
  /** Add a document by hand, under Add files. */
  add: boolean;
  /** Index the document store. */
  index: boolean;
}

/**
 * The hub (docs/04 M3, SEC-8.5): every document the signed-in user may see, newest first, with
 * a full-text search and filters the API applies, a page at a time. The deal team and operations
 * are led to where a document is added, and operations indexes the store from here. A row opens
 * the document.
 */
function HubCard({ may }: { may: HubWrites }): ReactNode {
  const navigate = useNavigate();
  const typeId = useId();
  const statusId = useId();
  const [address, narrowBy] = useListAddress('documents');
  const taxonomy = useQuery(taxonomyQuery);
  const types = docTypeOptions(taxonomy.data);
  const filters: DocumentFilters = {
    q: address.q,
    docType: address.type,
    reviewStatus: address.status,
    periodEnd: address.period,
  };
  const docs = useInfiniteQuery({ ...documentsQuery(filters), placeholderData: keepPreviousData });
  const pages = docs.data?.pages ?? [];
  const items = pages.flatMap((p) => p.items);
  const narrowed = Object.keys(address).length > 0;
  const file =
    items.length === 0
      ? null
      : tableFile(
          'documents',
          DOCUMENTS,
          () => everyRow(pages, (cursor) => documentsPage(filters, cursor)),
          underFilters('documents', address, { type: docTypeLabel, status: reviewWord }),
        );
  const log = useActionLog();
  const indexer = useIndexDocuments();

  const index = (): void => {
    indexer.mutate(undefined, {
      onSuccess: (result) => log.record('good', `${indexResultText(result)} ${resultSuffix()}`),
      onError: (error) => log.record('bad', `Index documents: ${describeActionError(error)}`),
    });
  };

  return (
    <Card testId="documents-card">
      <SectionHeader
        aside={items.length === 0 ? undefined : countLine(items.length, docs.hasNextPage)}
      >
        Documents
      </SectionHeader>
      <ListBar
        views="/documents"
        file={file}
        busy={isBehind(docs)}
        action={
          may.add || may.index ? (
            <>
              {may.add ? (
                <Button
                  size="small"
                  appearance="primary"
                  onClick={() => void navigate({ to: '/data/add' })}
                >
                  Add documents
                </Button>
              ) : null}
              {may.index ? (
                <>
                  <Button
                    size="small"
                    appearance={may.add ? 'secondary' : 'primary'}
                    disabledFocusable={indexer.isPending}
                    onClick={index}
                  >
                    Index documents
                  </Button>
                  <SimulatedBadge />
                </>
              ) : null}
            </>
          ) : undefined
        }
      >
        <ListSearch
          label="Search"
          className="pb-documents-search"
          words={address.q}
          narrowBy={narrowBy}
          placeholder="Title, file name or start of the text"
        />
        <Field>
          <Label htmlFor={typeId}>Type</Label>
          <Dropdown
            id={typeId}
            className="pb-documents-filter"
            value={address.type === undefined ? 'All types' : docTypeLabel(address.type)}
            selectedOptions={[address.type ?? '']}
            onOptionSelect={(_e, d) => narrowBy({ type: d.optionValue ?? '' })}
          >
            <Option value="">All types</Option>
            {types.map((t) => (
              <Option key={t.code} value={t.code}>
                {t.label}
              </Option>
            ))}
          </Dropdown>
        </Field>
        <Field>
          <Label htmlFor={statusId}>Status</Label>
          <Dropdown
            id={statusId}
            className="pb-documents-filter"
            value={address.status === undefined ? 'All statuses' : reviewWord(address.status)}
            selectedOptions={[address.status ?? '']}
            onOptionSelect={(_e, d) => narrowBy({ status: d.optionValue ?? '' })}
          >
            <Option value="">All statuses</Option>
            {REVIEW_STATUSES.map((s) => (
              <Option key={s} value={s}>
                {reviewWord(s)}
              </Option>
            ))}
          </Dropdown>
        </Field>
        <DayFilter
          label="Period end"
          className="pb-documents-filter"
          day={address.period}
          onDay={(period) => narrowBy({ period })}
        />
      </ListBar>
      {may.add || may.index ? null : (
        <p className="pb-meta" data-testid="documents-read-only">
          {HUB_READ_ONLY}
        </p>
      )}
      <ActionStatus latest={log.latest} testId="documents-action-status" />
      {docs.isPending ? (
        <RowsSkeleton rows={4} label="Loading documents" />
      ) : docs.isError ? (
        <UnavailableState
          error={docs.error}
          subject="Documents"
          errorTitle="Documents unavailable"
          testId="documents-unavailable"
        />
      ) : items.length === 0 ? (
        <EmptyState
          title={narrowed ? 'No documents match' : NO_DOCUMENTS.title}
          detail={
            address.q !== undefined
              ? `A document is found ${DOCUMENT_FOUND_BY}. Clear the search, or pick another type, status or period.`
              : narrowed
                ? 'Pick another type, status or period.'
                : (privateMode ? may.add : may.index)
                  ? NO_DOCUMENTS.toFill
                  : NO_DOCUMENTS.toWait
          }
          testId="documents-empty"
        />
      ) : (
        <DocumentsTable
          items={items}
          label="Documents"
          testId="documents-table"
          busy={docs.isPlaceholderData}
          file="above"
        />
      )}
      {docs.hasNextPage ? (
        <p className="pb-documents-more">
          <Button
            size="small"
            appearance="secondary"
            disabled={docs.isFetchingNextPage}
            onClick={() => void docs.fetchNextPage()}
          >
            Load more
          </Button>
          <span className="pb-meta">
            Showing {items.length} so far, {LIST_LIMIT} a page.
          </span>
        </p>
      ) : null}
    </Card>
  );
}

/**
 * Documents (docs/04 M3, decision 0012): the hub with search and filters, and the tabs to the
 * review queue, the expected-document tracker and extraction. Every read is the caller's own view
 * (SEC-8.5): a document behind a wall is absent from the list and from the search.
 */
export function DocumentsPage(): ReactNode {
  const me = useQuery(meQuery);
  // The roles decide whether the buttons or the read-only sentence show, so nothing is said until
  // they are known. The demo takes no file, and the private portal has no store to index.
  if (me.isPending) return <PageSkeleton rows={6} />;
  const roles = me.data?.roles ?? [];
  const may = { add: !previewMode && mayAdd(roles), index: !privateMode && mayIndex(roles) };
  return (
    <>
      <PageHeader title="Documents" meta={DOCUMENTS_META} />
      <TabNav label="Documents" items={DOCUMENTS_TABS} />
      <HubCard may={may} />
    </>
  );
}

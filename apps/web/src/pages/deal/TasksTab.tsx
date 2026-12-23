import type { ReactNode } from 'react';
import { Link } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import { ApiError } from '../../api/client.js';
import { SUGGESTIONS_PATH } from '../../app/nav.js';
import { capitalNoticesQuery, meQuery, valuationsQuery } from '../../app/queries.js';
import { TableWrap } from '../../components/TableWrap.js';
import { Badge, Card, EmptyState, PageSkeleton, SectionHeader } from '../../components/ui.js';
import { formatDate, joinList, MISSING, plural } from '../../lib/format.js';
import { noticeState, openWords } from '../../lib/notices.js';
import {
  changeRequestTone,
  dueLabel,
  dueTone,
  humanizeState,
  valuationTone,
} from '../../lib/states.js';
import { tableFile } from '../../lib/table-file.js';
import type { FileColumn } from '../../lib/table-file.js';
import { nextStepsQuery, useReadsNotes } from '../notes/api.js';
import { opportunityQuery } from '../pipeline/api.js';
import { changeRequestsQuery } from '../valuations/api.js';
import { canReadSuggestions } from '../valuations/suggestions.js';
import { suggestionsQuery } from '../valuations/suggestions-api.js';
import { ALERT_DAYS_BEFORE_DUE, useDealDetail, useDealId } from './data.js';
import { openItems } from './tasks.js';
import type { OpenItem } from './tasks.js';
import './deal.css';

/** What the tab lists, in words: suggested marks and next steps only for a reader of them. */
function sourcesLine(readsSuggestions: boolean, readsNotes: boolean): string {
  return `Valuation versions on their way to Locked, ${readsSuggestions ? 'suggested marks not yet decided, ' : ''}capital notices ${openWords()}, change requests not yet applied or rejected${readsNotes ? ', open diligence tasks and next steps from notes' : ' and open diligence tasks'} appear here.`;
}

/** The item's name as the link to the page where its next step is taken. */
function ItemLink({ item, positionId }: { item: OpenItem; positionId: string }): ReactNode {
  switch (item.kind) {
    case 'Valuation':
      return (
        <Link to="/valuations/$id" params={{ id: item.recordId }}>
          {item.title}
        </Link>
      );
    case 'Suggested mark':
      return (
        <Link to={SUGGESTIONS_PATH} search={{ id: item.recordId }}>
          {item.title}
        </Link>
      );
    case 'Capital notice':
      return (
        <Link to="/capital-activity/$id" params={{ id: item.recordId }}>
          {item.title}
        </Link>
      );
    case 'Change request':
      // Requests are routed, applied and rejected on the queue: it has no page per request.
      return <Link to="/valuations/changes">{item.title}</Link>;
    case 'Diligence task':
      return (
        <Link to="/pipeline/$id" params={{ id: item.recordId }}>
          {item.title}
        </Link>
      );
    case 'Next step':
      // It is finished where the note it came from stands, on the position's own timeline.
      return (
        <Link to="/portfolio/$id/activity" params={{ id: positionId }}>
          {item.title}
        </Link>
      );
  }
}

function StateBadge({ item }: { item: OpenItem }): ReactNode {
  if (item.kind === 'Capital notice') {
    const { word, tone } = noticeState(item.state);
    return <Badge tone={tone}>{word}</Badge>;
  }
  const tone =
    item.kind === 'Valuation'
      ? valuationTone(item.state)
      : item.kind === 'Change request'
        ? changeRequestTone(item.state)
        : 'neutral';
  return <Badge tone={tone}>{humanizeState(item.state)}</Badge>;
}

const stateWord = (item: OpenItem): string =>
  item.kind === 'Capital notice' ? noticeState(item.state).word : humanizeState(item.state);
const nextWith = (item: OpenItem): string =>
  `${item.nextWith ?? MISSING}${item.yours === 'role' ? ' (your role)' : item.yours === 'owner' ? ' (you)' : ''}`;

const ITEMS: readonly FileColumn<OpenItem>[] = [
  ['Item', 'text', (i) => i.title],
  ['Type', 'text', (i) => i.kind],
  ['Due', 'day', (i) => i.dueDate],
  ['Payment', 'text', (i) => i.payment],
  ['State', 'text', stateWord],
  ['Next step with', 'text', nextWith],
];

function ItemsTable({
  items,
  positionId,
}: {
  items: readonly OpenItem[];
  positionId: string;
}): ReactNode {
  return (
    <TableWrap label="Open work on this position" file={tableFile('deal.open_work', ITEMS, items)}>
      <table className="pb-table" aria-label="Open work on this position">
        <thead>
          <tr>
            <th>Item</th>
            <th>Type</th>
            <th>Due</th>
            <th>State</th>
            <th>Next step with</th>
          </tr>
        </thead>
        <tbody>
          {items.map((item) => (
            <tr key={item.key}>
              <td className="pb-deal-task-item">
                <ItemLink item={item} positionId={positionId} />
              </td>
              <td className="pb-nowrap">{item.kind}</td>
              <td>
                {item.dueDate === null ? (
                  MISSING
                ) : (
                  <span className="pb-deal-period">
                    <span className="pb-nowrap">{formatDate(item.dueDate)}</span>
                    {item.daysToDue === null ? null : (
                      <Badge tone={dueTone(item.daysToDue, ALERT_DAYS_BEFORE_DUE)}>
                        {dueLabel(item.daysToDue)}
                      </Badge>
                    )}
                    {item.payment === null ? null : <span className="pb-meta">{item.payment}</span>}
                  </span>
                )}
              </td>
              <td>
                <StateBadge item={item} />
              </td>
              <td>{nextWith(item)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </TableWrap>
  );
}

/** A list the reader may not see (403, or 404 behind an information wall), as against one that failed. */
function isHidden(error: unknown): boolean {
  return error instanceof ApiError && (error.status === 403 || error.status === 404);
}

/**
 * Tasks tab: the open work on this position from the modules that are built (docs/04 M7, M10,
 * M11, M16; suggested marks, decision 0023), each item with who its next step is with and a link
 * to where that step is taken.
 * It reads the lists the other tabs read, by position, so walls and entitlement hold as they do
 * there. A list the reader cannot see is named, and the tab then never says nothing is open.
 */
export function TasksTab(): ReactNode {
  const id = useDealId();
  const detail = useDealDetail();
  const me = useQuery(meQuery);
  const valuations = useQuery(valuationsQuery({ investmentId: id }));
  // Open suggestions only, and only for the roles that read them, as on the Valuations tab.
  const readsSuggestions = canReadSuggestions(me.data?.roles ?? []);
  const suggestions = useQuery({
    ...suggestionsQuery({ investmentId: id }),
    enabled: readsSuggestions,
  });
  const notices = useQuery(capitalNoticesQuery({ investmentId: id }));
  const requests = useQuery(changeRequestsQuery({ investmentId: id }));
  const readsNotes = useReadsNotes();
  const steps = useQuery({ ...nextStepsQuery({ investmentId: id }), enabled: readsNotes });
  const opportunityId = detail.data?.opportunityId ?? null;
  // A position that predates the pipeline has no opportunity, and none is asked for.
  const opportunity = useQuery({
    ...opportunityQuery(opportunityId ?? ''),
    enabled: opportunityId !== null,
  });
  if (detail.data === undefined) return detail.isPending ? <PageSkeleton rows={4} /> : null;
  if (
    me.isPending ||
    valuations.isPending ||
    suggestions.isLoading ||
    notices.isPending ||
    requests.isPending ||
    opportunity.isLoading ||
    steps.isLoading
  )
    return <PageSkeleton rows={4} />;
  const sources = [
    { name: 'valuation versions', q: valuations },
    ...(readsSuggestions ? [{ name: 'suggested marks', q: suggestions }] : []),
    { name: 'capital notices', q: notices },
    { name: 'change requests', q: requests },
    ...(opportunityId === null ? [] : [{ name: 'diligence tasks', q: opportunity }]),
    ...(readsNotes ? [{ name: 'next steps', q: steps }] : []),
  ];
  const hidden = sources.filter((s) => s.q.isLoadingError && isHidden(s.q.error));
  const failed = sources.filter((s) => s.q.isLoadingError && !isHidden(s.q.error));
  const items = openItems(
    {
      valuations: valuations.data?.items ?? [],
      suggestions: suggestions.data?.items ?? [],
      notices: notices.data?.items ?? [],
      payments: notices.data ?? { toConfirm: [], otherAmounts: [] },
      requests: requests.data?.items ?? [],
      opportunityId,
      diligenceTasks: opportunity.data?.diligenceTasks ?? [],
      nextSteps: steps.data?.items ?? [],
    },
    { userId: me.data?.userId ?? '', roles: me.data?.roles ?? [] },
  );
  const yours = items.filter((i) => i.yours !== null).length;
  const complete = hidden.length === 0 && failed.length === 0;
  const sourcesText = sourcesLine(readsSuggestions, readsNotes);
  return (
    <Card testId="deal-tasks">
      <SectionHeader
        aside={
          items.length === 0
            ? undefined
            : `${plural(items.length, 'open item')}${yours === 0 ? '' : `, ${yours} with you`}`
        }
      >
        Open work on this position
      </SectionHeader>
      {items.length === 0 ? (
        <EmptyState
          title={
            complete ? 'Nothing open on this position' : 'Nothing open in the lists you can read'
          }
          detail={sourcesText}
        />
      ) : (
        <>
          <ItemsTable items={items} positionId={id} />
          <p className="pb-meta pb-deal-note">
            Each item opens where its next step is taken. {sourcesText}
          </p>
        </>
      )}
      {complete ? null : (
        <p className="pb-meta pb-deal-note" data-testid="deal-tasks-missing">
          {hidden.length === 0
            ? null
            : `Not listed here: ${joinList(hidden.map((s) => s.name))}, which are not visible to you. `}
          {failed.length === 0
            ? null
            : `Not listed here: ${joinList(failed.map((s) => s.name))}, which could not be read. Reload to try again.`}
        </p>
      )}
    </Card>
  );
}

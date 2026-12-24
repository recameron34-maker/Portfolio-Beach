import { useState } from 'react';
import type { ReactNode } from 'react';
import { Link } from '@tanstack/react-router';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { auditAskedFor } from '@pb/contracts';
import type { ListAddress, SponsorInteraction } from '@pb/contracts';
import { auditQuery, capitalNoticesQuery, interactionsQuery, meQuery } from '../../app/queries.js';
import { UnavailableState } from '../../components/UnavailableState.js';
import {
  Card,
  EmptyState,
  PageSkeleton,
  RowsSkeleton,
  SectionHeader,
} from '../../components/ui.js';
import { ActionStatus } from '../../components/WorkflowActions.js';
import { formatDate } from '../../lib/format.js';
import { useActionLog } from '../../lib/workflow.js';
import { AuditEvents, DownloadEvidence, OpenedSwitch } from '../admin/AuditTrail.js';
import { eventCount, recordNamed } from '../admin/trail.js';
import { AddNote } from '../notes/AddNote.js';
import { useReadsNotes } from '../notes/api.js';
import type { NoteAbout } from '../notes/api.js';
import { Correction, InteractionText } from '../notes/Interactions.js';
import { KIND_WORDS } from '../notes/notes.js';
import { canReadAudit, TIMELINE_LIMIT, timelineEntries, useDealDetail, useDealId } from './data.js';
import './deal.css';

const AUDIT_AUDIENCE =
  'The audit trail is available to operations, approvers, auditors and platform admins.';

/** The audit events whose subject is this position (SEC-11.1), for the roles the audit route admits. */
function AuditCard({ id }: { id: string }): ReactNode {
  const me = useQuery(meQuery);
  const allowed = me.data !== undefined && canReadAudit(me.data.roles);
  const [isOpened, setIsOpened] = useState(false);
  const address: ListAddress<'audit'> = isOpened ? { record: id, opened: 'yes' } : { record: id };
  const trail = useQuery({
    ...auditQuery(auditAskedFor(address)),
    enabled: allowed,
    placeholderData: keepPreviousData,
  });
  const page = trail.data;
  // Nothing until the roles are known: then the section for a role the audit route admits, and
  // for any other role one line saying who may read it, not an empty section.
  if (me.isPending) return null;
  if (!allowed) {
    return (
      <p className="pb-meta pb-deal-audit-note" data-testid="deal-audit">
        {AUDIT_AUDIENCE}
      </p>
    );
  }
  let body: ReactNode;
  if (trail.isPending) {
    body = <RowsSkeleton rows={3} label="Loading the audit trail" />;
  } else if (trail.isLoadingError) {
    body = (
      <UnavailableState
        inline
        error={trail.error}
        subject="The audit trail"
        forbidden={{
          title: AUDIT_AUDIENCE,
          detail: 'Ask a platform administrator if you need access.',
        }}
        notReady={{ title: 'The audit trail is not available yet' }}
        testId="deal-audit-unavailable"
      />
    );
  } else if (page === undefined || page.items.length === 0) {
    body = (
      <EmptyState
        title={isOpened ? 'No audit events yet' : 'No changes yet'}
        detail="Every change to this position is recorded here, and every time somebody opens its figures."
      />
    );
  } else {
    body = (
      <>
        <AuditEvents
          events={page.items}
          label="Audit trail for this record"
          isStale={trail.isPlaceholderData}
        />
        <p className="pb-meta pb-deal-note">
          <Link to="/admin/audit" search={{ record: id } as never}>
            Open the audit trail
          </Link>{' '}
          for its older events and to search it by person, action and date.
        </p>
      </>
    );
  }
  return (
    <Card testId="deal-audit">
      <SectionHeader
        aside={page === undefined ? undefined : eventCount(page)}
        actions={
          <>
            <OpenedSwitch isOn={isOpened} onSwitch={setIsOpened} />
            <DownloadEvidence address={address} names={{ record: () => recordNamed(page, id) }} />
          </>
        }
      >
        Audit trail for this record
      </SectionHeader>
      {body}
    </Card>
  );
}

/**
 * Activity tab: a timeline built only from what the user can already open (cash flows, valuation
 * versions, capital notices, and what was written down about a call or a meeting on the position
 * or on the deal it came from), then the audit trail for the roles allowed to read it.
 */
export function ActivityTab(): ReactNode {
  const id = useDealId();
  const detail = useDealDetail();
  const notices = useQuery(capitalNoticesQuery({ investmentId: id }));
  const readsNotes = useReadsNotes();
  const notes = useQuery({ ...interactionsQuery('position', id), enabled: readsNotes });
  const log = useActionLog();
  const [correcting, setCorrecting] = useState<SponsorInteraction | null>(null);
  const d = detail.data;
  if (d === undefined) return detail.isPending ? <PageSkeleton rows={8} /> : null;
  const about: NoteAbout = {
    kind: 'position',
    id,
    name: `${d.companyName} (${d.investmentNumber})`,
    sponsor: { id: d.sponsorId, name: d.sponsorName },
  };
  const page = notes.data;
  const entries = timelineEntries(d, notices.data?.items ?? [], page?.items);
  const shown = entries.slice(0, TIMELINE_LIMIT);
  return (
    <>
      <Card testId="deal-timeline">
        <SectionHeader
          aside="Newest first, from records you can open"
          actions={<AddNote about={about} page={page} onSaid={log.record} />}
        >
          Timeline
        </SectionHeader>
        <ActionStatus latest={log.latest} testId="deal-timeline-status" />
        {shown.length === 0 ? (
          <EmptyState
            title="Nothing recorded yet"
            detail={`Cash flows, valuation versions${readsNotes ? ', capital notices and notes' : ' and capital notices'} for this position appear here as they happen.`}
          />
        ) : (
          <ol className="pb-list pb-deal-timeline" aria-label="Activity timeline" tabIndex={-1}>
            {shown.map((e) => (
              <li key={e.key}>
                <time className="pb-deal-timeline-date" dateTime={e.date}>
                  {formatDate(e.date)}
                </time>
                {e.interaction === undefined || page === undefined ? (
                  <>
                    <span className="pb-deal-timeline-kind">{e.kind}</span>
                    <span className="pb-deal-timeline-text">{e.text}</span>
                  </>
                ) : (
                  <>
                    <span className="pb-deal-timeline-kind">{KIND_WORDS[e.interaction.type]}</span>
                    <div className="pb-deal-timeline-text">
                      <InteractionText
                        item={e.interaction}
                        about={about}
                        page={page}
                        onSaid={log.record}
                        onCorrect={setCorrecting}
                      />
                    </div>
                  </>
                )}
              </li>
            ))}
          </ol>
        )}
        {page === undefined ? null : (
          <Correction
            note={correcting}
            onClosed={() => setCorrecting(null)}
            about={about}
            page={page}
            onSaid={log.record}
          />
        )}
        {entries.length > TIMELINE_LIMIT ? (
          <p className="pb-meta pb-deal-note">
            Showing the latest {TIMELINE_LIMIT} of {entries.length} entries.
          </p>
        ) : null}
        {notices.isPending ? (
          <div className="pb-deal-gap">
            <RowsSkeleton rows={2} label="Loading capital notices" />
          </div>
        ) : null}
        {notes.isLoadingError ? (
          <div className="pb-deal-gap">
            <UnavailableState
              inline
              error={notes.error}
              subject="The notes"
              errorTitle="The notes on calls and meetings could not load"
              testId="deal-timeline-notes-unavailable"
            />
          </div>
        ) : null}
        {notices.isLoadingError ? (
          <div className="pb-deal-gap">
            <UnavailableState
              inline
              error={notices.error}
              subject="Capital notices"
              notReady={{
                title: 'Capital notices are not in this timeline yet',
                detail: 'The timeline shows cash flows and valuation versions only.',
              }}
              forbidden={{
                title: 'Capital notices are not visible to your role',
                detail: 'The timeline shows cash flows and valuation versions only.',
              }}
              testId="deal-timeline-notices-unavailable"
            />
          </div>
        ) : null}
      </Card>
      <AuditCard id={id} />
    </>
  );
}

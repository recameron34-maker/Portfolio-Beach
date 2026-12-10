import type { ReactNode } from 'react';
import { Link } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import type { SponsorContact, SponsorInteraction } from '@pb/contracts';
import { ApiError } from '../../api/client.js';
import { sponsorContactsQuery, sponsorInteractionsQuery } from '../../app/queries.js';
import { UnavailableState } from '../../components/UnavailableState.js';
import {
  AiDraftBadge,
  Card,
  EmptyLine,
  EmptyState,
  NumCell,
  RowsSkeleton,
  SectionHeader,
  Subhead,
  TableWrap,
} from '../../components/ui.js';
import { formatDate, joinList, MISSING, plural } from '../../lib/format.js';
import './sponsors.css';

/*
 * Contacts and interactions of a sponsor (docs/04 M6): the people on record and the captured
 * history, newest first. A summary is a draft an assistant wrote and nobody approved, so each one
 * carries the draft mark (docs/06 section 2). No subject and no message text exists to show: the
 * record holds neither (rule 4). The Sponsors page shows both lists in full; the deal's Sponsor
 * tab shows them in brief.
 */

/** What M6 still owes, said once wherever the lists show. */
export const RELATIONSHIPS_LATER =
  'The relationship score, warm paths, cooling alerts and coverage are not built in this version.';

/** How many interactions the deal's Sponsor tab shows before it points to the sponsor page. */
const BRIEF_INTERACTIONS = 3;

const TYPE_LABELS: Record<SponsorInteraction['type'], string> = {
  email: 'Email',
  meeting: 'Meeting',
  call: 'Call',
  event: 'Event',
};

/** The calendar date (UTC) of a timestamp, the part formatDate reads. */
const dateOf = (at: string): string => at.slice(0, 10);

const forbidden = (error: unknown): boolean => error instanceof ApiError && error.status === 403;

function ContactsTable({
  contacts,
  brief,
}: {
  contacts: SponsorContact[];
  brief: boolean;
}): ReactNode {
  return (
    <TableWrap label="Contacts">
      <table className="pb-table" aria-label="Contacts">
        <thead>
          <tr>
            <th>Name</th>
            <th>Title</th>
            {brief ? null : <th>Email</th>}
            {brief ? null : <th className="num">Interactions</th>}
            <th className="num">Last interaction</th>
          </tr>
        </thead>
        <tbody>
          {contacts.map((c) => (
            <tr key={c.id}>
              <td className="pb-nowrap">{c.fullName}</td>
              <td>{c.title ?? MISSING}</td>
              {brief ? null : <td>{c.email}</td>}
              {brief ? null : <NumCell>{String(c.interactions)}</NumCell>}
              <NumCell>
                {c.lastInteractionAt === null ? MISSING : formatDate(dateOf(c.lastInteractionAt))}
              </NumCell>
            </tr>
          ))}
        </tbody>
      </table>
    </TableWrap>
  );
}

/** Who was on it: the sponsor's people, then ours. */
function peopleLine(i: SponsorInteraction): string {
  const theirs = joinList(i.contacts.map((c) => c.fullName));
  const ours = joinList(i.colleagues);
  if (theirs === '') return ours === '' ? 'Nobody named' : ours;
  return ours === '' ? theirs : `${theirs}, with ${ours}`;
}

function Timeline({ items, label }: { items: SponsorInteraction[]; label: string }): ReactNode {
  return (
    <ol className="pb-list pb-sponsors-timeline" aria-label={label}>
      {items.map((i) => (
        <li key={i.id}>
          <time className="pb-sponsors-timeline-date" dateTime={dateOf(i.occurredAt)}>
            {formatDate(dateOf(i.occurredAt))}
          </time>
          <span className="pb-sponsors-timeline-kind">{TYPE_LABELS[i.type]}</span>
          <div className="pb-sponsors-timeline-text">
            <p className="pb-sponsors-timeline-people">{peopleLine(i)}</p>
            {i.aiSummary === null ? (
              <p className="pb-meta">No summary on record</p>
            ) : (
              <p className="pb-sponsors-timeline-summary">
                {i.aiSummary}
                <AiDraftBadge />
              </p>
            )}
            <p className="pb-sponsors-timeline-source">From {i.capturedBy}&apos;s mailbox</p>
          </div>
        </li>
      ))}
    </ol>
  );
}

function Later(): ReactNode {
  return (
    <p className="pb-note pb-sponsors-later" data-testid="sponsor-relationship-later">
      {RELATIONSHIPS_LATER}
    </p>
  );
}

/**
 * The contacts and the interaction timeline of one sponsor. A role that reads no personal data
 * (the API answers it 403) is told once who does; a list that fails on its own says so in its
 * place and leaves the other standing.
 */
export function SponsorRelationships({
  sponsorId,
  brief = false,
}: {
  sponsorId: string;
  brief?: boolean;
}): ReactNode {
  const contacts = useQuery(sponsorContactsQuery(sponsorId));
  const interactions = useQuery(sponsorInteractionsQuery(sponsorId));

  if (forbidden(contacts.error) || forbidden(interactions.error)) {
    return (
      <Card testId="sponsor-relationship">
        <SectionHeader>Contacts and interactions</SectionHeader>
        <EmptyState
          title="Contacts and interactions: not visible to your role"
          detail="They hold personal data, so the deal team, approvers, operations and the auditor read them."
        />
        <Later />
      </Card>
    );
  }

  const people = contacts.isPending ? (
    <RowsSkeleton rows={3} label="Loading contacts" />
  ) : contacts.isError ? (
    <UnavailableState
      inline
      error={contacts.error}
      subject="The contacts"
      errorTitle="The contacts could not load"
      testId="sponsor-contacts-unavailable"
    />
  ) : contacts.data.items.length === 0 ? (
    <EmptyLine
      testId="sponsor-contacts-empty"
      title="No contacts on record"
      detail="Operations and the deal team record the people at a sponsor."
    />
  ) : (
    <ContactsTable contacts={contacts.data.items} brief={brief} />
  );

  const all = interactions.data?.items ?? [];
  const shown = brief ? all.slice(0, BRIEF_INTERACTIONS) : all;
  const older = (interactions.data?.nextCursor ?? null) !== null;
  const history = interactions.isPending ? (
    <RowsSkeleton rows={3} label="Loading interactions" />
  ) : interactions.isError ? (
    <UnavailableState
      inline
      error={interactions.error}
      subject="The interactions"
      errorTitle="The interactions could not load"
      testId="sponsor-interactions-unavailable"
    />
  ) : all.length === 0 ? (
    <EmptyLine
      testId="sponsor-interactions-empty"
      title="No interactions captured"
      detail="A message with one of the contacts above appears here once a colleague who opted in captures it."
    />
  ) : (
    <>
      <Timeline items={shown} label={brief ? 'Latest interactions' : 'Interactions'} />
      {brief && all.length > shown.length ? (
        <p className="pb-meta pb-sponsors-more" data-testid="sponsor-interactions-more">
          The latest {shown.length} of {all.length}
          {older ? ' or more' : ''} interactions.{' '}
          <Link to="/sponsors/$id" params={{ id: sponsorId }}>
            All of them on the sponsor page
          </Link>
        </p>
      ) : !brief && older ? (
        <p className="pb-meta pb-sponsors-more" data-testid="sponsor-interactions-more">
          The latest {plural(all.length, 'interaction')} are listed; older ones are not shown on
          this page.
        </p>
      ) : null}
    </>
  );

  const drafts = 'Summaries are drafts an assistant wrote; no message text is kept';
  if (brief) {
    return (
      <Card testId="sponsor-relationship">
        <SectionHeader aside={all.length > 0 ? drafts : undefined}>
          Contacts and interactions
        </SectionHeader>
        {people}
        <Subhead>Latest interactions</Subhead>
        {history}
        <Later />
      </Card>
    );
  }
  return (
    <>
      <Card testId="sponsor-contacts">
        <SectionHeader
          aside={
            contacts.data !== undefined && contacts.data.items.length > 0
              ? plural(contacts.data.items.length, 'contact')
              : undefined
          }
        >
          Contacts
        </SectionHeader>
        {people}
      </Card>
      <Card testId="sponsor-interactions">
        <SectionHeader aside={all.length > 0 ? drafts : undefined}>Interactions</SectionHeader>
        {history}
        <Later />
      </Card>
    </>
  );
}

import type { ReactNode } from 'react';
import { Link } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import type { SponsorContact, SponsorInteraction } from '@pb/contracts';
import { ApiError } from '../../api/client.js';
import { privateMode } from '../../app/env.js';
import { sponsorContactsQuery, sponsorInteractionsQuery } from '../../app/queries.js';
import { TablesOf } from '../../components/DownloadTable.js';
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
import { tableFile } from '../../lib/table-file.js';
import type { FileColumn } from '../../lib/table-file.js';
import { useActionLog } from '../../lib/workflow.js';
import { RecordButton, RecordResult } from '../book/RecordButton.js';
import './sponsors.css';

/*
 * Contacts and interactions of a sponsor (docs/04 M6): the people on record and the captured
 * history, newest first. A summary is a draft an assistant wrote and nobody approved, so each one
 * carries the draft mark (docs/06 section 2). No subject and no message text exists to show: the
 * record holds neither (rule 4). The Sponsors page shows both lists in full; the deal's Sponsor
 * tab shows them in brief. The private portal has no mailbox to capture from, so it shows the
 * people alone.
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
  const address = privateMode || !brief;
  const columns: readonly FileColumn<SponsorContact>[] = [
    ['Name', 'text', (c) => c.fullName],
    ['Title', 'text', (c) => c.title],
    ...(address ? [['Email', 'text', (c: SponsorContact) => c.email] as const] : []),
    ...(privateMode || brief
      ? []
      : [['Interactions', 'count', (c: SponsorContact) => c.interactions] as const]),
    ...(privateMode
      ? []
      : [
          [
            'Last interaction',
            'day',
            (c: SponsorContact) => c.lastInteractionAt && dateOf(c.lastInteractionAt),
          ] as const,
        ]),
  ];
  return (
    <TableWrap label="Contacts" file={tableFile('sponsor.contacts', columns, contacts)}>
      <table className="pb-table" aria-label="Contacts">
        <thead>
          <tr>
            <th>Name</th>
            <th>Title</th>
            {address ? <th>Email</th> : null}
            {privateMode || brief ? null : <th className="num">Interactions</th>}
            {privateMode ? null : <th className="num">Last interaction</th>}
          </tr>
        </thead>
        <tbody>
          {contacts.map((c) => (
            <tr key={c.id}>
              <td className="pb-nowrap">{c.fullName}</td>
              <td>{c.title ?? MISSING}</td>
              {address ? <td>{c.email}</td> : null}
              {privateMode || brief ? null : <NumCell>{String(c.interactions)}</NumCell>}
              {privateMode ? null : (
                <NumCell>
                  {c.lastInteractionAt === null ? MISSING : formatDate(dateOf(c.lastInteractionAt))}
                </NumCell>
              )}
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

interface SponsorName {
  id: string;
  name: string;
}

/** The people at the sponsor: the list, or what stands in its place. */
function Contacts({ sponsor, brief }: { sponsor: SponsorName; brief: boolean }): ReactNode {
  const contacts = useQuery(sponsorContactsQuery(sponsor.id));
  if (contacts.isPending) return <RowsSkeleton rows={3} label="Loading contacts" />;
  if (contacts.isError)
    return (
      <UnavailableState
        inline
        error={contacts.error}
        subject="The contacts"
        errorTitle="The contacts could not load"
        testId="sponsor-contacts-unavailable"
      />
    );
  if (contacts.data.items.length === 0)
    return (
      <EmptyLine
        testId="sponsor-contacts-empty"
        title="No contacts on record"
        detail={
          privateMode
            ? 'The people at a sponsor are added here, under Records or with a sheet of contacts.'
            : 'Operations and the deal team record the people at a sponsor.'
        }
      />
    );
  return (
    <TablesOf {...sponsor}>
      <ContactsTable contacts={contacts.data.items} brief={brief} />
    </TablesOf>
  );
}

/** The card of the people, with the way to add one for those who keep the records. */
function ContactsCard({ sponsor, brief }: { sponsor: SponsorName; brief: boolean }): ReactNode {
  const contacts = useQuery(sponsorContactsQuery(sponsor.id));
  const log = useActionLog();
  const count = contacts.data?.items.length ?? 0;
  return (
    <Card testId="sponsor-contacts">
      <SectionHeader
        aside={count > 0 ? plural(count, 'contact') : undefined}
        actions={
          <RecordButton
            kind="contact"
            fixed={{ sponsor: sponsor.name }}
            about={sponsor.name}
            onSaid={log.record}
          />
        }
      >
        Contacts
      </SectionHeader>
      <RecordResult log={log} />
      <Contacts sponsor={sponsor} brief={brief} />
    </Card>
  );
}

/**
 * The contacts and the interaction timeline of one sponsor. A role that reads no personal data
 * (the API answers it 403) is told once who does; a list that fails on its own says so in its
 * place and leaves the other standing.
 */
export function SponsorRelationships({
  sponsor,
  brief = false,
}: {
  sponsor: SponsorName;
  brief?: boolean;
}): ReactNode {
  const contacts = useQuery(sponsorContactsQuery(sponsor.id));
  const interactions = useQuery({ ...sponsorInteractionsQuery(sponsor.id), enabled: !privateMode });

  if (forbidden(contacts.error) || forbidden(interactions.error)) {
    const what = privateMode ? 'Contacts' : 'Contacts and interactions';
    return (
      <Card testId="sponsor-relationship">
        <SectionHeader>{what}</SectionHeader>
        <EmptyState
          title={`${what}: not visible to your role`}
          detail={
            privateMode
              ? 'They hold personal data, so the owner, editors and reviewers read them.'
              : 'They hold personal data, so the deal team, approvers, operations and the auditor read them.'
          }
        />
        {privateMode ? null : <Later />}
      </Card>
    );
  }
  if (privateMode) return <ContactsCard sponsor={sponsor} brief={brief} />;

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
          <Link to="/sponsors/$id" params={{ id: sponsor.id }}>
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
        <Contacts sponsor={sponsor} brief />
        <Subhead>Latest interactions</Subhead>
        {history}
        <Later />
      </Card>
    );
  }
  return (
    <>
      <ContactsCard sponsor={sponsor} brief={false} />
      <Card testId="sponsor-interactions">
        <SectionHeader aside={all.length > 0 ? drafts : undefined}>Interactions</SectionHeader>
        {history}
        <Later />
      </Card>
    </>
  );
}

import type { ReactNode } from 'react';
import { Link } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import type { SponsorContact, SponsorInteractionPage } from '@pb/contracts';
import { ApiError } from '../../api/client.js';
import { privateMode } from '../../app/env.js';
import { interactionsQuery, sponsorContactsQuery } from '../../app/queries.js';
import { UnavailableState } from '../../components/UnavailableState.js';
import { ActionStatus } from '../../components/WorkflowActions.js';
import {
  Card,
  EmptyLine,
  EmptyState,
  NumCell,
  RowsSkeleton,
  SectionHeader,
  Subhead,
  TableWrap,
} from '../../components/ui.js';
import { formatDate, MISSING, plural } from '../../lib/format.js';
import { useActionLog } from '../../lib/workflow.js';
import type { ActionLog } from '../../lib/workflow.js';
import { RecordButton, RecordResult } from '../book/RecordButton.js';
import { AddNote } from '../notes/AddNote.js';
import { useWriter } from '../notes/api.js';
import type { NoteAbout } from '../notes/api.js';
import { InteractionList } from '../notes/Interactions.js';
import { dayOf } from '../notes/notes.js';
import { NOTES_TITLE } from '../notes/NotesCard.js';
import './sponsors.css';

/*
 * Contacts and interactions of a sponsor (docs/04 M6): the people on record, and what was written
 * down about a call or a meeting beside what was captured from a mailbox, newest first. The
 * Sponsors page shows both lists in full; the deal's Sponsor tab shows them in brief. The private
 * portal has no mailbox to capture from, so its lists hold what people write down, and it says
 * nothing of messages.
 */

/** What M6 still owes, said once wherever the lists show. */
export const RELATIONSHIPS_LATER =
  'The relationship score, warm paths, cooling alerts and coverage are not built in this version.';

/** How many interactions the deal's Sponsor tab shows before it points to the sponsor page. */
const BRIEF_INTERACTIONS = 3;

const WORDS = privateMode
  ? {
      both: 'Contacts and notes',
      readers: 'They hold personal data, so the owner, editors and reviewers read them.',
      noContacts:
        'The people at a sponsor are added here, under Records or with a sheet of contacts.',
      list: NOTES_TITLE,
      latest: 'Latest notes',
      one: 'note',
      none: {
        title: 'Nothing written down yet',
        detail: 'Who was there, what was said and what comes next stands here once it is added.',
      },
    }
  : {
      both: 'Contacts and interactions',
      readers:
        'They hold personal data, so the deal team, approvers, operations and the auditor read them.',
      noContacts: 'Operations and the deal team record the people at a sponsor.',
      list: 'Interactions',
      latest: 'Latest interactions',
      one: 'interaction',
      none: {
        title: 'No interactions on record',
        detail:
          'A call, a meeting or a note appears here once somebody writes it down, and a message with one of the contacts once a colleague who opted in captures it.',
      },
    };

/** What each sponsor's page has beside the figures, as the directory says it. */
export const RELATIONSHIPS = WORDS.both;

const forbidden = (error: unknown): boolean => error instanceof ApiError && error.status === 403;

/** What both lists need: whose they are, what a note goes on, and where the page says what came of it. */
interface OfSponsor {
  about: NoteAbout;
  page: SponsorInteractionPage | undefined;
  onSaid: ActionLog['record'];
}

function ContactsTable({
  contacts,
  brief,
  ...of
}: OfSponsor & { contacts: SponsorContact[]; brief: boolean }): ReactNode {
  const writes = useWriter(of.page?.people) !== null && !brief;
  const address = privateMode || !brief;
  const counts = !privateMode && !brief;
  return (
    <TableWrap label="Contacts">
      <table className="pb-table" aria-label="Contacts">
        <thead>
          <tr>
            <th>Name</th>
            <th>Title</th>
            {address ? <th>Email</th> : null}
            {counts ? <th className="num">Interactions</th> : null}
            <th className="num">Last contact</th>
            {writes ? (
              <th>
                <span className="pb-visually-hidden">Add a note</span>
              </th>
            ) : null}
          </tr>
        </thead>
        <tbody>
          {contacts.map((c) => (
            <tr key={c.id}>
              <td className="pb-nowrap">{c.fullName}</td>
              <td>{c.title ?? MISSING}</td>
              {address ? <td>{c.email}</td> : null}
              {counts ? <NumCell>{String(c.interactions)}</NumCell> : null}
              <NumCell>
                {c.lastInteractionAt === null ? MISSING : formatDate(dayOf(c.lastInteractionAt))}
              </NumCell>
              {writes ? (
                <td className="pb-col-fit">
                  <AddNote {...of} contact={c} />
                </td>
              ) : null}
            </tr>
          ))}
        </tbody>
      </table>
    </TableWrap>
  );
}

function Later(): ReactNode {
  return privateMode ? null : (
    <p className="pb-note pb-sponsors-later" data-testid="sponsor-relationship-later">
      {RELATIONSHIPS_LATER}
    </p>
  );
}

/** The people at the sponsor: the list, or what stands in its place. */
function Contacts({ brief, ...of }: OfSponsor & { brief: boolean }): ReactNode {
  const contacts = useQuery(sponsorContactsQuery(of.about.id));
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
        detail={WORDS.noContacts}
      />
    );
  return <ContactsTable contacts={contacts.data.items} brief={brief} {...of} />;
}

/** The interactions: the list, or what stands in its place, and how much of it is shown. */
function Interactions({ about, brief, onSaid }: OfSponsor & { brief: boolean }): ReactNode {
  const interactions = useQuery(interactionsQuery('sponsor', about.id));
  if (interactions.isPending)
    return <RowsSkeleton rows={3} label={`Loading ${WORDS.list.toLowerCase()}`} />;
  if (interactions.isError)
    return (
      <UnavailableState
        inline
        error={interactions.error}
        subject={`The ${WORDS.one}s`}
        errorTitle={`The ${WORDS.one}s could not load`}
        testId="sponsor-interactions-unavailable"
      />
    );
  const all = interactions.data.items;
  if (all.length === 0) return <EmptyLine testId="sponsor-interactions-empty" {...WORDS.none} />;
  const shown = brief ? all.slice(0, BRIEF_INTERACTIONS) : all;
  const older = interactions.data.nextCursor !== null;
  return (
    <>
      <InteractionList
        items={shown}
        label={brief ? WORDS.latest : WORDS.list}
        about={about}
        page={interactions.data}
        onSaid={onSaid}
      />
      {brief && all.length > shown.length ? (
        <p className="pb-meta pb-sponsors-more" data-testid="sponsor-interactions-more">
          The latest {shown.length} of {all.length}
          {older ? ' or more' : ''} {WORDS.one}s.{' '}
          <Link to="/sponsors/$id" params={{ id: about.id }}>
            All of them on the sponsor page
          </Link>
        </p>
      ) : !brief && older ? (
        <p className="pb-meta pb-sponsors-more" data-testid="sponsor-interactions-more">
          The latest {plural(all.length, WORDS.one)} are listed; older ones are not shown on this
          page.
        </p>
      ) : null}
    </>
  );
}

/** The way to add one of the people, for those who keep the records. */
function AddContact({ about, onSaid }: Pick<OfSponsor, 'about' | 'onSaid'>): ReactNode {
  return (
    <RecordButton
      kind="contact"
      fixed={{ sponsor: about.name }}
      about={about.name}
      onSaid={onSaid}
    />
  );
}

/**
 * The contacts and the interactions of one sponsor. A role that reads no personal data (the API
 * answers it 403) is told once who does; a list that fails on its own says so in its place and
 * leaves the other standing.
 */
export function SponsorRelationships({
  sponsor,
  brief = false,
}: {
  sponsor: { id: string; name: string };
  brief?: boolean;
}): ReactNode {
  const contacts = useQuery(sponsorContactsQuery(sponsor.id));
  const interactions = useQuery(interactionsQuery('sponsor', sponsor.id));
  const people = useActionLog();
  const history = useActionLog();

  if (forbidden(contacts.error) || forbidden(interactions.error))
    return (
      <Card testId="sponsor-relationship">
        <SectionHeader>{WORDS.both}</SectionHeader>
        <EmptyState title={`${WORDS.both}: not visible to your role`} detail={WORDS.readers} />
        <Later />
      </Card>
    );

  const about: NoteAbout = { kind: 'sponsor', id: sponsor.id, name: sponsor.name, sponsor };
  const page = interactions.data;
  const drafts =
    page?.items.some(({ aiSummary }) => aiSummary !== null) === true
      ? 'Summaries are drafts an assistant wrote; no message text is kept'
      : undefined;
  if (brief) {
    const of: OfSponsor = { about, page, onSaid: history.record };
    return (
      <Card testId="sponsor-relationship">
        <SectionHeader
          aside={drafts}
          actions={
            <>
              <AddContact {...of} />
              <AddNote {...of} />
            </>
          }
        >
          {WORDS.both}
        </SectionHeader>
        <ActionStatus latest={history.latest} testId="sponsor-relationship-status" />
        <Contacts {...of} brief />
        <Subhead>{WORDS.latest}</Subhead>
        <Interactions {...of} brief />
        <Later />
      </Card>
    );
  }
  const count = contacts.data?.items.length ?? 0;
  const ofPeople: OfSponsor = { about, page, onSaid: people.record };
  const ofHistory: OfSponsor = { about, page, onSaid: history.record };
  return (
    <>
      <Card testId="sponsor-contacts">
        <SectionHeader
          aside={count > 0 ? plural(count, 'contact') : undefined}
          actions={<AddContact {...ofPeople} />}
        >
          Contacts
        </SectionHeader>
        <RecordResult log={people} />
        <Contacts {...ofPeople} brief={false} />
      </Card>
      <Card testId="sponsor-interactions">
        <SectionHeader aside={drafts} actions={<AddNote {...ofHistory} />}>
          {WORDS.list}
        </SectionHeader>
        <ActionStatus latest={history.latest} testId="sponsor-interactions-status" />
        <Interactions {...ofHistory} brief={false} />
        <Later />
      </Card>
    </>
  );
}

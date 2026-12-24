import { useEffect, useId, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Button, Checkbox, Dropdown, Label, Option, Textarea } from '@fluentui/react-components';
import type { LateDocuments } from '@pb/contracts';
import { paperOf, paperWords, reminderText } from '@pb/workflows';
import { ApiError } from '../../api/client.js';
import { describeActionError, useRecordReminder } from '../../app/mutations.js';
import { expectedDocumentsQuery, lateDocumentsQuery } from '../../app/queries.js';
import { UnavailableState } from '../../components/UnavailableState.js';
import { Badge, Card, EmptyState, RowsSkeleton, SectionHeader } from '../../components/ui.js';
import { ActionStatus } from '../../components/WorkflowActions.js';
import { dayHere } from '../../lib/day.js';
import { formatDate, plural } from '../../lib/format.js';
import { expectedStatusTone } from '../../lib/states.js';
import { resultSuffix, useActionLog } from '../../lib/workflow.js';
import type { ActionLog } from '../../lib/workflow.js';
import { goTo } from '../book/row-views.js';
import { ageTitle, expectedWord, hadBeforeText, mailLink } from './documents.js';

type Manager = LateDocuments['managers'][number];

const NOBODY = '';

/**
 * The reminder to one manager: whom it is for, which papers, and the text made of them. The person
 * copies it or opens it in their own mail program and sends it there; here they record that they did.
 */
function Reminder({
  manager,
  from,
  today,
  log,
  onDone,
}: {
  manager: Manager;
  from: string;
  /** The day it is sent on: today. */
  today: string;
  log: ActionLog;
  onDone: () => void;
}): ReactNode {
  const contactId = useId();
  const textId = useId();
  const [to, setTo] = useState(manager.contacts[0]?.id ?? NOBODY);
  const [left, setLeft] = useState<ReadonlySet<string>>(new Set());
  const [copied, setCopied] = useState(false);
  const recorder = useRecordReminder();
  const contact = manager.contacts.find(({ id }) => id === to);
  const asked = manager.items.filter(({ id }) => !left.has(id));
  const text = reminderText({ to: contact?.fullName ?? null, from, lines: asked.map(paperOf) });
  const link = mailLink({ to: contact?.email ?? null, ...text });
  const none = asked.length === 0;

  const record = (): void => {
    recorder.mutate(
      {
        sponsorId: manager.sponsorId,
        contactId: contact?.id ?? null,
        lines: asked.map(({ id }) => id),
        sentOn: today,
      },
      {
        onSuccess: ({ recorded }) => {
          log.record(
            'good',
            `Recorded: ${manager.sponsorName} was asked for ${plural(recorded, 'document')} ${resultSuffix()}`,
          );
          onDone();
        },
        onError: (error) => {
          // A reminder has no state: the API's own sentence says which paper is not late, or not theirs.
          const why =
            error instanceof ApiError && error.status === 409
              ? error.problem.detail
              : describeActionError(error);
          log.record('bad', `Record the reminder: ${why}`);
        },
      },
    );
  };

  return (
    <div className="pb-late-reminder" data-testid="late-reminder">
      <div className="pb-field">
        <Label htmlFor={contactId}>Contact</Label>
        <Dropdown
          id={contactId}
          className="pb-documents-filter"
          value={contact === undefined ? 'Nobody by name' : contact.fullName}
          selectedOptions={[to]}
          onOptionSelect={(_e, d) => setTo(d.optionValue ?? NOBODY)}
        >
          {manager.contacts.map(({ id, fullName, title }) => (
            <Option key={id} value={id} text={fullName}>
              {title === null ? fullName : `${fullName}, ${title}`}
            </Option>
          ))}
          <Option value={NOBODY}>Nobody by name</Option>
        </Dropdown>
        {manager.contacts.length === 0 ? (
          <p className="pb-meta">No contact of this manager is on record yet.</p>
        ) : null}
      </div>
      <fieldset className="pb-late-papers">
        <legend>Ask for</legend>
        {manager.items.map((row) => (
          <Checkbox
            key={row.id}
            checked={!left.has(row.id)}
            label={paperWords(paperOf(row))}
            onChange={() =>
              setLeft((before) => {
                const next = new Set(before);
                if (!next.delete(row.id)) next.add(row.id);
                return next;
              })
            }
          />
        ))}
      </fieldset>
      <div className="pb-field">
        <Label htmlFor={textId}>{none ? 'Text' : `Text, subject "${text.subject}"`}</Label>
        <Textarea
          id={textId}
          className="pb-late-text"
          readOnly
          rows={Math.min(18, 9 + asked.length)}
          value={none ? 'Choose at least one document.' : text.body}
        />
      </div>
      <div className="pb-actions">
        <Button
          size="small"
          disabledFocusable={none}
          onClick={() =>
            void navigator.clipboard.writeText(text.body).then(
              () => setCopied(true),
              () => setCopied(false),
            )
          }
        >
          {copied ? 'Copied' : 'Copy the text'}
        </Button>
        {none || link === null ? null : (
          <Button size="small" as="a" href={link}>
            Open in your mail program
          </Button>
        )}
        <Button
          size="small"
          appearance="primary"
          disabledFocusable={none || recorder.isPending}
          onClick={record}
        >
          Record that you sent it
        </Button>
        <Button size="small" appearance="subtle" onClick={onDone}>
          Close
        </Button>
      </div>
      <p className="pb-meta">
        Nothing is sent from here.
        {link === null && !none
          ? ' The text is too long to hand to a mail program: copy it instead.'
          : ''}
      </p>
    </div>
  );
}

function ManagerRow({
  manager,
  from,
  today,
  log,
  named,
}: {
  manager: Manager;
  from: string;
  today: string;
  log: ActionLog;
  /** The address names this manager: the page comes out at the reminder to them. */
  named: boolean;
}): ReactNode {
  const [open, setOpen] = useState(named);
  const row = useRef<HTMLLIElement>(null);
  useEffect(() => {
    if (named) goTo(row.current);
  }, [named]);
  const last = manager.items
    .flatMap(({ reminded }) => reminded ?? [])
    .toSorted((a, b) => (a.on < b.on ? 1 : -1))[0];
  return (
    <li className="pb-late-manager" data-testid="late-manager" ref={row} tabIndex={-1}>
      <div className="pb-late-head">
        <h3>{manager.sponsorName}</h3>
        <span className="pb-meta">
          {plural(manager.items.length, 'document')}
          {last === undefined ? '' : `, last asked ${formatDate(last.on)} by ${last.by}`}
        </span>
        {open ? null : (
          <Button size="small" onClick={() => setOpen(true)}>
            Write a reminder
            <span className="pb-visually-hidden"> to {manager.sponsorName}</span>
          </Button>
        )}
      </div>
      {open ? (
        <Reminder
          manager={manager}
          from={from}
          today={today}
          log={log}
          onDone={() => setOpen(false)}
        />
      ) : (
        <ul className="pb-late-lines">
          {manager.items.map((row) => (
            <li key={row.id}>
              <span>{paperWords(paperOf(row))}</span>
              <span className="pb-late-standing">
                <Badge tone={expectedStatusTone(row.status)}>{expectedWord(row.status)}</Badge>
                <span className="pb-meta">{ageTitle(row)}</span>
              </span>
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}

/**
 * What is late, by the manager to ask (decision 0041 D32), for the people who chase it: the
 * longest wait first, each with a reminder made of the names, periods and days on record.
 */
export function LateByManager({
  from,
  named,
}: {
  from: string;
  /** The manager the page was opened for, by id. */
  named: string | null;
}): ReactNode {
  const q = useQuery(lateDocumentsQuery);
  const log = useActionLog();
  const { data: tracker } = useQuery(expectedDocumentsQuery());
  const late = q.data?.managers.flatMap(({ items }) => items) ?? [];
  const count = late.length;
  const followedFrom = tracker?.followedFrom ?? null;
  return (
    <Card testId="late-card">
      <SectionHeader aside={count === 0 ? undefined : plural(count, 'document')}>
        Late, by manager
      </SectionHeader>
      {q.isPending ? (
        <RowsSkeleton rows={3} label="Loading what is late" />
      ) : q.isLoadingError ? (
        <UnavailableState inline error={q.error} subject="What is late" testId="late-unavailable" />
      ) : q.data === undefined || count === 0 ? (
        <EmptyState
          title="Nothing is late"
          detail="A document stands here once it is late, under the manager to ask for it."
          testId="late-empty"
        />
      ) : (
        <>
          {followedFrom !== null && late.some(({ periodEnd }) => periodEnd <= followedFrom) ? (
            <p className="pb-meta">{hadBeforeText(followedFrom)}</p>
          ) : null}
          <ul className="pb-late-managers">
            {q.data.managers.map((manager) => (
              <ManagerRow
                key={manager.sponsorId}
                manager={manager}
                from={from}
                today={dayHere(q.data.asOf)}
                log={log}
                named={manager.sponsorId === named}
              />
            ))}
          </ul>
        </>
      )}
      <ActionStatus latest={log.latest} testId="late-action-status" />
    </Card>
  );
}

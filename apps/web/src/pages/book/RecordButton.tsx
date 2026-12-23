import { useState } from 'react';
import type { ReactNode } from 'react';
import { Button } from '@fluentui/react-components';
import { Add16Regular, Edit16Regular } from '@fluentui/react-icons';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { BookKind, BookRecord } from '@pb/contracts';
import { BOOK_KIND_SPECS } from '@pb/validation';
import { describeActionError } from '../../app/mutations.js';
import { ActionStatus } from '../../components/WorkflowActions.js';
import type { ActionLog } from '../../lib/workflow.js';
import { oneRecordQuery } from './api.js';
import { lowerFirst } from './book.js';
import { useMay, useMayEnter } from './may.js';
import type { Asks, Facts, Typed } from './record-entry.js';
import { RecordPanel } from './RecordPanel.js';

/**
 * "Add holding" on any page: the one form for a record of the kind, in a side panel over the page.
 * It is there for the roles that enter records, and not in the demo, whose records are its own.
 * What came of it is said by the page, through `onSaid`.
 */
export function RecordButton({
  kind,
  fixed,
  asks,
  begin,
  beginAt,
  about,
  label,
  title,
  primary = false,
  quiet = false,
  onSaid,
}: {
  kind: BookKind;
  /** What the page has settled for the record, by field: the form does not ask for it. */
  fixed?: Facts | undefined;
  /** What the page has to be told besides what the kind needs, by field, with its words for it. */
  asks?: Asks | undefined;
  /** What the page expects the record to hold: the form starts with it, and it can be changed. */
  begin?: Typed | undefined;
  /** The field that is asked for, by key: the form begins there. */
  beginAt?: string | undefined;
  about?: ReactNode;
  label?: string | undefined;
  /** What the form is called, where that is more than "Add" and the kind. */
  title?: string | undefined;
  primary?: boolean;
  /** Without a frame and in one word, for a button in a row of a table that says what it is for. */
  quiet?: boolean;
  onSaid: (tone: 'good' | 'bad', words: string) => void;
}): ReactNode {
  const mayEnter = useMayEnter(kind);
  const [isOpen, setIsOpen] = useState(false);
  if (!mayEnter) return null;
  const words = label ?? `Add ${lowerFirst(BOOK_KIND_SPECS[kind].label)}`;
  return (
    <>
      <Button
        appearance={primary ? 'primary' : quiet ? 'subtle' : 'secondary'}
        size={quiet ? 'small' : 'medium'}
        icon={<Add16Regular />}
        onClick={() => setIsOpen(true)}
        {...(quiet ? { 'aria-label': words } : {})}
      >
        {quiet ? 'Add' : words}
      </Button>
      {isOpen ? (
        <RecordPanel
          kind={kind}
          title={title}
          fixed={fixed}
          asks={asks}
          begin={begin}
          beginAt={beginAt}
          about={about}
          onSaid={onSaid}
          onClosed={() => setIsOpen(false)}
        />
      ) : null}
    </>
  );
}

/**
 * "Edit" on the page of something that has a record: the same form, over what is on record. The
 * page knows which record it is about and not what a form shows of it, so that is read first.
 */
export function EditRecordButton({
  kind,
  id,
  name,
  about,
  beginAt,
  words = 'Edit',
  label,
  quiet = false,
  onSaid,
}: {
  kind: BookKind;
  id: string;
  /** A name the record goes by: the API finds it by that. */
  name: string;
  /** What it is opened for, where the page asks for something. */
  about?: ReactNode;
  /** The field that is asked for, by key: the form begins there. */
  beginAt?: string | undefined;
  /** What the button says, where a page asks for more than a change. */
  words?: string | undefined;
  /** What the button is called for someone who does not see where it stands. */
  label?: string | undefined;
  /** Without a frame, for a button in a row that says what it is for. */
  quiet?: boolean;
  onSaid: (tone: 'good' | 'bad', words: string) => void;
}): ReactNode {
  const mayEnter = useMayEnter(kind);
  const queryClient = useQueryClient();
  const [record, setRecord] = useState<BookRecord | null>(null);
  const find = useMutation({
    // With no connection it fails and says so, and does not wait for one.
    networkMode: 'always',
    // Read anew each time: the form is over what is on record now.
    mutationFn: () => queryClient.fetchQuery({ ...oneRecordQuery(kind, id, name), staleTime: 0 }),
    onSuccess: (found) => {
      if (found === null)
        onSaid('bad', 'This record was not found. Look for it on the Records page.');
      setRecord(found);
    },
    onError: (error) =>
      onSaid('bad', `This record could not be opened. ${describeActionError(error)}`),
  });
  if (!mayEnter) return null;
  return (
    <>
      <Button
        appearance={quiet ? 'subtle' : 'secondary'}
        size={quiet ? 'small' : 'medium'}
        icon={<Edit16Regular />}
        disabledFocusable={find.isPending}
        onClick={() => find.mutate()}
        {...(label === undefined ? {} : { 'aria-label': label })}
      >
        {find.isPending ? 'Opening' : words}
      </Button>
      {record === null ? null : (
        <RecordPanel
          kind={kind}
          record={record}
          about={about}
          beginAt={beginAt}
          onSaid={onSaid}
          onClosed={() => setRecord(null)}
        />
      )}
    </>
  );
}

/** Where a page says what came of its record buttons: on the page of whoever has them. */
export function RecordResult({ log }: { log: ActionLog }): ReactNode {
  return useMay('enter') ? <ActionStatus latest={log.latest} testId="record-status" /> : null;
}

import { useEffect, useId, useState } from 'react';
import type { ReactNode } from 'react';
import { Button, Field as FluentField, Input } from '@fluentui/react-components';
import { useQueryClient } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import type { BookKind, BookRecord } from '@pb/contracts';
import { BOOK_KIND_SPECS } from '@pb/validation';
import { ApiError } from '../../api/client.js';
import { dayOf } from '../../lib/day.js';
import { formatDate } from '../../lib/format.js';
import { isReason, MIN_REASON_LENGTH } from '../../lib/workflow.js';
import { oneRecordQuery, useEnterRecord } from './api.js';
import { lowerFirst, nameKey, saysOf } from './book.js';
import { alsoCalled } from './doubles.js';
import { ToDoubles } from './DoublesLine.js';
import { useIsHere } from './is-here.js';
import { useLeaveQuestion } from './leave-question.js';
import { Origins, ToOrigins } from './Origins.js';
import { usePanelClose } from './panel-close.js';
import {
  enteredWords,
  fieldsShown,
  isTouched,
  namesSaid,
  notEnteredWords,
  readForm,
  refusalOf,
  saysTheSame,
  shownIn,
  standingAt,
  startOf,
} from './record-entry.js';
import type { Asks, Facts, Refusal, SaidNames, Typed } from './record-entry.js';
import { RecordForm } from './RecordForm.js';
import { PanelRefusal, SidePanel } from './SidePanel.js';

const NO_FACTS: Facts = {};
const NOTHING_TYPED: Typed = {};

/** Fields beyond which the panel is wide enough for three beside each other. */
const MANY_FIELDS = 8;

/**
 * Where a record came from. One that was read from a document that is kept leads to it, at the page
 * its figures stand on (SEC-9.4).
 */
function SourceOf({
  record: { source, document },
  mayClose,
}: {
  record: BookRecord;
  mayClose: (() => boolean) | undefined;
}): ReactNode {
  if (document === undefined) return source;
  return (
    <Link
      to="/documents/$id"
      params={{ id: document.id }}
      search={document.page === null ? {} : { page: document.page }}
      onClick={(event) => {
        // The page it opens from goes, and what is typed in the panel with it, but for a new tab.
        const isNewTab = event.ctrlKey || event.metaKey || event.shiftKey;
        if (!isNewTab && mayClose?.() === false) event.preventDefault();
      }}
    >
      {source}
    </Link>
  );
}

/** What a record on record is told by: its sort, where it came from last, when, and what else it goes by. */
export function AboutRecord({
  kind,
  record,
  mayClose,
}: {
  kind: BookKind;
  record: BookRecord;
  /** Asked before a link leaves the page: false keeps the person where they are. */
  mayClose?: (() => boolean) | undefined;
}): ReactNode {
  return (
    <span className="pb-meta-list">
      <span>{BOOK_KIND_SPECS[kind].label}</span>
      {record.source === null ? null : (
        <span>
          <SourceOf record={record} mayClose={mayClose} />
        </span>
      )}
      {record.updatedAt === null ? null : <span>{formatDate(dayOf(record.updatedAt))}</span>}
      {record.otherNames === undefined ? null : <span>{alsoCalled(kind, record.otherNames)}</span>}
    </span>
  );
}

/** Asked at the foot when the person leaves with something typed: it is kept nowhere else. */
export function LeaveQuestion({ onStay }: { onStay: () => void }): ReactNode {
  const close = usePanelClose();
  return (
    <span className="pb-actions">
      <Button appearance="primary" autoFocus onClick={onStay}>
        Keep typing
      </Button>
      <Button onClick={close}>Close without saving</Button>
    </span>
  );
}

export function FormCommands({
  formId,
  label,
  pending,
  mayClose,
  onAsTyped,
}: {
  formId: string;
  label: string;
  pending: boolean;
  mayClose: () => boolean;
  /** Saves what looks like a slip as it was typed. The form's own button asks about it again. */
  onAsTyped?: ((close: () => void) => void) | undefined;
}): ReactNode {
  const close = usePanelClose();
  return (
    <span className="pb-actions">
      <Button appearance="primary" type="submit" form={formId} disabledFocusable={pending}>
        {label}
      </Button>
      {onAsTyped === undefined ? null : (
        <Button disabledFocusable={pending} onClick={() => onAsTyped(close)}>
          Save it as typed
        </Button>
      )}
      <Button
        onClick={() => {
          if (mayClose()) close();
        }}
      >
        Cancel
      </Button>
    </span>
  );
}

/** The form, with the way to close the panel it stands in once it is sent. */
function PanelForm({
  onSubmit,
  ...form
}: Omit<Parameters<typeof RecordForm>[0], 'onSubmit'> & {
  onSubmit: (close: () => void) => void;
}): ReactNode {
  const close = usePanelClose();
  return <RecordForm {...form} onSubmit={() => onSubmit(close)} />;
}

/**
 * One record added or changed in a side panel (decision 0041, D6). The page it opens from stays
 * where it was; what came of it is said there, through `onSaid`. What the API refuses is said
 * here, each part beside its field, and nothing typed is lost to it.
 */
export function RecordPanel({
  kind,
  title: name,
  record: opened = null,
  fixed = NO_FACTS,
  asks,
  begin = NOTHING_TYPED,
  beginAt,
  about,
  onSaid,
  onClosed,
}: {
  kind: BookKind;
  /** What adding this one is called where it opens from, in the place of "Add cash flow". */
  title?: string | undefined;
  /** The record to change; left out for a new one. */
  record?: BookRecord | null | undefined;
  /** What the page it opens from has settled for a new record: not asked, and sent with the rest. */
  fixed?: Facts | undefined;
  /** What that page has to be told besides what the kind needs, with its words for it. */
  asks?: Asks | undefined;
  /** What a new record most likely holds: it stands in the form, to be left or changed. */
  begin?: Typed | undefined;
  /** The field it is opened for, by key. */
  beginAt?: string | undefined;
  /**
   * What a new record is for, in the place of what the kind says of itself; what one on record is
   * opened for, under what it is told by.
   */
  about?: ReactNode;
  onSaid: (tone: 'good' | 'bad', words: string) => void;
  onClosed: () => void;
}): ReactNode {
  const formId = useId();
  const reasonId = useId();
  const enter = useEnterRecord();
  const queryClient = useQueryClient();
  const [record, setRecord] = useState(opened);
  const [typed, setTyped] = useState<Typed>(begin);
  const [said, setSaid] = useState<SaidNames>({});
  const [reason, setReason] = useState('');
  /** Why a reason is needed, once the API has said so. */
  const [why, setWhy] = useState<string | null>(null);
  /** How often the person tried to send it: from the first try on, what is missing is said. */
  const [tries, setTries] = useState(0);
  const [refused, setRefused] = useState<{ refusal: Refusal; typed: Typed } | null>(null);
  const isOpen = useIsHere();

  const spec = BOOK_KIND_SPECS[kind];
  const what = lowerFirst(spec.label);
  const title = record === null ? (name ?? `Add ${what}`) : record.title;
  const standing = standingAt(kind, record, typed);
  const start = startOf(kind, standing);
  const read = readForm({ kind, record, fixed, asks, typed });
  const problems = tries === 0 ? {} : read.problems;
  /** Whether a field still says what it said when the form was refused. */
  const isAsSent = (key: string): boolean =>
    refused !== null && saysTheSame(kind, key, refused.typed, typed);
  // What was refused stands only as long as the field holds what was sent.
  const refusals = Object.fromEntries(
    Object.entries(refused?.refusal.fields ?? {}).filter(([key]) => isAsSent(key)),
  );
  const marked = new Set([...Object.keys(problems), ...Object.keys(refusals)]).size;
  // What only looks like a slip may be right: it was asked about as the form stands now.
  const confirm = Object.keys(typed).every(isAsSent) ? refused?.refusal.confirm : undefined;
  const nothing = record !== null && Object.keys(read.values).length === 0;

  // To the first field that needs another look, or to the reason, after each try and each answer.
  useEffect(() => {
    if (tries === 0) return;
    const form = document.getElementById(formId);
    const first = form?.querySelector<HTMLElement>('[aria-invalid="true"]');
    (first ?? document.getElementById(reasonId))?.focus();
  }, [tries, refused, formId, reasonId]);

  const { leaving, mayClose, stay, goOn } = useLeaveQuestion(
    () => !enter.isPending && isTouched({ ...start, ...begin }, typed),
  );

  const submit = (close: () => void, confirmed = false): void => {
    if (enter.isPending) return;
    setTries((n) => n + 1);
    if (Object.keys(read.problems).length > 0 || nothing) return;
    if (why !== null && !isReason(reason)) return;
    const { values } = read;
    const names = namesSaid(kind, typed, said);
    const answered = confirmed ? Object.values(refused?.refusal.fields ?? {}) : [];
    setRefused(null);
    enter
      .mutateAsync({
        kind,
        ...(record === null
          ? {}
          : {
              recordId: record.id,
              shown: shownIn({ kind, record, fixed, typed }, Object.keys(values)),
            }),
        values,
        ...(names.length === 0 ? {} : { names }),
        ...(why === null ? {} : { reason: reason.trim() }),
        ...(confirmed ? { confirmed } : {}),
      })
      .then(
        (file) => {
          onSaid('good', enteredWords(kind, file, values, record !== null, answered));
          close();
        },
        async (error: unknown) => {
          const refusal = refusalOf(error, fieldsShown(kind, fixed, record));
          if (!isOpen.current) {
            onSaid('bad', notEnteredWords(title, error, refusal));
            return;
          }
          if (refusal.reason !== null) setWhy(refusal.reason);
          if (record !== null && error instanceof ApiError && error.status === 412) {
            // Somebody else changed it: the form goes on over what they left.
            const query = { ...oneRecordQuery(kind, record.id, ''), staleTime: 0 };
            const now = await queryClient.fetchQuery(query).catch(() => null);
            if (now !== null) setRecord(now);
          }
          setRefused({ refusal, typed });
        },
      );
  };

  const words = leaving
    ? ['What you typed is not saved.']
    : [
        ...(marked === 0
          ? []
          : [
              marked === 1
                ? 'Nothing was saved: 1 field needs another look.'
                : `Nothing was saved: ${marked} fields need another look.`,
            ]),
        ...(tries > 0 && nothing ? ['Nothing is changed yet.'] : []),
        ...(confirm === undefined ? [] : [confirm]),
        ...(refused?.refusal.rest ?? []),
      ];
  return (
    <SidePanel
      title={title}
      meta={
        record === null ? (
          (about ?? saysOf(kind))
        ) : (
          <>
            <AboutRecord kind={kind} record={record} mayClose={mayClose} />
            {about === undefined ? null : <span className="pb-book-panel-about">{about}</span>}
          </>
        )
      }
      head={
        record === null ? undefined : (
          <>
            <ToOrigins kind={kind} recordId={record.id} />
            <ToDoubles kind={kind} recordId={record.id} mayClose={mayClose} />
          </>
        )
      }
      wide={fieldsShown(kind, fixed, record).length > MANY_FIELDS}
      mayClose={mayClose}
      onClosed={onClosed}
      foot={
        <>
          <PanelRefusal words={words} />
          {why === null || leaving ? null : (
            <FluentField
              label="Reason"
              required
              {...(isReason(reason)
                ? {}
                : {
                    validationState: 'error' as const,
                    validationMessage: `${why} At least ${MIN_REASON_LENGTH} characters.`,
                  })}
            >
              <Input id={reasonId} value={reason} onChange={(_e, data) => setReason(data.value)} />
            </FluentField>
          )}
          {leaving ? (
            <LeaveQuestion onStay={stay} />
          ) : (
            <FormCommands
              formId={formId}
              label={record === null ? title : 'Save changes'}
              pending={enter.isPending}
              mayClose={mayClose}
              onAsTyped={confirm === undefined ? undefined : (close) => submit(close, true)}
            />
          )}
        </>
      }
    >
      <PanelForm
        key={record?.id ?? 'new'}
        id={formId}
        title={title}
        kind={kind}
        record={standing}
        fixed={fixed}
        asks={asks}
        typed={typed}
        start={start}
        problems={problems}
        refusals={refusals}
        beginAt={beginAt}
        onTyped={(key, text) => {
          setTyped((now) => ({ ...now, [key]: text }));
          goOn();
        }}
        onName={(field, name, recordId) => {
          const { party } = field;
          if (party === undefined) return;
          setTyped((now) => ({ ...now, [field.key]: name }));
          setSaid((now) => ({ ...now, [nameKey(party, name)]: recordId }));
          // The question is answered, so its words go, also when the name stays as it was typed.
          setRefused((now) =>
            now === null
              ? null
              : {
                  ...now,
                  refusal: {
                    ...now.refusal,
                    fields: Object.fromEntries(
                      Object.entries(now.refusal.fields).filter(([key]) => key !== field.key),
                    ),
                  },
                },
          );
        }}
        onOpen={(known) => {
          // What was typed so far is kept, over what is on record; the name is that record's own.
          const given = Object.entries(typed).filter(
            ([key, text]) => key !== kind && text.trim() !== '',
          );
          setRecord(known);
          setTyped(Object.fromEntries(given));
          setTries(0);
          setRefused(null);
        }}
        onSubmit={submit}
      />
      {record === null ? null : <Origins kind={kind} recordId={record.id} mayClose={mayClose} />}
    </SidePanel>
  );
}

import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import type { KeyboardEvent, ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Button,
  Dialog,
  DialogActions,
  DialogBody,
  DialogContent,
  DialogSurface,
  DialogTitle,
} from '@fluentui/react-components';
import { COMMENT_MAX, rolesOfRoute } from '@pb/contracts';
import type { CommentRow, PeopleList, RecordKey } from '@pb/contracts';
import { ApiError } from '../../api/client.js';
import { describeActionError } from '../../app/mutations.js';
import { meQuery } from '../../app/queries.js';
import { UnavailableState } from '../../components/UnavailableState.js';
import { Badge, Card, EmptyLine, RowsSkeleton, SectionHeader } from '../../components/ui.js';
import { ActionStatus } from '../../components/WorkflowActions.js';
import { dialogSurfaceMotion, useReducedMotion } from '../../components/motion.js';
import { formatDateTime, joinList, plural } from '../../lib/format.js';
import { useActionLog } from '../../lib/workflow.js';
import type { ActionLog } from '../../lib/workflow.js';
import { COMMENTS, commentsOn, isAskedFor } from './anchors.js';
import { commentsQuery, openComments, peopleQuery, useAddComment } from './api.js';
import { namedIn, namesNobody, namingAt, peopleFor, tooManyNamed, withName } from './mentions.js';
import './work.css';

type Person = PeopleList['items'][number];

/** As many as fit under the text without covering what was said. */
const MOST_OFFERED = 6;

/**
 * What is written, with the people an "@" offers. The list of people is the text field's own: the
 * arrows move in it, Enter or a tap puts the name in, and Escape closes it.
 */
function Write({ about, log }: { about: RecordKey; log: ActionLog }): ReactNode {
  const id = useId();
  const field = useRef<HTMLTextAreaElement>(null);
  const add = useAddComment();
  const team = useQuery(peopleQuery).data?.items;
  const people = team ?? [];
  const [text, setText] = useState('');
  const [caret, setCaret] = useState(0);
  const [picked, setPicked] = useState<readonly Person[]>([]);
  /** Which one Enter takes; null once the list was closed for this name. */
  const [active, setActive] = useState<number | null>(0);
  const at = namingAt(text, caret);
  const offered =
    at === null || active === null ? [] : peopleFor(people, at.typed).slice(0, MOST_OFFERED);
  const on = Math.min(active ?? 0, offered.length - 1);
  const named = namedIn(text, people, picked);
  const problem = tooManyNamed(named);
  // Said while there is time to put it right: a comment is not changed later.
  const nobody = team === undefined || offered.length > 0 ? null : namesNobody(text, team, picked);
  const said = text.trim();
  const optionId = (index: number): string => `${id}-option-${String(index)}`;

  // Comments stand last on a page, so the names would open below the edge of the screen.
  const list = useRef<HTMLUListElement>(null);
  useEffect(() => {
    list.current?.scrollIntoView({ block: 'nearest' });
  }, [offered.length]);

  // With the text and not a moment later, or the next letters typed would go in the wrong place.
  const goesTo = useRef<number | null>(null);
  useLayoutEffect(() => {
    if (goesTo.current === null) return;
    field.current?.focus();
    field.current?.setSelectionRange(goesTo.current, goesTo.current);
    goesTo.current = null;
  }, [text, caret]);
  const take = (person: Person): void => {
    if (at === null) return;
    const next = withName(text, at, person.name);
    setPicked((was) => [...was, person]);
    setText(next.text);
    setCaret(next.caret);
    goesTo.current = next.caret;
  };
  const keys = (event: KeyboardEvent): void => {
    const person = offered[on];
    if (person === undefined) return;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      const step = event.key === 'ArrowDown' ? 1 : offered.length - 1;
      setActive((on + step) % offered.length);
    } else if (event.key === 'Enter' || event.key === 'Tab') {
      event.preventDefault();
      take(person);
    } else if (event.key === 'Escape') {
      event.preventDefault();
      setActive(null);
    }
  };
  const send = (): void => {
    if (said === '' || problem !== null) return;
    add.mutate(
      { about, body: said, names: named.map((person) => person.id) },
      {
        onSuccess: ({ names }) => {
          setText('');
          setPicked([]);
          log.record(
            'good',
            names.length === 0
              ? 'Your comment was added.'
              : `Your comment was added. ${joinList(names.map(({ name }) => name))} ${names.length === 1 ? 'finds' : 'find'} it in their work.`,
          );
        },
        onError: (error) => log.record('bad', `Add the comment: ${describeActionError(error)}`),
      },
    );
  };
  return (
    <form
      className="pb-comment-form"
      onSubmit={(event) => {
        event.preventDefault();
        send();
      }}
    >
      <label htmlFor={`${id}-text`}>New comment</label>
      <textarea
        ref={field}
        id={`${id}-text`}
        className="pb-comment-field"
        rows={3}
        maxLength={COMMENT_MAX}
        value={text}
        aria-describedby={`${id}-hint`}
        aria-autocomplete="list"
        {...(offered.length === 0
          ? {}
          : { 'aria-controls': `${id}-people`, 'aria-activedescendant': optionId(on) })}
        onChange={(event) => {
          setText(event.target.value);
          setCaret(event.target.selectionStart);
          setActive(0);
        }}
        onSelect={(event) => setCaret(event.currentTarget.selectionStart)}
        onKeyDown={keys}
      />
      {offered.length === 0 ? null : (
        <ul
          ref={list}
          className="pb-comment-people"
          id={`${id}-people`}
          role="listbox"
          aria-label="People"
        >
          {offered.map((person, index) => (
            // The keys are the text field's (above); the pointer must not take the focus from it.
            <li
              key={person.id}
              id={optionId(index)}
              role="option"
              aria-selected={index === on}
              onMouseDown={(event) => {
                event.preventDefault();
                take(person);
              }}
            >
              {person.name}
            </li>
          ))}
        </ul>
      )}
      <p className="pb-meta" id={`${id}-hint`}>
        {problem ??
          (nobody === null
            ? 'Type @ to name a colleague, who then finds it in their work. A comment is not changed or deleted later: a correction is a new one.'
            : `"${nobody}" names nobody on the team, so nobody is told. Choose the name from the list after the @.`)}
      </p>
      <span className="pb-command-buttons">
        <Button
          size="small"
          appearance="primary"
          type="submit"
          disabledFocusable={said === '' || problem !== null || add.isPending}
        >
          Add the comment
        </Button>
        {text.length < COMMENT_MAX - 200 ? null : (
          <span className="pb-meta">{plural(COMMENT_MAX - text.length, 'character')} left</span>
        )}
      </span>
    </form>
  );
}

function Said({ comment }: { comment: CommentRow }): ReactNode {
  return (
    <li className={comment.waitsForYou ? 'is-new' : undefined}>
      <span className="pb-comment-by">
        <strong>{comment.by.name}</strong>
        <span className="pb-meta">{formatDateTime(comment.at)}</span>
        {comment.waitsForYou ? <Badge tone="watch">For you</Badge> : null}
      </span>
      <p className="pb-comment-text">{comment.body}</p>
    </li>
  );
}

/**
 * What was said about a record. Those comments that name the reader stop waiting in My work once
 * they are on screen, and stay marked until the comments are next read.
 */
function useComments({ entity, id }: RecordKey) {
  const queryClient = useQueryClient();
  const q = useQuery(commentsQuery({ entity, id }));
  const waits = q.data?.items.some(({ waitsForYou }) => waitsForYou) ?? false;
  useEffect(() => {
    // Not heard of again when it fails: the comment is on screen, and it waits on in My work.
    if (waits) openComments(queryClient, { entity, id }).catch(() => undefined);
  }, [waits, queryClient, entity, id]);
  return q;
}

/** What was said, the newest first, under what the reader has to say where their role writes. */
function Comments({
  about,
  q,
}: {
  about: RecordKey;
  q: ReturnType<typeof useComments>;
}): ReactNode {
  const roles: readonly string[] = useQuery(meQuery).data?.roles ?? [];
  const log = useActionLog();
  const comments = q.data?.items ?? [];
  const writes = rolesOfRoute('POST', '/comments').some((role) => roles.includes(role));
  return (
    <>
      <ActionStatus latest={log.latest} testId="comments-status" />
      {q.isPending ? (
        <RowsSkeleton rows={2} label="Loading the comments" />
      ) : q.isLoadingError ? (
        <UnavailableState inline error={q.error} subject="The comments" />
      ) : (
        <>
          {writes ? <Write about={about} log={log} /> : null}
          {comments.length === 0 ? (
            <EmptyLine
              title={
                writes
                  ? 'Nobody has said anything about this yet.'
                  : 'What the team says about this stands here.'
              }
            />
          ) : (
            <ul className="pb-comments" aria-label="Comments, the newest first">
              {comments.map((comment) => (
                <Said key={comment.id} comment={comment} />
              ))}
            </ul>
          )}
        </>
      )}
    </>
  );
}

/**
 * What the team says about the record a page is about (docs/18 section 26). It follows the
 * record's own rights: where the reader's role does not read it (a deal, for a role outside the
 * deal team) nothing stands here.
 */
export function RecordComments({ about: { entity, id } }: { about: RecordKey }): ReactNode {
  // A page may hand in all it knows of the record: a request names it by its kind and id alone.
  const about = { entity, id };
  const q = useComments(about);
  const read = q.data !== undefined;
  useEffect(() => {
    // The comments come after the page does, so the address could not lead to them by itself.
    if (read && isAskedFor(COMMENTS))
      document.getElementById(COMMENTS)?.scrollIntoView({ block: 'start' });
  }, [read]);
  if (q.error instanceof ApiError && (q.error.status === 403 || q.error.status === 404))
    return null;
  const count = q.data?.items.length ?? 0;
  return (
    <Card testId="record-comments" id={COMMENTS}>
      <SectionHeader aside={count === 0 ? undefined : String(count)}>Comments</SectionHeader>
      <Comments about={about} q={q} />
    </Card>
  );
}

function CommentsDialog({
  about,
  name,
  onClose,
}: {
  about: RecordKey;
  name: string;
  onClose: () => void;
}): ReactNode {
  const q = useComments(about);
  const motion = dialogSurfaceMotion(useReducedMotion());
  return (
    <Dialog
      surfaceMotion={motion}
      open
      onOpenChange={(_e, d) => {
        if (!d.open) onClose();
      }}
    >
      <DialogSurface className="pb-dialog" backdrop={{ className: 'pb-dialog-backdrop' }}>
        <DialogBody>
          <DialogTitle>Comments</DialogTitle>
          <DialogContent className="pb-dialog-content">
            <p className="pb-meta">{name}</p>
            <Comments about={about} q={q} />
          </DialogContent>
          <DialogActions>
            <Button appearance="secondary" onClick={onClose}>
              Close
            </Button>
          </DialogActions>
        </DialogBody>
      </DialogSurface>
    </Dialog>
  );
}

/**
 * What the team says about one line of a list, such as a diligence task: how much was said, and
 * the comments behind it. Open at once where the address asks for this line's.
 */
export function CommentsButton({
  about,
  name,
  count,
}: {
  about: RecordKey;
  name: string;
  count: number;
}): ReactNode {
  const [open, setOpen] = useState(() => isAskedFor(commentsOn(about)));
  const words = count === 0 ? 'Comment' : plural(count, 'comment');
  return (
    <>
      <Button
        size="small"
        appearance="subtle"
        aria-label={`${words} on ${name}`}
        onClick={() => setOpen(true)}
      >
        {words}
      </Button>
      {open ? <CommentsDialog about={about} name={name} onClose={() => setOpen(false)} /> : null}
    </>
  );
}

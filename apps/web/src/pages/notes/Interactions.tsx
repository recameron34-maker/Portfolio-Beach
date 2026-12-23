import { useRef, useState } from 'react';
import type { ReactNode } from 'react';
import {
  Button,
  Dialog,
  DialogActions,
  DialogBody,
  DialogContent,
  DialogSurface,
  DialogTitle,
} from '@fluentui/react-components';
import { Link } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import type { NoteSubject, SponsorInteraction, SponsorInteractionPage } from '@pb/contracts';
import { previewMode } from '../../app/env.js';
import { describeActionError } from '../../app/mutations.js';
import { dialogSurfaceMotion, useReducedMotion } from '../../components/motion.js';
import { AiDraftBadge } from '../../components/ui.js';
import { dayOf } from '../../lib/day.js';
import { formatDate, formatDateTime, joinList } from '../../lib/format.js';
import type { ActionLog } from '../../lib/workflow.js';
import { lowerFirst } from '../book/book.js';
import { noteVersionsQuery, useTakeBack, useWriter } from './api.js';
import type { NoteAbout } from './api.js';
import { NextStepLine } from './NextStepLine.js';
import { NotePanel } from './NotePanel.js';
import { KIND_WORDS, nameOfNote } from './notes.js';
import './notes.css';

/*
 * Interactions as they are listed on the page of a sponsor, a deal and a position (docs/04 M6,
 * decision 0041 D24): what a person wrote down, with who wrote it, beside what was captured from
 * a mailbox. A captured one shows the draft summary with its mark (docs/06 section 2); no subject
 * and no text of a message exists to show (rule 4).
 */

/** The deal or the position a note is about, where the page it is listed on is of something else. */
export function SubjectLink({ about }: { about: NoteSubject }): ReactNode {
  return about.kind === 'deal' ? (
    <Link to="/pipeline/$id" params={{ id: about.id }}>
      {about.name}
    </Link>
  ) : (
    <Link to="/portfolio/$id/activity" params={{ id: about.id }}>
      {about.name}
    </Link>
  );
}

/** Who was there: the sponsor's people, then ours. A note is by who wrote it, which is said below it. */
function peopleLine({ contacts, colleagues, note }: SponsorInteraction): string | null {
  const theirs = joinList(contacts.map((c) => c.fullName));
  const ours = joinList(colleagues);
  if (theirs === '') return ours !== '' ? ours : note === null ? 'Nobody named' : null;
  return ours === '' ? theirs : `${theirs}, with ${ours}`;
}

/** What a note said before each correction, once somebody asks. */
function Before({ item }: { item: SponsorInteraction }): ReactNode {
  const versions = useQuery(noteVersionsQuery(item.id));
  if (versions.isPending) return <p className="pb-meta">Loading what it said before</p>;
  if (versions.isError)
    return (
      <p className="pb-meta">
        What it said before could not load. {describeActionError(versions.error)}
      </p>
    );
  if (versions.data.items.length === 0)
    return <p className="pb-meta">Its words are the first ones: only who was there was changed.</p>;
  return (
    <ol className="pb-list pb-notes-before" aria-label={`Before, ${nameOfNote(item)}`}>
      {versions.data.items.map(({ type, occurredOn, note, until }) => (
        <li key={until}>
          <p className="pb-meta">
            {KIND_WORDS[type]} of {formatDate(occurredOn)}, until {formatDateTime(until)}
          </p>
          <p className="pb-notes-words">{note}</p>
        </li>
      ))}
    </ol>
  );
}

/** What a person reads before an interaction of theirs leaves the lists. */
function TakeBackDialog({
  item,
  onCancel,
  onConfirm,
}: {
  item: SponsorInteraction;
  onCancel: () => void;
  onConfirm: () => void;
}): ReactNode {
  const motion = dialogSurfaceMotion(useReducedMotion());
  const isNote = item.note !== null;
  return (
    <Dialog
      surfaceMotion={motion}
      open
      onOpenChange={(_e, data) => {
        if (!data.open) onCancel();
      }}
    >
      <DialogSurface className="pb-dialog" backdrop={{ className: 'pb-dialog-backdrop' }}>
        <DialogBody>
          <DialogTitle>Take back this {lowerFirst(KIND_WORDS[item.type])}</DialogTitle>
          <DialogContent className="pb-dialog-content">
            <p>
              {isNote
                ? 'It leaves every list for everybody. What it said stays in the history of the record, as every change does.'
                : 'It leaves every list for everybody: its summary and who was on it are cleared, and the same message is not captured again.'}
            </p>
            {item.nextStep?.state === 'open' ? (
              <p>Its next step, &quot;{item.nextStep.title}&quot;, is dropped with it.</p>
            ) : null}
            <p>This cannot be undone.</p>
          </DialogContent>
          <DialogActions>
            <Button appearance="secondary" onClick={onCancel}>
              Keep it
            </Button>
            <Button appearance="primary" onClick={onConfirm}>
              Take it back
            </Button>
          </DialogActions>
        </DialogBody>
      </DialogSurface>
    </Dialog>
  );
}

/** One interaction under its day and its kind: who, what, from whom, and what its reader can do. */
export function InteractionText({
  item,
  about,
  page,
  onSaid,
}: {
  item: SponsorInteraction;
  /** What the list is of. */
  about: NoteAbout;
  page: SponsorInteractionPage;
  onSaid: ActionLog['record'];
}): ReactNode {
  const writer = useWriter(page.people);
  const takeBack = useTakeBack(about);
  const [open, setOpen] = useState<'correct' | 'takeBack' | null>(null);
  const [isBefore, setIsBefore] = useState(false);
  const text = useRef<HTMLDivElement>(null);
  const name = nameOfNote(item);
  const isNote = item.note !== null;
  const mayChange = item.isYours && !previewMode;
  const who = peopleLine(item);
  const by = item.isYours ? 'you' : item.capturedBy;
  const confirm = (): void => {
    setOpen(null);
    takeBack.mutate(item.id, {
      onSuccess: () => {
        onSaid('good', `${name} taken back.`);
        // The entry goes with the button that was pressed: the focus stays with its list.
        text.current?.closest<HTMLElement>('ol')?.focus();
      },
      onError: (error) =>
        onSaid('bad', `${name} was not taken back. ${describeActionError(error)}`),
    });
  };
  return (
    <div ref={text} className="pb-notes-text">
      {who === null ? null : <p className="pb-notes-people">{who}</p>}
      {isNote ? (
        <p className="pb-notes-words">{item.note}</p>
      ) : item.aiSummary === null ? (
        <p className="pb-meta">No summary on record</p>
      ) : (
        <p className="pb-notes-words">
          {item.aiSummary}
          <AiDraftBadge />
        </p>
      )}
      <p className="pb-meta-list pb-notes-source">
        <span>
          {isNote ? `Written by ${by}` : `From ${item.isYours ? 'your' : `${by}'s`} mailbox`}
        </span>
        {item.correctedAt === null ? null : (
          <span>Corrected {formatDate(dayOf(item.correctedAt))}</span>
        )}
        {item.about === null || item.about.id === about.id ? null : (
          <span>
            About <SubjectLink about={item.about} />
          </span>
        )}
      </p>
      {item.nextStep === null ? null : <NextStepLine step={item.nextStep} onSaid={onSaid} />}
      <span className="pb-notes-commands">
        {mayChange && isNote && writer !== null ? (
          <button
            type="button"
            className="pb-btn-quiet"
            aria-label={`Correct, ${name}`}
            onClick={() => setOpen('correct')}
          >
            Correct
          </button>
        ) : null}
        {mayChange ? (
          <button
            type="button"
            className="pb-btn-quiet"
            aria-label={`Take back, ${name}`}
            disabled={takeBack.isPending}
            onClick={() => setOpen('takeBack')}
          >
            Take back
          </button>
        ) : null}
        {item.correctedAt === null || previewMode ? null : (
          <button
            type="button"
            className="pb-btn-quiet"
            aria-label={`What it said before, ${name}`}
            aria-expanded={isBefore}
            onClick={() => setIsBefore(!isBefore)}
          >
            What it said before
          </button>
        )}
      </span>
      {isBefore ? <Before item={item} /> : null}
      {open === 'correct' && writer !== null ? (
        <NotePanel
          about={about}
          note={item}
          asOf={page.asOf}
          people={page.people}
          writer={writer}
          onSaid={onSaid}
          onClosed={() => setOpen(null)}
        />
      ) : null}
      {open === 'takeBack' ? (
        <TakeBackDialog item={item} onCancel={() => setOpen(null)} onConfirm={confirm} />
      ) : null}
    </div>
  );
}

/** The interactions of a page in aligned columns: the day, the kind and what there is to read. */
export function InteractionList({
  items,
  label,
  ...rest
}: {
  items: readonly SponsorInteraction[];
  label: string;
  about: NoteAbout;
  page: SponsorInteractionPage;
  onSaid: ActionLog['record'];
}): ReactNode {
  return (
    <ol className="pb-list pb-notes-list" aria-label={label} tabIndex={-1}>
      {items.map((item) => (
        <li key={item.id}>
          <time className="pb-notes-date" dateTime={item.occurredOn}>
            {formatDate(item.occurredOn)}
          </time>
          <span className="pb-notes-kind">{KIND_WORDS[item.type]}</span>
          <InteractionText item={item} {...rest} />
        </li>
      ))}
    </ol>
  );
}

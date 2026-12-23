import { LONGEST_NEXT_STEP, LONGEST_NOTE, NOTE_KINDS } from '@pb/contracts';
import type { NextStep, NoteBody, NoteKind, SponsorInteraction } from '@pb/contracts';
import { ApiError } from '../../api/client.js';
import { describeActionError } from '../../app/mutations.js';
import { formatDate } from '../../lib/format.js';
import { sentence } from '../book/book.js';
import { readDate } from '../book/form-values.js';

/*
 * What the form for a call, a meeting or a note holds, what is missing from it and what is sent
 * (docs/18 section 27, decision 0041 D24). NotePanel.tsx shows it; this says what it means.
 */

/** What a list of them is called: on a deal, and on a sponsor in the private portal. */
export const NOTES_TITLE = 'Calls, meetings and notes';

export const KIND_WORDS: Readonly<Record<SponsorInteraction['type'], string>> = {
  email: 'Email',
  meeting: 'Meeting',
  call: 'Call',
  event: 'Event',
  note: 'Note',
};

export interface StepDraft {
  title: string;
  dueDate: string;
  ownerId: string;
}

export interface NoteDraft {
  type: NoteKind;
  occurredOn: string;
  contactIds: readonly string[];
  note: string;
  /** What has to happen next, once somebody says there is something. */
  step: StepDraft | null;
}

/** The fields, each by the path the API names it with. */
const FIELDS = [
  'occurredOn',
  'contactIds',
  'note',
  'nextStep.title',
  'nextStep.dueDate',
  'nextStep.ownerId',
] as const;
export type NoteField = (typeof FIELDS)[number];
export type Problems = Partial<Record<NoteField, string>>;

/** The day (UTC) of a moment: a note is kept at noon, which is that day wherever it is read. */
export const dayOf = (at: string): string => at.slice(0, 10);

/** The next step a correction can still change: one that is done or dropped stands as it is. */
const openStepOf = (note: SponsorInteraction | null): StepDraft | null => {
  const step = note?.nextStep ?? null;
  return step?.state === 'open'
    ? { title: step.title, dueDate: step.dueDate, ownerId: step.owner.id }
    : null;
};

/** What the form starts with: the note as it stands, or a new one on the day it is. */
export function draftOf(
  note: SponsorInteraction | null,
  begin: { today: string; contactId?: string | undefined },
): NoteDraft {
  if (note === null)
    return {
      // The one that is true of anything: a call or a meeting is said to be one by a person.
      type: 'note',
      occurredOn: begin.today,
      contactIds: begin.contactId === undefined ? [] : [begin.contactId],
      note: '',
      step: null,
    };
  return {
    type: NOTE_KINDS.find((kind) => kind === note.type) ?? 'note',
    occurredOn: dayOf(note.occurredAt),
    contactIds: note.contacts.map(({ id }) => id),
    note: note.note ?? '',
    step: openStepOf(note),
  };
}

/**
 * The words of a field as they are sent. A passage copied out of a paper can carry characters
 * nobody sees, a word broken at the end of its line for one, and the API takes none of them.
 */
const wordsOf = (typed: string): string => typed.replace(/[^\P{Cc}\t\n\r]/gu, '').trim();

const tooLong = (words: string, most: number): string | undefined => {
  const over = words.length - most;
  return over <= 0
    ? undefined
    : `Shorten it by ${over.toLocaleString('en-US')} ${over === 1 ? 'character' : 'characters'}.`;
};

const dayProblem = (day: string): string | undefined => {
  if (day === '') return 'Give the day.';
  const read = readDate(day);
  return 'problem' in read ? read.problem : undefined;
};

/** What is missing or wrong, by field, in the words that stand under it. */
export function problemsOf({ occurredOn, note, step }: NoteDraft, today: string): Problems {
  const words = wordsOf(note);
  const said: Record<NoteField, string | undefined> = {
    occurredOn:
      dayProblem(occurredOn) ??
      (occurredOn > today ? 'The day has not come yet: give today or an earlier day.' : undefined),
    contactIds: undefined,
    note:
      words === '' ? 'Say what was said, or what is worth keeping.' : tooLong(words, LONGEST_NOTE),
    'nextStep.title': undefined,
    'nextStep.dueDate': undefined,
    'nextStep.ownerId': undefined,
  };
  if (step !== null) {
    const title = wordsOf(step.title);
    said['nextStep.title'] =
      title === '' ? 'Say what has to happen next.' : tooLong(title, LONGEST_NEXT_STEP);
    said['nextStep.dueDate'] =
      dayProblem(step.dueDate) ??
      (step.dueDate < occurredOn ? 'This is before the day of the note.' : undefined);
    said['nextStep.ownerId'] = step.ownerId === '' ? 'Say who does it.' : undefined;
  }
  return Object.fromEntries(Object.entries(said).filter(([, problem]) => problem !== undefined));
}

/**
 * What is sent: always the whole note. A next step nobody touched is left out, which leaves it as
 * it is; one taken off the form is sent as none, which drops it.
 */
export function bodyOf(draft: NoteDraft, corrected: SponsorInteraction | null): NoteBody {
  const { type, occurredOn, contactIds, note } = draft;
  const step = draft.step === null ? null : { ...draft.step, title: wordsOf(draft.step.title) };
  const was = openStepOf(corrected);
  const isAsItWas =
    step === null
      ? was === null
      : was?.title === step.title && was.dueDate === step.dueDate && was.ownerId === step.ownerId;
  return {
    type,
    occurredOn,
    contactIds: [...contactIds],
    note: wordsOf(note),
    ...(isAsItWas ? {} : { nextStep: step }),
  };
}

/** Whether the form holds anything the person put there. */
export const isTouched = (draft: NoteDraft, start: NoteDraft): boolean =>
  JSON.stringify(draft) !== JSON.stringify(start);

const isField = (path: string): path is NoteField => (FIELDS as readonly string[]).includes(path);

/** What the API would not take: under the field it names, or else in words at the foot. */
export function refusalOf(error: unknown): { fields: Problems; rest: string[] } {
  const issues =
    error instanceof ApiError && error.status === 400 ? (error.problem.errors ?? []) : [];
  const fields: Problems = Object.fromEntries(
    issues
      .filter(({ path }) => isField(path))
      .map(({ path, message }) => [path, sentence(message)]),
  );
  return Object.keys(fields).length > 0
    ? { fields, rest: [] }
    : { fields, rest: [describeActionError(error)] };
}

/** "Call of Dec 22, 2026". */
export const nameOfNote = ({
  type,
  occurredAt,
}: Pick<SponsorInteraction, 'type' | 'occurredAt'>): string =>
  `${KIND_WORDS[type]} of ${formatDate(dayOf(occurredAt))}`;

/** Whose step it is, as the reader calls them. */
export const ownerWords = ({ owner }: Pick<NextStep, 'owner'>, readerId: string): string =>
  owner.id === readerId ? 'you' : owner.name;

/** What the page says once a note is on record. */
export function writtenWords(note: SponsorInteraction, isNew: boolean, readerId: string): string {
  const said = isNew
    ? `${nameOfNote(note)} added.`
    : `${nameOfNote(note)} corrected. What it said before is kept.`;
  const { nextStep: step } = note;
  return step?.state === 'open'
    ? `${said} The next step is with ${ownerWords(step, readerId)}, by ${formatDate(step.dueDate)}.`
    : said;
}

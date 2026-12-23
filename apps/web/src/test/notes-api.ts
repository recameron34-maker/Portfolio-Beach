import { daysBetween } from '@pb/calc';
import type {
  NextStep,
  NoteBody,
  NoteSubject,
  NoteVersion,
  OpenNextStep,
  SponsorInteraction,
  SponsorInteractionPage,
} from '@pb/contracts';
import { ok } from './api-mock.js';
import type { MockResponse, StandIn } from './api-mock.js';
import { ID } from './fixtures.js';

/*
 * A stand-in for the routes of notes and next steps (docs/18 section 27). It keeps what is sent
 * to it as the API does, so a page is tested from its form to its list. Everything is made up.
 */

export const NOTES_AS_OF = '2025-08-20';

/** Whoever principalFixture() signs in, and somebody beside them. */
export const READER = { id: ID.user, name: 'Emerson Marchetti' };
export const COLLEAGUE = { id: '7e1b0000-0000-4000-8000-000000000001', name: 'Dana Whitlock' };

export const NOTE_SPONSOR = { id: ID.sponsor1, name: 'Trial Sponsor' };
export const ON_DEAL: NoteSubject = {
  kind: 'deal',
  id: '7e1b0000-0000-4000-8000-000000000011',
  name: 'Project Causeway',
};
export const ON_POSITION: NoteSubject = {
  kind: 'position',
  id: '7e1b0000-0000-4000-8000-000000000012',
  name: 'Trial Cedar Holdings (INV-0009)',
};

const uuid = (n: number): string => `7e1c0000-0000-4000-8000-${String(n).padStart(12, '0')}`;
export const CONTACTS = [
  { id: uuid(1), fullName: 'Ines Halloran', title: 'Managing Partner' },
  { id: uuid(2), fullName: 'Tomas Verhoeven', title: null },
] as const;

/** The answer to a sponsor's contacts, for the boxes of the form. */
export const contactsOfNotes = (): MockResponse =>
  ok({
    items: CONTACTS.map((person) => ({
      ...person,
      email: `${person.fullName.toLowerCase().replace(' ', '.')}@example.com`,
      interactions: 0,
      lastInteractionAt: null,
      lastInteractionOn: null,
    })),
  });

/** A note of the reader's own; `change` says what is different about this one. */
export const noteFixture = (
  n: number,
  change: Partial<SponsorInteraction> = {},
): SponsorInteraction => {
  const occurredAt = change.occurredAt ?? '2025-08-19T12:00:00.000Z';
  return {
    id: uuid(100 + n),
    type: 'call',
    occurredAt,
    occurredOn: occurredAt.slice(0, 10),
    aiSummary: null,
    note: `What was said, number ${n}`,
    about: null,
    isYours: true,
    correctedAt: null,
    nextStep: null,
    contacts: [],
    colleagues: [],
    capturedBy: READER.name,
    ...change,
  };
};

/** One of somebody else's. */
export const theirNote = (
  n: number,
  change: Partial<SponsorInteraction> = {},
): SponsorInteraction => noteFixture(n, { isYours: false, capturedBy: COLLEAGUE.name, ...change });

export const stepFixture = (n: number, change: Partial<NextStep> = {}): NextStep => {
  const dueDate = change.dueDate ?? '2025-08-27';
  return {
    id: uuid(200 + n),
    title: `The next thing, number ${n}`,
    dueDate,
    daysToDue: daysBetween(NOTES_AS_OF, dueDate),
    owner: READER,
    state: 'open',
    isYours: true,
    ...change,
  };
};

export const pageOfNotes = (
  items: readonly SponsorInteraction[],
  change: Partial<SponsorInteractionPage> = {},
): SponsorInteractionPage => ({
  asOf: NOTES_AS_OF,
  items: [...items],
  nextCursor: null,
  people: [COLLEAGUE, READER],
  ...change,
});

export interface NotesApi {
  answer: StandIn;
  /** What stands on the lists, the latest first. */
  items: () => readonly SponsorInteraction[];
  /** Every write as it was sent: "PATCH interactions/<id>" and its body. */
  sent: [string, unknown][];
  /** Answers the next write in its own way, once, and keeps nothing of it. */
  refuse: (answer: MockResponse) => void;
}

const PEOPLE = [COLLEAGUE, READER];
const gone: MockResponse = {
  status: 404,
  body: { type: 'about:blank', title: 'Not found', status: 404, request_id: 'test' },
};

export function standInNotes(
  start: readonly SponsorInteraction[] = [],
  page: Partial<SponsorInteractionPage> = {},
): NotesApi {
  let items = [...start];
  let made = 0;
  const said = new Map<string, NoteVersion[]>();
  const sent: NotesApi['sent'] = [];
  const refusals: MockResponse[] = [];
  const stepOf = (
    { nextStep: step }: NoteBody,
    was: NextStep | null,
  ): SponsorInteraction['nextStep'] => {
    if (step === undefined) return was;
    if (step === null) return was === null ? null : { ...was, state: 'cancelled' };
    const owner = PEOPLE.find(({ id }) => id === step.ownerId) ?? READER;
    return stepFixture(50 + made, {
      ...(was?.state === 'open' ? { id: was.id } : {}),
      title: step.title,
      dueDate: step.dueDate,
      owner,
    });
  };
  const put = (body: NoteBody): Partial<SponsorInteraction> => ({
    type: body.type,
    occurredAt: `${body.occurredOn}T12:00:00.000Z`,
    occurredOn: body.occurredOn,
    note: body.note,
    contacts: CONTACTS.filter(({ id }) => body.contactIds.includes(id)).map(({ id, fullName }) => ({
      id,
      fullName,
    })),
  });
  const latestFirst = (): void => {
    items.sort((a, b) => b.occurredAt.localeCompare(a.occurredAt));
  };
  const openSteps = (): OpenNextStep[] =>
    items.flatMap(({ nextStep: step, ...note }) =>
      step?.state === 'open' && note.note !== null
        ? [
            {
              ...step,
              noteId: note.id,
              noteType: note.type === 'call' || note.type === 'meeting' ? note.type : 'note',
              occurredOn: note.occurredOn,
              sponsor: NOTE_SPONSOR,
              about: note.about,
            },
          ]
        : [],
    );
  const write = (path: string, method: string, body: unknown): MockResponse | null => {
    const [what, id, more] = path.split('/');
    if (what === 'next-steps' && more === 'commands') {
      const { command } = body as { command: 'complete' | 'cancel' | 'reopen' };
      const state = ({ complete: 'done', cancel: 'cancelled', reopen: 'open' } as const)[command];
      const held = items.find(({ nextStep: step }) => step?.id === id);
      const step = held?.nextStep ?? null;
      if (step === null) return gone;
      const moved: NextStep = { ...step, state };
      items = items.map((item) => (item === held ? { ...item, nextStep: moved } : item));
      return ok(moved);
    }
    if (what === 'interactions') {
      const held = items.find((item) => item.id === id);
      if (held === undefined) return gone;
      if (method === 'DELETE') {
        items = items.filter((item) => item !== held);
        return ok({ id });
      }
      const put_ = body as NoteBody;
      said.set(held.id, [
        {
          type: held.type === 'call' || held.type === 'meeting' ? held.type : 'note',
          occurredOn: held.occurredOn,
          note: held.note ?? '',
          until: `${NOTES_AS_OF}T09:30:00.000Z`,
        },
        ...(said.get(held.id) ?? []),
      ]);
      const now: SponsorInteraction = {
        ...held,
        ...put(put_),
        correctedAt: `${NOTES_AS_OF}T09:30:00.000Z`,
        nextStep: stepOf(put_, held.nextStep),
      };
      items = items.map((item) => (item === held ? now : item));
      latestFirst();
      return ok(now);
    }
    if (more !== 'interactions') return null;
    made += 1;
    const about = [ON_DEAL, ON_POSITION].find((subject) => subject.id === id) ?? null;
    const note = noteFixture(20 + made, {
      ...put(body as NoteBody),
      about,
      nextStep: stepOf(body as NoteBody, null),
    });
    items = [note, ...items];
    latestFirst();
    return { status: 201, body: note };
  };
  return {
    items: () => items,
    sent,
    refuse: (answer) => refusals.push(answer),
    answer: (url, method, body) => {
      const path = url.pathname.replace('/api/v1/', '');
      if (!/interactions|next-steps/.test(path)) return null;
      if (method !== 'GET') {
        sent.push([`${method} ${path}`, body]);
        return refusals.shift() ?? write(path, method, body);
      }
      if (path === 'next-steps') {
        const mine = url.searchParams.get('mine') === 'true';
        return ok({ items: openSteps().filter((step) => !mine || step.owner.id === READER.id) });
      }
      if (path.endsWith('/versions'))
        return ok({ items: said.get(path.split('/')[1] ?? '') ?? [] });
      return ok(pageOfNotes(items, page));
    },
  };
}

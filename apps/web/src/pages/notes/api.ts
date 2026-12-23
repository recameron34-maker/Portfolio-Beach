import { queryOptions, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { QueryKey, UseMutationResult } from '@tanstack/react-query';
import type { z } from 'zod';
import {
  NOTE_WRITE_ROLES,
  RELATIONSHIP_READ_ROLES,
  nextStep,
  noteRemoved,
  noteVersionList,
  openNextStepList,
  sponsorInteraction,
} from '@pb/contracts';
import type {
  NextStep,
  NextStepCommandBody,
  NoteBody,
  SponsorInteraction,
  SponsorInteractionPage,
} from '@pb/contracts';
import { api } from '../../api/client.js';
import { previewMode } from '../../app/env.js';
import { invalidate, post } from '../../app/mutations.js';
import { INTERACTIONS_OF, meQuery } from '../../app/queries.js';
import type { InteractionsOf } from '../../app/queries.js';

/*
 * What a person writes down about a call or a meeting, and the next steps that come out of it
 * (docs/18 section 27, decision 0041 D24). The lists themselves are interactionsQuery of
 * app/queries.ts; here is what is asked and sent beside them.
 */

/** What a note is written about, and the sponsor it is kept with. */
export interface NoteAbout {
  kind: InteractionsOf;
  id: string;
  /** What a reader knows it by. */
  name: string;
  sponsor: { id: string; name: string };
}

export type Person = SponsorInteractionPage['people'][number];

const holds = (roles: readonly string[] | undefined, wanted: readonly string[]): boolean =>
  roles?.some((role) => wanted.includes(role)) === true;

/**
 * Whether the page of a deal, a position or Home asks for what was written down: for the roles
 * that read personal data (SEC-5.4), and not in the demo, where nobody writes and none is recorded.
 */
export function useReadsNotes(): boolean {
  const me = useQuery(meQuery);
  return !previewMode && holds(me.data?.roles, RELATIONSHIP_READ_ROLES);
}

/**
 * The reader where they may write, and null where they may not: their role reads only, a wall
 * stands before what the note would be about, or this is the demo, which keeps nobody's words.
 */
export function useWriter(people: readonly Person[] | undefined): Person | null {
  const me = useQuery(meQuery).data;
  if (previewMode || !holds(me?.roles, NOTE_WRITE_ROLES)) return null;
  return people?.find(({ id }) => id === me?.userId) ?? null;
}

/** What a note said before it was corrected, the latest first. */
export function noteVersionsQuery(id: string) {
  return queryOptions({
    queryKey: ['interactions', 'versions', id],
    queryFn: () => api(`/api/v1/interactions/${encodeURIComponent(id)}/versions`, noteVersionList),
    retry: false,
  });
}

/** The next steps still open: the reader's own, or those of a position and of the deal it came from. */
export function nextStepsQuery(of: { investmentId: string } | 'mine') {
  const search = new URLSearchParams(of === 'mine' ? { mine: 'true' } : of).toString();
  return queryOptions({
    queryKey: ['next-steps', search],
    queryFn: () => api(`/api/v1/next-steps?${search}`, openNextStepList),
    retry: false,
  });
}

/** Every list a note or its next step stands in, whoever it is about, and the trail. */
const NOTE_KEYS: QueryKey[] = [['interactions'], ['next-steps'], ['audit']];

function useNoteWrite<T, V>(
  write: (sent: V) => Promise<T>,
  sponsorId?: string,
): UseMutationResult<T, Error, V> {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: write,
    // With no connection it fails and says so: the words stay in the form.
    networkMode: 'always',
    // After a refusal as well: it is mostly somebody else who was there first.
    onSettled: () =>
      invalidate(queryClient, [
        ...NOTE_KEYS,
        // When each contact was last spoken to stands with them, and not with the sponsor itself.
        ...(sponsorId === undefined ? [] : [['sponsor', sponsorId, 'contacts']]),
      ]),
  });
}

const noteAt = (id: string): string => `/api/v1/interactions/${encodeURIComponent(id)}`;

/** Writes one down, or puts the one named right. */
export const useWriteNote = (
  about: NoteAbout,
  corrected: string | null,
): UseMutationResult<SponsorInteraction, Error, NoteBody> =>
  useNoteWrite(
    (body: NoteBody) =>
      corrected === null
        ? post(
            `/api/v1/${INTERACTIONS_OF[about.kind]}/${encodeURIComponent(about.id)}/interactions`,
            sponsorInteraction,
            body,
          )
        : api(noteAt(corrected), sponsorInteraction, {
            method: 'PATCH',
            body: JSON.stringify(body),
          }),
    about.sponsor.id,
  );

export const useTakeBack = (
  about: NoteAbout,
): UseMutationResult<z.infer<typeof noteRemoved>, Error, string> =>
  useNoteWrite(
    (id: string) => api(noteAt(id), noteRemoved, { method: 'DELETE' }),
    about.sponsor.id,
  );

export const useNextStepCommand = (): UseMutationResult<
  NextStep,
  Error,
  { id: string } & NextStepCommandBody
> =>
  useNoteWrite(({ id, command }: { id: string } & NextStepCommandBody) =>
    post(`/api/v1/next-steps/${encodeURIComponent(id)}/commands`, nextStep, { command }),
  );

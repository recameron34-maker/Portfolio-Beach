import type { ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { interactionsQuery } from '../../app/queries.js';
import { UnavailableState } from '../../components/UnavailableState.js';
import { ActionStatus } from '../../components/WorkflowActions.js';
import { Card, EmptyLine, RowsSkeleton, SectionHeader } from '../../components/ui.js';
import { plural } from '../../lib/format.js';
import { useActionLog } from '../../lib/workflow.js';
import { AddNote } from './AddNote.js';
import { useReadsNotes, useWriter } from './api.js';
import type { NoteAbout } from './api.js';
import { InteractionList } from './Interactions.js';

/** What the card, and the list of a sponsor in the private portal, are called. */
export const NOTES_TITLE = 'Calls, meetings and notes';

/** What is written down about one deal, newest first. Roles that read none of it see no card. */
export function NotesCard({ about, testId }: { about: NoteAbout; testId: string }): ReactNode {
  const reads = useReadsNotes();
  const notes = useQuery({ ...interactionsQuery(about.kind, about.id), enabled: reads });
  const writer = useWriter(notes.data?.people);
  const log = useActionLog();
  if (!reads) return null;
  const items = notes.data?.items ?? [];
  const older = (notes.data?.nextCursor ?? null) !== null;
  return (
    <Card testId={testId}>
      <SectionHeader
        aside={
          items.length === 0
            ? undefined
            : `${older ? 'The latest ' : ''}${plural(items.length, 'note')}, newest first`
        }
        actions={<AddNote about={about} page={notes.data} onSaid={log.record} />}
      >
        {NOTES_TITLE}
      </SectionHeader>
      <ActionStatus latest={log.latest} testId={`${testId}-status`} />
      {notes.isPending ? (
        <RowsSkeleton rows={2} label="Loading the notes" />
      ) : notes.isError ? (
        <UnavailableState
          inline
          error={notes.error}
          subject="The notes"
          errorTitle="The notes could not load"
          testId={`${testId}-unavailable`}
        />
      ) : items.length === 0 ? (
        <EmptyLine
          testId={`${testId}-empty`}
          title="Nothing written down yet"
          detail={
            writer === null
              ? 'What is written down about a call or a meeting on this deal stands here.'
              : 'After a call or a meeting, add who was there, what was said and what comes next.'
          }
        />
      ) : (
        <InteractionList
          items={items}
          label={NOTES_TITLE}
          about={about}
          page={notes.data}
          onSaid={log.record}
        />
      )}
    </Card>
  );
}

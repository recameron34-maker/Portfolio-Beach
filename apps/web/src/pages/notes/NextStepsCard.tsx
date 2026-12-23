import type { ReactNode } from 'react';
import { Link } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import type { OpenNextStep } from '@pb/contracts';
import { ActionStatus } from '../../components/WorkflowActions.js';
import { Card, EmptyLine, SectionHeader } from '../../components/ui.js';
import { formatDate, plural } from '../../lib/format.js';
import { useActionLog } from '../../lib/workflow.js';
import { lowerFirst } from '../book/book.js';
import { nextStepsQuery, useReadsNotes } from './api.js';
import { SubjectLink } from './Interactions.js';
import { NextStepLine } from './NextStepLine.js';
import { KIND_WORDS } from './notes.js';

/** Where a step came from, with the way to the note: the deal, the position or the sponsor it is on. */
function From({ step }: { step: OpenNextStep }): ReactNode {
  return (
    <>
      From the {lowerFirst(KIND_WORDS[step.noteType])} of {formatDate(step.occurredOn)}:{' '}
      {step.about === null ? (
        <Link to="/sponsors/$id" params={{ id: step.sponsor.id }}>
          {step.sponsor.name}
        </Link>
      ) : (
        <SubjectLink about={step.about} />
      )}
    </>
  );
}

/**
 * The reader's own next steps on the page they open every morning, the first due first. There is
 * no card while there is nothing to do, and one that was settled just now says so where it stood.
 */
export function NextStepsCard(): ReactNode {
  const steps = useQuery({ ...nextStepsQuery('mine'), enabled: useReadsNotes() });
  const log = useActionLog();
  const items = steps.data?.items ?? [];
  if (items.length === 0 && log.latest === null) return null;
  return (
    <Card testId="home-next-steps">
      <SectionHeader aside={items.length === 0 ? undefined : plural(items.length, 'open step')}>
        Your next steps
      </SectionHeader>
      <ActionStatus latest={log.latest} testId="home-next-steps-status" />
      {items.length === 0 ? (
        <EmptyLine title="Nothing else is waiting for you" />
      ) : (
        <ul className="pb-notes-steps">
          {items.map((step) => (
            <li key={step.id}>
              <NextStepLine step={step} from={<From step={step} />} onSaid={log.record} />
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

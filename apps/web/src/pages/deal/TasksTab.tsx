import { useId, useState } from 'react';
import type { ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Button } from '@fluentui/react-components';
import type { RecordRef } from '@pb/contracts';
import { meQuery } from '../../app/queries.js';
import { UnavailableState } from '../../components/UnavailableState.js';
import { Card, EmptyState, PageSkeleton, SectionHeader } from '../../components/ui.js';
import { plural } from '../../lib/format.js';
import { today } from '../../lib/day.js';
import { useActionLog } from '../../lib/workflow.js';
import { useNextPlace } from '../book/next-place.js';
import { workQuery } from '../work/api.js';
import { hiddenWords, mayWriteTasks } from '../work/list.js';
import { TaskForm } from '../work/TaskForm.js';
import { DoneTasks } from '../work/Tasks.js';
import { WorkLines } from '../work/WorkLines.js';
import { useDealDetail, useDealId } from './data.js';

/**
 * Tasks tab: what waits on this position, whoever it waits for, and the tasks about it. It is My
 * work narrowed to one position (decision 0041 D32): the same rule in the API, the same lines, so
 * the two never disagree. What the reader's role does not open is named, never left out unsaid.
 */
export function TasksTab(): ReactNode {
  const id = useDealId();
  const detail = useDealDetail().data;
  const roles = useQuery(meQuery).data?.roles ?? [];
  const q = useQuery(workQuery({ who: 'everyone', investmentId: id, on: today() }));
  const log = useActionLog();
  const [adding, setAdding] = useState(false);
  const add = useId();
  useNextPlace(adding ? 1 : 0, [add]);
  if (q.isPending || detail === undefined) return <PageSkeleton rows={4} />;
  if (q.isLoadingError)
    return <UnavailableState card error={q.error} subject="The open work on this position" />;
  const { lines, more, asOf } = q.data;
  const yours = lines.filter(({ mine }) => mine !== null).length;
  const open = lines.length + more;
  const hidden = hiddenWords(q.data.hidden);
  const about: RecordRef = {
    entity: 'core.investment',
    id,
    name: `${detail.companyName}, ${detail.vehicleName}`,
    under: null,
  };
  return (
    <>
      <Card testId="deal-tasks">
        <SectionHeader
          aside={
            open === 0
              ? undefined
              : `${plural(open, 'open item')}${yours === 0 ? '' : `, ${String(yours)} with you`}`
          }
          {...(mayWriteTasks(roles) && !adding
            ? {
                actions: (
                  <Button id={add} size="small" onClick={() => setAdding(true)}>
                    Add a task
                  </Button>
                ),
              }
            : {})}
        >
          Open work on this position
        </SectionHeader>
        {adding ? (
          <TaskForm
            about={about}
            asOf={asOf}
            log={log}
            onDone={() => setAdding(false)}
            onCancel={() => setAdding(false)}
          />
        ) : null}
        {open === 0 && !adding ? (
          <EmptyState
            title={
              hidden === null
                ? 'Nothing open on this position'
                : 'Nothing open in what you can read'
            }
            detail="A value to add or approve, a notice without its payment, a paper to classify, a change to apply or a task stands here until it is done."
          />
        ) : null}
        {hidden === null ? null : (
          <p className="pb-meta" data-testid="deal-tasks-missing">
            {hidden}
          </p>
        )}
      </Card>
      <WorkLines lines={lines} roles={roles} today={asOf} log={log} />
      <DoneTasks about={about} roles={roles} log={log} />
    </>
  );
}

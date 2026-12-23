import { useId, useState } from 'react';
import type { ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Button } from '@fluentui/react-components';
import type { RecordRef, TaskRow } from '@pb/contracts';
import { taskWork, workList } from '@pb/workflows';
import { meQuery } from '../../app/queries.js';
import { UnavailableState } from '../../components/UnavailableState.js';
import { Card, EmptyLine, RowsSkeleton, SectionHeader } from '../../components/ui.js';
import { today } from '../../lib/day.js';
import { formatDate, plural } from '../../lib/format.js';
import { resultSuffix, useActionLog } from '../../lib/workflow.js';
import type { ActionLog } from '../../lib/workflow.js';
import { useNextPlace } from '../book/next-place.js';
import { describeTaskError, tasksQuery, useTaskCommand } from './api.js';
import { mayFinish, mayWriteTasks } from './list.js';
import { TaskForm } from './TaskForm.js';
import { WorkLines } from './WorkLines.js';
import './work.css';

/** "Done on Jun 2, 2025 by Riley Alder. The answer went out.": what came of a finished task. */
function closedWords({ closed, question }: TaskRow): string {
  if (closed === null) return 'Done';
  const by = closed.by === null ? '' : ` by ${closed.by.name}`;
  const asked = question === null ? '' : `Asked by ${question.askedBy}. `;
  return `${asked}Done on ${formatDate(closed.on)}${by}.${closed.note === null ? '' : ` ${closed.note}`}`;
}

/** What was finished about a record, or about any, with its note: asked for when somebody looks. */
export function DoneTasks({
  about,
  roles,
  log,
}: {
  about: RecordRef | null;
  roles: readonly string[];
  log: ActionLog;
}): ReactNode {
  const [open, setOpen] = useState(false);
  const q = useQuery({ ...tasksQuery(about, 'done'), enabled: open });
  const command = useTaskCommand();
  const me = useQuery(meQuery).data?.userId;
  const tasks = q.data?.items ?? [];
  // One that is opened again leaves the list, and its button goes with it.
  const show = useId();
  useNextPlace(tasks.length, [show]);
  const reopen = (task: TaskRow): void =>
    command.mutate(
      { id: task.id, rowVersion: task.rowVersion, body: { command: 'reopen' } },
      {
        onSuccess: () => log.record('good', `"${task.title}" is open again ${resultSuffix()}`),
        onError: (error) => log.record('bad', `Open again: ${describeTaskError(error)}`),
      },
    );
  return (
    <div className="pb-work-done" data-testid="work-done">
      <Button
        id={show}
        size="small"
        appearance="subtle"
        aria-expanded={open}
        onClick={() => setOpen((was) => !was)}
      >
        {open ? 'Hide finished tasks' : 'Show finished tasks'}
      </Button>
      {!open ? null : q.isPending ? (
        <RowsSkeleton rows={2} label="Loading the finished tasks" />
      ) : q.isLoadingError ? (
        <UnavailableState inline error={q.error} subject="Finished tasks" />
      ) : tasks.length === 0 ? (
        <EmptyLine title="No task has been finished yet." />
      ) : (
        <ul className="pb-work-lines" aria-label="Finished tasks">
          {tasks.map((task) => (
            <li key={task.id} className="pb-work-line">
              <div className="pb-work-what">
                <span className="pb-work-title">{task.title}</span>
                <span className="pb-work-small">
                  {about !== null || task.about === null ? null : `${task.about.name}. `}
                  {closedWords(task)}
                </span>
              </div>
              {mayFinish(roles, me !== undefined && task.owner?.id === me) ? (
                <div className="pb-work-do">
                  <Button
                    size="small"
                    appearance="subtle"
                    aria-label={`Open again: ${task.title}`}
                    disabledFocusable={command.isPending}
                    onClick={() => reopen(task)}
                  >
                    Open again
                  </Button>
                </div>
              ) : null}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/**
 * The tasks about one record, on its page: a client's questions stand on the client's page. The
 * same lines My work shows, by the same rule.
 */
export function RecordTasks({
  about,
  title = 'Tasks',
  empty,
}: {
  about: RecordRef;
  title?: string;
  /** What will stand here, when nothing does. */
  empty: string;
}): ReactNode {
  const me = useQuery(meQuery).data;
  const q = useQuery(tasksQuery(about, 'open'));
  const log = useActionLog();
  const [adding, setAdding] = useState(false);
  const add = useId();
  useNextPlace(adding ? 1 : 0, [add]);
  const roles = me?.roles ?? [];
  const writes = mayWriteTasks(roles);
  // The portal's own list says what the reader may not see; here there is nothing to say of it.
  if (q.isLoadingError) return null;
  const day = today();
  const items = (q.data?.items ?? []).map((task) => taskWork(task)).filter((one) => one !== null);
  const { lines } = workList(items, { is: me === undefined ? [] : [me.userId], roles }, day);
  return (
    <Card testId="record-tasks" id="tasks">
      <SectionHeader
        aside={lines.length === 0 ? undefined : plural(lines.length, 'open task')}
        {...(writes && !adding
          ? {
              actions: (
                <Button id={add} size="small" onClick={() => setAdding(true)}>
                  Add a task
                </Button>
              ),
            }
          : {})}
      >
        {title}
      </SectionHeader>
      {adding ? (
        <TaskForm
          about={about}
          log={log}
          onDone={() => setAdding(false)}
          onCancel={() => setAdding(false)}
        />
      ) : null}
      {q.isPending ? (
        <RowsSkeleton rows={2} label="Loading the tasks" />
      ) : lines.length === 0 && !adding ? (
        <EmptyLine title={empty} />
      ) : null}
      <WorkLines lines={lines} roles={roles} today={day} log={log} grouped={false} />
      <DoneTasks about={about} roles={roles} log={log} />
    </Card>
  );
}

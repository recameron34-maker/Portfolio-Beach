import type { ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Button } from '@fluentui/react-components';
import type { BookFile, Principal } from '@pb/contracts';
import { describeActionError } from '../../app/mutations.js';
import { meQuery } from '../../app/queries.js';
import { Card, SectionHeader } from '../../components/ui.js';
import type { ActionLog } from '../../lib/workflow.js';
import { count, isPaper } from './book.js';
import { toRemember, TRYING } from './labels.js';
import type { ToRemember } from './labels.js';
import { fileLabelsQuery, proposesLabels, readsLabels, useRememberLabel } from './labels-api.js';
import { LabelLine } from './LabelLine.js';
import './book.css';

/** One field that was given by hand, and the question whether it is read by itself next time. */
function Given({
  given: { first, times },
  fileId,
  me,
  log,
}: {
  given: ToRemember;
  fileId: string;
  me: Pick<Principal, 'userId' | 'roles'>;
  log: ActionLog;
}): ReactNode {
  const remember = useRememberLabel(fileId);
  const { rowId, field, manager, remembered } = first;
  if (remembered !== null) return <LabelLine label={remembered} me={me} log={log} />;
  return (
    <>
      <div className="pb-checked-head">
        <div className="pb-gap-what">
          <span className="pb-gap-name">{field.label}</span>
          <span className="pb-meta-list">
            {manager === null ? null : <span>{manager.name}</span>}
            {times === 1 ? null : <span>On {count(times)} accounts</span>}
          </span>
        </div>
        {manager === null ? null : (
          <Button
            size="small"
            aria-label={`Read it here next time: ${field.label}`}
            disabledFocusable={remember.isPending}
            onClick={() => remember.mutate({ rowId, field: field.key })}
          >
            Read it here next time
          </Button>
        )}
      </div>
      {manager === null ? (
        <span className="pb-book-under">
          The record does not say who manages this investment. Say who does on its page, and its
          label can be remembered here.
        </span>
      ) : null}
      <span className="pb-book-under" aria-live="polite">
        {remember.isPending ? TRYING : remember.isError ? describeActionError(remember.error) : ''}
      </span>
    </>
  );
}

/**
 * What a person gave by hand of a paper that is on record, each with the question whether it is
 * read there next time (docs/18 section 29, decision 0041 D41). Asked where the paper is, right
 * after its rows were added. Nothing is asked of a paper that is not kept: it cannot be read again.
 */
export function ReadNextTime({ file, log }: { file: BookFile; log: ActionLog }): ReactNode {
  const me = useQuery(meQuery).data;
  const isAsked =
    me !== undefined &&
    readsLabels(me.roles) &&
    isPaper(file) &&
    file.rows.some(({ status }) => status === 'promoted');
  const labels = useQuery({ ...fileLabelsQuery(file.id), enabled: isAsked });
  if (me === undefined || labels.data?.kept !== true) return null;
  const mayAsk = proposesLabels(me.roles);
  const given = toRemember(labels.data.items).filter(
    ({ first }) => mayAsk || first.remembered !== null,
  );
  if (given.length === 0) return null;
  return (
    <Card testId="read-next-time">
      <SectionHeader>Read by itself next time</SectionHeader>
      <p className="pb-meta pb-checked-about">
        {given.length === 1 ? 'This was' : 'These were'} given by hand. Where a manager always calls
        a figure the same, its words can be remembered for the papers of that manager. They are
        tried on the papers on record first and wait for an approver.
      </p>
      <ul className="pb-item-list" aria-label="Given by hand on this paper">
        {given.map((one) => (
          <li key={one.key} className="pb-checked" data-testid={`given-${one.first.field.key}`}>
            <Given given={one} fileId={file.id} me={me} log={log} />
          </li>
        ))}
      </ul>
    </Card>
  );
}

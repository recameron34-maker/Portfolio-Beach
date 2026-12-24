import { useState } from 'react';
import type { ReactNode } from 'react';
import { Link } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import type { PapersOfManager, Principal, RememberedLabel } from '@pb/contracts';
import { previewMode } from '../../app/env.js';
import { meQuery } from '../../app/queries.js';
import {
  Card,
  EmptyState,
  NumCell,
  PageHeader,
  PageSkeleton,
  SectionHeader,
} from '../../components/ui.js';
import { TableWrap } from '../../components/TableWrap.js';
import { UnavailableState } from '../../components/UnavailableState.js';
import { ActionStatus } from '../../components/WorkflowActions.js';
import { plural } from '../../lib/format.js';
import { useActionLog } from '../../lib/workflow.js';
import type { ActionLog } from '../../lib/workflow.js';
import { AddFilesLine } from './AddFilesLine.js';
import { count } from './book.js';
import { LabelLine } from './LabelLine.js';
import { leadOf, papersFile, whichWords } from './labels.js';
import { labelsQuery } from './labels-api.js';
import { LongList } from './LeftOut.js';
import { OwnDataOnly } from './OwnDataOnly.js';
import './book.css';

const TITLE = 'Papers by manager';

type Me = Pick<Principal, 'userId' | 'roles'>;

function Labels({
  name,
  labels,
  me,
  log,
}: {
  name: string;
  labels: readonly RememberedLabel[];
  me: Me;
  log: ActionLog;
}): ReactNode {
  return (
    <LongList
      label={name}
      lines={labels.map((label) => (
        <li key={label.id} className="pb-checked">
          <LabelLine label={label} me={me} log={log} />
        </li>
      ))}
    />
  );
}

/** The labels nobody reads by: kept for whoever would use one again, and out of the way until then. */
function OutOfUse(props: {
  labels: readonly RememberedLabel[];
  me: Me;
  log: ActionLog;
}): ReactNode {
  const [isOpen, setIsOpen] = useState(false);
  if (props.labels.length === 0) return null;
  return (
    <details
      className="pb-details"
      open={isOpen}
      onToggle={(event) => setIsOpen(event.currentTarget.open)}
    >
      <summary>{plural(props.labels.length, 'label')} not in use</summary>
      {isOpen ? <Labels name="Labels not in use" {...props} /> : null}
    </details>
  );
}

/** How much of what was read from each manager's papers a person had to give. */
function PapersTable({ rows }: { rows: readonly PapersOfManager[] }): ReactNode {
  return (
    <TableWrap label={TITLE} file={papersFile(rows)}>
      <table className="pb-table" aria-label={TITLE}>
        <thead>
          <tr>
            <th scope="col">Manager</th>
            <th scope="col">Kind of paper</th>
            <th scope="col" className="num">
              Papers
            </th>
            <th scope="col" className="num">
              Fields filled
            </th>
            <th scope="col" className="num">
              By hand
            </th>
            <th scope="col">Which</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={`${row.manager.id} ${row.paperKind}`}>
              <th scope="row">
                <Link to="/sponsors/$id" params={{ id: row.manager.id }}>
                  {row.manager.name}
                </Link>
              </th>
              <td>{row.paper}</td>
              <NumCell>{count(row.papers)}</NumCell>
              <NumCell>{count(row.figures)}</NumCell>
              <NumCell>{count(row.byHand)}</NumCell>
              <td>{whichWords(row)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </TableWrap>
  );
}

function PapersByManager(): ReactNode {
  // Who may put a label in use goes by the roles of the person who reads it.
  const me = useQuery(meQuery);
  const answer = useQuery(labelsQuery);
  const log = useActionLog();
  if (me.isPending || answer.isPending) return <PageSkeleton rows={6} />;
  if (answer.isError || me.data === undefined)
    return (
      <>
        <PageHeader title={TITLE} />
        <UnavailableState error={answer.error ?? me.error} subject={TITLE} />
      </>
    );
  const { papers, labels } = answer.data;
  const inState = (state: RememberedLabel['state']): RememberedLabel[] =>
    labels.filter((label) => label.state === state);
  const [waiting, inUse, off] = [inState('proposed'), inState('in_use'), inState('off')];
  const shown = { me: me.data, log };
  return (
    <>
      <PageHeader title={TITLE} />
      <ActionStatus latest={log.latest} testId="labels-status" />
      {papers.length === 0 && labels.length === 0 ? (
        <>
          <EmptyState
            title="Nothing on record was read from a paper yet"
            detail="Once a statement, a notice or a quarterly report is on record, its manager stands here with how much of it a person had to give by hand."
            testId="labels-empty"
          />
          <AddFilesLine />
        </>
      ) : (
        <>
          <p className="pb-meta" data-testid="labels-lead">
            {leadOf(papers)}
          </p>
          {waiting.length === 0 ? null : (
            <Card testId="labels-waiting">
              <SectionHeader aside={plural(waiting.length, 'label')}>
                Waits for an approver
              </SectionHeader>
              <Labels name="Labels that wait for an approver" labels={waiting} {...shown} />
            </Card>
          )}
          <Card testId="labels-papers">
            <SectionHeader>What needed a hand</SectionHeader>
            <PapersTable rows={papers} />
          </Card>
          <Card testId="labels-remembered">
            <SectionHeader aside={inUse.length === 0 ? undefined : plural(inUse.length, 'label')}>
              Remembered
            </SectionHeader>
            {inUse.length === 0 ? (
              <p className="pb-meta pb-checked-about">
                No label is in use. On the page of a paper that was added, whatever was given by
                hand there can be read by itself next time.
              </p>
            ) : (
              <Labels name="Labels in use" labels={inUse} {...shown} />
            )}
            <OutOfUse labels={off} {...shown} />
          </Card>
        </>
      )}
    </>
  );
}

/**
 * Papers by manager (docs/04 M4, docs/18 section 29, decision 0041 D41): how many of the figures
 * read from each manager's papers a person had to give, and the labels that are remembered so that
 * the next paper needs none.
 */
export function PapersByManagerPage(): ReactNode {
  return previewMode ? <OwnDataOnly title={TITLE} /> : <PapersByManager />;
}

import { useState } from 'react';
import type { ReactNode } from 'react';
import { Link, useSearch } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import type { CheckedLine, CheckedStatement } from '@pb/contracts';
import { previewMode } from '../../app/env.js';
import { meQuery, statementsQuery } from '../../app/queries.js';
import {
  Badge,
  Card,
  EmptyState,
  NumCell,
  PageHeader,
  PageSkeleton,
  SectionHeader,
  Subhead,
} from '../../components/ui.js';
import { DownloadTable } from '../../components/DownloadTable.js';
import { TableWrap } from '../../components/TableWrap.js';
import { UnavailableState } from '../../components/UnavailableState.js';
import { ActionStatus } from '../../components/WorkflowActions.js';
import { formatDate, MISSING } from '../../lib/format.js';
import { useNarrowScreen } from '../../lib/media.js';
import { useActionLog } from '../../lib/workflow.js';
import { AddFilesLine } from './AddFilesLine.js';
import {
  differenceOf,
  GROUPS,
  GROUP_WORDS,
  groupOf,
  leadWords,
  lineName,
  ofWhich,
  openWords,
  paymentMissing,
  resultOf,
  SAID_BY,
  statementsFile,
} from './against-record.js';
import type { Group } from './against-record.js';
import { amountText, count } from './book.js';
import { LongList } from './LeftOut.js';
import { ofInvestment } from './of-investment.js';
import { OwnDataOnly } from './OwnDataOnly.js';
import { EditRecordButton, RecordButton } from './RecordButton.js';
import './book.css';

const TITLE = 'Statement against record';

type OnSaid = (tone: 'good' | 'bad', words: string) => void;

/* ---- The lines of one statement ---- */

const isApart = (line: CheckedLine): boolean =>
  line.answer === 'differs' && line.because !== 'same_difference';

/** By how much a line differs. Amber is for what a person has to look at, and for nothing else. */
function Difference({ line, currency }: { line: CheckedLine; currency: string }): ReactNode {
  const words = differenceOf(line, currency);
  return isApart(line) ? <Badge tone="watch">{words}</Badge> : words;
}

/** What ours is, and what sets the two apart or why they are not compared. */
function Says({ line }: { line: CheckedLine }): ReactNode {
  return line.says === null ? null : <span className="pb-book-under">{line.says}</span>;
}

/** On a wide screen: a row for each line, with its sentence under it. */
function LinesTable({ said, name }: { said: CheckedStatement; name: string }): ReactNode {
  const amount = (value: string): string => amountText(value, said.currency);
  return (
    <TableWrap label={name} file="above">
      <table className="pb-table pb-checked-lines" aria-label={name}>
        <thead>
          <tr>
            <th scope="col">Line</th>
            <th scope="col" className="num">
              {SAID_BY[said.source]}
            </th>
            <th scope="col" className="num">
              Our record
            </th>
            <th scope="col" className="num">
              Difference
            </th>
          </tr>
        </thead>
        <tbody>
          {said.lines.flatMap((line) => [
            <tr key={line.line} data-line={line.line}>
              <th scope="row">{lineName(line)}</th>
              <NumCell>{amount(line.stated)}</NumCell>
              <NumCell>{line.ours === null ? MISSING : amount(line.ours)}</NumCell>
              <td className="num">
                <Difference line={line} currency={said.currency} />
              </td>
            </tr>,
            ...(line.says === null
              ? []
              : [
                  <tr key={`${line.line}-says`} className="pb-under-row">
                    <td colSpan={4}>
                      <Says line={line} />
                    </td>
                  </tr>,
                ]),
          ])}
        </tbody>
      </table>
    </TableWrap>
  );
}

/** On a phone: each line with its two amounts under it, so that nothing scrolls sideways. */
function LinesList({ said, name }: { said: CheckedStatement; name: string }): ReactNode {
  const amount = (value: string): string => amountText(value, said.currency);
  return (
    <ul className="pb-item-list" aria-label={name}>
      {said.lines.map((line) => (
        <li key={line.line} className="pb-book-row-card" data-line={line.line}>
          <span className="pb-book-row-card-head">
            <span>{lineName(line)}</span>
            <span>
              <Difference line={line} currency={said.currency} />
            </span>
          </span>
          <dl className="pb-book-row-facts">
            <div>
              <dt>{SAID_BY[said.source]}</dt>
              <dd>{amount(line.stated)}</dd>
            </div>
            <div>
              <dt>Our record</dt>
              <dd>{line.ours === null ? MISSING : amount(line.ours)}</dd>
            </div>
          </dl>
          <Says line={line} />
        </li>
      ))}
    </ul>
  );
}

function Lines({ said }: { said: CheckedStatement }): ReactNode {
  const isNarrow = useNarrowScreen();
  const name = `${said.name}, ${said.vehicleName}, ${ofWhich(said)}`;
  return isNarrow ? <LinesList said={said} name={name} /> : <LinesTable said={said} name={name} />;
}

/** The lines of a statement that is no matter for a person, drawn once somebody asks for them. */
function FoldedLines({ said }: { said: CheckedStatement }): ReactNode {
  const [isOpen, setIsOpen] = useState(false);
  return (
    <details
      className="pb-details"
      open={isOpen}
      onToggle={(event) => setIsOpen(event.currentTarget.open)}
    >
      <summary>
        Line by line
        <span className="pb-visually-hidden">
          , {said.name}, {said.vehicleName}, {ofWhich(said)}
        </span>
      </summary>
      {isOpen ? <Lines said={said} /> : null}
    </details>
  );
}

/* ---- What can be done from here ---- */

/** The paper it was read from, the forms that put either side right, and its other statements. */
function WhereNext({
  said,
  alone,
  onSaid,
}: {
  said: CheckedStatement;
  /** The page shows this account alone, with every statement of it. */
  alone: boolean;
  onSaid: OnSaid;
}): ReactNode {
  const { paper, number, others } = said;
  const account = said.investmentId ?? said.commitmentId;
  const about = `${said.name} in ${said.vehicleName}`;
  const missing = paymentMissing(said);
  return (
    <div className="pb-actions pb-checked-next">
      {missing === null || number === null ? null : (
        <RecordButton
          kind="cash_flow"
          fixed={ofInvestment('cash_flow', number)}
          begin={{ flowType: `flow_type.${missing}` }}
          about={about}
          onSaid={onSaid}
        />
      )}
      {said.differs === 0 || said.source !== 'capital_account' ? null : (
        <EditRecordButton
          kind="statement"
          id={said.statementId}
          name={number ?? said.name}
          about={`${about}, ${formatDate(said.asOf)}`}
          words="Edit statement"
          onSaid={onSaid}
        />
      )}
      {paper === null ? null : (
        <Link
          to="/documents/$id"
          params={{ id: paper.documentId }}
          search={paper.page === null ? {} : { page: paper.page }}
        >
          Open its paper{paper.page === null ? '' : `, page ${paper.page}`}
        </Link>
      )}
      {alone || others === 0 ? null : (
        <Link to="/data/statements" search={account === null ? {} : { account }}>
          {others === 1 ? '1 other statement' : `${count(others)} other statements`}
        </Link>
      )}
    </div>
  );
}

/* ---- The accounts ---- */

/** Whose account it is: its name, then its number, its vehicle and its client. */
function Whose({ said }: { said: CheckedStatement }): ReactNode {
  const { investmentId, name, number, vehicleName, clientName } = said;
  return (
    <>
      {investmentId === null ? (
        <span className="pb-gap-name">{name}</span>
      ) : (
        <Link to="/portfolio/$id" params={{ id: investmentId }}>
          {name}
        </Link>
      )}
      <span className="pb-meta-list">
        {number === null ? null : <span>{number}</span>}
        <span>{vehicleName}</span>
        {clientName === null ? null : <span>{clientName}</span>}
        <span>{ofWhich(said)}</span>
      </span>
    </>
  );
}

function Account({
  said,
  group,
  onSaid,
}: {
  said: CheckedStatement;
  group: Group;
  onSaid: OnSaid;
}): ReactNode {
  const { tone, words } = resultOf(said);
  const open = openWords(said);
  const isShown = group === 'differs';
  return (
    <li className="pb-checked" data-testid={`checked-${said.statementId}`}>
      <div className="pb-checked-head">
        <div className="pb-gap-what">
          <Whose said={said} />
        </div>
        <Badge tone={tone}>{words}</Badge>
      </div>
      {isShown || open === null ? null : <span className="pb-meta">{open}</span>}
      {isShown ? <Lines said={said} /> : <FoldedLines said={said} />}
      <WhereNext said={said} alone={false} onSaid={onSaid} />
    </li>
  );
}

function GroupCard({
  group,
  items,
  onSaid,
}: {
  group: Group;
  items: readonly CheckedStatement[];
  onSaid: OnSaid;
}): ReactNode {
  const { title, about } = GROUP_WORDS[group];
  if (items.length === 0) return null;
  return (
    <Card testId={`statements-${group}`}>
      <SectionHeader aside={items.length === 1 ? '1 account' : `${count(items.length)} accounts`}>
        {title}
      </SectionHeader>
      {about === null ? null : <p className="pb-meta pb-checked-about">{about}</p>}
      <LongList
        label={title}
        lines={items.map((said) => (
          <Account key={said.statementId} said={said} group={group} onSaid={onSaid} />
        ))}
      />
    </Card>
  );
}

/** Every account with the latest statement of it, those that differ first. */
function EveryAccount(): ReactNode {
  // Who may put either side right goes by the roles of the person who reads it.
  const me = useQuery(meQuery);
  const statements = useQuery(statementsQuery());
  const log = useActionLog();
  if (me.isPending || statements.isPending) return <PageSkeleton rows={8} />;
  if (statements.isError)
    return (
      <>
        <PageHeader title={TITLE} />
        <UnavailableState error={statements.error} subject={TITLE} />
      </>
    );
  const { asOf, items } = statements.data;
  return (
    <>
      <PageHeader
        title={TITLE}
        meta={`As of ${formatDate(asOf)}`}
        actions={
          items.length === 0 ? undefined : <DownloadTable file={statementsFile(statements.data)} />
        }
      />
      <ActionStatus latest={log.latest} testId="statements-status" />
      {items.length === 0 ? (
        <>
          <EmptyState
            title="No statement to compare yet"
            detail="Once a capital account statement or a schedule is on record, each line of it stands here beside what our own payments, notices and values give."
            testId="statements-empty"
          />
          <AddFilesLine />
        </>
      ) : (
        <>
          <p className="pb-meta" data-testid="statements-lead">
            {leadWords(statements.data)}
          </p>
          {GROUPS.map((group) => (
            <GroupCard
              key={group}
              group={group}
              items={items.filter((said) => groupOf(said) === group)}
              onSaid={log.record}
            />
          ))}
        </>
      )}
    </>
  );
}

/** One account with every statement of it, the newest first. */
function OneAccount({ account }: { account: string }): ReactNode {
  // Who may put either side right goes by the roles of the person who reads it.
  const me = useQuery(meQuery);
  const statements = useQuery(statementsQuery(account));
  const log = useActionLog();
  if (me.isPending || statements.isPending) return <PageSkeleton rows={8} />;
  const crumbs = [{ label: TITLE, to: '/data/statements' }];
  const { data } = statements;
  const [first] = data?.items ?? [];
  if (data === undefined || first === undefined)
    return (
      <>
        <PageHeader title={TITLE} crumbs={crumbs} />
        {statements.isError ? (
          <UnavailableState error={statements.error} subject={TITLE} />
        ) : (
          <EmptyState
            title="No statement to compare"
            detail="No capital account statement and no schedule of this account is on record, or none gives a line that can be compared."
            testId="statements-empty"
          />
        )}
      </>
    );
  const { name, number, vehicleName, clientName, investmentId } = first;
  return (
    <>
      <PageHeader
        title={name}
        crumbs={crumbs}
        meta={
          <span className="pb-meta-list">
            {investmentId === null ? null : (
              <span>
                <Link to="/portfolio/$id" params={{ id: investmentId }}>
                  {number ?? 'The investment'}
                </Link>
              </span>
            )}
            <span>{vehicleName}</span>
            {clientName === null ? null : <span>{clientName}</span>}
          </span>
        }
      />
      <ActionStatus latest={log.latest} testId="statements-status" />
      <Card testId="statements-of-one">
        <SectionHeader
          aside={GROUP_WORDS.differs.about}
          actions={<DownloadTable file={statementsFile(data, account)} />}
        >
          Statements against our record
        </SectionHeader>
        <LongList
          label="Statements against our record"
          lines={data.items.map((said) => {
            const { tone, words } = resultOf(said);
            return (
              <li
                key={said.statementId}
                className="pb-checked"
                data-testid={`checked-${said.statementId}`}
              >
                <div className="pb-checked-head">
                  <Subhead>{ofWhich(said)}</Subhead>
                  <Badge tone={tone}>{words}</Badge>
                </div>
                <Lines said={said} />
                <WhereNext said={said} alone onSaid={log.record} />
              </li>
            );
          })}
        />
      </Card>
    </>
  );
}

/**
 * Statement against record (docs/04 M1, decision 0041 D41): each line of the latest statement of
 * every account beside what our own record gives for it. The API says which differ and why; the
 * page corrects nothing and leads to the form that does.
 */
export function AgainstRecordPage(): ReactNode {
  const { account } = useSearch({ from: '/app/data/statements' });
  if (previewMode) return <OwnDataOnly title={TITLE} />;
  return account === undefined ? <EveryAccount /> : <OneAccount key={account} account={account} />;
}

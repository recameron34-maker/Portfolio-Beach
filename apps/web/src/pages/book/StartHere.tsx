import type { ReactNode } from 'react';
import { Link, useNavigate } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import { Button } from '@fluentui/react-components';
import { privateMode } from '../../app/env.js';
import { meQuery } from '../../app/queries.js';
import { Card, SectionHeader, Subhead } from '../../components/ui.js';
import { ActionStatus } from '../../components/WorkflowActions.js';
import { useActionLog } from '../../lib/workflow.js';
import { canUse } from './book.js';
import { DownloadButton } from './DownloadButton.js';
import { downloadBlank } from './downloads.js';
import './book.css';

/** The files that fill the portal, each with what it gives, in the order in which they help. */
const HELPS: readonly { name: string; gives: string }[] = [
  {
    name: 'Holdings schedule',
    gives: 'Every position with its vehicle, cost and value at one date',
  },
  {
    name: 'Fund commitments',
    gives: "What each vehicle committed to a sponsor's fund, and what is unfunded",
  },
  {
    name: 'Cash flows',
    gives: 'Every contribution and distribution with its date, which an IRR needs',
  },
  { name: 'Quarterly figures', gives: 'Revenue, EBITDA and net debt of each company' },
  { name: 'Statements', gives: "The balances of each fund's capital account statement" },
];

/** What helps most, and the two ways in for what nobody keeps in a file. */
function WhatHelps(): ReactNode {
  return (
    <>
      <Subhead>What helps most, in this order</Subhead>
      <ol className="pb-start-list" aria-label="What helps most, in this order">
        {HELPS.map(({ name, gives }) => (
          <li key={name}>
            <span className="pb-start-name">{name}</span>
            <span className="pb-start-gives">{gives}</span>
          </li>
        ))}
      </ol>
      <p className="pb-note">
        Not kept in a file? Fill in the blank workbook, which has a sheet for each kind of record,
        or add one at a time under <Link to="/data/records">Records</Link>.
      </p>
      {privateMode ? (
        <p className="pb-note">
          The <Link to="/guide">Guide</Link> says what comes after that: day by day, each quarter,
          and where a figure comes from.
        </p>
      ) : null}
    </>
  );
}

/**
 * What Home leads with while no holding and no commitment is on record: that nothing is there, and
 * the way to fill it. The figures come in its place with the first file taken in.
 */
export function StartHere(): ReactNode {
  const navigate = useNavigate();
  const log = useActionLog();
  const roles = useQuery(meQuery).data?.roles ?? [];
  const mayRead = canUse(roles, 'read');
  return (
    <Card testId="start-here">
      <SectionHeader>Start here</SectionHeader>
      <p className="pb-start-lead">
        The portfolio is empty: no holding and no fund commitment is on record yet.{' '}
        {mayRead
          ? 'Add the workbooks your team keeps and the PDFs its managers send, as they are. You see what was read before anything is added.'
          : 'Operations adds the files the team keeps.'}{' '}
        {!mayRead && canUse(roles, 'enter') ? (
          <>
            You can add a record by hand under <Link to="/data/records">Records</Link>.
          </>
        ) : null}
      </p>
      {mayRead ? (
        <>
          <div className="pb-actions">
            <Button appearance="primary" onClick={() => void navigate({ to: '/data/add' })}>
              Add files
            </Button>
            <DownloadButton
              label="Download a blank workbook"
              make={downloadBlank}
              onSaid={log.record}
            />
          </div>
          <ActionStatus latest={log.latest} testId="start-status" />
          <WhatHelps />
        </>
      ) : null}
    </Card>
  );
}

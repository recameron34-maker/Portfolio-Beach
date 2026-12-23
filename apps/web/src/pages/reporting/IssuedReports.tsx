import { useId } from 'react';
import type { ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { Button } from '@fluentui/react-components';
import type { WeeklyIssueSummary, WeeklyReport } from '@pb/contracts';
import { describeActionError } from '../../app/mutations.js';
import { meQuery } from '../../app/queries.js';
import { TableWrap } from '../../components/TableWrap.js';
import { Card, EmptyLine, SectionHeader } from '../../components/ui.js';
import { UnavailableState } from '../../components/UnavailableState.js';
import { ActionStatus } from '../../components/WorkflowActions.js';
import { formatDate, formatDateTime } from '../../lib/format.js';
import { tableFile } from '../../lib/table-file.js';
import type { FileColumn } from '../../lib/table-file.js';
import { blockedTitle, useActionLog } from '../../lib/workflow.js';
import { FILE_FORMAT_WORDS } from './packages/packages.js';
import { WayToCite } from './WayToCite.js';
import {
  heldSentence,
  positionsCell,
  useIssueWeeklyReport,
  weeklyIssuesQuery,
} from './weekly-issues.js';

const filesOf = (row: WeeklyIssueSummary): string =>
  row.files.length === 0
    ? 'None'
    : row.files.map((file) => FILE_FORMAT_WORDS[file.format]).join(', ');
const ISSUES: readonly FileColumn<WeeklyIssueSummary>[] = [
  ['As of', 'day', (row) => row.asOf],
  ['Positions', 'text', positionsCell],
  ['Files', 'text', filesOf],
  ['Issued by', 'text', (row) => row.issuedBy],
  ['Issued', 'moment', (row) => row.issuedAt],
];

/** The role that issues the weekly report (docs/18 section 23). */
const ISSUE_ROLES = ['operations'];

/**
 * The issued reports under the live one (docs/04 M12): operations issue the report on the page,
 * and every issue the reader can read whole is listed, newest first, each opening at its own
 * address. An issue with a position behind a wall the reader is outside is not listed at all.
 * An issue is named by its as-of date and the time it was issued, and by no number: a number of
 * the date's issues would count those the reader cannot read too (decision 0031, D29 as amended).
 * This section belongs to the page, not to the report, so it never prints.
 */
export function IssuedReports({ report }: { report: WeeklyReport }): ReactNode {
  const me = useQuery(meQuery);
  const q = useQuery(weeklyIssuesQuery);
  const issue = useIssueWeeklyReport();
  const log = useActionLog();
  const canIssue = (me.data?.roles ?? []).some((r) => ISSUE_ROLES.includes(r));
  const blocked = blockedTitle({ allowed: canIssue, roles: ISSUE_ROLES });
  const blockedId = useId();
  const send = (): void =>
    // The date of the report on the page: what was read is what is issued.
    issue.mutate(
      { asOf: report.asOf },
      {
        onSuccess: (made) =>
          log.record(
            'good',
            `Issued the report as of ${formatDate(made.asOf)} on ${formatDateTime(made.issuedAt)}. ${heldSentence(made)}`,
          ),
        onError: (error) => log.record('bad', describeActionError(error)),
      },
    );
  return (
    <div className="pb-no-print" data-testid="weekly-issues">
      <ActionStatus latest={log.latest} testId="issue-status" />
      <WayToCite latest={log.latest} then="issue the report again" />
      <Card>
        <SectionHeader
          aside="Each is kept as its issuer read it and never changes"
          actions={
            <span className="pb-issue-action">
              {blocked === null ? null : (
                <span className="pb-issue-reason" id={blockedId}>
                  {blocked}
                </span>
              )}
              <Button
                appearance="primary"
                size="small"
                disabled={!canIssue || issue.isPending}
                {...(blocked === null ? {} : { title: blocked, 'aria-describedby': blockedId })}
                onClick={send}
              >
                Issue this report
              </Button>
            </span>
          }
        >
          Issued reports
        </SectionHeader>
        {q.isPending ? (
          <p className="pb-meta">Loading the issued reports.</p>
        ) : q.isError ? (
          <UnavailableState
            inline
            error={q.error}
            subject="Issued reports"
            testId="issues-unavailable"
          />
        ) : q.data.items.length === 0 ? (
          <EmptyLine
            title="No issued reports"
            detail="Operations issue the report above. Each issue is listed here."
            testId="issues-empty"
          />
        ) : (
          <TableWrap label="Issued reports" file={tableFile('issues', ISSUES, q.data.items)}>
            <table className="pb-table" aria-label="Issued reports">
              <thead>
                <tr>
                  <th>As of</th>
                  <th>Positions</th>
                  <th>Files</th>
                  <th>Issued by</th>
                  <th>Issued</th>
                </tr>
              </thead>
              <tbody>
                {q.data.items.map((row) => (
                  <tr key={row.id}>
                    <td className="pb-nowrap">
                      {/* The link's name says which issue it opens, by its date and its issue
                          time; the cell shows the date alone, and the time stands in its column. */}
                      <Link to="/reporting/issues/$id" params={{ id: row.id }}>
                        {formatDate(row.asOf)}
                        <span className="pb-visually-hidden">
                          , issued {formatDateTime(row.issuedAt)}
                        </span>
                      </Link>
                    </td>
                    {/* In words, of the positions this reader can read: never a count on record. */}
                    <td className="pb-nowrap">{positionsCell(row)}</td>
                    <td className="pb-nowrap">{filesOf(row)}</td>
                    <td className="pb-col-text">{row.issuedBy}</td>
                    <td className="pb-nowrap">{formatDateTime(row.issuedAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableWrap>
        )}
      </Card>
    </div>
  );
}

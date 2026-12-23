import type { ReactNode } from 'react';
import { Link } from '@tanstack/react-router';
import { Button, Switch } from '@fluentui/react-components';
import type { AuditEventRow, RecordPair } from '@pb/contracts';
import { Badge, TableWrap } from '../../components/ui.js';
import { formatDate, formatDateTime, MISSING } from '../../lib/format.js';
import { useMay } from '../book/may.js';
import { changeLines, recordAddress, whatWasDone } from './audit-words.js';
import type { Trail } from './use-audit-trail.js';

/*
 * The audit trail (SEC-11.1) as two pages show it: the whole of it under Admin, and one record's
 * own on the Activity tab. It opens on what changed; what somebody only opened is one switch away.
 */

export function OpenedSwitch({ opened, setOpened }: Trail): ReactNode {
  return (
    <Switch
      label="Also show what was only opened"
      checked={opened}
      onChange={(_e, d) => setOpened(d.checked)}
    />
  );
}

function RecordCell({ event }: { event: AuditEventRow }): ReactNode {
  const { record, entityId } = event;
  if (record !== null) {
    // What was taken out of the book has no page any more.
    const address = record.takenOut === true ? null : recordAddress(event);
    return (
      <>
        {address === null ? record.name : <Link to={address}>{record.name}</Link>}
        {record.date === null ? null : (
          <span className="pb-cell-sub">{formatDate(record.date)}</span>
        )}
        {record.takenOut === true ? (
          <span className="pb-cell-sub">Not in the book any more</span>
        ) : null}
      </>
    );
  }
  return entityId === null ? (
    <span className="pb-meta">none</span>
  ) : (
    <span className="pb-meta pb-truncated-id" title={entityId}>
      {entityId.slice(0, 8)}
    </span>
  );
}

/** A record that is not named here keeps its reason to itself, so nobody is told there was none. */
const noReason = ({ record, entityId }: AuditEventRow): string =>
  record === null && entityId !== null ? MISSING : 'none given';

/** The way to two records that were joined, for whoever may open them: a join is undone there. */
function ToTheTwo({ pair }: { pair: RecordPair }): ReactNode {
  return useMay('doubles') ? (
    <span className="pb-cell-sub">
      <Link to="/data/doubles/$kind/$stays/$leaves" params={pair}>
        Open the two
      </Link>
    </span>
  ) : null;
}

/** The events, and the older ones a page at a time. `named`: each says which record it is about. */
export function AuditEvents({
  trail: { trail, items = [] },
  label,
  named = false,
}: {
  trail: Trail;
  label: string;
  named?: boolean;
}): ReactNode {
  return (
    <>
      <TableWrap label={label}>
        <table className="pb-table" aria-label={label} aria-busy={trail.isPlaceholderData}>
          <thead>
            <tr>
              <th>Time</th>
              <th>Who</th>
              <th>What was done</th>
              {named ? <th>Record</th> : null}
              <th>Reason</th>
            </tr>
          </thead>
          <tbody>
            {items.map((e) => (
              <tr key={e.id}>
                <td className="pb-nowrap">{formatDateTime(e.at)}</td>
                <td>
                  {e.actorName ?? (
                    <Badge plain tone="neutral">
                      {e.actorType}
                    </Badge>
                  )}
                </td>
                <td title={`${e.action}, request ${e.requestId ?? 'none'}`}>
                  {whatWasDone(e.action, e.entity)}
                  {changeLines(e).map((line) => (
                    <span key={line} className="pb-cell-sub">
                      {line}
                    </span>
                  ))}
                  {e.pair === undefined ? null : <ToTheTwo pair={e.pair} />}
                </td>
                {named ? (
                  <td>
                    <RecordCell event={e} />
                  </td>
                ) : null}
                <td>{e.reason ?? <span className="pb-meta">{noReason(e)}</span>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
      {trail.hasNextPage ? (
        <p className="pb-documents-more">
          <Button
            size="small"
            appearance="secondary"
            disabled={trail.isFetchingNextPage}
            onClick={() => void trail.fetchNextPage()}
          >
            Show older events
          </Button>
        </p>
      ) : null}
    </>
  );
}

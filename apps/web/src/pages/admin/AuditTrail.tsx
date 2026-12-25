import type { ReactNode } from 'react';
import { Link, useNavigate } from '@tanstack/react-router';
import { Button, Switch } from '@fluentui/react-components';
import { UTC } from '@pb/calc';
import { EVERYTHING, FORMER_LISTS, LISTS } from '@pb/contracts';
import type {
  AuditEventRow,
  AuditPage,
  ListAddress,
  ListDefinition,
  RecordPair,
} from '@pb/contracts';
import { DownloadButton } from '../../components/DownloadTable.js';
import { TableWrap } from '../../components/TableWrap.js';
import { Badge } from '../../components/ui.js';
import { formatDate, formatDateTime, MISSING, plural } from '../../lib/format.js';
import type { FilterNames } from '../../lib/table-file.js';
import { useMay } from '../book/may.js';
import { changeLines, recordAddress, whatWasDone } from './audit-words.js';
import { takeEvidence } from './evidence.js';
import { TRAIL_PLACE } from './trail.js';

/*
 * The audit trail (SEC-11.1) as two pages show it: the whole of it under Admin, and one record's
 * own on the Activity tab. It opens on what changed; what somebody only opened is one switch away.
 * Its times are told in UTC: whoever reads it reads the same trail as everybody else.
 */

export function OpenedSwitch({
  isOn,
  onSwitch,
}: {
  isOn: boolean;
  onSwitch: (isOn: boolean) => void;
}): ReactNode {
  return (
    <Switch
      label="Also show what was only opened"
      checked={isOn}
      onChange={(_e, d) => onSwitch(d.checked)}
    />
  );
}

/** Every event under the filters, not the page of them alone, as a file with its hash. */
export function DownloadEvidence({
  address,
  names,
}: {
  address: ListAddress<'audit'>;
  /** What the page calls a person and a record. */
  names: FilterNames<'audit'>;
}): ReactNode {
  return (
    <DownloadButton
      title={LISTS.audit.title}
      // The API reads the events for the file, and not the page: the hash is over what it read.
      read={() => Promise.resolve(null)}
      make={(_nothing, reason) => takeEvidence(address, names, reason)}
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

const LISTED: Readonly<Record<string, ListDefinition>> = LISTS;
const titleOf = (list: string): string =>
  list === EVERYTHING.list ? EVERYTHING.title : (LISTED[list]?.title ?? FORMER_LISTS[list] ?? list);
/** Which list was taken away, and how much of it. */
function TakenLines({ taken }: Pick<AuditEventRow, 'taken'>): ReactNode {
  if (taken === null) return null;
  return (
    <>
      <span className="pb-cell-sub">
        {titleOf(taken.list)}, {plural(taken.rows, 'row')}
      </span>
      {taken.sha256 === null ? null : (
        <span className="pb-cell-sub pb-hash">SHA-256 {taken.sha256}</span>
      )}
    </>
  );
}

/** A page of events. `named`: each says which record it is about. */
export function AuditEvents({
  events,
  label,
  isStale,
  named = false,
}: {
  events: readonly AuditEventRow[];
  label: string;
  /** Whether others were asked for and are not here yet. */
  isStale: boolean;
  named?: boolean;
}): ReactNode {
  return (
    <TableWrap label={label} file="above">
      <table className="pb-table" aria-label={label} aria-busy={isStale}>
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
          {events.map((e) => (
            <tr key={e.id}>
              <td className="pb-nowrap">{formatDateTime(e.at, UTC)}</td>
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
                <TakenLines taken={e.taken} />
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
  );
}

/** The pages before this one and after it, each at an address of its own. */
export function TrailPages({
  page: { nextCursor, previousCursor },
}: {
  page: AuditPage;
}): ReactNode {
  const navigate = useNavigate();
  if (nextCursor === null && previousCursor === null) return null;
  const turn = (to: Partial<Record<(typeof TRAIL_PLACE)[number], string | null>>): void => {
    const search = (was: Record<string, unknown>): Record<string, unknown> => {
      const now = { ...was };
      for (const key of TRAIL_PLACE) delete now[key];
      return { ...now, ...to };
    };
    void navigate({ to: '.', search: search as never });
  };
  return (
    <p className="pb-pages">
      <Button
        size="small"
        appearance="secondary"
        disabledFocusable={previousCursor === null}
        onClick={() => turn({ newer: previousCursor })}
      >
        Newer events
      </Button>
      <Button
        size="small"
        appearance="secondary"
        disabledFocusable={nextCursor === null}
        onClick={() => turn({ older: nextCursor })}
      >
        Older events
      </Button>
    </p>
  );
}

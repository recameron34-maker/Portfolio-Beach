import type { ReactNode } from 'react';
import { Link } from '@tanstack/react-router';
import type { WireInstructionRow, WireInstructionState } from '@pb/contracts';
import { Badge, TableWrap } from '../../components/ui.js';
import { formatDate } from '../../lib/format.js';
import { humanizeState } from '../../lib/states.js';
import { wireTone } from '../../lib/states.js';
import type { FileColumn, TableFile } from '../../lib/table-file.js';
import { callbackWords, dayOf, kindLabel } from './wires.js';

export function WireStateBadge({ state }: { state: WireInstructionState }): ReactNode {
  return <Badge tone={wireTone(state)}>{humanizeState(state)}</Badge>;
}

/** The register as a file: the bank details as masked as they stand on the page (SEC-12.2). */
export const WIRES: readonly FileColumn<WireInstructionRow>[] = [
  ['Counterparty', 'text', (w) => w.counterparty.name],
  ['Kind', 'text', (w) => kindLabel(w.counterparty.kind)],
  ['Version', 'text', (w) => `Version ${w.version}`],
  ['State', 'text', (w) => humanizeState(w.state)],
  ['Bank details', 'text', (w) => w.bankDetailsMasked],
  ['Proposed', 'day', (w) => dayOf(w.proposedAt)],
  ['Proposed by', 'text', (w) => w.proposedBy.name],
  ['Callback', 'text', (w) => callbackWords(w.callback)],
  ['Active', 'text', (w) => (w.active ? 'Active' : 'No')],
];

/**
 * The versions of the register as one table, masked (SEC-12.2): the whole register on the
 * register page, held in a tall region whose header stays in view, and one counterparty's history
 * on the instruction page (currentId marks the version the page is about). Every row links to its
 * version.
 */
export function WireTable({
  rows,
  label,
  showCounterparty = true,
  currentId,
  tall = false,
  file,
  rowProps,
}: {
  rows: readonly WireInstructionRow[];
  label: string;
  showCounterparty?: boolean;
  currentId?: string | undefined;
  tall?: boolean;
  /** 'above' where the page has the button over the table. */
  file: 'above' | TableFile;
  /** The wash on the row the reader's own command added. */
  rowProps?: ((id: string) => object) | undefined;
}): ReactNode {
  return (
    <TableWrap label={label} tall={tall} file={file}>
      <table className="pb-table" aria-label={label}>
        <thead>
          <tr>
            {showCounterparty ? <th>Counterparty</th> : null}
            <th>Version</th>
            <th>State</th>
            <th>Bank details</th>
            <th>Proposed</th>
            <th>Callback</th>
            <th>Active</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((w) => (
            <tr
              key={w.id}
              {...(w.id === currentId ? { 'aria-current': 'true' as const } : {})}
              {...rowProps?.(w.id)}
            >
              {showCounterparty ? (
                <td>
                  <Link to="/capital-activity/wires/$id" params={{ id: w.id }}>
                    {w.counterparty.name}
                  </Link>
                  <span className="pb-cell-sub">{kindLabel(w.counterparty.kind)}</span>
                </td>
              ) : null}
              <td className="pb-nowrap">
                {showCounterparty ? (
                  `Version ${w.version}`
                ) : (
                  <Link to="/capital-activity/wires/$id" params={{ id: w.id }}>
                    Version {w.version}
                  </Link>
                )}
                {w.id === currentId ? <span className="pb-meta"> (this page)</span> : null}
              </td>
              <td>
                <WireStateBadge state={w.state} />
              </td>
              <td className="pb-nowrap pb-wire-masked">{w.bankDetailsMasked}</td>
              <td className="pb-nowrap">
                {w.proposedBy.name}, {formatDate(dayOf(w.proposedAt))}
              </td>
              <td>
                {w.callback?.result === 'not_confirmed' ? (
                  // A callback that did not confirm stands out on its row (SEC-12.2).
                  <span className="pb-cap-subject">
                    <Badge tone="bad">Callback failed</Badge>
                    <span>{callbackWords(w.callback)}</span>
                  </span>
                ) : (
                  callbackWords(w.callback)
                )}
              </td>
              <td>
                {w.active ? <Badge tone="good">Active</Badge> : <span className="pb-meta">No</span>}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </TableWrap>
  );
}

import { useState } from 'react';
import type { ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { SecurityHolding } from '@pb/contracts';
import { UnavailableState } from '../../components/UnavailableState.js';
import { RowsSkeleton } from '../../components/ui.js';
import { useAmounts } from '../../lib/amounts.js';
import { classHistoryQuery } from './api.js';
import { classHistory } from './history.js';
import type { Change } from './history.js';
import { SourceLine } from './SourceLine.js';

/** "Issue price: $12.50, was $10.00", with what was taken out said to be so. */
const changeWords = ({ label, was, is }: Change): string =>
  is === null
    ? `${label}: taken out, was ${was ?? ''}`
    : was === null
      ? `${label}: ${is}`
      : `${label}: ${is}, was ${was}`;

/**
 * Every version of a class's terms and of its rights, the latest first: who, when, why, and what it
 * changed. It is read when somebody opens it, since each read is kept in the audit trail.
 */
export function ClassHistory({
  investmentId,
  cls,
  all,
}: {
  investmentId: string;
  cls: SecurityHolding;
  all: readonly SecurityHolding[];
}): ReactNode {
  const { words } = useAmounts();
  const [isOpen, setIsOpen] = useState(false);
  const read = useQuery({ ...classHistoryQuery(investmentId, cls.classId), enabled: isOpen });
  return (
    <details
      className="pb-details pb-sec-history"
      onToggle={(event) => setIsOpen(event.currentTarget.open)}
    >
      <summary>Every version of its terms and rights</summary>
      {read.isError ? (
        <UnavailableState error={read.error} subject="The earlier versions" inline />
      ) : read.data === undefined ? (
        isOpen ? (
          <RowsSkeleton rows={3} />
        ) : null
      ) : (
        <ol className="pb-item-list" aria-label={`Versions of ${cls.shortName}`}>
          {classHistory(read.data, all, words).map((one) => (
            <li key={one.key}>
              <p>
                <strong>{one.what}</strong>
                <span className="pb-meta">
                  {' '}
                  · Version {one.version}, {one.state.toLowerCase()}
                </span>
              </p>
              <p>{one.who}</p>
              {one.why === null ? null : <p>Reason: {one.why}</p>}
              {one.changes.length === 0 ? null : (
                <ul className="pb-sec-changes">
                  {one.changes.map((change) => (
                    <li key={change.label}>{changeWords(change)}</li>
                  ))}
                </ul>
              )}
              <SourceLine source={one.source} />
            </li>
          ))}
        </ol>
      )}
    </details>
  );
}

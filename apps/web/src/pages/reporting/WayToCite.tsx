import type { ReactNode } from 'react';
import { Link } from '@tanstack/react-router';
import { isCitationRefusal } from '@pb/workflows';
import type { ActionEntry } from '../../lib/workflow.js';
import './reporting.css';

/**
 * Under a report that was refused for something it must cite, where that is settled: a disclosure
 * with no wording in effect and a statistic nobody approved are both settled on one page.
 */
export function WayToCite({
  latest,
  then,
}: {
  latest: ActionEntry | null;
  /** What is tried again once it is settled. */
  then: string;
}): ReactNode {
  if (latest?.tone !== 'bad' || !isCitationRefusal(latest.text)) return null;
  return (
    <p className="pb-way-to-cite" data-testid="way-to-cite">
      Settle it under <Link to="/reporting/disclosures">Disclosures and statistics</Link>, then{' '}
      {then}.
    </p>
  );
}

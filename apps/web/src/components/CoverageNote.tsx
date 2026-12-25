import type { ReactNode } from 'react';
import { Link } from '@tanstack/react-router';
import type { PooledMetrics } from '@pb/contracts';
import { useAmounts } from '../lib/amounts.js';
import { coverageNotes } from '../lib/value-words.js';

/**
 * The line under figures pooled over positions: how many positions keep the set from a figure,
 * what the others come to (docs/08 section 18), and the page that says which they are and what
 * each lacks. Nothing is shown when every position has all of it. `irr` is false where the
 * figures above it show no IRR.
 */
export function CoverageNote({
  metrics,
  irr = true,
}: {
  metrics: Pick<PooledMetrics, 'count' | 'coverage' | 'invested'>;
  irr?: boolean;
}): ReactNode {
  const { words } = useAmounts();
  const notes = coverageNotes(metrics, irr).map(words);
  return notes.length === 0 ? null : (
    <p className="pb-meta pb-tiles-note" data-testid="coverage-note">
      {notes.join(' ')} <Link to="/data/missing">See what is missing</Link>.
    </p>
  );
}

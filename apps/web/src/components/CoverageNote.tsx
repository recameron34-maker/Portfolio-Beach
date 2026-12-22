import type { ReactNode } from 'react';
import type { PooledMetrics } from '@pb/contracts';
import { coverageNotes } from '../lib/value-words.js';

/**
 * The line under figures pooled over positions: which positions keep the set from a figure, and
 * what the others come to (docs/08 section 18). Nothing is shown when every position has all of
 * it. `irr` is false where the figures above it show no IRR.
 */
export function CoverageNote({
  metrics,
  irr = true,
}: {
  metrics: Pick<PooledMetrics, 'count' | 'coverage' | 'invested'>;
  irr?: boolean;
}): ReactNode {
  const notes = coverageNotes(metrics, irr);
  return notes.length === 0 ? null : (
    <p className="pb-meta pb-tiles-note" data-testid="coverage-note">
      {notes.join(' ')}
    </p>
  );
}

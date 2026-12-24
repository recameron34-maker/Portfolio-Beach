import type { ReactNode } from 'react';
import type { WatchlistItem } from '@pb/contracts';
import { watchFlagLabel } from '../lib/labels.js';
import { Badge } from './ui.js';

/** The flags on a position: each a dot, the flag in words, then what it says of the position. */
export function FlagList({ flags }: Pick<WatchlistItem, 'flags'>): ReactNode {
  return (
    <ul className="pb-flag-list">
      {flags.map((f) => (
        <li key={f.code}>
          <Badge tone={f.severity}>{watchFlagLabel(f.code)}</Badge>
          <span className="pb-flag-message">{f.message}</span>
        </li>
      ))}
    </ul>
  );
}

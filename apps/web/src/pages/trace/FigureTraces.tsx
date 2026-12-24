import { createContext, useContext, useMemo, useState } from 'react';
import type { ComponentProps, ReactNode } from 'react';
import { useLocation } from '@tanstack/react-router';
import type { PooledPositions, TracedFigure } from '@pb/contracts';
import { StatTile } from '../../components/ui.js';
import { keepOpen, leftOpen } from '../../lib/left-open.js';
import type { FigureOf } from '../../lib/left-open.js';
import { TracePanel } from './TracePanel.js';

type Follow = (figure: TracedFigure, positions?: PooledPositions) => void;
const FollowFigure = createContext<Follow | null>(null);

/**
 * The figures inside, each a button for what it is made of (decision 0041, D28), and the panel that
 * lists it. The panel goes on from a vehicle to a position in it and back, and the page behind it
 * stays where it was.
 */
export function FigureTraces({
  of,
  id,
  positions,
  children,
}: Omit<FigureOf, 'figure'> & { children: ReactNode }): ReactNode {
  const { state } = useLocation();
  const place = state.__TSR_key;
  const [way, setWay] = useState(() => leftOpen(place));
  const go = (next: readonly FigureOf[]): void => {
    keepOpen(place, next);
    setWay(next);
  };
  const follow = useMemo<Follow>(
    () => (figure, own) => {
      const next = [{ of, id, positions: own ?? positions, figure }];
      keepOpen(place, next);
      setWay(next);
    },
    [of, id, positions, place],
  );
  return (
    <FollowFigure value={follow}>
      {children}
      {way.length === 0 ? null : (
        <TracePanel
          way={way}
          onFollow={(next) => go([...way, next])}
          onBack={() => go(way.slice(0, -1))}
          onClosed={() => go([])}
        />
      )}
    </FollowFigure>
  );
}

/** A tile whose figure opens what it is made of. */
export function TracedTile({
  figure,
  positions,
  ...tile
}: Omit<ComponentProps<typeof StatTile>, 'onOpen' | 'figure'> & {
  figure: TracedFigure;
  /** Which positions it is of, where that is not what the rest of the strip is of. */
  positions?: PooledPositions;
  /** A small figure beside it, such as its trend. */
  beside?: ReactNode;
}): ReactNode {
  const follow = useContext(FollowFigure);
  const { beside, ...rest } = tile;
  return (
    <StatTile
      {...rest}
      figure={beside}
      onOpen={follow === null ? undefined : () => follow(figure, positions)}
    />
  );
}

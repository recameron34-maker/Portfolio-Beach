import type { PooledPositions, TracedFigure } from '@pb/contracts';

/** A figure of a record, or of the whole, to be followed. */
export interface FigureOf {
  of: 'position' | 'vehicle' | 'portfolio';
  id?: string | undefined;
  positions?: PooledPositions | undefined;
  figure: TracedFigure;
}

/*
 * A person follows a figure to a row or a page, looks at it and goes back for the next one. The
 * page they go back to opens where they left it: on the list they came from. It is kept for the
 * place in the browser's history, in memory only, and forgotten when they close the list.
 */
const left = new Map<string, readonly FigureOf[]>();

export const leftOpen = (place: string | undefined): readonly FigureOf[] =>
  (place === undefined ? undefined : left.get(place)) ?? [];

export function keepOpen(place: string | undefined, way: readonly FigureOf[]): void {
  if (place === undefined) return;
  if (way.length === 0) left.delete(place);
  else left.set(place, way);
}

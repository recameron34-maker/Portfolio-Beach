import { useQueries } from '@tanstack/react-query';
import type { BookKind } from '@pb/contracts';
import { anyRecordQuery } from './api.js';
import { useMay } from './may.js';

/** What the pages of the portfolio are drawn from. */
export const POSITIONS: readonly BookKind[] = ['holding', 'commitment'];

/**
 * Whether there is no record of any of these kinds. They are asked for only by someone who may
 * read them, and only while `asks` holds: a page asks once it has nothing to show, so a portal in
 * use costs no request more. What could not be read is never called empty.
 */
export function useNoneOnRecord(
  kinds: readonly BookKind[],
  asks: boolean,
): { isPending: boolean; isNone: boolean } {
  const isAsking = useMay('records') && asks;
  const found = useQueries({
    queries: kinds.map((kind) => ({ ...anyRecordQuery(kind), enabled: isAsking })),
  });
  return {
    isPending: isAsking && found.some((any) => any.isPending),
    isNone: isAsking && found.every((any) => any.data === false),
  };
}

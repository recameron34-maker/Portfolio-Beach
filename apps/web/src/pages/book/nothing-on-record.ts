import { useQueries, useQuery } from '@tanstack/react-query';
import type { BookKind } from '@pb/contracts';
import { previewMode } from '../../app/env.js';
import { meQuery } from '../../app/queries.js';
import { anyRecordQuery } from './api.js';
import { canUse } from './book.js';

/** What gives Home something to show. */
const SHOWN: readonly BookKind[] = ['holding', 'commitment', 'notice'];

/**
 * Whether the portfolio is still to be filled. The records are asked for only by someone who may
 * read them and sees no position, active or realized, so a portfolio in use costs no request more;
 * and one that could not be read is never called empty.
 */
export function useNothingOnRecord(positions: number | undefined): {
  isPending: boolean;
  isNothing: boolean;
} {
  const me = useQuery(meQuery);
  const asks = !previewMode && positions === 0 && canUse(me.data?.roles ?? [], 'records');
  const kinds = useQueries({
    queries: SHOWN.map((kind) => ({ ...anyRecordQuery(kind), enabled: asks })),
  });
  return {
    isPending: asks && kinds.some((any) => any.isPending),
    isNothing: asks && kinds.every((any) => any.data === false),
  };
}

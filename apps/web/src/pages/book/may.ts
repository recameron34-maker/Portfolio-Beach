import { useQuery } from '@tanstack/react-query';
import { previewMode } from '../../app/env.js';
import { meQuery } from '../../app/queries.js';
import { canUse } from './book.js';

/**
 * Whether a page offers a way into the book: to the roles that may use it, and never in the demo,
 * which keeps nobody's records.
 */
export function useMay(what: Parameters<typeof canUse>[1]): boolean {
  const me = useQuery(meQuery);
  return !previewMode && canUse(me.data?.roles ?? [], what);
}

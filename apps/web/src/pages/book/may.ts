import { useQuery } from '@tanstack/react-query';
import type { BookKind } from '@pb/contracts';
import { previewMode } from '../../app/env.js';
import { meQuery } from '../../app/queries.js';
import { canUse, mayEnterKind } from './book.js';

/**
 * Whether a page offers a way into the book: to the roles that may use it, and never in the demo,
 * which keeps nobody's records.
 */
export function useMay(what: Parameters<typeof canUse>[1]): boolean {
  const me = useQuery(meQuery);
  return !previewMode && canUse(me.data?.roles ?? [], what);
}

/** The same for the form of one kind: a base case is offered to the deal team alone. */
export function useMayEnter(kind: BookKind): boolean {
  const me = useQuery(meQuery);
  return !previewMode && mayEnterKind(me.data?.roles ?? [], kind);
}

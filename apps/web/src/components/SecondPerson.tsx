import { lazy, Suspense } from 'react';
import type { ReactNode } from 'react';
import { privateMode } from '../app/env.js';

/** The owner of a private portal is the second person too, from another seat (decision 0041, D5). */
const ConfirmOwn = privateMode
  ? lazy(async () => ({ default: (await import('../private/PrivateBar.js')).ConfirmOwn }))
  : null;

/**
 * Where a page says that somebody else answers what this person did: `otherwise` to everybody, and
 * to an owner who works alone `own`, with the other seat beside it.
 */
export function SecondPerson({
  otherwise,
  own,
}: {
  otherwise: string;
  /** What the owner is told, where it is not about figures. */
  own?: string | undefined;
}): ReactNode {
  return ConfirmOwn === null ? (
    otherwise
  ) : (
    <Suspense fallback={otherwise}>
      <ConfirmOwn otherwise={otherwise} own={own} />
    </Suspense>
  );
}

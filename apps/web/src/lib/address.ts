import { useCallback, useMemo } from 'react';
import { useNavigate, useSearch } from '@tanstack/react-router';

/** Some filters, each with its new value: an empty text for one that goes. */
export type NarrowBy<S extends object> = (change: Partial<Record<keyof S, string>>) => void;

/**
 * What a list is narrowed by, read from the address and written to it, so a link, the back button
 * and a reload mean the same rows. `parse` drops what the address cannot mean, an empty text
 * among it, so a filter given as one goes. A change takes the place of the address it changes:
 * the back button leaves the page.
 */
export function useAddress<S extends object>(
  parse: (search: Record<string, unknown>) => S,
): [S, NarrowBy<S>] {
  const search: Record<string, unknown> = useSearch({ strict: false });
  const navigate = useNavigate();
  const address = useMemo(() => parse(search), [parse, search]);
  const narrowBy = useCallback<NarrowBy<S>>(
    (change) => {
      const next = (was: Record<string, unknown>): S => parse({ ...was, ...change });
      // One hook for every list, so the page it is on is not known to the types.
      void navigate({ to: '.', search: next as never, replace: true });
    },
    [navigate, parse],
  );
  return [address, narrowBy];
}

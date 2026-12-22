import { keepPreviousData, useQuery } from '@tanstack/react-query';
import type { UseQueryResult } from '@tanstack/react-query';
import { useDesk } from './desk-context.js';
import { SignedOutError } from './server.js';
import type { PrivateServer } from './server.js';

/** A read of the private store. An ended sign-in locks the page, as it does while saving. */
export function useStore<T>(
  key: readonly unknown[],
  read: (server: PrivateServer) => Promise<T>,
  enabled = true,
): UseQueryResult<T> {
  const desk = useDesk();
  return useQuery({
    queryKey: ['private', ...key],
    enabled,
    // The list stays, and the keyboard with it, until the next one is there.
    placeholderData: keepPreviousData,
    queryFn: async () => {
      try {
        return await read(desk.server);
      } catch (error) {
        if (error instanceof SignedOutError) void desk.check();
        throw error;
      }
    },
  });
}

import { useEffect } from 'react';
import type { UseQueryResult } from '@tanstack/react-query';
import { useDeskView } from './desk-context.js';
import type { Logos } from './server.js';
import { useStore } from './use-store.js';

/** What the store has of logos, read again when somebody on the team changed them. */
export function useLogos(): UseQueryResult<Logos> {
  const { logos: changed } = useDeskView();
  const said = useStore(['logos'], (server) => server.logos());
  const { data, refetch } = said;
  useEffect(() => {
    if (data !== undefined && data.changed < changed) void refetch();
  }, [data, changed, refetch]);
  return said;
}

import { useSyncExternalStore } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { getCredential, setCredential } from '../app/session.js';
import { OWN_SEAT, SECOND_LOOK } from './start.js';

/*
 * Which of the owner's two seats the page is in (decision 0041, D5). It is changed in the bar and
 * where a page waits for a second person, so all of them read it from one place.
 */

const listeners = new Set<() => void>();
const subscribe = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

export function useSecondLook(): { second: boolean; change: () => void } {
  const queryClient = useQueryClient();
  const second = useSyncExternalStore(subscribe, () => getCredential() === SECOND_LOOK);
  return {
    second,
    change: () => {
      setCredential(second ? OWN_SEAT : SECOND_LOOK);
      for (const listener of listeners) listener();
      queryClient.getMutationCache().clear();
      void queryClient.resetQueries();
    },
  };
}

import { useEffect, useState } from 'react';

/*
 * What is said on the page a file opens on once it was taken in. The page that took it in is gone
 * by then, so the words wait here, in memory alone, and are said once.
 */
export interface Arrival {
  fileId: string;
  tone: 'good' | 'bad';
  words: string;
}

let waiting: Arrival | null = null;

export function arriveWith(arrival: Arrival): void {
  waiting = arrival;
}

/** The words a file's page opens with when the person has just taken it in; null on a later visit. */
export function useArrival(fileId: string): Arrival | null {
  const [arrival] = useState(() => (waiting?.fileId === fileId ? waiting : null));
  useEffect(
    () => () => {
      // Said once. What waits by now for another file, or for this one again, is not said yet.
      if (waiting === arrival) waiting = null;
    },
    [arrival],
  );
  return arrival;
}

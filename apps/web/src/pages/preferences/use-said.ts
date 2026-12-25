import { useEffect, useState } from 'react';

/**
 * What the last press did, in words for the page to say. They go with the next change, which may
 * make them untrue: `on` tells of one, and `then` says what there is to say about it instead.
 */
export function useSaid(
  on: (heard: () => void) => () => void,
  then: () => string = () => '',
): [string, (words: string) => void] {
  const [said, say] = useState('');
  useEffect(() => on(() => say(then())), [on, then]);
  return [said, say];
}

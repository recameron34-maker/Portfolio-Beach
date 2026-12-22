import { useEffect, useRef } from 'react';
import type { RefObject } from 'react';

/** Whether a component is still on the page, for when an answer comes back to it. */
export function useIsHere(): Readonly<RefObject<boolean>> {
  const isHere = useRef(false);
  useEffect(() => {
    isHere.current = true;
    return () => {
      isHere.current = false;
    };
  }, []);
  return isHere;
}

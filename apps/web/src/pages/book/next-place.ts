import { useEffect, useRef } from 'react';

/** Gives the keyboard a place when the line it was on has gone: the first of these that is there. */
export function useNextPlace(lines: number, ids: readonly string[]): void {
  const before = useRef(lines);
  const places = useRef(ids);
  useEffect(() => {
    places.current = ids;
  });
  useEffect(() => {
    if (lines < before.current && document.activeElement === document.body)
      places.current
        .map((id) => document.getElementById(id))
        .find((place) => place !== null)
        ?.focus({ preventScroll: true });
    before.current = lines;
  }, [lines]);
}

import { useEffect, useRef } from 'react';

/**
 * For a button that shows more of a list and may go with it. Called as it is pressed, what this
 * returns has the first of what comes next take the focus, so the reader goes on from there and is
 * not sent back to the top of the page. `itemAt` finds it in the list.
 */
export function useGoOn(
  shown: number,
  itemAt: (at: number) => Element | null | undefined,
): () => void {
  const from = useRef<number | null>(null);
  useEffect(() => {
    if (from.current === null || shown <= from.current) return;
    const item = itemAt(from.current);
    from.current = null;
    if (!(item instanceof HTMLElement)) return;
    // Said as an attribute, without which a line of a list cannot have the focus.
    if (item.tabIndex < 0) item.tabIndex = -1;
    item.focus();
  });
  return () => {
    from.current = shown;
  };
}

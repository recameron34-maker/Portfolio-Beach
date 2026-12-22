import { useEffect, useRef } from 'react';

/**
 * For a button that shows more of a list and may go with it. Called as it is pressed, what this
 * returns has the first of what comes next take the focus, so the reader goes on from there and is
 * not sent back to the top of the page. One who went elsewhere while it was on its way stays there.
 * `itemAt` finds it in the list.
 */
export function useGoOn(
  shown: number,
  itemAt: (at: number) => Element | null | undefined,
): () => void {
  const asked = useRef<{ from: number; focused: Element | null } | null>(null);
  useEffect(() => {
    if (asked.current === null || shown <= asked.current.from) return;
    const { from, focused } = asked.current;
    asked.current = null;
    const now = document.activeElement;
    if (now !== focused && now !== document.body) return;
    const item = itemAt(from);
    if (!(item instanceof HTMLElement)) return;
    // Said as an attribute, without which a line of a list cannot have the focus.
    if (item.tabIndex < 0) item.tabIndex = -1;
    item.focus();
  });
  return () => {
    asked.current = { from: shown, focused: document.activeElement };
  };
}

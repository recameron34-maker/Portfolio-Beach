import { useEffect } from 'react';
import type { RefObject } from 'react';

/*
 * The browser's own viewer takes the focus once it has opened a paper, half a second after the page
 * of a figure was asked for. By then the person is in a panel or a field, where Escape and the keys
 * they type would no longer arrive. What had the focus gets it back. A person who goes into the
 * paper themselves, with the pointer or the Tab key, stays there.
 */

/** So long after a paper has opened, its viewer may still take the focus. */
const SETTLES_MS = 4000;
/** So soon after the Tab key, the focus is where the person put it. */
const TAB_MS = 300;

/** Gives the focus back to where the person is when the paper in this frame takes it by itself. */
export function useKeepsFocus(frame: RefObject<HTMLIFrameElement | null>): void {
  useEffect(() => {
    const paper = frame.current;
    if (paper === null) return undefined;
    let was = document.activeElement === paper ? null : document.activeElement;
    let tabbed = -Infinity;
    let until = performance.now() + SETTLES_MS;
    let back: number | undefined;
    const onOpen = (): void => {
      until = performance.now() + SETTLES_MS;
    };
    const onFocus = ({ target }: FocusEvent): void => {
      if (target instanceof Element && target !== paper) was = target;
    };
    const onKey = ({ key }: KeyboardEvent): void => {
      if (key === 'Tab') tabbed = performance.now();
    };
    // The page is told only that it lost the focus; what has it now is the frame.
    const onLost = (): void => {
      const now = performance.now();
      if (document.activeElement !== paper || now > until) return;
      if (now - tabbed < TAB_MS || paper.matches(':hover')) return;
      // Not within the event itself: the browser would still send the keys to the paper.
      back = window.setTimeout(() => {
        if (document.activeElement !== paper) return;
        if (was instanceof HTMLElement && was.isConnected && was !== document.body)
          was.focus({ preventScroll: true });
        else paper.blur();
      });
    };
    paper.addEventListener('load', onOpen);
    document.addEventListener('focusin', onFocus);
    document.addEventListener('keydown', onKey, true);
    window.addEventListener('blur', onLost);
    return () => {
      window.clearTimeout(back);
      paper.removeEventListener('load', onOpen);
      document.removeEventListener('focusin', onFocus);
      document.removeEventListener('keydown', onKey, true);
      window.removeEventListener('blur', onLost);
    };
  }, [frame]);
}

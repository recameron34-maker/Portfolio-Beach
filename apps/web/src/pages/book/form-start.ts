import { useEffect, useState } from 'react';
import type { RefObject } from 'react';
import { useNarrowScreen } from '../../lib/media.js';

/** Moves only what the panel shows of itself: the panel is still sliding in while the form begins. */
function bringIntoView(field: HTMLElement): void {
  const body = field.closest('.pb-book-panel-body');
  if (body === null) return;
  const [frame, at] = [body.getBoundingClientRect(), field.getBoundingClientRect()];
  if (at.bottom > frame.bottom) body.scrollTop += at.bottom - frame.top - frame.height / 2;
}

/**
 * A panel gives the focus to its first button as it opens; the form in it begins at its first
 * field, or at the one it was opened for (`data-field`). On a phone that would bring the keyboard
 * up over the form before it is read.
 */
export function useFormStart(form: RefObject<HTMLFormElement | null>, beginAt?: string): void {
  // As it was when the form opened: a phone that is turned moves nobody out of the field they are in.
  const [onPhone] = useState(useNarrowScreen());
  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      const asked =
        beginAt === undefined ? null : form.current?.querySelector(`[data-field="${beginAt}"]`);
      const first = (asked ?? form.current)?.querySelector<HTMLElement>('input, button, textarea');
      if (onPhone) form.current?.focus({ preventScroll: true });
      else if (first) {
        first.focus({ preventScroll: true });
        bringIntoView(first);
      }
    });
    return () => cancelAnimationFrame(frame);
  }, [form, onPhone, beginAt]);
}

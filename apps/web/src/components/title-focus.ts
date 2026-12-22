import { useCallback, useEffect, useRef } from 'react';

/**
 * For the title of a window whose first field is a date: it takes the focus as the window opens. By
 * itself a window puts the focus on its first field, and Safari tells of the focus of a date field
 * in a way that the library behind the windows does not follow: it takes the window for one that is
 * not in use, hides it from a screen reader and no longer keeps the focus inside. The title says
 * what the window is for, and the next stop after it is the field.
 */
export function useTitleFocus(): (title: HTMLElement | null) => void {
  const kept = useRef<HTMLElement | null>(null);
  useEffect(() => {
    kept.current?.focus();
  }, []);
  return useCallback((title: HTMLElement | null) => {
    kept.current = title;
  }, []);
}

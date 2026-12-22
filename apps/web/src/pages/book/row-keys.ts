import { useEffect, useRef, useState } from 'react';
import type { FocusEvent, KeyboardEvent, RefObject } from 'react';

/** The row a key goes to from the one at `at`, or null for a key that is none of the list's. */
function rowAfter(key: string, at: number, last: number): number | null {
  switch (key) {
    case 'ArrowDown':
      return Math.min(at + 1, last);
    case 'ArrowUp':
      return Math.max(at - 1, 0);
    case 'Home':
      return 0;
    case 'End':
      return last;
    default:
      return null;
  }
}

const namesIn = (list: HTMLElement | null): HTMLElement[] =>
  list === null ? [] : [...list.querySelectorAll<HTMLElement>('.pb-book-row-name')];

/**
 * A list of rows by the keyboard. Tab stops at one of them and then goes on past the list, and the
 * arrow keys go from row to row: with a stop at each, what stands below two thousand rows would be
 * two thousand presses away. `keys` are the rows in the page, in their order.
 */
export function useRowKeys(keys: readonly string[]): {
  /** For the element the rows stand in. */
  list: RefObject<HTMLDivElement | null>;
  onFocus: (event: FocusEvent<HTMLElement>) => void;
  onKeyDown: (event: KeyboardEvent<HTMLElement>) => void;
  /** The row Tab stops at: the one that had the focus last, or the first. */
  stop: string | undefined;
  /** The first of the rows that come next takes the focus, so the reader goes on from there. */
  goOn: () => void;
} {
  const list = useRef<HTMLDivElement>(null);
  const [last, setLast] = useState<string | null>(null);
  const from = useRef<number | null>(null);
  const shown = keys.length;
  useEffect(() => {
    if (from.current === null || shown <= from.current) return;
    namesIn(list.current)[from.current]?.focus();
    from.current = null;
  }, [shown]);
  return {
    list,
    onFocus: (event) => {
      const at = namesIn(list.current).indexOf(event.target);
      setLast((before) => keys[at] ?? before);
    },
    onKeyDown: (event) => {
      if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
      const names = namesIn(list.current);
      const at = event.target instanceof HTMLElement ? names.indexOf(event.target) : -1;
      const next = at === -1 ? null : rowAfter(event.key, at, names.length - 1);
      if (next === null) return;
      event.preventDefault();
      names[next]?.focus();
    },
    stop: last !== null && keys.includes(last) ? last : keys[0],
    goOn: () => {
      from.current = shown;
    },
  };
}

import { useSyncExternalStore } from 'react';

/** A width the stylesheet turns at, and whether the screen is on its side of it now. */
interface Width {
  subscribe: (onChange: () => void) => () => void;
  matches: () => boolean;
  /** Where matchMedia is missing (tests), a desktop is taken for granted. */
  unknown: () => boolean;
}

function width(query: string, unknown: boolean): Width {
  const list = (): MediaQueryList | null =>
    typeof globalThis.matchMedia === 'function' ? globalThis.matchMedia(query) : null;
  return {
    subscribe: (onChange) => {
      const watched = list();
      watched?.addEventListener('change', onChange);
      return () => watched?.removeEventListener('change', onChange);
    },
    matches: () => list()?.matches ?? unknown,
    unknown: () => unknown,
  };
}

/** The stylesheet's phone breakpoint (styles.css, max-width: 760px). */
const NARROW = width('(max-width: 760px)', false);
/** Room for two columns of the page side by side (styles.css, min-width: 1100px). */
const WIDE = width('(min-width: 1100px)', true);

const useWidth = ({ subscribe, matches, unknown }: Width): boolean =>
  useSyncExternalStore(subscribe, matches, unknown);

/** True on a phone-width screen. */
export const useNarrowScreen = (): boolean => useWidth(NARROW);

/** The same asked once, where no component follows it: the address the app opens at. */
export const isNarrowScreen = (): boolean => NARROW.matches();

/** True where the page has room for two columns side by side. */
export const useWideScreen = (): boolean => useWidth(WIDE);

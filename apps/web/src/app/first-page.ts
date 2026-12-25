import { isNarrowScreen } from '../lib/media.js';
import { previewMode } from './env.js';
import { opensOnChoice } from './preferences.js';
import type { OpensOn } from './preferences.js';

/*
 * What the portal opens on (decision 0041 D32): the page a person chose under Preferences
 * (decision 0046), or else by the screen. A phone is looked at between two meetings, so it opens
 * on what waits for the person holding it; a desk opens on Home. The demo opens on Home
 * everywhere: it is there to show the portfolio, and nothing waits for its visitor.
 */

/** The page a person lands on after they sign in. */
export function firstPage(): Exclude<OpensOn, 'usual'> {
  const chosen = opensOnChoice.get();
  if (chosen !== 'usual') return chosen;
  return !previewMode && isNarrowScreen() ? '/work' : '/';
}

let opened = false;

/** Whether the person loaded again what they had before them. */
const isLoadedAgain = (): boolean =>
  performance
    .getEntriesByType('navigation')
    .some((entry) => 'type' in entry && entry.type === 'reload');

/**
 * Whether the app was just loaded at the address of Home and opens on another page instead. Asked
 * at every page, and yes at most for the first: from then on Home is where its link says it is,
 * and whoever loads it again stays on it.
 */
export function opensElsewhere(pathname: string): boolean {
  if (opened) return false;
  opened = true;
  return pathname === '/' && firstPage() !== '/' && !isLoadedAgain();
}

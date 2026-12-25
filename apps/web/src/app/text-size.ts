import { REM_PX, STANDARD, remPx } from '../lib/units.js';

/**
 * The text size a person chooses (decision 0045). It is kept in this browser and nowhere else: it
 * says nothing about the book, and a colleague at the next desk may need another. The factor
 * stands on the page as --pb-text-size, and styles.css makes the size of a rem from it.
 */
export const TEXT_SIZES = [
  /** As the design is drawn: more rows on a screen. */
  { key: 'small', name: 'Small', factor: Number((1 / STANDARD).toFixed(4)) },
  { key: 'standard', name: 'Standard', factor: 1 },
  { key: 'large', name: 'Large', factor: 1.15 },
  { key: 'largest', name: 'Largest', factor: 1.3 },
] as const;

export type TextSize = (typeof TEXT_SIZES)[number]['key'];

const KEY = 'pb-text-size';
const listeners = new Set<() => void>();
let chosen: TextSize = 'standard';

const known = (key: string | null): TextSize =>
  TEXT_SIZES.find((size) => size.key === key)?.key ?? 'standard';

function show(): void {
  const factor = TEXT_SIZES.find((size) => size.key === chosen)?.factor ?? 1;
  document.documentElement.style.setProperty('--pb-text-size', String(factor));
}

/** Before the first page is drawn: the size chosen here last time. */
export function startTextSize(): void {
  let kept: string | null = null;
  try {
    kept = window.localStorage.getItem(KEY);
  } catch {
    // A browser that keeps nothing starts at the standard size.
  }
  chosen = known(kept);
  show();
}

export function textSize(): TextSize {
  return chosen;
}

export function setTextSize(size: TextSize): void {
  if (size === chosen) return;
  chosen = size;
  show();
  try {
    window.localStorage.setItem(KEY, size);
  } catch {
    // It holds until the page is closed.
  }
  for (const heard of listeners) heard();
}

export function onTextSize(heard: () => void): () => void {
  listeners.add(heard);
  return () => listeners.delete(heard);
}

/** How many times larger than the design something drawn by number stands on this page. */
export function drawnScale(): number {
  return Number(((remPx() / REM_PX) * STANDARD).toFixed(3));
}

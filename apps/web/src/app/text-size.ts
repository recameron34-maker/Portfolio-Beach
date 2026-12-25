import { REM_PX, STANDARD, remPx } from '../lib/units.js';
import { keptChoice, oneOf } from './kept-choice.js';

/**
 * The text size a person chooses (decision 0045), kept in this browser. The factor stands on the
 * page as --pb-text-size, and styles.css makes the size of a rem from it.
 */
export const TEXT_SIZES = [
  /** As the design is drawn: more rows on a screen. */
  { key: 'small', name: 'Small', factor: Number((1 / STANDARD).toFixed(4)) },
  { key: 'standard', name: 'Standard', factor: 1 },
  { key: 'large', name: 'Large', factor: 1.15 },
  { key: 'largest', name: 'Largest', factor: 1.3 },
] as const;

export type TextSize = (typeof TEXT_SIZES)[number]['key'];

export const textSizeChoice = keptChoice<TextSize>({
  key: 'pb-text-size',
  standard: 'standard',
  read: oneOf(TEXT_SIZES),
  show: (chosen) => {
    const factor = TEXT_SIZES.find((size) => size.key === chosen)?.factor ?? 1;
    document.documentElement.style.setProperty('--pb-text-size', String(factor));
  },
});

export const {
  start: startTextSize,
  get: textSize,
  set: setTextSize,
  on: onTextSize,
} = textSizeChoice;

/** How many times larger than the design something drawn by number stands on this page. */
export function drawnScale(): number {
  return Number(((remPx() / REM_PX) * STANDARD).toFixed(3));
}

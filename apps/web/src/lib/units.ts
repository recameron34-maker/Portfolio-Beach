/**
 * Sizes that follow the reader (decision 0045). The design is drawn at 13px for its body; the
 * standard text size shows it at 15, and whoever asks for larger text gets the whole page larger:
 * words, rows, fields and gaps keep their proportions, because every length of the styles from 4px
 * up is written in rem from this one factor. The styles themselves stay in the design's px: the
 * build writes the rem (vite.config.ts), the kit's sizes go through here (app/theme.ts), and what
 * draws by number asks app/text-size.ts.
 */

/** How much larger than drawn the standard size is: a body of 13px at 15. */
export const STANDARD = 15 / 13;

/** A rem of a browser left as it came. A reader who set a larger one there gets it here too. */
export const REM_PX = 16;

/** Shorter lengths are lines and outlines: they stay as they are. */
const LEAST_PX = 4;

/** What a finger needs to hit a control (styles.css): a hand does not grow with the words. */
const FINGER_PX = 44;

/** A length of the design as a rem: 13 gives "0.9375rem". */
export function inRem(px: number): string {
  return `${Number(((px * STANDARD) / REM_PX).toFixed(4))}rem`;
}

/** The size of a rem on this page now: the reader's text size, and what they set in the browser. */
export function remPx(): number {
  const rem = Number(getComputedStyle(document.documentElement).fontSize.replace('px', ''));
  return rem > 0 ? rem : REM_PX;
}

/** A length read from the styles, a custom property say, in the px a script counts in. */
export function inPx(length: string): number {
  const [, number, unit] = /^\s*([\d.]+)(px|rem)\s*$/.exec(length) ?? [];
  return Number(number) * (unit === 'rem' ? remPx() : 1);
}

/**
 * A whole stylesheet as the build writes it, for the pages that no build of the app makes. What
 * asks for the width of a screen stays as it is.
 */
export function scaledSheet(css: string): string {
  return css.replace(/@(?:media|container)[^{]*\{|[^@]+/g, (part) =>
    part.startsWith('@') ? part : scaled(part),
  );
}

/** Every length of a CSS value from 4px up, in rem; the rest of the value as it is. */
export function scaled(value: string): string {
  return value.replace(/(?<![\w.])(\d+(?:\.\d+)?|\.\d+)px\b/g, (length, px: string) =>
    Number(px) < LEAST_PX || Number(px) === FINGER_PX ? length : inRem(Number(px)),
  );
}

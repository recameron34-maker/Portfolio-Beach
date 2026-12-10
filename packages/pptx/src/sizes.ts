/**
 * The closed list of text sizes a deck may use (decision 0031, D22). A run names one of them;
 * the file stores the size in hundredths of a point. No box sizes itself to its text, so a size
 * is a fact of the template, never a result of how much text there is.
 */
export const TEXT_SIZES = ['title', 'heading', 'figure', 'body', 'small'] as const;
export type TextSizeName = (typeof TEXT_SIZES)[number];

export function isTextSize(value: unknown): value is TextSizeName {
  return typeof value === 'string' && (TEXT_SIZES as readonly string[]).includes(value);
}

/** In hundredths of a point: a slide title, a section heading, a headline figure, body text, a note. */
const HUNDREDTHS: Record<TextSizeName, number> = {
  title: 2800,
  heading: 1800,
  figure: 2400,
  body: 1200,
  small: 1000,
};

/** The size as the file stores it, in hundredths of a point. */
export function textSizeOf(name: TextSizeName): number {
  return HUNDREDTHS[name];
}

/** The size of the closed list a stored size is, or null when it is none of them. */
export function textSizeNamed(hundredths: number): TextSizeName | null {
  return TEXT_SIZES.find((name) => HUNDREDTHS[name] === hundredths) ?? null;
}

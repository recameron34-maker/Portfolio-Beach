import { TEXT_INSET, textSizeOf } from '@pb/pptx';
import type { TextSizeName } from '@pb/pptx';

/*
 * The slide of a deck (decision 0031, D22 and "As built: S23"): the grid a template's blocks
 * are set on, what one character of a column's width is worth, how many characters a box
 * holds, and the colours a deck may take from the brand. A template gives widths in whole
 * characters, as it does for a workbook; the slide, the font and the colours are the
 * template's own. The lint, the binder and the geometry reader all read this one file.
 */

export const PPTX_MEDIA_TYPE =
  'application/vnd.openxmlformats-officedocument.presentationml.presentation';

/** One character of a column's width, in English Metric Units: seven points. */
export const DECK_CHARACTER = 88_900;

/** The rows the title or the heading of a slide takes at its top. */
export const DECK_OPENING_ROWS = 2;

/** The side of a status marker: a tenth of an inch. */
export const DECK_MARKER = 91_440;

/**
 * The token whose cell a deck draws as a box: the realization of a line, which an override may
 * change (decision 0031, D23). The box is drawn in every row, whatever the line holds, so a
 * change of its words moves nothing.
 */
export const DECK_BOX_TOKEN = 'line.realization';

/** How far a box sits inside its column on each side: half a text inset. */
export const DECK_BOX_INSET = TEXT_INSET.x / 2;

/** A deck's slide as its template states it, in English Metric Units. */
export interface DeckSlide {
  width: number;
  height: number;
  margins: { top: number; right: number; bottom: number; left: number };
  /** The height of one row of the grid: a field, a note, a table's header, a line. */
  rowHeight: number;
}

/** The lowest a row may be: a line of body text at 1.2 of its size, between a box's insets. */
export const DECK_MIN_ROW = (textSizeOf('body') * 127 * 12) / 10 + 2 * TEXT_INSET.y;

/** The most characters the widths of one slide may add up to: the room between the margins. */
export const deckCharacters = (slide: DeckSlide): number =>
  Math.floor((slide.width - slide.margins.left - slide.margins.right) / DECK_CHARACTER);

/** The rows of the grid a slide holds between its margins. */
export const deckRows = (slide: DeckSlide): number =>
  Math.floor((slide.height - slide.margins.top - slide.margins.bottom) / slide.rowHeight);

/**
 * The characters one line of a box holds at a size: the box's width without its insets, at a
 * character of seven points for body text and in proportion for another size. No font is
 * embedded, so no text is measured: this count is the one rule of what fits.
 */
export function boxCharacters(width: number, size: TextSizeName): number {
  const room = Math.max(0, width - 2 * TEXT_INSET.x);
  return Math.floor((room * textSizeOf('body')) / (DECK_CHARACTER * textSizeOf(size)));
}

/** The mark that ends words cut to their box. */
export const DECK_CUT_MARK = '…';

/** What a deck uses a colour for. A template names a key of the brand colours for each. */
export const DECK_COLOR_ROLES = [
  /** Words and figures. */
  'text',
  /** Labels and notes, on the slide's background only. */
  'muted',
  /** The band under a table's header, and a line's box. */
  'panel',
  /** The frame of a bar: what a full bar would cover. */
  'track',
  'bar',
  /** A line whose end NAV stands on a mark of the quarter. */
  'markCurrent',
  /** A line carried at an earlier mark, rolled forward. */
  'markCarried',
  /** A line with no end NAV. */
  'markNone',
] as const;
export type DeckColorRole = (typeof DECK_COLOR_ROLES)[number];

const SERIES = 8;
/** The keys of the colours of config/brand.json a template may name (docs/06). */
export const BRAND_COLOR_KEYS: readonly string[] = [
  'brand.primary',
  'brand.accent',
  'brand.sand',
  'ui.bg',
  'ui.text',
  'ui.muted',
  'ui.border',
  'status.good',
  'status.watch',
  'status.bad',
  'chartMuted',
  ...Array.from({ length: SERIES }, (_, index) => `chartSeries.${index + 1}`),
];

/** The brand colours by key, each as six capital hexadecimal digits: what a deck's writer takes. */
export type BrandColors = Readonly<Record<string, string>>;

const HEX = /^#[0-9A-Fa-f]{6}$/;

/**
 * `colors` of config/brand.json as a file reads it: every key a template may name, a chart
 * series by its place from 1. A missing or malformed colour throws naming its key, and no
 * default stands in for it (rule 9).
 */
export function parseBrandColors(value: unknown): BrandColors {
  if (typeof value !== 'object' || value === null || Array.isArray(value))
    throw new Error('config/brand.json: colors is missing or not a block');
  const at = (holder: unknown, key: string): unknown =>
    typeof holder === 'object' && holder !== null
      ? (holder as Record<string, unknown>)[key]
      : undefined;
  const out: Record<string, string> = {};
  for (const key of BRAND_COLOR_KEYS) {
    const [group = '', name] = key.split('.');
    const held = at(value, group);
    const found =
      name === undefined
        ? held
        : /^\d+$/.test(name)
          ? at(held, String(Number(name) - 1))
          : at(held, name);
    if (typeof found !== 'string' || !HEX.test(found))
      throw new Error(`config/brand.json: colors.${key} is missing or not a colour`);
    out[key] = found.slice(1).toUpperCase();
  }
  return out;
}

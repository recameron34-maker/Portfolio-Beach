/**
 * What a caller gives the writer (decision 0031, D22): a deck of slides of one size, each a list
 * of text boxes and rectangles at the offset and extent given. Every measure is a whole number
 * of English Metric Units, the unit the file stores (914400 to the inch, 12700 to the point).
 */
import type { TextSizeName } from './sizes.js';

export interface RunInput {
  /** One line of text: no tab, no line break. A new line is a new paragraph. */
  text: string;
  size: TextSizeName;
  bold?: boolean;
  /** A token of the deck's colours; black when absent. */
  color?: string;
}

export type ParagraphAlignment = 'left' | 'center' | 'right';

export interface ParagraphInput {
  /** In order; none gives an empty paragraph. */
  runs: readonly RunInput[];
  /** Left when absent. */
  align?: ParagraphAlignment;
}

/** Where a shape's top left corner is, from the slide's, in English Metric Units. */
export interface Offset {
  x: number;
  y: number;
}

/** How wide and how tall, in English Metric Units. */
export interface Extent {
  width: number;
  height: number;
}

interface FrameInput {
  /** The shape's name in the file, and the caller's handle on it: used once on a slide. */
  name: string;
  offset: Offset;
  /** A side may be 0: a bar of nothing. The shape lies wholly on the slide. */
  extent: Extent;
}

export type TextAnchor = 'top' | 'middle' | 'bottom';

export interface TextBoxInput extends FrameInput {
  kind: 'textBox';
  /** At least one; text wraps at the box's width and never resizes the box. */
  paragraphs: readonly ParagraphInput[];
  /** Where the text sits in the box's height; top when absent. */
  anchor?: TextAnchor;
}

export interface RectangleInput extends FrameInput {
  kind: 'rectangle';
  /** A token of the deck's colours. */
  fill: string;
}

export type ShapeInput = TextBoxInput | RectangleInput;

export interface SlideInput {
  /** In drawing order: a later shape lies over an earlier one. */
  shapes: readonly ShapeInput[];
}

export interface DeckInput {
  /** The size of every slide: 12192000 by 6858000 is the 16 to 9 screen. */
  size: Extent;
  /** The font the deck names; none is embedded. */
  font: string;
  /** The closed list of colours a shape or a run may name: token to `RRGGBB`. */
  colors: Readonly<Record<string, string>>;
  slides: readonly SlideInput[];
}

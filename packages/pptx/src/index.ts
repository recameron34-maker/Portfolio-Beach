/**
 * @pb/pptx: a dependency-free PowerPoint deck writer and layout reader in pure TypeScript, on the
 * zip and XML layer of `@pb/xlsx`. This entry imports no runtime module, so it bundles for the
 * browser as it is; the inflater is injected (`@pb/xlsx/node` provides the zlib one).
 */
export { DeckError, type DeckErrorCode, type DeckPosition } from './errors.js';
export { FIRST_SHAPE_ID } from './parts.js';
export { TEXT_SIZES, isTextSize, textSizeOf, type TextSizeName } from './sizes.js';
export type {
  DeckInput,
  Extent,
  Offset,
  ParagraphAlignment,
  ParagraphInput,
  RectangleInput,
  RunInput,
  ShapeInput,
  SlideInput,
  TextAnchor,
  TextBoxInput,
} from './input.js';
export { TEXT_INSET } from './shapes.js';
export {
  writeDeck,
  EMU_PER_INCH,
  EMU_PER_POINT,
  MIN_SLIDE_SIDE,
  MAX_SLIDE_SIDE,
  MAX_FONT_NAME_LENGTH,
} from './write.js';
export {
  readDeckLayout,
  READ_LIMITS,
  type DeckLayout,
  type LayoutParagraph,
  type LayoutRun,
  type LayoutShape,
  type LayoutSlide,
  type ReadDeckLimits,
  type ReadDeckOptions,
} from './read.js';

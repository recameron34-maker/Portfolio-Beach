/**
 * @pb/docx: a dependency-free Word document writer and layout reader in pure TypeScript, on the
 * zip and XML layer of `@pb/xlsx`. This entry imports no runtime module, so it bundles for the
 * browser as it is; the inflater is injected (`@pb/xlsx/node` provides the zlib one).
 */
export { DocumentError, type DocumentErrorCode, type DocumentPosition } from './errors.js';
export {
  CELL_TEXT_SIZE,
  PARAGRAPH_STYLES,
  isParagraphStyle,
  type ParagraphStyleName,
} from './styles.js';
export {
  writeDocument,
  CELL_SIDE_MARGIN,
  MIN_PAGE_SIDE,
  MAX_PAGE_SIDE,
  MAX_TABLE_COLUMNS,
  MAX_FONT_NAME_LENGTH,
  type BlockInput,
  type CellAlignment,
  type CellInput,
  type DocumentInput,
  type PageInput,
  type ParagraphInput,
  type RunInput,
  type TableInput,
} from './write.js';
export {
  readDocumentLayout,
  READ_LIMITS,
  type DocumentLayout,
  type LayoutBlock,
  type LayoutCell,
  type LayoutPage,
  type LayoutParagraph,
  type LayoutRun,
  type LayoutTable,
  type ReadDocumentLimits,
  type ReadDocumentOptions,
} from './read.js';

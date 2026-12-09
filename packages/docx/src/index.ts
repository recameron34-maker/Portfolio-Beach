/**
 * @pb/docx: a dependency-free Word document writer in pure TypeScript, on the zip and XML layer
 * of `@pb/xlsx`. This entry imports no runtime module, so it bundles for the browser as it is.
 */
export { DocumentError, type DocumentErrorCode, type DocumentPosition } from './errors.js';
export { PARAGRAPH_STYLES, isParagraphStyle, type ParagraphStyleName } from './styles.js';
export {
  writeDocument,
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

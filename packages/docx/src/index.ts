/**
 * @pb/docx: a dependency-free Word document writer in pure TypeScript, on the zip and XML layer
 * of `@pb/xlsx`. This entry imports no runtime module, so it bundles for the browser as it is.
 */
export { DocumentError, type DocumentErrorCode, type DocumentPosition } from './errors.js';
export { PARAGRAPH_STYLES, isParagraphStyle, type ParagraphStyleName } from './styles.js';

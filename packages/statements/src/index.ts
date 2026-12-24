/**
 * @pb/statements: reads the papers a private equity investor receives, by labels and rules and no
 * AI model (decision 0041, D10): capital account statements, capital call and distribution
 * notices, and quarterly reports on a company or a fund. Pure TypeScript with no clock, no file
 * and no network, so the same code answers in the API, in a test and in the browser.
 */
export { NAME_AT_HEAD, readBookPaper } from './book.js';
export type { BookPaperInput, PaperOf } from './book.js';
export type { OwnName } from './by-account.js';
export { labelExtractor } from './extractor.js';
export { PAPER_KINDS } from './figures.js';
export type { FigureKind, PaperFigure, PaperKind, PaperKindSpec, SchemaId } from './figures.js';
export { paperOfGrid, paperOfPdf } from './paper.js';
export type { Paper, PaperCell, PaperLine } from './paper.js';
export { openPaper, papersIn, readPaper } from './read.js';
export type { OpenPaper, ReadOptions } from './read.js';
export type {
  PaperAccount,
  PaperCheck,
  PaperHolding,
  PaperReading,
  ReadFigure,
} from './reading.js';
export { labelToRemember, tryLabel } from './remember.js';
export type { ApprovedRow, NotByLabel, Tried } from './remember.js';
export { fieldsRemembered, labelWords } from './remembered.js';
export type { RememberedLabel } from './remembered.js';
export { readBookSheets } from './sheets.js';
export type { BookSheetsInput } from './sheets.js';
export { drawnPages } from './pieces.js';
export type { DrawnPage, PaperPiece, PaperPlace } from './pieces.js';

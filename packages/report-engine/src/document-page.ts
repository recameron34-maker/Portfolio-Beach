/*
 * The page of a Word document (decision 0031, D22): what one character of a template's column
 * width is worth, and how many a page holds between its margins. A template gives widths in
 * whole characters, as it does for a workbook; the page and the font are the template's own.
 * The lint, the binder and the geometry reader all read this one file.
 */

export const DOCX_MEDIA_TYPE =
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

/** One character of a column's width, in twentieths of a point: six points. */
export const DOCX_CHARACTER = 120;

/** A document's page as its template states it, in twentieths of a point. */
export interface DocumentPage {
  width: number;
  height: number;
  margins: { top: number; right: number; bottom: number; left: number };
}

/** The most characters the widths of one section may add up to: the text between the margins. */
export const documentCharacters = (page: DocumentPage): number =>
  Math.floor((page.width - page.margins.left - page.margins.right) / DOCX_CHARACTER);

import { CELL_SIDE_MARGIN, CELL_TEXT_SIZE } from '@pb/docx';
import { pdfWidth } from './pdf-page.js';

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

/**
 * Whether a figure keeps to one line of a column so many twentieths of a point wide: its width in
 * Helvetica, which has Arial's metrics, at the size of a cell's text, against the column less its
 * cell margins. No font is embedded, so this measure is the one rule. Every character a figure
 * prints (a digit, a separator, the sign, the percent) is as wide in Arial as in Calibri or wider,
 * so a figure that fits here fits in the named font and in Arial, which stands in without it.
 */
export function docxFigureFits(text: string, width: number): boolean {
  const measured = pdfWidth(text, { font: 'Helvetica', size: CELL_TEXT_SIZE / 2 });
  return typeof measured === 'number' && measured <= (width - 2 * CELL_SIDE_MARGIN) / 20;
}

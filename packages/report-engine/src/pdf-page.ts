import { PdfError, measureText } from '@pb/pdf';
import type { StandardFont } from '@pb/pdf';

/*
 * The page of a PDF report (decision 0031, D29): its size, its faces and what one character of
 * a template's column width is worth. A template gives widths in whole characters, as it does
 * for a workbook; here a character is the width of a digit in the body face, as a spreadsheet
 * program counts one. The lint, the binder and the geometry reader all read this one file.
 *
 * Read before the layout was sized (specification section 4.13): `@pb/pdf` writes PDF 1.4 with
 * the standard 14 faces by name, never embedded, text in WinAnsiEncoding only (any other
 * character is refused), one page per page given (it breaks nothing itself), and reads back
 * positioned runs per page in drawing order with their font and size.
 */

export const PDF_MEDIA_TYPE = 'application/pdf';

/** US letter on its side, in points, with the same margin on every edge. */
export const PDF_PAGE = { width: 792, height: 612, margin: 36 } as const;

export interface PdfFace {
  font: StandardFont;
  size: number;
}

/** The faces of a report: one for each text style of a template, the section heading and the foot. */
export const PDF_FACES = {
  title: { font: 'Helvetica-Bold', size: 16 },
  heading: { font: 'Helvetica-Bold', size: 11 },
  label: { font: 'Helvetica-Bold', size: 8 },
  header: { font: 'Helvetica-Bold', size: 8 },
  note: { font: 'Helvetica-Oblique', size: 8 },
  text: { font: 'Helvetica', size: 8 },
  footer: { font: 'Helvetica', size: 7 },
} as const satisfies Record<string, PdfFace>;

/** The face of a cell's style: a text style has its own, a figure is set in the body face. */
export function pdfFaceOf(style: string): PdfFace {
  return Object.hasOwn(PDF_FACES, style)
    ? PDF_FACES[style as keyof typeof PDF_FACES]
    : PDF_FACES.text;
}

/** One character of a column's width, in points: a digit in the body face. */
export const PDF_CHARACTER = measureText('0', PDF_FACES.text.font, PDF_FACES.text.size);
/** The space kept clear at the right of every column, in points. */
export const PDF_GUTTER = 6;
/** The most characters the widths of one section may add up to. */
export const PDF_MAX_CHARACTERS = Math.floor(
  (PDF_PAGE.width - 2 * PDF_PAGE.margin) / PDF_CHARACTER,
);

/** The points a column of so many characters gives its text. */
export const pdfColumnRoom = (characters: number): number =>
  characters * PDF_CHARACTER - PDF_GUTTER;

/**
 * The width of a text in a face, or the first character of it the writer cannot write: text in
 * a PDF of this kind is WinAnsiEncoding, and nothing is substituted for what it cannot carry.
 */
export function pdfWidth(text: string, face: PdfFace): number | { unwritable: string } {
  try {
    return measureText(text, face.font, face.size);
  } catch (error) {
    if (!(error instanceof PdfError)) throw error;
    for (const char of text) {
      try {
        measureText(char, face.font, face.size);
      } catch {
        return { unwritable: char };
      }
    }
    throw error;
  }
}

/** Dollars with a separator at every third digit of the whole part; every stored digit stays. */
function grouped(decimal: string): string {
  const match = /^(-?)(\d+)(\.\d+)?$/.exec(decimal);
  if (match === null) return decimal;
  const whole = match[2] ?? '';
  let separated = '';
  for (let i = 0; i < whole.length; i += 1)
    separated += `${i > 0 && (whole.length - i) % 3 === 0 ? ',' : ''}${whole[i]}`;
  return `${match[1]}${separated}${match[3] ?? ''}`;
}

/** A rate as a percentage: the point moves two places and no digit is rounded away. */
function percentage(decimal: string): string {
  const match = /^(-?)(\d+)(?:\.(\d+))?$/.exec(decimal);
  if (match === null) return decimal;
  const fraction = (match[3] ?? '').padEnd(2, '0');
  const whole = `${match[2]}${fraction.slice(0, 2)}`.replace(/^0+(?=\d)/, '');
  const rest = fraction.slice(2);
  return `${match[1]}${whole}${rest === '' ? '' : `.${rest}`}%`;
}

/**
 * A figure as a PDF prints it. A PDF has no number format to round a figure for the eye, so
 * the stored decimal string is printed digit for digit: dollars with separators, a rate as a
 * percentage, a count as it is. Nothing here passes through a float.
 */
export function pdfFigure(decimal: string, style: string): string {
  if (style === 'money') return grouped(decimal);
  if (style === 'percent') return percentage(decimal);
  return decimal;
}

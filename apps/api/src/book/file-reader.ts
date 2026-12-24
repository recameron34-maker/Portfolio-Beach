import { BOOK_PAGES_AT_ONCE } from '@pb/contracts';
import { PdfError, readPdf } from '@pb/pdf';
import type { PdfDocument, PdfErrorCode } from '@pb/pdf';
import { nodeInflate } from '@pb/pdf/node';
import {
  drawnPages,
  labelToRemember,
  paperOfPdf,
  readBookPaper,
  readBookSheets,
  tryLabel,
} from '@pb/statements';
import { BOOK_FILE_LIMITS, BookFileError, bookGrids } from '@pb/validation';
import { nodeInflateRaw } from '@pb/xlsx/node';
import { firstWordsOf, officeByContent } from '../documents/office.js';
import { looksLikePdf, officeByName, whyNotKept } from '../documents/receive.js';
import { BookFileRefusal, NOT_READ } from './reader.js';
import type { BookFileReader, PaperLimits, ReadBookFile } from './reader.js';

/** The reader the API runs with: a file is what it holds, whatever its name says (decision 0041, D7 and D10). */
export const bookFileReader: BookFileReader = {
  read: async ({ bytes, limits, ...input }) => {
    if (looksLikePdf(bytes)) {
      const pdf = await openPdf(bytes, limits);
      if (typeof pdf === 'string') return kept(pdf);
      const reading = readBookPaper({ ...input, paper: paperOfPdf(pdf) });
      return { ...reading, pages: pdf.pages.map((page) => page.text) };
    }
    const paper = await officePaper(input.fileName, bytes);
    if (paper !== null) return paper;
    try {
      const grids = await bookGrids(bytes, input.fileName, {
        inflateRaw: nodeInflateRaw,
        limits: BOOK_FILE_LIMITS,
      });
      // A sheet can be a statement or a notice, laid out as its PDF is (D41).
      return readBookSheets({ ...input, grids, limits });
    } catch (error) {
      if (error instanceof BookFileError)
        throw new BookFileRefusal(error.message, error.code === 'too_large');
      throw error;
    }
  },
  pages: async ({ bytes, from, limits }) => {
    const pdf = looksLikePdf(bytes) ? await openPdf(bytes, limits) : NO_PAGES;
    if (typeof pdf === 'string') throw new BookFileRefusal(pdf);
    return {
      pageCount: pdf.pages.length,
      pages: drawnPages(pdf, paperOfPdf(pdf), from, BOOK_PAGES_AT_ONCE).map((page) => ({
        ...page,
        pieces: page.pieces.map(({ text, kind, left, right, up, size, sign }) => ({
          text,
          kind,
          left,
          right,
          up,
          size,
          ...(sign === undefined ? {} : { sign }),
        })),
      })),
    };
  },
  again: async ({ bytes, limits, ...input }) => {
    const pdf = looksLikePdf(bytes) ? await openPdf(bytes, limits) : NO_LABELS;
    if (typeof pdf === 'string') throw new BookFileRefusal(pdf);
    const paper = { ...input, paper: paperOfPdf(pdf) };
    return {
      labelOf: (row, field) => labelToRemember(paper, row, field),
      attempt: (rows, label) => tryLabel(paper, rows, label),
    };
  },
};

const NO_PAGES = 'Only a PDF has pages to point at.';
const NO_LABELS = 'Only what stands on a page of a PDF is read by its label.';

/** A paper no figure is read from, which can be kept as the document it is (D24). */
const kept = (message: string, pages: readonly string[] = []): ReadBookFile => ({
  rows: [],
  sheets: [],
  findings: [{ code: NOT_READ, severity: 'error', message, field: null, cell: null }],
  pages,
});

const WORDS_ONLY =
  'Figures are not read from a Word or PowerPoint file. Keep it as a document, and add the PDF or the workbook with its figures.';

/**
 * A Word or PowerPoint file with the words it opens with, which say what it is; null for any other
 * file. One the hub would not keep is refused here in the same words, so nobody is offered what
 * would be refused a moment later.
 */
async function officePaper(fileName: string, bytes: Uint8Array): Promise<ReadBookFile | null> {
  const kind = (await officeByContent(bytes)) ?? officeByName(fileName);
  if (kind === null || kind === 'xlsx') return null;
  const problem = await whyNotKept(fileName, bytes);
  if (problem !== null) throw new BookFileRefusal(problem);
  return kept(WORDS_ONLY, [(await firstWordsOf(kind, bytes)).join('\n')]);
}

/** Why a PDF that opens elsewhere is not read here. It can be kept all the same. */
const UNREAD: Readonly<Partial<Record<PdfErrorCode, string>>> = {
  encrypted:
    'This PDF is locked, so no figure can be read from it. Keep it as a document, or save a copy without the password and add that one for its figures.',
  too_large:
    'This PDF is longer than one that can be read here. Keep it as a document, or split it and add the pages with the figures.',
  unsupported:
    'This PDF is saved in a way that cannot be read here. Keep it as a document, or print it to a new PDF and add that one for its figures.',
};
/** What shows a PDF passes over many a slip that stops the reader, and only the person can see it. */
const DAMAGED =
  'This PDF is damaged, or saved in a way that cannot be read here. If it opens on your computer, keep it as a document, or print it to a new PDF and add that one for its figures. If it does not open, ask the sender for it again.';

/** The PDF, or why it is not read. */
async function openPdf(bytes: Uint8Array, limits: PaperLimits): Promise<PdfDocument | string> {
  try {
    return await readPdf(bytes, {
      inflate: nodeInflate,
      limits: { maxBytes: limits.maxPdfBytes, maxPages: limits.maxPages },
    });
  } catch (error) {
    if (!(error instanceof PdfError)) throw error;
    return UNREAD[error.code] ?? DAMAGED;
  }
}

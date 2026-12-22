import { PdfError, readPdf } from '@pb/pdf';
import type { PdfDocument, PdfErrorCode } from '@pb/pdf';
import { nodeInflate } from '@pb/pdf/node';
import { paperOfPdf, readBookPaper } from '@pb/statements';
import { BOOK_FILE_LIMITS, BookFileError, bookGrids, readBookFile } from '@pb/validation';
import { nodeInflateRaw } from '@pb/xlsx/node';
import { looksLikePdf } from '../documents/receive.js';
import { BookFileRefusal } from './reader.js';
import type { BookFileInput, BookFileReader } from './reader.js';

/** The reader the API runs with: a file is what it holds, whatever its name says (decision 0041, D7 and D10). */
export const bookFileReader: BookFileReader = {
  read: async ({ bytes, limits, ...input }) => {
    if (looksLikePdf(bytes))
      return readBookPaper({ ...input, paper: paperOfPdf(await openPdf(bytes, limits)) });
    try {
      const grids = await bookGrids(bytes, input.fileName, {
        inflateRaw: nodeInflateRaw,
        limits: BOOK_FILE_LIMITS,
      });
      return readBookFile({ ...input, grids, limits });
    } catch (error) {
      if (error instanceof BookFileError)
        throw new BookFileRefusal(error.message, error.code === 'too_large');
      throw error;
    }
  },
};

const REFUSED: Readonly<Partial<Record<PdfErrorCode, string>>> = {
  encrypted:
    'This PDF is locked with a password. Save a copy without the password and add that one.',
  too_large:
    'This PDF is larger than one that can be read here. Split it, and add the pages with the figures.',
  unsupported:
    'This PDF is saved in a way that cannot be read here. Open it, print it to a new PDF, and add that one.',
};
const DAMAGED = 'This PDF is damaged and cannot be read. Ask the sender for it again.';

async function openPdf(bytes: Uint8Array, limits: BookFileInput['limits']): Promise<PdfDocument> {
  try {
    return await readPdf(bytes, {
      inflate: nodeInflate,
      limits: { maxBytes: limits.maxPdfBytes, maxPages: limits.maxPages },
    });
  } catch (error) {
    if (!(error instanceof PdfError)) throw error;
    throw new BookFileRefusal(REFUSED[error.code] ?? DAMAGED, error.code === 'too_large');
  }
}

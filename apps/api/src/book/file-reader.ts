import { BOOK_FILE_LIMITS, BookFileError, bookGrids, readBookFile } from '@pb/validation';
import { nodeInflateRaw } from '@pb/xlsx/node';
import { BookFileRefusal } from './reader.js';
import type { BookFileReader } from './reader.js';

/** The reader the API runs with: Excel workbooks and text files, by what they hold (decision 0041, D7). */
export const bookFileReader: BookFileReader = {
  grids: async ({ fileName, bytes }) => {
    try {
      return await bookGrids(bytes, fileName, {
        inflateRaw: nodeInflateRaw,
        limits: BOOK_FILE_LIMITS,
      });
    } catch (error) {
      if (error instanceof BookFileError)
        throw new BookFileRefusal(error.message, error.code === 'too_large');
      throw error;
    }
  },
  read: readBookFile,
};

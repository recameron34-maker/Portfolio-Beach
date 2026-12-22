import { ProblemError } from '../common/problem.js';
import type { BookFileReading, BookGrid, BookReadInput } from '@pb/validation';

/*
 * The door to the file reader (decision 0041, D7). A file becomes grids of cells and the grids
 * become rows; what a row means for the record is worked out here in apps/api/src/book and never
 * by the reader. The runtime names the reader once (composition.ts), so a test hands in rows and
 * everything after the reading is the same code.
 */

export interface BookFileReader {
  /** The file as grids of cells. A file it cannot read is refused in a sentence (BookFileRefusal). */
  grids(file: { fileName: string; bytes: Uint8Array }): Promise<BookGrid[]> | BookGrid[];
  /** Pure: the grids as rows of the kinds, with what the person said about them. */
  read(input: BookReadInput): BookFileReading;
}

/** A file refused as a whole. The message is written for the person who added it. */
export class BookFileRefusal extends Error {
  constructor(
    message: string,
    /** True when the file is only too large for one request. */
    readonly tooLarge = false,
  ) {
    super(message);
    this.name = 'BookFileRefusal';
  }
}

/** Until the reader is plugged in, a file is refused and a form works. */
export const noFileReader: BookFileReader = {
  grids: () => {
    throw new BookFileRefusal('Files cannot be read here yet. Add the record in its form.');
  },
  read: () => ({ sheets: [], rows: [], findings: [] }),
};

/** A refusal of the reader as the problem the API answers: 413 for size, 422 for anything else. */
export const fileProblem = (refusal: BookFileRefusal): ProblemError =>
  refusal.tooLarge
    ? new ProblemError(413, 'too-large', refusal.message)
    : new ProblemError(422, 'file-refused', refusal.message);

import { ProblemError } from '../common/problem.js';
import type { BookFileReading, BookReadInput } from '@pb/validation';

/*
 * The door to the file reader (decision 0041, D7 and D10). A file becomes rows of the kinds,
 * whether it is a workbook, a text file or a PDF; what a row means for the record is worked out
 * here in apps/api/src/book and never by the reader. The runtime names the reader once
 * (composition.ts), so a test hands in rows and everything after the reading is the same code.
 */

/** A file as it was sent, with what the person said about it and what the record knows. */
export interface BookFileInput extends Pick<
  BookReadInput,
  'choices' | 'lists' | 'bookCurrency' | 'today'
> {
  fileName: string;
  bytes: Uint8Array;
  limits: BookReadInput['limits'] & {
    /** The limits the document hub reads a PDF within. */
    maxPdfBytes: number;
    maxPages: number;
  };
}

/** The finding of a paper that is not read for figures at all, and can only be kept (D24). */
export const NOT_READ = 'not_read';

/** What a file holds: its rows, and for a paper its words as well. */
export interface ReadBookFile extends BookFileReading {
  /** The text of each page of a PDF, or of the first page of a Word or PowerPoint file. */
  pages?: readonly string[];
}

export interface BookFileReader {
  /** The file as rows of the kinds. One it cannot read is refused in a sentence (BookFileRefusal). */
  read(file: BookFileInput): Promise<ReadBookFile>;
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

/** A refusal of the reader as the problem the API answers: 413 for size, 422 for anything else. */
export const fileProblem = (refusal: BookFileRefusal): ProblemError =>
  refusal.tooLarge
    ? new ProblemError(413, 'too-large', refusal.message)
    : new ProblemError(422, 'file-refused', refusal.message);

import { ProblemError } from '../common/problem.js';
import type { BookPages } from '@pb/contracts';
import type { BookPaperInput } from '@pb/statements';
import type { BookFileReading, BookReadInput } from '@pb/validation';

/*
 * The door to the file reader (decision 0041, D7 and D10). A file becomes rows of the kinds,
 * whether it is a workbook, a text file or a PDF; what a row means for the record is worked out
 * here in apps/api/src/book and never by the reader. The runtime names the reader once
 * (composition.ts), so a test hands in rows and everything after the reading is the same code.
 */

/** The limits the document hub reads a PDF within. */
export interface PaperLimits {
  maxPdfBytes: number;
  maxPages: number;
}

/**
 * A file as it was sent, with what the person said about it and what the record knows: the lists
 * its words are chosen from, and which names on a paper are ours (own-names.ts).
 */
export interface BookFileInput
  extends Pick<BookReadInput, 'choices' | 'lists' | 'bookCurrency'>, Pick<BookPaperInput, 'whose'> {
  fileName: string;
  bytes: Uint8Array;
  limits: BookReadInput['limits'] & PaperLimits;
}

/** A PDF, and the page to begin at. */
export interface BookPagesInput {
  bytes: Uint8Array;
  from: number;
  limits: PaperLimits;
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
  /** Some pages of a PDF as they are drawn to be pointed at (D41), refused in the same way. */
  pages(file: BookPagesInput): Promise<BookPages>;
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

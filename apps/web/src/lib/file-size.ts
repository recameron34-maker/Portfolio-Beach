import definitions from '../../../../config/definitions.json';

/** The documents' own limit, by either name it goes by in the settings. */
const LIMITS: { maxFileBytes?: number; maxPdfBytes: number } = definitions.documents;

/**
 * The largest file the API takes, whichever way it comes in: with figures to add or as a document
 * to keep. A page says so before a file is chosen, and refuses a larger one before it is sent.
 */
export const LARGEST_FILE_BYTES: number = LIMITS.maxFileBytes ?? LIMITS.maxPdfBytes;

/** A size as "20 MB", rounded up to a tenth: a file over the limit never reads as the limit itself. */
export const sizeWords = (bytes: number): string =>
  `${Math.ceil((bytes / 1024 ** 2) * 10) / 10} MB`;

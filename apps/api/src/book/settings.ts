import { configError, configInteger, configString } from '../common/definitions.js';

/** What config/definitions.json says about the book (decision 0041, rule 9). */
export interface BookSettings {
  /** The one currency the book holds until a later slice: a row in another is a problem that says so. */
  currency: string;
  maxRows: number;
  /** The largest file one request may carry, as base64 text. */
  maxBase64Chars: number;
}

export function bookSettingsOf(definitions: { book?: unknown }): BookSettings {
  const book = (definitions.book ?? {}) as Record<string, unknown>;
  const currency = configString(book.currency, 'book.currency');
  if (!/^[A-Z]{3}$/.test(currency)) throw configError('book.currency');
  return {
    currency,
    maxRows: configInteger(book.maxRowsPerFile, 'book.maxRowsPerFile'),
    maxBase64Chars: configInteger(book.maxFileBase64Chars, 'book.maxFileBase64Chars'),
  };
}

/**
 * The one error the package throws. Every message is plain language a reviewer can read; the
 * code lets the caller map it. The codes are the workbook package's, because both files sit on
 * the same zip and XML layer and are refused for the same reasons.
 */
import type { WorkbookErrorCode } from '@pb/xlsx';

export type DeckErrorCode = WorkbookErrorCode;

/** Where in the input a writer's refusal is: the slide, and the shape on it (both from 0). */
export interface DeckPosition {
  slide: number;
  shape?: number;
}

export class DeckError extends Error {
  /** What a writer's refusal is about, so a caller can name it without reading the message. */
  public readonly at: DeckPosition | undefined;

  constructor(
    message: string,
    public readonly code: DeckErrorCode,
    options?: { cause?: unknown; at?: DeckPosition },
  ) {
    super(message, options);
    this.name = 'DeckError';
    this.at = options?.at;
  }
}

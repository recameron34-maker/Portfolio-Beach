/**
 * The one error the package throws. Every message is plain language a reviewer can read; the
 * code lets the caller map it. The codes are the workbook package's, because both files sit on
 * the same zip and XML layer and are refused for the same reasons.
 */
import type { WorkbookErrorCode } from '@pb/xlsx';

export type DocumentErrorCode = WorkbookErrorCode;

/** Where in the input a writer's refusal is: the block, and the row and column of a table cell. */
export interface DocumentPosition {
  block: number;
  row?: number;
  column?: number;
}

export class DocumentError extends Error {
  /** What a writer's refusal is about, so a caller can name it without reading the message. */
  public readonly at: DocumentPosition | undefined;

  constructor(
    message: string,
    public readonly code: DocumentErrorCode,
    options?: { cause?: unknown; at?: DocumentPosition },
  ) {
    super(message, options);
    this.name = 'DocumentError';
    this.at = options?.at;
  }
}

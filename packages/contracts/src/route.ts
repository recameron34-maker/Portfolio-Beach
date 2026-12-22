import type { z } from 'zod';

/*
 * The shape of one route and the API prefix, on their own so every route table (routes.ts,
 * routes-controls.ts, simulated.ts) can import them without importing each other: ROUTES spreads
 * CONTROL_ROUTES in, so routes-controls.ts must not depend on routes.ts (an ESM cycle would read
 * API_PREFIX before it is initialised).
 */

/** The media type of an Excel workbook (.xlsx): the body of a route that serves one. */
export const WORKBOOK_MEDIA_TYPE =
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

/** The media type of a PDF: the body of a route that serves one. */
export const PDF_MEDIA_TYPE = 'application/pdf';

/** The media type of a Word document (.docx): the body of a route that serves one. */
export const DOCUMENT_MEDIA_TYPE =
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

/** The media type of a PowerPoint deck (.pptx): the body of a route that serves one. */
export const DECK_MEDIA_TYPE =
  'application/vnd.openxmlformats-officedocument.presentationml.presentation';

/** The media type of a comma-separated file: the body of a route that serves one. */
export const CSV_MEDIA_TYPE = 'text/csv';

/** The media type of a file whose kind is not known: a browser saves it and never opens it. */
export const UNKNOWN_MEDIA_TYPE = 'application/octet-stream';

/** The media types a kept file can have. */
export type FileMediaType =
  | typeof WORKBOOK_MEDIA_TYPE
  | typeof PDF_MEDIA_TYPE
  | typeof DOCUMENT_MEDIA_TYPE
  | typeof DECK_MEDIA_TYPE
  | typeof CSV_MEDIA_TYPE
  | typeof UNKNOWN_MEDIA_TYPE;

/**
 * The largest file any route takes in, in bytes: what the private area's store keeps of one file
 * (decision 0041). Config sets the limit a person meets and may not go over this one.
 */
export const MAX_FILE_BYTES = 24 * 1024 * 1024;

/** How many characters of base64 text carry this many bytes. */
export const base64Chars = (bytes: number): number => Math.ceil(bytes / 3) * 4;

export type HttpMethod = 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';

export interface RouteDefinition {
  method: HttpMethod;
  path: string;
  summary: string;
  tags: string[];
  /** Roles that may call the route; empty means any authenticated user. */
  roles: readonly string[];
  auth: boolean;
  query?: z.ZodTypeAny;
  body?: z.ZodTypeAny;
  response: z.ZodTypeAny;
  responseStatus?: number;
  /**
   * The success body's media type; application/json unless a route serves a file such as a CSV
   * export or a workbook. A list for a route that serves a kept file in one of several formats:
   * each is a raw binary body of that type.
   */
  responseContentType?:
    | 'application/json'
    | typeof CSV_MEDIA_TYPE
    | typeof WORKBOOK_MEDIA_TYPE
    | readonly FileMediaType[];
  /**
   * The body holds a whole file as base64 text, so it may be larger than any other body. Such a
   * path has no parameter: the reader of the body matches it as it stands.
   */
  carriesFile?: boolean;
  /**
   * The route accepts an Idempotency-Key header and a repeat returns the original result (docs/17
   * section 3): every command and create that changes a financial record.
   */
  idempotent?: boolean;
  /**
   * The route reads an If-Match header (docs/17 section 3, row-version.ts): entity tags naming
   * the row version the caller read; a stale one is 412, a malformed one 400, and without the
   * header the command runs on the record as it stands. The value is the kind of record the
   * header guards, as the 412 names it ("valuation").
   */
  ifMatch?: string;
}

export const API_PREFIX = '/api/v1';

/**
 * A matcher for a route's path template ("/api/v1/valuations/{id}/commands"): the path
 * parameters of a concrete path, decoded, or null when the path is not one of the template's. A
 * parameter never spans a slash, and one that cannot be decoded matches nothing.
 */
export function routePathMatcher(
  template: string,
): (pathname: string) => Record<string, string> | null {
  const names: string[] = [];
  const source = template
    .split(/(\{[a-zA-Z]+\})/)
    .map((part) => {
      const name = /^\{([a-zA-Z]+)\}$/.exec(part)?.[1];
      if (name === undefined) return part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      names.push(name);
      return '([^/]+)';
    })
    .join('');
  // eslint-disable-next-line security/detect-non-literal-regexp -- a route template from the route table, its literal parts escaped above
  const pattern = new RegExp(`^${source}$`);
  return (pathname) => {
    const m = pattern.exec(pathname);
    if (m === null) return null;
    const params: Record<string, string> = {};
    for (const [i, name] of names.entries()) {
      try {
        params[name] = decodeURIComponent(m[i + 1] ?? '');
      } catch {
        return null;
      }
    }
    return params;
  };
}

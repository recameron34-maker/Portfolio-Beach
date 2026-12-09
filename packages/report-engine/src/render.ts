import { quarterOf, yearOf } from '@pb/calc';
import { WorkbookError, writeStyledWorkbook } from '@pb/xlsx';
import { bindTemplate } from './bind.js';
import type { FileContent, FileLock, FileWords } from './bind.js';
import { CONTENT_VERSION } from './content.js';
import type { PackageContent } from './content.js';
import type { QaSnapshot } from './qa.js';
import type { ReportTemplate, ReportTemplateFile } from './template.js';

/*
 * The file of an approved package (decision 0031, D5, D9 and D12): a pure function of the
 * package's stored content, the template version the content names and the lock. The renderer
 * is handed nothing else, so it cannot reach the package's row, its change log, its findings,
 * an override reason or a person; it reads no live record and no clock, and the same three
 * inputs give the same bytes on every run, in the API and in the static preview alike.
 */

/** Why a package has no file. */
export const FILE_REFUSALS = [
  /** The basis is one no template serves: every template lists gross only (D12). */
  'net_basis',
  /** Content of version 1, stored before names and notes: it cannot become a file (D5). */
  'content_before_files',
  /** The file is larger than `reporting.fileMaxBytes`. */
  'too_large',
  /** The content names no template, or one the templates file does not hold. */
  'template_missing',
] as const;
export type FileRefusal = (typeof FILE_REFUSALS)[number];

/**
 * A cell of the file holds a value its format cannot keep: in a workbook a figure of more
 * digits than a spreadsheet keeps exactly or text where a number goes; in a PDF a character
 * its writer cannot write or a figure wider than its column (the binder gives that sentence).
 * The message names the place and never the value; the API and the static preview answer it as
 * a 422 with `problem`.
 */
export class FileNotWritableError extends Error {
  readonly problem = 'report-file-not-writable';

  constructor(
    public readonly at: { sheet: string; cell: string },
    options?: { cause?: unknown; sentence?: string },
  ) {
    super(
      options?.sentence ??
        `The file cannot be made: cell ${at.cell} on sheet ${at.sheet} holds a value a workbook cannot keep as it is stored.`,
      options?.cause === undefined ? undefined : { cause: options.cause },
    );
    this.name = 'FileNotWritableError';
  }
}

/** A package's content as it is stored: of version 2, or of version 1 with none of the four below. */
export interface StoredContent extends QaSnapshot {
  contentVersion?: number | undefined;
  names?: PackageContent['names'] | undefined;
  notes?: readonly { code: string; text: string }[] | undefined;
  template?: { code: string; version: number } | null | undefined;
}

export interface RenderedFile {
  fileName: string;
  mediaType: string;
  bytes: Uint8Array;
}
export type RenderResult = RenderedFile | { refused: FileRefusal };

/** What a renderer is made with, once, from config: never from a package. */
export interface RenderSettings extends FileWords {
  /** `reporting.fileMaxBytes` of config/definitions.json. */
  maxBytes: number;
}

/** The renderer: the content, the templates the content's own is looked up in, and the lock. */
export type PackageFileRenderer = (
  content: StoredContent,
  templates: ReportTemplateFile,
  lock: FileLock,
) => RenderResult;

export const XLSX_MEDIA_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

const MAX_BYTES_KEY = 'reporting.fileMaxBytes';

/** `reporting.fileMaxBytes` as the renderer reads it: a whole number of bytes above zero. Throws naming the key (rule 9). */
export function parseFileMaxBytes(value: unknown): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value <= 0)
    throw new Error(
      `config/definitions.json: ${MAX_BYTES_KEY} is missing or not a whole number above zero`,
    );
  return value;
}

/** Content a file can be made from, or null for content stored before names and notes. */
function fileContentOf(content: StoredContent): FileContent | null {
  const { names, notes } = content;
  if (content.contentVersion !== CONTENT_VERSION || names === undefined || notes === undefined)
    return null;
  return { ...content, names, notes };
}

/** The quarter, the basis and the package's version, and no client name (decision 0031, D11). */
function fileNameOf(content: FileContent, lock: FileLock, format: string): string {
  const quarter = `${yearOf(content.periodEnd)}-q${quarterOf(content.periodEnd)}`;
  const parts = [quarter, content.basis ?? '', `v${lock.version}`];
  return `${parts.filter((part) => part !== '').join('-')}.${format}`;
}

/** The template a content's file is made from, with the content as a file takes it, or why there is none. */
function templateOf(
  content: StoredContent,
  templates: ReportTemplateFile,
): { template: ReportTemplate; fileContent: FileContent } | { refused: FileRefusal } {
  const fileContent = fileContentOf(content);
  if (fileContent === null) return { refused: 'content_before_files' };
  const named = content.template ?? null;
  if (named === null)
    return { refused: content.basis === 'gross' ? 'template_missing' : 'net_basis' };
  // Exactly the code and version the content names, whatever versions stand beside it (D6).
  const template = templates.templates.find(
    (t) => t.code === named.code && t.version === named.version,
  );
  if (template === undefined) return { refused: 'template_missing' };
  if (content.basis === null || !template.bases.includes(content.basis))
    return { refused: 'net_basis' };
  return { template, fileContent };
}

/**
 * Why a content can have no file, known before any render and without a lock: every refusal of
 * the renderer but the size, which only the bytes tell. Null when a file can be made from it.
 */
export function fileRefusalOf(
  content: StoredContent,
  templates: ReportTemplateFile,
): FileRefusal | null {
  const found = templateOf(content, templates);
  return 'refused' in found ? found.refused : null;
}

/**
 * The lock of an approval as a file prints it: the package's version, the hash of its approved
 * content, and the day of the approval, which is the UTC date of the approval time. The API and
 * the static preview both make the lock here, so the same approval gives the same bytes.
 */
export function fileLockOf(approval: {
  version: number;
  contentHash: string;
  /** The approval time as an ISO timestamp in UTC. */
  approvedAt: string;
}): FileLock {
  return {
    version: approval.version,
    contentHash: approval.contentHash,
    approvedOn: new Date(approval.approvedAt).toISOString().slice(0, 10),
  };
}

/** A renderer with its settings from config. What it returns takes three inputs and nothing else. */
export function packageFileRenderer(settings: RenderSettings): PackageFileRenderer {
  return (content, templates, lock) => {
    const found = templateOf(content, templates);
    if ('refused' in found) return found;
    const { template, fileContent } = found;
    const workbook = bindTemplate(template, fileContent, lock, settings);
    let bytes: Uint8Array;
    try {
      bytes = writeStyledWorkbook(workbook);
    } catch (error) {
      // A cell the writer refuses is the content's, and is told by its place alone.
      if (error instanceof WorkbookError && error.at !== undefined)
        throw new FileNotWritableError(error.at, { cause: error });
      throw error;
    }
    if (bytes.length > settings.maxBytes) return { refused: 'too_large' };
    return {
      fileName: fileNameOf(fileContent, lock, template.format),
      mediaType: XLSX_MEDIA_TYPE,
      bytes,
    };
  };
}

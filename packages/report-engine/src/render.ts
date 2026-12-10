import { quarterOf, yearOf } from '@pb/calc';
import { DocumentError, writeDocument } from '@pb/docx';
import type { DocumentInput, DocumentPosition } from '@pb/docx';
import { DeckError, writeDeck } from '@pb/pptx';
import { WorkbookError, writeStyledWorkbook } from '@pb/xlsx';
import { bindTemplate, markStateOf, packageRowRefs } from './bind.js';
import type { FileContent, FileLock, FileWords, KeptLock, ReviewLock } from './bind.js';
import { CONTENT_VERSION, templateServing } from './content.js';
import type { LiveOverride, PackageContent } from './content.js';
import { DeckFitError, bindDeck } from './deck.js';
import type { DeckPlace } from './deck.js';
import { PPTX_MEDIA_TYPE, parseBrandColors } from './deck-page.js';
import type { BrandColors } from './deck-page.js';
import { DOCX_MEDIA_TYPE, DocumentFitError, bindDocument, documentPlaces } from './document.js';
import type { QaOverrides, QaSnapshot } from './qa.js';
import { templateContentOf, templateContentVersion } from './template.js';
import type { ReportTemplate, ReportTemplateFile } from './template.js';
import { contentVehicles, vehicleContent } from './vehicles.js';
import type { ContentVehicle } from './vehicles.js';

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
 * its writer cannot write or a figure wider than its column (the binder gives that sentence);
 * in a document or a deck a tab, a line break or another character its writer does not keep,
 * and in a document's column or on a slide a figure wider than its room.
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

/**
 * A package's content as it is stored: of version 4, of version 3 (whose lines carry no
 * realization), of version 2 (whose notes carry no version of the library either), or of
 * version 1 with none of the four below.
 */
export interface StoredContent extends QaSnapshot {
  contentVersion?: number | undefined;
  names?: PackageContent['names'] | undefined;
  notes?: readonly { code: string; version?: number | undefined; text: string }[] | undefined;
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

/** What the renderer of a package's files is made with: a deck is drawn in the brand's colours. */
export interface PackageRenderSettings extends RenderSettings {
  /** `colors` of config/brand.json (`parseBrandColors`): the only colours a file is drawn in. */
  brand: BrandColors;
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

/** A key of a parsed config block, or undefined when the holder is not a block. */
const keyOf = (holder: unknown, key: string): unknown =>
  typeof holder === 'object' && holder !== null
    ? (holder as Record<string, unknown>)[key]
    : undefined;

/**
 * What a renderer is made with, read from config and never from a package: the size limit
 * (`reporting.fileMaxBytes` of definitions.json), the missing-value placeholder (`missingValue`
 * of brand.json, the one home of that character, docs/06) and the brand's colours (`colors` of
 * brand.json). The API, the static preview and the runbook that verifies kept files all read
 * them here, so a file is made again with the settings it was made with. Throws naming the key,
 * and no default stands in for one (rule 9).
 */
export function renderSettingsOf(definitions: unknown, brand: unknown): PackageRenderSettings {
  const maxBytes = parseFileMaxBytes(keyOf(keyOf(definitions, 'reporting'), 'fileMaxBytes'));
  const missing = keyOf(brand, 'missingValue');
  if (typeof missing !== 'string' || missing.trim() === '')
    throw new Error('config/brand.json: missingValue is missing or empty');
  return { maxBytes, missing, brand: parseBrandColors(keyOf(brand, 'colors')) };
}

/**
 * The versions a file is made from: this engine's, version 3, whose lines carry no realization,
 * and version 2, whose notes carry no version of the library either. A file reads a note by its
 * code and its sentence alone, and a template that prints the realization is made only of a
 * content that holds it (`templateContentVersion`), so a content of version 2 or 3 gives the
 * files and bytes it gave before version 4 (S24, decision 6).
 */
const RENDERED_VERSIONS: readonly number[] = [2, 3, CONTENT_VERSION];

/** Content a file can be made from, or null for content stored before names and notes. */
function fileContentOf(content: StoredContent): FileContent | null {
  const { names, notes } = content;
  if (content.contentVersion === undefined || !RENDERED_VERSIONS.includes(content.contentVersion))
    return null;
  if (names === undefined || notes === undefined) return null;
  return { ...content, names, notes };
}

/**
 * The quarter, the basis and the package's version, and no client name (decision 0031, D11);
 * a file of one vehicle adds the vehicle's place among the content's, never its name, and a
 * review copy ends in `review`, so no review copy shares a kept file's name (D19).
 */
function fileNameOf(
  content: FileContent,
  lock: FileLock,
  format: string,
  vehicle: ContentVehicle | null = null,
): string {
  const quarter = `${yearOf(content.periodEnd)}-q${quarterOf(content.periodEnd)}`;
  const of = vehicle === null ? '' : `vehicle-${vehicle.ref}`;
  const review = 'review' in lock ? 'review' : '';
  const parts = [quarter, content.basis ?? '', `v${lock.version}`, of, review];
  return `${parts.filter((part) => part !== '').join('-')}.${format}`;
}

/** The media type of a file of a template, by its format. */
function mediaTypeOf(format: ReportTemplate['format']): string {
  if (format === 'docx') return DOCX_MEDIA_TYPE;
  if (format === 'pptx') return PPTX_MEDIA_TYPE;
  return XLSX_MEDIA_TYPE;
}

/** A content's own template, the content as a file takes it, and the version it was stored at. */
interface FoundTemplate {
  template: ReportTemplate;
  fileContent: FileContent;
  version: number;
}

/** The template a content's file is made from, with the content as a file takes it, or why there is none. */
function templateOf(
  content: StoredContent,
  templates: ReportTemplateFile,
): FoundTemplate | { refused: FileRefusal } {
  const fileContent = fileContentOf(content);
  if (fileContent === null) return { refused: 'content_before_files' };
  const version = content.contentVersion ?? 1;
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
  return { template, fileContent, version };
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
}): KeptLock {
  return {
    version: approval.version,
    contentHash: approval.contentHash,
    approvedOn: new Date(approval.approvedAt).toISOString().slice(0, 10),
  };
}

/**
 * The lock of a review copy of a package's version (decision 0031, D19): rendered by the same
 * call as a kept file, it carries no hash and no approval date, and its name says review.
 */
export function reviewLockOf(version: number): ReviewLock {
  return { version, review: true };
}

/**
 * The bytes of a document, or a refusal that names the place of what it cannot hold: text its
 * writer cannot keep, or a figure wider than its column.
 */
function documentBytes(
  template: ReportTemplate,
  content: FileContent,
  lock: FileLock,
  words: FileWords,
): Uint8Array {
  const refuse = (at: DocumentPosition, held: string, cause: unknown): never => {
    const place = documentPlaces(template)[at.block];
    if (place === undefined) throw cause;
    // A block is told by its section and the row and column of the cells it was bound from; a
    // row under a table's header also by the position it is about. Never by its text.
    const row = place.row + (at.row ?? 0);
    const column = (at.column ?? 0) + 1;
    const sheet = template.sheets.findIndex((s) => s.name === place.section);
    const under = place.table ? row - place.row : 0;
    const ref =
      under > 0 ? packageRowRefs(template, content, words)[sheet]?.[under - 1] : undefined;
    const where =
      ref === undefined
        ? `row ${row + 1}, column ${column} of the section ${place.section}`
        : `the row of ${ref} in the section ${place.section} (row ${under} of its table, column ${column})`;
    throw new FileNotWritableError(
      { sheet: place.section, cell: `row ${row + 1}, column ${column}` },
      { cause, sentence: `The document cannot be made: ${where} holds ${held}.` },
    );
  };
  let document: DocumentInput;
  try {
    ({ document } = bindDocument(template, bindTemplate(template, content, lock, words)));
  } catch (error) {
    if (error instanceof DocumentFitError)
      refuse(error.at, 'a figure wider than its column', error);
    throw error;
  }
  try {
    return writeDocument(document);
  } catch (error) {
    if (error instanceof DocumentError && error.at !== undefined)
      refuse(error.at, 'text a document cannot keep as it is stored', error);
    throw error;
  }
}

/**
 * The bytes of a deck, or a refusal that names the place of what a slide cannot hold: text its
 * writer cannot keep, or a figure wider than its box. A row under a table's header is told by
 * the position it is about; never anything by its text.
 */
function deckBytes(
  template: ReportTemplate,
  content: FileContent,
  lock: FileLock,
  settings: PackageRenderSettings,
): Uint8Array {
  const refuse = (place: DeckPlace, held: string, cause: unknown): never => {
    const sheet = template.sheets.findIndex((s) => s.name === place.section);
    const ref =
      place.under > 0
        ? packageRowRefs(template, content, settings)[sheet]?.[place.under - 1]
        : undefined;
    const column = place.column + 1;
    const where =
      ref === undefined
        ? `row ${place.row + 1}, column ${column} of the slide ${place.section}`
        : `the row of ${ref} on the slide ${place.section} (row ${place.under} of its table, column ${column})`;
    throw new FileNotWritableError(
      { sheet: place.section, cell: `row ${place.row + 1}, column ${column}` },
      { cause, sentence: `The deck cannot be made: ${where} holds ${held}.` },
    );
  };
  const cells = bindTemplate(template, content, lock, settings);
  const states = content.lines.map((line) => markStateOf(content, line));
  let bound: ReturnType<typeof bindDeck>;
  try {
    bound = bindDeck(template, cells, { brand: settings.brand, states });
  } catch (error) {
    if (error instanceof DeckFitError) refuse(error.place, 'a figure wider than its column', error);
    throw error;
  }
  try {
    return writeDeck(bound.deck);
  } catch (error) {
    const at = error instanceof DeckError ? error.at : undefined;
    const place = at === undefined ? undefined : bound.places[at.slide]?.[at.shape ?? -1];
    if (place === undefined) throw error;
    return refuse(place, 'text a deck cannot keep as it is stored', error);
  }
}

/** One file of a template: of the whole content, or of the one vehicle the content was cut to. */
function makeFile(
  template: ReportTemplate,
  content: FileContent,
  lock: FileLock,
  settings: PackageRenderSettings,
  vehicle: ContentVehicle | null = null,
): RenderedFile {
  const fileName = fileNameOf(content, lock, template.format, vehicle);
  const mediaType = mediaTypeOf(template.format);
  if (template.format === 'docx')
    return { fileName, mediaType, bytes: documentBytes(template, content, lock, settings) };
  if (template.format === 'pptx')
    return { fileName, mediaType, bytes: deckBytes(template, content, lock, settings) };
  const workbook = bindTemplate(template, content, lock, settings);
  try {
    return { fileName, mediaType, bytes: writeStyledWorkbook(workbook) };
  } catch (error) {
    // A cell the writer refuses is the content's, and is told by its place alone.
    if (error instanceof WorkbookError && error.at !== undefined)
      throw new FileNotWritableError(error.at, { cause: error });
    throw error;
  }
}

/** A renderer with its settings from config. What it returns takes three inputs and nothing else. */
export function packageFileRenderer(settings: PackageRenderSettings): PackageFileRenderer {
  return (content, templates, lock) => {
    const found = templateOf(content, templates);
    if ('refused' in found) return found;
    const file = makeFile(found.template, found.fileContent, lock, settings);
    return file.bytes.length > settings.maxBytes ? { refused: 'too_large' } : file;
  };
}

/** One file of a package: what it was made from, and the vehicle it is for when it is for one. */
export interface PackageFile extends RenderedFile {
  /** The template's code and version, and its format. */
  code: string;
  templateVersion: number;
  format: ReportTemplate['format'];
  /** The vehicle's place among the content's vehicles (`contentVehicles`); null for a file of the whole package. */
  vehicleRef: string | null;
}
export type PackageFilesResult = PackageFile[] | { refused: FileRefusal };

/** The renderer of every file of a package: the content, the templates and the lock, and nothing else. */
export type PackageFilesRenderer = (
  content: StoredContent,
  templates: ReportTemplateFile,
  lock: FileLock,
) => PackageFilesResult;

/**
 * The templates a package's files are made from beside the one its content names: the highest
 * version, serving the content's basis and made of a content of its version, of every other
 * template of a package's content, in the order the file first lists each code. Which files a
 * client's package becomes is config per client once config/client_reports.json exists
 * (decision 0031, D24); until then it is this rule, as a weekly issue keeps one file of each of
 * its templates.
 */
function companionTemplates(
  templates: ReportTemplateFile,
  own: ReportTemplate,
  basis: FileContent['basis'],
  version: number,
): ReportTemplate[] {
  const latest = new Map<string, ReportTemplate>();
  for (const template of templates.templates) {
    if (templateContentOf(template) !== 'package' || template.code === own.code) continue;
    if (basis === null || !template.bases.includes(basis)) continue;
    if (templateContentVersion(template) > version) continue;
    const held = latest.get(template.code);
    if (held === undefined || template.version > held.version) latest.set(template.code, template);
  }
  return [...latest.values()];
}

/**
 * The formats of the files a package of a basis becomes: the template generation records for it
 * and each companion, before any content exists. None when no template serves the basis.
 */
export function packageFileFormats(
  templates: ReportTemplateFile,
  basis: FileContent['basis'],
): ReportTemplate['format'][] {
  const named = templateServing(templates, basis);
  const own =
    named === null
      ? undefined
      : templates.templates.find((t) => t.code === named.code && t.version === named.version);
  if (own === undefined) return [];
  const companions = companionTemplates(templates, own, basis, CONTENT_VERSION);
  const formats = [own, ...companions].map((t) => t.format);
  return [...new Set(formats)];
}

/** One file of a package before it is made: its template, and the vehicle the content is cut to. */
interface FileCut {
  template: ReportTemplate;
  /** Null for a file of the whole package. */
  vehicle: ContentVehicle | null;
  content: FileContent;
}

/**
 * The files of a content, in the order they are made: the file of the template the content
 * names, then each companion template's, one for each vehicle of the content where the template
 * is made per vehicle. The renderer and the list of the files a package will have both walk it.
 */
function fileCutsOf(templates: ReportTemplateFile, found: FoundTemplate): FileCut[] {
  const { fileContent } = found;
  const companions = companionTemplates(
    templates,
    found.template,
    fileContent.basis,
    found.version,
  );
  return [found.template, ...companions].flatMap((template) =>
    (template.per === 'vehicle' ? contentVehicles(fileContent) : [null]).map((vehicle) => ({
      template,
      vehicle,
      content: vehicle === null ? fileContent : vehicleContent(fileContent, vehicle.name),
    })),
  );
}

/**
 * The renderer of every file of a package, with its settings from config, made in the order of
 * `fileCutsOf`. A content that can have no file of its own template has none at all, and one
 * file over the size limit refuses them all: the files of an approval are made together or not
 * at all. A review copy is made by the same call with a review lock (`reviewLockOf`).
 */
export function packageFilesRenderer(settings: PackageRenderSettings): PackageFilesRenderer {
  return (content, templates, lock) => {
    const found = templateOf(content, templates);
    if ('refused' in found) return found;
    const files: PackageFile[] = [];
    for (const { template, vehicle, content: cut } of fileCutsOf(templates, found)) {
      const file = makeFile(template, cut, lock, settings, vehicle);
      if (file.bytes.length > settings.maxBytes) return { refused: 'too_large' };
      files.push({
        code: template.code,
        templateVersion: template.version,
        format: template.format,
        vehicleRef: vehicle?.ref ?? null,
        ...file,
      });
    }
    return files;
  };
}

/**
 * The order the files of a package are listed in, kept or planned, as the API's query orders
 * them: by template code in byte order, then by the vehicle's place, the whole package first.
 */
export function listedFileOrder(
  a: { code: string; vehicleRef: string | null },
  b: { code: string; vehicleRef: string | null },
): number {
  const place = (ref: string | null): number => (ref === null ? 0 : Number(ref));
  if (a.code !== b.code) return a.code < b.code ? -1 : 1;
  return place(a.vehicleRef) - place(b.vehicleRef);
}

/**
 * The elements a person may override in a package (decision 0031 D23), from the templates of the
 * files its content becomes: each kind one of them marks, with the values every one that marks
 * it takes, in the first one's order. The element shows in each of those files, so a value one
 * of them cannot show is not offered, and a kind whose lists share no value is not marked. None
 * for a content that can have no file.
 */
export function overrideMarksOf(
  content: StoredContent,
  templates: ReportTemplateFile,
): Record<string, string[]> {
  const found = templateOf(content, templates);
  if ('refused' in found) return {};
  const own = found.template;
  const marks = new Map<string, string[]>();
  const companions = companionTemplates(templates, own, found.fileContent.basis, found.version);
  for (const template of [own, ...companions])
    for (const [kind, values] of Object.entries(template.overrides ?? {})) {
      const held = marks.get(kind);
      marks.set(kind, held === undefined ? [...values] : held.filter((v) => values.includes(v)));
    }
  return Object.fromEntries([...marks].filter(([, values]) => values.length > 0));
}

/**
 * What QA-OVR-01 reads of a generation (decision 0031, S24 decision 2), for the API and the
 * static preview alike: the overrides in force, the marks the files of the new content give, and
 * each position's company as the new content names it, else as the content before it did, so an
 * override of a position the generation dropped is still named by its company.
 */
export function qaOverridesOf(
  live: readonly LiveOverride[],
  content: StoredContent,
  templates: ReportTemplateFile,
  before: StoredContent | null,
): QaOverrides {
  const companies: Record<string, string> = {};
  for (const names of [before?.names, content.names])
    for (const [ref, line] of Object.entries(names?.lines ?? {})) companies[ref] = line.company;
  return { live, marks: overrideMarksOf(content, templates), companies };
}

/** A file a package will have, named and typed before any bytes are made: what a list of review copies shows. */
export interface PlannedPackageFile {
  code: string;
  templateVersion: number;
  format: ReportTemplate['format'];
  /** The template's own title. */
  title: string;
  vehicleRef: string | null;
  fileName: string;
  mediaType: string;
}
export type PlannedPackageFiles = PlannedPackageFile[] | { refused: FileRefusal };

/**
 * The files the renderer would make of a content with a lock, without making them, listed in
 * `listedFileOrder`: what a package in review will have at approval. A content that can have no
 * file is refused as the renderer refuses it; the size, which only the bytes tell, is not known
 * here.
 */
export function plannedPackageFiles(
  content: StoredContent,
  templates: ReportTemplateFile,
  lock: FileLock,
): PlannedPackageFiles {
  const found = templateOf(content, templates);
  if ('refused' in found) return found;
  return fileCutsOf(templates, found)
    .map(({ template, vehicle, content: cut }) => ({
      code: template.code,
      templateVersion: template.version,
      format: template.format,
      title: template.title,
      vehicleRef: vehicle?.ref ?? null,
      fileName: fileNameOf(cut, lock, template.format, vehicle),
      mediaType: mediaTypeOf(template.format),
    }))
    .sort(listedFileOrder);
}

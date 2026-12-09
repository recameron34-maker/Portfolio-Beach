import type { PdfDocument, PdfRun } from '@pb/pdf';
import { PDF_FACES } from './pdf-page.js';
import type { PdfFace } from './pdf-page.js';
import { templateKey } from './template.js';
import type { ReportTemplate } from './template.js';

/*
 * The geometry of a produced PDF (decision 0031, D8, in a PDF's terms): what `readPdf` reads
 * back from the file, without what moves with the data. The page, where the first run and the
 * foot stand, and for each section in order: where its heading starts, every run above its
 * table with how far under the heading it is set, and the table's header, column by column.
 * It leaves out how many rows a table has and which page a section reached, which is why a
 * section's places are told from its own heading: more rows only move what follows down. The
 * template says what a section is called and what its header reads; the rest is the file's.
 */

/** A run and the page it is on, from 0. */
export type PlacedRun = PdfRun & { page: number };

/** The runs of one section, as the file holds them. */
export interface PdfSectionRuns {
  name: string;
  /** What the section opens with: its heading, or the report's title. */
  heading: PlacedRun;
  /** Every run above the table, or every run of a section without one. */
  fixed: PlacedRun[];
  /** The table's header, one run a column; empty without a table. */
  header: PlacedRun[];
  /** Every run under the header, in drawing order, without the headers of further pages. */
  body: PlacedRun[];
}

const isIn = (run: PdfRun, face: PdfFace): boolean =>
  run.font === face.font && run.size === face.size;

/**
 * The runs of a file section by section, for the template version it was made from. Throws
 * when the file is not that template's: a section without its heading, or a table without its
 * header.
 */
export function pdfSections(document: PdfDocument, template: ReportTemplate): PdfSectionRuns[] {
  const runs: PlacedRun[] = document.pages.flatMap((page, index) =>
    page.runs.filter((run) => !isIn(run, PDF_FACES.footer)).map((run) => ({ ...run, page: index })),
  );
  // Where each section opens: its name in the heading face, or the title in the title face.
  const starts: number[] = [];
  for (const sheet of template.sheets) {
    const titled = sheet.blocks[0]?.kind === 'title';
    const text = titled ? template.title : sheet.name;
    const face = titled ? PDF_FACES.title : PDF_FACES.heading;
    const from = (starts.at(-1) ?? -1) + 1;
    const at = runs.findIndex((run, i) => i >= from && run.text === text && isIn(run, face));
    if (at < 0)
      throw new Error(`the file has no section ${sheet.name} of ${templateKey(template)}`);
    starts.push(at);
  }
  return template.sheets.map((sheet, index) => {
    const start = starts[index] ?? 0;
    const heading = runs[start];
    if (heading === undefined) throw new Error(`the file has no section ${sheet.name}`);
    const own = runs.slice(start + 1, starts[index + 1] ?? runs.length);
    const labels = sheet.blocks.flatMap((b) => (b.kind === 'table' ? [b.columns] : []))[0];
    if (labels === undefined)
      return { name: sheet.name, heading, fixed: own, header: [], body: [] };
    const isHeaderAt = (at: number): boolean =>
      labels.every((column, c) => {
        const run = own[at + c];
        return run?.text === column.label && isIn(run, PDF_FACES.header);
      });
    const first = own.findIndex((_, at) => isHeaderAt(at));
    if (first < 0) throw new Error(`the table of section ${sheet.name} has no header`);
    const body: PlacedRun[] = [];
    for (let at = first + labels.length; at < own.length; at += 1) {
      const run = own[at];
      // The header again, at the top of a further page.
      if (isHeaderAt(at)) at += labels.length - 1;
      else if (run !== undefined) body.push(run);
    }
    return {
      name: sheet.name,
      heading,
      fixed: own.slice(0, first),
      header: own.slice(first, first + labels.length),
      body,
    };
  });
}

/** A place in points, to the hundredth: what a reader of the page could tell apart. */
const point = (value: number): number => Math.round(value * 100) / 100;

export interface PdfRunGeometry {
  x: number;
  /** How far under the section's heading the run is set. */
  under: number;
  font: string;
  size: number;
}

export interface PdfSectionGeometry {
  name: string;
  heading: { x: number; font: string; size: number };
  fixed: PdfRunGeometry[];
  table: {
    /** How far under the heading the header row is set. */
    under: number;
    /** One per column: its label, where the label starts and ends, and its face. */
    columns: { label: string; x: number; right: number; font: string; size: number }[];
  } | null;
}

export interface PdfGeometry {
  /** The template version the file was made from. */
  template: string;
  page: { width: number; height: number };
  /** The baseline of the first run of the first page. */
  top: number;
  /** The foot of the first page: where its words start, where its page number ends, its baseline. */
  foot: { x: number; right: number; y: number; font: string; size: number } | null;
  sections: PdfSectionGeometry[];
}

/** The geometry of a PDF read back with `readPdf`, for the template version it was made from. */
export function pdfGeometry(document: PdfDocument, template: ReportTemplate): PdfGeometry {
  const first = document.pages[0];
  if (first === undefined) throw new Error('the file has no page');
  const foot = first.runs.filter((run) => isIn(run, PDF_FACES.footer));
  const [words, number] = [foot[0], foot.at(-1)];
  const sections = pdfSections(document, template);
  return {
    template: templateKey(template),
    page: { width: first.width, height: first.height },
    top: point(sections[0]?.heading.y ?? 0),
    foot:
      words === undefined || number === undefined
        ? null
        : {
            x: point(words.x),
            right: point(number.x + number.width),
            y: point(words.y),
            font: words.font,
            size: words.size,
          },
    sections: sections.map((section) => {
      const { heading } = section;
      // A run on a further page is under the heading by the pages between them as well.
      const under = (run: PlacedRun): number =>
        point((run.page - heading.page) * first.height + heading.y - run.y);
      const head = section.header[0];
      return {
        name: section.name,
        heading: { x: point(heading.x), font: heading.font, size: heading.size },
        fixed: section.fixed.map((run) => ({
          x: point(run.x),
          under: under(run),
          font: run.font,
          size: run.size,
        })),
        table:
          head === undefined
            ? null
            : {
                under: under(head),
                columns: section.header.map((run) => ({
                  label: run.text,
                  x: point(run.x),
                  right: point(run.x + run.width),
                  font: run.font,
                  size: run.size,
                })),
              },
      };
    }),
  };
}

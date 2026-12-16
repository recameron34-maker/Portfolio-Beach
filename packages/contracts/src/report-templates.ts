import { z } from 'zod';
import { reportPackageBasis } from './reporting.js';
import { realizationOutlookCode } from './schemas.js';

/*
 * config/report_templates.json (docs/04 M12 and M14, decision 0031 D6 and D29): the templates
 * a reporting package's files, and a weekly issue's, are made from. A template is typed data, never an Office file: a code, a whole
 * version, a format, the bases it serves and sheets of blocks; a document also names its page
 * and its font, a deck its slide, its font and its colours by the keys of the brand colours,
 * and a template made for each vehicle says so. This contract holds the shape and
 * refuses a key it does not know, so no free text can sit in a template under another name. The
 * closed lists (tokens, styles, note codes) and the rules on labels and tables are the lint's
 * (lintTemplates of @pb/report-engine), which runs on the parsed file wherever it is loaded.
 */

/** The formats a writer exists for: a workbook, a PDF, a Word document and a PowerPoint deck. */
export const REPORT_TEMPLATE_FORMATS = ['xlsx', 'pdf', 'docx', 'pptx'] as const;

/** What a template's tokens and notes are drawn from: the content of a package or of a weekly issue. */
export const REPORT_TEMPLATE_CONTENTS = ['package', 'weekly_issue'] as const;

/** A short label: the lint bounds its length and refuses one that ends a sentence. */
const label = z.string().min(1);
const name = z.string().min(1);

const reportTemplateColumn = z.object({ label, token: name, style: name }).strict();

export const reportTemplateBlock = z.discriminatedUnion('kind', [
  /** The template's own title. */
  z.object({ kind: z.literal('title') }).strict(),
  z.object({ kind: z.literal('field'), label, token: name }).strict(),
  /** A note of the package's content, by its code. */
  z.object({ kind: z.literal('note'), code: name }).strict(),
  z
    .object({
      kind: z.literal('table'),
      /** Whether the header row, and every row above it, stays in view. */
      freezeHeader: z.boolean().optional(),
      columns: z.array(reportTemplateColumn).min(1),
      /** On a slide: a bar beside each row, as long as the row's share of the largest figure of this token. */
      bar: z.object({ label, token: name }).strict().optional(),
    })
    .strict(),
  z.object({ kind: z.literal('gap') }).strict(),
]);

export const reportTemplateSheet = z
  .object({
    name,
    /** Widths from the first column on, in whole characters (in a document, of 120 twentieths of a point each). */
    columnWidths: z.array(z.number().int().min(1).max(255)).min(1),
    blocks: z.array(reportTemplateBlock).min(1),
  })
  .strict();

/** A measure of a page, in twentieths of a point: the unit a Word document stores. */
const twentieths = z.number().int().min(0).max(31_680);

/** The page of a document: its size and its margins. */
export const reportTemplatePage = z
  .object({
    width: twentieths,
    height: twentieths,
    margins: z
      .object({ top: twentieths, right: twentieths, bottom: twentieths, left: twentieths })
      .strict(),
  })
  .strict();

/** A measure of a slide, in English Metric Units: the unit a deck stores (914400 to the inch). */
const emu = z.number().int().min(0).max(51_206_400);

/** The slide of a deck: its size, its margins and the height of one row of its grid. */
export const reportTemplateSlide = z
  .object({
    width: emu,
    height: emu,
    margins: z.object({ top: emu, right: emu, bottom: emu, left: emu }).strict(),
    rowHeight: emu.min(1),
  })
  .strict();

export const reportTemplate = z
  .object({
    code: z.string().regex(/^[a-z][a-z0-9_]*$/),
    version: z.number().int().min(1),
    format: z.enum(REPORT_TEMPLATE_FORMATS),
    /** The content the template is bound to: a package's when none is named (decision 0031 D29). */
    content: z.enum(REPORT_TEMPLATE_CONTENTS).optional(),
    /** One file for each vehicle of a package's content, holding that vehicle's lines alone. */
    per: z.literal('vehicle').optional(),
    /** A document's page; a document names one, and nothing else does (the lint holds both). */
    page: reportTemplatePage.optional(),
    /** The font a document or a deck names and never embeds: a name, at most the 31 characters Word keeps. */
    font: z.string().min(1).max(31).optional(),
    /** A deck's slide; a deck names one, and nothing else does (the lint holds both). */
    slide: reportTemplateSlide.optional(),
    /** A deck's colours: what each is used for, to a key of the brand colours. Never a colour itself. */
    colors: z
      .record(z.string().min(1), z.string().regex(/^[a-z][A-Za-z]*(\.[A-Za-z0-9]+)?$/))
      .optional(),
    title: label,
    bases: z.array(reportPackageBasis).min(1),
    sheets: z.array(reportTemplateSheet).min(1),
    /**
     * The elements of a package a person may override in this template's file, by kind, each
     * with the closed list of values it takes (decision 0031 D23): the realization of a
     * position, one of the outlooks, each once. A template that marks none has no key.
     */
    overrides: z
      .object({
        realization: z
          .array(realizationOutlookCode)
          .min(1)
          .refine((values) => new Set(values).size === values.length, 'each value once'),
      })
      .strict()
      .optional(),
  })
  .strict();
export type ReportTemplate = z.infer<typeof reportTemplate>;

export const reportTemplates = z
  .object({
    _note: z.string().optional(),
    /** The longest label a template may hold, in characters. */
    labelMaxLength: z.number().int().min(1),
    /** Several versions of one code may stand side by side. */
    templates: z.array(reportTemplate).min(1),
  })
  .strict();
export type ReportTemplates = z.infer<typeof reportTemplates>;

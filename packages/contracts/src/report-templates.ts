import { z } from 'zod';
import { reportPackageBasis } from './reporting.js';

/*
 * config/report_templates.json (docs/04 M12 and M14, decision 0031 D6 and D29): the templates
 * a reporting package's files, and a weekly issue's, are made from. A template is typed data, never an Office file: a code, a whole
 * version, a format, the bases it serves and sheets of blocks. This contract holds the shape and
 * refuses a key it does not know, so no free text can sit in a template under another name. The
 * closed lists (tokens, styles, note codes) and the rules on labels and tables are the lint's
 * (lintTemplates of @pb/report-engine), which runs on the parsed file wherever it is loaded.
 */

/** The formats a writer exists for. */
export const REPORT_TEMPLATE_FORMATS = ['xlsx', 'pdf'] as const;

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
    })
    .strict(),
  z.object({ kind: z.literal('gap') }).strict(),
]);

export const reportTemplateSheet = z
  .object({
    name,
    /** Widths from the first column on, in whole characters. */
    columnWidths: z.array(z.number().int().min(1).max(255)).min(1),
    blocks: z.array(reportTemplateBlock).min(1),
  })
  .strict();

export const reportTemplate = z
  .object({
    code: z.string().regex(/^[a-z][a-z0-9_]*$/),
    version: z.number().int().min(1),
    format: z.enum(REPORT_TEMPLATE_FORMATS),
    /** The content the template is bound to: a package's when none is named (decision 0031 D29). */
    content: z.enum(REPORT_TEMPLATE_CONTENTS).optional(),
    title: label,
    bases: z.array(reportPackageBasis).min(1),
    sheets: z.array(reportTemplateSheet).min(1),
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

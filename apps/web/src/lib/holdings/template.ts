import { TEMPLATE_HEADER_SEPARATOR } from '@pb/contracts';
import {
  HOLDINGS_FIELDS,
  HOLDINGS_FIELD_WORDS,
  HOLDINGS_SOURCES,
  holdingsRefusal,
  teamHoldingsConfig,
} from '@pb/validation';
import type {
  HoldingsField,
  HoldingsFigureUnit,
  HoldingsLimits,
  HoldingsRefusal,
  HoldingsRefusalReason,
  TeamHoldingsConfig,
  TeamHoldingsWorkbookSource,
} from '@pb/validation';
import { WorkbookError, columnLetters, readWorkbook, templateKey } from '@pb/xlsx';
import type { InflateRaw } from '@pb/xlsx';
import { fetchTeamWorkbook, workbookReadOptions } from './workbook.js';
import type { WorkbookFetchDeps } from './workbook.js';

/*
 * The template view of the Team holdings page (decision 0034, Option A, slice A5): what a
 * template is written from. The one workbook the configuration names is fetched and read as the
 * workbook reader reads it (fetchTeamWorkbook, workbookReadOptions), and only its sheet names,
 * each sheet's header row and that row's signature come back: no row below a header is kept.
 * The signature is the one the reader checks and the intakes compute: the SHA-256 of the header
 * cells joined by the unit separator, trailing blank cells dropped (templateKey). From the
 * reader's choices, templateText writes the template and the column mapping as text to copy into
 * the host's configuration, and checks it with the configuration's own contract. Nothing here
 * sends, saves or logs anything.
 */

export interface ShapeReadDeps extends WorkbookFetchDeps {
  inflateRaw: InflateRaw;
  /** SHA-256 as lowercase hex, of the platform, or null where there is none. */
  sha256Hex: ((text: string) => Promise<string>) | null;
}

/** One sheet of the workbook: its name, its first row as a template reads it, and that row's signature. */
export interface SheetShape {
  name: string;
  header: string[];
  signature: string;
}

/** The workbook as the template view shows it: what the share drive says of the file, and its sheets. */
export interface WorkbookShape {
  name: string | null;
  modifiedAt: string | null;
  sheets: SheetShape[];
}

export type WorkbookShapeOutcome =
  { ok: true; shape: WorkbookShape } | { ok: false; refusal: HoldingsRefusal };

const refused = (reason: HoldingsRefusalReason): WorkbookShapeOutcome => ({
  ok: false,
  refusal: holdingsRefusal(reason),
});

/** Reads the sheet names, the header rows and their signatures of the workbook the configuration names. */
export async function readWorkbookShape(
  source: TeamHoldingsWorkbookSource,
  limits: HoldingsLimits,
  deps: ShapeReadDeps,
): Promise<WorkbookShapeOutcome> {
  const sha256 = deps.sha256Hex;
  if (sha256 === null) return refused('cannot_check');
  const file = await fetchTeamWorkbook(source, limits, deps);
  if (!file.ok) return refused(file.reason);
  let workbook;
  try {
    workbook = await readWorkbook(file.bytes, workbookReadOptions(limits, deps.inflateRaw));
  } catch (error) {
    if (error instanceof WorkbookError) return refused('not_a_workbook');
    throw error;
  }
  const sheets: SheetShape[] = [];
  for (const sheet of workbook.sheets) {
    const header = templateKey(workbook, sheet.name).header;
    sheets.push({
      name: sheet.name,
      header,
      signature: await sha256(header.join(TEMPLATE_HEADER_SEPARATOR)),
    });
  }
  return { ok: true, shape: { name: file.item.name, modifiedAt: file.item.modifiedAt, sheets } };
}

/** The layout column each field is carried by, named as the made-up example names them. */
export const TEMPLATE_COLUMN_NAMES: Record<HoldingsField, string> = {
  investmentNumber: 'InvestmentNumber',
  companyName: 'CompanyName',
  periodEnd: 'PeriodEnd',
  fairValue: 'FairValue',
  vehicle: 'Vehicle',
  currency: 'Currency',
  cost: 'Cost',
};

/**
 * What the reader chose: the sheet whose first row is the header, the field each of its cells
 * carries (null: a column the page does not show), and the unit the workbook writes its figures
 * in (null until the reader chooses one: the page never guesses it).
 */
export interface TemplateChoices {
  headerSheet: string;
  fields: readonly (HoldingsField | null)[];
  figuresIn: HoldingsFigureUnit | null;
}

/** What the template view says while no unit is chosen for the workbook's figures. */
export const TEMPLATE_UNIT_PROBLEM =
  "Choose the unit the workbook's figures are written in: full amounts, thousands or millions.";

export interface TemplateText {
  /** The template and the column mapping, as JSON to copy. */
  text: string;
  /** What keeps the configuration's contract from reading it, in plain sentences; none when it reads it. */
  problems: string[];
}

/**
 * The template and the column mapping for the reader's choices, and what is still wrong with
 * them. A column the page does not show keeps a place in the mapping (a template maps every
 * header cell), under a name of its column letter. A total the workbook holds is left out: whoever
 * keeps the configuration adds where it is.
 */
export function templateText(
  shape: WorkbookShape,
  choices: TemplateChoices,
  config: TeamHoldingsConfig & { source: TeamHoldingsWorkbookSource },
): TemplateText {
  const sheet = shape.sheets.find((candidate) => candidate.name === choices.headerSheet);
  if (sheet === undefined) throw new Error('The header sheet is not a sheet of the workbook');
  const columns = sheet.header.map((_cell, i) => {
    const field = choices.fields[i] ?? null;
    const letters = columnLetters(i);
    return field === null
      ? { name: `Column${letters}`, source: `not_read.column_${letters.toLowerCase()}` }
      : { name: TEMPLATE_COLUMN_NAMES[field], source: HOLDINGS_SOURCES[field] };
  });
  const template = {
    name: 'team-holdings',
    sheets: shape.sheets.map((candidate) => candidate.name),
    headerSheet: sheet.name,
    header: sheet.header,
    headerHash: sheet.signature,
    columns: Object.fromEntries(sheet.header.map((cell, i) => [cell, columns[i]?.name ?? ''])),
  };
  const layout = {
    export: {
      format: 'workbook',
      dateFormat: 'YYYY-MM-DD',
      figuresIn: choices.figuresIn,
      columns,
    },
    import: {
      keyColumns: [TEMPLATE_COLUMN_NAMES.investmentNumber, TEMPLATE_COLUMN_NAMES.periodEnd],
      rejectUnknownColumns: true,
    },
  };
  const text = JSON.stringify({ template, layout }, null, 2);

  // What the reader can put right is said here in plain words, by column and by field; the
  // contract then reads the whole text as the host will, for anything else.
  const problems: string[] = [];
  if (sheet.header.length === 0)
    problems.push(
      'The first row of this sheet is empty: pick the sheet whose first row is the header.',
    );
  for (const [i, cell] of sheet.header.entries()) {
    if (cell.trim() === '')
      problems.push(
        `Column ${columnLetters(i)} of the header row is blank: a template names every header cell.`,
      );
    else if (sheet.header.indexOf(cell) < i)
      problems.push(
        `Column ${columnLetters(i)} repeats an earlier header cell: a template names each cell once.`,
      );
  }
  for (const field of HOLDINGS_FIELDS) {
    const marked = sheet.header.filter((_cell, i) => choices.fields[i] === field).length;
    if (marked !== 1)
      problems.push(
        marked === 0
          ? `No column is marked as the ${HOLDINGS_FIELD_WORDS[field]}.`
          : `More than one column is marked as the ${HOLDINGS_FIELD_WORDS[field]}.`,
      );
  }
  if (choices.figuresIn === null) problems.push(TEMPLATE_UNIT_PROBLEM);
  if (problems.length > 0) return { text, problems };
  const read = teamHoldingsConfig.safeParse({
    switch: config.switch,
    signIn: config.signIn,
    source: { ...config.source, template, layout },
  });
  return {
    text,
    problems: read.success ? [] : [...new Set(read.error.issues.map((issue) => issue.message))],
  };
}

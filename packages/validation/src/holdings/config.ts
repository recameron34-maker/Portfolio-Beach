import { opsDropTemplate, plainText } from '@pb/contracts';
import { z } from 'zod';
import {
  LAYOUT_COLUMN_SHAPE,
  LAYOUT_DATE_FORMAT,
  LAYOUT_IMPORT_SHAPE,
  ROW_SOURCES,
} from '../layout.js';

/*
 * The configuration of the Team holdings read (decision 0034, Option A, slice A1). One page reads
 * the rows of one table, or of one workbook, in the reader's own browser and under the reader's
 * own Microsoft sign-in, and keeps nothing. This file is the strict contract of what that page is
 * told: who signs the reader in, which one source it reads, and which column carries which field.
 *
 * A live page takes its configuration from its host and never from this repository: the ids, the
 * addresses and the names of a real source are never committed (CLAUDE.md rule 1, docs/10). The
 * two files config/team_holdings_table.json and config/team_holdings_workbook.json are made-up
 * examples on addresses under the reserved name "example", which no network resolves.
 *
 * It holds two template formats and no third (rule 7): a workbook is described by the template
 * the operations workbook intake reads (opsDropTemplate of @pb/contracts), and a column mapping
 * takes the form of the accounting layout (../layout.ts). Nothing here contacts anything.
 */

/** The two connections of the registry (config/connections.json) the page can read through. */
export const TEAM_HOLDINGS_CONNECTIONS = ['team_workbooks', 'team_tables'] as const;
export type TeamHoldingsConnection = (typeof TEAM_HOLDINGS_CONNECTIONS)[number];

/**
 * The fields a holdings row carries (rows.ts), by the `source` of the layout column that carries
 * each: the four the accounting row already has, and vehicle, currency and cost, which only a
 * holdings row has and which rules.ts holds to their own rules. A source names the field the way
 * the accounting layout does, by where the book keeps it; the book keeps no cost column (the cost
 * of a position is worked out from its cash flows), so that one names the field for the read
 * alone. Nothing is written from any of them.
 */
export const HOLDINGS_SOURCES = {
  investmentNumber: ROW_SOURCES.investmentNumber,
  companyName: ROW_SOURCES.companyName,
  /** The date the row's figures are as of: the date a reader picks. */
  periodEnd: ROW_SOURCES.periodEnd,
  fairValue: ROW_SOURCES.fairValue,
  vehicle: 'vehicle.name',
  /** The currency of the row's cost and fair value; totals are per currency and never across. */
  currency: 'valuation.currency',
  cost: 'investment.cost',
} as const;
export type HoldingsField = keyof typeof HOLDINGS_SOURCES;
export const HOLDINGS_FIELDS = Object.keys(HOLDINGS_SOURCES) as HoldingsField[];
/** The fields that hold money: the only ones a control total may total. */
export const HOLDINGS_MONEY_FIELDS = [
  'cost',
  'fairValue',
] as const satisfies readonly HoldingsField[];
export type HoldingsMoneyField = (typeof HOLDINGS_MONEY_FIELDS)[number];

/** An id as Microsoft Entra writes one: eight, four, four, four and twelve hexadecimal digits. */
const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const entraId = z
  .string()
  .regex(ID, 'Not an id: eight, four, four, four and twelve hexadecimal digits');

/**
 * A name that goes into a query as it is written: a letter, then letters, digits and underscores.
 * A table's set name and its columns' logical names are of this shape, so nothing else needs to
 * be escaped, and a name that carries a quote, a space, a comma or a slash is refused here.
 */
const NAME = /^[A-Za-z][A-Za-z0-9_]{0,119}$/;
const NAME_MESSAGE = 'Not a name: a letter, then letters, digits and underscores, 120 at most';
const queryName = z.string().regex(NAME, NAME_MESSAGE);

/** The `source` of a column: where the field is kept, as two lower-case names joined by a dot. */
const SOURCE = /^[a-z][a-z0-9_]{0,59}\.[a-z][a-z0-9_]{0,59}$/;

/** An id Microsoft Graph gives a drive or an item: opaque, so only its alphabet is checked. */
const GRAPH_ID = /^[A-Za-z0-9!_-]{1,200}$/;
const graphId = z
  .string()
  .regex(GRAPH_ID, 'Not an id of a drive or an item: letters, digits, "!", "_" and "-" only');

const HOST_LABEL = /^[a-z0-9-]{1,63}$/;
/** The reserved name no network resolves (RFC 2606). Every made-up address ends in it. */
const SYNTHETIC_NAME = 'example';

/** The labels of a host name written in lower case and nothing more, or null: no scheme, path, port, wildcard or sign-in part. */
function hostLabels(host: string): string[] | null {
  if (host.length > 253) return null;
  const labels = host.split('.');
  const wellFormed =
    labels.length >= 2 &&
    labels.every(
      (label) => HOST_LABEL.test(label) && !label.startsWith('-') && !label.endsWith('-'),
    ) &&
    // A name ends in a label that holds a letter; an address in numbers does not.
    /[a-z]/.test(labels[labels.length - 1] ?? '');
  return wellFormed ? labels : null;
}

const endsInSyntheticName = (labels: readonly string[]): boolean =>
  labels[labels.length - 1] === SYNTHETIC_NAME;

/**
 * What an organization address is: a Dataverse organization of Microsoft's public cloud
 * (https://<organization>.crm.dynamics.com, or crm2 to crm99 for another region, as Microsoft's
 * list of regions writes them, except crm9, the government community cloud), a made-up one under the reserved name, or neither. Another
 * cloud's address is "neither" until a reviewed change of this contract names it.
 */
function organizationKind(address: string): 'dataverse' | 'synthetic' | null {
  const scheme = 'https://';
  if (!address.startsWith(scheme)) return null;
  const labels = hostLabels(address.slice(scheme.length));
  if (labels === null) return null;
  if (endsInSyntheticName(labels)) return 'synthetic';
  const [, region, product, top] = labels;
  const isDataverse =
    labels.length === 4 &&
    /^crm(?:[2-9]|[1-9][0-9])?$/.test(region ?? '') &&
    // crm9 is the government community cloud, another cloud: refused like the others.
    region !== 'crm9' &&
    product === 'dynamics' &&
    top === 'com';
  return isDataverse ? 'dataverse' : null;
}

/**
 * The unit a source writes its money in: whole units of each row's currency, thousands or
 * millions. A team workbook often keeps its figures in thousands or millions and a cell carries no
 * unit of its own, so the layout says which; there is no default, since a page that guessed would
 * show a figure a thousand or a million times off (CLAUDE.md rule 10). The page shows every figure
 * as a full amount (rules.ts, holdingsFullAmount); the rules and the tie-out read the figures as
 * the source writes them.
 */
export const HOLDINGS_FIGURE_UNITS = ['units', 'thousands', 'millions'] as const;
export type HoldingsFigureUnit = (typeof HOLDINGS_FIGURE_UNITS)[number];

/** One column of a holdings layout: the accounting layout's column, held to a name a query can carry. */
const holdingsColumn = z
  .object({
    name: LAYOUT_COLUMN_SHAPE.name.regex(NAME, NAME_MESSAGE),
    source: LAYOUT_COLUMN_SHAPE.source.regex(
      SOURCE,
      'Not a source: two lower-case names joined by a dot',
    ),
  })
  .strict();

/**
 * The column mapping of a holdings source, in the form of the accounting layout: the columns the
 * source has, each with the field it carries, and the columns that key a row. A column the layout
 * does not know always refuses the read, so that key is held to true.
 */
const holdingsLayoutOf = <Format extends 'table' | 'workbook'>(format: Format) =>
  z
    .object({
      export: z
        .object({
          format: z.literal(format),
          dateFormat: LAYOUT_DATE_FORMAT,
          figuresIn: z.enum(HOLDINGS_FIGURE_UNITS),
          columns: z.array(holdingsColumn).min(1).max(200),
        })
        .strict(),
      import: z
        .object({
          keyColumns: LAYOUT_IMPORT_SHAPE.keyColumns,
          rejectUnknownColumns: z.literal(true),
        })
        .strict(),
    })
    .strict();

export type HoldingsLayout = z.infer<ReturnType<typeof holdingsLayoutOf<'table' | 'workbook'>>>;

/** A table of a Dataverse organization, read through the Web API (registry entry team_tables). */
const tableSource = z
  .object({
    connection: z.literal('team_tables'),
    /** The organization's address: the scheme and the host, with nothing after it. */
    organization: z
      .string()
      .refine(
        (address) => organizationKind(address) !== null,
        'Not the address of a Dataverse organization: https, the organization, then its region of crm.dynamics.com, and nothing after it',
      ),
    /** The table's set name, as the Web API addresses it. */
    entitySet: queryName,
    layout: holdingsLayoutOf('table'),
  })
  .strict();

/** One workbook on the share drive, read through its download address (registry entry team_workbooks). */
const workbookSource = z
  .object({
    connection: z.literal('team_workbooks'),
    /** The drive and the item, by the ids Microsoft Graph gives them: never a path or a file name. */
    driveId: graphId,
    itemId: graphId,
    /** The one host the workbook's bytes may be fetched from: a download address on any other is refused. */
    fileHost: z
      .string()
      .refine((host) => hostLabels(host) !== null, 'Not a host name: no scheme, path or port'),
    /**
     * The workbook's template, or null while none is written: the page then shows what the
     * workbook's sheets, header row and signature are, and reads no row.
     */
    template: opsDropTemplate.nullable(),
    layout: holdingsLayoutOf('workbook'),
  })
  .strict();

interface Issue {
  path: (string | number)[];
  message: string;
}

/** What is wrong with a layout on its own, with the path of each problem under the layout. */
function layoutProblems(layout: HoldingsLayout, unreadAllowed: boolean): Issue[] {
  const problems: Issue[] = [];
  const columns = layout.export.columns;
  // Dataverse compares logical names without regard to case, so two names that differ only in
  // case are one column.
  const seen = new Set<string>();
  for (const [i, column] of columns.entries()) {
    const key = column.name.toLowerCase();
    if (seen.has(key))
      problems.push({ path: ['export', 'columns', i, 'name'], message: 'A column is listed once' });
    seen.add(key);
  }
  const known = new Set<string>(Object.values(HOLDINGS_SOURCES));
  for (const field of HOLDINGS_FIELDS) {
    const carrying = columns.filter((column) => column.source === HOLDINGS_SOURCES[field]);
    if (carrying.length !== 1)
      problems.push({
        path: ['export', 'columns'],
        message:
          carrying.length === 0
            ? `No column carries ${HOLDINGS_SOURCES[field]}`
            : `More than one column carries ${HOLDINGS_SOURCES[field]}`,
      });
  }
  // A table's columns are Dataverse logical names, which the Web API always writes in lower
  // case: a name with a capital would never match the answer's keys.
  if (layout.export.format === 'table')
    for (const [i, column] of columns.entries())
      if (column.name !== column.name.toLowerCase())
        problems.push({
          path: ['export', 'columns', i, 'name'],
          message: "A table's column is its logical name, in lower case",
        });
  if (!unreadAllowed)
    for (const [i, column] of columns.entries())
      if (!known.has(column.source))
        problems.push({
          path: ['export', 'columns', i, 'source'],
          message: 'A table lists only the columns the read shows',
        });
  const keys = layout.import.keyColumns;
  for (const [i, key] of keys.entries()) {
    const column = columns.find((candidate) => candidate.name === key);
    if (column === undefined || !known.has(column.source))
      problems.push({
        path: ['import', 'keyColumns', i],
        message: 'A key column is one of the columns that carry a field',
      });
  }
  if (new Set(keys).size !== keys.length)
    problems.push({ path: ['import', 'keyColumns'], message: 'A key column is listed once' });
  return problems;
}

/** The longest name of a sheet, a header cell or a label the contract reads. */
const TEMPLATE_TEXT_MAX = 200;
const templateText = plainText(TEMPLATE_TEXT_MAX);

/** What is wrong with a workbook's template against its layout, with the path of each problem under the template. */
function templateProblems(
  template: NonNullable<z.infer<typeof workbookSource>['template']>,
  layout: HoldingsLayout,
): Issue[] {
  const problems: Issue[] = [];
  const total = template.controlTotal;
  const texts: [(string | number)[], string][] = [
    ...template.sheets.map((sheet, i): [(string | number)[], string] => [['sheets', i], sheet]),
    ...template.header.map((cell, i): [(string | number)[], string] => [['header', i], cell]),
    ...(total?.kind === 'total_row'
      ? total.rows.map((row, i): [(string | number)[], string] => [
          ['controlTotal', 'rows', i, 'label'],
          row.label,
        ])
      : []),
  ];
  for (const [path, text] of texts)
    if (!templateText.safeParse(text).success)
      problems.push({
        path,
        message: `Text of ${TEMPLATE_TEXT_MAX} characters at most, with no control character`,
      });

  // A problem is placed by the position of its header cell, never by the cell's own text: a
  // refusal names where to look and repeats nothing the configuration holds.
  const columnNames = new Set(layout.export.columns.map((column) => column.name));
  for (const [i, cell] of template.header.entries()) {
    const target = template.columns[cell];
    if (target !== undefined && !columnNames.has(target))
      problems.push({
        path: ['header', i],
        message: 'A header cell maps onto a column of the layout',
      });
  }
  if (Object.keys(template.columns).some((cell) => !template.header.includes(cell)))
    problems.push({ path: ['columns'], message: 'Only the header cells are mapped' });
  const targets = new Set(Object.values(template.columns));
  const sourceOf = new Map(layout.export.columns.map((column) => [column.name, column.source]));
  for (const field of HOLDINGS_FIELDS) {
    const column = layout.export.columns.find(
      (candidate) => candidate.source === HOLDINGS_SOURCES[field],
    );
    if (column !== undefined && !targets.has(column.name))
      problems.push({
        path: ['columns'],
        message: `No header cell maps onto the column that carries ${HOLDINGS_SOURCES[field]}`,
      });
  }

  // A control total totals money, in one currency: the cost column or the fair value column.
  const money = new Set<string>(HOLDINGS_MONEY_FIELDS.map((field) => HOLDINGS_SOURCES[field]));
  const totalsMoney = (header: string): boolean =>
    money.has(sourceOf.get(template.columns[header] ?? '') ?? '');
  const notMoney = 'A control total is of the cost column or the fair value column';
  if (total?.kind === 'total_row')
    for (const [i, header] of total.totals.entries())
      if (!totalsMoney(header))
        problems.push({ path: ['controlTotal', 'totals', i], message: notMoney });
  if (total?.kind === 'cells')
    for (const [i, cell] of total.cells.entries())
      if (!totalsMoney(cell.header))
        problems.push({ path: ['controlTotal', 'cells', i, 'header'], message: notMoney });
  return problems;
}

/**
 * The page's own switch (decision 0034, slice A8). `on` lets the page sign a reader in and read;
 * `off` stops it before anything else, so it signs no one in and sends no request. The switch is a
 * key of the configuration the page's host serves, which only the site's administrator changes;
 * how the host serves and guards that file is slice A7's. It is not a registry switch (an
 * `ops.feature_flag` row flipped through the API), which the page has no API to read: it becomes
 * one when the page moves behind the API.
 */
export const TEAM_HOLDINGS_SWITCH = ['on', 'off'] as const;
export type TeamHoldingsSwitch = (typeof TEAM_HOLDINGS_SWITCH)[number];

/**
 * The switch of a configuration as the page first reads it, before anything else of it: `on` or
 * `off` when the top level says exactly that, and null when it says neither (no switch, another
 * word, another type, or no object at all), which the page treats as a configuration it cannot
 * read. Read ahead of the contract on purpose, so a page switched off stops whatever else its
 * configuration holds, and a page whose switch is missing or misspelt is never taken for on.
 */
export function teamHoldingsSwitch(parsed: unknown): TeamHoldingsSwitch | null {
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return null;
  if (!Object.hasOwn(parsed, 'switch')) return null;
  const value: unknown = (parsed as { switch?: unknown }).switch;
  return value === 'on' || value === 'off' ? value : null;
}

/**
 * The configuration of the Team holdings page, read strictly: an unknown key, a missing key or a
 * broken rule refuses it, and a refusal names the key and never its value.
 */
export const teamHoldingsConfig = z
  .object({
    _note: z.string().optional(),
    /** The page's switch, read before the rest (teamHoldingsSwitch); the contract holds it to the two words too. */
    switch: z.enum(TEAM_HOLDINGS_SWITCH),
    /** The firm's tenant and the page's own app registration, by their ids. Neither is a secret; both stay out of Git. */
    signIn: z.object({ tenantId: entraId, clientId: entraId }).strict(),
    source: z.discriminatedUnion('connection', [tableSource, workbookSource]),
  })
  .strict()
  .superRefine((config, ctx) => {
    const source = config.source;
    const report = (under: (string | number)[], problems: readonly Issue[]): void => {
      for (const problem of problems)
        ctx.addIssue({
          code: 'custom',
          path: ['source', ...under, ...problem.path],
          message: problem.message,
        });
    };
    report(['layout'], layoutProblems(source.layout, source.connection === 'team_workbooks'));
    if (source.connection === 'team_workbooks' && source.template !== null)
      report(['template'], templateProblems(source.template, source.layout));
  });
export type TeamHoldingsConfig = z.infer<typeof teamHoldingsConfig>;
export type TeamHoldingsSource = TeamHoldingsConfig['source'];
export type TeamHoldingsTableSource = Extract<TeamHoldingsSource, { connection: 'team_tables' }>;
export type TeamHoldingsWorkbookSource = Extract<
  TeamHoldingsSource,
  { connection: 'team_workbooks' }
>;

/**
 * The column that carries each field, by the layout's own names. Only for a layout the contract
 * has read: there every field has exactly one column.
 */
export function holdingsColumns(layout: HoldingsLayout): Record<HoldingsField, string> {
  const entries = HOLDINGS_FIELDS.map((field): [HoldingsField, string] => {
    const column = layout.export.columns.find(
      (candidate) => candidate.source === HOLDINGS_SOURCES[field],
    );
    if (column === undefined) throw new Error(`The layout has no column for ${field}`);
    return [field, column.name];
  });
  return Object.fromEntries(entries) as Record<HoldingsField, string>;
}

/**
 * Whether a configuration is one of the made-up examples: its source sits on an address under the
 * reserved name, which no network resolves. A live build refuses such a configuration and every
 * other build refuses one that is not (CLAUDE.md rule 13), so the two can never be mistaken.
 */
export function teamHoldingsIsSynthetic(config: TeamHoldingsConfig): boolean {
  const source = config.source;
  if (source.connection === 'team_tables')
    return organizationKind(source.organization) === 'synthetic';
  const labels = hostLabels(source.fileHost);
  return labels !== null && endsInSyntheticName(labels);
}

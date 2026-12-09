import { dateWords } from '@pb/calc';
import { writePdf } from '@pb/pdf';
import { WorkbookError, writeStyledWorkbook } from '@pb/xlsx';
import type { StyledWorkbookInput } from '@pb/xlsx';
import { bindBlocks, cellOf } from './bind.js';
import type { FileWords, Value } from './bind.js';
import { bindPdf } from './pdf.js';
import { PDF_MEDIA_TYPE } from './pdf-page.js';
import { FileNotWritableError, XLSX_MEDIA_TYPE } from './render.js';
import type { RenderSettings, RenderedFile } from './render.js';
import { templateContentOf, templateKey } from './template.js';
import type { ReportTemplate, ReportTemplateFile } from './template.js';
import { positionsHeld } from './weekly.js';
import type { WeeklyIssueContent, WeeklyPosition, WeeklyReportSource } from './weekly.js';
import { WEEKLY_TOKENS, isWeeklyToken } from './weekly-tokens.js';
import type { WeeklyRows, WeeklyTokensOf } from './weekly-tokens.js';
import { HELD_WORDS, listCodeWords } from './words.js';

/*
 * The files of a weekly issue (decision 0031, D29): each a pure function of the issue's stored
 * content, a template version and the lock, made once when the report is issued and kept. The
 * binder is the package's own walk over a template's blocks with the tokens of an issue; a
 * figure is the content's decimal string, a missing one the placeholder as text, a date words.
 * Nothing here reads a live record, a clock or a person.
 */

/** What a file prints of the report an issue froze. A report of the contract fits it. */
export interface WeeklyFileReport extends WeeklyReportSource {
  calcVersion: string;
  summary: {
    activeInvestments: number;
    invested: string | null;
    distributions: string | null;
    nav: string | null;
    dpi: string | null;
    rvpi: string | null;
    tvpi: string | null;
    grossMoic: string | null;
    grossIrr: string | null;
    irrFlag: string | null;
  };
  byVehicle: readonly {
    vehicleName: string;
    count: number;
    invested: string | null;
    distributions: string | null;
    nav: string | null;
    grossMoic: string | null;
  }[];
  movers: readonly {
    investmentNumber: string;
    companyName: string;
    periodEnd: string;
    priorFairValue: string | null;
    fairValue: string;
    changePct: string | null;
  }[];
  staleValuations: readonly {
    investmentNumber: string;
    companyName: string;
    latestLockedPeriodEnd: string | null;
    footnote: string;
  }[];
  capitalActivity: readonly {
    noticeType: string;
    state: string;
    vehicleName: string;
    investmentNumber: string | null;
    companyName: string | null;
    commitmentId: string | null;
    sponsorFundName: string | null;
    issueDate: string;
    dueDate: string;
    amount: string;
    currency: string;
    settledAmount: string | null;
  }[];
  commentary: { paragraphs: readonly string[] };
  footnotes: readonly string[];
}
export type WeeklyFileContent = WeeklyIssueContent<WeeklyFileReport>;

/**
 * What ties a kept file to the issue it was made at: the issue's version, the hash of its
 * content, the day it was issued (UTC), and how many positions were held on record that day,
 * which the content cannot say: it holds only what its issuer read.
 */
export interface IssueLock {
  version: number;
  contentHash: string;
  issuedOn: string;
  positionsOnRecord: number;
}

/** The lock of an issue; the API and the static preview both make it here. */
export function issueLockOf(issue: {
  version: number;
  contentHash: string;
  /** The issue time as an ISO timestamp in UTC. */
  issuedAt: string;
  positionsOnRecord: number;
}): IssueLock {
  return {
    version: issue.version,
    contentHash: issue.contentHash,
    issuedOn: new Date(issue.issuedAt).toISOString().slice(0, 10),
    positionsOnRecord: issue.positionsOnRecord,
  };
}

/**
 * The templates an issue's files are made from: the highest version of each code bound to a
 * weekly issue, by code. An issue keeps one file of each.
 */
export function weeklyTemplatesOf(file: ReportTemplateFile): ReportTemplate[] {
  const latest = new Map<string, ReportTemplate>();
  for (const template of file.templates) {
    if (templateContentOf(template) !== 'weekly_issue') continue;
    const held = latest.get(template.code);
    if (held === undefined || template.version > held.version) latest.set(template.code, template);
  }
  return [...latest.values()].sort((a, b) => (a.code < b.code ? -1 : a.code > b.code ? 1 : 0));
}

interface Bound {
  content: WeeklyFileContent;
  lock: IssueLock;
}
type Report = WeeklyFileContent['report'];

const dateOf = (iso: string | null): Value => (iso === null ? null : dateWords(iso));

/** The flags under which a pooled IRR is not a figure to show (docs/06, docs/08). */
const IRR_NOT_MEANINGFUL: readonly string[] = ['short_period', 'multiple_irr'];

const ISSUE: Readonly<Record<WeeklyTokensOf<'issue'>, (bound: Bound) => Value>> = {
  'issue.asOf': (b) => dateWords(b.content.report.asOf),
  'issue.periodEnd': (b) => dateWords(b.content.report.periodEnd),
  'issue.version': (b) => String(b.lock.version),
  'issue.positionsHeld': (b) => String(positionsHeld(b.content)),
  'issue.positionsOnRecord': (b) => String(b.lock.positionsOnRecord),
  'issue.contentHash': (b) => b.lock.contentHash,
  'issue.issuedOn': (b) => dateWords(b.lock.issuedOn),
  'issue.calcVersion': (b) => b.content.report.calcVersion,
};

/** Words that stand in a cell in place of its figure: text, whatever the token's kind. */
interface Said {
  said: string;
}
type Cell<Row> = (row: Row, content: WeeklyFileContent) => Value | Said;

/** The rows of one table and what each of its tokens gives of a row. */
interface Table<Row, Token extends string> {
  rows: (content: WeeklyFileContent) => readonly Row[];
  cells: Readonly<Record<Token, Cell<Row>>>;
  /** The number of the position a row is about, where it is about one. */
  ref?: (row: Row) => string | null;
}
const table = <Row, Token extends string>(
  rows: (content: WeeklyFileContent) => readonly Row[],
  cells: Readonly<Record<Token, Cell<Row>>>,
  ref?: (row: Row) => string | null,
): Table<Row, Token> => ({ rows, cells, ...(ref === undefined ? {} : { ref }) });

type TableRows = Exclude<WeeklyRows, 'issue'>;

const TABLES = {
  // The pooled figures: one row.
  totals: table<Report['summary'], WeeklyTokensOf<'totals'>>((c) => [c.report.summary], {
    'summary.activeInvestments': (s) => String(s.activeInvestments),
    'summary.invested': (s) => s.invested,
    'summary.distributions': (s) => s.distributions,
    'summary.nav': (s) => s.nav,
    'summary.dpi': (s) => s.dpi,
    'summary.rvpi': (s) => s.rvpi,
    'summary.tvpi': (s) => s.tvpi,
    'summary.grossMoic': (s) => s.grossMoic,
    // An IRR that is not meaningful is never printed as a figure, and is not a missing one:
    // the word the page shows stands, the one the report's own footnote names.
    'summary.grossIrr': (s, c) =>
      s.irrFlag !== null && IRR_NOT_MEANINGFUL.includes(s.irrFlag)
        ? { said: c.words.irrNotMeaningful }
        : s.grossIrr,
  }),
  vehicles: table<Report['byVehicle'][number], WeeklyTokensOf<'vehicles'>>(
    (c) => c.report.byVehicle,
    {
      'vehicle.name': (v) => v.vehicleName,
      'vehicle.positions': (v) => String(v.count),
      'vehicle.invested': (v) => v.invested,
      'vehicle.distributions': (v) => v.distributions,
      'vehicle.nav': (v) => v.nav,
      'vehicle.grossMoic': (v) => v.grossMoic,
    },
  ),
  movers: table<Report['movers'][number], WeeklyTokensOf<'movers'>>(
    (c) => c.report.movers,
    {
      'mover.ref': (m) => m.investmentNumber,
      'mover.company': (m) => m.companyName,
      'mover.periodEnd': (m) => dateWords(m.periodEnd),
      'mover.priorFairValue': (m) => m.priorFairValue,
      'mover.fairValue': (m) => m.fairValue,
      'mover.change': (m) => m.changePct,
    },
    (m) => m.investmentNumber,
  ),
  stale: table<Report['staleValuations'][number], WeeklyTokensOf<'stale'>>(
    (c) => c.report.staleValuations,
    {
      'stale.ref': (s) => s.investmentNumber,
      'stale.company': (s) => s.companyName,
      'stale.lockedPeriodEnd': (s) => dateOf(s.latestLockedPeriodEnd),
      'stale.footnote': (s) => s.footnote,
    },
    (s) => s.investmentNumber,
  ),
  notices: table<Report['capitalActivity'][number], WeeklyTokensOf<'notices'>>(
    (c) => c.report.capitalActivity,
    {
      'notice.type': (n) => listCodeWords(n.noticeType),
      'notice.state': (n) => n.state,
      'notice.vehicle': (n) => n.vehicleName,
      'notice.ref': (n) => n.investmentNumber,
      'notice.company': (n) => n.companyName,
      'notice.fund': (n) => n.sponsorFundName,
      'notice.issueDate': (n) => dateWords(n.issueDate),
      'notice.dueDate': (n) => dateWords(n.dueDate),
      'notice.amount': (n) => n.amount,
      'notice.currency': (n) => n.currency,
      'notice.settled': (n) => n.settledAmount,
    },
    (n) => n.investmentNumber,
  ),
  positions: table<WeeklyPosition, WeeklyTokensOf<'positions'>>(
    (c) => c.lines,
    {
      'position.ref': (p) => p.ref,
      'position.company': (p) => p.companyName,
      'position.vehicle': (p) => p.vehicleName,
      'position.held': (p) => (p.held ? HELD_WORDS.held : HELD_WORDS.notHeld),
    },
    (p) => p.ref,
  ),
  commentary: table<string, WeeklyTokensOf<'commentary'>>((c) => c.report.commentary.paragraphs, {
    'commentary.paragraph': (paragraph) => paragraph,
  }),
  reportNotes: table<string, WeeklyTokensOf<'reportNotes'>>((c) => c.report.footnotes, {
    'reportNote.sentence': (sentence) => sentence,
  }),
} as const satisfies {
  // Every kind of row has its table, and the table every token of that kind.
  [R in TableRows]: { cells: Readonly<Record<WeeklyTokensOf<R>, unknown>> };
};

/**
 * A token as one of the tokens about a kind of row. The lint refuses a template with any other
 * token before it is used; a template that was never linted is refused here, by the token.
 */
function tokenOf<R extends WeeklyRows>(token: string, rows: R): WeeklyTokensOf<R> {
  if (!isWeeklyToken(token) || WEEKLY_TOKENS[token].rows !== rows)
    throw new Error(
      `"${token}" is not a token of ${rows === 'issue' ? 'a field' : `a table over ${rows}`}`,
    );
  return token as WeeklyTokensOf<R>;
}

/**
 * The cells a template makes of an issue's content and the lock of its file: the sheets of a
 * workbook, or the sections of a PDF, which the PDF binder sets on pages.
 */
export function bindWeeklyTemplate(
  template: ReportTemplate,
  content: WeeklyFileContent,
  lock: IssueLock,
  words: FileWords,
): StyledWorkbookInput {
  if (templateContentOf(template) !== 'weekly_issue')
    throw new Error(`${templateKey(template)} is not a template of a weekly issue`);
  const bound: Bound = { content, lock };
  return bindBlocks(template, {
    field: (name) => {
      const token = tokenOf(name, 'issue');
      return cellOf(ISSUE[token](bound), WEEKLY_TOKENS[token].kind, 'text', words);
    },
    note: (code) => content.notes.find((n) => n.code === code)?.text ?? '',
    rows: (columns) => {
      const first = columns[0]?.token ?? '';
      const rows = isWeeklyToken(first) ? WEEKLY_TOKENS[first].rows : 'issue';
      if (rows === 'issue') throw new Error(`"${first}" is not a token of a table`);
      // Each table is typed by its own row above; here the row is only handed back to its cells.
      const { rows: rowsOf, cells } = TABLES[rows] as unknown as Table<unknown, string>;
      return rowsOf(content).map((row) =>
        columns.map((column) => {
          const token = tokenOf(column.token, rows);
          const cell = cells[token];
          if (cell === undefined) throw new Error(`"${token}" has nothing to give`);
          const value = cell(row, content);
          // Words in place of a figure are set as the placeholder is: text, in the body style.
          return typeof value === 'object' && value !== null
            ? { t: 'text', v: value.said, style: 'text' }
            : cellOf(value, WEEKLY_TOKENS[token].kind, column.style, words);
        }),
      );
    },
  });
}

/**
 * The position each row under a table's header is about, sheet by sheet (a sheet holds one
 * table at most): what a file that cannot be written names the row by, so the issuer is told
 * which record to correct. Null for a row about no position; nothing for a sheet with no table.
 */
export function weeklyRowRefs(
  template: ReportTemplate,
  content: WeeklyFileContent,
): (string | null)[][] {
  return template.sheets.map((sheet) => {
    const block = sheet.blocks.find((b) => b.kind === 'table');
    const first = block?.kind === 'table' ? (block.columns[0]?.token ?? '') : '';
    const rows = isWeeklyToken(first) ? WEEKLY_TOKENS[first].rows : 'issue';
    if (rows === 'issue') return [];
    // Each table is typed by its own row above; here the row is only handed back to its own ref.
    const { rows: rowsOf, ref } = TABLES[rows] as unknown as Table<unknown, string>;
    return rowsOf(content).map((row) => ref?.(row) ?? null);
  });
}

/** Why an issue keeps no file of a template: only the size, which the bytes tell. */
export type WeeklyRenderResult = RenderedFile | { refused: 'too_large' };

/** The renderer: the issue's content, one template and the lock, and nothing else. */
export type WeeklyFileRenderer = (
  content: WeeklyFileContent,
  template: ReportTemplate,
  lock: IssueLock,
) => WeeklyRenderResult;

/** A renderer with its settings from config. The as-of date and the version name the file. */
export function weeklyFileRenderer(settings: RenderSettings): WeeklyFileRenderer {
  return (content, template, lock) => {
    const cells = bindWeeklyTemplate(template, content, lock, settings);
    let bytes: Uint8Array;
    if (template.format === 'pdf') {
      // The binder refuses what a PDF cannot hold by its place and its position; the day of
      // the issue is the only date the document carries.
      bytes = writePdf(bindPdf(template, cells, lock.issuedOn, weeklyRowRefs(template, content)));
    } else {
      try {
        bytes = writeStyledWorkbook(cells);
      } catch (error) {
        // A cell the writer refuses is the content's, and is told by its place alone.
        if (error instanceof WorkbookError && error.at !== undefined)
          throw new FileNotWritableError(error.at, { cause: error });
        throw error;
      }
    }
    if (bytes.length > settings.maxBytes) return { refused: 'too_large' };
    return {
      fileName: `weekly-report-${content.report.asOf}-v${lock.version}.${template.format}`,
      mediaType: template.format === 'pdf' ? PDF_MEDIA_TYPE : XLSX_MEDIA_TYPE,
      bytes,
    };
  };
}

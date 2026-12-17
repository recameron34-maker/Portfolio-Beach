import { dateWords } from '@pb/calc';
import { writePdf } from '@pb/pdf';
import { WorkbookError, writeStyledWorkbook } from '@pb/xlsx';
import type { StyledCell, StyledWorkbookInput } from '@pb/xlsx';
import { bindBlocks, cellOf } from './bind.js';
import type { FileWords, Value } from './bind.js';
import { bindPdf } from './pdf.js';
import { PDF_MEDIA_TYPE } from './pdf-page.js';
import { FileNotWritableError, XLSX_MEDIA_TYPE } from './render.js';
import type { RenderSettings, RenderedFile } from './render.js';
import { templateContentOf, templateKey } from './template.js';
import type { ReportTemplate, ReportTemplateFile } from './template.js';
import { positionsHeld } from './weekly.js';
import type {
  WeeklyIssueContentV1,
  WeeklyIssueContentV2,
  WeeklyPipeline,
  WeeklyPosition,
  WeeklyReportSource,
} from './weekly.js';
import { WEEKLY_TOKENS, isWeeklyToken } from './weekly-tokens.js';
import type { WeeklyRows, WeeklyTokensOf } from './weekly-tokens.js';
import { AGING_WORDS, HELD_WORDS, listCodeWords } from './words.js';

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

/**
 * What a file prints of the report an issue of content version 2 froze: the pipeline section
 * and the schedule of investments beside what version 1 holds. A report of the contract fits it.
 */
export interface WeeklyFileReportV2 extends WeeklyFileReport {
  pipeline: WeeklyPipeline;
  schedule: readonly {
    vehicleName: string;
    lines: readonly {
      investmentNumber: string;
      companyName: string;
      invested: string | null;
      distributions: string | null;
      nav: string | null;
      grossMoic: string | null;
      grossIrr: string | null;
      irrFlag: string | null;
    }[];
  }[];
}
export type WeeklyFileContent =
  WeeklyIssueContentV1<WeeklyFileReport> | WeeklyIssueContentV2<WeeklyFileReportV2>;

/**
 * What ties a kept file to the issue it was made at: the hash of its content and the time it was
 * issued, and two things only the files of earlier template versions print. The version is the
 * order of the issue among the issues of its date, which versions 1 to 3 print and name the file
 * by; a lock made from an answer holds none (null), since an answer never gives the order and
 * version 4 prints the issue time in its place and is named by it (decision 0031, "Amended:
 * D29", the version). The count on record is how many positions were held on record on the
 * issue's day, which versions 1 and 2 print; an issue made since the amendment of D29 keeps none
 * (null): that count took in positions a reader of the file may not read (SEC-5.3).
 */
export interface IssueLock {
  version: number | null;
  contentHash: string;
  /** The issue time, an instant in UTC to the millisecond, as `Date.prototype.toISOString` writes it. */
  issuedAt: string;
  positionsOnRecord: number | null;
}

/** The lock of an issue; the API, the static preview and the runbook all make it here. */
export function issueLockOf(issue: {
  /** The order of the issue among those of its date, which only the row keeps; none in an answer. */
  version?: number | null;
  contentHash: string;
  /** The issue time as an ISO timestamp. */
  issuedAt: string;
  /** The count on record an issue kept before the amendment of D29; none since. */
  positionsOnRecord?: number | null;
}): IssueLock {
  return {
    version: issue.version ?? null,
    contentHash: issue.contentHash,
    issuedAt: new Date(issue.issuedAt).toISOString(),
    positionsOnRecord: issue.positionsOnRecord ?? null,
  };
}

/** The UTC day and time of the issue time of a lock, to the second. */
function issueTimeOf(lock: IssueLock): { day: string; time: string } {
  const at = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2}:\d{2})\.\d{3}Z$/.exec(lock.issuedAt);
  if (at?.[1] === undefined || at[2] === undefined)
    throw new Error('the issue time of a lock is an instant in UTC, as issueLockOf writes it');
  return { day: at[1], time: at[2] };
}

/**
 * The issue time in the words a file prints it in, "Jul 11, 2025 14:05:09 UTC": the day as
 * every date of the file reads, then the time to the second in UTC, as the issue's page shows it.
 */
export function issueTimeWords(lock: IssueLock): string {
  const { day, time } = issueTimeOf(lock);
  return `${dateWords(day)} ${time} UTC`;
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
type ReportV2 = Extract<WeeklyFileContent, { contentVersion: 2 }>['report'];

/**
 * The pipeline section and the schedule of an issue. Content version 1 holds neither, and its
 * files are made from version 1 of the templates, which prints neither: a template that prints
 * them refuses it, rather than print an empty section as if the pipeline had held no deal.
 */
function sectionsOf(content: WeeklyFileContent): ReportV2 {
  if (content.contentVersion === 1)
    throw new Error(
      'an issue of content version 1 holds no pipeline and no schedule: its files are made from version 1 of the templates',
    );
  return content.report;
}

const dateOf = (iso: string | null): Value => (iso === null ? null : dateWords(iso));

/** The flags under which an IRR is not a figure to show (docs/06, docs/08). */
const IRR_NOT_MEANINGFUL: readonly string[] = ['short_period', 'multiple_irr'];

/**
 * True when a flagged IRR is shown as config's word, as the page shows it: one that is not
 * meaningful. Any other flag leaves no figure to show, so its cell is the missing placeholder.
 */
export const irrShownAsWord = (flag: string | null): boolean =>
  flag !== null && IRR_NOT_MEANINGFUL.includes(flag);

/** "a", "a and b", "a, b and c". */
const andList = (items: readonly string[]): string =>
  items.length <= 1
    ? (items[0] ?? '')
    : `${items.slice(0, -1).join(', ')} and ${items[items.length - 1] ?? ''}`;

/** A flagged gross IRR, of a position by its number or of the portfolio, with the flag's reason. */
interface FlaggedIrr {
  irrFlag: string;
  reason: string;
}

/**
 * The report's footnotes on its flagged gross IRRs, worded as each cell shows the IRR: one shown
 * as config's word is "shown as" that word; any other is not calculable this quarter, which is
 * what its missing placeholder means, so a note never names a word its cell does not show.
 */
export function weeklyIrrFootnotes({
  positions,
  portfolio,
  word,
}: {
  positions: readonly (FlaggedIrr & { ref: string })[];
  portfolio: FlaggedIrr | null;
  word: string;
}): string[] {
  const named = (list: readonly (FlaggedIrr & { ref: string })[]): string =>
    andList(list.map((p) => `${p.ref} (${p.reason})`));
  const asWord = positions.filter((p) => irrShownAsWord(p.irrFlag));
  const notCalculable = positions.filter((p) => !irrShownAsWord(p.irrFlag));
  const notes: string[] = [];
  if (asWord.length > 0) notes.push(`Gross IRR is shown as ${word} for ${named(asWord)}.`);
  if (notCalculable.length > 0)
    notes.push(`Gross IRR is not calculable this quarter for ${named(notCalculable)}.`);
  if (portfolio !== null)
    notes.push(
      irrShownAsWord(portfolio.irrFlag)
        ? `The portfolio gross IRR is shown as ${word} (${portfolio.reason}).`
        : `The portfolio gross IRR is not calculable this quarter (${portfolio.reason}).`,
    );
  return notes;
}

/**
 * The count on record a file of version 1 or 2 prints. An issue made since the amendment of D29
 * keeps none, and its files are made from version 3, which prints none: a template that prints
 * one refuses it, rather than print a number the issue never kept.
 */
function countOnRecord(lock: IssueLock): number {
  if (lock.positionsOnRecord === null)
    throw new Error(
      'the issue keeps no count of the positions on record: its files are made from version 3 of the templates',
    );
  return lock.positionsOnRecord;
}

/**
 * The version a file of versions 1 to 3 prints, and names itself by: the row's, which a lock
 * made from an answer does not hold. A template that prints it refuses such a lock, rather than
 * print a number the issue's readers are not told.
 */
function versionOf(lock: IssueLock): number {
  if (lock.version === null)
    throw new Error(
      'the lock holds no version of the issue: a file that prints one is made again from the row that keeps it',
    );
  return lock.version;
}

/** Whether a template prints the version of the issue, as versions 1 to 3 do: their files are named by it. */
function printsVersion(template: ReportTemplate): boolean {
  return template.sheets.some((sheet) =>
    sheet.blocks.some((block) => block.kind === 'field' && block.token === 'issue.version'),
  );
}

/**
 * The name of an issue's file: the as-of date and the issue time, in UTC to the second
 * ("weekly-report-2025-06-30-issued-20250711-140509-utc.pdf"), in the lower case letters, digits,
 * dots and hyphens the database holds a kept file's name to (migration 0028). A file of a
 * template that prints the version (versions 1 to 3, kept before the issue time named an issue)
 * is named by it, as it always was, so a kept file is made again under its own name.
 */
function fileNameOf(content: WeeklyFileContent, template: ReportTemplate, lock: IssueLock): string {
  const asOf = content.report.asOf;
  if (printsVersion(template))
    return `weekly-report-${asOf}-v${versionOf(lock)}.${template.format}`;
  const { day, time } = issueTimeOf(lock);
  const stamp = `${day.replaceAll('-', '')}-${time.replaceAll(':', '')}-utc`;
  return `weekly-report-${asOf}-issued-${stamp}.${template.format}`;
}

/** The stage a deal settles in when it is passed on (the deal machine's, docs/18). */
const PASSED = 'Passed';

const ISSUE: Readonly<Record<WeeklyTokensOf<'issue'>, (bound: Bound) => Value>> = {
  'issue.asOf': (b) => dateWords(b.content.report.asOf),
  'issue.periodEnd': (b) => dateWords(b.content.report.periodEnd),
  'issue.version': (b) => String(versionOf(b.lock)),
  'issue.positionsHeld': (b) => String(positionsHeld(b.content)),
  'issue.positionsOnRecord': (b) => String(countOnRecord(b.lock)),
  'issue.contentHash': (b) => b.lock.contentHash,
  'issue.issuedOn': (b) => dateWords(issueTimeOf(b.lock).day),
  'issue.issuedAt': (b) => issueTimeWords(b.lock),
  'issue.calcVersion': (b) => b.content.report.calcVersion,
  'pipeline.activityDays': (b) => String(sectionsOf(b.content).pipeline.activityDays),
};

/** Words that stand in a cell in place of its figure: text, whatever the token's kind. */
interface Said {
  said: string;
}
type Cell<Row> = (row: Row, content: WeeklyFileContent) => Value | Said;
/** Nothing in a cell, whatever the token's kind. */
const NOTHING: Said = { said: '' };
const EMPTY: StyledCell = { t: 'empty' };

/**
 * An IRR as the files print it. One that is not meaningful is never printed as a figure, and is
 * not a missing one: the word the page shows stands, the one the report's own footnote names.
 */
const irrOf = (
  row: { grossIrr: string | null; irrFlag: string | null },
  content: WeeklyFileContent,
): Value | Said =>
  irrShownAsWord(row.irrFlag) ? { said: content.words.irrNotMeaningful } : row.grossIrr;

/**
 * A row of the table of stages: one for each currency of a stage's recorded targets, two
 * currencies never added, or one with no total where none is recorded.
 */
interface StageRow {
  stage: WeeklyPipeline['stages'][number];
  /** The stage's first row, which alone carries its counts. */
  first: boolean;
  total: { currency: string; total: string } | null;
}
const stageRows = (pipeline: WeeklyPipeline): StageRow[] =>
  pipeline.stages.flatMap((stage) =>
    (stage.totals.length === 0 ? [null] : stage.totals).map((total, i) => ({
      stage,
      first: i === 0,
      total,
    })),
  );

/** A row of the schedule of investments: a position's line under its vehicle. */
interface ScheduleRow {
  vehicleName: string;
  line: ReportV2['schedule'][number]['lines'][number];
}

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
    'summary.grossIrr': irrOf,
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
  stages: table<StageRow, WeeklyTokensOf<'stages'>>((c) => stageRows(sectionsOf(c).pipeline), {
    'stage.name': (r) => r.stage.stage,
    // A stage's counts stand once, so a column of them adds up to the deals.
    'stage.deals': (r) => (r.first ? String(r.stage.count) : NOTHING),
    'stage.unrecorded': (r) => (r.first ? String(r.stage.unrecorded) : NOTHING),
    'stage.currency': (r) => r.total?.currency ?? '',
    // No deal, or no target recorded: no total, which the placeholder says, as on the page.
    'stage.total': (r) => r.total?.total ?? null,
  }),
  // A deal's row is told by its number in its table: a refusal never names the deal.
  deals: table<WeeklyPipeline['opportunities'][number], WeeklyTokensOf<'deals'>>(
    (c) => sectionsOf(c).pipeline.opportunities,
    {
      'deal.name': (d) => d.name,
      'deal.company': (d) => d.companyName,
      'deal.sponsor': (d) => d.sponsorName,
      'deal.type': (d) => d.dealTypeLabel,
      'deal.stage': (d) => d.stage,
      'deal.target': (d) => d.targetCommitment,
      'deal.currency': (d) => d.currency,
      'deal.daysInStage': (d) => String(d.daysInStage),
      'deal.agingDays': (d) => String(d.agingDays),
      'deal.aging': (d) => (d.aging ? AGING_WORDS.aging : AGING_WORDS.withinGuide),
    },
  ),
  moves: table<WeeklyPipeline['moves'][number], WeeklyTokensOf<'moves'>>(
    (c) => sectionsOf(c).pipeline.moves,
    {
      'move.deal': (m) => m.name,
      'move.company': (m) => m.companyName,
      'move.sponsor': (m) => m.sponsorName,
      'move.from': (m) => m.fromStage ?? '',
      'move.to': (m) => m.toStage,
      'move.date': (m) => dateWords(m.movedOn),
      // A close has no pass reason; a pass whose reason the record no longer holds says so.
      'move.passReason': (m) => (m.toStage === PASSED ? m.passReason : ''),
    },
  ),
  schedule: table<ScheduleRow, WeeklyTokensOf<'schedule'>>(
    (c) =>
      sectionsOf(c).schedule.flatMap((v) =>
        v.lines.map((line) => ({ vehicleName: v.vehicleName, line })),
      ),
    {
      'schedule.vehicle': (r) => r.vehicleName,
      'schedule.ref': (r) => r.line.investmentNumber,
      'schedule.company': (r) => r.line.companyName,
      'schedule.invested': (r) => r.line.invested,
      'schedule.distributions': (r) => r.line.distributions,
      'schedule.nav': (r) => r.line.nav,
      'schedule.grossMoic': (r) => r.line.grossMoic,
      'schedule.grossIrr': (r, c) => irrOf(r.line, c),
    },
    (r) => r.line.investmentNumber,
  ),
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
          if (typeof value !== 'object' || value === null)
            return cellOf(value, WEEKLY_TOKENS[token].kind, column.style, words);
          // Words in place of a figure are set as the placeholder is: text, in the body style.
          // No words leave the cell empty.
          return value.said === '' ? EMPTY : { t: 'text', v: value.said, style: 'text' };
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

/** A renderer with its settings from config. The as-of date and the issue time name the file. */
export function weeklyFileRenderer(settings: RenderSettings): WeeklyFileRenderer {
  return (content, template, lock) => {
    const cells = bindWeeklyTemplate(template, content, lock, settings);
    const fileName = fileNameOf(content, template, lock);
    let bytes: Uint8Array;
    if (template.format === 'pdf') {
      // The binder refuses what a PDF cannot hold by its place and its position; the day of
      // the issue is the only date the document's information carries.
      const { day } = issueTimeOf(lock);
      bytes = writePdf(bindPdf(template, cells, day, weeklyRowRefs(template, content)));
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
      fileName,
      mediaType: template.format === 'pdf' ? PDF_MEDIA_TYPE : XLSX_MEDIA_TYPE,
      bytes,
    };
  };
}

import { isCalendarDate, latestQuarterEndOnOrBefore, previousQuarterEnd } from '@pb/calc';
import {
  API_PREFIX,
  REPORT_PACKAGE_STATES,
  isPackageRun,
  reportPackageBasis,
  reportPackageCommandBody,
  reportPackageCreateBody,
  reportPackageLabel,
  ROUTES,
  uuid,
} from '@pb/contracts';
import type {
  QaFindingRow,
  ReportFileRefusal,
  ReportPackageCommandBody,
  ReportPackageContent,
  ReportPackageCreateBody,
  ReportPackageDetail,
  ReportPackageFile,
  ReportPackageLine,
  ReportPackageLogEntry,
  ReportPackagePlannedFile,
  ReportPackageRow,
  ReportPackageRun,
  ReportPackageSendBack,
  ReportPackageSinceInception,
  ReportPackageState,
  ReportPackageTotal,
} from '@pb/contracts';
import {
  BASIS_WORDS,
  contentVehicles,
  isRealization,
  LABEL_WORDS,
  MARK_DATE_PLACEHOLDER,
  REALIZATION_WORDS,
  REVIEW_COPY_WORDS,
  STALE_FOOTNOTE,
} from '@pb/report-engine';
import type { QaRule } from '@pb/report-engine';
import {
  OVERRIDE_PACKAGE_STATES,
  overrideElementOf,
  overrideSinceGenerationRefusal,
  packageCommandRecord,
  reportingPackageMachine,
  reportOverrideMachine,
} from '@pb/workflows';
import type {
  OverrideHeldStep,
  ReportingPackageCommand,
  ReportOverrideCommand,
} from '@pb/workflows';
import definitions from '../../../../../../config/definitions.json';
import type { Step, StepStatus } from '../../../components/StepStrip.js';
import {
  formatDate,
  formatDateTime,
  formatMoic,
  formatMoneyM,
  formatPct,
  formatQuarter,
  formatUsdExact,
  labelOf,
  MISSING,
  plural,
} from '../../../lib/format.js';
import { WHO_READS_EVERY_CLIENT } from '../../../lib/roles.js';
import { commandOptions, humanizeState } from '../../../lib/states.js';
import type { CommandOption } from '../../../lib/states.js';

/*
 * Pure helpers of the Reporting, Packages pages (docs/04 M14, docs/18 section 5, docs/08 section
 * 7, decision 0024): the words for a check, for what it is about and for a footnote, the release
 * gate as steps, the commands a person may be offered and the quarters a package may be started
 * for. No component and no request here. The page does no arithmetic: every figure it shows is
 * one the package stores, and these helpers only say it in words. No identifier reaches the
 * page: a rule is called by its name, a client line by its position, never by a code or an id.
 */

/** The seven states in the order of docs/18 section 5. */
export const PACKAGE_STATES: readonly ReportPackageState[] = REPORT_PACKAGE_STATES;

export function isPackageState(value: string): value is ReportPackageState {
  return (PACKAGE_STATES as readonly string[]).includes(value);
}

/* ---- The quarters a package may be started for ---- */

/** How many of the latest quarter ends the start form offers (config/definitions.json reporting). */
export const PACKAGE_QUARTER_CHOICES: number = definitions.reporting.packageQuarterChoices;

/**
 * The latest quarter ends on or before a date, newest first: the quarters a package may be
 * started for when the record is read as of that date. A quarter that has not ended is never
 * offered, and a date that cannot be read offers none. The dates are @pb/calc's, never the
 * browser's clock.
 */
export function quarterChoices(asOf: string, count: number = PACKAGE_QUARTER_CHOICES): string[] {
  if (!isCalendarDate(asOf)) return [];
  const out: string[] = [];
  let quarter = latestQuarterEndOnOrBefore(asOf);
  for (let i = 0; i < count; i += 1) {
    out.push(quarter);
    quarter = previousQuarterEnd(quarter);
  }
  return out;
}

/* ---- Position names ---- */

/** The company of each position the reader can list, by position number. */
export type PositionNames = ReadonlyMap<string, string>;

const NO_NAMES: PositionNames = new Map();

/** The names from the reader's own positions list; a position the reader cannot list has none. */
export function positionNames(
  items: readonly { investmentNumber: string; companyName: string }[],
): PositionNames {
  return new Map(items.map((p) => [p.investmentNumber, p.companyName]));
}

/**
 * The names a package's page shows. Content of version 2 names its own lines (decision 0031,
 * D5): the company each was generated with, which is what a file prints, whatever the record
 * says today. The reader's own list names anything else, and everything for content stored
 * before names, or for a Draft.
 */
export function packagePositionNames(
  content: Pick<ReportPackageContent, 'names' | 'totals'> | null,
  listed: PositionNames,
): PositionNames {
  const lines = content?.names?.lines;
  if (lines === undefined) return listed;
  // Each vehicle of the totals by the name its lines carry, so a finding about it reads by name.
  const vehicles = (content?.totals?.vehicles ?? []).flatMap((v): [string, string][] => {
    const named = v.refs.map((ref) => lines[ref]?.vehicle).find((n) => n !== undefined);
    return named === undefined ? [] : [[vehicleKey(v.vehicleRef), named]];
  });
  return new Map([
    ...listed,
    ...Object.entries(lines).map(([ref, name]): [string, string] => [ref, name.company]),
    ...vehicles,
  ]);
}

/** A position by its number, with the company when the reader can list it: "INV-0007 Tidewater Analytics". */
export function positionWords(ref: string, names: PositionNames = NO_NAMES): string {
  const name = names.get(ref);
  return name === undefined ? ref : `${ref} ${name}`;
}

/* ---- Checks ---- */

/** How a check's expected and found values are said: dollars to the cent, a date, a label, positions or a realization. */
export type ValueKind = 'money' | 'date' | 'label' | 'positions' | 'realization' | 'text';

export interface RuleWords {
  name: string;
  kind: ValueKind;
}

/** Every QA rule of the report engine by the name a reader knows it by (docs/08 section 7). */
export const RULE_WORDS: Readonly<Record<QaRule, RuleWords>> = {
  'QA-RDY-01': { name: 'End NAV on record', kind: 'money' },
  'QA-STALE-01': { name: 'Stale mark footnoted', kind: 'date' },
  'QA-ASOF-01': { name: 'Nothing dated after the as-of date', kind: 'date' },
  'QA-QTD-01': { name: 'Quarter starts from the prior locked mark', kind: 'money' },
  'QA-RF-01': { name: 'NAV roll-forward', kind: 'money' },
  'QA-SIGN-01': { name: 'Gain or loss sign', kind: 'money' },
  'QA-TIE-01': { name: 'Ties to the last released package', kind: 'money' },
  'QA-MOV-01': { name: 'Movers list', kind: 'positions' },
  'QA-LBL-01': { name: 'Preliminary or final, gross or net', kind: 'label' },
  'QA-CLI-01': { name: 'Client share of NAV', kind: 'money' },
  'QA-OVR-01': { name: 'Overrides shown in the files', kind: 'realization' },
  'QA-TOT-01': { name: 'Totals add up', kind: 'money' },
};

/** A rule the engine added after this page was written: named as a check, its values shown as sent. */
const UNKNOWN_RULE: RuleWords = { name: 'Another check', kind: 'text' };

/** The words of a finding's rule; a rule this page does not know is still never called by its code. */
export function ruleWords(rule: string): RuleWords {
  return (RULE_WORDS as Readonly<Record<string, RuleWords>>)[rule] ?? UNKNOWN_RULE;
}

/** The rule whose findings are about a total of the package ("total:column", "vehicle:ref:column"). */
const TOTALS_RULE: QaRule = 'QA-TOT-01';

/** The five money columns of a package, as the page names them (docs/08 17.1). */
export const TOTAL_COLUMN_WORDS = {
  beginNav: 'Begin NAV',
  contributions: 'Contributions',
  distributions: 'Distributions',
  gainLoss: 'Gain or loss',
  endNav: 'End NAV',
} as const;
export type TotalColumn = keyof typeof TOTAL_COLUMN_WORDS;
export const TOTAL_COLUMNS = Object.keys(TOTAL_COLUMN_WORDS) as TotalColumn[];
const isTotalColumn = (key: string): key is TotalColumn => Object.hasOwn(TOTAL_COLUMN_WORDS, key);

/** The totals a finding may be about that are not a column. */
const TOTAL_ENTITY_WORDS: Readonly<Record<string, string>> = {
  'total:vehicles': 'Vehicle totals',
  'total:clientShare': 'Client share total',
  'total:sinceInception': 'Since inception',
  'total:investedSinceInception': 'Invested since inception, total',
  'total:distributionsSinceInception': 'Distributions since inception, total',
  'total:totalValue': 'Total value since inception, total',
};

/** The key a vehicle's name is held under among a package's names: never a position number. */
const vehicleKey = (vehicleRef: string): string => `vehicle:${vehicleRef}`;

/**
 * What a finding of the totals is about, in words: a column's total, a vehicle's (by the name
 * the package's content gives the vehicle, never its reference), or another total.
 */
function totalEntityWords(entityRef: string, names: PositionNames): string {
  const fixed = TOTAL_ENTITY_WORDS[entityRef];
  if (fixed !== undefined) return fixed;
  const parts = entityRef.split(':');
  const column = parts[parts.length - 1] ?? '';
  const words = isTotalColumn(column) ? `${TOTAL_COLUMN_WORDS[column]} total` : 'A total';
  if (parts[0] === 'vehicle' && parts.length === 3)
    return `${names.get(vehicleKey(parts[1] ?? '')) ?? 'A vehicle'}, ${words.charAt(0).toLowerCase()}${words.slice(1)}`;
  return words;
}

/** The rule whose findings are about a client's share of a position ("client:position"). */
const CLIENT_LINE_RULE: QaRule = 'QA-CLI-01';

/** What a finding that is not about one position is about. */
const ENTITY_WORDS: Readonly<Record<string, string>> = {
  package: 'Whole package',
  status: 'Preliminary or final label',
  basis: 'Gross or net label',
};

/**
 * What a finding is about, in words: the whole package, one of its two labels, or a position. A
 * client line names its client by an id the reader has no use for; the page is one client's
 * package, so the line reads as its position alone.
 */
export function entityWords(rule: string, entityRef: string, names: PositionNames): string {
  const known = ENTITY_WORDS[entityRef];
  if (known !== undefined) return known;
  if (rule === TOTALS_RULE) return totalEntityWords(entityRef, names);
  const colon = rule === CLIENT_LINE_RULE ? entityRef.indexOf(':') : -1;
  return positionWords(colon < 0 ? entityRef : entityRef.slice(colon + 1), names);
}

/** "preliminary" as "Preliminary"; the missing placeholder for no label at all. */
function labelWord(value: string): string {
  return value === '' ? MISSING : value.charAt(0).toUpperCase() + value.slice(1);
}

/** The movers of a check, as the engine joins them (", " in a list, "|" in a commentary key). */
function positionsOf(value: string): string[] {
  return value
    .split(/[,|]/)
    .map((ref) => ref.trim())
    .filter((ref) => ref !== '');
}

/**
 * What a check expected or found, in the words of its kind: dollars to the cent (a tie-out is
 * read to the cent), a date, a label, or positions in the order the check gives them. Nothing is
 * the missing placeholder, never zero; a figure that cannot be read is the placeholder too.
 */
export function findingValue(
  rule: string,
  value: string | null,
  names: PositionNames = NO_NAMES,
): string {
  if (value === null) return MISSING;
  switch (ruleWords(rule).kind) {
    case 'money':
      return formatUsdExact(value);
    case 'date':
      return formatDate(value);
    case 'label':
      return labelWord(value);
    case 'positions': {
      const refs = positionsOf(value);
      return refs.length === 0 ? 'None' : refs.map((ref) => positionWords(ref, names)).join(', ');
    }
    case 'realization':
      return isRealization(value) ? REALIZATION_WORDS[value] : value;
    case 'text':
      return value;
  }
}

/** The latest run of a package in a few words: not run, all passed, how many failed, or overridden. */
export function checksSummary(qa: ReportPackageRow['qa']): string {
  if (qa.runNo === null) return 'Not run';
  if (qa.failed === 0) return `All ${qa.findings} passed`;
  // An override stands for the run only when it covers every failure of it.
  if (qa.overridden >= qa.failed) return `${qa.failed} failed, overridden`;
  return `${qa.failed} of ${qa.findings} failed`;
}

/** How a check came out: it failed, it failed and an approver overrode it, or it passed. */
export type FindingResult = 'failed' | 'overridden' | 'passed';

export const RESULT_WORDS: Readonly<Record<FindingResult, string>> = {
  failed: 'Failed',
  overridden: 'Overridden',
  passed: 'Passed',
};

export function findingResult(finding: Pick<QaFindingRow, 'passed' | 'override'>): FindingResult {
  if (finding.passed) return 'passed';
  return finding.override === null ? 'failed' : 'overridden';
}

/**
 * The checks of a run that did not pass (an overridden check still did not) and those that did,
 * each in the order the run answered them. The page shows the first and keeps the second behind
 * a toggle.
 */
export function splitFindings(findings: readonly QaFindingRow[]): {
  notPassed: QaFindingRow[];
  passed: QaFindingRow[];
} {
  return {
    notPassed: findings.filter((f) => !f.passed),
    passed: findings.filter((f) => f.passed),
  };
}

/** One override of a run: why, by whom, when, and how many failed checks it covers. */
export interface OverrideWords {
  reason: string;
  /** The approver's name. */
  approver: string;
  at: string;
  checks: number;
}

/**
 * The overrides of a run, each once. An approver overrides every failed check of a run with one
 * reason, so there is one as a rule; two are kept apart if the person, the time or the reason
 * ever differs.
 */
export function overridesOf(findings: readonly QaFindingRow[]): OverrideWords[] {
  const byKey = new Map<string, OverrideWords>();
  for (const { override } of findings) {
    if (override === null) continue;
    const key = JSON.stringify([override.approver.id, override.at, override.reason]);
    const seen = byKey.get(key);
    if (seen === undefined)
      byKey.set(key, {
        reason: override.reason,
        approver: override.approver.name,
        at: override.at,
        checks: 1,
      });
    else seen.checks += 1;
  }
  return [...byKey.values()];
}

/* ---- Positions ---- */

/** A figure of a position's line as its cell shows it; `why` says why it is the placeholder. */
export interface FigureCell {
  text: string;
  why?: string;
}

/** The begin NAV of a position entered in the quarter: it starts from nothing, which is not zero NAV on record. */
export const NEW_THIS_QUARTER = 'New this quarter';
export const NO_START_MARK = 'Not calculable: no locked mark at the start of the quarter';
export const NO_END_MARK = 'Not calculable: no locked mark on or before the end of the quarter';
const NO_MARK_QUARTER = 'The quarter of the mark is not recorded';

const money = (value: string): FigureCell => ({ text: formatMoneyM(value) });
const missing = (why: string): FigureCell => ({ text: MISSING, why });

/**
 * The begin NAV of a line as the package stores it. A position entered in the quarter reads as
 * new; a held one with no Locked mark at the start of the quarter has no begin NAV, and the cell
 * says so instead of showing zero or another quarter's figure.
 */
export function beginNavCell(line: ReportPackageLine): FigureCell {
  const stored = line.beginNav;
  if (line.enteredInPeriod && (stored === null || !/[1-9]/.test(stored)))
    return { text: NEW_THIS_QUARTER };
  return stored === null ? missing(NO_START_MARK) : money(stored);
}

/** The end NAV of a line; with no mark to report on or before the quarter end there is none. */
export function endNavCell(line: ReportPackageLine): FigureCell {
  return line.endNav === null ? missing(NO_END_MARK) : money(line.endNav);
}

/** The gain or loss of a line, or which of its two ends is missing when there is none. */
export function gainLossCell(line: ReportPackageLine): FigureCell {
  if (line.gainLoss !== null) return money(line.gainLoss);
  return missing(line.endNav === null ? NO_END_MARK : NO_START_MARK);
}

/* ---- Totals and since inception (docs/08 section 17) ---- */

export const NOT_CALCULABLE_THIS_QUARTER = 'Not calculable this quarter: no end NAV';
const NOTHING_INVESTED = 'Not calculable: nothing invested';
const NO_RATE = 'Not calculable: the cash flows give no rate';
const NOT_MEANINGFUL = 'Not meaningful: held under a year, or the cash flows give more than one rate';

/**
 * A total as the content stores it: the figure, or the placeholder naming the positions that
 * lack the figure. The page adds nothing up: every total is the one generation recorded.
 */
export function totalCell(total: ReportPackageTotal): FigureCell {
  if (total.value !== null) return money(total.value);
  return missing(`Not calculable: no figure for ${total.missing.join(', ')}`);
}

/** One row of the Totals card: a vehicle, or every position, with its five totals. */
export interface TotalsRow {
  key: string;
  label: string;
  cells: Record<TotalColumn, FigureCell>;
}

/**
 * The rows of the Totals card: each vehicle, by the name its lines carry, then every position.
 * None for a content generated before totals.
 */
export function totalsRows(
  content: Pick<ReportPackageContent, 'totals' | 'names'> | null,
): TotalsRow[] {
  const totals = content?.totals;
  if (totals === undefined) return [];
  const cells = (of: Record<TotalColumn, ReportPackageTotal>): Record<TotalColumn, FigureCell> => ({
    beginNav: totalCell(of.beginNav),
    contributions: totalCell(of.contributions),
    distributions: totalCell(of.distributions),
    gainLoss: totalCell(of.gainLoss),
    endNav: totalCell(of.endNav),
  });
  const lines = content?.names?.lines ?? {};
  return [
    ...totals.vehicles.map((v, i) => ({
      key: v.vehicleRef,
      label:
        v.refs.map((ref) => lines[ref]?.vehicle).find((n) => n !== undefined) ??
        `Vehicle ${String(i + 1)}`,
      cells: cells(v.totals),
    })),
    { key: 'all', label: 'All positions', cells: cells(totals.overall) },
  ];
}

/** What a line or the package has made since inception, as its cells show it. */
export interface SinceInceptionCells {
  invested: FigureCell;
  distributions: FigureCell;
  totalValue: FigureCell;
  moic: FigureCell;
  irr: FigureCell;
}

type SinceFigures = Omit<ReportPackageSinceInception['total'], 'missing'>;

/**
 * Since inception in words (docs/08 17.4, 17.5, docs/06): with no end NAV, total value, MOIC and
 * IRR are not calculable this quarter; with nothing invested there is no multiple; a rate over a
 * hold under a year, or one of several, is shown as not meaningful, never as a number.
 */
export function sinceInceptionCells(figures: SinceFigures): SinceInceptionCells {
  const noEnd = figures.moicReason === 'no_end_nav' || figures.irrFlag === 'no_valuation';
  const irr: FigureCell =
    figures.irrFlag === 'short_period' || figures.irrFlag === 'multiple_irr'
      ? { text: 'NM', why: NOT_MEANINGFUL }
      : figures.grossIrr !== null
        ? { text: formatPct(figures.grossIrr) }
        : missing(noEnd ? NOT_CALCULABLE_THIS_QUARTER : NO_RATE);
  return {
    invested: money(figures.invested),
    distributions: money(figures.distributions),
    totalValue:
      figures.totalValue === null
        ? missing(NOT_CALCULABLE_THIS_QUARTER)
        : money(figures.totalValue),
    moic:
      figures.grossMoic !== null
        ? { text: formatMoic(figures.grossMoic) }
        : missing(figures.moicReason === 'nothing_invested' ? NOTHING_INVESTED : NOT_CALCULABLE_THIS_QUARTER),
    irr,
  };
}

/** Each line's since-inception cells by position number; none for a content generated before them. */
export function sinceInceptionByLine(
  content: Pick<ReportPackageContent, 'sinceInception'> | null,
): ReadonlyMap<string, SinceInceptionCells> {
  return new Map(
    (content?.sinceInception?.lines ?? []).map(({ ref, ...figures }) => [
      ref,
      sinceInceptionCells(figures),
    ]),
  );
}

/**
 * Which mark the end NAV of a line stands on: the quarter's own, or an earlier one rolled
 * forward for the cash flows since (the line then carries the footnote). The package stores
 * both the quarter a mark reports for and the day it is dated, so nothing is judged here. A
 * sponsor that closes its books a few days off the quarter end gives the quarter's mark all the
 * same, and the cell says which day it is dated; a mark that was rolled forward is named by its
 * own date, the day the flows since are counted from.
 */
export function markCell(line: ReportPackageLine, periodEnd: string): FigureCell {
  if (line.endNav === null) return missing(NO_END_MARK);
  if (line.endNavPeriodEnd === null) return missing(NO_MARK_QUARTER);
  // No mark stands behind the zero of a position exited in the quarter: its date is the quarter's.
  const dated = line.endNavMarkDate ?? line.endNavPeriodEnd;
  if (line.endNavPeriodEnd < periodEnd) return { text: `Rolled forward from ${formatDate(dated)}` };
  return { text: dated === periodEnd ? 'Quarter end' : `Quarter mark dated ${formatDate(dated)}` };
}

/**
 * Whose reading of the record a package's figures are: the person who ran its latest generation
 * (the snapshot is built from what that person read, every position of the client, decision 0031
 * S11), or the preparer while nothing has been generated.
 */
export function generatedBy(detail: Pick<ReportPackageDetail, 'preparedBy' | 'changeLog'>): string {
  const latest = detail.changeLog
    .filter(isPackageRun)
    .reduce<ReportPackageRun | null>(
      (best, run) => (best === null || run.runNo > best.runNo ? run : best),
      null,
    );
  return (latest?.by ?? detail.preparedBy).name;
}

/** Order by text, code unit by code unit: the order the positions of a package are stored in. */
const byText = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/**
 * The client lines in the order of the positions table (by position number), so the two read
 * side by side; the package stores them vehicle by vehicle. Lines of one position keep the
 * order they were stored in.
 */
export function clientShareRows(
  clientLines: NonNullable<ReportPackageDetail['content']>['clientLines'],
): NonNullable<ReportPackageDetail['content']>['clientLines'] {
  return clientLines
    .map((line, index) => ({ line, index }))
    .sort((a, b) => byText(a.line.ref, b.line.ref) || a.index - b.index)
    .map(({ line }) => line);
}

/* ---- Tie-out explanations and the change log ---- */

/** The recorded explanations, one per position, by position number. */
export function explanationRows(
  explanations: Readonly<Record<string, string>>,
): { ref: string; text: string }[] {
  return Object.entries(explanations)
    .map(([ref, text]) => ({ ref, text }))
    .sort((a, b) => byText(a.ref, b.ref));
}

export interface ChangeLogRow {
  runNo: number;
  at: string;
  /** The name of the person who ran the generation. */
  by: string;
  positions: number;
  checks: number;
  failed: number;
}

/** One send back of a package as its release gate lists it. */
export interface SendBackRow {
  at: string;
  by: string;
  /** The step it was sent back from, in words. */
  from: string;
  reason: string;
}

/**
 * Every send back of a package (decision 0031, D18), newest first: the time in words, the person
 * by name, the step it was sent back from in words, and the reason as it was given.
 */
export function sendBackRows(sendBacks: readonly ReportPackageSendBack[]): SendBackRow[] {
  return [...sendBacks].reverse().map((back) => ({
    at: formatDateTime(back.at),
    by: back.by.name,
    from: humanizeState(back.from),
    reason: back.reason,
  }));
}

/** Said once an approval was sent back: its files stay, and are no longer served (D18). */
const SENT_BACK_FILES =
  'The files of an approval that was sent back are kept as records and can no longer be downloaded.';

/**
 * What the release gate says above a package's send backs (D18), true in every state: that it is
 * back in Draft while it is, else that it was generated again since; and what became of kept files
 * only when an approval was sent back, for a package keeps no file before one.
 */
export function sendBackNote(
  state: ReportPackageState,
  sendBacks: readonly Pick<ReportPackageSendBack, 'from'>[],
): string {
  // Only a send back returns a generated package to Draft, so a Draft that has one is there by it.
  const where =
    state === 'Draft'
      ? 'Sent back to Draft.'
      : 'Sent back to Draft earlier, and generated again since.';
  return sendBacks.some((back) => back.from === 'Approved') ? `${where} ${SENT_BACK_FILES}` : where;
}

/** The generation runs of a package's change log, newest first, with the time in words and the person by name. */
export function changeLogRows(log: readonly ReportPackageLogEntry[]): ChangeLogRow[] {
  return log
    .filter(isPackageRun)
    .sort((a, b) => b.runNo - a.runNo)
    .map((run) => ({
      runNo: run.runNo,
      at: formatDateTime(run.at),
      by: run.by.name,
      positions: run.lines,
      checks: run.findings,
      failed: run.failed,
    }));
}

/* ---- Overrides (decision 0031, S24) ---- */

/** The kind of element a realization box is: its element names a position, "realization:INV-0001". */
const REALIZATION = 'realization';

export const realizationElement = (ref: string): string => `${REALIZATION}:${ref}`;

/** The values a realization box takes, with their words, in the order the override dialog offers them. */
export const REALIZATION_CHOICES: readonly { value: string; text: string }[] = Object.entries(
  REALIZATION_WORDS,
).map(([value, text]) => ({ value, text }));

/** A value of an element in words: a realization as its box prints it. */
function overrideValueWords(elementId: string, value: string): string {
  return overrideElementOf(elementId)?.kind === REALIZATION && isRealization(value)
    ? REALIZATION_WORDS[value]
    : value;
}

/** Whether a package in a state takes overrides: Draft or QA failed (docs/18 section 19). */
export function takesOverrides(state: ReportPackageState): boolean {
  return OVERRIDE_PACKAGE_STATES.includes(state);
}

/**
 * Whether the reader may set or withdraw the package's overrides: a role the override table
 * names (investor relations), acting for a client they are entitled to (SEC-5.2).
 */
export function mayOverride(
  me: { roles: readonly string[]; clientIds: readonly string[] } | undefined,
  clientId: string,
): boolean {
  return (
    me?.clientIds.includes(clientId) === true &&
    commandOptions(reportOverrideMachine, 'NotSet', me.roles).some((o) => o.allowed)
  );
}

/** The words of the two override commands: the buttons and the titles of their dialogs. */
export const OVERRIDE_COMMAND_WORDS: Readonly<Record<ReportOverrideCommand, string>> = {
  set: 'Override',
  withdraw: 'Withdraw',
};

/** What the card says of the boxes while they can be changed (S24 decisions 3 and 5). */
export const OVERRIDES_NOTE =
  'The realization box each position shows in the summary deck, as the latest generation wrote it: the outlook on record then, or the override in force. Investor relations of this client override a box with a reason, which shows here and never in a file.';
export const OVERRIDES_NEXT = 'A change shows in the files from the next generation.';
/** Said only while a change waits for the next generation, which is when it holds. */
export const OVERRIDES_WAITING =
  'Until the package is generated again, its failed checks cannot be overridden and it cannot be submitted.';
/** Before the first generation there are no boxes yet. */
export const OVERRIDES_FIRST =
  "The summary deck shows each position's realization outlook in a box. The boxes are those of the positions the generation finds, each with the outlook on record then. A box can be overridden once the package is generated.";
/** When an override can be set, said where none is in force and none can be set now. */
export const OVERRIDES_WHEN = 'Overrides are set while a package is in Draft or QA failed.';
/** A package past QA with boxes and no override: where each box's outlook came from. */
export const OVERRIDES_NONE = `Each box in the summary deck shows the outlook on record when the package was generated. ${OVERRIDES_WHEN}`;
/**
 * Once the package has left QA its overrides are read only. An override can be in force and in no
 * file, when the checks it failed were overridden, so the card says what is in force, and the
 * column beside it what each box printed.
 */
export const OVERRIDES_IN_FORCE =
  'The overrides in force on this package, with their reasons. In the files shows each box as the latest generation wrote it. No file shows a reason.';
/** Content generated before the boxes: the next generation writes them. */
export const OVERRIDES_BEFORE_BOXES =
  'This package was generated before the files showed a realization box. The next generation writes one for each position.';

const BOX_SOURCE_WORDS: Readonly<Record<'record' | 'override', string>> = {
  record: 'outlook on record',
  override: 'override',
};
const NO_OUTLOOK = 'No outlook on record when the package was generated';
const NOT_GENERATED_WITH = 'Not among the positions of the latest generation';

/** One position's box on the Overrides card. */
export interface OverrideRow {
  ref: string;
  elementId: string;
  /** The box as the latest generation wrote it: its words, or the placeholder and why. */
  box: FigureCell;
  /** Where the box came from, in words; null for a box with nothing in it. */
  from: string | null;
  /** The override in force: its value in words, who set it and when, and why. */
  live: { value: string; by: string; reason: string } | null;
  /** Set or withdrawn since the latest generation: the files show it from the next one. */
  next: boolean;
  /**
   * Whether the box the latest generation wrote shows the override in force: not for one set
   * since, one on a position the generation dropped or one whose value its line does not show.
   */
  shown: boolean;
}

/**
 * The boxes whose override was set or withdrawn since the latest generation, read from the change
 * log as the package's rules read it (packageCommandRecord), in the order the rules name them.
 */
function overridesSinceGeneration(detail: Pick<ReportPackageDetail, 'changeLog'>): string[] {
  return packageCommandRecord({
    preparedBy: '',
    submittedBy: null,
    changeLog: detail.changeLog.map((entry) =>
      isPackageRun(entry) ? { by: entry.by.id } : { by: entry.by.id, elementId: entry.elementId },
    ),
  }).overriddenSinceGeneration;
}

/**
 * Whether the package's rules refuse the override of failed checks and the submission until it is
 * generated again: an override was set or withdrawn since the latest generation, the same
 * condition the machine reads, which also holds for a withdrawal on a position the generation
 * dropped (no box shows it).
 */
export function overridesWaiting(detail: Pick<ReportPackageDetail, 'changeLog'>): boolean {
  return overridesSinceGeneration(detail).length > 0;
}

/** A step of the gate the page does not offer, with the sentence that says why and who does what next. */
export interface HeldStep {
  command: OverrideHeldStep;
  words: string;
}

const HELD_STEPS: readonly ReportingPackageCommand[] = [
  'overrideQa',
  'submit',
] satisfies readonly OverrideHeldStep[];

/**
 * The step the package holds back from this person, or null (docs/18 sections 5 and 19). While
 * an override was set or withdrawn after the latest generation, the override of failed checks
 * and the submission are refused. The page holds the overrides and the generation runs, so it
 * does not offer the step to whoever could take it otherwise: the command is disabled and the
 * page says the sentence the refusal is worded with (overrideSinceGenerationRefusal), each box by
 * its position as the page names it. Anyone whose role does not allow the step reads the role it
 * needs, as for every other command.
 */
export function heldStep(
  detail: Pick<ReportPackageDetail, 'state' | 'changeLog'>,
  roles: readonly string[],
  names: PositionNames,
): HeldStep | null {
  const step = personCommands(detail.state, roles).find(
    (option) => option.allowed && HELD_STEPS.includes(option.command),
  )?.command;
  if (step !== 'overrideQa' && step !== 'submit') return null;
  const since = overridesSinceGeneration(detail);
  if (since.length === 0) return null;
  return {
    command: step,
    words: overrideSinceGenerationRefusal(since, step, (ref) => names.get(ref)),
  };
}

/**
 * The boxes of a package: each position of its latest content with the box that generation
 * wrote and the override in force, then any override in force on a position the generation
 * dropped (it stays until withdrawn). What changed since the latest generation is read from the
 * change log as the package's rules read it (packageCommandRecord).
 */
export function overrideRows(
  detail: Pick<ReportPackageDetail, 'content' | 'overrides' | 'changeLog'>,
): OverrideRow[] {
  const lines = detail.content?.lines ?? [];
  const since = new Set(overridesSinceGeneration(detail));
  const live = new Map(
    detail.overrides.filter((o) => o.withdrawn === null).map((o) => [o.elementId, o]),
  );
  // The value each box printed from an override at the latest generation.
  const printed = new Map(
    lines.flatMap((line) =>
      line.realization?.source === 'override'
        ? [[realizationElement(line.ref), line.realization.value] as const]
        : [],
    ),
  );
  const row = (ref: string, box: FigureCell, from: string | null): OverrideRow => {
    const elementId = realizationElement(ref);
    const on = live.get(elementId);
    return {
      ref,
      elementId,
      box,
      from,
      live:
        on === undefined
          ? null
          : {
              value: overrideValueWords(elementId, on.value),
              by: `${on.setBy.name}, ${formatDateTime(on.setAt)}`,
              reason: on.reason,
            },
      next: since.has(elementId),
      shown: on !== undefined && printed.get(elementId) === on.value,
    };
  };
  const held = new Set(lines.map((line) => realizationElement(line.ref)));
  return [
    ...lines.map((line) => {
      const shown = line.realization;
      if (shown === undefined || shown === null) return row(line.ref, missing(NO_OUTLOOK), null);
      return row(
        line.ref,
        { text: REALIZATION_WORDS[shown.value] },
        BOX_SOURCE_WORDS[shown.source],
      );
    }),
    ...[...live.keys()]
      .filter((elementId) => !held.has(elementId))
      .flatMap((elementId) => {
        const ref = overrideElementOf(elementId)?.ref;
        return ref === undefined ? [] : [row(ref, missing(NOT_GENERATED_WITH), null)];
      }),
  ];
}

/** What an override dialog says before its reason is given: the box now, and what the change does. */
export function overrideDialogSubject(
  row: OverrideRow,
  command: ReportOverrideCommand,
  names: PositionNames,
): string {
  const position = positionWords(row.ref, names);
  if (command === 'withdraw')
    return `${position}: the override to ${row.live?.value ?? 'a value'} is withdrawn, and the box shows the outlook on record from the next generation. The reason is kept on the package with your name, and no file shows it.`;
  const now =
    row.box.why === undefined
      ? `the box shows ${row.box.text}, the ${row.from ?? 'value'} when the package was generated.`
      : `the box is empty (${lowerFirst(row.box.why)}).`;
  return `${position}: ${now} The value you choose shows in the files from the next generation. The reason is kept on the package with your name, and no file shows it.`;
}

const lowerFirst = (text: string): string => text.charAt(0).toLowerCase() + text.slice(1);

/** The result of an override in one line, for the page's status line. */
export function overrideResultWords(
  ref: string,
  move: { command: 'set'; value: string } | { command: 'withdraw' },
  names: PositionNames,
): string {
  const position = positionWords(ref, names);
  return move.command === 'set'
    ? `${position}: the realization box shows ${overrideValueWords(realizationElement(ref), move.value)} from the next generation`
    : `${position}: the override is withdrawn, and the realization box shows the outlook on record from the next generation`;
}

/** One override set or withdrawn, as the change log lists it. */
export interface OverrideLogRow {
  at: string;
  by: string;
  /** The position the override is on, by number. */
  ref: string;
  /** What changed, in words: "Set to Full", "Withdrew Full". */
  change: string;
  /** The reason given for that change. */
  reason: string;
}

/**
 * Every override set or withdrawn, newest first, each with the reason given for it. The log
 * names no reason: a setting's is its override's, and a withdrawal's its withdrawal's, matched in
 * the order they happened (one element has one override in force at a time).
 */
export function overrideLogRows(
  detail: Pick<ReportPackageDetail, 'changeLog' | 'overrides'>,
): OverrideLogRow[] {
  const counted = new Map<string, number>();
  const nth = (key: string): number => {
    const n = counted.get(key) ?? 0;
    counted.set(key, n + 1);
    return n;
  };
  return detail.changeLog
    .flatMap((entry) => (isPackageRun(entry) ? [] : [entry]))
    .map((entry) => {
      const ofElement = detail.overrides.filter((o) => o.elementId === entry.elementId);
      const n = nth(`${entry.override} ${entry.elementId}`);
      const reason =
        entry.override === 'set'
          ? ofElement[n]?.reason
          : ofElement.flatMap((o) => (o.withdrawn === null ? [] : [o.withdrawn]))[n]?.reason;
      const words = overrideValueWords(entry.elementId, entry.value);
      return {
        at: formatDateTime(entry.at),
        by: entry.by.name,
        ref: overrideElementOf(entry.elementId)?.ref ?? '',
        change: entry.override === 'set' ? `Set to ${words}` : `Withdrew ${words}`,
        reason: reason ?? '',
      };
    })
    .reverse();
}

/* ---- Footnotes ---- */

/** Each footnote the report engine writes, as the sentence the page shows for a position's line. */
export const FOOTNOTE_WORDS: Readonly<
  Record<string, (line: Pick<ReportPackageLine, 'endNavMarkDate'> | undefined) => string>
> = {
  // The day the mark is dated: the flows since that day are what it was rolled forward for.
  [STALE_FOOTNOTE]: (line) => {
    const dated = line?.endNavMarkDate ?? null;
    return dated === null
      ? 'Carried at an earlier mark, rolled forward for cash flows since.'
      : `Carried at the mark of ${formatDate(dated)}, rolled forward for cash flows since.`;
  },
};

/**
 * A footnote of a position, from its code and the position's line. A code this page does not
 * know is said in the words of the code itself, never shown as the code.
 */
export function footnoteWords(
  code: string,
  line: Pick<ReportPackageLine, 'endNavMarkDate'> | undefined,
): string {
  const words = FOOTNOTE_WORDS[code];
  return words === undefined ? labelOf(code) : words(line);
}

/**
 * The sentence of a footnote as the page shows it. Content of version 2 carries the sentence
 * of each note it cites (decision 0031, D7), and the page shows that one, with the date of the
 * line's mark where the sentence takes it; a date the line does not hold is the placeholder.
 * The page's own words stand only for content stored before notes (version 1), and for a code
 * the content carries no sentence for.
 */
export function footnoteSentence(
  content: {
    lines: readonly Pick<ReportPackageLine, 'ref' | 'endNavMarkDate'>[];
    notes?: ReportPackageContent['notes'];
  },
  note: { ref: string; code: string },
): string {
  const line = content.lines.find((l) => l.ref === note.ref);
  const sentence = content.notes?.find((n) => n.code === note.code)?.text;
  if (sentence === undefined) return footnoteWords(note.code, line);
  const dated = line?.endNavMarkDate ?? null;
  return sentence.replaceAll(MARK_DATE_PLACEHOLDER, dated === null ? MISSING : formatDate(dated));
}

/* ---- The release gate ---- */

/** The six steps of the gate; a failed and a passed QA are one step with two outcomes. */
const GATE_STEPS = ['Draft', 'Generated', 'QA', 'InReview', 'Approved', 'Released'] as const;
type GateStep = (typeof GATE_STEPS)[number];

const STEP_OF: Readonly<Record<ReportPackageState, GateStep>> = {
  Draft: 'Draft',
  Generated: 'Generated',
  QAFailed: 'QA',
  QAPassed: 'QA',
  InReview: 'InReview',
  Approved: 'Approved',
  Released: 'Released',
};

/** The QA step by its outcome: nothing yet, failed, passed, or passed because an approver overrode the failures. */
function qaStepWords(pkg: Pick<ReportPackageRow, 'state' | 'qa'>): string {
  if (pkg.state === 'Draft' || pkg.state === 'Generated') return 'QA';
  if (pkg.state === 'QAFailed') return 'QA failed';
  return pkg.qa.overridden > 0 ? 'QA passed by override' : 'QA passed';
}

/**
 * The release gate as the six steps of the strip. Every step before the one the package stands
 * on is done and the rest are still to come; Released is the last step and stays the current one.
 */
export function gateSteps(pkg: Pick<ReportPackageRow, 'state' | 'qa'>): Step[] {
  const at = GATE_STEPS.indexOf(STEP_OF[pkg.state]);
  return GATE_STEPS.map((step, i) => {
    const status: StepStatus = i < at ? 'done' : i === at ? 'current' : 'upcoming';
    return { key: step, label: step === 'QA' ? qaStepWords(pkg) : humanizeState(step), status };
  });
}

/* ---- The files of a package (decision 0031, D10 and D13) ---- */

/** What a reader calls each format a kept file can have. */
export const FILE_FORMAT_WORDS: Readonly<Record<ReportPackageFile['format'], string>> = {
  xlsx: 'Excel workbook',
  pdf: 'PDF',
  docx: 'Word document',
  pptx: 'PowerPoint deck',
};

/**
 * The vehicle a file of one vehicle is for, by the name the package's own content gives it: the
 * file names the vehicle by its place among the content's vehicles (contentVehicles of
 * @pb/report-engine, the rule the file was made by). Null for a file of the whole package. Where
 * the content names no vehicle at that place, the place stands in, never a guessed name.
 */
export function fileVehicleName(
  content: { lines: readonly { ref: string }[]; names?: ReportPackageContent['names'] } | null,
  vehicleRef: string | null,
): string | null {
  if (vehicleRef === null) return null;
  const names = content?.names;
  const vehicles =
    content === null || names === undefined ? [] : contentVehicles({ lines: content.lines, names });
  return vehicles.find((v) => v.ref === vehicleRef)?.name ?? `Vehicle ${vehicleRef}`;
}

/** What the release gate says above the files a package will become (S25 decision 8). */
export function plannedFilesLead(count: number): string {
  return `Once approved, this package becomes ${plural(count, 'file')}:`;
}

/**
 * One file a package will become, in plain words: its title, the vehicle a file of one vehicle
 * is for, and what kind of file it is ("Quarterly report for Beach CV Fund II, a Word document").
 */
export function plannedFileWords(
  file: Pick<ReportPackagePlannedFile, 'title' | 'format'>,
  vehicle: string | null,
): string {
  const kind = FILE_FORMAT_WORDS[file.format];
  const article = /^[aeiou]/i.test(kind) ? 'an' : 'a';
  return `${file.title}${vehicle === null ? '' : ` for ${vehicle}`}, ${article} ${kind}`;
}

/** Why a package has no file and can have none as it stands, one sentence for each reason. */
export const FILE_REFUSAL_WORDS: Readonly<Record<ReportFileRefusal, string>> = {
  net_basis: 'Net figures are not worked out yet, so a net package has no file.',
  content_before_files:
    'This package was generated before files existed. Start a new version to get a file.',
  too_large: 'One of the files would be over the size limit, so none was made.',
  template_missing: 'No file template is on record for this package, so it has no file.',
};

/** Said under the files: the page cannot see whether the browser kept a download (decision 0031, D13). */
export const LOOK_INSIDE_NOTE =
  'Look inside shows the same file on this page, for when a download is blocked.';

/** What a review copy says of itself, on the Files card as in the file (decision 0031, D19). */
export { REVIEW_COPY_WORDS };

/** Said above the review copies of a package at QA passed and In review. */
export const REVIEW_COPIES_NOTE =
  'The files this package will have once approved, each as a review copy made now from its content. A review copy is not kept.';

/** When a package's files are made: said until the package is approved. */
export const FILE_MADE_AT_APPROVAL = 'The files are made when the package is approved.';

/**
 * What the Files card says of a package with no file: why it can have none, else when its file
 * is made. A package that is approved, may have a file and lists none says only that.
 */
export function noFileWords(pkg: Pick<ReportPackageDetail, 'fileRefusal' | 'contentHash'>): {
  title: string;
  detail?: string;
} {
  if (pkg.fileRefusal !== null)
    return { title: 'No file', detail: FILE_REFUSAL_WORDS[pkg.fileRefusal] };
  // The content hash is set by the approval, so before it the file is still to come.
  if (pkg.contentHash === null) return { title: 'No file yet', detail: FILE_MADE_AT_APPROVAL };
  return { title: 'No file' };
}

/** A file's size as it is on record: the whole number of bytes, grouped. */
export function fileSizeWords(bytes: number): string {
  return `${bytes.toLocaleString('en-US')} ${bytes === 1 ? 'byte' : 'bytes'}`;
}

/** The first and last eight characters of a hash, for a line that offers the whole value beside it. */
export function shortHash(hash: string): string {
  return hash.length <= 16 ? hash : `${hash.slice(0, 8)}\u2026${hash.slice(-8)}`;
}

/** "Download started: 2025-q2-gross-v1.xlsx": the page started it and cannot see whether the browser kept it. */
export function downloadStartedWords(fileName: string): string {
  return `Download started: ${fileName}`;
}

/**
 * What happens next from each state, and who does it (docs/18 section 5). Once the checks have
 * passed, the one way back is a send back to Draft with a reason (decision 0031, D18), and the
 * page says who may take it; nothing moves a released package. Whoever prepared a package does
 * not judge it: the two steps of an approver say whom that leaves out.
 */
export const NEXT_STEP_WORDS: Readonly<Record<ReportPackageState, string>> = {
  Draft:
    'Investor relations generates the package: the figures are read from the record and every check is run.',
  Generated: 'The checks have not answered yet. Reload the page to see their result.',
  QAFailed:
    'Investor relations regenerates the package once the record is fixed, or an approver who did not start or generate it overrides the failed checks with a reason.',
  QAPassed:
    'Investor relations submits the package for review. If it is found wrong first, investor relations or an approver sends it back to Draft with a reason.',
  InReview:
    'An approver who did not start, generate or submit the package approves it, or sends it back to Draft with a reason.',
  Approved:
    'Investor relations or operations releases the package to the client. Until then an approver who finds it wrong can send it back to Draft with a reason; a package sent back no longer offers its files.',
  Released:
    'Released packages are read only. Investor relations starts a new version, with a reason, to correct one.',
};

/** The role the system's own steps run as; never a person at the page. */
const SERVICE_ROLE = 'service';

/** The step back of the gate (decision 0031, D18): never the package's next step. */
const SEND_BACK: ReportingPackageCommand = 'sendBack';

/**
 * The commands a person may be offered from a state: the transition table's, without the steps
 * only the system takes (the outcome of the checks) and without the service account among the
 * roles a button names. The send back is offered only to whoever may take it: it is a step back,
 * never the step that is waiting, so it does not name the role it needs to anyone else.
 * Preconditions (a reason, the preparer approving) stay the API's to judge.
 */
export function personCommands(
  state: ReportPackageState,
  roles: readonly string[],
): CommandOption<ReportPackageState, ReportingPackageCommand>[] {
  return commandOptions(reportingPackageMachine, state, roles)
    .map((option) => {
      const people = option.roles.filter((role) => role !== SERVICE_ROLE);
      return { ...option, roles: people, allowed: people.some((role) => roles.includes(role)) };
    })
    .filter(
      (option) => option.roles.length > 0 && (option.allowed || option.command !== SEND_BACK),
    );
}

/** What the send back dialog says before its reason is given (D18): where the package goes, and what stays behind. */
export function sendBackSubject(state: ReportPackageState): string {
  const files =
    state === 'Approved'
      ? ' The files of this approval are kept as records and can no longer be downloaded.'
      : '';
  return `The package goes back to Draft, to be generated and checked again.${files} The reason is kept on the package with your name.`;
}

/* ---- Commands ---- */

/** The rule whose failure an explanation settles: a begin NAV against the last released package. */
const TIE_OUT_RULE: QaRule = 'QA-TIE-01';

/**
 * The tie-outs a regeneration asks about: the positions whose begin NAV did not tie to the last
 * released package in the latest run and that carry no explanation yet, in the order of the run.
 * Each is its finding, so the dialog can show what was compared. A position that is explained is
 * not asked about again: an explanation stays on the package.
 */
export function unexplainedTieOuts(
  detail: Pick<ReportPackageDetail, 'findings' | 'tieOutExplanations'>,
): QaFindingRow[] {
  return detail.findings.filter(
    (finding) =>
      finding.rule === TIE_OUT_RULE &&
      !finding.passed &&
      ENTITY_WORDS[finding.entityRef] === undefined &&
      (detail.tieOutExplanations[finding.entityRef] ?? '').trim() === '',
  );
}

/**
 * The two figures a failed tie-out compared, to the cent, in a sentence: the end NAV of the last
 * released package and the begin NAV of this one. A side that is not there is said in words,
 * never as a figure.
 */
export function tieOutWords(finding: Pick<QaFindingRow, 'expected' | 'actual'>): string {
  const last =
    finding.expected === null
      ? 'Not in the last released package'
      : `Last released ${formatUsdExact(finding.expected)}`;
  const begin =
    finding.actual === null
      ? 'no begin NAV in this package'
      : `begin NAV ${formatUsdExact(finding.actual)}`;
  return `${last}, ${begin}.`;
}

export const EXPLANATION_PROBLEM = 'Give 3 to 500 characters, or leave the field empty.';

/** The body of a regeneration with the boxes that were filled in, trimmed; an empty box is left out. */
function regenerateDraft(explanations: Readonly<Record<string, string>>): unknown {
  const given = Object.entries(explanations)
    .map(([ref, text]): [string, string] => [ref, text.trim()])
    .filter(([, text]) => text !== '');
  return given.length === 0
    ? { command: 'regenerate' }
    : { command: 'regenerate', explanations: Object.fromEntries(given) };
}

/** What is wrong with one explanation, judged by the contract's own body; null for an empty box, which is allowed. */
export function explanationProblem(text: string): string | null {
  const draft = regenerateDraft({ position: text });
  return reportPackageCommandBody.safeParse(draft).success ? null : EXPLANATION_PROBLEM;
}

/** The regenerate command with its explanations by position number, or null while one of them cannot be sent. */
export function regenerateBody(
  explanations: Readonly<Record<string, string>>,
): ReportPackageCommandBody | null {
  const parsed = reportPackageCommandBody.safeParse(regenerateDraft(explanations));
  return parsed.success ? parsed.data : null;
}

/** How many failed checks of a run no approver has overridden: what an override would cover. */
export function openFailures(findings: readonly QaFindingRow[]): number {
  return findings.filter((finding) => findingResult(finding) === 'failed').length;
}

/** What the override dialog says of its reason before it is given. */
export function overrideSubject(failed: number): string {
  const checks = failed === 1 ? 'the 1 failed check' : `all ${failed} failed checks`;
  return `The reason is recorded against ${checks} of this run, with your name.`;
}

/**
 * The result of a command in one line, from the package it answered: where the package stands
 * now, and for a generation what its checks found, for an override how many failures it covers.
 */
export function commandResultWords(
  command: ReportPackageCommandBody['command'],
  detail: Pick<ReportPackageDetail, 'client' | 'periodEnd' | 'basis' | 'version' | 'state' | 'qa'>,
): string {
  const now = `${packageWords(detail)} is now ${humanizeState(detail.state)}`;
  const { qa } = detail;
  if (command === 'generate' || command === 'regenerate') {
    const found =
      qa.failed === 0
        ? `all ${plural(qa.findings, 'check')} passed`
        : `${qa.failed} of ${plural(qa.findings, 'check')} failed`;
    return qa.runNo === null ? now : `${now}: ${found} in run ${qa.runNo}`;
  }
  if (command === 'overrideQa')
    return `${now}: ${plural(qa.overridden, 'failed check')} overridden`;
  return now;
}

/* ---- The list ---- */

export interface PackageFilters {
  /** The client whose packages are listed; empty for every client the reader sees. */
  clientId: string;
  state: ReportPackageState | '';
}

/** Client-side filters over the one read, in the list's own order (newest period first). */
export function filterPackages(
  items: readonly ReportPackageRow[],
  filters: PackageFilters,
): ReportPackageRow[] {
  return items.filter(
    (row) =>
      (filters.clientId === '' || row.client.id === filters.clientId) &&
      (filters.state === '' || row.state === filters.state),
  );
}

/** The clients that have a package on the list, each once, by name. */
export function clientChoices(items: readonly ReportPackageRow[]): ReportPackageRow['client'][] {
  const byId = new Map<string, ReportPackageRow['client']>();
  for (const row of items) byId.set(row.client.id, row.client);
  return [...byId.values()].sort((a, b) => a.name.localeCompare(b.name));
}

/* ---- Basis and label ---- */

export type PackageBasis = ReportPackageRow['basis'];
export type PackageLabel = ReportPackageRow['label'];

export const PACKAGE_BASES: readonly PackageBasis[] = reportPackageBasis.options;
export const PACKAGE_LABELS: readonly PackageLabel[] = reportPackageLabel.options;

/** The words for a basis and a label are the report engine's, the ones a file prints (rule 7). */
export { BASIS_WORDS, LABEL_WORDS };

export function isPackageBasis(value: string): value is PackageBasis {
  return (PACKAGE_BASES as readonly string[]).includes(value);
}

export function isPackageLabel(value: string): value is PackageLabel {
  return (PACKAGE_LABELS as readonly string[]).includes(value);
}

/** What a net package says of its figures until net figures are worked out. */
export const NET_NOTICE =
  'Net figures are not worked out yet. These figures are gross of fees and carry.';

/** What the start form says of a basis the client's record does not list; it is still allowed. */
export const BASIS_NOT_ON_RECORD = "Not on this client's record";

/**
 * Whether a client's record lists a basis. The record holds the basis as a bare word ("net") or
 * as a taxonomy code ("reporting_basis.net"); either names it.
 */
export function basisOnRecord(reportingBases: readonly string[], basis: PackageBasis): boolean {
  return reportingBases.some((code) => code === basis || code.endsWith(`.${basis}`));
}

/* ---- Starting a package ---- */

export interface StartForm {
  clientId: string;
  /** A quarter end of quarterChoices. */
  periodEnd: string;
  basis: PackageBasis | '';
  label: PackageLabel | '';
  /** Why a released package is being corrected; asked for only when one was released. */
  correctionReason: string;
}

export const EMPTY_START_FORM: StartForm = {
  clientId: '',
  periodEnd: '',
  basis: '',
  label: '',
  correctionReason: '',
};

/**
 * Where a client, quarter and basis stand before a package is started for them: nothing yet (the
 * first version), one still on its way through the gate (a second cannot be started beside it),
 * or a released one (the next is a new version and needs a reason).
 */
export type StartStanding =
  | { kind: 'first' }
  | { kind: 'inProgress'; row: ReportPackageRow }
  | { kind: 'correction'; row: ReportPackageRow };

/**
 * The standing of the form's client, quarter and basis, read from the packages the reader sees.
 * The API judges again when the package is started; this only spares a request it would refuse.
 */
export function startStanding(
  items: readonly ReportPackageRow[],
  form: Pick<StartForm, 'clientId' | 'periodEnd' | 'basis'>,
): StartStanding {
  let latest: ReportPackageRow | undefined;
  for (const row of items) {
    if (
      row.client.id === form.clientId &&
      row.periodEnd === form.periodEnd &&
      row.basis === form.basis &&
      (latest === undefined || row.version > latest.version)
    )
      latest = row;
  }
  if (latest === undefined) return { kind: 'first' };
  return latest.state === 'Released'
    ? { kind: 'correction', row: latest }
    : { kind: 'inProgress', row: latest };
}

/** The body as the contract shapes it: no as-of date (the API reads its own), a trimmed reason only for a new version. */
export function startBody(form: StartForm, standing: StartStanding): unknown {
  return {
    clientId: form.clientId,
    periodEnd: form.periodEnd,
    basis: form.basis,
    label: form.label,
    ...(standing.kind === 'correction' ? { correctionReason: form.correctionReason.trim() } : {}),
  };
}

export type StartField = keyof StartForm;

/** What the form says about each field, in plain words, before anything is sent. */
const START_FIELD_WORDS: Readonly<Record<StartField, string>> = {
  clientId: 'Choose the client.',
  periodEnd: 'Choose the quarter.',
  basis: 'Choose gross or net.',
  label: 'Choose preliminary or final.',
  correctionReason: 'Say why the released package is being corrected, in 3 to 500 characters.',
};

function isStartField(value: string): value is StartField {
  return Object.hasOwn(START_FIELD_WORDS, value);
}

/**
 * The problems of the form by field, judged by the contract's own body: an empty map means the
 * body is ready. A package in progress is not a problem of a field; the form says that itself.
 */
export function startProblems(
  form: StartForm,
  standing: StartStanding,
): Partial<Record<StartField, string>> {
  const out: Partial<Record<StartField, string>> = {};
  const parsed = reportPackageCreateBody.safeParse(startBody(form, standing));
  if (parsed.success) return out;
  for (const issue of parsed.error.issues) {
    const path = String(issue.path[0] ?? '');
    const field: StartField = isStartField(path) ? path : 'clientId';
    out[field] ??= START_FIELD_WORDS[field];
  }
  return out;
}

/** The parsed body, or null while the form has problems or a package is already in progress. */
export function parsedStartBody(
  form: StartForm,
  standing: StartStanding,
): ReportPackageCreateBody | null {
  if (standing.kind === 'inProgress') return null;
  const parsed = reportPackageCreateBody.safeParse(startBody(form, standing));
  return parsed.success ? parsed.data : null;
}

/** "Client Alpha Pension, Q2 2025, gross, version 2": a package in one line, for a link or a result. */
export function packageWords(
  row: Pick<ReportPackageRow, 'client' | 'periodEnd' | 'basis' | 'version'>,
): string {
  return `${row.client.name}, ${formatQuarter(row.periodEnd)}, ${BASIS_WORDS[row.basis].toLowerCase()}, version ${row.version}`;
}

/** The fields of a start as the form names them, for a refusal that points at one. */
const START_FIELD_LABELS: Readonly<Record<string, string>> = {
  clientId: 'Client',
  periodEnd: 'Quarter',
  basis: 'Basis',
  label: 'Label',
  correctionReason: 'Reason for the new version',
  asOf: 'As-of date',
};

/** The form's name for a field a validation refusal points at; null for one it has no word for. */
export function startFieldLabel(path: string): string | null {
  return START_FIELD_LABELS[path] ?? null;
}

/**
 * Who may start a package: the role list of the contract's own route, read from the route table
 * so the list lives in one place (POST /report-packages).
 */
export const START_ROLES: readonly string[] =
  ROUTES.find((r) => r.method === 'POST' && r.path === `${API_PREFIX}/report-packages`)?.roles ??
  [];

/* ---- The corrected version of a released package ---- */

/** The search of the list's address: the released package whose corrected version is being started. */
export interface PackagesSearch {
  correct?: string;
}

/** The search as the list reads it; anything that is not a package id is dropped, never an error page. */
export function parsePackagesSearch(search: Record<string, unknown>): PackagesSearch {
  const correct = uuid.safeParse(search.correct);
  return correct.success ? { correct: correct.data } : {};
}

/**
 * The start form for the corrected version of a released package the reader sees: its client,
 * quarter and basis, with the label and the reason left to the person. Null for a package that
 * is not named, not on the list or not released: there is nothing to correct yet.
 */
export function startFormFor(
  items: readonly ReportPackageRow[],
  packageId: string | undefined,
): StartForm | null {
  const row = items.find((item) => item.id === packageId && item.state === 'Released');
  return row === undefined
    ? null
    : { ...EMPTY_START_FORM, clientId: row.client.id, periodEnd: row.periodEnd, basis: row.basis };
}

/** Who reads packages, in the words both pages use for a reader they are not shown to. */
export const WHO_READS_PACKAGES = `Investor relations read the packages of the clients they are entitled to; ${WHO_READS_EVERY_CLIENT} read every client's. Ask a platform administrator if you need access.`;

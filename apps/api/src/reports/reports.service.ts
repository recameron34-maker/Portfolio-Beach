import { createHash } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { and, asc, desc, eq, gte, inArray, lte, ne, or, sql } from 'drizzle-orm';
import type { AdapterSet, Principal } from '@pb/adapters';
import {
  CALC_VERSION,
  D,
  addDays,
  daysBetween,
  latestLocked,
  latestQuarterEndOnOrBefore,
  lockedNear,
  toCents,
  valueChange,
} from '@pb/calc';
import {
  canonicalJson,
  readsPipeline,
  reportFile,
  weeklyIssueContent,
  weeklyIssueLines,
} from '@pb/contracts';
import type {
  CapitalNoticeRow,
  ConvertedFigure,
  DealStage,
  PooledMetrics,
  ReportFile,
  ReportTemplates,
  WeeklyIssueDetail,
  WeeklyIssueList,
  WeeklyIssueSummary,
  WeeklyPosition,
  WeeklyReport,
} from '@pb/contracts';
import { asSystemActor, schema } from '@pb/db';
import type { Tx } from '@pb/db';
import {
  FileNotWritableError,
  buildWeeklyIssueContent,
  buildWeeklyPipeline,
  buildWeeklySchedule,
  issueLockOf,
  positionsHeld,
  positionsReadableOf,
  rankMovers,
  weeklyIrrFootnotes,
  weeklyReportOf,
  weeklyTemplatesOf,
} from '@pb/report-engine';
import type {
  PipelineMove,
  ReadablePosition,
  WeeklyFileRenderer,
  WeeklyNotes,
} from '@pb/report-engine';
import { attempt, weeklyIssueMachine } from '@pb/workflows';
import { DUE_ORDER, buildNoticeRows } from '../capital/notices.js';
import { fmtDate } from '../common/dates.js';
import {
  configError,
  configInteger,
  configIntegerByName,
  configString,
} from '../common/definitions.js';
import type { Logger } from '../common/logging.js';
import { pgErrorCode } from '../common/pg-errors.js';
import { ProblemError, workflowProblem } from '../common/problem.js';
import {
  ADAPTERS,
  DEFINITIONS,
  LOGGER,
  REPORT_TEMPLATES,
  WEEKLY_FILE_RENDERER,
} from '../common/tokens.js';
import { requireUuid } from '../common/validate.js';
import { DbService } from '../db/db.service.js';
import {
  LIVE_STAGES,
  NOT_VISIBLE,
  instantOf,
  loadOpportunities,
  stageOf,
} from '../pipeline/rows.js';
import {
  figuresInput,
  heldOn,
  loadInvestmentRows,
  loadInvestmentsWithMetrics,
  realizedBy,
  withValue,
} from '../portfolio/loaders.js';
import type { LoadedPosition } from '../portfolio/loaders.js';
import { markAsAsked, pooledPositionMetrics, str, waitsForARate } from '../portfolio/metrics.js';
import { inBookCurrency, ratesInWords } from '../portfolio/money.js';
import type { BookCurrency, CurrencyDefinitions } from '../portfolio/money.js';
import { compareDecimalDesc, compareText } from '../common/order.js';
import { fmtMoneyM, fmtMoic, fmtPct, fmtSignedPct, plural, joinList } from '../common/format.js';
import { weeklyIssueNotes } from '../disclosures/library.js';

/** Calculation and reporting settings from config/definitions.json; only the keys this service reads. */
interface Definitions extends CurrencyDefinitions {
  priorYearPeriodEndToleranceDays?: unknown;
  irr?: { displayShortPeriodAs?: unknown };
  pipeline?: { stageAgingDays?: unknown };
  reporting?: {
    weeklyMoversCount?: unknown;
    pipelineActivityDays?: unknown;
    capitalActivityWindowDays?: unknown;
    staleValuationFootnote?: unknown;
    noValuationFootnote?: unknown;
  };
  [key: string]: unknown;
}

type Position = LoadedPosition;
type Mover = WeeklyReport['movers'][number];
type Stale = WeeklyReport['staleValuations'][number];
type VehicleRow = WeeklyReport['byVehicle'][number];

/**
 * `pipeline.stageAgingDays` with a whole number of days for every live stage; a stage left out
 * is a configuration problem naming it, never a default.
 */
function liveStageAging(value: unknown): Record<string, number> {
  const aging = configIntegerByName(value, 'pipeline.stageAgingDays');
  for (const stage of LIVE_STAGES)
    if (aging[stage] === undefined) throw configError(`pipeline.stageAgingDays.${stage}`);
  return aging;
}

const IRR_FLAG_LABEL: Record<NonNullable<PooledMetrics['irrFlag']>, string> = {
  short_period: 'cash flows over less than one year',
  multiple_irr: 'more than one IRR root',
  no_root: 'no IRR root',
  same_sign: 'cash flows of one sign only',
  insufficient_flows: 'too few cash flows',
  no_convergence: 'IRR did not converge',
  no_valuation: 'a position still held has no Locked valuation',
  payments_missing: 'a payment into a position is not on record',
  undated_flows: 'payments are known only as totals, without their dates',
  rate_missing: 'an exchange rate is missing',
};

/**
 * An amount as the report and its files write it: to the cent, rounded half up once (decision
 * 0031, D16). One put into another currency has up to ten places (docs/08 section 19), and the
 * number of a workbook keeps no more than fifteen digits. Any other is on record to the cent.
 */
const inCents = (amount: string | null): string | null =>
  amount === null || D(amount).decimalPlaces() <= 2 ? amount : str(toCents(D(amount)));

/** Money as the report's cells show it, or null when they would show it as nothing. */
const shownMoney = (value: string): string | null =>
  fmtMoneyM(value) === fmtMoneyM('0') ? null : fmtMoneyM(value);

/**
 * The report's footnotes on the values that cash has moved since they were reported, and on the
 * date its IRRs run to (docs/08 section 2, "Value on a date"), so a reader who holds a line
 * against the manager's last report sees why the two differ.
 */
function valueNotes(positions: readonly Position[], asOf: string): string[] {
  const notes = positions.flatMap(({ row, summary }) => {
    const { reported } = summary;
    if (reported === null) return [];
    const name = `${row.investmentNumber} ${row.companyName}`;
    const mark = `Locked valuation of ${fmtMoneyM(reported.amount)} for ${fmtDate(reported.date)}`;
    const paidIn = shownMoney(reported.paidInSince);
    const received = shownMoney(reported.receivedSince);
    if (reported.usedUp)
      return [
        `${name}: ${fmtMoneyM(reported.receivedSince)} was received since the ${mark}, more than it holds, so NAV is zero.`,
      ];
    const moved = [
      ...(paidIn === null ? [] : [`${paidIn} paid in`]),
      ...(received === null ? [] : [`${received} received`]),
    ];
    return moved.length === 0
      ? []
      : [`${name}: NAV is the ${mark}, with ${joinList(moved)} since.`];
  });
  // Said of a rate the report shows, so not where payments are known only as totals. The rate of
  // a position the cash used up counts that cash alone, so it runs to no valuation.
  if (
    positions.some(
      ({ summary: { grossIrr, reported } }) =>
        grossIrr !== null && reported !== null && !reported.usedUp && reported.countedFrom < asOf,
    )
  )
    notes.push(
      `An IRR runs to the date of the latest Locked valuation behind it, not to ${fmtDate(asOf)}.`,
    );
  return notes;
}

/**
 * The report's footnotes on positions sold by the as-of date for which something is still owed
 * (docs/08 section 2, "After a sale"). The figures of the report are of the positions held, so each
 * of these is named beside them: Home and the Exposure tab count what is owed in the NAV.
 */
const saleNotes = (owed: readonly Position[]): string[] =>
  owed.flatMap(({ row, summary }) => {
    if (row.exitDate === null) return [];
    const sold = `${row.investmentNumber} ${row.companyName} was sold on ${fmtDate(row.exitDate)} and is not in these figures`;
    if (summary.nav !== null) return `${sold}: ${fmtMoneyM(summary.nav)} is still owed on it.`;
    return waitsForARate(summary, 'value')
      ? `${sold}: something is still owed on it, and an exchange rate is missing to say how much.`
      : [];
  });

/** What a figure that waits for an exchange rate is called in a sentence. */
const FIGURE_IN_WORDS: Record<ConvertedFigure, string> = {
  committed: 'what was committed',
  paid_in: 'what was invested',
  received: 'distributions',
  unfunded: 'what may still be called',
  value: 'NAV',
  irr: 'gross IRR',
};

/**
 * The report's footnotes on positions kept in another currency than the book's (docs/08 section
 * 19): at which rates they stand in it, and what waits for a rate that is not on record.
 */
function currencyNotes(positions: readonly Position[], { currency }: BookCurrency): string[] {
  const kept = new Map<string, string[]>();
  for (const { row, summary } of positions)
    if (summary.converted !== undefined)
      kept.set(row.currency, [...(kept.get(row.currency) ?? []), row.investmentNumber]);
  if (kept.size === 0) return [];
  const each = [...kept].map(([own, numbers]) => `${joinList(numbers)} in ${own}`);
  return [
    `Kept in another currency and shown in ${currency}: ${each.join('; ')}. Each payment counts at the exchange rate of its own day, and a value at that of the day of its Locked valuation.`,
    ...positions.flatMap(({ row, summary: { converted } }) => {
      const { open = [], ratesMissing, withoutDay } = converted ?? {};
      if (open.length === 0) return [];
      const figures = `${joinList(open.map((figure) => FIGURE_IN_WORDS[figure]))} of ${row.investmentNumber}`;
      const why = [
        ...(ratesMissing === undefined
          ? []
          : [`no exchange rate is on record for ${ratesInWords(ratesMissing)}`]),
        ...(withoutDay ? ['its payments are known only as totals, without their dates'] : []),
      ];
      return `Not calculable in ${currency}: ${figures}, because ${joinList(why)}.`;
    }),
  ];
}

/**
 * The report's footnotes on payments that are not all on record (docs/08 section 18): whose
 * figures are totals somebody states, whose are not known, and, where one of them leaves the
 * portfolio's own figure open, what the rest of the portfolio comes to.
 */
function paymentNotes(
  positions: readonly Position[],
  coverage: PooledMetrics['coverage'],
): string[] {
  const numbers = (which: (figures: Position['summary']) => boolean): string[] =>
    positions.filter((p) => which(p.summary)).map((p) => p.row.investmentNumber);
  const notes: string[] = [];
  const stated = numbers((m) => m.payments === 'stated' && m.distributions !== null);
  if (stated.length > 0)
    notes.push(
      `Invested and distributions of ${joinList(stated)} are the totals of the latest schedule or capital account statement, with the payments recorded since.`,
    );
  // A schedule that names a cost alone says nothing of what came back.
  const costAlone = numbers((m) => m.payments === 'stated' && m.distributions === null);
  if (costAlone.length > 0) {
    const [it, its] = costAlone.length === 1 ? ['it', 'its'] : ['them', 'their'];
    notes.push(
      `What was invested in ${joinList(costAlone)} is the total of the latest schedule or capital account statement, with the payments recorded since. What was received from ${it} is not on record, so ${its} distributions and ${its} gross MOIC are not calculable this quarter.`,
    );
  }
  const missing = numbers((m) => m.payments === 'missing');
  if (missing.length > 0) {
    const [it, its] = missing.length === 1 ? ['it', 'its'] : ['them', 'their'];
    notes.push(
      `A payment into ${joinList(missing)} is not on record, so what was invested in ${it}, ${its} distributions and ${its} gross MOIC are not calculable this quarter.`,
    );
  }
  const rest = coverage?.multiplesOver ?? null;
  if (rest !== null) {
    const without = numbers(
      (m) => m.nav === null || m.invested === null || m.distributions === null,
    );
    const shown = [
      ...(rest.invested === null ? [] : [`${fmtMoneyM(rest.invested)} invested`]),
      ...(rest.distributions === null ? [] : [`${fmtMoneyM(rest.distributions)} distributed`]),
      ...(rest.nav === null ? [] : [`NAV of ${fmtMoneyM(rest.nav)}`]),
      ...(rest.grossMoic === null ? [] : [`a gross MOIC of ${fmtMoic(rest.grossMoic)}`]),
    ];
    notes.push(
      `Without ${joinList(without)} the portfolio is ${plural(rest.count, 'position')} with ${joinList(shown)}.`,
    );
  }
  const rate = coverage?.irrOver ?? null;
  if (rate !== null && rate.grossIrr !== null && rate.irrFlag === null) {
    const known =
      coverage?.withoutRate === undefined
        ? 'a Locked valuation and every payment'
        : 'a Locked valuation, every payment and every exchange rate';
    notes.push(
      `The gross IRR of the ${plural(rate.count, 'position')} with ${known} on record is ${fmtPct(rate.grossIrr)}.`,
    );
  }
  return notes;
}

const issue = schema.weeklyIssue;
const file = schema.reportFile;
const ISSUE_ENTITY = 'weekly_issue';
const ISSUE_NOT_FOUND = 'Issued report not found';
// One answer whether the issue, the file or a position in the issue is not the caller's (D11).
const FILE_NOT_FOUND = 'Report file not found';

type IssueRecord = typeof issue.$inferSelect;
/** What the audit event of an issue says of a file made at it: never what the file holds. */
interface MadeFile {
  code: string;
  templateVersion: number;
  sha256: string;
  bytes: number;
}

/** The bytes of a kept file with what the response says about them. */
export interface KeptIssueFile {
  fileName: string;
  mediaType: string;
  bytes: Uint8Array;
}

/** The settings the report is assembled with, read from config before the database is touched. */
interface ReportSettings {
  tolerance: number;
  moversCount: number;
  windowDays: number;
  staleTemplate: string;
  noValuationFootnote: string;
  shortPeriodAs: string;
  /** `reporting.pipelineActivityDays`: the days, ending on the as-of date, the pipeline's moves are of. */
  pipelineActivityDays: number;
  stageAgingDays: Record<string, number>;
  /** The currency of the report: the book's. */
  asked: BookCurrency;
}

@Injectable()
export class ReportsService {
  constructor(
    private readonly db: DbService,
    @Inject(DEFINITIONS) private readonly definitions: Definitions,
    @Inject(ADAPTERS) private readonly adapters: AdapterSet,
    @Inject(REPORT_TEMPLATES) private readonly templates: ReportTemplates,
    @Inject(WEEKLY_FILE_RENDERER) private readonly renderFile: WeeklyFileRenderer,
    @Inject(LOGGER) private readonly logger: Logger,
  ) {}

  /**
   * The weekly report assembled from visible figures only: pooled metrics over active positions,
   * a vehicle breakdown, quarter-over-quarter movers, stale marks, capital activity around the
   * as-of date and template commentary written from those numbers (M12). Reads visible data
   * only, so nothing is audited; every number is a decimal string or null.
   */
  weekly(principal: Principal, requestId: string, asOf: string): Promise<WeeklyReport> {
    const settings = this.settings();
    return this.db.run(principal, requestId, (tx) => this.assemble(tx, principal, asOf, settings));
  }

  /**
   * Every setting through the config readers: a missing key is a 500 'configuration' problem
   * before the database is touched, never a default written here (CLAUDE.md rules 9 and 10).
   */
  private settings(): ReportSettings {
    const reporting = this.definitions.reporting;
    return {
      tolerance: configInteger(
        this.definitions.priorYearPeriodEndToleranceDays,
        'priorYearPeriodEndToleranceDays',
      ),
      moversCount: configInteger(reporting?.weeklyMoversCount, 'reporting.weeklyMoversCount'),
      windowDays: configInteger(
        reporting?.capitalActivityWindowDays,
        'reporting.capitalActivityWindowDays',
      ),
      staleTemplate: configString(
        reporting?.staleValuationFootnote,
        'reporting.staleValuationFootnote',
      ),
      noValuationFootnote: configString(
        reporting?.noValuationFootnote,
        'reporting.noValuationFootnote',
      ),
      shortPeriodAs: configString(
        this.definitions.irr?.displayShortPeriodAs,
        'irr.displayShortPeriodAs',
      ),
      pipelineActivityDays: configInteger(
        reporting?.pipelineActivityDays,
        'reporting.pipelineActivityDays',
      ),
      stageAgingDays: liveStageAging(this.definitions.pipeline?.stageAgingDays),
      asked: inBookCurrency(this.definitions),
    };
  }

  /**
   * The report as one reader reads it, in that reader's transaction: the one assembly behind the
   * live page and behind an issue (decision 0031 D29), so an issue is the page its issuer read.
   */
  private async assemble(
    tx: Tx,
    principal: Principal,
    asOf: string,
    settings: ReportSettings,
  ): Promise<WeeklyReport> {
    const {
      tolerance,
      moversCount,
      windowDays,
      staleTemplate,
      noValuationFootnote,
      shortPeriodAs,
      pipelineActivityDays,
      stageAgingDays,
      asked,
    } = settings;
    const periodEnd = latestQuarterEndOnOrBefore(asOf);
    const priorPeriodEnd = latestQuarterEndOnOrBefore(addDays(periodEnd, -1));
    {
      const positions = await loadInvestmentsWithMetrics(tx, asOf, asked, heldOn(asOf));
      const owed = withValue(await loadInvestmentsWithMetrics(tx, asOf, asked, realizedBy(asOf)));
      // An issue keeps the summary as it is, so what it leaves open is said in the footnotes.
      const { coverage, ...pooled } = pooledPositionMetrics(positions.map(figuresInput), asOf);
      const summary = {
        ...pooled,
        invested: inCents(pooled.invested),
        distributions: inCents(pooled.distributions),
        nav: inCents(pooled.nav),
        activeInvestments: positions.length,
      };

      const byVehicle = await this.vehicleRows(tx, positions, asOf);
      const { movers, notRanked } = this.movers(
        positions,
        asOf,
        periodEnd,
        priorPeriodEnd,
        tolerance,
        moversCount,
      );
      const staleValuations = this.stale(
        positions,
        asOf,
        periodEnd,
        tolerance,
        staleTemplate,
        noValuationFootnote,
      );
      const capitalActivity = await this.capitalActivity(tx, asOf, windowDays);
      // The pipeline's readers alone have its section: the roles of its own read routes (SEC-5.4).
      const pipeline = readsPipeline(principal.roles)
        ? await this.pipeline(tx, asOf, pipelineActivityDays, stageAgingDays)
        : null;
      // Every figure of a line is the position's own result, the one the grid shows, to the cent.
      const schedule = buildWeeklySchedule(
        byVehicle,
        positions.map(({ row, summary: m }) => ({
          vehicleId: row.vehicleId,
          investmentId: row.id,
          investmentNumber: row.investmentNumber,
          companyName: row.companyName,
          invested: inCents(m.invested),
          distributions: inCents(m.distributions),
          nav: inCents(m.nav),
          grossMoic: m.grossMoic,
          grossIrr: m.grossIrr,
          irrFlag: m.irrFlag,
          ...(m.converted === undefined ? {} : { converted: m.converted }),
        })),
      );

      const footnotes = staleValuations.map((s) => {
        const p = positions.find((x) => x.row.id === s.investmentId);
        return `${s.investmentNumber} ${p?.row.companyName ?? ''}: ${s.footnote}`.replace(
          '  ',
          ' ',
        );
      });
      // Worded as each cell shows the IRR: the word, or not calculable this quarter.
      footnotes.push(
        ...weeklyIrrFootnotes({
          positions: positions.flatMap(({ row, summary: m }) =>
            m.irrFlag === null
              ? []
              : [
                  {
                    ref: row.investmentNumber,
                    irrFlag: m.irrFlag,
                    reason: IRR_FLAG_LABEL[m.irrFlag],
                  },
                ],
          ),
          portfolio:
            summary.irrFlag === null
              ? null
              : { irrFlag: summary.irrFlag, reason: IRR_FLAG_LABEL[summary.irrFlag] },
          word: shortPeriodAs,
        }),
      );
      footnotes.push(
        ...paymentNotes(positions, coverage),
        ...currencyNotes([...positions, ...owed], asked),
        ...(notRanked.length === 0
          ? []
          : [
              `An exchange rate is missing to rank ${joinList(notRanked)} among the largest changes.`,
            ]),
        ...valueNotes(positions, asOf),
        ...saleNotes(owed),
      );
      footnotes.push('Figures are gross, before fees and carry.');

      return {
        asOf,
        periodEnd,
        preparedFor: principal.displayName,
        positions: await this.positionsNamed(tx, positions, owed, capitalActivity),
        summary,
        byVehicle,
        movers,
        staleValuations,
        capitalActivity,
        pipeline,
        schedule,
        commentary: {
          paragraphs: this.commentary({
            asOf,
            periodEnd,
            priorPeriodEnd,
            windowDays,
            summary,
            byVehicle,
            movers,
            staleValuations,
            capitalActivity,
          }),
          source: 'template',
          aiDraft: false,
        },
        footnotes,
        calcVersion: CALC_VERSION,
      };
    }
  }

  /**
   * Issues the report (docs/18 section 23): the report as the issuer reads it for the date, its
   * positions as the lines of the content, the content's hash, and how many positions it holds.
   * The row's version, the order of the date's issues, is counted by the system actor over every
   * issue of the date, read or not, so it stays in the row and is never answered, printed or put
   * in a file's name: a gap in it would tell a reader that an issue they cannot read exists. An
   * issue is named to its readers by its as-of date and its issue time (decision 0031, D29 as
   * amended, the version; SEC-5.3).
   * No count of the positions on record is kept (migration 0039): each reader is told how many
   * of the positions they can read it holds (decision 0031, D29 as amended; SEC-5.3).
   */
  async issue(principal: Principal, requestId: string, asOf: string): Promise<WeeklyIssueDetail> {
    const step = attempt(weeklyIssueMachine, 'NotIssued', 'issue', {
      actorId: principal.userId,
      actorRoles: principal.roles,
      record: {},
    });
    if (!step.ok) throw workflowProblem(step);
    const settings = this.settings();
    const notes = await this.weeklyNotes(principal, requestId, asOf);
    try {
      return await this.db.run(principal, requestId, async (tx, audit) => {
        const report = await this.assemble(tx, principal, asOf, settings);
        // Operations, who alone issue, read the pipeline: their report holds the section.
        const { pipeline } = report;
        if (pipeline === null) throw new Error('the issuer reads no pipeline');
        const content = buildWeeklyIssueContent(
          { ...report, pipeline },
          // The word the page and the report's footnote say for an IRR that is not meaningful.
          { notes, words: { irrNotMeaningful: settings.shortPeriodAs } },
        );
        // The canonical JSON of @pb/contracts: the text the static preview hashes too.
        const contentHash = createHash('sha256').update(canonicalJson(content)).digest('hex');
        const held = positionsHeld(content);
        // The issues of one date take their places one after the other, under a lock of the date
        // held to the end of the transaction (as a wire's next version is numbered): a second
        // issue asked at the same moment waits for the first and comes next, so no issuer is
        // refused because of an issue made a moment before, which they may not be able to read.
        // The order is read after the lock at read committed, the transaction's level, so it
        // sees the issue the lock waited for; one snapshot taken before the lock would not, and
        // a test holds the step to both.
        await tx.execute(
          sql`select pg_advisory_xact_lock(hashtextextended(${`rpt.weekly_issue:${asOf}`}, 0))`,
        );
        const version = await asSystemActor(tx, async (stx) => {
          const latest = await stx
            .select({ n: sql<number>`coalesce(max(${issue.version}), 0)::int` })
            .from(issue)
            .where(eq(issue.asOf, asOf));
          return (latest[0]?.n ?? 0) + 1;
        });
        const kept = (
          await tx
            .insert(issue)
            .values({
              asOf,
              periodEnd: content.report.periodEnd,
              version,
              content,
              contentHash,
              positionsHeld: held,
              // No count of the positions on record (migration 0039, D29 as amended).
              positionsOnRecord: null,
              issuedBy: principal.userId,
              issuedAt: new Date(this.adapters.clock.now()),
            })
            .returning()
        )[0];
        if (kept === undefined) throw new Error('the weekly issue was not kept');
        // The same transaction: a file that cannot be written leaves no issue behind.
        const files = await this.keepFiles(tx, kept);
        await audit({
          action: 'weekly_report.issue',
          entity: ISSUE_ENTITY,
          entityId: kept.id,
          details: {
            asOf,
            contentHash,
            // No count and no version: an auditor reads every event, and a count of an issue's
            // positions, or the order of the date's issues, says what a wall hides from them
            // (decision 0031, D29 as amended; SEC-5.3).
            state: { before: 'NotIssued', after: step.to },
            files,
          },
        });
        this.logger.info({ event: 'weekly.issued' }, 'weekly report issued');
        return {
          ...this.summaryOf(
            kept,
            principal.displayName,
            await this.filesOf(tx, [kept.id]),
            await this.readablePositions(tx),
          ),
          report: weeklyReportOf(content),
        };
      });
    } catch (error) {
      // A guard: the lock of the date gives two issues of it their places one after the other,
      // so two that took the same place would be a fault. Its words name no other issue, which
      // the issuer may not be able to read (SEC-5.3); the issuer asks again.
      if (pgErrorCode(error) === '23505')
        throw new ProblemError(
          409,
          'workflow-transition',
          'The report could not be issued. Issue it again.',
        );
      throw error;
    }
  }

  /**
   * The sentence of each note an issue's files print, as the disclosure library cites it on the
   * as-of date (decision 0031, Group E), read as the issuer reads the library just before the
   * issue is made. A code with no Approved version in effect then refuses the issue by name
   * (422), and nothing is made.
   */
  private weeklyNotes(principal: Principal, requestId: string, asOf: string): Promise<WeeklyNotes> {
    return this.db.run(principal, requestId, (tx) => weeklyIssueNotes(tx, asOf, this.templates));
  }

  /**
   * The issues the caller reads every position of (row-level security decides), newest first:
   * by as-of date, then by the order of the date's issues, which the row alone keeps.
   */
  issues(principal: Principal, requestId: string): Promise<WeeklyIssueList> {
    return this.db.run(principal, requestId, async (tx) => {
      const rows = await this.issueRows(tx).orderBy(desc(issue.asOf), desc(issue.version));
      const files = await this.filesOf(
        tx,
        rows.map((r) => r.row.id),
      );
      const readable = rows.length === 0 ? [] : await this.readablePositions(tx);
      return { items: rows.map((r) => this.summaryOf(r.row, r.issuedBy, files, readable)) };
    });
  }

  /** One issue as it was issued; 404 when it, or any position in it, is not the caller's to read. */
  detail(principal: Principal, requestId: string, id: string): Promise<WeeklyIssueDetail> {
    requireUuid(id, ISSUE_NOT_FOUND);
    return this.db.run(principal, requestId, async (tx) => {
      const found = (await this.issueRows(tx).where(eq(issue.id, id)))[0];
      if (found === undefined) throw new ProblemError(404, 'not-found', ISSUE_NOT_FOUND);
      const content = weeklyIssueContent.parse(found.row.content);
      return {
        ...this.summaryOf(
          found.row,
          found.issuedBy,
          await this.filesOf(tx, [id]),
          await this.readablePositions(tx),
        ),
        report: weeklyReportOf(content),
      };
    });
  }

  /**
   * The kept file of an issue, by its format. The row is read under the caller's own row-level
   * security, so an issue that holds a position behind a wall the caller is outside has no
   * file for this request (SEC-5.3, SEC-5.5). Which file left the product, for whom and when,
   * is audited: never what it holds (SEC-11.1, SEC-11.4).
   */
  fileOf(
    principal: Principal,
    requestId: string,
    id: string,
    format: string,
  ): Promise<KeptIssueFile> {
    requireUuid(id, FILE_NOT_FOUND);
    return this.db.run(principal, requestId, async (tx, audit) => {
      const kept = (
        await tx
          .select()
          .from(file)
          .where(and(eq(file.weeklyIssueId, id), eq(file.format, format)))
      )[0];
      if (kept === undefined) throw new ProblemError(404, 'not-found', FILE_NOT_FOUND);
      await audit({
        action: 'weekly_report.file_download',
        entity: ISSUE_ENTITY,
        entityId: id,
        details: {
          code: kept.code,
          format: kept.format,
          sha256: kept.sha256,
          bytes: kept.byteSize,
        },
      });
      this.logger.info(
        {
          event: 'report_file.downloaded',
          format: kept.format,
          code: kept.code,
          template_version: kept.templateVersion,
        },
        'report file downloaded',
      );
      return { fileName: kept.fileName, mediaType: kept.mediaType, bytes: kept.bytes };
    });
  }

  /**
   * The system step of an issue (docs/18 section 23): renders one file for each weekly
   * template, at its highest version, from the stored content, that template and the lock, and
   * keeps it with the issue's hash and issue time. The lock holds the row's version, which a
   * file of versions 1 to 3 printed; version 4 prints the issue time and is named by it. A file
   * over the size limit is not kept and the issue stands without it; a figure a file cannot hold
   * ends the issue with a 422 that names the cell and never its value.
   */
  private async keepFiles(tx: Tx, kept: IssueRecord): Promise<MadeFile[]> {
    const content = weeklyIssueContent.parse(kept.content);
    const lock = issueLockOf({
      version: kept.version,
      contentHash: kept.contentHash,
      issuedAt: kept.issuedAt.toISOString(),
      positionsOnRecord: kept.positionsOnRecord,
    });
    const made: MadeFile[] = [];
    for (const template of weeklyTemplatesOf(this.templates)) {
      const started = performance.now();
      let rendered;
      try {
        rendered = this.renderFile(content, template, lock);
      } catch (error) {
        if (error instanceof FileNotWritableError)
          throw new ProblemError(422, error.problem, error.message);
        throw error;
      }
      const telemetry = {
        format: template.format,
        code: template.code,
        template_version: template.version,
      };
      if ('refused' in rendered) {
        this.logger.info(
          { event: 'report_file.refused', reason: rendered.refused, ...telemetry },
          'report file not made',
        );
        continue;
      }
      const { bytes, fileName, mediaType } = rendered;
      const sha256 = createHash('sha256').update(bytes).digest('hex');
      await asSystemActor(tx, async (stx) => {
        await stx.insert(file).values({
          weeklyIssueId: kept.id,
          code: template.code,
          templateVersion: template.version,
          format: template.format,
          fileName,
          mediaType,
          byteSize: bytes.length,
          sha256,
          contentHash: kept.contentHash,
          bytes,
          lockedAt: kept.issuedAt,
        });
      });
      this.logger.info(
        {
          event: 'report_file.made',
          ...telemetry,
          duration_ms: Math.round(performance.now() - started),
        },
        'report file made',
      );
      made.push({
        code: template.code,
        templateVersion: template.version,
        sha256,
        bytes: bytes.length,
      });
    }
    return made;
  }

  /** The files kept for some issues, by issue and then by code; never their bytes. */
  private async filesOf(tx: Tx, ids: readonly string[]): Promise<Map<string, ReportFile[]>> {
    const out = new Map<string, ReportFile[]>();
    if (ids.length === 0) return out;
    const rows = await tx
      .select({
        issueId: file.weeklyIssueId,
        code: file.code,
        templateVersion: file.templateVersion,
        format: file.format,
        fileName: file.fileName,
        mediaType: file.mediaType,
        byteSize: file.byteSize,
        sha256: file.sha256,
      })
      .from(file)
      .where(inArray(file.weeklyIssueId, [...ids]))
      .orderBy(asc(file.code));
    for (const { issueId, byteSize, format, ...row } of rows) {
      if (issueId === null) continue;
      const title = this.templates.templates.find(
        (t) => t.code === row.code && t.version === row.templateVersion,
      )?.title;
      const list = out.get(issueId) ?? [];
      list.push({
        ...row,
        format: reportFile.shape.format.parse(format),
        // The template's title; its code when the templates file no longer holds that version.
        title: title ?? row.code,
        bytes: byteSize,
      });
      out.set(issueId, list);
    }
    return out;
  }

  private issueRows(tx: Tx) {
    return tx
      .select({ row: issue, issuedBy: schema.appUser.displayName })
      .from(issue)
      .innerJoin(schema.appUser, eq(schema.appUser.id, issue.issuedBy))
      .$dynamic();
  }

  /**
   * The positions the caller reads, under their own row-level security (the walls on a position,
   * its sponsor and its vehicle, SEC-5.3), by number and the dates held: what each issue's count
   * for them is counted from. One read serves every issue a request answers.
   */
  private async readablePositions(tx: Tx): Promise<ReadablePosition[]> {
    return (await loadInvestmentRows(tx)).map((r) => ({
      ref: r.investmentNumber,
      entryDate: r.entryDate,
      exitDate: r.exitDate,
    }));
  }

  /**
   * An issue as the caller reads it: how many positions it holds, and of how many they can read
   * on its as-of date, counted by the one rule of @pb/report-engine (decision 0031, D29 as
   * amended). The count kept with the issue is never answered. The count reads the lines of the
   * content and the row's own date, which the insert guard holds equal to the content's, and
   * nothing else of it: the whole content is parsed where the report is answered (`detail`), so
   * a row that no longer parses in whole fails its own page and never the list.
   */
  private summaryOf(
    row: IssueRecord,
    issuedBy: string,
    files: ReadonlyMap<string, ReportFile[]>,
    readable: readonly ReadablePosition[],
  ): WeeklyIssueSummary {
    const { lines } = weeklyIssueLines.parse(row.content);
    const counted = positionsReadableOf({ lines, report: { asOf: row.asOf } }, readable);
    return {
      id: row.id,
      asOf: row.asOf,
      periodEnd: row.periodEnd,
      contentHash: row.contentHash,
      positionsHeld: row.positionsHeld,
      positionsReadable: counted.readable,
      issuedBy,
      issuedAt: row.issuedAt.toISOString(),
      files: files.get(row.id) ?? [],
    };
  }

  /**
   * The pipeline section (decision 0031, As built: S38): every deal received on or before the
   * as-of date as the reader reads it, under their own row-level security (roles and the wall on
   * a deal, SEC-5.3), with its stage history and the labels of its deal type and pass reason.
   * The engine reads each deal's stage on the as-of date from that history. A deal brought in with
   * its answer (docs/18 section 4.5) has no history here: it was settled on the day it was decided,
   * and before that day it was open at a stage nobody recorded, so it is left out until then.
   */
  private async pipeline(
    tx: Tx,
    asOf: string,
    activityDays: number,
    agingDays: Record<string, number>,
  ): Promise<WeeklyReport['pipeline']> {
    const { clock } = this.adapters;
    const received = await loadOpportunities(tx, {
      zone: clock.zone,
      where: lte(schema.opportunity.receivedDate, asOf),
    });
    const deals = received.filter((d) => d.decidedOn === null || d.decidedOn <= asOf);
    const h = schema.opportunityStageHistory;
    const history =
      deals.length === 0
        ? []
        : await tx
            .select({
              opportunityId: h.opportunityId,
              fromStage: h.fromStage,
              toStage: h.toStage,
              at: instantOf(h.changedAt),
            })
            .from(h)
            .where(
              inArray(
                h.opportunityId,
                deals.map((d) => d.id),
              ),
            )
            .orderBy(asc(h.changedAt), asc(h.id));
    const moves = new Map<string, PipelineMove<DealStage>[]>();
    for (const row of history) {
      const list = moves.get(row.opportunityId) ?? [];
      list.push({
        // The day as the live pipeline dates a stage. The instant is written in UTC and says no zone.
        on: clock.dayOf(`${row.at}Z`),
        fromStage: row.fromStage === null ? null : stageOf(row.fromStage),
        toStage: stageOf(row.toStage),
      });
      moves.set(row.opportunityId, list);
    }
    const codes = [...new Set(deals.flatMap((d) => [d.dealType, d.passReasonCode ?? []].flat()))];
    const terms =
      codes.length === 0
        ? []
        : await tx
            .select({ code: schema.taxonomyTerm.code, label: schema.taxonomyTerm.label })
            .from(schema.taxonomyTerm)
            .where(inArray(schema.taxonomyTerm.code, codes));
    const labels = new Map(terms.map((t) => [t.code, t.label]));
    const labelOf = (code: string): string => {
      const label = labels.get(code);
      if (label === undefined)
        throw new ProblemError(500, 'internal', 'weekly report: a deal names a term with no label');
      return label;
    };
    return buildWeeklyPipeline(
      deals.map((d) => ({
        opportunityId: d.id,
        name: d.name,
        companyName: d.companyName,
        sponsorName: d.sponsorName ?? NOT_VISIBLE,
        // A sponsor the reader may not read is named by no id, so no issue lists it (SEC-5.3).
        sponsorId: d.sponsorName === null ? null : d.sponsorId,
        dealTypeLabel: labelOf(d.dealType),
        stage: stageOf(d.stage),
        receivedDate: d.receivedDate,
        targetCommitment: d.targetCommitment,
        currency: d.currency,
        passReasonLabel: d.passReasonCode === null ? null : labelOf(d.passReasonCode),
        decidedOn: d.decidedOn,
        moves:
          d.decidedOn === null
            ? (moves.get(d.id) ?? [])
            : [{ on: d.decidedOn, fromStage: null, toStage: stageOf(d.stage) }],
      })),
      { asOf, activityDays, liveStages: LIVE_STAGES, agingDays },
    );
  }

  /** One row per visible vehicle holding an active position, pooled per vehicle, NAV descending. */
  private async vehicleRows(
    tx: Tx,
    positions: readonly Position[],
    asOf: string,
  ): Promise<VehicleRow[]> {
    const groups = new Map<string, Position[]>();
    for (const p of positions) {
      const set = groups.get(p.row.vehicleId);
      if (set === undefined) groups.set(p.row.vehicleId, [p]);
      else set.push(p);
    }
    if (groups.size === 0) return [];
    const vehicles = await tx
      .select({
        id: schema.vehicle.id,
        name: schema.vehicle.name,
        vehicleType: schema.vehicle.vehicleType,
      })
      .from(schema.vehicle)
      .where(inArray(schema.vehicle.id, [...groups.keys()]));
    const rows: VehicleRow[] = [];
    for (const v of vehicles) {
      const set = groups.get(v.id);
      if (set === undefined) continue;
      const m = pooledPositionMetrics(set.map(figuresInput), asOf);
      rows.push({
        vehicleId: v.id,
        vehicleName: v.name,
        vehicleType: v.vehicleType,
        count: m.count,
        invested: inCents(m.invested),
        distributions: inCents(m.distributions),
        nav: inCents(m.nav),
        grossMoic: m.grossMoic,
      });
    }
    return rows.sort(
      (a, b) => compareDecimalDesc(a.nav, b.nav) || compareText(a.vehicleName, b.vehicleName),
    );
  }

  /**
   * Largest Locked fair value changes between the prior quarter end and the period end, up and
   * down together. Both marks may sit up to the prior-year tolerance before their quarter end so
   * sponsors whose period ends are shifted by a few days still compare like for like. Marks in
   * another currency are ranked in the book's, each at the exchange rate of its own day: the change
   * is what it did to our NAV. A position without one of the two rates has no place among them, and
   * is named.
   */
  private movers(
    positions: readonly Position[],
    asOf: string,
    periodEnd: string,
    priorPeriodEnd: string,
    tolerance: number,
    count: number,
  ): { movers: Mover[]; notRanked: string[] } {
    const candidates = new Map<string, Mover>();
    const notRanked: string[] = [];
    for (const p of positions) {
      // A mark that reports for the quarter but is dated after the as-of date is not known yet.
      const known = p.valuations.filter((v) => v.periodEnd <= asOf);
      const current = lockedNear(known, periodEnd, tolerance);
      const prior = lockedNear(known, priorPeriodEnd, tolerance);
      if (current === null || prior === null) continue;
      const fairValue = inCents(markAsAsked(current, p.exchange));
      const priorFairValue = inCents(markAsAsked(prior, p.exchange));
      if (fairValue === null || priorFairValue === null) {
        notRanked.push(p.row.investmentNumber);
        continue;
      }
      // Not calculable against a zero prior mark: that position is not a mover.
      const change = valueChange(fairValue, priorFairValue);
      if (change === null) continue;
      candidates.set(p.row.investmentNumber, {
        investmentId: p.row.id,
        investmentNumber: p.row.investmentNumber,
        companyName: p.row.companyName,
        periodEnd: current.periodEnd,
        priorFairValue,
        fairValue,
        changePct: str(change),
      });
    }
    // One ranking for a package and for this report (rule 7): the engine's, by size of change.
    const ranked = rankMovers(
      [...candidates.values()].map((m) => ({
        ref: m.investmentNumber,
        beginNav: m.priorFairValue,
        endNav: m.fairValue,
        enteredInPeriod: false,
      })),
      count,
    );
    const movers = ranked
      .flatMap((ref) => candidates.get(ref) ?? [])
      .sort(
        (a, b) =>
          compareDecimalDesc(a.changePct, b.changePct) ||
          compareText(a.investmentNumber, b.investmentNumber),
      );
    return { movers, notRanked: notRanked.sort(compareText) };
  }

  /**
   * Every position the report names, by number: those held on the as-of date, which the
   * figures stand on, and beside them those sold for which something is still owed, which a
   * footnote names, and any a capital notice names (one exited or not yet entered, or the
   * position that carries a fund commitment's mark, which the notice of that commitment is read
   * through). An issue lists them as its lines, so the wall on a position is the wall on every
   * issue that names it (SEC-5.3).
   */
  private async positionsNamed(
    tx: Tx,
    held: readonly Position[],
    owed: readonly Position[],
    notices: readonly CapitalNoticeRow[],
  ): Promise<WeeklyPosition[]> {
    const out = new Map<string, WeeklyPosition>();
    const name = (positions: readonly Position[], isHeld: boolean): void => {
      for (const { row } of positions)
        out.set(row.investmentNumber, {
          ref: row.investmentNumber,
          companyName: row.companyName,
          vehicleName: row.vehicleName,
          held: isHeld,
        });
    };
    name(held, true);
    name(owed, false);
    const direct = notices.flatMap((n) => (n.investmentId === null ? [] : [n.investmentId]));
    const byCommitment = notices.flatMap((n) =>
      n.investmentId === null && n.commitmentId !== null ? [n.commitmentId] : [],
    );
    const carried =
      byCommitment.length === 0
        ? []
        : await tx
            .select({ id: schema.commitment.positionId })
            .from(schema.commitment)
            .where(inArray(schema.commitment.id, byCommitment));
    const ids = [...new Set([...direct, ...carried.flatMap((c) => (c.id === null ? [] : [c.id]))])];
    const named =
      ids.length === 0
        ? []
        : await tx
            .select({
              ref: schema.investment.investmentNumber,
              companyName: schema.portfolioCompany.name,
              vehicleName: schema.vehicle.name,
            })
            .from(schema.investment)
            .innerJoin(
              schema.portfolioCompany,
              eq(schema.portfolioCompany.id, schema.investment.portfolioCompanyId),
            )
            .innerJoin(schema.vehicle, eq(schema.vehicle.id, schema.investment.vehicleId))
            .where(inArray(schema.investment.id, ids));
    for (const n of named) if (!out.has(n.ref)) out.set(n.ref, { ...n, held: false });
    return [...out.values()].sort((a, b) => compareText(a.ref, b.ref));
  }

  /** Active positions whose latest Locked mark is older than the period end (beyond the tolerance) or missing. */
  private stale(
    positions: readonly Position[],
    asOf: string,
    periodEnd: string,
    tolerance: number,
    staleTemplate: string,
    noValuationFootnote: string,
  ): Stale[] {
    const out: Stale[] = [];
    for (const p of positions) {
      const latest = latestLocked(p.valuations, asOf);
      if (latest !== null && daysBetween(latest.periodEnd, periodEnd) <= tolerance) continue;
      out.push({
        investmentId: p.row.id,
        investmentNumber: p.row.investmentNumber,
        companyName: p.row.companyName,
        latestLockedPeriodEnd: latest?.periodEnd ?? null,
        footnote:
          latest === null
            ? noValuationFootnote
            : staleTemplate
                .replaceAll('{lockedPeriodEnd}', fmtDate(latest.periodEnd))
                .replaceAll('{periodEnd}', fmtDate(periodEnd)),
      });
    }
    return out.sort((a, b) => compareText(a.investmentNumber, b.investmentNumber));
  }

  /** Visible notices that are not Reconciled or fall due within the window either side of the as-of date, soonest first. */
  private capitalActivity(tx: Tx, asOf: string, windowDays: number): Promise<CapitalNoticeRow[]> {
    const n = schema.capitalNotice;
    return buildNoticeRows(
      tx,
      asOf,
      or(
        ne(n.state, 'Reconciled'),
        and(gte(n.dueDate, addDays(asOf, -windowDays)), lte(n.dueDate, addDays(asOf, windowDays))),
      ),
      { orderBy: DUE_ORDER },
    );
  }

  /** Plain sentences built from the figures above. No model call, no adjectives, no predictions. */
  private commentary(input: {
    asOf: string;
    periodEnd: string;
    priorPeriodEnd: string;
    windowDays: number;
    summary: WeeklyReport['summary'];
    byVehicle: readonly VehicleRow[];
    movers: readonly Mover[];
    staleValuations: readonly Stale[];
    capitalActivity: readonly CapitalNoticeRow[];
  }): string[] {
    const { summary: s } = input;
    const opening = `As of ${fmtDate(input.asOf)} the portfolio holds ${plural(s.activeInvestments, 'active position')}`;
    let figures: string;
    if (s.nav !== null && s.invested !== null)
      figures = ` with NAV of ${fmtMoneyM(s.nav)} on ${fmtMoneyM(s.invested)} invested`;
    else if (s.nav !== null) figures = ` with NAV of ${fmtMoneyM(s.nav)}`;
    else if (s.invested !== null)
      figures = ` with ${fmtMoneyM(s.invested)} invested; NAV is not calculable this quarter`;
    else figures = '';
    const moic = s.grossMoic === null ? '.' : `, a gross MOIC of ${fmtMoic(s.grossMoic)}.`;
    const first = [`${opening}${figures}${moic}`];
    if (s.distributions !== null)
      first.push(`Distributions to date total ${fmtMoneyM(s.distributions)}.`);
    // A flagged rate reads as a word in the tile, with its reason in a footnote: never a figure here.
    if (s.grossIrr !== null && s.irrFlag === null)
      first.push(`The pooled gross IRR is ${fmtPct(s.grossIrr)}.`);

    const vehicles =
      input.byVehicle.length === 0
        ? 'No vehicle holds an active position.'
        : `NAV by vehicle: ${input.byVehicle
            .map(
              (v) =>
                `${v.vehicleName} ${v.nav === null ? 'not calculable' : fmtMoneyM(v.nav)} (${plural(v.count, 'position')})`,
            )
            .join('; ')}.`;

    const movers =
      input.movers.length === 0
        ? `No position has Locked valuations for both ${fmtDate(input.priorPeriodEnd)} and ${fmtDate(input.periodEnd)}.`
        : `Largest Locked valuation changes from ${fmtDate(input.priorPeriodEnd)} to ${fmtDate(input.periodEnd)}: ${joinList(
            input.movers.map(
              (m) =>
                `${m.companyName} (${m.investmentNumber}) ${m.changePct === null ? 'not calculable' : fmtSignedPct(m.changePct)}`,
            ),
          )}.`;

    // Of no position nothing is said to be complete: the first sentence says that there is none.
    const stale =
      input.staleValuations.length === 0
        ? s.activeInvestments === 0
          ? null
          : `Every active position has a Locked valuation for ${fmtDate(input.periodEnd)}.`
        : `Positions without a Locked valuation for ${fmtDate(input.periodEnd)}: ${joinList(
            input.staleValuations.map(
              (x) =>
                `${x.companyName} (${x.investmentNumber}, ${
                  x.latestLockedPeriodEnd === null
                    ? 'no Locked mark on record'
                    : `carried at ${fmtDate(x.latestLockedPeriodEnd)}`
                })`,
            ),
          )}.`;

    const open = input.capitalActivity.filter((c) => c.state !== 'Reconciled').length;
    const capital =
      input.capitalActivity.length === 0
        ? `No capital notices are open or due within ${input.windowDays} days of ${fmtDate(input.asOf)}.`
        : `Capital activity: ${plural(input.capitalActivity.length, 'notice')} ${
            input.capitalActivity.length === 1 ? 'is' : 'are'
          } open or due within ${input.windowDays} days of ${fmtDate(input.asOf)}, of which ${open} ${
            open === 1 ? 'is' : 'are'
          } still open.`;

    return [first.join(' '), vehicles, movers, stale, capital].filter((said) => said !== null);
  }
}

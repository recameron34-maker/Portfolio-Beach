import { D, ZERO, addDays, compareIso, daysBetween, toDecimalString } from '@pb/calc';
import type { Decimal } from '@pb/calc';

/*
 * The content of a weekly issue (decision 0031 D29, docs/18 section 23). The weekly report is
 * each reader's own page: it shows the positions and the deals that reader reads. An issue
 * freezes it as its issuer read it, and lists every position the report names under `lines`,
 * every deal its pipeline names under `opportunities` and every sponsor whose name it carries
 * under `sponsors`, so the wall that reads the lines of a package (pb.content_lines_visible),
 * the wall on a deal and the wall on a sponsor decide who reads an issue too.
 * Nothing is worked out again here: the report is assembled once, for the page and the issue.
 * Pure: the API and the static preview both call it.
 */

/**
 * The version this engine writes. Version 2 (decision 0031, As built: S38) adds the pipeline
 * section, the schedule of investments and the list of opportunities; an issue of version 1
 * is read as it was kept.
 */
export const WEEKLY_CONTENT_VERSION = 2;

/** Text in one order everywhere: by UTF-16 code unit, whatever the locale. */
const compareText = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/** A position a weekly report names. */
export interface WeeklyPosition {
  /** The position's number. */
  ref: string;
  companyName: string;
  vehicleName: string;
  /**
   * Held on the as-of date: one of the positions the figures stand on. False for a position a
   * capital notice names and the as-of date does not hold.
   */
  held: boolean;
}

/** What an issue reads of a weekly report: its dates, its positions and every row that names one. */
export interface WeeklyReportSource {
  asOf: string;
  periodEnd: string;
  positions: readonly WeeklyPosition[];
  movers: readonly { investmentNumber: string }[];
  staleValuations: readonly { investmentNumber: string }[];
  /**
   * A notice names a position, or is read through a commitment (a fund commitment, or a
   * client's separate account) whose fund it then names.
   */
  capitalActivity: readonly {
    investmentNumber: string | null;
    commitmentId: string | null;
    sponsorFundName: string | null;
  }[];
}

/**
 * What a live deal or a move of the pipeline section names: its deal, and its sponsor when the
 * reader reads that sponsor (null otherwise, and the sponsor's name then says it is not visible).
 */
interface PipelineNamed {
  opportunityId: string;
  sponsorId: string | null;
}

/**
 * What an issue of version 2 reads of a report beyond version 1: every deal and sponsor the
 * pipeline section names (its live deals and its moves), and every position the schedule of
 * investments names under its vehicle.
 */
export interface WeeklyReportSourceV2 extends WeeklyReportSource {
  pipeline: {
    opportunities: readonly PipelineNamed[];
    moves: readonly PipelineNamed[];
  };
  schedule: readonly { lines: readonly { investmentNumber: string }[] }[];
}

/**
 * The notes an issue cites, in the order its content lists them. Their sentences are the
 * disclosure library's, each under a code of its own (WEEKLY_NOTE_LIBRARY_CODES of notes.ts).
 */
export const WEEKLY_NOTE_CODES = ['classification'] as const;
export type WeeklyNoteCode = (typeof WEEKLY_NOTE_CODES)[number];
/** One sentence per code, as the library cites it on the as-of date. */
export type WeeklyNotes = Readonly<Record<WeeklyNoteCode, string>>;

/** The words an issue's files print where a figure is not one to show. */
export interface WeeklyWords {
  /** What stands for a pooled IRR that is not meaningful, as the page shows it (docs/06). */
  irrNotMeaningful: string;
}

/**
 * `irr.displayShortPeriodAs` of config/definitions.json as an issue reads it: the one word the
 * page, the report's own footnote and the files say. Throws naming the key (rule 9).
 */
export function parseWeeklyWords(irrNotMeaningful: unknown): WeeklyWords {
  if (typeof irrNotMeaningful !== 'string' || irrNotMeaningful.trim() === '')
    throw new Error('config/definitions.json: irr.displayShortPeriodAs is missing or empty');
  return { irrNotMeaningful };
}

/** What an issue reads beside the report. */
export interface WeeklyContentSettings {
  notes: WeeklyNotes;
  words: WeeklyWords;
}

interface IssueContentOf<R extends WeeklyReportSource> {
  /** Every position the report names, by number. */
  lines: WeeklyPosition[];
  /**
   * Every commitment a notice of the report is read through, or names the fund of, by id. A
   * client's separate account follows its client, so whoever reads the issue reads every one
   * of them (SEC-5.2, SEC-5.4): a commitment adds no line, and the lines alone would not say.
   */
  commitments: string[];
  /**
   * The sentence of each note the issue's files print, as the disclosure library cited it on the
   * as-of date, under the issue's own code; the library's code and version are not kept here
   * (decision 0031, As built: Group E). The content hash covers every word a file prints (D5, D15).
   */
  notes: { code: WeeklyNoteCode; text: string }[];
  /**
   * The words the files print in place of a figure, as config worded them on the day of the
   * issue, so a file says what the page and the report's own footnote say, under the hash.
   */
  words: WeeklyWords;
  /** The report as its issuer read it; its positions are the lines. */
  report: Omit<R, 'positions'>;
}

/** An issue as version 1 kept it: no pipeline, no schedule and no opportunities. */
export interface WeeklyIssueContentV1<
  R extends WeeklyReportSource = WeeklyReportSource,
> extends IssueContentOf<R> {
  contentVersion: 1;
}

export interface WeeklyIssueContentV2<
  R extends WeeklyReportSource = WeeklyReportSource,
> extends IssueContentOf<R> {
  contentVersion: typeof WEEKLY_CONTENT_VERSION;
  /**
   * Every opportunity the report's pipeline names, by id: whoever reads the issue reads each
   * of them, so the wall on a deal is the wall on every issue that names it (SEC-5.3).
   */
  opportunities: string[];
  /**
   * Every sponsor whose name the pipeline carries, by id: whoever reads the issue reads each of
   * them, so the wall on a sponsor is the wall on every issue that names it (SEC-5.3). A deal
   * whose sponsor its issuer may not read names none.
   */
  sponsors: string[];
}

/** An issue's content of either version: every kept issue is read, shown and rendered as it was. */
export type WeeklyIssueContent<R extends WeeklyReportSource = WeeklyReportSource> =
  WeeklyIssueContentV1<R> | WeeklyIssueContentV2<R>;

/**
 * The commitments the notices of a report show something of: a notice that names no position
 * is read through its commitment, and one that names a fund shows what a commitment holds.
 */
function commitmentsNamed(notices: WeeklyReportSource['capitalActivity']): string[] {
  const named = new Set<string>();
  for (const notice of notices) {
    if (notice.investmentNumber !== null && notice.sponsorFundName === null) continue;
    if (notice.commitmentId === null)
      throw new Error(
        'the weekly report holds a notice that is read through a commitment it does not name',
      );
    named.add(notice.commitmentId);
  }
  return [...named].sort();
}

/** The opportunities a pipeline section names, once each, by id. */
function opportunitiesNamed(pipeline: WeeklyReportSourceV2['pipeline']): string[] {
  const named = new Set<string>();
  for (const { opportunityId } of [...pipeline.opportunities, ...pipeline.moves])
    named.add(opportunityId);
  return [...named].sort();
}

/** The sponsors a pipeline section names, once each, by id: none for a sponsor not visible. */
function sponsorsNamed(pipeline: WeeklyReportSourceV2['pipeline']): string[] {
  const named = new Set<string>();
  for (const { sponsorId } of [...pipeline.opportunities, ...pipeline.moves])
    if (sponsorId !== null) named.add(sponsorId);
  return [...named].sort();
}

/**
 * The content of an issue of one report. Throws when the report names a position it does not
 * list, or lists one twice: an issue whose lines missed a position would be read past its wall.
 * The same holds for a commitment a notice is read through: it is listed, or the issue is not made.
 * Every deal the pipeline names is listed under `opportunities`, and every sponsor it names
 * under `sponsors`, from the pipeline itself.
 */
export function buildWeeklyIssueContent<R extends WeeklyReportSourceV2>(
  report: R,
  settings: WeeklyContentSettings,
): WeeklyIssueContentV2<R> {
  const { positions, ...rest } = report;
  const listed = new Set<string>();
  for (const p of positions) {
    if (listed.has(p.ref)) throw new Error(`the weekly report lists ${p.ref} twice`);
    listed.add(p.ref);
  }
  const named = [
    ...report.movers,
    ...report.staleValuations,
    ...report.capitalActivity,
    ...report.schedule.flatMap((vehicle) => vehicle.lines),
  ];
  for (const { investmentNumber } of named)
    if (investmentNumber !== null && !listed.has(investmentNumber))
      throw new Error(
        `the weekly report names ${investmentNumber} and does not list it among its positions`,
      );
  return {
    contentVersion: WEEKLY_CONTENT_VERSION,
    lines: [...positions].sort((a, b) => compareText(a.ref, b.ref)),
    commitments: commitmentsNamed(report.capitalActivity),
    opportunities: opportunitiesNamed(report.pipeline),
    sponsors: sponsorsNamed(report.pipeline),
    notes: WEEKLY_NOTE_CODES.map((code) => ({ code, text: settings.notes[code] })),
    words: { irrNotMeaningful: settings.words.irrNotMeaningful },
    report: rest,
  };
}

/** The report an issue was made from, read back from its content. */
export function weeklyReportOf<R extends WeeklyReportSource>(content: WeeklyIssueContent<R>): R {
  // The content is the report with its positions moved under `lines`: putting them back is R.
  return { ...content.report, positions: content.lines } as unknown as R;
}

/** How many positions an issue holds: its lines held on the as-of date. */
export function positionsHeld(content: { lines: readonly { held: boolean }[] }): number {
  return content.lines.filter((line) => line.held).length;
}

/** A position as its reader reads it now: its number and the dates it is held between. */
export interface ReadablePosition {
  ref: string;
  /** The entry date, an ISO date. */
  entryDate: string;
  /** The exit date, an ISO date, or null while the position is held. */
  exitDate: string | null;
}

/**
 * Whether a position is held on a date: entered on or before it, and not exited by then. The
 * API's `heldOn` reads the same in SQL, so a reader's count and the report's lines agree.
 */
export function heldOnDate(
  position: Pick<ReadablePosition, 'entryDate' | 'exitDate'>,
  asOf: string,
): boolean {
  return position.entryDate <= asOf && (position.exitDate === null || position.exitDate > asOf);
}

/**
 * How many positions an issue holds, and of how many its reader can read on its as-of date:
 * counted when they read it, from the positions their own row-level security returns, never
 * from a count kept with the issue (decision 0031, D29 as amended; SEC-5.3). A reader reads
 * every position an issue holds, so its held lines are among them, counted once each even
 * where a position's dates were corrected since; a position they cannot read is never passed
 * in, so it is never counted. The API and the preview both count with this one rule.
 */
export function positionsReadableOf(
  content: { lines: readonly { ref: string; held: boolean }[]; report: { asOf: string } },
  readable: readonly ReadablePosition[],
): { held: number; readable: number } {
  const refs = new Set(content.lines.filter((line) => line.held).map((line) => line.ref));
  const held = refs.size;
  for (const position of readable)
    if (heldOnDate(position, content.report.asOf)) refs.add(position.ref);
  return { held, readable: refs.size };
}

/* ---- The pipeline section (decision 0031, As built: S38) ---- */

/** A move of a deal's stage as its history records it, on the day it was made where the portal is. */
export interface PipelineMove<S extends string = string> {
  on: string;
  fromStage: S | null;
  toStage: S;
}

/**
 * A deal as the pipeline section reads it: the record as its reader reads it now, and every
 * move of its stage history, oldest first. The history records the first stage as a move from
 * none to that stage, made when the deal is entered.
 */
export interface PipelineRecord<S extends string = string> {
  opportunityId: string;
  name: string;
  companyName: string;
  /** The sponsor's name as the reader reads it; the caller's word for one they may not. */
  sponsorName: string;
  /** The sponsor whose name the record carries; null for one the reader may not read. */
  sponsorId: string | null;
  /** The label of the deal type, never its code. */
  dealTypeLabel: string;
  /** The stage on record now. */
  stage: S;
  receivedDate: string;
  /** Null when no target commitment is recorded, never a zero. */
  targetCommitment: string | null;
  currency: string;
  /** The label of the pass reason on record now; null when none is. */
  passReasonLabel: string | null;
  /** The day a deal that was brought in as settled was decided; null when nobody said. */
  decidedOn?: string | null;
  moves: readonly PipelineMove<S>[];
}

export interface PipelineSettings<S extends string = string> {
  /** The report's as-of date: every stage is read at the end of it. */
  asOf: string;
  /** `reporting.pipelineActivityDays`: the moves listed are those of the days ending on the as-of date. */
  activityDays: number;
  /** The stages of a live deal in pipeline order; a deal in any other stage is settled. */
  liveStages: readonly S[];
  /** `pipeline.stageAgingDays`: how long a deal may sit in each live stage. */
  agingDays: Readonly<Record<string, number>>;
}

export interface WeeklyPipelineStage<S extends string = string> {
  stage: S;
  count: number;
  /** The recorded targets added up, one total per currency, by currency. */
  totals: { currency: string; total: string }[];
  /** The deals of the stage with no target recorded: in no total. */
  unrecorded: number;
}

export interface WeeklyPipelineLine<S extends string = string> {
  opportunityId: string;
  name: string;
  companyName: string;
  sponsorName: string;
  /** The sponsor the line names; null for one its reader may not read, whose name says so. */
  sponsorId: string | null;
  dealTypeLabel: string;
  stage: S;
  targetCommitment: string | null;
  currency: string;
  /** The day the deal entered its stage, and the days from then to the as-of date. */
  stageEnteredOn: string;
  daysInStage: number;
  /** The days config gives the stage, and whether the deal has sat in it longer. */
  agingDays: number;
  aging: boolean;
}

export interface WeeklyPipelineMove<S extends string = string> {
  opportunityId: string;
  name: string;
  companyName: string;
  sponsorName: string;
  sponsorId: string | null;
  fromStage: S | null;
  /** The stage the deal settled in. */
  toStage: S;
  movedOn: string;
  /**
   * The label of the reason for a pass; null for a close, and for a pass whose reason the
   * record no longer holds because the deal moved again after it.
   */
  passReason: string | null;
}

export interface WeeklyPipeline<S extends string = string> {
  activityDays: number;
  /** Every live stage in pipeline order. */
  stages: WeeklyPipelineStage<S>[];
  /** Every live deal on one line, by stage in pipeline order, then by name. */
  opportunities: WeeklyPipelineLine<S>[];
  /** The deals that settled in the days that end on the as-of date, by day, then by name. */
  moves: WeeklyPipelineMove<S>[];
}

/** The index of the last move made on or before a day, or -1 when there is none. */
function lastMoveBy(moves: readonly PipelineMove[], day: string): number {
  let found = -1;
  moves.forEach((move, index) => {
    if (compareIso(move.on, day) <= 0) found = index;
  });
  return found;
}

/**
 * The stage a deal was in at the end of a day, and the day it entered it: the last move of its
 * history made on or before that day. Before any move it is the stage it was received in, from
 * the day it was received: the stage the first move left (none for the row that enters the
 * first stage, so that stage), or the stage on record when it never moved. Nothing for a deal
 * received after the day: it was not in the pipeline yet.
 */
export function stageOnDate<S extends string>(
  record: PipelineRecord<S>,
  day: string,
): { stage: S; enteredOn: string } | null {
  if (compareIso(record.receivedDate, day) > 0) return null;
  const last = record.moves[lastMoveBy(record.moves, day)];
  if (last !== undefined) return { stage: last.toStage, enteredOn: last.on };
  const first = record.moves[0];
  return {
    stage: first === undefined ? record.stage : (first.fromStage ?? first.toStage),
    enteredOn: record.receivedDate,
  };
}

/** The recorded targets of some deals added up, one total per currency, never two together. */
function stageTotals(lines: readonly WeeklyPipelineLine[]): WeeklyPipelineStage['totals'] {
  const sums = new Map<string, Decimal>();
  for (const line of lines)
    if (line.targetCommitment !== null)
      sums.set(line.currency, (sums.get(line.currency) ?? ZERO).plus(D(line.targetCommitment)));
  return [...sums.entries()]
    .sort(([a], [b]) => compareText(a, b))
    .flatMap(([currency, sum]) => {
      const total = toDecimalString(sum);
      return total === null ? [] : [{ currency, total }];
    });
}

/**
 * The pipeline section: the deals as their reader reads them, each in the stage it was in on
 * the as-of date (stageOnDate). A deal received after that date is not in it. A live deal is a
 * line with its days in stage, against the aging config gives its stage; a deal settled in the
 * days of `activityDays` that end on the as-of date is a move, and one brought in as settled on a
 * day nobody said only when it was received in them. Every live stage is counted and
 * its recorded targets added up per currency; a target not recorded stays missing and is
 * counted as such. Throws for a live stage config gives no aging (rule 9).
 */
export function buildWeeklyPipeline<S extends string>(
  records: readonly PipelineRecord<S>[],
  settings: PipelineSettings<S>,
): WeeklyPipeline<S> {
  const { asOf, activityDays, liveStages, agingDays } = settings;
  const limits = new Map<S, number>();
  for (const stage of liveStages) {
    const days = agingDays[stage];
    if (days === undefined)
      throw new Error(
        `config/definitions.json: pipeline.stageAgingDays gives no days for ${stage}`,
      );
    limits.set(stage, days);
  }
  // The window's first day is the one after this: weekly issues a week apart tile it.
  const before = addDays(asOf, -activityDays);
  const lines: WeeklyPipelineLine<S>[] = [];
  const moves: WeeklyPipelineMove<S>[] = [];
  for (const record of records) {
    const on = stageOnDate(record, asOf);
    if (on === null) continue;
    const names = {
      opportunityId: record.opportunityId,
      name: record.name,
      companyName: record.companyName,
      sponsorName: record.sponsorName,
      sponsorId: record.sponsorId,
    };
    const limit = limits.get(on.stage);
    if (limit !== undefined) {
      const daysInStage = Math.max(0, daysBetween(on.enteredOn, asOf));
      lines.push({
        ...names,
        dealTypeLabel: record.dealTypeLabel,
        stage: on.stage,
        targetCommitment: record.targetCommitment,
        currency: record.currency,
        stageEnteredOn: on.enteredOn,
        daysInStage,
        agingDays: limit,
        aging: daysInStage > limit,
      });
      continue;
    }
    if (compareIso(on.enteredOn, before) <= 0) continue;
    const index = lastMoveBy(record.moves, asOf);
    const fromStage = record.moves[index]?.fromStage ?? null;
    // Brought in as settled: by then it was. Where nobody said since when, it is of these days only
    // when it came to us in them.
    const isDated = fromStage !== null || (record.decidedOn ?? null) !== null;
    if (!isDated && compareIso(record.receivedDate, before) <= 0) continue;
    // The reason on record is this settlement's only while no move has come after it.
    const current = index === record.moves.length - 1;
    moves.push({
      ...names,
      fromStage,
      toStage: on.stage,
      movedOn: on.enteredOn,
      passReason: current ? record.passReasonLabel : null,
    });
  }
  const rank = (stage: S): number => liveStages.indexOf(stage);
  lines.sort(
    (a, b) =>
      rank(a.stage) - rank(b.stage) ||
      compareText(a.name, b.name) ||
      compareText(a.opportunityId, b.opportunityId),
  );
  moves.sort(
    (a, b) =>
      compareIso(a.movedOn, b.movedOn) ||
      compareText(a.name, b.name) ||
      compareText(a.opportunityId, b.opportunityId),
  );
  return {
    activityDays,
    stages: liveStages.map((stage) => {
      const inStage = lines.filter((line) => line.stage === stage);
      return {
        stage,
        count: inStage.length,
        totals: stageTotals(inStage),
        unrecorded: inStage.filter((line) => line.targetCommitment === null).length,
      };
    }),
    opportunities: lines,
    moves,
  };
}

/* ---- The schedule of investments (decision 0031, As built: S38) ---- */

/**
 * The schedule of investments: the line of each position held, under its vehicle, the vehicles
 * in the order given (byVehicle's) and the positions of each by number. A line's figures are the
 * position's own results as given: nothing is worked out again here. Throws for a line under a
 * vehicle not given, and for a vehicle given that holds no line, so the schedule and byVehicle
 * hold the same vehicles.
 */
export function buildWeeklySchedule<L extends { vehicleId: string; investmentNumber: string }>(
  vehicles: readonly { vehicleId: string; vehicleName: string }[],
  lines: readonly L[],
): { vehicleId: string; vehicleName: string; lines: Omit<L, 'vehicleId'>[] }[] {
  const held = new Map<string, Omit<L, 'vehicleId'>[]>(vehicles.map((v) => [v.vehicleId, []]));
  const byNumber = [...lines].sort((a, b) => compareText(a.investmentNumber, b.investmentNumber));
  for (const line of byNumber) {
    const set = held.get(line.vehicleId);
    if (set === undefined)
      throw new Error(
        `the weekly report holds ${line.investmentNumber} under a vehicle it does not list`,
      );
    const { vehicleId: _vehicleId, ...rest } = line;
    set.push(rest);
  }
  return vehicles.map((v) => {
    const set = held.get(v.vehicleId) ?? [];
    if (set.length === 0)
      throw new Error(
        `the weekly report lists ${v.vehicleName} among its vehicles and holds no position in it`,
      );
    return { vehicleId: v.vehicleId, vehicleName: v.vehicleName, lines: set };
  });
}

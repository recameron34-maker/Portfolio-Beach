import {
  addDays,
  alignedQuarterEnd,
  dateWords,
  daysBetween,
  latestQuarterEndOnOrBefore,
  nextQuarterEnd,
  quarterWords,
} from '@pb/calc';
import { FUND_COMMITMENT_DEAL_TYPE } from './controls-suggestion.js';

/*
 * What a quarter waits for from the managers, and what of it has come (docs/04 M3, docs/18
 * section 6, decision 0041 D32). A quarter opens by itself: from the day after it ends there is a
 * line for every position and every commitment held on its last day, worked out when it is read, so
 * nobody has to start it and a position added late has its line too. What is on file answers a
 * line whichever came first, and figures on record without a paper answer it as well.
 *
 * The API (apps/api/src/documents) reads the rule over the database and the preview over its
 * session, so Expected documents, Monitoring, the position, My work and the calendar say the same.
 * Plain data in, plain data out: no database and no clock. It works out no figure of docs/08.
 */

/** The papers a manager sends that somebody waits for. */
export const EXPECTED_DOC_TYPES = {
  /** What a company, or the borrower of a loan, reports for a quarter. */
  quarterlyFinancials: 'doc_type.quarterly_financials',
  /** Our account in a fund, one for each commitment of ours. */
  capitalAccountStatement: 'doc_type.capital_account_statement',
  /** What a fund sends once a year to everyone in it. */
  auditedFinancials: 'doc_type.audited_financials',
  /** Schedule K-1: once a year, for each vehicle of ours in the fund. */
  taxForm: 'doc_type.k1',
} as const;

/* ---- The settings (config/definitions.json `documents`) ---- */

/** Days after a quarter ends, and after the last quarter of a year. */
export interface ReportDays {
  quarter: number;
  yearEnd: number;
}

/** What the rule reads of config/definitions.json `documents`, by the names it has there. */
export interface ExpectedSettings {
  /** A company's or a borrower's report. */
  expectedDueDaysAfterQuarterEnd: number;
  /** A fund's papers: a fund of funds waits for the reports of its own funds first. */
  fundReportDueDays: {
    fund: ReportDays;
    fundOfFunds: ReportDays;
    /** The strategies of a fund that holds funds. */
    fundOfFundsStrategies: readonly string[];
  };
  /** Days after the due date. */
  lateAfterDays: number;
  missingAfterDays: number;
  /** How many of a manager's last papers say when it usually sends, and how many that takes. */
  usualArrival: { ofLast: number; atLeast: number };
}

/* ---- Which quarters are followed ---- */

/** The quarter that was over the day before: a quarter is asked for from the day after it ends. */
const endedBefore = (day: string): string => latestQuarterEndOnOrBefore(addDays(day, -1));

/**
 * The quarters whose papers are asked for on a day, the oldest first: every one from the quarter
 * that was last when the book was begun (`bookFrom`, the day its first position or commitment was
 * recorded; null while there is none), and the older ones somebody opened.
 */
export function quartersFollowed(
  asOf: string,
  bookFrom: string | null,
  opened: readonly string[],
): string[] {
  const quarters = new Set(opened);
  if (bookFrom !== null) {
    const last = endedBefore(asOf);
    for (
      let quarter = endedBefore(bookFrom < asOf ? bookFrom : asOf);
      quarter <= last;
      quarter = nextQuarterEnd(quarter)
    )
      quarters.add(quarter);
  }
  return [...quarters].toSorted();
}

/* ---- What a quarter waits for ---- */

/** A position as the rule reads it: also one that is sold, so that its commitment is not asked for. */
export interface ExpectedPosition {
  id: string;
  dealType: string;
  companyId: string;
  vehicleId: string;
  sponsorFundId: string | null;
  /** The strategy of that fund, for a fund position no commitment names. */
  sponsorFundStrategy: string | null;
  entryDate: string;
  exitDate: string | null;
}

export interface ExpectedCommitment {
  id: string;
  vehicleId: string;
  sponsorFundId: string;
  /** The strategy of the fund, which says whether it is a fund of funds. */
  strategy: string | null;
  /** The position that carries its value, if there is one. */
  positionId: string | null;
  commitmentDate: string;
}

export interface ExpectedBook {
  positions: readonly ExpectedPosition[];
  commitments: readonly ExpectedCommitment[];
}

/** The record a paper comes from: one of the three, and for a tax form the vehicle of ours it is for. */
export interface ExpectedSource {
  investmentId: string | null;
  commitmentId: string | null;
  sponsorFundId: string | null;
  vehicleId: string | null;
}

/** One paper a quarter waits for. */
export interface ExpectedLine {
  /** What it is, in one text: the same line has the same key in every answer. */
  key: string;
  quarterEnd: string;
  docType: string;
  dueDate: string;
  source: ExpectedSource;
  /** The position it is about; null for a commitment without one, and for what a fund sends to all. */
  positionId: string | null;
  /** The fund that sends it; null for the report of a company. */
  fundId: string | null;
  /** The vehicle of ours it is for; null for what a fund sends to all. */
  vehicleId: string | null;
}

const isYearEnd = (quarterEnd: string): boolean => quarterEnd.endsWith('-12-31');

/** The days a report may take: the last quarter of a year has its own. */
export const reportDaysFor = (quarterEnd: string, { quarter, yearEnd }: ReportDays): number =>
  isYearEnd(quarterEnd) ? yearEnd : quarter;

/** Days after the quarter end until a fund's papers are due, by the kind of the fund. */
export function fundDueDays(
  strategy: string | null,
  quarterEnd: string,
  { fundReportDueDays: days }: Pick<ExpectedSettings, 'fundReportDueDays'>,
): number {
  return reportDaysFor(
    quarterEnd,
    strategy !== null && days.fundOfFundsStrategies.includes(strategy)
      ? days.fundOfFunds
      : days.fund,
  );
}

const NO_SOURCE: ExpectedSource = {
  investmentId: null,
  commitmentId: null,
  sponsorFundId: null,
  vehicleId: null,
};

/** The key of a line: its paper, its record and its quarter. What is kept about a line is found by it. */
export function expectedLineKey(
  docType: string,
  source: ExpectedSource,
  quarterEnd: string,
): string {
  const record =
    source.investmentId !== null
      ? `i:${source.investmentId}`
      : source.commitmentId !== null
        ? `c:${source.commitmentId}`
        : `f:${source.sponsorFundId ?? ''}:${source.vehicleId ?? ''}`;
  return `${docType}|${record}|${quarterEnd}`;
}

const heldOn = (
  { entryDate, exitDate }: Pick<ExpectedPosition, 'entryDate' | 'exitDate'>,
  day: string,
): boolean => entryDate <= day && (exitDate === null || exitDate > day);

/**
 * What a quarter waits for, over the positions and commitments the caller gives:
 * - the report of the company, or of the borrower of a loan, for each position held on its last day;
 * - a capital account statement for each commitment of ours: while its position is held, or, for one
 *   without a position, from the day it was made. A fund position no commitment names has one too;
 * - after the last quarter of a year, the audited accounts of each fund we are committed to, once,
 *   and a tax form for each vehicle of ours in it.
 * A co-investment is held through a vehicle of the sponsor that is not on record, so no tax form is
 * asked for it: the record cannot say whom to ask.
 */
export function expectedLines(
  quarterEnd: string,
  { positions, commitments }: ExpectedBook,
  settings: ExpectedSettings,
): ExpectedLine[] {
  const line = (
    docType: string,
    dueDays: number,
    source: Partial<ExpectedSource>,
    about: Pick<ExpectedLine, 'positionId' | 'fundId' | 'vehicleId'>,
  ): ExpectedLine => {
    const from = { ...NO_SOURCE, ...source };
    return {
      key: expectedLineKey(docType, from, quarterEnd),
      quarterEnd,
      docType,
      dueDate: addDays(quarterEnd, dueDays),
      source: from,
      ...about,
    };
  };

  const byId = new Map(positions.map((position) => [position.id, position]));
  const strategies = new Map(
    commitments.map(({ sponsorFundId, strategy }) => [sponsorFundId, strategy]),
  );
  const named = new Set(commitments.map(({ positionId }) => positionId));
  const held = positions.filter((position) => heldOn(position, quarterEnd));
  const isFund = ({ dealType }: ExpectedPosition): boolean =>
    dealType === FUND_COMMITMENT_DEAL_TYPE;

  const reports = held
    .filter((position) => !isFund(position))
    .map(({ id, vehicleId }) =>
      line(
        EXPECTED_DOC_TYPES.quarterlyFinancials,
        settings.expectedDueDaysAfterQuarterEnd,
        { investmentId: id },
        { positionId: id, fundId: null, vehicleId },
      ),
    );

  const running = commitments.filter(({ positionId, commitmentDate }) => {
    if (positionId === null) return commitmentDate <= quarterEnd;
    const position = byId.get(positionId);
    return position !== undefined && heldOn(position, quarterEnd);
  });
  const statements = [
    ...running.map(({ id, positionId, sponsorFundId, strategy, vehicleId }) =>
      line(
        EXPECTED_DOC_TYPES.capitalAccountStatement,
        fundDueDays(strategy, quarterEnd, settings),
        { commitmentId: id },
        { positionId, fundId: sponsorFundId, vehicleId },
      ),
    ),
    ...held
      .filter((position) => isFund(position) && !named.has(position.id))
      .map(({ id, sponsorFundId, sponsorFundStrategy, vehicleId }) =>
        line(
          EXPECTED_DOC_TYPES.capitalAccountStatement,
          fundDueDays(sponsorFundStrategy, quarterEnd, settings),
          { investmentId: id },
          { positionId: id, fundId: sponsorFundId, vehicleId },
        ),
      ),
  ];
  if (!isYearEnd(quarterEnd)) return [...reports, ...statements];

  const yearly = [...new Set(running.map(({ sponsorFundId }) => sponsorFundId))].flatMap(
    (fundId) => {
      const days = fundDueDays(strategies.get(fundId) ?? null, quarterEnd, settings);
      const ofFund = running.filter(({ sponsorFundId }) => sponsorFundId === fundId);
      return [
        line(
          EXPECTED_DOC_TYPES.auditedFinancials,
          days,
          { sponsorFundId: fundId },
          { positionId: null, fundId, vehicleId: null },
        ),
        ...[...new Set(ofFund.map(({ vehicleId }) => vehicleId))].map((vehicleId) => {
          const ours = ofFund.filter((commitment) => commitment.vehicleId === vehicleId);
          return line(
            EXPECTED_DOC_TYPES.taxForm,
            days,
            { sponsorFundId: fundId, vehicleId },
            {
              positionId: ours.length === 1 ? (ours[0]?.positionId ?? null) : null,
              fundId,
              vehicleId,
            },
          );
        }),
      ];
    },
  );
  return [...reports, ...statements, ...yearly];
}

/** Four numbers of 32 bits out of a text, each depending on every letter of it. */
function mixed(text: string): [number, number, number, number] {
  let [a, b, c, d] = [1779033703, 3144134277, 1013904242, 2773480762];
  for (let i = 0; i < text.length; i += 1) {
    const letter = text.charCodeAt(i);
    a = b ^ Math.imul(a ^ letter, 597399067);
    b = c ^ Math.imul(b ^ letter, 2869860233);
    c = d ^ Math.imul(c ^ letter, 951274213);
    d = a ^ Math.imul(d ^ letter, 2716044179);
  }
  a = Math.imul(c ^ (a >>> 18), 597399067);
  b = Math.imul(d ^ (b >>> 22), 2869860233);
  c = Math.imul(a ^ (c >>> 17), 951274213);
  d = Math.imul(b ^ (d >>> 19), 2716044179);
  return [(a ^ b ^ c ^ d) >>> 0, (b ^ a) >>> 0, (c ^ a) >>> 0, (d ^ a) >>> 0];
}

/**
 * The id of a line: a uuid of the kind an application makes for itself (version 8), out of the key
 * alone, so a line nobody stored is the same row in every answer. It names a row and guards
 * nothing.
 */
export function expectedLineId(key: string): string {
  const hex = mixed(key)
    .map((part) => part.toString(16).padStart(8, '0'))
    .join('');
  const variant = ((Number.parseInt(hex.charAt(16), 16) & 3) | 8).toString(16);
  return [
    hex.slice(0, 8),
    hex.slice(8, 12),
    `8${hex.slice(13, 16)}`,
    `${variant}${hex.slice(17, 20)}`,
    hex.slice(20),
  ].join('-');
}

/* ---- What of it has come ---- */

/**
 * Something on record that can answer a line: a classified document, or approved figures or an
 * approved statement, with the document they were read from if there is one.
 */
export interface OnFile {
  docType: string;
  periodEnd: string;
  investmentId: string | null;
  commitmentId: string | null;
  sponsorFundId: string | null;
  documentId: string | null;
  /** The day the document came; for figures on record without one, the day they were approved. */
  receivedOn: string;
}

export interface Receipt {
  documentId: string | null;
  receivedOn: string;
  /** The paper names the fund, more than one account of ours is waited for, and it does not say whose it is. */
  fundOnly: boolean;
}

/**
 * What answers each line, by its key; a line nothing answers is not there. The callers list what is
 * on file in the order it was added, and the first that fits counts. A line is answered by, in turn:
 * a paper about its own record, or the figures on record for it; for a company several of our
 * vehicles hold, the one report it sends, filed for another of them; and a fund's paper that does
 * not say whose account it is, unless it was read since and is known to be another's. A period end
 * a few days before the quarter end reports for that quarter.
 */
export function receiptsOf(
  lines: readonly ExpectedLine[],
  onFile: readonly OnFile[],
  { positions }: Pick<ExpectedBook, 'positions'>,
  toleranceDays: number,
): Map<string, Receipt> {
  const at = (docType: string, record: string, quarterEnd: string): string =>
    `${docType}|${record}|${quarterEnd}`;
  const companyOf = new Map(positions.map(({ id, companyId }) => [id, companyId]));
  const known = new Set(
    onFile.flatMap(({ commitmentId, investmentId, documentId }) =>
      documentId !== null && (commitmentId !== null || investmentId !== null) ? [documentId] : [],
    ),
  );

  const found = new Map<string, OnFile>();
  const put = (key: string, one: OnFile): void => {
    const before = found.get(key);
    // A paper says more than the figures it holds: it can be opened.
    if (before === undefined || (before.documentId === null && one.documentId !== null))
      found.set(key, one);
  };
  for (const one of onFile) {
    const { docType, investmentId, commitmentId, sponsorFundId, documentId } = one;
    const quarterEnd = alignedQuarterEnd(one.periodEnd, toleranceDays);
    if (investmentId !== null) {
      put(at(docType, `i:${investmentId}`, quarterEnd), one);
      const company = companyOf.get(investmentId);
      if (company !== undefined && docType === EXPECTED_DOC_TYPES.quarterlyFinancials)
        put(at(docType, `company:${company}`, quarterEnd), one);
    }
    if (commitmentId !== null) put(at(docType, `c:${commitmentId}`, quarterEnd), one);
    if (
      sponsorFundId !== null &&
      investmentId === null &&
      commitmentId === null &&
      (documentId === null || !known.has(documentId))
    )
      put(at(docType, `f:${sponsorFundId}`, quarterEnd), one);
  }

  const own = ({ docType, quarterEnd, source, positionId }: ExpectedLine): OnFile | undefined => {
    const records = [
      source.commitmentId === null ? null : `c:${source.commitmentId}`,
      positionId === null ? null : `i:${positionId}`,
    ];
    const papers = records.flatMap((record) =>
      record === null ? [] : (found.get(at(docType, record, quarterEnd)) ?? []),
    );
    if (papers.length > 0) return papers.find(({ documentId }) => documentId !== null) ?? papers[0];
    const company = positionId === null ? undefined : companyOf.get(positionId);
    return company === undefined
      ? undefined
      : found.get(at(docType, `company:${company}`, quarterEnd));
  };

  const waiting = (line: ExpectedLine): string =>
    `${line.docType}|${line.fundId ?? ''}|${line.quarterEnd}`;
  const asked = new Map<string, number>();
  for (const line of lines) asked.set(waiting(line), (asked.get(waiting(line)) ?? 0) + 1);

  const receipts = new Map<string, Receipt>();
  for (const line of lines) {
    const paper = own(line);
    const ofFund =
      paper !== undefined || line.fundId === null
        ? undefined
        : found.get(at(line.docType, `f:${line.fundId}`, line.quarterEnd));
    const answer = paper ?? ofFund;
    if (answer === undefined) continue;
    receipts.set(line.key, {
      documentId: answer.documentId,
      receivedOn: answer.receivedOn,
      fundOnly: ofFund !== undefined && (asked.get(waiting(line)) ?? 0) > 1,
    });
  }
  return receipts;
}

export type ExpectedStatus = 'expected' | 'received' | 'late' | 'missing';

/** A paper somebody has to ask for. */
export const isLate = (status: string): boolean => status === 'late' || status === 'missing';

/**
 * How a line stands on a day: received once something answers it; otherwise expected until
 * `lateAfterDays` past the due date, late until `missingAfterDays` past it, and missing after that.
 * The age is in whole days from the due date: to the day it was answered, or to the day asked.
 */
export function expectedStanding(
  dueDate: string,
  receipt: Receipt | null,
  asOf: string,
  settings: Pick<ExpectedSettings, 'lateAfterDays' | 'missingAfterDays'>,
): { status: ExpectedStatus; ageDays: number } {
  const ageDays = daysBetween(dueDate, receipt?.receivedOn ?? asOf);
  if (receipt !== null) return { status: 'received', ageDays };
  if (ageDays <= settings.lateAfterDays) return { status: 'expected', ageDays };
  return { status: ageDays <= settings.missingAfterDays ? 'late' : 'missing', ageDays };
}

/* ---- When a manager usually sends ---- */

/** A paper that came: from which manager and record, for which quarter and on which day. */
export interface Arrival {
  sponsorId: string;
  docType: string;
  /** The record it is from, so that a paper sent twice counts once. */
  from: string;
  quarterEnd: string;
  receivedOn: string;
  /** The days it was due after. */
  dueDays: number;
}

export interface UsualArrivals {
  /** Days after the quarter end by which half of the last ones had come; null when too few are on record. */
  get(sponsorId: string, docType: string): number | null;
}

/**
 * When each manager usually sends each kind of paper: the middle one of its last `ofLast` arrivals,
 * once there are `atLeast` of them. A paper that came so late that it was missing by then says
 * nothing of a habit: it was most likely only added here years after it was sent.
 */
export function usualArrivals(
  arrivals: readonly Arrival[],
  { missingAfterDays, usualArrival }: Pick<ExpectedSettings, 'missingAfterDays' | 'usualArrival'>,
): UsualArrivals {
  const first = new Map<string, { group: string; quarterEnd: string; days: number }>();
  for (const { sponsorId, docType, from, quarterEnd, receivedOn, dueDays } of arrivals) {
    const days = daysBetween(quarterEnd, receivedOn);
    if (days < 0 || days > dueDays + missingAfterDays) continue;
    const key = `${docType}|${from}|${quarterEnd}`;
    const before = first.get(key);
    if (before === undefined || days < before.days)
      first.set(key, { group: `${sponsorId}|${docType}`, quarterEnd, days });
  }
  const groups = new Map<string, { quarterEnd: string; days: number }[]>();
  for (const { group, ...one } of first.values()) {
    const list = groups.get(group);
    if (list === undefined) groups.set(group, [one]);
    else list.push(one);
  }
  const usual = new Map<string, number>();
  for (const [group, all] of groups) {
    const last = all
      .toSorted((a, b) =>
        a.quarterEnd === b.quarterEnd ? a.days - b.days : a.quarterEnd < b.quarterEnd ? 1 : -1,
      )
      .slice(0, usualArrival.ofLast)
      .map(({ days }) => days)
      .toSorted((a, b) => a - b);
    const middle = last[Math.floor(last.length / 2)];
    if (middle !== undefined && last.length >= usualArrival.atLeast) usual.set(group, middle);
  }
  return { get: (sponsorId, docType) => usual.get(`${sponsorId}|${docType}`) ?? null };
}

/** The day a paper usually comes; null when that is not known. */
export const usualDay = (quarterEnd: string, days: number | null): string | null =>
  days === null ? null : addDays(quarterEnd, days);

/* ---- The rows ---- */

/** A position with the names a line about it is shown by. */
export interface NamedPosition extends ExpectedPosition {
  investmentNumber: string;
  companyName: string;
  vehicleName: string;
  sponsorFundName: string | null;
  sponsorId: string;
  sponsorName: string;
}

export interface NamedCommitment extends ExpectedCommitment {
  vehicleName: string;
  sponsorFundName: string;
  sponsorId: string;
  sponsorName: string;
}

/** That somebody asked for a paper: the last time, and who. */
export interface Reminded {
  on: string;
  by: string;
}

/** The record as one reader sees it: nothing past their walls and their clients is in it. */
export interface ExpectedRecord {
  positions: readonly NamedPosition[];
  commitments: readonly NamedCommitment[];
  /** The classified documents, in the order they were added. */
  papers: readonly OnFile[];
  /** The approved figures and statements, in the order they were added. */
  figures: readonly OnFile[];
  /** By the key of the line that was asked for. */
  reminded: ReadonlyMap<string, Reminded>;
}

/** A line as a page shows it, by the names of the contract (expectedDocument), and its record. */
export interface ExpectedRow {
  source: ExpectedSource;
  row: {
    id: string;
    investmentId: string | null;
    investmentNumber: string | null;
    companyName: string | null;
    sponsorFundId: string | null;
    sponsorFundName: string | null;
    commitmentId: string | null;
    vehicleId: string | null;
    vehicleName: string | null;
    sponsorId: string;
    sponsorName: string;
    periodEnd: string;
    docType: string;
    dueDate: string;
    receivedDocumentId: string | null;
    receivedOn: string | null;
    fundOnly: boolean;
    status: ExpectedStatus;
    ageDays: number;
    usualOn: string | null;
    reminded: Reminded | null;
  };
}

/** When each manager usually sends, from every paper on file that comes from one of its records. */
function habitsOf(
  { positions, commitments, papers }: ExpectedRecord,
  settings: ExpectedSettings,
  toleranceDays: number,
): UsualArrivals {
  const position = new Map(positions.map((one) => [one.id, one]));
  const fund = new Map(commitments.map((one) => [one.sponsorFundId, one]));
  return usualArrivals(
    papers.flatMap(({ docType, periodEnd, investmentId, sponsorFundId, receivedOn }) => {
      const about = position.get(investmentId ?? '');
      const sender = fund.get(sponsorFundId ?? '');
      const from = about ?? sender;
      if (from === undefined) return [];
      const quarterEnd = alignedQuarterEnd(periodEnd, toleranceDays);
      const strategy = about?.sponsorFundStrategy ?? sender?.strategy ?? null;
      return [
        {
          sponsorId: from.sponsorId,
          docType,
          from: about?.id ?? from.sponsorFundId ?? '',
          quarterEnd,
          receivedOn,
          dueDays:
            docType === EXPECTED_DOC_TYPES.quarterlyFinancials
              ? settings.expectedDueDaysAfterQuarterEnd
              : fundDueDays(strategy, quarterEnd, settings),
        },
      ];
    }),
    settings,
  );
}

/** Newest due date first, then by id: the order of the list and of its pages. */
const newestFirst = ({ row: a }: ExpectedRow, { row: b }: ExpectedRow): number => {
  const [one, other] = [`${a.dueDate}|${a.id}`, `${b.dueDate}|${b.id}`];
  return one === other ? 0 : one < other ? 1 : -1;
};

/** What the quarters given wait for, each line as it stands on a day, the newest due date first. */
export function expectedRows(
  record: ExpectedRecord,
  { asOf, quarters }: { asOf: string; quarters: readonly string[] },
  settings: ExpectedSettings,
  toleranceDays: number,
): ExpectedRow[] {
  const lines = quarters.flatMap((quarterEnd) => expectedLines(quarterEnd, record, settings));
  const receipts = receiptsOf(lines, [...record.papers, ...record.figures], record, toleranceDays);
  const usual = habitsOf(record, settings, toleranceDays);
  const positions = new Map(record.positions.map((one) => [one.id, one]));
  const commitments = new Map(record.commitments.map((one) => [one.id, one]));
  const funds = new Map(record.commitments.map((one) => [one.sponsorFundId, one]));
  const vehicles = new Map(
    [...record.commitments, ...record.positions].map((one) => [one.vehicleId, one.vehicleName]),
  );
  return lines
    .flatMap(({ key, source, ...line }): ExpectedRow[] => {
      const position = positions.get(line.positionId ?? '');
      const fund = commitments.get(source.commitmentId ?? '') ?? funds.get(line.fundId ?? '');
      const manager = fund ?? position;
      // Every line comes from a position or a commitment, and each names its manager.
      if (manager === undefined) return [];
      const receipt = receipts.get(key) ?? null;
      const fundName = fund?.sponsorFundName ?? position?.sponsorFundName ?? null;
      return [
        {
          source,
          row: {
            id: expectedLineId(key),
            investmentId: line.positionId,
            investmentNumber: position?.investmentNumber ?? null,
            companyName: position?.companyName ?? null,
            sponsorFundId: line.fundId,
            sponsorFundName: line.fundId === null ? null : fundName,
            commitmentId: source.commitmentId,
            vehicleId: line.vehicleId,
            vehicleName: vehicles.get(line.vehicleId ?? '') ?? null,
            sponsorId: manager.sponsorId,
            sponsorName: manager.sponsorName,
            periodEnd: line.quarterEnd,
            docType: line.docType,
            dueDate: line.dueDate,
            receivedDocumentId: receipt?.documentId ?? null,
            receivedOn: receipt?.receivedOn ?? null,
            fundOnly: receipt?.fundOnly ?? false,
            ...expectedStanding(line.dueDate, receipt, asOf, settings),
            usualOn: usualDay(line.quarterEnd, usual.get(manager.sponsorId, line.docType)),
            reminded: record.reminded.get(key) ?? null,
          },
        },
      ];
    })
    .toSorted(newestFirst);
}

/** The rows one position's page shows: its own, and for a fund position what its fund sends to all. */
export const rowsOfPosition = <R extends ExpectedRow['row']>(
  rows: readonly R[],
  { investmentId, fundId }: { investmentId: string; fundId: string | null },
): R[] =>
  rows.filter(
    (row) =>
      row.investmentId === investmentId ||
      (fundId !== null &&
        row.sponsorFundId === fundId &&
        row.investmentId === null &&
        row.commitmentId === null &&
        row.vehicleId === null),
  );

/** The row of each position's own paper: the report of its company or borrower, or its account. */
export const rowByPosition = <R extends ExpectedRow['row']>(rows: readonly R[]): Map<string, R> =>
  new Map(
    rows.flatMap((row) =>
      row.investmentId !== null &&
      (row.docType === EXPECTED_DOC_TYPES.quarterlyFinancials ||
        row.docType === EXPECTED_DOC_TYPES.capitalAccountStatement)
        ? [[row.investmentId, row] as const]
        : [],
    ),
  );

/** A row by the names its manager knows it by, for the reminder and for the list of what is late. */
export const paperOf = ({
  docType,
  periodEnd,
  dueDate,
  companyName,
  sponsorFundName,
  vehicleName,
}: Pick<
  ExpectedRow['row'],
  'docType' | 'periodEnd' | 'dueDate' | 'companyName' | 'sponsorFundName' | 'vehicleName'
>): ReminderLine => ({
  docType,
  quarterEnd: periodEnd,
  dueDate,
  company: companyName,
  fund: sponsorFundName,
  vehicle: vehicleName,
});

/** Where a paper stands among those of its manager: by the day it was due, its kind and its name. */
const placeAmongPapers = (line: ReminderLine): string =>
  `${line.dueDate}|${line.docType}|${paperWords(line)}`;
const inOrder = (one: string, other: string): number => (one === other ? 0 : one < other ? -1 : 1);

/** What is late, by the manager to ask: the one with the longest wait first, and so within each. */
export function lateByManager<R extends ExpectedRow['row']>(
  rows: readonly R[],
): { sponsorId: string; sponsorName: string; items: R[] }[] {
  const managers = new Map<string, { sponsorId: string; sponsorName: string; items: R[] }>();
  const late = rows
    .filter(({ status }) => isLate(status))
    .map((row) => ({
      row,
      at: `${row.dueDate}|${row.sponsorName}|${placeAmongPapers(paperOf(row))}|${row.id}`,
    }))
    .toSorted((a, b) => inOrder(a.at, b.at));
  for (const { row } of late) {
    const { sponsorId, sponsorName } = row;
    const manager = managers.get(sponsorId);
    if (manager === undefined) managers.set(sponsorId, { sponsorId, sponsorName, items: [row] });
    else manager.items.push(row);
  }
  return [...managers.values()];
}

/** Why a reminder is not recorded, in the words of the API and of the preview. */
export const REMINDER_REFUSALS = {
  notLate:
    'Some of these documents are not late any more, or are not from this manager. Open the list again.',
  notSentYet: 'A reminder is recorded once it was sent.',
  dayAhead: 'This day has not come yet',
  noContact: 'No such contact of this manager.',
  chooseContact: 'Choose a contact of this manager, or none',
} as const;

/* ---- The text a person sends ---- */

/** A paper to ask for, by the names on record; a name that is not there is left out of the text. */
export interface ReminderLine {
  docType: string;
  quarterEnd: string;
  dueDate: string;
  company: string | null;
  fund: string | null;
  vehicle: string | null;
}

const year = (quarterEnd: string): string => quarterEnd.slice(0, 4);
const after = (word: string, name: string | null): string =>
  name === null ? '' : ` ${word} ${name}`;

/** "Quarterly report of Trial Cedar Holdings for Q3 2026": a paper as its manager knows it. */
export function paperWords({
  docType,
  quarterEnd,
  company,
  fund,
  vehicle,
}: Omit<ReminderLine, 'dueDate'>): string {
  switch (docType) {
    case EXPECTED_DOC_TYPES.capitalAccountStatement:
      return `Capital account statement${after('of', vehicle)}${after('in', fund)} as of ${dateWords(quarterEnd)}`;
    case EXPECTED_DOC_TYPES.auditedFinancials:
      return `Audited accounts${after('of', fund)} for ${year(quarterEnd)}`;
    case EXPECTED_DOC_TYPES.taxForm:
      return `Tax form (Schedule K-1)${after('of', vehicle)}${after('from', fund)} for ${year(quarterEnd)}`;
    default:
      return `Quarterly report${after('of', company)} for ${quarterWords(quarterEnd)}`;
  }
}

/**
 * The reminder to a manager, made of fixed sentences and the names, periods and days on record, with
 * no amount. A vehicle is named because the manager keeps our account under its name. The app sends
 * nothing: a person copies it, or opens it in their own mail.
 */
export function reminderText({
  to,
  from,
  lines,
}: {
  /** The contact's name; null writes to nobody by name. */
  to: string | null;
  from: string;
  lines: readonly ReminderLine[];
}): { subject: string; body: string } {
  const papers = lines
    .map((line) => ({
      words: paperWords(line),
      due: dateWords(line.dueDate),
      at: placeAmongPapers(line),
    }))
    .toSorted((a, b) => inOrder(a.at, b.at));
  const [one] = papers;
  const single = papers.length === 1;
  return {
    subject:
      single && one !== undefined
        ? one.words
        : `${String(papers.length)} documents we are waiting for`,
    body: [
      to === null ? 'Hello,' : `Dear ${to},`,
      '',
      single
        ? 'We have not received this document yet:'
        : 'We have not received these documents yet:',
      '',
      ...papers.map(({ words, due }) => `- ${words}, due ${due}`),
      '',
      single
        ? 'Please send it, or tell us when we can expect it. If you have sent it already, please send it again.'
        : 'Please send them, or tell us when we can expect them. If you have sent them already, please send them again.',
      '',
      'Kind regards,',
      from,
    ].join('\n'),
  };
}

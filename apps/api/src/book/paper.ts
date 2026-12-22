import type { BookFinding, BookKind, BookSheet } from '@pb/contracts';
import { NAME_AT_HEAD } from '@pb/statements';
import { EXPECTED_DOC_TYPES, bookField } from '@pb/validation';
import { FLOW_OF_NOTICE } from '@pb/workflows';
import type { PaperFiling } from '../documents/documents.service.js';
import type { RecordLinks } from '../documents/link.js';
import type { DraftRow, Entity, Party, Position, Text } from './model.js';

/*
 * A paper added to the book is kept as the document it is (decision 0041, D10): a statement, a
 * notice or a report, filed for the position or the fund its rows are about, so the person who
 * approves its figures can open it and every figure names it (CLAUDE.md rule 6). Everyone signed
 * in reads a document unless it names a position behind a wall (docs/05 SEC-5.3), so one that
 * cannot be put behind the walls its rows stand behind is not kept, and neither is one about a
 * client's own account, which only those entitled to the client read (SEC-5.2). A workbook is
 * never kept: it may hold the figures of every vehicle, and no one position is what it is about.
 */

type SaidRow = Pick<DraftRow, 'kind' | 'values'>;
type AboutRow = Pick<DraftRow, 'holders' | 'subject'>;

const { capitalAccountStatement, quarterlyFinancials } = EXPECTED_DOC_TYPES;
const TYPE_OF: Readonly<Partial<Record<BookKind, string>>> = {
  statement: capitalAccountStatement,
  quarter: quarterlyFinancials,
  fund_holding: quarterlyFinancials,
};
/** The notices of money that comes to us. Every other one asks for money. */
export const PAID_TO_US: ReadonlySet<string> = new Set([
  'notice_type.distribution',
  'notice_type.equalization',
  'notice_type.interest_payment',
  'notice_type.principal_repayment',
]);

/** A notice is filed by the way its money goes: to us, or asked of us. */
function typeOf({ kind, values }: SaidRow): string {
  if (kind !== 'notice') return TYPE_OF[kind] ?? 'doc_type.other';
  return FLOW_OF_NOTICE[values.noticeType ?? '']?.sign === 1
    ? 'doc_type.distribution_notice'
    : 'doc_type.capital_call';
}

/** The day a paper's figures are for. A notice is for a payment, not for a period. */
const PERIOD_OF: Readonly<Partial<Record<BookKind, string>>> = {
  statement: 'asOf',
  quarter: 'periodEnd',
  fund_holding: 'asOf',
};

/** What everything in a list has in common; null when it differs. */
const shared = <T>(all: readonly T[]): T | null =>
  new Set(all).size === 1 ? (all[0] ?? null) : null;

const NOWHERE: RecordLinks = { investmentId: null, sponsorFundId: null, sponsorId: null };

/** The records behind walls that rows are about, each with the position it is, if it is one. */
type BehindWalls = ReadonlyMap<string, Position | null>;

/**
 * What a file of papers is filed as, or null when it is not kept as a document. `there` says which
 * records are on record by now.
 */
export function filingOf(
  rows: readonly (SaidRow & AboutRow)[],
  behindWalls: BehindWalls,
  there: (record: Entity) => boolean,
): PaperFiling | null {
  const links = linksOf(rows, behindWalls, there);
  const [first] = rows;
  if (links === null || first === undefined) return null;
  const periods = rows.map(({ kind, values }) => values[PERIOD_OF[kind] ?? ''] ?? null);
  // A file of several papers is filed as the first of them, the one it opens with.
  return { docType: typeOf(first), periodEnd: shared(periods), links };
}

/**
 * Said of a paper that is not kept. Behind a wall nothing is said: the note is read by everyone
 * who opens the file, whoever may read its rows.
 */
export const notKept = (rows: readonly SaidRow[], behindWalls: BehindWalls): BookFinding[] =>
  rows.length === 0 || behindWalls.size > 0
    ? []
    : [
        {
          code: 'paper_not_kept',
          severity: 'note',
          message:
            'The file itself is not kept: it is about a client\u2019s own account, and everyone who signs in may open a document. Its figures are taken in like any others.',
          field: null,
          cell: null,
        },
      ];

function linksOf(
  rows: readonly AboutRow[],
  behindWalls: BehindWalls,
  there: (record: Entity) => boolean,
): RecordLinks | null {
  const holders = rows.flatMap((row) => row.holders);
  if (holders.some((holder) => holder.kind === 'commitment' && holder.client !== null)) return null;
  const idOf = (record: Party | null): Text =>
    record !== null && there(record) ? record.id : null;
  const ofPosition = (position: Position): RecordLinks => ({
    investmentId: position.id,
    sponsorFundId: idOf(position.fund),
    sponsorId: idOf(position.sponsor),
  });
  if (behindWalls.size > 0) {
    // One link holds one wall. The rows of a person outside it do not say which position it is.
    const [only = null] = behindWalls.values();
    return behindWalls.size === 1 && only !== null && there(only) ? ofPosition(only) : null;
  }
  // Our account in a fund belongs to the fund and to no position (decision 0023): that is what the
  // tracker of expected statements waits for.
  const funds = [
    ...holders.flatMap((holder) => (holder.kind === 'commitment' ? [holder.fund] : [])),
    ...rows.flatMap(({ subject }) => (subject?.kind === 'fund_holding' ? [subject.fund] : [])),
  ];
  const positions = holders.flatMap((holder) => (holder.kind === 'investment' ? [holder] : []));
  if (funds.length > 0) {
    const fund = positions.length === 0 ? shared(funds) : null;
    return fund === null
      ? NOWHERE
      : { investmentId: null, sponsorFundId: idOf(fund), sponsorId: idOf(fund.sponsor) };
  }
  // A company several of our vehicles hold has one report: it is filed for the first of them.
  if (shared(positions.map((position) => position.company)) === null) return NOWHERE;
  const [first] = positions
    .filter(there)
    .toSorted((a, b) => ((a.number ?? '') < (b.number ?? '') ? -1 : 1));
  return first === undefined ? NOWHERE : ofPosition(first);
}

/* ---- Whose name it is ---- */

/**
 * A paper that only shows a name at its head leaves open whose it is, until the name is one on
 * record: then the row is linked, and nothing is left to look at.
 */
export function nameIsKnown({ findings }: Pick<DraftRow, 'findings'>, field: string): void {
  const at = findings.findIndex((f) => f.code === NAME_AT_HEAD && f.field === field);
  if (at !== -1) findings.splice(at, 1);
}

/** The same for what is said once of a whole sheet, by the rows the reader is shown. */
export const withKnownNames = (
  sheets: readonly BookSheet[],
  rows: readonly Pick<DraftRow, 'sheet' | 'named'>[],
): BookSheet[] =>
  sheets.map((sheet) => {
    const own = rows.filter((row) => row.sheet === sheet.name);
    const known = (field: string | null): boolean =>
      own.length > 0 && own.every(({ named }) => named.get(field ?? '')?.onRecord === true);
    return {
      ...sheet,
      findings: sheet.findings.filter((f) => f.code !== NAME_AT_HEAD || !known(f.field)),
    };
  });

/* ---- Where on the paper ---- */

const PAGE = /^page (\d+)$/;
/** A name or a date says what a figure is about. The page to look at is the figure's. */
const BESIDE = new Set(['name', 'date', 'quarter_end', 'term', 'text', 'currency']);

/**
 * The page of a PDF the figures of a row stand on: the one that holds most of them, the first of
 * two that hold as many. Null for a row of a workbook.
 */
export function pageOf(kind: BookKind, cells: Readonly<Record<string, string>>): number | null {
  const pages = Object.entries(cells).flatMap(([key, cell]) => {
    const page = PAGE.exec(cell)?.[1];
    if (page === undefined) return [];
    return [{ page: Number(page), figure: !BESIDE.has(bookField(kind, key)?.type ?? 'text') }];
  });
  const figures = pages.filter(({ figure }) => figure);
  const counts = new Map<number, number>();
  for (const { page } of figures.length > 0 ? figures : pages)
    counts.set(page, (counts.get(page) ?? 0) + 1);
  const [most] = [...counts].toSorted(([a, n], [b, m]) => m - n || a - b);
  return most?.[0] ?? null;
}

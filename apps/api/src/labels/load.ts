import { and, eq, inArray, ne, sql } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import type { PgColumn } from 'drizzle-orm/pg-core';
import { bookScale, paperKind as paperKinds } from '@pb/contracts';
import type { BookKind, BookScale, PaperKind } from '@pb/contracts';
import { schema } from '@pb/db';
import type { Tx } from '@pb/db';
import type { ApprovedRow } from '@pb/statements';
import { pageOfPlace } from '@pb/validation';
import { z } from 'zod';
import type { NamedKind } from '../audit/records.js';
import { NOT_STATED } from '../book/model.js';
import type { Text } from '../book/model.js';
import { PAID_TO_US } from '../book/paper.js';
import { TARGET_ENTITY, inFull } from '../book/staged.js';
import type { StagedBookRow } from '../book/staged.js';
import { inChunks } from '../common/batch.js';

/*
 * The rows of papers that are on record, each with whose paper it is and what of it a person had to
 * give by hand (decision 0041 D41, docs/18 section 29). Whose it is, the record says that the row
 * wrote: the fund of the account, or whoever manages the investment. They are read as the person
 * who asks, or as the system where a label is tried on every paper of its manager.
 */

export interface Manager {
  id: string;
  name: string;
}
/** The file a row came in, as far as it takes to read it again. */
export interface PaperFile {
  id: string;
  fileName: string;
  /** SHA-256 of its bytes, by which the paper itself is kept; null for one nobody kept it of. */
  hash: Text;
  takenAt: Date;
  /** The unit the amounts of each of its sheets were read in. */
  scales: ReadonlyMap<string, BookScale>;
}
export interface PaperRow {
  id: string;
  file: PaperFile;
  paperKind: PaperKind;
  /** Null where the record does not say who manages it, or not to this person. */
  manager: Manager | null;
  approved: ApprovedRow;
  /** The fields a person gave: pointed at, typed, or put in another field than the reader did. */
  byHand: readonly string[];
}

/** The kinds of the book a paper gives rows of, and the kind of paper each stands for. */
const PAPER_OF: Readonly<Partial<Record<BookKind, PaperKind>>> = {
  statement: 'capital_account',
  quarter: 'company_report',
  fund_holding: 'fund_report',
};
const paperKindOf = (kind: BookKind, noticeType: Text | undefined): PaperKind | null =>
  kind === 'notice'
    ? PAID_TO_US.has(noticeType ?? '')
      ? 'distribution'
      : 'capital_call'
    : (PAPER_OF[kind] ?? null);
/** The kind of the book each kind of paper is a row of. */
export const BOOK_KIND_OF: Readonly<Record<PaperKind, BookKind>> = {
  capital_account: 'statement',
  capital_call: 'notice',
  distribution: 'notice',
  company_report: 'quarter',
  fund_report: 'fund_holding',
};

/** What the rows of papers of a kind write, or of any. */
const entitiesOf = (kind: PaperKind | undefined): NamedKind[] => [
  ...new Set(
    (kind === undefined ? paperKinds.options : [kind]).map(
      (one) => TARGET_ENTITY[BOOK_KIND_OF[one]],
    ),
  ),
];

/**
 * What has no page although nobody typed it: the currency of a paper that prints none, and the
 * client whose own account it is, whose name stands for the investor.
 */
const BESIDE_THE_PAGE: ReadonlySet<string> = new Set(['currency', 'client']);
/** Words of whoever approved it, or made of what else the paper says: nothing the reader missed. */
const SAID_OF_IT: ReadonlySet<string> = new Set(['note', 'commentary']);

/**
 * The fields of a row that a person gave. A row taken in before the reader said so shows it all the
 * same: what was typed has no page.
 */
function givenByHand({ payload }: StagedBookRow): string[] {
  const { values, cells, pointed = [], byHand = [] } = payload;
  const said = new Set([...pointed, ...byHand]);
  return Object.keys(values).filter(
    (field) =>
      !SAID_OF_IT.has(field) &&
      (values[field] ?? null) !== null &&
      (said.has(field) || (cells[field] === undefined && !BESIDE_THE_PAGE.has(field))),
  );
}

/** Of a row, the fields that came from its paper: read on a page, or given by a person. */
export const figuresOf = ({ approved: { values, cells }, byHand }: PaperRow): string[] =>
  Object.keys(values).filter(
    (field) =>
      !SAID_OF_IT.has(field) &&
      (byHand.includes(field) || pageOfPlace(cells[field] ?? '') !== null),
  );

interface Which {
  fileId?: string;
  managerId?: string;
  paperKind?: PaperKind;
}

/** Every row of a paper that is on record and that whoever is asking may read, the newest file first. */
export async function loadPaperRows(
  tx: Tx,
  { fileId, managerId, paperKind }: Which = {},
): Promise<PaperRow[]> {
  const { intakeRow: r, intakeFile: f, sponsor, sponsorFund } = schema;
  const { positionStatement, capitalNotice, quarterlyPerformance, fundHolding } = schema;
  const { investment, commitment } = schema;
  const writes = (entity: NamedKind, id: PgColumn): SQL | undefined =>
    and(eq(r.targetEntity, entity), eq(id, r.targetId));
  const first = (...columns: PgColumn[]): SQL => sql`coalesce(${sql.join(columns, sql`, `)})`;
  // A paper is a PDF: its rows have the words they were read from, or what a person gave beside a
  // picture. Those of the first versions have neither, and are known by the name of their file.
  const isOfPaper = sql`(jsonb_exists(${r.payload}, 'words') or jsonb_exists(${r.payload}, 'byHand')
    or lower(${f.fileName}) like '%.pdf')`;
  const found = await tx
    .select({
      id: r.id,
      fileId: f.id,
      fileName: f.fileName,
      takenAt: f.receivedAt,
      managerId: sponsor.id,
      manager: sponsor.name,
    })
    .from(r)
    .innerJoin(f, eq(f.id, r.intakeFileId))
    .leftJoin(positionStatement, writes('mon.position_statement', positionStatement.id))
    .leftJoin(capitalNotice, writes('mon.capital_notice', capitalNotice.id))
    .leftJoin(quarterlyPerformance, writes('mon.quarterly_performance', quarterlyPerformance.id))
    .leftJoin(fundHolding, writes('core.fund_holding', fundHolding.id))
    .leftJoin(
      investment,
      eq(
        investment.id,
        first(
          positionStatement.investmentId,
          capitalNotice.investmentId,
          quarterlyPerformance.investmentId,
        ),
      ),
    )
    .leftJoin(
      commitment,
      eq(commitment.id, first(positionStatement.commitmentId, capitalNotice.commitmentId)),
    )
    .leftJoin(
      sponsorFund,
      eq(sponsorFund.id, first(fundHolding.sponsorFundId, commitment.sponsorFundId)),
    )
    .leftJoin(
      sponsor,
      and(
        eq(sponsor.id, first(sponsorFund.sponsorId, investment.sponsorId)),
        ne(sponsor.name, NOT_STATED),
      ),
    )
    .where(
      and(
        eq(f.source, 'book'),
        eq(r.status, 'promoted'),
        isOfPaper,
        fileId === undefined ? undefined : eq(f.id, fileId),
        managerId === undefined ? undefined : eq(sponsor.id, managerId),
        // Asked before the rule that says who may read a row, so it is asked of these alone.
        inArray(r.targetEntity, entitiesOf(paperKind)),
      ),
    );
  if (found.length === 0) return [];
  const files = await filesOf(tx, found);
  const rows = new Map<string, StagedBookRow>();
  for (const ids of inChunks(found.map(({ id }) => id)))
    for (const row of await inFull(tx, inArray(r.id, ids))) rows.set(row.id, row);
  return found
    .flatMap(({ id, fileId: of, managerId: managedBy, manager }): PaperRow[] => {
      const [row, file] = [rows.get(id), files.get(of)];
      if (row === undefined || file === undefined) return [];
      const { kind, sheet, row: at, cells, places = {} } = row.payload;
      const values = Object.fromEntries(
        Object.entries(row.payload.values).flatMap(([key, value]) =>
          value === null ? [] : [[key, value]],
        ),
      );
      const isKind = paperKindOf(kind, values.noticeType);
      if (isKind === null || (paperKind !== undefined && isKind !== paperKind)) return [];
      const scale = file.scales.get(sheet);
      return [
        {
          id,
          file,
          paperKind: isKind,
          manager: managedBy === null || manager === null ? null : { id: managedBy, name: manager },
          approved: {
            ...{ sheet, row: at, kind, values, cells, places },
            ...(scale === undefined ? {} : { scale }),
          },
          byHand: givenByHand(row),
        },
      ];
    })
    .toSorted(
      (a, b) =>
        b.file.takenAt.getTime() - a.file.takenAt.getTime() ||
        (a.file.id < b.file.id ? -1 : a.file.id > b.file.id ? 1 : 0) ||
        a.approved.row - b.approved.row,
    );
}

const scalesShape = z.array(z.object({ name: z.string(), scale: bookScale }));

/** The files rows came in, each read once: what the reader made of one is long, and only its units are asked for. */
async function filesOf(
  tx: Tx,
  rows: readonly { fileId: string; fileName: string; takenAt: Date }[],
): Promise<Map<string, PaperFile>> {
  const f = schema.intakeFile;
  const about = new Map(rows.map((row) => [row.fileId, row]));
  const said = await tx
    .select({
      id: f.id,
      hash: sql<Text>`${f.reading} ->> 'fileHash'`,
      scales: sql<unknown>`(
        select coalesce(jsonb_agg(jsonb_build_object('name', s.item ->> 'name', 'scale', s.item ->> 'scale')), '[]')
        from jsonb_array_elements(${f.reading} -> 'sheets') as s (item)
        where s.item ->> 'scale' is not null)`,
    })
    .from(f)
    .where(inArray(f.id, [...about.keys()]));
  return new Map(
    said.flatMap(({ id, hash, scales }) => {
      const file = about.get(id);
      if (file === undefined) return [];
      const { fileName, takenAt } = file;
      const units = new Map(scalesShape.parse(scales).map(({ name, scale }) => [name, scale]));
      return [[id, { id, fileName, hash, takenAt, scales: units }] as const];
    }),
  );
}

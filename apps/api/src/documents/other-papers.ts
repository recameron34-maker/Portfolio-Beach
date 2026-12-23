import { and, eq, inArray, isNull, ne, or, sql } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import { PAPER_CHANGES, UPLOADS_FOLDER } from '@pb/contracts';
import type { OtherPaper, PaperChange } from '@pb/contracts';
import { asSystemActor, schema } from '@pb/db';
import type { Tx } from '@pb/db';
import { EXPECTED_DOC_TYPES } from '@pb/validation';
import { asArray, micros } from '../take-back/catalog.js';
import { comparePapers } from './compare-papers.js';
import type { Compared, Said } from './compare-papers.js';

/*
 * The other papers about the same as one (decision 0041 D39). Two papers the book has read are
 * about the same when rows of both stand for the same figures: the account of a position on a day,
 * the quarter of a company, what a fund holds on a day, one notice. Two of which one was never read
 * are when a person filed both as the same type, for the same position or fund and the same period.
 *
 * What was read is asked as whoever looks at the page: a row they may not read tells them nothing.
 */

/** The paper that is looked at. */
export interface Paper {
  id: string;
  contentHash: string;
  docType: string | null;
  periodEnd: string | null;
  investmentId: string | null;
  sponsorFundId: string | null;
  opportunityId: string | null;
  reviewStatus: string;
  folder: string;
  /** Null for a workbook, and for a file nobody reads by its pages. */
  pageCount: number | null;
  indexedAt: Date;
}

/** A paper as the book has read it. */
interface Read {
  said: Said[];
  /** When rows of it were added last, in microseconds; null while none was. */
  addedAt: number | null;
  /** What its rows are about that still wait for approval. */
  waiting: ReadonlySet<string>;
}

const d = schema.document;
const p = schema.paperPair;

/** Rows that say something in the book, or would once they are approved. */
const STANDS = sql`f.source = 'book' and f.set_aside_at is null and r.taken_out_by is null`;
const HASH = sql`f.reading ->> 'fileHash'`;
const AS_OF = sql`r.payload -> 'values' ->> 'asOf'`;

/** What a row stands for, the same for every paper that speaks of it. */
const KEY = sql`case r.target_entity
  when 'mon.position_statement' then (
    select concat_ws('|', 'statement', coalesce(s.investment_id, s.commitment_id), s.source_kind, s.as_of)
      from mon.position_statement s where s.id = r.target_id)
  when 'mon.quarterly_performance' then (
    select concat_ws('|', 'quarter', i.portfolio_company_id, q.period_end)
      from mon.quarterly_performance q join core.investment i on i.id = q.investment_id
     where q.id = r.target_id)
  when 'core.fund_holding' then concat_ws('|', 'held', r.target_id, ${AS_OF})
  when 'mon.capital_notice' then concat_ws('|', 'notice', r.target_id) end`;

/** The contents of the other papers that have a row about a figure this one has a row about. */
async function speakOfTheSame(tx: Tx, contentHash: string): Promise<string[]> {
  const found = await tx.execute<{ hash: string }>(sql`
    with mine as materialized (
      select r.target_entity as entity, r.target_id as id, ${AS_OF} as as_of
        from stg.intake_row r join stg.intake_file f on f.id = r.intake_file_id
       where ${STANDS} and ${HASH} = ${contentHash} and r.target_id is not null
         and r.status in ('validated', 'promoted')),
    alike as materialized (
      select m.entity, b.id, null as as_of
        from mine m
        join mon.position_statement a on m.entity = 'mon.position_statement' and a.id = m.id
        join mon.position_statement b on b.as_of = a.as_of and b.source_kind = a.source_kind
         and b.investment_id is not distinct from a.investment_id
         and b.commitment_id is not distinct from a.commitment_id
      union
      select m.entity, b.id, null
        from mine m
        join mon.quarterly_performance a on m.entity = 'mon.quarterly_performance' and a.id = m.id
        join core.investment i on i.id = a.investment_id
        join core.investment j on j.portfolio_company_id = i.portfolio_company_id
        join mon.quarterly_performance b on b.investment_id = j.id and b.period_end = a.period_end
      union
      select m.entity, m.id, case when m.entity = 'core.fund_holding' then m.as_of end
        from mine m
       where m.entity = 'mon.capital_notice'
          or (m.entity = 'core.fund_holding' and m.as_of is not null))
    select distinct ${HASH} as hash
      from alike a
      join stg.intake_row r on r.target_entity = a.entity and r.target_id = a.id
       and (a.as_of is null or ${AS_OF} = a.as_of)
      join stg.intake_file f on f.id = r.intake_file_id
     where ${STANDS} and r.status in ('validated', 'promoted') and ${HASH} <> ${contentHash}`);
  return found.rows.map(({ hash }) => hash);
}

/** What each of these papers says, its newest reading first, by its content. `which`: the rows that count. */
async function readAs(
  tx: Tx,
  hashes: readonly string[],
  which: SQL = sql`r.status in ('validated', 'promoted')`,
): Promise<ReadonlyMap<string, Read>> {
  const out = new Map<string, Read & { waiting: Set<string> }>();
  if (hashes.length === 0) return out;
  const found = await tx.execute<{
    hash: string;
    waits: boolean;
    at: string;
    key: string;
    kind: PaperChange['kind'];
    title: string;
    said: Said['values'];
  }>(sql`
    select ${HASH} as hash, r.status = 'validated' as waits, ${micros('r.updated_at')}::text as at,
        k.key, r.payload ->> 'kind' as kind, r.payload ->> 'title' as title,
        r.payload -> 'values' as said
      from stg.intake_row r
      join stg.intake_file f on f.id = r.intake_file_id
      cross join lateral (select ${KEY} as key) as k
     where ${STANDS} and ${which} and ${HASH} = any(${asArray(hashes)}::text[]) and k.key is not null
     order by f.received_at desc, r.row_no`);
  for (const { hash, waits, at, key, kind, title, said } of found.rows) {
    const one = out.get(hash) ?? { said: [], addedAt: null, waiting: new Set() };
    one.said.push({ key, kind, title, values: said });
    if (waits) one.waiting.add(key);
    else one.addedAt = Math.max(one.addedAt ?? 0, Number(at));
    out.set(hash, one);
  }
  return out;
}

/** Of these contents, those the book has read at all, whoever may read the rows. */
async function everRead(tx: Tx, hashes: readonly string[]): Promise<ReadonlySet<string>> {
  if (hashes.length === 0) return new Set();
  return asSystemActor(tx, async (stx) => {
    const found = await stx.execute<{ hash: string }>(sql`
      select distinct ${HASH} as hash
        from stg.intake_file f join stg.intake_row r on r.intake_file_id = f.id
       where ${STANDS} and ${HASH} = any(${asArray(hashes)}::text[])`);
    return new Set(found.rows.map(({ hash }) => hash));
  });
}

/** What was said of two papers, by the id of the other one. */
interface SaidOfTwo {
  id: string;
  laterId: string;
  replaces: boolean;
  /** Found by an approval of the later one's figures. */
  byRule: boolean;
  by: string | null;
  at: Date;
}

export async function saidOf(tx: Tx, paperId: string): Promise<ReadonlyMap<string, SaidOfTwo>> {
  const u = schema.appUser;
  const rows = await tx
    .select({
      id: p.id,
      laterId: p.laterId,
      earlierId: p.earlierId,
      answer: p.answer,
      byRule: p.byRule,
      by: u.displayName,
      at: p.updatedAt,
    })
    .from(p)
    .leftJoin(u, eq(u.id, p.updatedBy))
    .where(or(eq(p.laterId, paperId), eq(p.earlierId, paperId)));
  return new Map(
    rows.map(({ earlierId, answer, ...pair }) => [
      pair.laterId === paperId ? earlierId : pair.laterId,
      { ...pair, replaces: answer === 'replaces' },
    ]),
  );
}

/** The later paper that replaces a document, the newest where several do, as the reader may open it. */
export const REPLACED_BY = sql<string | null>`(
  select x.later_id::text from doc.paper_pair x
   where x.earlier_id = "doc"."document"."id" and x.answer = 'replaces'
   order by x.updated_at desc, x.id limit 1)`;

/** A paper of the book: no deal's own, and not a copy of one that is there. */
const OF_THE_BOOK = and(isNull(d.opportunityId), ne(d.reviewStatus, 'Duplicate'));
/** Only a paper has pages: a workbook a person kept may hold the figures of every vehicle, and is about none. */
const HAS_PAGES = sql`${d.pageCount} is not null`;

/** The types of which one paper is expected for a period (doc.expected_document). */
const ONE_A_PERIOD: ReadonlySet<string> = new Set(Object.values(EXPECTED_DOC_TYPES));

/** Papers that a person filed as the same as this one, or null when it is not of that kind. */
function filedAlike(paper: Paper): SQL | undefined {
  const { docType, periodEnd, investmentId, sponsorFundId } = paper;
  if (docType === null || periodEnd === null || !ONE_A_PERIOD.has(docType)) return undefined;
  if (investmentId === null && sponsorFundId === null) return undefined;
  return and(
    eq(d.docType, docType),
    eq(d.periodEnd, periodEnd),
    investmentId === null
      ? and(isNull(d.investmentId), eq(d.sponsorFundId, sponsorFundId ?? ''))
      : eq(d.investmentId, investmentId),
  );
}

/** More than these help nobody: one that was replaced leads on to the next. */
const SHOWN = 20;

const LAST = Number.POSITIVE_INFINITY;

export async function otherPapers(tx: Tx, paper: Paper): Promise<OtherPaper[]> {
  if (paper.opportunityId !== null || paper.reviewStatus === 'Duplicate') return [];
  const said = await saidOf(tx, paper.id);
  const alike = new Set(
    paper.pageCount === null ? [] : await speakOfTheSame(tx, paper.contentHash),
  );
  const filed = filedAlike(paper);
  const which = [
    ...(alike.size === 0 ? [] : [and(inArray(d.contentHash, [...alike]), HAS_PAGES)]),
    ...(said.size === 0 ? [] : [inArray(d.id, [...said.keys()])]),
    ...(filed === undefined ? [] : [filed]),
  ];
  if (which.length === 0) return [];
  const others = await tx
    .select({
      id: d.id,
      title: d.title,
      contentHash: d.contentHash,
      folder: d.folder,
      indexedAt: d.indexedAt,
      replacedById: REPLACED_BY,
    })
    .from(d)
    .where(and(ne(d.id, paper.id), OF_THE_BOOK, or(...which)))
    .orderBy(sql`${d.indexedAt} desc, ${d.id}`);
  const hashes = [paper.contentHash, ...others.map(({ contentHash }) => contentHash)];
  const read = await readAs(tx, hashes);
  const ever = await everRead(tx, hashes);
  const isReplaced = [...said.values()].some((one) => one.replaces && one.laterId !== paper.id);
  return others
    .flatMap((other): OtherPaper[] => {
      const pair = said.get(other.id);
      // What comes after a paper that was replaced is held against the one that is in force.
      const isOutOfForce = isReplaced || other.replacedById !== null;
      const [mine, theirs] = [read.get(paper.contentHash), read.get(other.contentHash)];
      const added = other.indexedAt > paper.indexedAt;
      const found = { id: other.id, title: other.title, addedAt: other.indexedAt.toISOString() };
      const word = {
        saidBy: pair === undefined || pair.byRule ? null : pair.by,
        saidAt: pair === undefined || pair.byRule ? null : pair.at.toISOString(),
      };
      if (mine === undefined || theirs === undefined || !alike.has(other.contentHash)) {
        if (pair === undefined) {
          // Both were read, and they say nothing of the same; or this reader may not read them.
          if (ever.has(paper.contentHash) && ever.has(other.contentHash)) return [];
          // Nobody is asked of papers that were in the store before anybody added one by hand.
          if (isOutOfForce || (added ? other : paper).folder !== UPLOADS_FOLDER) return [];
        }
        return [
          {
            ...found,
            isLater: pair === undefined ? added : pair.laterId === other.id,
            stands: pair === undefined ? 'open' : pair.replaces ? 'replaced' : 'beside',
            ...word,
            figures: null,
            changes: [],
          },
        ];
      }
      if (pair === undefined && mine.addedAt === null && theirs.addedAt === null) return [];
      // The figures of the one that was added last count; one that waits would come after both.
      const isLater =
        pair === undefined
          ? (theirs.addedAt ?? LAST) > (mine.addedAt ?? LAST)
          : pair.laterId === other.id;
      const [earlier, later] = isLater ? [mine, theirs] : [theirs, mine];
      const compared = comparePapers(earlier.said, later.said);
      const stands = standingOf(
        compared,
        pair,
        earlier.said.some(({ key }) => later.waiting.has(key)),
      );
      if (isOutOfForce && (stands === 'open' || stands === 'waits')) return [];
      return [
        {
          ...found,
          isLater,
          stands,
          ...word,
          figures: {
            given: compared.given,
            again: compared.again,
            changed: compared.changes.length,
          },
          changes: compared.changes.slice(0, PAPER_CHANGES),
        },
      ];
    })
    .slice(0, SHOWN);
}

/** The same for the document that keeps a file, by its id. */
export async function otherPapersOf(tx: Tx, documentId: string): Promise<OtherPaper[]> {
  const found = await tx
    .select({
      id: d.id,
      contentHash: d.contentHash,
      docType: d.docType,
      periodEnd: d.periodEnd,
      investmentId: d.investmentId,
      sponsorFundId: d.sponsorFundId,
      opportunityId: d.opportunityId,
      reviewStatus: d.reviewStatus,
      folder: d.folder,
      pageCount: d.pageCount,
      indexedAt: d.indexedAt,
    })
    .from(d)
    .where(eq(d.id, documentId));
  const paper = found[0];
  return paper === undefined ? [] : otherPapers(tx, paper);
}

/** How two papers that were read stand: by what is kept of the two, else by their figures. */
function standingOf(
  { verdict }: Compared,
  pair: SaidOfTwo | undefined,
  waits: boolean,
): OtherPaper['stands'] {
  if (pair !== undefined) return pair.replaces ? 'replaced' : 'beside';
  if (waits) return 'waits';
  if (verdict === 'part') return 'open';
  return verdict === 'same' ? 'same' : 'replaced';
}

/** A paper that another one replaces by what is in the book. */
export interface Replaced {
  id: string;
  compared: Compared;
}

/**
 * The papers a paper replaces now that its figures are in the book: those of which it gives every
 * figure, and not all of them the same. Read as the system, for it is the book that is asked.
 */
export async function replacedBy(
  stx: Tx,
  contentHash: string,
): Promise<{ paperId: string; replaced: Replaced[] } | null> {
  const alike = await speakOfTheSame(stx, contentHash);
  if (alike.length === 0) return null;
  const papers = await stx
    .select({ id: d.id, contentHash: d.contentHash })
    .from(d)
    .where(and(inArray(d.contentHash, [contentHash, ...alike]), HAS_PAGES, OF_THE_BOOK));
  const paper = papers.find((one) => one.contentHash === contentHash);
  if (paper === undefined || papers.length === 1) return null;
  const added = await readAs(
    stx,
    papers.map((one) => one.contentHash),
    sql`r.status = 'promoted'`,
  );
  const now = added.get(contentHash);
  if (now === undefined) return null;
  return {
    paperId: paper.id,
    replaced: papers.flatMap((one) => {
      const before = one === paper ? undefined : added.get(one.contentHash);
      if (before === undefined) return [];
      const compared = comparePapers(before.said, now.said);
      return compared.verdict === 'replaces' ? [{ id: one.id, compared }] : [];
    }),
  };
}

/** What is kept of two papers: which of them counts, or that both do. */
export interface PairToKeep {
  laterId: string;
  earlierId: string;
  answer: 'replaces' | 'beside';
  byRule: boolean;
}

/**
 * Keeps what is said of two papers, in one row for the two whichever of them counts, and answers
 * its id; null where the same was said already.
 */
export async function keepPair(tx: Tx, pair: PairToKeep): Promise<string | null> {
  const { laterId, earlierId, answer, byRule } = pair;
  const before = (await saidOf(tx, laterId)).get(earlierId);
  if (before === undefined) {
    const added = await tx.insert(p).values(pair).returning();
    return added[0]?.id ?? null;
  }
  const isSaid =
    before.laterId === laterId &&
    before.replaces === (answer === 'replaces') &&
    before.byRule === byRule;
  if (isSaid) return null;
  await tx.update(p).set(pair).where(eq(p.id, before.id));
  return before.id;
}

/** Whether another paper than this one replaces a paper already. */
export async function isReplacedByAnother(
  tx: Tx,
  { laterId, earlierId }: Pick<PairToKeep, 'laterId' | 'earlierId'>,
): Promise<boolean> {
  const found = await tx
    .select({ id: p.id })
    .from(p)
    .where(and(eq(p.earlierId, earlierId), eq(p.answer, 'replaces'), ne(p.laterId, laterId)));
  return found.length > 0;
}

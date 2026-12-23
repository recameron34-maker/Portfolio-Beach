import { and, asc, count, desc, eq, exists, isNotNull, lte, sql } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import type { PgColumn } from 'drizzle-orm/pg-core';
import { SEARCH_SHOWN, dealStage, nextStepState, noteKind } from '@pb/contracts';
import type { SearchGroup, SearchHit } from '@pb/contracts';
import { schema } from '@pb/db';
import type { Tx } from '@pb/db';
import { mayBeNamed } from '../book/records-parties.js';
import { found, itselfFirst, whole } from '../common/names.js';
import { placeBeyondNames } from '../common/text-search.js';
import { d, documentHolds } from '../documents/rows.js';
import { PAGE_MARK } from '../documents/read.js';
import { FUND_STAND_IN_DESCRIPTION } from '../portfolio/commitment-position.js';
import { enteredBy, heldOn } from '../portfolio/loaders.js';
import {
  NOTE_ENTITY,
  aboutOf,
  byHand,
  occurredOn,
  onRecord,
} from '../relationships/interactions.js';
import { loadTasks, ofNoNote } from '../work/tasks.service.js';

/*
 * One question for each kind of record the search box looks through (decision 0041, D31). Each
 * joins what the kind's own list joins and is asked in the reader's transaction, so row-level
 * security leaves out of the count and of the answer alike what the list would leave out. A
 * question is asked in full whatever it finds: how long an answer takes says nothing of a record
 * the reader may not see (SEC-5.3).
 */

const { vehicle: v, client: cl, sponsor: s, sponsorFund: f, portfolioCompany: c } = schema;
const { investment: i, contact: ct, opportunity: o, diligenceTask: t } = schema;
const { capitalNotice: n, commitment: k } = schema;
const { interaction: note, task: step, appUser: person } = schema;

export interface Asked {
  words: string;
  /** Today: a list shows what is on record by now. */
  today: string;
  /** Where the firm's day begins and ends, for the day a moment fell on. */
  zone: string;
  /** Whether the reader has the lists of records, where a company with no position is shown. */
  readsRecords: boolean;
}

/** How many rows answer, on each row of the few that are shown. */
const total = sql<number>`(count(*) over ())::int`;
const byName = (name: PgColumn): SQL => sql`lower(${name})`;

/** The rows of an answer as the contract names them, with how many there are in all. */
function shown<R extends { total: number }>(
  rows: readonly R[],
): { total: number; items: Omit<R, 'total'>[] } {
  return {
    total: rows[0]?.total ?? 0,
    items: rows.map(({ total: _total, ...item }) => item),
  };
}

type Source = (tx: Tx, asked: Asked) => Promise<SearchGroup>;

export const vehicles: Source = async (tx, { words }) => ({
  kind: 'vehicle',
  ...shown(
    await tx
      .select({ total, id: v.id, name: v.name, vehicleType: v.vehicleType, vintage: v.vintage })
      .from(v)
      .where(found('vehicle', words))
      .orderBy(byName(v.name), v.id)
      .limit(SEARCH_SHOWN),
  ),
});

export const clients: Source = async (tx, { words }) => ({
  kind: 'client',
  ...shown(
    await tx
      .select({ total, id: cl.id, name: cl.name })
      .from(cl)
      .where(found('client', words))
      .orderBy(byName(cl.name), cl.id)
      .limit(SEARCH_SHOWN),
  ),
});

export const investments: Source = async (tx, { words, today }) => ({
  kind: 'investment',
  ...shown(
    await tx
      .select({
        total,
        id: i.id,
        investmentNumber: i.investmentNumber,
        companyName: c.name,
        vehicleName: v.name,
        isActive: sql<boolean>`coalesce(${heldOn(today)}, false)`,
      })
      .from(i)
      .innerJoin(c, eq(c.id, i.portfolioCompanyId))
      .innerJoin(s, eq(s.id, i.sponsorId))
      .innerJoin(v, eq(v.id, i.vehicleId))
      .leftJoin(f, eq(f.id, i.sponsorFundId))
      .where(and(enteredBy(today), found('investment', words)))
      .orderBy(itselfFirst('investment', words), i.investmentNumber)
      .limit(SEARCH_SHOWN),
  ),
});

export const sponsors: Source = async (tx, { words }) => ({
  kind: 'sponsor',
  ...shown(
    await tx
      .select({ total, id: s.id, name: s.name })
      .from(s)
      .where(found('sponsor', words))
      .orderBy(byName(s.name), s.id)
      .limit(SEARCH_SHOWN),
  ),
});

export const funds: Source = async (tx, { words }) => ({
  kind: 'fund',
  ...shown(
    await tx
      .select({ total, id: f.id, name: f.name, sponsorId: s.id, sponsorName: s.name })
      .from(f)
      .innerJoin(s, eq(s.id, f.sponsorId))
      .where(found('fund', words))
      .orderBy(itselfFirst('fund', words), byName(f.name), f.id)
      .limit(SEARCH_SHOWN),
  ),
});

/** The positions in a company, as the list of positions joins and dates them. */
const positionsIn = (today: string, what: SQL): SQL =>
  sql`(select ${what} from core.investment p
    join core.vehicle pv on pv.id = p.vehicle_id
    join core.sponsor ps on ps.id = p.sponsor_id
    where p.portfolio_company_id = ${whole(c.id)} and p.entry_date <= ${today})`;

export const companies: Source = async (tx, { words, today, readsRecords }) => ({
  kind: 'company',
  ...shown(
    await tx
      .select({
        total,
        id: c.id,
        name: c.name,
        positions: sql<number>`${positionsIn(today, sql`count(*)::int`)}`,
        investmentId: sql<
          string | null
        >`${positionsIn(today, sql`case when count(*) = 1 then min(p.id::text) end`)}`,
      })
      .from(c)
      .where(
        and(
          found('company', words),
          sql`${c.description} is distinct from ${FUND_STAND_IN_DESCRIPTION}`,
          // A company has no wall of its own: one held only past a wall is not named at all.
          await mayBeNamed(tx),
          readsRecords
            ? undefined
            : exists(
                tx
                  .select({ id: i.id })
                  .from(i)
                  .innerJoin(s, eq(s.id, i.sponsorId))
                  .where(and(eq(i.portfolioCompanyId, c.id), enteredBy(today))),
              ),
        ),
      )
      .orderBy(byName(c.name), c.id)
      .limit(SEARCH_SHOWN),
  ),
});

export const contacts: Source = async (tx, { words }) => ({
  kind: 'contact',
  ...shown(
    await tx
      .select({
        total,
        id: ct.id,
        fullName: ct.fullName,
        title: ct.title,
        sponsorId: s.id,
        sponsorName: s.name,
      })
      .from(ct)
      .innerJoin(s, eq(s.id, ct.sponsorId))
      .where(found('contact', words))
      .orderBy(itselfFirst('contact', words), byName(ct.fullName), ct.id)
      .limit(SEARCH_SHOWN),
  ),
});

export const deals: Source = async (tx, { words }) => {
  const { total: all, items } = shown(
    await tx
      .select({ total, id: o.id, name: o.name, stage: o.stage, sponsorName: s.name })
      .from(o)
      .leftJoin(s, eq(s.id, o.sponsorId))
      .where(found('deal', words))
      .orderBy(itselfFirst('deal', words), desc(o.receivedDate), desc(o.id))
      .limit(SEARCH_SHOWN),
  );
  return {
    kind: 'deal',
    total: all,
    items: items.map((item) => ({ ...item, stage: dealStage.parse(item.stage) })),
  };
};

export const notices: Source = async (tx, { words, today }) => ({
  kind: 'notice',
  ...shown(
    await tx
      .select({
        total,
        id: n.id,
        noticeType: n.noticeType,
        state: n.state,
        about: sql<string | null>`coalesce(${c.name}, ${f.name})`,
        vehicleName: v.name,
        dueDate: n.dueDate,
      })
      .from(n)
      .innerJoin(v, eq(v.id, n.vehicleId))
      .leftJoin(i, eq(i.id, n.investmentId))
      .leftJoin(c, eq(c.id, i.portfolioCompanyId))
      .leftJoin(k, eq(k.id, n.commitmentId))
      .leftJoin(f, eq(f.id, k.sponsorFundId))
      .where(and(lte(n.issueDate, today), found('notice', words)))
      .orderBy(desc(n.dueDate), desc(n.issueDate), n.id)
      .limit(SEARCH_SHOWN),
  ),
});

/**
 * Where the words stand: in the title or the file name, or on the page of the first of them that
 * neither holds. Every page of the words the hub keeps stands after its mark (documents/read.ts);
 * a document of one page needs none, and one filed before there were marks says no page.
 */
function placeOf(words: string): { foundIn: SQL<'name' | 'text'>; page: SQL<number | null> } {
  const inName = found('document', words);
  const place = placeBeyondNames(d.textExcerpt, [d.title, d.fileName], words);
  const before = sql`left(${d.textExcerpt}, ${place})`;
  return {
    foundIn: sql`case when ${inName} then 'name' else 'text' end`,
    page: sql`case when ${inName} then null
      when ${d.pageCount} = 1 then 1
      else nullif(length(${before}) - length(replace(${before}, ${PAGE_MARK}, '')), 0) end`,
  };
}

export const documents: Source = async (tx, { words }) => ({
  kind: 'document',
  ...shown(
    await tx
      .select({ total, id: d.id, title: d.title, fileName: d.fileName, ...placeOf(words) })
      .from(d)
      .where(documentHolds(words))
      .orderBy(itselfFirst('document', words), desc(d.indexedAt), desc(d.id))
      .limit(SEARCH_SHOWN),
  ),
});

/** Whom a note is with and what it is about, as its row names them. */
const ofNote = {
  sponsorId: s.id,
  sponsorName: s.name,
  opportunityId: note.opportunityId,
  dealName: o.name,
  investmentId: note.investmentId,
  investmentNumber: i.investmentNumber,
  companyName: c.name,
};
const withWhom = (
  row: { sponsorId: string; sponsorName: string } & Parameters<typeof aboutOf>[0],
): Pick<SearchHit<'note'>, 'sponsorId' | 'sponsorName' | 'about'> => ({
  sponsorId: row.sponsorId,
  sponsorName: row.sponsorName,
  about: aboutOf(row),
});

/** What a person wrote down. A message that was captured is no note, and holds no words to find. */
export const notes: Source = async (tx, { words, zone }) => {
  const { total: all, items } = shown(
    await tx
      .select({
        total,
        id: note.id,
        type: note.type,
        occurredOn: occurredOn(zone),
        writtenBy: person.displayName,
        ...ofNote,
      })
      .from(note)
      .innerJoin(person, eq(person.id, note.capturedBy))
      .innerJoin(s, eq(s.id, note.sponsorId))
      .leftJoin(o, eq(o.id, note.opportunityId))
      .leftJoin(i, eq(i.id, note.investmentId))
      .leftJoin(c, eq(c.id, i.portfolioCompanyId))
      .where(and(onRecord, byHand, found('note', words)))
      .orderBy(itselfFirst('note', words), desc(note.occurredAt), desc(note.createdAt), note.id)
      .limit(SEARCH_SHOWN),
  );
  return {
    kind: 'note',
    total: all,
    items: items.map((row) => ({
      id: row.id,
      type: noteKind.parse(row.type),
      occurredOn: row.occurredOn,
      writtenBy: row.writtenBy,
      ...withWhom(row),
    })),
  };
};

/** What has to happen after one of them: what is still open first, soonest due first. */
export const steps: Source = async (tx, { words }) => {
  const { total: all, items } = shown(
    await tx
      .select({
        total,
        id: step.id,
        title: step.title,
        state: step.state,
        dueDate: step.dueDate,
        owner: person.displayName,
        ...ofNote,
      })
      .from(step)
      .innerJoin(person, eq(person.id, step.ownerId))
      .innerJoin(note, eq(note.id, step.regardingId))
      .innerJoin(s, eq(s.id, note.sponsorId))
      .leftJoin(o, eq(o.id, note.opportunityId))
      .leftJoin(i, eq(i.id, note.investmentId))
      .leftJoin(c, eq(c.id, i.portfolioCompanyId))
      .where(
        and(
          eq(step.regardingEntity, NOTE_ENTITY),
          onRecord,
          isNotNull(step.dueDate),
          found('step', words),
        ),
      )
      .orderBy(sql`${step.state} <> 'open'`, itselfFirst('step', words), step.dueDate, step.id)
      .limit(SEARCH_SHOWN),
  );
  return {
    kind: 'step',
    total: all,
    items: items.flatMap(({ id, title, state, dueDate, owner, ...row }) =>
      dueDate === null
        ? []
        : [{ id, title, state: nextStepState.parse(state), dueDate, owner, ...withWhom(row) }],
    ),
  };
};

/** What somebody has to do, about any record or about none: what is open first, soonest due first. */
export const tasks: Source = async (tx, { words, zone }) => {
  const titled = found('task', words);
  const [all] = await tx
    .select({ total: count() })
    .from(step)
    .where(and(ofNoNote, titled));
  const rows = await loadTasks(tx, zone, titled, {
    orderBy: [sql`${step.state} <> 'open'`, sql`${step.dueDate} nulls last`, asc(step.id)],
    limit: SEARCH_SHOWN,
  });
  return {
    kind: 'task',
    total: all?.total ?? 0,
    items: rows.map(({ id, title, state, dueDate, owner, about }) => ({
      id,
      title,
      state,
      dueDate,
      owner: owner?.name ?? null,
      about,
    })),
  };
};

/** The diligence tasks of the deals: those still open first, soonest due first. */
export const diligence: Source = async (tx, { words }) => ({
  kind: 'diligence',
  ...shown(
    await tx
      .select({
        total,
        id: t.id,
        title: t.title,
        status: t.status,
        opportunityId: o.id,
        dealName: o.name,
      })
      .from(t)
      .innerJoin(o, eq(o.id, t.opportunityId))
      .where(found('diligence', words))
      .orderBy(
        sql`${t.status} <> 'open'`,
        itselfFirst('diligence', words),
        sql`${t.dueDate} nulls last`,
        t.id,
      )
      .limit(SEARCH_SHOWN),
  ),
});

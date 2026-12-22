import { Inject, Injectable } from '@nestjs/common';
import { and, eq, exists, gte, inArray, isNull, lte, ne, sql } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import type { AnyPgColumn } from 'drizzle-orm/pg-core';
import type { AdapterSet, Principal } from '@pb/adapters';
import { CALENDAR_ENTRIES_MAX, hiddenDays } from '@pb/contracts';
import type { CalendarDay, CalendarPage, CalendarQuery, RecordRef } from '@pb/contracts';
import { schema } from '@pb/db';
import type { Tx } from '@pb/db';
import {
  calendarList,
  calendarQuarters,
  calendarWindow,
  closeDay,
  committedDay,
  dealDays,
  diligenceDay,
  noticeDay,
  paperDays,
  plannedExitDay,
  quarterDays,
  quarterlyStanding,
  readersDay,
  taskDay,
  termDays,
} from '@pb/workflows';
import type { CalendarEntry, CalendarWindow, OpenOf } from '@pb/workflows';
import { DUE_ORDER, buildNoticeRows } from '../capital/notices.js';
import { closingStateOf } from '../closing/summary.js';
import { ADAPTERS, DEFINITIONS } from '../common/tokens.js';
import { DbService } from '../db/db.service.js';
import { loadExpected, loadFollowed } from '../documents/expected.js';
import { heldOn, loadInvestmentRows } from '../portfolio/loaders.js';
import { statedEntryDate } from '../portfolio/metrics.js';
import { loadRecordRefs, outsideNames, recordKeyText } from './records.js';
import { workDaysOf } from './settings.js';
import type { WorkDays, WorkSettings } from './settings.js';
import { aboutNotice, key } from './sources.js';
import { loadTasks } from './tasks.service.js';

/*
 * The calendar of what is due (decision 0041 D32, docs/18 section 26): the days the record names in
 * the months asked for, worked out when it is read and stored nowhere. What a day says is the
 * rule's (controls-calendar.ts of @pb/workflows); which records there are is the caller's own to
 * read, by role and by row-level security, so a record behind a wall has no day here at all.
 */

type Entry = CalendarEntry<RecordRef>;

interface CalendarRead {
  window: CalendarWindow;
  today: string;
  days: WorkDays;
  definitions: unknown;
  /** Whether the reader's role opens the reports to clients. */
  reports: boolean;
}

interface Source {
  days: readonly CalendarDay[];
  read: (tx: Tx, at: CalendarRead) => Promise<(Entry | null)[]>;
}

const within = (column: AnyPgColumn, { window: { from, to } }: CalendarRead): SQL | undefined =>
  and(gte(column, from), lte(column, to));

/**
 * A date column that a later migration adds to a table (0057 the terms of a vehicle and of a fund,
 * 0071 the dates of a deal), read by its name: null in a book that has not taken it yet.
 */
const dayNamed = (
  table: 'opportunity' | 'vehicle' | 'sponsor_fund',
  column: string,
): SQL<string | null> => sql<string | null>`to_jsonb(${sql.identifier(table)}) ->> ${column}`;

async function notices(tx: Tx, at: CalendarRead): Promise<Entry[]> {
  const rows = await buildNoticeRows(tx, at.today, within(schema.capitalNotice.dueDate, at), {
    orderBy: DUE_ORDER,
  });
  return rows.map((row) => noticeDay({ ...row, about: aboutNotice(row) }));
}

/* ---- Deals ---- */

const { opportunity, closing } = schema;

async function deals(tx: Tx): Promise<Entry[]> {
  const rows = await tx
    .select({
      id: opportunity.id,
      stage: opportunity.stage,
      answerBy: dayNamed('opportunity', 'answer_by'),
      expectedClose: dayNamed('opportunity', 'expected_close'),
      hasClosing: sql<boolean>`${exists(
        tx.select({ id: closing.id }).from(closing).where(eq(closing.opportunityId, opportunity.id)),
      )}`,
    })
    .from(opportunity)
    .where(ne(opportunity.stage, 'Passed'));
  return rows.flatMap((row) => dealDays({ ...row, about: key('deal.opportunity', row.id) }));
}

async function closings(tx: Tx, at: CalendarRead): Promise<(Entry | null)[]> {
  const rows = await tx
    .select({
      id: closing.id,
      opportunityId: closing.opportunityId,
      investmentId: closing.investmentId,
      state: closing.state,
      closeDate: closing.closeDate,
      dealStage: opportunity.stage,
    })
    .from(closing)
    .leftJoin(opportunity, eq(opportunity.id, closing.opportunityId))
    .where(within(closing.closeDate, at));
  return rows.map(({ opportunityId, investmentId, ...row }) =>
    closeDay({
      ...row,
      state: closingStateOf(row.state),
      about:
        opportunityId === null
          ? investmentId === null
            ? null
            : key('core.investment', investmentId)
          : key('deal.opportunity', opportunityId),
    }),
  );
}

/* ---- What a quarter brings ---- */

const { valuation, reportingPackage: pack, lpCommitment, client } = schema;

/** The quarters of the months that the book follows: the last one ended when it was begun, and on. */
async function followedQuarters(
  tx: Tx,
  { window, today, days }: CalendarRead,
): Promise<{ all: string[]; followed: string[]; opened: string[] }> {
  const all = calendarQuarters(window, days.longest);
  const { quarters, from } = await loadFollowed(tx, { asOf: today, today });
  const followed = all.filter((quarter) => from !== null && quarter >= from);
  return {
    all,
    followed,
    opened: all.filter((quarter) => followed.includes(quarter) || quarters.includes(quarter)),
  };
}

/** The papers of the quarters followed, and of an older one somebody opened by hand. */
async function papers(tx: Tx, at: CalendarRead): Promise<Entry[]> {
  const { opened } = await followedQuarters(tx, at);
  const lines = await loadExpected(tx, at.definitions, { asOf: at.today, quarters: opened });
  return paperDays(lines.map(({ row }) => row));
}

/**
 * The values each quarter waits for, by the watchlist's own question: a position held at its end
 * and still held owes one from its first quarter end on, and a Locked one of that quarter or of a
 * later one answers it. For a quarter to come it is what is held today.
 */
async function valuesOf(
  tx: Tx,
  quarters: readonly string[],
  { today, days }: CalendarRead,
): Promise<ReadonlyMap<string, OpenOf>> {
  const out = new Map<string, OpenOf>();
  if (quarters.length === 0) return out;
  const held = await loadInvestmentRows(tx, { where: heldOn(today) });
  const newest = new Map(
    (
      await tx
        .select({
          investmentId: valuation.investmentId,
          periodEnd: sql<string>`max(${valuation.periodEnd})::text`,
        })
        .from(valuation)
        .where(and(eq(valuation.state, 'Locked'), lte(valuation.periodEnd, today)))
        .groupBy(valuation.investmentId)
    ).map((row) => [row.investmentId, row.periodEnd]),
  );
  for (const quarterEnd of quarters) {
    const count = { open: 0, all: 0 };
    for (const row of held) {
      const standing = quarterlyStanding(
        {
          item: 'valuation',
          dealType: row.dealType,
          entryDate: statedEntryDate(row),
          newest: newest.get(row.id) ?? null,
        },
        { quarterEnd, since: quarterEnd, days: days.values },
        days.tolerance,
      );
      if (standing === 'not_owed') continue;
      count.all += 1;
      if (standing !== 'on_time') count.open += 1;
    }
    out.set(quarterEnd, count);
  }
  return out;
}

/**
 * The reports each quarter owes the clients: one for each client with a commitment to a vehicle by
 * its end, and still owed until a package of that quarter was released.
 */
async function reportsOf(
  tx: Tx,
  quarters: readonly string[],
): Promise<ReadonlyMap<string, OpenOf>> {
  const out = new Map<string, OpenOf>();
  if (quarters.length === 0) return out;
  const clients = await tx
    .select({
      id: client.id,
      since: sql<string>`min(${lpCommitment.commitmentDate})::text`,
    })
    .from(client)
    .innerJoin(lpCommitment, eq(lpCommitment.clientId, client.id))
    .groupBy(client.id);
  const released = await tx
    .selectDistinct({ clientId: pack.clientId, periodEnd: pack.periodEnd })
    .from(pack)
    .where(and(eq(pack.state, 'Released'), inArray(pack.periodEnd, [...quarters])));
  const sent = new Set(released.map((row) => `${row.clientId}|${row.periodEnd}`));
  for (const quarterEnd of quarters) {
    const owed = clients.filter(({ since }) => since <= quarterEnd);
    out.set(quarterEnd, {
      all: owed.length,
      open: owed.filter(({ id }) => !sent.has(`${id}|${quarterEnd}`)).length,
    });
  }
  return out;
}

const NONE: OpenOf = { open: 0, all: 0 };

async function quarters(tx: Tx, at: CalendarRead): Promise<Entry[]> {
  const { all, followed } = await followedQuarters(tx, at);
  const values = await valuesOf(tx, followed, at);
  const reports = at.reports ? await reportsOf(tx, followed) : null;
  return all.flatMap((quarterEnd) =>
    quarterDays<RecordRef>(
      quarterEnd,
      {
        values: values.get(quarterEnd) ?? NONE,
        reports: reports === null ? null : (reports.get(quarterEnd) ?? NONE),
      },
      { valueDays: at.days.values, reportDays: at.days.reports },
      at.today,
    ),
  );
}

/* ---- What a record says of its own time ---- */

/** The exits the base cases in force plan, of the positions held today. */
async function plannedExits(tx: Tx, at: CalendarRead): Promise<Entry[]> {
  const base = schema.underwritingCase;
  const rows = await tx
    .select({ investmentId: base.investmentId, plannedExitDate: base.plannedExitDate })
    .from(base)
    .innerJoin(schema.investment, eq(schema.investment.id, base.investmentId))
    .where(and(eq(base.state, 'Confirmed'), within(base.plannedExitDate, at), heldOn(at.today)));
  return rows.map(({ investmentId, plannedExitDate }) =>
    plannedExitDay({
      id: investmentId,
      about: key('core.investment', investmentId),
      plannedExitDate,
    }),
  );
}

/**
 * The days our vehicles made their commitments, where somebody gave the day. One a client directs
 * is left out: which client committed to what is said on the pages of the client alone.
 */
async function commitments(tx: Tx, at: CalendarRead): Promise<Entry[]> {
  const { commitment } = schema;
  const rows = await tx
    .select({ id: commitment.id, committedOn: commitment.commitmentDate })
    .from(commitment)
    .where(
      and(
        eq(commitment.dateBasis, 'stated'),
        isNull(commitment.clientId),
        within(commitment.commitmentDate, at),
      ),
    );
  return rows.map((row) => committedDay({ ...row, about: key('core.commitment', row.id) }, at.today));
}

/** When a vehicle of ours or a fund stops investing and when it ends. */
async function terms(tx: Tx, at: CalendarRead): Promise<Entry[]> {
  const { vehicle, sponsorFund } = schema;
  const ends = (table: 'vehicle' | 'sponsor_fund') => ({
    investmentPeriodEnd: dayNamed(table, 'investment_period_end'),
    termEnd: dayNamed(table, 'term_end'),
  });
  const ours = await tx.select({ id: vehicle.id, ...ends('vehicle') }).from(vehicle);
  const funds = await tx
    .select({ id: sponsorFund.id, ...ends('sponsor_fund') })
    .from(sponsorFund);
  return [
    ...ours.map((row) => ({ ...row, about: key('core.vehicle', row.id) })),
    ...funds.map((row) => ({ ...row, about: key('core.sponsor_fund', row.id) })),
  ].flatMap((row) => termDays(row, at.today));
}

/* ---- Tasks ---- */

async function tasks(tx: Tx, at: CalendarRead): Promise<(Entry | null)[]> {
  return (await loadTasks(tx, within(schema.task.dueDate, at))).map((task) => taskDay(task));
}

async function diligence(tx: Tx, at: CalendarRead): Promise<(Entry | null)[]> {
  const task = schema.diligenceTask;
  const rows = await tx
    .select({
      id: task.id,
      dealId: task.opportunityId,
      title: task.title,
      dueDate: task.dueDate,
      status: task.status,
      dealStage: opportunity.stage,
    })
    .from(task)
    .innerJoin(opportunity, eq(opportunity.id, task.opportunityId))
    .where(within(task.dueDate, at));
  return rows.map(({ dealId, ...row }) =>
    diligenceDay({ ...row, open: row.status === 'open', about: key('deal.opportunity', dealId) }),
  );
}

/* ---- All of them ---- */

const SOURCES: readonly Source[] = [
  { days: ['notice_due'], read: notices },
  { days: ['answer_by', 'expected_close'], read: deals },
  { days: ['close'], read: closings },
  { days: ['papers_due'], read: papers },
  { days: ['quarter_end', 'values_due', 'client_reports_due'], read: quarters },
  { days: ['planned_exit'], read: plannedExits },
  { days: ['committed'], read: commitments },
  { days: ['investment_period_end', 'term_end'], read: terms },
  { days: ['task_due', 'question_due'], read: tasks },
  { days: ['diligence_due'], read: diligence },
];

const recordsOf = (entries: readonly Entry[]): RecordRef[] =>
  entries.flatMap(({ about }) => (about === null ? [] : [about]));

@Injectable()
export class CalendarService {
  constructor(
    private readonly db: DbService,
    @Inject(ADAPTERS) private readonly adapters: AdapterSet,
    @Inject(DEFINITIONS) private readonly definitions: WorkSettings,
  ) {}

  read(principal: Principal, requestId: string, asked: CalendarQuery): Promise<CalendarPage> {
    const today = readersDay(asked.on, this.adapters.clock.today());
    const window = calendarWindow(asked.month, asked.months, today);
    const hidden = hiddenDays(principal.roles);
    const at: CalendarRead = {
      window,
      today,
      days: workDaysOf(this.definitions),
      definitions: this.definitions,
      reports: !hidden.includes('client_reports_due'),
    };
    return this.db.run(principal, requestId, async (tx) => {
      const found: Entry[] = [];
      // One statement at a time on the transaction's connection, as every service does.
      for (const { days, read } of SOURCES) {
        if (days.every((day) => hidden.includes(day))) continue;
        for (const entry of await read(tx, at)) if (entry !== null) found.push(entry);
      }
      const names = await loadRecordRefs(tx, recordsOf(found));
      // A record the caller does not read has no name, and its day is left out with it.
      const shown = calendarList(
        found.flatMap((entry) => {
          if (entry.about === null) return [entry];
          const about = names.get(recordKeyText(entry.about));
          return about === undefined ? [] : [{ ...entry, about }];
        }),
        window,
      );
      const outside = await outsideNames(tx, recordsOf(shown));
      return {
        asOf: today,
        ...window,
        entries: shown.slice(0, CALENDAR_ENTRIES_MAX).map((entry) => ({
          ...entry,
          outside: entry.about === null ? null : (outside.get(recordKeyText(entry.about)) ?? null),
        })),
        more: Math.max(0, shown.length - CALENDAR_ENTRIES_MAX),
        hidden,
      };
    });
  }
}

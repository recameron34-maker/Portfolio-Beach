import { inArray, sql } from 'drizzle-orm';
import { TAKE_BACK_NAMED } from '@pb/contracts';
import type {
  DoubleItem,
  TakeBack,
  TakeBackCause,
  TakeBackGroup,
  TakeBackResult,
  TakeBackReturn,
  TakeBackStay,
} from '@pb/contracts';
import { schema } from '@pb/db';
import type { Tx } from '@pb/db';
import type { BookLists } from '@pb/validation';
import { dayOnRecord, fmtDate } from '../common/dates.js';
import { namedPairs } from '../join/told.js';
import { asArray, goingById, named } from './catalog.js';
import type { AddedRow, Row } from './gather.js';
import type { Plan } from './plan.js';
import { CORRECTION } from './rests.js';
import type { Rest } from './rests.js';
import { mayBeTakenOut, partsOfKey, tableOf } from './tables.js';
import type { RowKey } from './tables.js';
import {
  currencyOf,
  idsNamed,
  labelOf,
  labelsIn,
  namesOf,
  saysNothing,
  shownAs,
  titleOfRow,
} from './titles.js';
import type { NamesById, Titled } from './titles.js';

/*
 * What a person is told before a file is taken back (decision 0041 D39). It is worked out by the
 * system, which sees everything, and told as the person may read it: what rests on a record and
 * may not be read by them is said to be there, and nothing of it is.
 */

/** Going back in one list; the rest are counted. */
const RETURNS_SHOWN = 50;

/** What rests on a row, as a person may be told of it. */
interface Cause {
  because: TakeBackCause;
  words: string;
  fileId: string | null;
  pair?: TakeBackStay['pair'];
}

interface OtherFile {
  source: string;
  fileName: string;
  receivedOn: string;
}

const REPORTS: Readonly<Record<string, string>> = {
  'deal.paper': 'A paper of a deal was sent with them since.',
  'rpt.package': 'A client package was made with them since.',
  'rpt.weekly_issue': 'A weekly report was made with them since.',
  'rpt.approved_statistic':
    'A figure about the firm counts them. An approver can withdraw it, then these can be taken back.',
};
const WORK: Readonly<Record<string, string>> = {
  'mon.cash_flow':
    'A payment was named as theirs in the portal since. Say on the page of the notice that it was not to take these back too.',
  'mon.deal_change_request':
    'A change to them was asked for on the page Change requests, and was not turned down.',
  'mon.realization_outlook': 'When they may be sold was noted on their page.',
  'mon.underwriting_case':
    'A base case was entered for them in the portal. Once it is withdrawn, these can be taken back.',
  'mon.valuation': 'A value was prepared from them in the portal since.',
  'rel.interaction':
    'A call, a meeting or a note is about them. Whoever wrote it can remove it, then these can be taken back.',
  'deal.allocation': 'Shares of a deal were set for them in the portal.',
  'deal.background_check':
    'A background check was asked for. One that is still open can be cancelled on the page of the deal, then these can be taken back.',
  'deal.closing': 'A closing was opened for them in the portal.',
  'deal.conflict_check': 'An approver looked for a conflict on a deal and said what came of it.',
  'deal.diligence_task': 'A diligence task was added to a deal in the portal.',
  'deal.ic_decision': 'The investment committee decided on them in the portal.',
  'deal.ic_vote': 'A member of the committee voted on a deal.',
  'deal.opportunity': 'A deal in the portal is about them.',
  'deal.paper_part':
    'Somebody wrote a part of the papers of a deal. Once it is empty again, these can be taken back.',
  'deal.pass_follow_up': 'What became of a deal we passed on was noted on its page.',
  'deal.split':
    'A split of a deal between the vehicles was sent. One that waits for an answer can be withdrawn on the page of the deal, then these can be taken back.',
  'deal.split_line': 'Shares of a deal were set for them in the portal.',
  'doc.document': 'A document was filed under them.',
  'doc.expected_reminder': 'They were asked for the papers of something that stays.',
};
const UNSEEN: Cause = {
  because: 'unseen',
  words: 'Something you do not have access to rests on them.',
  fileId: null,
};

/** What somebody did in the portal to a row of the file itself, and how it is undone where that is not plain. */
const changedHere = (row: Row | AddedRow | undefined): string => {
  const columns = row !== undefined && 'was' in row ? Object.keys(row.was) : [];
  return columns.join() === 'source_notice_id'
    ? 'They were named as the payment of a notice in the portal since. Say on its page that they were not to take these back too.'
    : 'They were changed in the portal since.';
};

/** A file or a form by its name and day, in a sentence. */
const byName = ({ source, fileName, receivedOn }: OtherFile): string =>
  source === 'entry'
    ? `A form filled in on ${fmtDate(receivedOn)} (${fileName})`
    : `${fileName}, taken in on ${fmtDate(receivedOn)},`;

const causeOfFile = (fileId: string, file: OtherFile): Cause => ({
  because: file.source === 'entry' ? 'form' : 'file',
  words: `${byName(file)} is about them or changed them since. Take that back first to take these back too.`,
  fileId,
});

/** The other files and forms, by their ids, as far as the person may open them. */
async function otherFiles(
  tx: Tx,
  ids: Iterable<string>,
  zone: string,
): Promise<Map<string, OtherFile>> {
  const found = await tx.execute<{ id: string } & Record<keyof OtherFile, string>>(sql`
    select f.id::text as id, f.source as "source", f.file_name as "fileName",
        ${dayOnRecord(sql`f.received_at`, zone)} as "receivedOn"
      from stg.intake_file f where f.id in (select unnest(${asArray(new Set(ids))}::uuid[]))`);
  return new Map(found.rows.map(({ id, ...file }) => [id, file]));
}

const causeOfJoin = ({ kind, stays, leaves }: DoubleItem): Cause => ({
  because: 'join',
  words: `Two records were joined since (${leaves.name} is now ${stays.name}). Undo that first to take these back too.`,
  fileId: null,
  pair: { kind, stays: stays.id, leaves: leaves.id },
});

/** Joins by the names of their two records, as far as the person may read both. */
async function joinsBy(tx: Tx, asked: Iterable<string>): Promise<ReadonlyMap<string, DoubleItem>> {
  const ids = [...new Set(asked)];
  if (ids.length === 0) return new Map();
  const c = schema.bookCorrection;
  const joins = await tx.select().from(c).where(inArray(c.id, ids));
  const itemOf = await namedPairs(tx, joins);
  return new Map(
    joins.flatMap((join) => {
      const item = itemOf(join);
      return item === null ? [] : [[join.id, item] as const];
    }),
  );
}

/** Which of the things that rest on the file the person may read, by table and id. */
async function readable(tx: Tx, rests: readonly Rest[]): Promise<ReadonlySet<string>> {
  const byTable = new Map<string, Set<string>>();
  for (const { table, id } of rests) byTable.set(table, (byTable.get(table) ?? new Set()).add(id));
  const known = await goingById(tx, byTable.keys());
  const out = new Set<string>();
  for (const [table, ids] of byTable) {
    if (!known.has(table)) continue;
    const found = await tx.execute<{ id: string }>(sql`
      select t.id::text as id from ${named(table)} t
       where t.id in (select unnest(${asArray(ids)}::uuid[]))`);
    for (const { id } of found.rows) out.add(`${table}|${id}`);
  }
  return out;
}

function causeOf(
  rest: Rest,
  row: Row | AddedRow | undefined,
  isRead: ReadonlySet<string>,
  files: ReadonlyMap<string, OtherFile>,
  joins: ReadonlyMap<string, DoubleItem>,
): Cause {
  const { table, id, fileId, on } = rest;
  if (!isRead.has(`${table}|${id}`)) return UNSEEN;
  if (table === CORRECTION) {
    const join = joins.get(id);
    return join === undefined ? UNSEEN : causeOfJoin(join);
  }
  const file = fileId === null ? undefined : files.get(fileId);
  if (fileId !== null) return file === undefined ? UNSEEN : causeOfFile(fileId, file);
  const report = REPORTS[table];
  if (report !== undefined) return { because: 'report', words: report, fileId: null };
  const words =
    on === `${table}|${id}`
      ? changedHere(row)
      : (WORK[table] ?? 'Something was recorded about them in the portal since.');
  return { because: 'work', words, fileId: null };
}

/** What a row of a table a file writes is called; null for what is part of another record. */
const calledOf = (table: string): readonly [string, string] | null =>
  mayBeTakenOut(table) ? tableOf(table).called : null;

/** The rows by what they are called, each sort counted, the first of them by name. */
export function groupsOf(
  rows: Iterable<Titled>,
  names: NamesById,
  wordsFor: (table: string) => readonly [string, string] | null = calledOf,
): TakeBackGroup[] {
  const byName = new Map<
    string,
    { called: readonly [string, string]; titles: string[]; n: number }
  >();
  for (const row of rows) {
    const called = wordsFor(row.table);
    if (called === null) continue;
    const group = byName.get(called[0]) ?? { called, titles: [], n: 0 };
    const title = titleOfRow(row, names);
    if (title !== null) group.titles.push(title);
    group.n += 1;
    byName.set(called[0], group);
  }
  return [...byName.values()].map(({ called, titles, n }) => ({
    called: called[n === 1 ? 0 : 1],
    count: n,
    titles: [...new Set(titles)].sort().slice(0, TAKE_BACK_NAMED),
  }));
}

const ORDER: readonly TakeBackCause[] = [
  'join',
  'file',
  'form',
  'report',
  'work',
  'unseen',
  'later',
];

/**
 * The rows that stay, by what rests on them: each under everything that does, for only once all of
 * it is taken back do they go too. One that a join holds on to is under the join alone: what rests
 * on it by itself is known once that is undone. A row that stays for another one is under the first
 * thing that rests on that.
 */
function staysOf(
  plan: Plan,
  rowOf: (key: RowKey) => Row | undefined,
  causes: ReadonlyMap<RowKey, readonly Cause[]>,
  later: ReadonlyMap<RowKey, Cause>,
  names: NamesById,
): TakeBackStay[] {
  const rank = ({ because }: Cause): number => ORDER.indexOf(because);
  const groups = new Map<string, { cause: Cause; rows: Set<Row> }>();
  const put = (cause: Cause, row: Row): void => {
    const key = `${cause.words}|${cause.fileId ?? ''}`;
    const group = groups.get(key) ?? { cause, rows: new Set() };
    group.rows.add(row);
    groups.set(key, group);
  };
  for (const [key, root] of plan.stays) {
    const row = rowOf(key);
    if (row === undefined) continue;
    const all = [...(causes.get(root) ?? [UNSEEN])].sort((a, b) => rank(a) - rank(b));
    const [first = UNSEEN] = all;
    for (const cause of key === root && first.because !== 'join' ? all : [first]) put(cause, row);
  }
  for (const [key, cause] of later) {
    const row = rowOf(key);
    if (row !== undefined && !plan.stays.has(key)) put(cause, row);
  }
  return [...groups.values()]
    .sort((a, b) => rank(a.cause) - rank(b.cause))
    .flatMap(({ cause, rows }) => {
      const groupsHere = groupsOf(rows, names);
      return groupsHere.length === 0 ? [] : [{ ...cause, rows: groupsHere }];
    });
}

/** Records on file with a value that something later gave another one since: it stays. */
function changedAgain(plan: Plan, files: ReadonlyMap<string, OtherFile>): Map<RowKey, Cause> {
  const out = new Map<RowKey, Cause>();
  for (const [key, { columns, table }] of plan.written.changed) {
    if (table === 'mon.valuation_suggestion' || table === 'doc.document') continue;
    const [since] = [...columns].flatMap(([column, goes]) =>
      goes.what === 'keeps' && !saysNothing(table, column) ? [goes.since] : [],
    );
    if (since === undefined) continue;
    const fileId = plan.written.fileAt.get(since) ?? null;
    const file = fileId === null ? undefined : files.get(fileId);
    const by =
      file === undefined
        ? 'They were given another value since'
        : `${byName(file)} gave them another value since`;
    out.set(key, {
      because: 'later',
      words: `${by}, and that stays.`,
      fileId: file === undefined ? null : fileId,
    });
  }
  return out;
}

/** One record that goes back, with what it says today and what it said before. */
function returnOf(
  { row, columns }: { row: Row; columns: ReadonlyMap<string, { from: string; to: string }> },
  names: NamesById,
  labels: ReadonlyMap<string, string>,
): TakeBackReturn {
  const { called } = tableOf(row.table);
  const what =
    called === null ? 'A record' : `${called[0].charAt(0).toUpperCase()}${called[0].slice(1)}`;
  const title = titleOfRow(row, names);
  const show = (column: string, side: 'from' | 'to', json: string): string | null => {
    // Where the currency goes back as well, each amount is told in the one it was given in.
    const other = columns.get('currency');
    const kept = other === undefined ? currencyOf(row) : (JSON.parse(other[side]) as string | null);
    return shownAs(column, json, names, labels, kept ?? undefined);
  };
  return {
    title: title === null ? what : `${what}: ${title}`,
    changes: [...columns].flatMap(([column, { from, to }]) =>
      saysNothing(row.table, column)
        ? []
        : [
            {
              label: labelOf(column),
              now: show(column, 'from', from),
              before: show(column, 'to', to),
            },
          ],
    ),
  };
}

/** The uuid texts among the values a plan puts back, to be shown by their names. */
const valuesOf = (plan: Plan): string[] =>
  [...plan.returns.values()].flatMap(({ columns }) =>
    [...columns.values()].flatMap(({ from, to }) =>
      [from, to].flatMap((json) => (json.startsWith('"') ? [JSON.parse(json) as string] : [])),
    ),
  );

/** What the plan would do, for the person whose transaction it is, with its days in the zone given. */
export async function viewOf(
  tx: Tx,
  plan: Plan,
  lists: BookLists,
  zone: string,
): Promise<Pick<TakeBack, 'leaves' | 'goesBack' | 'goingBack' | 'stays' | 'digest'>> {
  const { written, leaves, returns, stays, rests } = plan;
  const { added, changed } = written;
  const rowOf = (key: RowKey): Row | undefined => added.get(key) ?? changed.get(key);
  const since = [...changed.values()].flatMap(({ columns }) =>
    [...columns.values()].flatMap((goes) =>
      goes.what === 'keeps' ? (written.fileAt.get(goes.since) ?? []) : [],
    ),
  );
  const files = await otherFiles(
    tx,
    [...rests.flatMap(({ fileId }) => fileId ?? []), ...since],
    zone,
  );
  const back = [...returns.values()];
  const rows = [
    ...leaves.values(),
    ...back.map(({ row }) => row),
    ...[...stays.keys()].flatMap((key) => rowOf(key) ?? []),
  ];
  const joins = await joinsBy(tx, [
    ...rests.flatMap(({ table, id }) => (table === CORRECTION ? [id] : [])),
    ...rows.flatMap(({ image }) =>
      typeof image.taken_out_by === 'string' ? [image.taken_out_by] : [],
    ),
  ]);
  const isRead = await readable(tx, rests);
  const causes = new Map<RowKey, Cause[]>();
  for (const rest of rests) {
    const found = causes.get(rest.on) ?? [];
    found.push(causeOf(rest, rowOf(rest.on), isRead, files, joins));
    causes.set(rest.on, found);
  }
  const later = changedAgain(plan, files);
  const shown = [...rows, ...[...later.keys()].flatMap((key) => rowOf(key) ?? [])];
  const names = new Map([
    ...(await namesOf(tx, idsNamed(shown, valuesOf(plan)), zone)),
    // The one that a join closed is in no list any more, and its name is told with the join.
    ...[...joins.values()].map(({ leaves: closed }) => [closed.id, closed.name] as const),
  ]);
  const labels = labelsIn(lists);
  const all = back
    .filter(({ row }) => tableOf(row.table).called !== null)
    .map((one) => returnOf(one, names, labels))
    .sort((a, b) => (a.title < b.title ? -1 : 1));
  return {
    leaves: groupsOf(leaves.values(), names),
    goesBack: all.slice(0, RETURNS_SHOWN),
    goingBack: all.length,
    stays: staysOf(plan, rowOf, causes, later, names),
    digest: plan.digest,
  };
}

/** What came of it, in numbers, as the correction keeps it. */
export function resultOf(plan: Plan): TakeBackResult {
  const none: NamesById = new Map();
  const counted = (rows: Iterable<Row>): TakeBackResult['left'] =>
    groupsOf(rows, none).map(({ called, count }) => ({ called, count }));
  const { added, changed } = plan.written;
  return {
    left: counted(plan.leaves.values()),
    wentBack: [...plan.returns.values()].filter(({ row }) => tableOf(row.table).called !== null)
      .length,
    stayed: counted(
      [...plan.stays.keys()].flatMap((key) => added.get(key) ?? changed.get(key) ?? []),
    ),
  };
}

/** Whether later work rests on anything of the file: what a page says of it, and no more. */
export const isRestedOn = ({ stays }: Pick<Plan, 'stays'>): boolean =>
  [...stays.keys()].some((key) => {
    const { table } = partsOfKey(key);
    return mayBeTakenOut(table) && tableOf(table).called !== null;
  });

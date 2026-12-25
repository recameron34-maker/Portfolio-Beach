import { sql } from 'drizzle-orm';
import type { PgTable } from 'drizzle-orm/pg-core';
import { D } from '@pb/calc';
import type { BookKind, BookLink, BookValues } from '@pb/contracts';
import type { Tx } from '@pb/db';
import { normalizeName } from '@pb/validation';
import { hasAmount } from '../book/currency.js';
import { asKept, partsOf } from '../book/flows.js';
import { HELD_FIGURES } from '../book/plan-held.js';
import { RELATION_FACTS } from '../book/client-columns.js';
import { KEPT_OF_QUARTER } from '../book/plan-quarters.js';
import { locatorOf } from '../book/staged.js';
import { KEPT_WITH_STATEMENT } from '../book/stated.js';
import { PARTY_FACTS } from '../book/write-parties.js';
import type { To } from '../book/write-parties.js';
import { POSITION_FACTS } from '../book/write-positions.js';
import { CLASS_FACTS } from '../book/write-securities.js';
import { asArray, micros } from './catalog.js';
import type { AddedRow, ChangedRow, Written } from './gather.js';
import type { Rest } from './rests.js';
import type { RowKey } from './tables.js';
import { READ_UNDER } from './under.js';

/*
 * What another file or form says too (decision 0041 D39). A list that is loaded a second time finds
 * most of what it says on record and writes none of it, and is in the book all the same. So a row
 * of another file holds on to every record of this one that it names, and to what this one gave
 * that it found as it says: a fact of a record, a figure of a day, a name a record goes by. Taking
 * the first list back then leaves the book as the second alone would have made it. Nor does it
 * matter that something else gave a value another one since: what the row found lies under that one,
 * and is what it goes back to.
 *
 * A figure is asked for where it is kept, not by the row it is of: a list of holdings writes a
 * statement and a value, and is about neither. A later part that takes in a new sort of figure adds
 * where it is kept here.
 */

interface TakenInRow extends Record<string, unknown> {
  id: string;
  file: string;
  no: number;
  target: string | null;
  /** Whether it was approved after a row of this file was, whether that one is still in the book or not. */
  isAfter: boolean;
  /** When it was approved, in microseconds. */
  at: string;
  payload: {
    kind: BookKind;
    effect: string;
    recordId: string | null;
    given: string[];
    values: BookValues;
    links: Pick<BookLink, 'party' | 'name' | 'recordId'>[];
  };
  changes: { field: string; after: string | null }[];
}
type OwnRow = AddedRow | ChangedRow;

/** How the facts of a record fill its columns, by its table. */
const FACTS: Readonly<Record<string, To<PgTable> | undefined>> = {
  ...PARTY_FACTS,
  ...POSITION_FACTS,
  ...CLASS_FACTS,
  ...RELATION_FACTS,
};
/** The facts a row gives of a record beside the one it is about. */
const BESIDE: Partial<Record<BookKind, Readonly<Record<string, readonly string[]>>>> = {
  holding: { 'core.portfolio_company': ['sector', 'geography'], 'core.sponsor_fund': ['sponsor'] },
  commitment: { 'core.sponsor_fund': ['sponsor', 'vintage', 'strategy'] },
  fund_holding: {
    'core.portfolio_company': ['sector', 'geography'],
    'core.sponsor_fund': ['sponsor'],
  },
  deal: { 'core.sponsor_fund': ['sponsor'] },
};

const STATEMENT = 'mon.position_statement';
const VALUE = 'mon.valuation';
const QUARTER = 'mon.quarterly_performance';
const HELD = 'mon.fund_holding_value';
const FLOW = 'mon.cash_flow';
const MOVEMENT = 'mon.holding_movement';
const COUNT = 'mon.capital_table';
const COUNTED = 'mon.capital_table_line';
/** The statement that a row of each kind writes. */
const STATEMENT_OF: Partial<Record<BookKind, string>> = {
  holding: 'schedule',
  commitment: 'schedule',
  statement: 'capital_account',
};
/** What is held of a class is kept as what came in and went out: its total rests on all of it. */
const HOLDING = ['sharesHeld', 'cost', 'costPerShare'] as const;
/** The columns by which a figure or another name says whose it is. */
const PLACES = [
  'investment_id',
  'commitment_id',
  'sponsor_fund_id',
  'portfolio_company_id',
  'security_class_id',
] as const;
/** The tables of the other names of a record, each with the columns that name the record. */
const OTHER_NAMES: Readonly<Record<string, readonly string[]>> = {
  'core.company_alias': ['portfolio_company_id'],
  'core.fund_alias': ['sponsor_fund_id'],
  'core.record_alias': ['vehicle_id', 'sponsor_id', 'client_id'],
};

export const textOf = (row: Pick<OwnRow, 'image'>, column: string): string | null => {
  const value = row.image[column];
  return typeof value === 'string' ? value : null;
};
const slot = (...parts: (string | null | undefined)[]): string => parts.join('|');
/** The records that go by a name this row of a table of other names gives; none for any other row. */
const ownersOf = (row: OwnRow): string[] =>
  (OTHER_NAMES[row.table] ?? []).flatMap((column) => textOf(row, column) ?? []);
const placesOf = (row: OwnRow): string[] => [
  ...PLACES.flatMap((column) => textOf(row, column) ?? []),
  ...ownersOf(row),
];
/** The column of a field, or of a property of a table. */
const columnOf = (name: string): string =>
  name.replaceAll(/[A-Z]/g, (letter) => `_${letter.toLowerCase()}`);
const sameName = (a: string, b: string): boolean => normalizeName(a) === normalizeName(b);

/** What a column of a record said, as this file had given it, when a row of another one was approved. */
type GaveTo = (row: TakenInRow, record: ChangedRow, column: string) => string | null;

function gaveTo({ fileAt }: Written): GaveTo {
  return ({ file, at }, { columns }, column) => {
    const goes = columns.get(column);
    if (goes?.what === 'back') return goes.from;
    const isUnder =
      goes?.what === 'keeps' && Number(at) < goes.until && fileAt.get(goes.until) !== file;
    return isUnder ? goes.gave : null;
  };
}

/** What a row gives for a field and found on record as it says; null for what it wrote itself. */
const foundIn = (
  { payload: { given, values }, changes }: TakenInRow,
  field: string,
): string | null =>
  given.includes(field) && !changes.some((change) => change.field === field)
    ? (values[field] ?? null)
    : null;

/** Whether the JSON text of a column is the value that a fact fills it with. */
const isSaid = (json: string, value: unknown): boolean => {
  if (json.startsWith('"')) return JSON.parse(json) === value;
  if (typeof value === 'boolean') return json === String(value);
  if (typeof value !== 'string' && typeof value !== 'number') return false;
  return /^-?\d/.test(json) && D(json).equals(String(value));
};

/** The records a staged row names, by their ids. */
const recordsIn = ({ target, payload }: TakenInRow): string[] =>
  [target, payload.recordId, ...payload.links.map(({ recordId }) => recordId)].flatMap(
    (id) => id ?? [],
  );

/** What stands for one thing under two ids: a commitment and its position, a class and its terms. */
type Partners = ReadonlyMap<string, readonly string[]>;

export async function partnersOf(tx: Tx, ids: Iterable<string>): Promise<Partners> {
  const found = await tx.execute<{ one: string; other: string }>(sql`
    with asked as materialized (select unnest(${asArray(ids)}::uuid[]) as id)
    select c.id::text as one, c.position_id::text as other from core.commitment c
     where c.id in (select id from asked) and c.position_id is not null
        or c.position_id in (select id from asked)
    union
    select v.id::text, v.class_id::text from mon.security_class_version v
     where v.class_id in (select id from asked)`);
  const out = new Map<string, string[]>();
  for (const { one, other } of found.rows) {
    out.set(one, [...(out.get(one) ?? []), other]);
    out.set(other, [...(out.get(other) ?? []), one]);
  }
  return out;
}

/** Every row of a file or a form that is in the book and names one of these records, and all of this file's own. */
async function takenIn(tx: Tx, fileId: string, ids: Iterable<string>): Promise<TakenInRow[]> {
  const found = await tx.execute<TakenInRow>(sql`
    with asked as materialized (select unnest(${asArray(ids)}::uuid[])::text as id)
    select r.id::text as id, r.intake_file_id::text as file, r.row_no as no,
        r.target_id::text as target, coalesce(r.promoted_at >= (
          select min(m.promoted_at) from stg.intake_row m
           where m.intake_file_id = ${fileId}::uuid), true) as "isAfter",
        ${micros('r.promoted_at')}::text as at,
        r.payload - array['cells', 'words', 'names', 'read', 'about'] as payload,
        coalesce(r.diff -> 'changes', '[]'::jsonb) as changes
      from stg.intake_row r join stg.intake_file f on f.id = r.intake_file_id
     where f.source in ('book', 'entry') and r.status = 'promoted' and r.taken_out_by is null
       and (r.intake_file_id = ${fileId}::uuid
         or r.target_id::text in (select id from asked)
         or r.payload ->> 'recordId' in (select id from asked)
         or exists (select 1 from jsonb_array_elements(r.payload -> 'links') as link
                     where link ->> 'recordId' in (select id from asked)))
     order by r.intake_file_id, r.row_no`);
  return found.rows;
}

/** Whether a row was approved once this file had written: one from before found nothing of it. */
function isLater({ times, fileAt }: Written): (row: TakenInRow) => boolean {
  const first = Math.min(...times);
  const after = new Set([...fileAt].flatMap(([at, file]) => (at > first ? [file] : [])));
  return ({ file, isAfter }) => isAfter && after.has(file);
}

/** The figures of days that this file gave, by where each stands. */
type Figures = ReadonlyMap<string, readonly OwnRow[]>;

function figuresOf({ added, changed }: Written): Figures {
  const out = new Map<string, OwnRow[]>();
  const put = (row: OwnRow, at: string): void => {
    out.set(at, [...(out.get(at) ?? []), row]);
  };
  const counts = new Map(
    [...added.values()].flatMap((row) => (row.table === COUNT ? [[row.id, row] as const] : [])),
  );
  for (const row of [...added.values(), ...changed.values()]) {
    const { table, image } = row;
    const [asOf, on] = [textOf(row, 'as_of'), textOf(row, 'period_end')];
    const company = textOf(row, 'portfolio_company_id');
    if (table === HELD) put(row, slot(table, asOf, textOf(row, 'sponsor_fund_id'), company));
    if (table === MOVEMENT) put(row, slot(table, textOf(row, 'security_class_id')));
    if (table === COUNTED) {
      const count = counts.get(textOf(row, 'capital_table_id') ?? '');
      if (count !== undefined)
        put(count, slot(COUNT, textOf(count, 'as_of_date'), textOf(row, 'security_class_id')));
    }
    for (const holder of [textOf(row, 'investment_id'), textOf(row, 'commitment_id')]) {
      if (holder === null) continue;
      if (table === STATEMENT) put(row, slot(table, textOf(row, 'source_kind'), asOf, holder));
      if (table === VALUE || table === QUARTER) put(row, slot(table, on, holder));
      if (table === FLOW) {
        const amount = typeof image.amount === 'number' ? D(String(image.amount)).toFixed(2) : null;
        put(row, slot(table, textOf(row, 'flow_date'), textOf(row, 'flow_type'), amount, holder));
      }
    }
  }
  return out;
}

/** The figures of a day that a row found as it says, of the records it names. */
function daysSaid(
  row: TakenInRow,
  ids: readonly string[],
  { figures, given: gave }: Gave,
): OwnRow[] {
  const { kind, given, values, links } = row.payload;
  const { asOf = null, periodEnd = null, termsFrom = null } = values;
  const says = (field: string): boolean => foundIn(row, field) !== null;
  /** Whether this file had given a figure what the row found in a column of it. */
  const gives = (figure: OwnRow, column: string): boolean =>
    'columns' in figure
      ? gave(row, figure, column) !== null
      : figure.image[column] !== undefined && figure.image[column] !== null;
  /** The figures at a place of which the file gave one that the row says too. */
  const at = (place: string, columns: readonly string[]): OwnRow[] =>
    (figures.get(place) ?? []).filter((figure) => columns.some((column) => gives(figure, column)));
  const columnsOf = (fields: Iterable<string>): string[] => [...fields].filter(says).map(columnOf);

  const statement = STATEMENT_OF[kind];
  if (kind === 'fund_holding') {
    const named = (party: string): string[] =>
      links.flatMap((link) => (link.party === party ? (link.recordId ?? []) : []));
    return named('fund').flatMap((fund) =>
      named('company').flatMap((company) =>
        at(slot(HELD, asOf, fund, company), columnsOf(HELD_FIGURES)),
      ),
    );
  }
  if (kind === 'security')
    return ids.flatMap((id) => [
      ...(HOLDING.some((field) => given.includes(field) && (values[field] ?? null) !== null)
        ? (figures.get(slot(MOVEMENT, id)) ?? []).filter(
            (movement) => (textOf(movement, 'movement_date') ?? '') <= (termsFrom ?? ''),
          )
        : []),
      ...(says('sharesOutstanding') ? (figures.get(slot(COUNT, termsFrom, id)) ?? []) : []),
    ]);
  return ids.flatMap((id) => {
    if (kind === 'quarter')
      return at(slot(QUARTER, periodEnd, id), [
        ...columnsOf(KEPT_OF_QUARTER),
        ...(says('atEntry') ? ['is_entry_snapshot'] : []),
      ]);
    return [
      ...(statement === undefined
        ? []
        : at(slot(STATEMENT, statement, asOf, id), columnsOf(KEPT_WITH_STATEMENT))),
      ...((statement !== undefined || kind === 'mark') && says('value')
        ? at(slot(VALUE, asOf, id), ['fair_value'])
        : []),
    ];
  });
}

/**
 * The payments that rows of a ledger found on record: one row may give several, and is about the
 * first. Two rows that say the same are two payments, so no two of one file hold on to the same.
 */
async function paymentsSaid(
  tx: Tx,
  rows: readonly TakenInRow[],
  idsIn: (row: TakenInRow) => readonly string[],
  figures: Figures,
): Promise<ReadonlyMap<TakenInRow, readonly OwnRow[]>> {
  const several = rows.filter(
    ({ payload: { kind, values } }) => kind === 'cash_flow' && partsOf(values).length > 1,
  );
  const out = new Map<TakenInRow, OwnRow[]>();
  if (several.length === 0) return out;
  const written = await tx.execute<{ place: string; at: string }>(sql`
    select f.source_locator as place, f.flow_date || '|' || f.flow_type || '|' || f.amount as at
      from mon.cash_flow f
     where f.source_locator = any(${asArray(several.map(({ file, no }) => locatorOf(file, no)))}::text[])`);
  const wrote = new Set(written.rows.map(({ place, at }) => slot(place, at)));
  const taken = new Set(rows.map(({ file, target }) => slot(file, target)));
  for (const row of several) {
    const { file, no, target } = row;
    const { values } = row.payload;
    const { date = null } = values;
    if (date === null) continue;
    for (const { type, amount } of partsOf(values)) {
      if (type === null) continue;
      const at = slot(date, type, asKept(date, type, amount));
      if (wrote.has(slot(locatorOf(file, no), at))) continue;
      const equal = idsIn(row).flatMap((id) => figures.get(slot(FLOW, at, id)) ?? []);
      const free = equal.find(({ id }) => !taken.has(slot(file, id)));
      if (free === undefined || equal.some(({ id }) => id === target)) continue;
      taken.add(slot(file, free.id));
      out.set(row, [...(out.get(row) ?? []), free]);
    }
  }
  return out;
}

/**
 * Whether a row says a fact of a record as this file changed it there: by a field, by the name it
 * goes by, by what it was found under, as an investment by its company or by its number alone, by
 * an amount of the record itself, which is in its currency, or by a record it opened under what
 * something changed again since. What it opened under what is still so is asked for by under.ts.
 */
function saysFact(row: TakenInRow, record: ChangedRow, isAbout: boolean, gave: GaveTo): boolean {
  const { kind, effect, given, links } = row.payload;
  const says = (column: string): string | null => gave(row, record, column);
  const isUnder = (column: string): boolean =>
    record.columns.get(column)?.what === 'keeps' && says(column) !== null;
  const named = new Set(
    links.flatMap(({ recordId }) => (recordId === null ? [] : [`"${recordId}"`])),
  );
  if ([...record.columns.keys()].some((column) => named.has(says(column) ?? ''))) return true;
  const isNumberAll =
    given.includes('investmentNumber') && !given.includes('company') && !given.includes('fund');
  if (isNumberAll && says('investment_number') !== null) return true;
  if (isAbout && says('currency') !== null && hasAmount(row.payload)) return true;
  if (!isAbout && effect === 'new' && READ_UNDER.some(isUnder)) return true;
  const facts = FACTS[record.table] ?? {};
  const name = says('name');
  const calls = (now: string): boolean =>
    links.some((link) => link.recordId === record.id && sameName(link.name, now));
  if (name !== null && calls(String(JSON.parse(name)))) return true;
  const fields = isAbout ? given : (BESIDE[kind]?.[record.table] ?? []);
  return fields.some((field) => {
    const value = foundIn(row, field);
    if (value === null) return false;
    const id = links.find((link) => link.party === field)?.recordId ?? null;
    const filled = facts[field]?.(value, id === null ? null : { id }) ?? {};
    return Object.entries(filled).some(([property, now]) => {
      const was = says(columnOf(property));
      return was !== null && isSaid(was, now);
    });
  });
}

/** What this file gave, by how a row of another one can say it. */
interface Gave {
  given: GaveTo;
  byId: ReadonlyMap<string, OwnRow>;
  figures: Figures;
  /** The other names it gave, by the record that goes by them. */
  names: ReadonlyMap<string, readonly AddedRow[]>;
  /** What its rows changed of a figure on record, as a notice or a year of a plan, by its field. */
  changes: ReadonlyMap<string, string | null>;
}

function gaveOf(written: Written, mine: readonly TakenInRow[]): Gave {
  const { added, changed } = written;
  const names = new Map<string, AddedRow[]>();
  for (const row of added.values())
    for (const owner of ownersOf(row)) names.set(owner, [...(names.get(owner) ?? []), row]);
  return {
    given: gaveTo(written),
    byId: new Map<string, OwnRow>(
      [...added.values(), ...changed.values()].map((row) => [row.id, row]),
    ),
    figures: figuresOf(written),
    names,
    changes: new Map(
      mine.flatMap(({ target, changes }) =>
        changes.map(({ field, after }) => [slot(target, field), after] as const),
      ),
    ),
  };
}

/** What a row found on record as this file had left it. */
function foundOf(
  row: TakenInRow,
  ids: readonly string[],
  about: ReadonlySet<string>,
  gave: Gave,
): OwnRow[] {
  const { byId, names, changes } = gave;
  const { given, links, values } = row.payload;
  const records = ids.flatMap((id): OwnRow[] => {
    const record = byId.get(id);
    if (record === undefined || !('columns' in record)) return [];
    const isSame =
      FACTS[record.table] === undefined
        ? id === row.target &&
          given.some((field) => {
            const value = foundIn(row, field);
            return value !== null && changes.get(slot(id, field)) === value;
          })
        : saysFact(row, record, about.has(id), gave.given);
    return isSame ? [record] : [];
  });
  const alsoKnownAs = (values.alsoKnownAs ?? '').split(';');
  const calledBy = ids.flatMap((id): OwnRow[] =>
    (names.get(id) ?? []).filter((other) => {
      const name = textOf(other, 'alias') ?? '';
      return (
        links.some((link) => link.recordId === id && sameName(link.name, name)) ||
        (id === row.target && alsoKnownAs.some((also) => sameName(also, name)))
      );
    }),
  );
  return [...records, ...calledBy, ...daysSaid(row, ids, gave)];
}

/** What rows of other files and forms hold on to of what this file wrote. */
export async function saidByOthers(tx: Tx, fileId: string, written: Written): Promise<Rest[]> {
  const own: OwnRow[] = [...written.added.values(), ...written.changed.values()];
  if (own.length === 0) return [];
  const asked = new Set(own.flatMap((row) => [row.id, ...placesOf(row)]));
  const partners = await partnersOf(tx, asked);
  const rows = await takenIn(tx, fileId, [...asked, ...partners.keys()]);
  const mine = rows.filter(({ file }) => file === fileId);
  const others = rows.filter(({ file }) => file !== fileId);
  const later = isLater(written);
  const withPartners = (ids: readonly string[]): string[] => [
    ...new Set(ids.flatMap((id) => [id, ...(partners.get(id) ?? [])])),
  ];
  const gave = gaveOf(written, mine);
  const payments = await paymentsSaid(
    tx,
    others.filter(later),
    (row) => withPartners(recordsIn(row)),
    gave.figures,
  );
  return others.flatMap((row): Rest[] => {
    const named = recordsIn(row);
    const about = [row.target, row.payload.recordId].flatMap((id) => id ?? []);
    const on = new Set<RowKey>([
      ...named.flatMap((id) => {
        const record = gave.byId.get(id);
        return record === undefined || 'columns' in record ? [] : [record.key];
      }),
      ...(later(row)
        ? [
            ...foundOf(row, withPartners(named), new Set(withPartners(about)), gave),
            ...(payments.get(row) ?? []),
          ].map(({ key }) => key)
        : []),
    ]);
    return [...on].map((key) => ({
      on: key,
      table: 'stg.intake_row',
      id: row.id,
      fileId: row.file,
    }));
  });
}

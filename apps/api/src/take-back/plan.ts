import { sql } from 'drizzle-orm';
import { canonicalJson } from '@pb/contracts';
import type { Tx } from '@pb/db';
import { contentHashOf } from '../intake/stage.js';
import { asArray, micros } from './catalog.js';
import { withFirstDates } from './first-dates.js';
import { gather, rowsOf } from './gather.js';
import type { AddedRow, ChangedRow, Image, LostRow, Row, Written } from './gather.js';
import { PAPER_PAIR, whatRests } from './rests.js';
import type { Rest, Resting } from './rests.js';
import { keyOf, partsOfKey, tableOf } from './tables.js';
import type { RowKey } from './tables.js';

/*
 * What taking a file back would do (decision 0041 D39): what it added leaves, what it changed goes
 * back to what was there before, and what later work rests on stays, with everything that goes
 * with it. A figure without its investment, or two versions in force of one statement, would be
 * worse than either: so a row that stays keeps the rows the file added that it names, its own parts,
 * and the rows that take its place or whose place it took.
 */

/** The values of one column: what it says today and what it goes back to, as JSON texts. */
export interface Return {
  from: string;
  to: string;
}

export interface Plan {
  written: Written;
  /** The rows that leave the book: the file's own, and what the app made along with them. */
  leaves: ReadonlyMap<RowKey, Row>;
  /** What goes back. A position that stays may be among them, with the day it began (first-dates.ts). */
  returns: ReadonlyMap<RowKey, { row: Row; columns: ReadonlyMap<string, Return> }>;
  /** Rows an approval took out of a draft that come back as they were. */
  restored: readonly LostRow[];
  /** What stays of the file, each with the row of it that something rests on. */
  stays: ReadonlyMap<RowKey, RowKey>;
  rests: readonly Rest[];
  /** Papers that stay among the documents because something that stays names them. */
  papersStay: ReadonlySet<RowKey>;
  /** Papers that are expected again: what answered them leaves. */
  expectedAgain: readonly string[];
  /** One short sum of all of it: an approval is for what was shown, and for nothing else. */
  digest: string;
}

const PAPER = 'doc.document';
const A_UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g;
const idsOfImage = (image: Image): string[] =>
  Object.entries(image).flatMap(([column, value]) =>
    column === 'id' ? [] : (JSON.stringify(value).match(A_UUID) ?? []),
  );
const idsIn = (row: Row): string[] => idsOfImage(row.image);

/**
 * The rows that stay with each: what it names of what is new, also where something else gave it
 * another one since, for that is what it goes back to once the later one is taken back; what it was
 * joined with or entered under (rests.ts); and what tables.ts says of them all.
 */
function mates(
  fresh: readonly (Row | AddedRow)[],
  all: readonly Row[],
  together: ReadonlyMap<RowKey, readonly RowKey[]>,
): (row: Row | AddedRow) => Row[] {
  const byId = new Map(fresh.map((row) => [row.id, row]));
  const byKey = new Map(all.map((row) => [row.key, row]));
  const parts = new Map<RowKey, Row[]>();
  const slots = new Map<string, Row[]>();
  const slotOf = (row: Row): string | null => {
    const { slot } = tableOf(row.table);
    const [first] = slot?.columns ?? [];
    if (slot === undefined || first === undefined || row.image[first] === undefined) return null;
    return JSON.stringify([slot.of, ...slot.columns.map((column) => row.image[column] ?? null)]);
  };
  const put = <K>(into: Map<K, Row[]>, key: K, row: Row): void => {
    const known = into.get(key);
    if (known === undefined) into.set(key, [row]);
    else known.push(row);
  };
  for (const row of all) {
    for (const { column, table } of tableOf(row.table).partOf ?? []) {
      const parent = row.image[column];
      if (typeof parent === 'string') put(parts, keyOf(table, parent), row);
    }
    const slot = slotOf(row);
    if (slot !== null) put(slots, slot, row);
  }
  return (row) => [
    ...idsIn(row).flatMap((id) => byId.get(id) ?? []),
    ...('was' in row ? idsOfImage(row.was) : []).flatMap((id) => byId.get(id) ?? []),
    ...(together.get(row.key) ?? []).flatMap((key) => byKey.get(key) ?? []),
    ...(parts.get(row.key) ?? []),
    ...(slots.get(slotOf(row) ?? '') ?? []),
  ];
}

/** Every row that stays when the ones something rests on do, each with the one it stays for. */
function closureOf(
  fresh: readonly Row[],
  all: readonly Row[],
  { rests, together }: Pick<Resting, 'rests' | 'together'>,
): Map<RowKey, RowKey> {
  const byKey = new Map(all.map((row) => [row.key, row]));
  const matesOf = mates(fresh, all, together);
  const stays = new Map<RowKey, RowKey>();
  const open: Row[] = [];
  const stay = (row: Row | undefined, root: RowKey): void => {
    if (row === undefined || stays.has(row.key)) return;
    stays.set(row.key, root);
    open.push(row);
  };
  for (const { on } of rests) stay(byKey.get(on), on);
  for (let row = open.pop(); row !== undefined; row = open.pop())
    for (const mate of matesOf(row)) stay(mate, stays.get(row.key) ?? row.key);
  return stays;
}

/** What each column of the changed records goes back to, of those that do not stay. */
function returnsOf(
  changed: Iterable<ChangedRow>,
  stays: ReadonlyMap<RowKey, RowKey>,
): Plan['returns'] {
  const out = new Map<RowKey, { row: Row; columns: Map<string, Return> }>();
  for (const row of changed) {
    if (stays.has(row.key)) continue;
    const columns = new Map<string, Return>();
    for (const [column, goes] of row.columns)
      if (goes.what === 'back') columns.set(column, { from: goes.from, to: goes.to });
    if (columns.size > 0) out.set(row.key, { row, columns });
  }
  return out;
}

/** Papers on file that answered what was expected only once the file had filed or read them. */
async function answeredBy(
  tx: Tx,
  returns: Plan['returns'],
  times: readonly number[],
): Promise<string[]> {
  const papers = [...returns.values()].flatMap(({ row }) => (row.table === PAPER ? [row.id] : []));
  if (papers.length === 0) return [];
  const found = await tx.execute<{ id: string }>(sql`
    select x.id::text as id from doc.expected_document x
     where x.taken_out_by is null
       and x.received_document_id in (select unnest(${asArray(papers)}::uuid[]))
       and ${micros('x.updated_at')} in (select unnest(${asArray(times.map(String))}::bigint[]))`);
  return found.rows.map(({ id }) => id);
}

/**
 * The rows a file took out of a draft that come back: not into a plan it wrote itself, one that has
 * left the book, or one whose new years stay.
 */
async function restoredOf(
  tx: Tx,
  { lost, added }: Written,
  staying: readonly Row[],
): Promise<LostRow[]> {
  const parents = [...new Set(lost.map(({ parent }) => parent))].filter((key) => !added.has(key));
  const there = await rowsOf(
    tx,
    'mon.underwriting_case',
    parents.map((key) => partsOfKey(key).id),
  );
  const kept = new Set(staying.flatMap((row) => [row.id, ...idsIn(row)]));
  const open = new Set(there.flatMap(({ id, key }) => (kept.has(id) ? [] : [key])));
  return lost.filter(({ parent }) => open.has(parent));
}

export async function planOf(tx: Tx, fileId: string): Promise<Plan> {
  const written = await gather(tx, fileId);
  const resting = await whatRests(tx, fileId, written);
  const { rests, along, papersNamed, expectedAgain } = resting;
  const { added, changed } = written;
  const own = [...added.values()];
  const fresh: (Row | AddedRow)[] = [
    ...own.filter(({ table }) => table !== PAPER),
    ...along.values(),
  ];
  const all: Row[] = [...fresh, ...changed.values()];
  const stays = closureOf(fresh, all, resting);

  const staying = all.filter((row) => stays.has(row.key));
  const namedByThem = new Set(staying.flatMap(idsIn));
  const papersStay = new Set(
    own.flatMap(({ table, key, id }) =>
      table === PAPER && (papersNamed.has(key) || namedByThem.has(id)) ? [key] : [],
    ),
  );
  // How the paper of the file stands with another one holds for as long as figures of it stay.
  const standsStill = ({ table, image }: Row): boolean =>
    table === PAPER_PAIR &&
    [image.later_id, image.earlier_id].some((id) => typeof id === 'string' && namedByThem.has(id));
  const leaves = new Map<RowKey, Row>();
  for (const row of own)
    if (!stays.has(row.key) && !papersStay.has(row.key) && !standsStill(row))
      leaves.set(row.key, row);
  const gone = new Set([...leaves.values()].map(({ id }) => id));
  for (const row of along.values())
    if (!stays.has(row.key) && idsIn(row).some((id) => gone.has(id))) leaves.set(row.key, row);

  const returns = await withFirstDates(tx, fileId, {
    written,
    leaves,
    stays,
    returns: returnsOf(changed.values(), stays),
  });
  const restored = await restoredOf(tx, written, staying);
  const again = [...expectedAgain].flatMap(([id, paper]) => (leaves.has(paper) ? [id] : []));
  again.push(...(await answeredBy(tx, returns, written.times)));
  const digest = contentHashOf(
    canonicalJson({
      leaves: [...leaves.keys()].sort(),
      returns: [...returns.entries()]
        .map(([key, { columns }]) => [
          key,
          ...[...columns].map(([c, { to }]) => `${c}=${to}`).sort(),
        ])
        .sort(([a = ''], [b = '']) => (a < b ? -1 : 1)),
      restored: restored.map(({ id }) => id).sort(),
      stays: [...stays.keys()].sort(),
    }),
  );
  return {
    written,
    leaves,
    returns,
    restored,
    stays,
    rests,
    papersStay,
    expectedAgain: [...new Set(again)].filter(
      (id) => !leaves.has(keyOf('doc.expected_document', id)),
    ),
    digest,
  };
}

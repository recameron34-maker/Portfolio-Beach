import { ROUTES, bookKind } from '@pb/contracts';
import type { Harness } from './harness.js';
import type { Book } from './take-back-kit.js';

/*
 * What the pages are told: the answer of every address of the API that is only read, as one person
 * gets it. The tables are not all of it (take-back-kit.ts): where a record came from and what was
 * said beside it are read from the rows of files, which stay when what they wrote has left.
 */

/** What a file leaves behind on purpose, a health check, and bytes. */
const LEFT_OUT =
  /^\/health|^\/api\/v1\/(audit|auth|flags|intake|book\/(files|take-backs|doubles)|report-packages|extraction\/runs\/|reports\/weekly\/issues\/)|\/(export|file|pages|comments)$/;

/** The table an address with an id takes its records from. */
const TABLES: Readonly<Record<string, string>> = {
  'capital-notices': 'mon.capital_notice',
  'change-requests': 'mon.deal_change_request',
  closings: 'deal.closing',
  'data-exceptions': 'ops.data_exception',
  documents: 'doc.document',
  interactions: 'rel.interaction',
  investments: 'core.investment',
  'monitoring/outlook': 'core.investment',
  'next-steps': 'ops.task',
  opportunities: 'deal.opportunity',
  'schedule-entries': 'ops.schedule_entry',
  'security-classes': 'mon.security_class',
  sponsors: 'core.sponsor',
  'trade-tickets': 'mon.trade_ticket',
  'underwriting-cases': 'mon.underwriting_case',
  valuations: 'mon.valuation',
  'valuation-suggestions': 'mon.valuation_suggestion',
  vehicles: 'core.vehicle',
  'wire-instructions': 'mon.wire_instruction',
};
/** Of each kind of record, so many are opened. */
const OPENED = 8;
const QUERY: Readonly<Record<string, string>> = {
  '/api/v1/calendar': '?month=2025-07',
  '/api/v1/search': '?q=trial',
};

/** What changes with every write and every question, and says nothing of the book. */
const SAYS_NOTHING = new Set([
  'rowVersion',
  'updatedAt',
  'generatedAt',
  'nextCursor',
  'request_id',
]);
function told(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(told);
  if (typeof value !== 'object' || value === null) return value;
  return Object.fromEntries(
    Object.entries(value).flatMap(([key, of]) => (SAYS_NOTHING.has(key) ? [] : [[key, told(of)]])),
  );
}

async function idsOf(h: Harness, table: string): Promise<string[]> {
  const isMarked = await h.runtime.db.query(
    `select 1 from pg_attribute where attrelid = '${table}'::regclass and attname = 'taken_out_by'`,
  );
  const rows = await h.runtime.db.query<{ id: string }>(
    `select id from ${table} ${isMarked.length === 0 ? '' : 'where taken_out_by is null'} order by id limit ${OPENED}`,
  );
  return rows.map(({ id }) => id);
}

/** Every answer by its address; a record of a list by its id. */
export async function everyAnswer(h: Harness, who: string): Promise<Book> {
  const out: Book = {};
  const ask = async (path: string): Promise<unknown> => {
    const answer = await h.http().get(path).set('authorization', h.as(who));
    if (answer.status >= 500) throw new Error(`${path} answered ${answer.status}`);
    return told(answer.body);
  };
  for (const { method, path } of ROUTES) {
    if (method !== 'GET' || LEFT_OUT.test(path)) continue;
    const [, of = '', rest = ''] = /^\/api\/v1\/(.+?)\/\{\w+\}(.*)$/.exec(path) ?? [];
    if (of === '') out[path] = await ask(`${path}${QUERY[path] ?? ''}`);
    else if (of === 'book/records')
      for (const kind of bookKind.options) {
        const list = (await ask(`/api/v1/${of}/${kind}?limit=200`)) as { items?: { id: string }[] };
        const items = list.items ?? [];
        if (rest === '') for (const one of items) out[`${kind} ${one.id}`] = one;
        else
          for (const { id } of items.slice(0, OPENED))
            out[`${kind} ${id} ${rest}`] = await ask(`/api/v1/${of}/${kind}/${id}/origins`);
      }
    else {
      const table = TABLES[of];
      if (table === undefined)
        throw new Error(`${path} takes its records from no table named here`);
      for (const id of await idsOf(h, table)) {
        const at = `/api/v1/${of}/${id}${rest}`;
        out[at] = await ask(at);
      }
    }
  }
  return out;
}

/** Where two answers say something else, each with both of its values. */
export function saysOtherwise(before: unknown, after: unknown, at = ''): string[] {
  if (JSON.stringify(before) === JSON.stringify(after)) return [];
  const isMany = (value: unknown): value is Record<string, unknown> =>
    typeof value === 'object' && value !== null;
  if (isMany(before) && isMany(after))
    return [...new Set([...Object.keys(before), ...Object.keys(after)])].flatMap((key) =>
      saysOtherwise(before[key], after[key], `${at} ${key}`.trim()),
    );
  const text = (value: unknown): string => (JSON.stringify(value) ?? 'nothing').slice(0, 200);
  return [`${at}: ${text(before)} became ${text(after)}`];
}

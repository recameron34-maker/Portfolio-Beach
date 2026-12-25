import { IF_MATCH_HEADER, problemDetails } from '@pb/contracts';
import { ApiError } from '../api/client.js';
import { describeActionError } from '../app/mutations.js';
import { sentence } from '../pages/book/book.js';
import type { EngineRequest, EngineResponse } from './engine.js';
import { changesOf, formRow, subjectWithRecord } from './what.js';

/**
 * Putting changes on top of a version someone else saved (decision 0041, D3): the same requests
 * run again in order. A record made the second time has another id than the first time, so later
 * requests that name it are changed to say the new one. A decision about a record that someone
 * changed meanwhile is not repeated, and a form never puts its figure over one its writer did
 * not see: the person took it about other figures.
 */

/** A change waiting to be saved: the request, and what the engine answered. */
export interface Change {
  request: EngineRequest;
  answer: unknown;
  subject: string;
}
export interface LostChange {
  what: string;
  why: string;
}

const CHANGED_FIRST = 'Someone changed the record first.';
const ADDED_FIRST = 'Someone added the same record first.';
const FOLLOWED = 'It followed a change that was not kept.';

const ID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;
const ONE_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MOMENT = /^\d{4}-\d{2}-\d{2}T/;

const idsIn = (text: string): string[] => (text.match(ID) ?? []).map((id) => id.toLowerCase());
const isId = (value: unknown): value is string => typeof value === 'string' && ONE_ID.test(value);
const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** Old id to new id. */
export type Ids = Map<string, string>;

/** What an answer says without its ids and times: the same for one thing made twice. */
const wordsOf = (value: unknown): string | undefined =>
  JSON.stringify(value, (_key, inner: unknown) =>
    typeof inner === 'string' && (ONE_ID.test(inner) || MOMENT.test(inner)) ? '' : inner,
  );
/** A record's own values, without what is listed under it. */
const ownValues = (record: unknown): unknown =>
  isObject(record)
    ? Object.entries(record).filter(([, value]) => typeof value !== 'object')
    : record;

/**
 * Everything under a record that has an id, with its place and its words. An id with a name alone
 * is somebody or something the record refers to, not a thing a request made.
 */
function partsOf(value: unknown, place = ''): { id: string; words: string }[] {
  if (Array.isArray(value)) return value.flatMap((item) => partsOf(item, place));
  if (!isObject(value)) return [];
  const { id } = value;
  const only = Object.keys(value).every((key) => key === 'id' || key === 'name');
  return [
    ...(isId(id) && !only && place !== '' ? [{ id, words: `${place} ${wordsOf(value)}` }] : []),
    ...Object.entries(value).flatMap(([key, inner]) => partsOf(inner, `${place}.${key}`)),
  ];
}

/** The record a form opened. */
const openedBy = (answer: unknown): unknown => {
  const row = formRow(answer);
  return row?.effect === 'new' ? row.recordId : null;
};

/** What a record opened and names by its id alone: an accepted suggestion, a closed deal. */
const OPENED = ['valuationId', 'investmentId'] as const;

/**
 * Notes the ids of what one request made twice, from its two answers. An id can also differ
 * because someone changed what the record refers to, and such an id must never be noted: every
 * later request for the one record would reach the other. So an id counts only for the record
 * itself, or where both answers say the same in all other words. What stays in doubt is left
 * out: a later change that names it is refused then, and shown.
 */
export function noteIds(before: unknown, after: unknown, ids: Ids): void {
  if (!isObject(before) || !isObject(after)) return;
  const there = new Set(idsIn(JSON.stringify(after)));
  const inBoth = idsIn(JSON.stringify(before)).filter((id) => there.has(id));
  const settled = new Set([...inBoth, ...ids.keys(), ...ids.values()]);
  const note = (old: unknown, now: unknown): void => {
    if (isId(old) && isId(now) && !settled.has(old) && !settled.has(now)) ids.set(old, now);
  };
  note(before.id, after.id);
  // The record a form opened; when someone else opened the same one first, it is theirs now.
  note(openedBy(before), formRow(after)?.recordId);
  if (wordsOf(ownValues(before)) === wordsOf(ownValues(after)))
    for (const key of OPENED) note(before[key], after[key]);
  const made = (answer: unknown) => partsOf(answer).filter(({ id }) => !settled.has(id));
  const [olds, nows] = [made(before), made(after)];
  for (const words of new Set(olds.map((part) => part.words))) {
    const mine = olds.filter((part) => part.words === words);
    const again = nows.filter((part) => part.words === words);
    if (mine.length === again.length) mine.forEach(({ id }, n) => note(id, again[n]?.id));
  }
}

/** The text with every old id changed to its new one. */
export function withNewIds(text: string, ids: Ids): string {
  return ids.size === 0 ? text : text.replace(ID, (id) => ids.get(id.toLowerCase()) ?? id);
}
/** The request as it names its records now. */
export function requestNow(request: EngineRequest, ids: Ids): EngineRequest {
  const { path, body } = request;
  return {
    ...request,
    path: withNewIds(path, ids),
    body: body === null ? null : withNewIds(body, ids),
  };
}

const parsed = (text: string): unknown => {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return undefined;
  }
};
/** An answer's JSON, or undefined when it is not JSON (a file). */
export const jsonOf = (body: Uint8Array): unknown => parsed(new TextDecoder().decode(body));
export const worked = (answer: EngineResponse): boolean =>
  answer.status >= 200 && answer.status < 300;

/** A refusal in the words the pages have for it. */
function whyOf(answer: EngineResponse): string {
  if (answer.status === 412) return CHANGED_FIRST;
  const problem = problemDetails.safeParse(jsonOf(answer.body));
  return problem.success
    ? describeActionError(new ApiError(problem.data))
    : 'The portal refused it.';
}

/**
 * The records a request decides about, each by the address it is read from: a command, or a value
 * put in place of another. What only adds something decides about none.
 */
export function decidesOn({ method, path, body }: EngineRequest): string[] {
  const address = path.split('?')[0] ?? path;
  if (method === 'POST' && !address.endsWith('commands')) return [];
  if (address.endsWith('/batch-commands'))
    return idsIn(body ?? '').map((id) => address.replace(/batch-commands$/, id));
  // Up to the record in it, or to the second of a pair: what stands under a record is read with it.
  const parts = address.split('/');
  const first = parts.findIndex(isId);
  // What the portal has once, such as who votes on deals, is put and read at its own address.
  if (first < 0) return method === 'PUT' ? [address] : [];
  const under = parts.findIndex((part, at) => at > first && !isId(part));
  return [parts.slice(0, under < 0 ? parts.length : under).join('/')];
}

/**
 * Whether a request puts something in the place of what the page shows, so that the person must
 * have seen it: a decision, or a form that names the record it corrects.
 */
export function replaces(request: EngineRequest): boolean {
  if (decidesOn(request).length > 0) return true;
  const form = request.body === null ? undefined : parsed(request.body);
  return isObject(form) && isId(form.recordId);
}

/** Records by their addresses, as the API answers with them; one that is not there is left out. */
export type Records = ReadonlyMap<string, unknown>;

/**
 * Whether a record a request decides about is another one now. A request that names the row
 * version it was made for is about the record's own values: what others listed under it since does
 * not matter. The API checks that version too, but after someone went back to an earlier version
 * of the book, another record can have the same one.
 */
function isChanged(
  { headers }: EngineRequest,
  then: unknown,
  now: unknown,
  textOf: (record: unknown) => string | undefined = JSON.stringify,
): boolean {
  if (then === undefined) return false;
  const part = headers[IF_MATCH_HEADER] === undefined ? (record: unknown) => record : ownValues;
  return textOf(part(then)) !== textOf(part(now));
}

/**
 * Why a form does not hold on another version, from its two answers; null when it does. The API
 * holds it against the record as it is and writes it, so it can take the place of a figure its
 * writer never saw. It may do what it did the first time, or less, or fill a gap: the rule the
 * API has for the rows of a file (apps/api/src/book/approve.ts).
 */
function overwrites(first: unknown, second: unknown): string | null {
  const [then, now] = [formRow(first), formRow(second)];
  if (now?.status !== 'promoted') return null;
  const holds =
    then !== null &&
    (now.effect !== 'new' || then.effect === 'new') &&
    now.changes.every(
      ({ field, label, before, after }) =>
        (before === null && then.effect !== 'unchanged') ||
        then.changes.some(
          (one) =>
            one.field === field &&
            one.label === label &&
            one.before === before &&
            one.after === after,
        ),
    );
  if (holds) return null;
  return then?.effect === 'new' && now.effect !== 'new'
    ? `${ADDED_FIRST} Yours would change ${changesOf(now)}.`
    : CHANGED_FIRST;
}

/**
 * Why a change was lost, with what its writer had put in it: a form's figures, or the words of a
 * note. Nothing else shows those now.
 */
function withYours(why: string, { request, answer }: Change): string {
  const row = formRow(answer);
  if (row !== null && row.changes.length > 0)
    return `${sentence(why)} You had changed ${changesOf(row)}.`;
  const body = request.body === null ? undefined : parsed(request.body);
  return isObject(body) && typeof body.note === 'string' && body.note !== ''
    ? `${sentence(why)} You had written: ${body.note}`
    : why;
}

type Ask = (request: EngineRequest) => Promise<EngineResponse>;
interface OnTop {
  kept: Change[];
  lost: LostChange[];
  /** The ids of what was made again. */
  ids: Ids;
}

/**
 * Runs the changes again, in order, on the version that `open` opens. The records they decide
 * about are given as they were when the changes were made; `open` answers with them as they are.
 *
 * What a form does is known once it is done. When one does not hold, the version is opened anew
 * and everything else is put on top without it.
 */
export async function putOnTop(
  changes: readonly Change[],
  then: Records,
  open: () => Promise<Records>,
  ask: Ask,
): Promise<OnTop> {
  const without = new Map<Change, string>();
  for (;;) {
    const known = without.size;
    const result = await runAgain(changes, { then, now: await open() }, without, ask);
    if (without.size === known) return result;
  }
}

/** One run over the changes. `without` holds the forms that do not hold, and is told of others. */
async function runAgain(
  changes: readonly Change[],
  { then, now }: { then: Records; now: Records },
  without: Map<Change, string>,
  ask: Ask,
): Promise<OnTop> {
  const kept: Change[] = [];
  const lost: LostChange[] = [];
  const ids: Ids = new Map();
  // What was done later to the record of a lost change was done on top of it, and what it made
  // is not there. A request that only mentions the record goes on.
  const behind = new Set<string>();
  const unmade = new Set<string>();
  // What was made since the last save is in neither version: its two answers say what it was and is.
  const made = new Map<string, readonly [unknown, unknown]>();
  for (const change of changes) {
    const { request, answer, subject } = change;
    const about = decidesOn(request);
    const named = idsIn([request.path, ...about].join(' '));
    const { id: of } = isObject(answer) ? answer : {};
    const again = async (): Promise<string | null> => {
      const known = without.get(change);
      if (known !== undefined) return known;
      if (about.some((address) => isChanged(request, then.get(address), now.get(address))))
        return CHANGED_FIRST;
      if (named.some((id) => behind.has(id))) return FOLLOWED;
      if ([...named, ...idsIn(request.body ?? '')].some((id) => unmade.has(id))) return FOLLOWED;
      if (
        idsIn(about.join(' ')).some((id) => {
          const [first, second] = made.get(id) ?? [];
          return isChanged(request, first, second, wordsOf);
        })
      )
        return CHANGED_FIRST;
      const renamed = requestNow(request, ids);
      const said = await ask(renamed);
      if (!worked(said)) return whyOf(said);
      const result = jsonOf(said.body);
      const why = overwrites(answer, result);
      if (why !== null) {
        without.set(change, why);
        return why;
      }
      noteIds(answer, result, ids);
      if (isId(of)) made.set(of.toLowerCase(), [answer, result]);
      kept.push({ request: renamed, answer: result, subject });
      return null;
    };
    const why = await again();
    if (why === null) continue;
    lost.push({ what: subjectWithRecord(subject, answer), why: withYours(why, change) });
    for (const id of named) behind.add(id);
    for (const id of [of, openedBy(answer)]) if (isId(id) && !named.includes(id)) unmade.add(id);
  }
  return { kept, lost, ids };
}

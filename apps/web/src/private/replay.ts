/**
 * Putting changes on top of a version someone else saved (decision 0041, D3): the same requests
 * run again in order. A record made the second time has another id than the first time, so later
 * requests that name it are changed to say the new one.
 */

const ID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;
const ONE_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Old id to new id. */
export type Ids = Map<string, string>;

/** Walks two answers of the same request side by side and notes each id that is another one now. */
export function noteIds(before: unknown, after: unknown, ids: Ids): void {
  if (typeof before === 'string' && typeof after === 'string') {
    if (before !== after && ONE_ID.test(before) && ONE_ID.test(after))
      ids.set(before.toLowerCase(), after);
    return;
  }
  if (Array.isArray(before) && Array.isArray(after)) {
    if (before.length === after.length)
      before.forEach((item, index) => {
        noteIds(item, after[index], ids);
      });
    return;
  }
  if (isObject(before) && isObject(after))
    for (const [key, value] of Object.entries(before))
      if (Object.hasOwn(after, key)) noteIds(value, after[key], ids);
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** The text with every old id changed to its new one. */
export function withNewIds(text: string, ids: Ids): string {
  return ids.size === 0 ? text : text.replace(ID, (id) => ids.get(id.toLowerCase()) ?? id);
}

/** An answer's JSON, or undefined when it is not JSON (a file). */
export function jsonOf(body: Uint8Array): unknown {
  try {
    return JSON.parse(new TextDecoder().decode(body)) as unknown;
  } catch {
    return undefined;
  }
}

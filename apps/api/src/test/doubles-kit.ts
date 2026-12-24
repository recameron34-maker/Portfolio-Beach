import { randomUUID } from 'node:crypto';
import type { Test } from 'supertest';
import { expect } from 'vitest';
import { doublePair, doubles } from '@pb/contracts';
import type {
  BookFile,
  BookKind,
  BookValues,
  DoubleCommandBody,
  DoubleKind,
  DoublePair,
  Doubles,
} from '@pb/contracts';
import { bookAs, problemsOf } from './book-kit.js';
import type { Harness } from './harness.js';

/* Joining two records and parting them again, as the page does it. */

export type Pair = readonly [kind: DoubleKind, stays: string, leaves: string];

export interface DoublesAs {
  list: () => Promise<Doubles>;
  get: (pair: Pair) => Test;
  show: (pair: Pair) => Promise<DoublePair>;
  send: (pair: Pair, body: DoubleCommandBody) => Test;
  command: (pair: Pair, body: DoubleCommandBody) => Promise<DoublePair>;
  /** Asks for it as it is shown now. */
  ask: (pair: Pair, more?: Partial<DoubleCommandBody>) => Promise<DoublePair>;
  /** Approves it as it is shown now. */
  approve: (pair: Pair) => Promise<DoublePair>;
}

export function doublesAs(h: Harness, who: string): DoublesAs {
  const path = ([kind, stays, leaves]: Pair): string =>
    `/api/v1/book/doubles/${kind}/${stays}/${leaves}`;
  const get = (at: string): Test => h.http().get(at).set('authorization', h.as(who));
  const show: DoublesAs['show'] = async (pair) =>
    doublePair.parse((await get(path(pair)).expect(200)).body);
  const send: DoublesAs['send'] = (pair, body) =>
    h
      .http()
      .post(`${path(pair)}/commands`)
      .set('authorization', h.as(who))
      .set('idempotency-key', randomUUID())
      .send(body);
  const command: DoublesAs['command'] = async (pair, body) =>
    doublePair.parse((await send(pair, body).expect(200)).body);
  return {
    list: async () => doubles.parse((await get('/api/v1/book/doubles').expect(200)).body),
    get: (pair) => get(path(pair)),
    show,
    send,
    command,
    ask: async (pair, more = {}) =>
      command(pair, {
        command: 'ask',
        reason: 'One and the same, entered under two names',
        digest: (await show(pair)).digest,
        ...more,
      }),
    approve: async (pair) =>
      command(pair, { command: 'approve', digest: (await show(pair)).digest }),
  };
}

/** Asked for by one person and approved by another: two records become one, or two again. */
export async function settle(
  h: Harness,
  pair: Pair,
  {
    takes,
    asker = 'ops.one',
    approver = 'head.one',
  }: { takes?: string[]; asker?: string; approver?: string } = {},
): Promise<DoublePair> {
  await doublesAs(h, asker).ask(pair, takes === undefined ? {} : { takes });
  return doublesAs(h, approver).approve(pair);
}

/** The id of a record by its name, as somebody finds it in the lists. */
export async function idOf(
  h: Harness,
  kind: BookKind,
  name: string,
  who = 'ops.one',
): Promise<string> {
  const { items } = await bookAs(h, who).records(kind, `?q=${encodeURIComponent(name)}&limit=200`);
  const found = items.find(({ values }) => values[kind] === name);
  if (found === undefined) throw new Error(`no ${kind} ${name}`);
  return found.id;
}

/** Enters a record, and says of a name that is close to one on record that it is a new one. */
export async function enterAsNew(
  h: Harness,
  kind: BookKind,
  values: BookValues,
  party: 'sponsor' | 'fund' | 'company' | 'client' | null = null,
): Promise<BookFile> {
  const name = party === null ? undefined : values[party];
  const file = await bookAs(h, 'ops.one').enter({
    kind,
    values,
    ...(typeof name === 'string' && party !== null
      ? { names: [{ party, name, recordId: null }] }
      : {}),
  });
  expect(problemsOf(file.rows)).toEqual([]);
  return file;
}

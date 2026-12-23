import {
  auditChoices,
  auditPage,
  capitalNoticePage,
  clientList,
  investmentPage,
  sponsorPage,
  valuationPage,
  vehicleList,
} from '@pb/contracts';
import { namesHold } from '@pb/workflows';
import type { z } from 'zod';
import type { Recording } from './fixtures.js';

/*
 * A list narrowed by its address (decision 0041, D31). Nobody can record an answer for every word
 * somebody may type, so each list is recorded whole for each reader and what a page asks of it
 * beyond that is taken out of the whole here, by the rules the API asks its database: namesHold of
 * @pb/workflows for words, the value itself for the rest. The recorder stops when a list no longer
 * fits its first page (scripts/build-preview.mjs), so the whole is the whole.
 */

/** A list as the person who asks has it now: its recording with this session's changes over it. */
export type ReadList = (path: string) => Recording | undefined;

type Rule<Row> = (row: Row, asked: string, read: ReadList) => boolean;

interface NarrowedList {
  /** The request the whole of it is recorded under. */
  whole: string;
  /** The answer with the rows that hold everything asked, or null when a filter has no rule here. */
  narrow: (text: string, asked: ReadonlyMap<string, string>, read: ReadList) => string | null;
}

function list<P extends { items: unknown[] }>(
  whole: string,
  page: z.ZodType<P>,
  rules: Readonly<Record<string, Rule<P['items'][number]>>>,
): NarrowedList {
  return {
    whole,
    narrow: (text, asked, read) => {
      if ([...asked.keys()].some((name) => !Object.hasOwn(rules, name))) return null;
      const answer = page.parse(JSON.parse(text));
      const items = answer.items.filter((row) =>
        [...asked].every(([name, value]) => rules[name]?.(row, value, read) === true),
      );
      return JSON.stringify({ ...answer, items });
    },
  };
}

/** One answer of the reader's, read by its contract. */
function answerOf<T>(read: ReadList, path: string, schema: z.ZodType<T>): T | undefined {
  const recording = read(path);
  return recording?.status === 200 ? schema.parse(JSON.parse(recording.text)) : undefined;
}

const VEHICLES = '/api/v1/vehicles';
const CHOICES = '/api/v1/audit/choices';

const vehicleCalled = (read: ReadList, name: string): string | undefined =>
  answerOf(read, VEHICLES, vehicleList)?.items.find((vehicle) => vehicle.name === name)?.id;
const personCalled = (read: ReadList, name: string | null): string | undefined =>
  answerOf(read, CHOICES, auditChoices)?.people.find((person) => person.name === name)?.id;

/** The lists a page narrows and the simulation does not answer itself (routes/). */
export const NARROWED_LISTS: readonly NarrowedList[] = [
  list(VEHICLES, vehicleList, { q: ({ name }, words) => namesHold([name], words) }),
  list('/api/v1/clients', clientList, { q: ({ name }, words) => namesHold([name], words) }),
  list('/api/v1/sponsors?limit=200', sponsorPage, {
    q: ({ name }, words) => namesHold([name], words),
  }),
  list('/api/v1/investments?limit=200', investmentPage, {
    q: (p, words) =>
      namesHold(
        [p.investmentNumber, p.companyName, p.vehicleName, p.sponsorFundName, p.sponsorName],
        words,
      ),
    dealType: (p, dealType) => p.dealType === dealType,
    active: (p, active) => String(p.isActive) === active,
  }),
  list('/api/v1/valuations?limit=200', valuationPage, {
    state: (v, state) => v.state === state,
    // A quarter is asked for by its end, and a version by the quarter its period folds to.
    periodEnd: (v, day) => v.periodEnd === day || v.quarterEnd === day,
    investmentId: (v, id) => v.investmentId === id,
    vehicleId: (v, id, read) => vehicleCalled(read, v.vehicleName) === id,
  }),
  list('/api/v1/capital-notices?limit=200', capitalNoticePage, {
    q: (n, words) =>
      namesHold([n.investmentNumber, n.companyName, n.sponsorFundName, n.vehicleName], words),
    state: (n, state) => n.state === state,
    noticeType: (n, type) => n.noticeType === type,
    vehicleId: (n, id) => n.vehicleId === id,
  }),
  list('/api/v1/audit/events?limit=100', auditPage, {
    q: ({ record }, words) => namesHold([record?.name], words),
    entity: (e, entity) => e.entity === entity,
    entityId: (e, id) => e.entityId === id,
    action: (e, action) => e.action === action,
    actorId: (e, id, read) => personCalled(read, e.actorName) === id,
    from: ({ at }, day) => at.slice(0, 10) >= day,
    to: ({ at }, day) => at.slice(0, 10) <= day,
    show: ({ action }) => !action.endsWith('.read'),
  }),
];

const base = 'http://preview.invalid';

/**
 * What a list answers under filters it was not recorded with, or undefined when the request is of
 * no such list. A refusal of the whole list is the answer of any part of it.
 */
export function narrowedList(url: URL, read: ReadList): Recording | undefined {
  const known = NARROWED_LISTS.find(({ whole }) => new URL(whole, base).pathname === url.pathname);
  if (known === undefined) return undefined;
  const recording = read(known.whole);
  if (recording?.status !== 200) return recording;
  // How many rows a page may have is no filter: every one of these lists fits its first.
  const asked = new Map([...url.searchParams].filter(([name]) => name !== 'limit'));
  const text = known.narrow(recording.text, asked, read);
  return text === null ? undefined : { ...recording, text };
}

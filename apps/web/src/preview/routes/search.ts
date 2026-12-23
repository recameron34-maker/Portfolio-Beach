import {
  SEARCH_SHOWN,
  capitalNoticePage,
  clientList,
  investmentDetail,
  mayCall,
  opportunityPage,
  searchQuery,
  sponsorContactList,
  sponsorDetail,
  sponsorPage,
  taskPage,
  taskState,
  vehicleList,
} from '@pb/contracts';
import type {
  InvestmentSummary,
  SearchAnswer,
  SearchGroup,
  SearchHit,
  SearchKind,
} from '@pb/contracts';
import { namesHold, searchWords } from '@pb/workflows';
import type { z } from 'zod';
import { LIST_LIMIT } from '../../app/queries.js';
import { jsonResponse } from '../problems.js';
import { ensureOpportunities } from '../state.js';
import { NOT_VISIBLE, byText, defineSimRoute } from './common.js';
import type { SimContext } from './common.js';
import { documentsFound } from './documents.js';
import { opportunityVisibleTo } from './pipeline.js';
import { investmentsOf, recordsOf } from './records.js';
import type { ReaderRecords } from './records.js';

/*
 * The search box of the shell (decision 0041, D31) over what this session shows: every kind is
 * looked for in the answers its own pages get, as the person who asks, so a record past a wall is
 * neither here nor counted. The names are those the pages carry; the other names of a record are
 * not recorded, and neither is a company with no position. Nobody writes a note in the demo, so it
 * has none to find.
 */

/** What one kind of record is looked for in. */
interface Reader {
  /** What a page of the reader's gets for this address; null where they are refused. */
  read: ReaderRecords['ask'];
  ctx: SimContext;
  credential: string;
  words: string;
}

interface Hit<K extends SearchKind> {
  hit: SearchHit<K>;
  /** What the record itself is called. */
  own: readonly (string | null)[];
  /** What it is looked for under as well. */
  under?: readonly (string | null)[];
  /** What is done stands after what is open, however it was found. */
  isDone?: boolean;
  /** Where it stands among the others found: those called so themselves first, then by this. */
  by: string;
}

/** The records the words find: the ones called so themselves first, at most five, and how many. */
function found<K extends SearchKind>(
  kind: K,
  words: string,
  records: readonly Hit<K>[],
): SearchGroup {
  const hits = records
    .filter(({ own, under = [] }) => namesHold([...own, ...under], words))
    .map((record) => ({ ...record, isItself: namesHold(record.own, words) }))
    .sort(
      (a, b) =>
        Number(a.isDone ?? false) - Number(b.isDone ?? false) ||
        Number(b.isItself) - Number(a.isItself) ||
        byText(a.by, b.by),
    );
  // The kind and its rows are of one member of the union, which TypeScript cannot follow.
  return {
    kind,
    total: hits.length,
    items: hits.slice(0, SEARCH_SHOWN).map(({ hit }) => hit),
  } as unknown as SearchGroup;
}

const lower = (text: string): string => text.toLowerCase();
/** The whole of a list that is read by pages: the demo holds no more than one. */
const wholeOf = (list: string): string => `/api/v1/${list}?limit=${LIST_LIMIT}`;
/** Later days first, in an order that goes up. */
const laterFirst = (day: string): string => String(99_999_999 - Number(day.replaceAll('-', '')));

const sponsorsOf = async ({ read }: Reader): Promise<z.output<typeof sponsorPage>['items']> =>
  (await read(wholeOf('sponsors'), sponsorPage))?.items ?? [];

async function companies(reader: Reader): Promise<Hit<'company'>[]> {
  const byCompany = new Map<string, InvestmentSummary[]>();
  for (const position of await investmentsOf(reader.read))
    byCompany.set(position.companyName, [...(byCompany.get(position.companyName) ?? []), position]);
  const hits: Hit<'company'>[] = [];
  for (const [name, positions] of byCompany) {
    const [first] = positions;
    if (first === undefined || !namesHold([name], reader.words)) continue;
    const one = await reader.read(`/api/v1/investments/${first.id}`, investmentDetail);
    if (one === null) continue;
    const investmentId = positions.length === 1 ? first.id : null;
    const hit = { id: one.companyId, name, positions: positions.length, investmentId };
    hits.push({ hit, own: [name], by: lower(name) });
  }
  return hits;
}

/** Every kind in the order it is shown, with the route whose roles read it. */
const KINDS: readonly {
  asOn: string;
  ask: (reader: Reader) => Promise<SearchGroup>;
}[] = [
  {
    asOn: '/vehicles',
    ask: async ({ read, words }) =>
      found(
        'vehicle',
        words,
        ((await read('/api/v1/vehicles', vehicleList))?.items ?? []).map(
          ({ id, name, vehicleType, vintage }) => ({
            hit: { id, name, vehicleType, vintage },
            own: [name],
            by: lower(name),
          }),
        ),
      ),
  },
  {
    asOn: '/clients',
    ask: async ({ read, words }) =>
      found(
        'client',
        words,
        ((await read('/api/v1/clients', clientList))?.items ?? []).map(({ id, name }) => ({
          hit: { id, name },
          own: [name],
          by: lower(name),
        })),
      ),
  },
  {
    asOn: '/investments',
    ask: async (reader) =>
      found(
        'investment',
        reader.words,
        (await investmentsOf(reader.read)).map((p) => ({
          hit: {
            id: p.id,
            investmentNumber: p.investmentNumber,
            companyName: p.companyName,
            vehicleName: p.vehicleName,
            isActive: p.isActive,
          },
          own: [p.investmentNumber, p.companyName],
          under: [p.vehicleName, p.sponsorFundName, p.sponsorName],
          by: p.investmentNumber,
        })),
      ),
  },
  {
    asOn: '/sponsors',
    ask: async (reader) =>
      found(
        'sponsor',
        reader.words,
        (await sponsorsOf(reader)).map(({ id, name }) => ({
          hit: { id, name },
          own: [name],
          by: lower(name),
        })),
      ),
  },
  {
    asOn: '/sponsors/{id}',
    ask: async (reader) => {
      const funds: Hit<'fund'>[] = [];
      for (const { id: sponsorId, name: sponsorName } of await sponsorsOf(reader))
        for (const { id, name } of (
          await reader.read(`/api/v1/sponsors/${sponsorId}`, sponsorDetail)
        )?.funds ?? [])
          funds.push({
            hit: { id, name, sponsorId, sponsorName },
            own: [name],
            under: [sponsorName],
            by: lower(name),
          });
      return found('fund', reader.words, funds);
    },
  },
  {
    asOn: '/investments',
    ask: async (reader) => found('company', reader.words, await companies(reader)),
  },
  {
    asOn: '/sponsors/{id}/contacts',
    ask: async (reader) => {
      const contacts: Hit<'contact'>[] = [];
      for (const { id: sponsorId, name: sponsorName } of await sponsorsOf(reader))
        for (const { id, fullName, title, email } of (
          await reader.read(`/api/v1/sponsors/${sponsorId}/contacts`, sponsorContactList)
        )?.items ?? [])
          contacts.push({
            hit: { id, fullName, title, sponsorId, sponsorName },
            own: [fullName, email],
            under: [sponsorName],
            by: lower(fullName),
          });
      return found('contact', reader.words, contacts);
    },
  },
  {
    asOn: '/opportunities',
    ask: async ({ read, words }) =>
      found(
        'deal',
        words,
        ((await read(wholeOf('opportunities'), opportunityPage))?.items ?? []).map(
          (deal) => ({
            hit: {
              id: deal.id,
              name: deal.name,
              stage: deal.stage,
              sponsorName: deal.sponsor.name === NOT_VISIBLE ? null : deal.sponsor.name,
            },
            own: [deal.name, deal.companyName],
            by: laterFirst(deal.receivedDate),
          }),
        ),
      ),
  },
  {
    asOn: '/capital-notices',
    ask: async ({ read, words }) =>
      found(
        'notice',
        words,
        ((await read(wholeOf('capital-notices'), capitalNoticePage))?.items ?? []).map(
          (n) => ({
            hit: {
              id: n.id,
              noticeType: n.noticeType,
              state: n.state,
              about: n.companyName ?? n.sponsorFundName,
              vehicleName: n.vehicleName,
              dueDate: n.dueDate,
            },
            own: [n.investmentNumber, n.companyName, n.sponsorFundName, n.vehicleName],
            by: laterFirst(n.dueDate),
          }),
        ),
      ),
  },
  {
    asOn: '/documents',
    ask: ({ ctx, credential, words }) => {
      const documents = documentsFound(ctx, credential, words);
      return Promise.resolve({
        kind: 'document',
        total: documents.length,
        items: documents.slice(0, SEARCH_SHOWN),
      });
    },
  },
  {
    asOn: '/tasks',
    ask: async ({ read, words }) => {
      const lists = await Promise.all(
        taskState.options.map((state) => read(`${wholeOf('tasks')}&state=${state}`, taskPage)),
      );
      return found(
        'task',
        words,
        lists
          .flatMap((list) => list?.items ?? [])
          .map(({ id, title, state, dueDate, owner, about }) => ({
            hit: { id, title, state, dueDate, owner: owner?.name ?? null, about },
            own: [title],
            isDone: state !== 'open',
            by: `${dueDate ?? '9999'} ${id}`,
          })),
      );
    },
  },
  {
    asOn: '/opportunities/{id}',
    ask: ({ ctx, credential, words }) =>
      Promise.resolve(
        found(
          'diligence',
          words,
          [...ensureOpportunities(ctx.state, ctx.recordings).values()]
            .filter((deal) => opportunityVisibleTo(ctx, credential, deal))
            .flatMap(({ row, tasks }) =>
              tasks.map((task) => ({
                hit: {
                  id: task.id,
                  title: task.title,
                  status: task.status,
                  opportunityId: row.id,
                  dealName: row.name,
                },
                own: [task.title],
                under: [row.name],
                isDone: task.status !== 'open',
                by: task.dueDate ?? '9999',
              })),
            ),
        ),
      ),
  },
];

/** GET /api/v1/search: at most five of each kind beside how many there are. */
export const searchRoute = defineSimRoute({
  method: 'GET',
  path: '/api/v1/search',
  what: 'query',
  body: null,
  query: searchQuery,
  handle: async ({ query: { q }, credential, actor }, ctx) => {
    const groups: SearchAnswer['groups'] = [];
    const reader: Reader = {
      read: recordsOf(ctx, credential).ask,
      ctx,
      credential,
      words: q,
    };
    if (searchWords(q).length > 0)
      for (const { asOn, ask } of KINDS)
        if (mayCall(actor.roles, 'GET', asOn)) {
          const group = await ask(reader);
          if (group.total > 0) groups.push(group);
        }
    return jsonResponse(200, { q, groups } satisfies SearchAnswer, { simulated: true });
  },
});

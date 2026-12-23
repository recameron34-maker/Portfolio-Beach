import { dateWords } from '@pb/calc';
import {
  capitalNoticeDetail,
  changeRequestRow,
  clientList,
  commitmentList,
  documentDetail,
  investmentPage,
  opportunityDetail,
  opportunityPage,
  reportPackageRow,
  sponsorPage,
  taxonomy,
  valuationDetail,
  vehicleList,
} from '@pb/contracts';
import type {
  FundCommitmentRow,
  InvestmentSummary,
  RecordKey,
  RecordKind,
  RecordRef,
} from '@pb/contracts';
import type { z } from 'zod';
import { LIST_LIMIT } from '../../app/queries.js';
import { OPPORTUNITIES_PATH, ensureOpportunities } from '../state.js';
import { byText, canOpen } from './common.js';
import type { SimContext } from './common.js';
import { visibleDocument } from './documents.js';

/*
 * What a record of the demo is called, for one reader (apps/api/src/work/records.ts): read from
 * the lists and pages they open anyway, so a wall, a role and a client's own share decide here
 * what they decide there. A record they do not read has no name.
 */

export interface ReaderRecords {
  /** What the reader's own page is answered as the session stands; null where they are refused it. */
  ask: <T>(path: string, schema: z.ZodType<T>) => Promise<T | null>;
  /** The record by name, or null for one the reader does not read. */
  ref(key: RecordKey): Promise<RecordRef | null>;
}

type Ask = ReaderRecords['ask'];
type Refs = ReadonlyMap<string, RecordRef>;

const at = (entity: RecordKind, id: string | null): RecordKey | null =>
  id === null ? null : { entity, id };

export const pagePath = (path: string, id: string): string =>
  `/api/v1/${path}/${encodeURIComponent(id)}`;

/** The records of one reader for one request: each page is asked for once. */
export function recordsOf(ctx: SimContext, credential: string): ReaderRecords {
  const answers = new Map<string, Promise<unknown>>();
  const ask = async <T>(path: string, schema: z.ZodType<T>): Promise<T | null> => {
    const asked = answers.get(path) ?? ctx.ask(credential, path);
    answers.set(path, asked);
    const body = await asked;
    return body === null ? null : schema.parse(body);
  };
  const lists = new Map<RecordKind, Promise<Refs>>();
  const ref = async (key: RecordKey): Promise<RecordRef | null> => {
    const list = LISTS[key.entity];
    if (list === undefined) return (await PAGES[key.entity]?.(ask, key.id, ctx)) ?? null;
    const named = lists.get(key.entity) ?? list(ask);
    lists.set(key.entity, named);
    return (await named).get(key.id) ?? null;
  };
  return { ask, ref };
}

/** The records of a kind by id, the first of each: a company is held by several positions. */
function refsOf(
  entity: RecordKind,
  rows: readonly { id: string | null; name: string | null; under?: RecordKey | null }[],
): Refs {
  const out = new Map<string, RecordRef>();
  for (const { id, name, under = null } of rows)
    if (id !== null && name !== null && !out.has(id)) out.set(id, { entity, id, name, under });
  return out;
}

const INVESTMENTS_PATH = `/api/v1/investments?limit=${String(LIST_LIMIT)}`;

/** The positions a reader opens, by number. */
export async function investmentsOf(ask: Ask): Promise<InvestmentSummary[]> {
  const listed = (await ask(INVESTMENTS_PATH, investmentPage))?.items ?? [];
  return listed.toSorted((a, b) => byText(a.investmentNumber, b.investmentNumber));
}

const commitmentsOf = async (ask: Ask): Promise<FundCommitmentRow[]> =>
  (await ask('/api/v1/commitments', commitmentList))?.items ?? [];

/** The kinds a list names. */
const LISTS: Partial<Record<RecordKind, (ask: Ask) => Promise<Refs>>> = {
  'core.vehicle': async (ask) =>
    refsOf('core.vehicle', (await ask('/api/v1/vehicles', vehicleList))?.items ?? []),
  'core.client': async (ask) =>
    refsOf('core.client', (await ask('/api/v1/clients', clientList))?.items ?? []),
  'core.sponsor': async (ask) =>
    refsOf(
      'core.sponsor',
      (await ask(`/api/v1/sponsors?limit=${String(LIST_LIMIT)}`, sponsorPage))?.items ?? [],
    ),
  'core.investment': async (ask) =>
    refsOf(
      'core.investment',
      (await investmentsOf(ask)).map(({ id, companyName, vehicleName }) => ({
        id,
        name: `${companyName}, ${vehicleName}`,
      })),
    ),
  'core.portfolio_company': async (ask) =>
    refsOf(
      'core.portfolio_company',
      (await investmentsOf(ask)).map((held) => ({
        id: held.companyId,
        name: held.companyName,
        under: at('core.investment', held.id),
      })),
    ),
  'core.sponsor_fund': async (ask) =>
    refsOf(
      'core.sponsor_fund',
      [...(await commitmentsOf(ask)), ...(await investmentsOf(ask))].map((held) => ({
        id: held.sponsorFundId,
        name: held.sponsorFundName,
        under: at('core.sponsor', held.sponsorId),
      })),
    ),
  'core.commitment': async (ask) =>
    refsOf(
      'core.commitment',
      (await commitmentsOf(ask)).map((one) => ({
        id: one.id,
        name: `${one.sponsorFundName}, ${one.vehicleName}`,
        under: at('core.sponsor', one.sponsorId),
      })),
    ),
  'deal.opportunity': async (ask) =>
    refsOf('deal.opportunity', (await ask(OPPORTUNITIES_PATH, opportunityPage))?.items ?? []),
};

/**
 * The kinds a page of their own names. Nothing on a page of the demo is said about the others (a
 * closing, a base case, an interaction), so they have no name here.
 */
const PAGES: Partial<
  Record<RecordKind, (ask: Ask, id: string, ctx: SimContext) => Promise<RecordRef | null>>
> = {
  'deal.diligence_task': async (ask, id, ctx) => {
    const deals = [...ensureOpportunities(ctx.state, ctx.recordings).values()];
    const dealId = deals.find(({ tasks }) => tasks.some((task) => task.id === id))?.row.id;
    if (dealId === undefined) return null;
    const shown = await ask(pagePath('opportunities', dealId), opportunityDetail);
    const name = shown?.diligenceTasks.find((task) => task.id === id)?.title;
    return name === undefined
      ? null
      : { entity: 'deal.diligence_task', id, name, under: at('deal.opportunity', dealId) };
  },
  'mon.valuation': async (ask, id) => {
    const value = await ask(pagePath('valuations', id), valuationDetail);
    return value === null
      ? null
      : {
          entity: 'mon.valuation',
          id,
          name: `Value of ${value.companyName}, ${value.vehicleName}, ${dateWords(value.periodEnd)}`,
          under: at('core.investment', value.investmentId),
        };
  },
  'mon.capital_notice': async (ask, id) => {
    const notice = await ask(pagePath('capital-notices', id), capitalNoticeDetail);
    if (notice === null) return null;
    const terms = (await ask('/api/v1/taxonomy', taxonomy))?.domains.flatMap((d) => d.terms) ?? [];
    const type = terms.find(({ code }) => code === notice.noticeType)?.label ?? 'Notice';
    const whose = notice.companyName ?? notice.sponsorFundName;
    return {
      entity: 'mon.capital_notice',
      id,
      name: [type, ...(whose === null ? [] : [whose]), `due ${dateWords(notice.dueDate)}`].join(
        ', ',
      ),
      under: at('core.investment', notice.investmentId),
    };
  },
  'mon.deal_change_request': async (ask, id) => {
    const request = await ask(pagePath('change-requests', id), changeRequestRow);
    return request === null
      ? null
      : {
          entity: 'mon.deal_change_request',
          id,
          name: request.summary,
          under: at('core.investment', request.investmentId),
        };
  },
  'doc.document': async (ask, id) => {
    const paper = await ask(pagePath('documents', id), documentDetail);
    return paper === null ? null : { entity: 'doc.document', id, name: paper.title, under: null };
  },
  'rpt.package': async (ask, id) => {
    const pack = await ask(pagePath('report-packages', id), reportPackageRow);
    return pack === null
      ? null
      : {
          entity: 'rpt.package',
          id,
          name: `Package of ${pack.client.name}, ${dateWords(pack.periodEnd)}`,
          under: at('core.client', pack.client.id),
        };
  },
};

/**
 * Whether a person is inside the walls of a record (pb.person_inside), as far as the recordings
 * tell: by the paper, the position or the deal it is or stands under. A role is no wall, so it is
 * not asked about here.
 */
export function insideWalls(ctx: SimContext, credential: string, record: RecordRef): boolean {
  if (record.entity === 'doc.document')
    return visibleDocument(ctx, credential, record.id) !== undefined;
  return [record, record.under].every((one) => {
    if (one?.entity === 'core.investment') return canOpen(ctx, credential, one.id);
    if (one?.entity === 'deal.opportunity')
      return ctx.recordings.status(credential, pagePath('opportunities', one.id)) !== 404;
    return true;
  });
}

import { cashFlowListQuery, cashFlowPage } from '@pb/contracts';
import type { CashFlowRow, CashFlowTotals } from '@pb/contracts';
import { apartOf, ledgerTotals, shownTogether } from '@pb/workflows';
import type { z } from 'zod';
import { LIST_LIMIT } from '../../app/queries.js';
import { jsonResponse, problem } from '../problems.js';
import { defineSimRoute } from './common.js';
import type { SimContext } from './common.js';
import { investmentsOf, recordsOf } from './records.js';

/*
 * The ledger (docs/04 M16, decision 0041 D27) in the browser. Every payment a reader sees is
 * recorded in one answer. What the page asks for beyond that is taken out of it here, added up by
 * the rule the API adds up by (@pb/workflows), and set beside what the investments show, which is
 * known for the day of the demo alone.
 */

/** The request the whole of it is recorded under. */
export const LEDGER_PATH = `/api/v1/cash-flows?limit=${String(LIST_LIMIT)}`;

type Asked = Omit<z.infer<typeof cashFlowListQuery>, 'limit' | 'cursor'>;

/** The investments, the vehicles, the funds or the sponsors asked for, of a payment or of a position. */
const isOf = (
  row: Pick<CashFlowRow, 'investmentId' | 'vehicleId' | 'sponsorFundId' | 'sponsorId'>,
  asked: Asked,
): boolean =>
  (asked.vehicleId ?? row.vehicleId) === row.vehicleId &&
  (asked.investmentId ?? row.investmentId) === row.investmentId &&
  (asked.sponsorFundId ?? row.sponsorFundId) === row.sponsorFundId &&
  (asked.sponsorId ?? row.sponsorId) === row.sponsorId;

/** Every word asked for is in one of the names, whatever its case. */
function isCalled(row: CashFlowRow, words: string): boolean {
  const names = [
    row.investmentNumber,
    row.companyName,
    row.sponsorFundName,
    row.vehicleName,
    row.clientName,
    row.sponsorName,
  ];
  const all = names.join(' ').toLowerCase();
  return words
    .toLowerCase()
    .split(/\s+/)
    .every((word) => all.includes(word));
}

const isAsked = (row: CashFlowRow, asked: Asked): boolean =>
  isOf(row, asked) &&
  (asked.flowType ?? row.flowType) === row.flowType &&
  (asked.from ?? row.date) <= row.date &&
  (asked.to ?? row.date) >= row.date &&
  isCalled(row, (asked.q ?? '').trim());

/** What some of the payments come to, and what the pages show of the same investments today. */
async function totalsOf(
  ctx: SimContext,
  credential: string,
  asked: Asked,
  rows: readonly CashFlowRow[],
): Promise<Omit<CashFlowTotals, 'currency'>> {
  const today = ctx.recordings.asOf;
  const asOf = asked.to ?? today;
  const held = await investmentsOf(recordsOf(ctx, credential).ask);
  const entered = new Map(held.map(({ id, entryDate }) => [id, entryDate]));
  const payments = rows.map((row) => {
    const entryDate = entered.get(row.investmentId ?? '') ?? null;
    return { ...row, count: 1, why: apartOf({ ...row, entryDate }, row.date > asOf, asOf) };
  });
  const isShown =
    asOf === today &&
    asked.flowType === undefined &&
    asked.from === undefined &&
    asked.q === undefined;
  const positions = held
    .filter((one) => isShown && isOf({ ...one, investmentId: one.id }, asked))
    .map(({ id, payments: basis, invested, distributions }) => ({
      payments: basis,
      invested,
      distributions,
      listed: ledgerTotals(payments.filter((row) => row.investmentId === id && row.date <= asOf)),
    }));
  return {
    ...ledgerTotals(payments),
    shown: positions.length === 0 ? null : { asOf, ...shownTogether(positions) },
  };
}

/** GET /api/v1/cash-flows: the recorded payments, narrowed, a page at a time, and what they come to. */
export const cashFlowsRoute = defineSimRoute({
  method: 'GET',
  path: '/api/v1/cash-flows',
  what: 'query',
  body: null,
  query: cashFlowListQuery,
  handle: async ({ credential, url, query }, ctx) => {
    const recorded = ctx.recordings.read(credential, LEDGER_PATH, cashFlowPage);
    if (recorded === undefined || recorded.totals === null)
      return problem(404, 'not-found', 'This request is outside the recorded preview', {
        instance: url.pathname,
      });
    const { limit, cursor, ...asked } = query;
    const rows = recorded.items.filter((row) => isAsked(row, asked));
    // The id of the last payment of a page finds the next one: the page never reads what it says.
    const start = rows.findIndex(({ id }) => id === cursor) + 1;
    const items = rows.slice(start, start + limit);
    const { currency } = recorded.totals;
    const isWhole = Object.keys(asked).length === 0;
    return jsonResponse(200, {
      items,
      nextCursor: start + limit < rows.length ? (items.at(-1)?.id ?? null) : null,
      totals:
        cursor !== undefined
          ? null
          : isWhole
            ? recorded.totals
            : { currency, ...(await totalsOf(ctx, credential, asked, rows)) },
    });
  },
});

import { createElement } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { QueryKey, UseMutationResult } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import type * as Client from '../api/client.js';
import { investmentValueCreationQuery } from '../pages/analytics/value-creation-queries.js';
import { readingKey } from '../pages/book/held-files.js';
import {
  underwritingQuery,
  useSaveUnderwritingCase,
  useUnderwritingCommand,
} from '../pages/deal/underwriting-api.js';
import { cashFlowsQuery } from '../pages/capital/api.js';
import {
  dealLimitsQuery,
  useOpportunityCommand,
  usePutAllocations,
} from '../pages/pipeline/api.js';
import { classesQuery, saleQuery } from '../pages/securities/api.js';
import { useValuationBatchCommand } from '../pages/valuations/api.js';
import { suggestionQuery } from '../pages/valuations/suggestions-api.js';
import { useWeeklyCommand } from '../pages/weekly/mutations.js';
import {
  useCapitalNoticeCommand,
  useExtractionRunCommand,
  useIntakeCommand,
  useValuationCommand,
} from './mutations.js';
import {
  capitalLeftQuery,
  companiesQuery,
  companyQuery,
  investmentPerformanceQuery,
  limitsQuery,
  missingQuery,
  partsSoldQuery,
  sponsorQuery,
  vehicleCapitalLeftQuery,
  vehicleQuery,
} from './queries.js';

/*
 * What is missing is read again after every write that can close a gap, or change what is said of
 * one (docs/04 M1, decision 0041 D17): the answer is held for a minute, and somebody who has just
 * confirmed a base case must not read that it still waits. So are the figures of a position, which
 * are held as long: who has just recorded its payment must not read its return without it. The
 * forms and files of the book read everything again (pages/book/api.ts), so these are the writes
 * beside them.
 */

/** Every answer with a figure of a position in it that is held: for a minute, or while a file waits. */
const FIGURES: QueryKey[] = [
  investmentPerformanceQuery('a').queryKey,
  underwritingQuery('a').queryKey,
  investmentValueCreationQuery('a').queryKey,
  classesQuery('a').queryKey,
  saleQuery('a', {}).queryKey,
  suggestionQuery('a').queryKey,
  vehicleQuery('a').queryKey,
  sponsorQuery('a').queryKey,
  companiesQuery.queryKey,
  companyQuery('a').queryKey,
  cashFlowsQuery({}).queryKey,
  partsSoldQuery.queryKey,
  capitalLeftQuery.queryKey,
  vehicleCapitalLeftQuery('a').queryKey,
  limitsQuery().queryKey,
  limitsQuery({ vehicleId: 'a' }).queryKey,
  // What a file still on Add files would change, compared with what is on record.
  [...readingKey('a'), {}],
];

vi.mock('../api/client.js', async (original) => ({
  ...(await original<typeof Client>()),
  api: () => Promise.resolve({ id: 'a', run: { id: 'a' } }),
}));

/** Which of the answers held are read again once these variables were sent through the hook. */
async function readAgain<T, V>(
  hook: () => UseMutationResult<T, Error, V>,
  variables: V,
): Promise<QueryKey[]> {
  const client = new QueryClient();
  for (const key of [missingQuery.queryKey, dealLimitsQuery('a').queryKey, ...FIGURES])
    client.setQueryData(key, {});
  const { result } = renderHook(hook, {
    wrapper: ({ children }) => createElement(QueryClientProvider, { client }, children),
  });
  act(() => result.current.mutate(variables));
  await waitFor(() => expect(result.current.isSuccess).toBe(true));
  return client
    .getQueryCache()
    .getAll()
    .filter(({ state }) => state.isInvalidated)
    .map(({ queryKey }) => queryKey);
}

const body = { command: 'approve' as const };

type Write = [string, () => Promise<QueryKey[]>];

const MOVES_FIGURES: Write[] = [
  [
    'a valuation is locked',
    () => readAgain(useValuationCommand, { id: 'a', body: { command: 'lock' } }),
  ],
  [
    'valuations are locked together',
    () => readAgain(useValuationBatchCommand, { command: 'lock', ids: ['a'] }),
  ],
  [
    'a payment is recorded from a notice',
    () => readAgain(useCapitalNoticeCommand, { id: 'a', body: { command: 'confirmFunding' } }),
  ],
  ['rows of an export are approved', () => readAgain(useIntakeCommand, { id: 'a', body })],
  [
    'a statement or a report is approved',
    () => readAgain(useExtractionRunCommand, { id: 'a', body }),
  ],
  ['weekly values are approved', () => readAgain(useWeeklyCommand, { id: 'a', body })],
  [
    'a deal becomes a position',
    () => readAgain(useOpportunityCommand, { id: 'a', body: { command: 'advance' } }),
  ],
];

const OF_BASE_CASES: Write[] = [
  [
    'a base case is drafted',
    () =>
      readAgain(() => useSaveUnderwritingCase('a'), {
        body: {
          caseDate: '2024-05-31',
          plannedExitDate: '2029-05-31',
          grossMoic: '2.5',
          grossIrr: '0.2',
        },
      }),
  ],
  [
    'a base case is confirmed',
    () =>
      readAgain(() => useUnderwritingCommand('a'), {
        id: 'a',
        rowVersion: 1,
        body: { command: 'confirm' },
      }),
  ],
];

it.each([...MOVES_FIGURES, ...OF_BASE_CASES])(
  'reads what is missing again when %s',
  async (_, keys) => {
    expect(await keys()).toContainEqual(['missing']);
  },
);

it.each(MOVES_FIGURES)('reads every figure of a position again when %s', async (_, keys) => {
  expect(await keys()).toEqual(expect.arrayContaining(FIGURES));
});

// A deal agreed takes of what a vehicle has left and of its limits, and the page of its company names it.
it('reads what a vehicle has left, and its limits, again when it gets a part of a deal', async () => {
  expect(await readAgain(usePutAllocations, { id: 'a', body: { allocations: [] } })).toEqual(
    expect.arrayContaining([
      capitalLeftQuery.queryKey,
      vehicleCapitalLeftQuery('a').queryKey,
      limitsQuery({ vehicleId: 'a' }).queryKey,
      dealLimitsQuery('a').queryKey,
      companyQuery('a').queryKey,
    ]),
  );
});

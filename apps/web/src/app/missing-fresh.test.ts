import { createElement } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { UseMutationResult } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import type * as Client from '../api/client.js';
import { useSaveUnderwritingCase, useUnderwritingCommand } from '../pages/deal/underwriting-api.js';
import { useOpportunityCommand } from '../pages/pipeline/api.js';
import { useValuationBatchCommand } from '../pages/valuations/api.js';
import { useWeeklyCommand } from '../pages/weekly/mutations.js';
import {
  useCapitalNoticeCommand,
  useExtractionRunCommand,
  useIntakeCommand,
  useValuationCommand,
} from './mutations.js';

/*
 * What is missing is read again after every write that can close a gap, or change what is said of
 * one (docs/04 M1, decision 0041 D17): the answer is held for a minute, and somebody who has just
 * confirmed a base case must not read that it still waits. The forms and files of the book read
 * everything again (pages/book/api.ts), so these are the writes beside them.
 */

vi.mock('../api/client.js', async (original) => ({
  ...(await original<typeof Client>()),
  api: () => Promise.resolve({ id: 'a', run: { id: 'a' } }),
}));

/** What is read again once these variables were sent through the hook. */
async function readAgain<T, V>(
  hook: () => UseMutationResult<T, Error, V>,
  variables: V,
): Promise<unknown[]> {
  const client = new QueryClient();
  const spy = vi.spyOn(client, 'invalidateQueries');
  const { result } = renderHook(hook, {
    wrapper: ({ children }) => createElement(QueryClientProvider, { client }, children),
  });
  act(() => result.current.mutate(variables));
  await waitFor(() => expect(result.current.isSuccess).toBe(true));
  return spy.mock.calls.map(([filters]) => filters?.queryKey);
}

const body = { command: 'approve' as const };

it.each([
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
])('reads what is missing again when %s', async (_, keys) => {
  expect(await keys()).toContainEqual(['missing']);
});

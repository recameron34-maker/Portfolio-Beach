import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import { useBookWrite } from './api.js';

/* What the pages know of the book once something in it changed. */

describe('after something was added to the book', () => {
  /** My work as it was read from the empty book, and is not on screen now. */
  const ELSEWHERE = ['work', 'who=mine'];
  let client: QueryClient;
  let read: ReturnType<typeof vi.fn<() => Promise<string>>>;

  beforeEach(() => {
    client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    client.setQueryData(ELSEWHERE, 'nothing waits');
    read = vi.fn<() => Promise<string>>().mockResolvedValue('one file waits');
  });
  afterEach(() => {
    cleanup();
    client.clear();
  });

  const open = async (write: () => Promise<string>) => {
    const wrapper = ({ children }: { children: ReactNode }): ReactNode => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    );
    const page = renderHook(
      () => ({
        onScreen: useQuery({ queryKey: ['book-files'], queryFn: read }),
        add: useBookWrite(write),
      }),
      { wrapper },
    );
    await waitFor(() => {
      expect(page.result.current.onScreen.data).toBe('one file waits');
    });
    return page;
  };

  it('no page opens on what it was told of the book before; the one on screen reads again', async () => {
    const page = await open(() => Promise.resolve('added'));
    let answer: (said: string) => void = () => undefined;
    read.mockReturnValue(new Promise((done) => (answer = done)));
    await act(() => page.result.current.add.mutateAsync(undefined));
    expect(client.getQueryData(ELSEWHERE)).toBeUndefined();
    // What is on screen stays there until the new answer has come.
    expect(read).toHaveBeenCalledTimes(2);
    expect(page.result.current.onScreen.data).toBe('one file waits');
    await act(async () => {
      answer('no file waits');
      await Promise.resolve();
    });
    await waitFor(() => {
      expect(page.result.current.onScreen.data).toBe('no file waits');
    });
  });

  it('keeps it when nothing was added, for whoever has no answer', async () => {
    const page = await open(() => Promise.reject(new Error('no answer')));
    await act(async () => {
      await page.result.current.add.mutateAsync(undefined).catch(() => undefined);
    });
    expect(client.getQueryData(ELSEWHERE)).toBe('nothing waits');
    expect(read).toHaveBeenCalledTimes(1);
  });
});

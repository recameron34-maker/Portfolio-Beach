import { lazy, Suspense, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { useMutation } from '@tanstack/react-query';
import { REASON_NEEDED } from '@pb/contracts';
import { ApiError } from '../api/client.js';
import { describeActionError } from '../app/mutations.js';
import { lowerFirst } from '../lib/format.js';

/** Asked for now and then, and it draws on the frame this button stands in. */
const ReasonDialog = lazy(async () => ({
  default: (await import('./WorkflowActions.js')).ReasonDialog,
}));

/**
 * The making of a file when somebody asks for one: what it holds is read, and then written, handed
 * to the browser and told. Where the portal needs to know what a large one is for (SEC-5.5), the
 * person is asked, and what was read waits for the answer.
 */
export function useDownload<Rows>({
  read,
  make,
  onSaid,
}: {
  read: () => Promise<Rows>;
  /** Writes it, hands it over and says so. */
  make: (rows: Rows, reason: string | undefined) => Promise<string>;
  onSaid?: ((tone: 'good' | 'bad', words: string) => void) | undefined;
}): { start: () => void; isMaking: boolean; said: string; question: ReactNode } {
  /** Why a reason is needed, while it is asked for. */
  const [asked, setAsked] = useState<string | null>(null);
  const held = useRef<{ rows: Rows } | null>(null);
  const notMade = (error: Error): string =>
    `Nothing was downloaded: ${lowerFirst(describeActionError(error))}`;
  const download = useMutation({
    // With no connection it fails and says so, and does not wait for one.
    networkMode: 'always',
    mutationFn: async (reason: string | undefined) => {
      held.current ??= { rows: await read() };
      return make(held.current.rows, reason);
    },
    onError: (error) => {
      if (error instanceof ApiError && error.code === REASON_NEEDED) return setAsked(error.message);
      held.current = null;
      onSaid?.('bad', notMade(error));
    },
    onSuccess: (words) => {
      held.current = null;
      onSaid?.('good', words);
    },
  });
  return {
    start: () => download.mutate(undefined),
    isMaking: download.isPending,
    said:
      download.data ?? (download.error === null || asked !== null ? '' : notMade(download.error)),
    question:
      asked === null ? null : (
        <Suspense fallback={null}>
          <ReasonDialog
            title="Download"
            subject={asked}
            onCancel={() => {
              setAsked(null);
              held.current = null;
              download.reset();
            }}
            onSubmit={(reason) => {
              setAsked(null);
              download.mutate(reason);
            }}
          />
        </Suspense>
      ),
  };
}

import { createContext, lazy, Suspense, useContext, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { useMutation } from '@tanstack/react-query';
import { Button } from '@fluentui/react-components';
import { ArrowDownload16Regular } from '@fluentui/react-icons';
import { LISTS, REASON_NEEDED } from '@pb/contracts';
import { ApiError } from '../api/client.js';
import { describeActionError } from '../app/mutations.js';
import { lowerFirst } from '../lib/format.js';
import type { TableFile } from '../lib/table-file.js';
import { takeAway } from '../lib/take-away.js';
import type { TableRecord } from '../lib/take-away.js';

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

const RecordOfTables = createContext<TableRecord | null>(null);

/** The record whose page the tables inside are on: their files say which it was. */
export function TablesOf({ id, name, children }: TableRecord & { children: ReactNode }): ReactNode {
  return <RecordOfTables value={{ id, name }}>{children}</RecordOfTables>;
}

/**
 * The one button that takes something away, whatever it is. What came of it is said beside it,
 * which is where the person looks.
 */
export function DownloadButton<Rows>({
  title,
  label = 'Download',
  read,
  make,
}: {
  /** What is taken away, for whoever hears the button and does not see the table it stands over. */
  title: string;
  /** What the button says, where one stands beside another. */
  label?: string;
  read: () => Promise<Rows>;
  make: (rows: Rows, reason: string | undefined) => Promise<string>;
}): ReactNode {
  const { start, isMaking, said, question } = useDownload({ read, make });
  return (
    <span className="pb-download">
      <span aria-live="polite" className="pb-meta">
        {isMaking ? '' : said}
      </span>
      <Button
        size="small"
        appearance="subtle"
        icon={<ArrowDownload16Regular />}
        aria-label={`Download: ${title}`}
        disabledFocusable={isMaking}
        onClick={start}
      >
        {isMaking ? 'Making the file' : label}
      </Button>
      {question}
    </span>
  );
}

/**
 * Takes a table away as a workbook: every row under its filters, figures as figures, behind a
 * sheet that says what it is (decision 0041, D31).
 */
export function DownloadTable({ file }: { file: TableFile }): ReactNode {
  const record = useContext(RecordOfTables);
  return (
    <DownloadButton
      title={file.title ?? LISTS[file.list].title}
      read={file.read}
      make={(rows, reason) => takeAway(file, rows, record, reason)}
    />
  );
}

import { createContext, useContext } from 'react';
import type { ReactNode } from 'react';
import { Button } from '@fluentui/react-components';
import { ArrowDownload16Regular } from '@fluentui/react-icons';
import { LISTS } from '@pb/contracts';
import { useAmounts } from '../lib/amounts.js';
import type { TableFile } from '../lib/table-file.js';
import { takeAway } from '../lib/take-away.js';
import type { TableRecord } from '../lib/take-away.js';
import { useDownload } from './use-download.js';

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
  busy = false,
  read,
  make,
}: {
  /** What is taken away, for whoever hears the button and does not see the table it stands over. */
  title: string;
  /** What the button says, where one stands beside another. */
  label?: string;
  /** What is taken away is being replaced: the button waits for it. */
  busy?: boolean | undefined;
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
        disabledFocusable={busy || isMaking}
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
 * sheet that says what it is and which currency its amounts are in (decision 0041, D31).
 */
export function DownloadTable({
  file,
  busy,
}: {
  file: TableFile;
  busy?: boolean | undefined;
}): ReactNode {
  const record = useContext(RecordOfTables);
  const { currency } = useAmounts();
  return (
    <DownloadButton
      title={file.title ?? LISTS[file.list].title}
      busy={busy}
      read={() => file.read(currency)}
      make={(rows, reason) => takeAway(file, rows, { record, currency }, reason)}
    />
  );
}

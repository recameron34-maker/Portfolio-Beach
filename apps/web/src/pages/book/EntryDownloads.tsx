import type { ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { DownloadButton } from './DownloadButton.js';
import { downloadBlank, downloadInstructions } from './downloads.js';

/**
 * The two files for what a team does not keep in one: the workbook to fill in, and the page that
 * tells its own assistant how (decision 0041, D23). What came of a download is said by the page.
 */
export function EntryDownloads({
  onSaid,
}: {
  onSaid: (tone: 'good' | 'bad', words: string) => void;
}): ReactNode {
  const queryClient = useQueryClient();
  return (
    <>
      <DownloadButton
        label="Download the blank workbook"
        make={() => downloadBlank(queryClient)}
        onSaid={onSaid}
      />
      <DownloadButton
        label="Download the AI instructions"
        making="Making the page"
        make={downloadInstructions}
        onSaid={onSaid}
      />
    </>
  );
}

/** What the two are for, in one sentence. */
export const ENTRY_DOWNLOADS =
  "The blank workbook has a sheet for each kind of record. Fill it in by hand, or give it to your team's own AI with the instructions and your files.";

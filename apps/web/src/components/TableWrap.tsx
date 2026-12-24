import type { ComponentProps, ReactNode } from 'react';
import type { NoFile, TableFile } from '../lib/table-file.js';
import { DownloadTable } from './DownloadTable.js';
import { TableFrame } from './ui.js';

/**
 * A table of a page in its frame. Every table can be taken away (decision 0041, D31), so `file` has
 * to be said: the table's file, whose button stands at its foot; `above` when a page's main list
 * has it over the table, with its filters; or why the table has none. It stands apart from the
 * shared parts because it asks the portal something, which the earlier portal that takes those
 * parts must not (ChatGPT/hosting/bundles.mjs).
 */
export function TableWrap({
  file,
  ...frame
}: ComponentProps<typeof TableFrame> & {
  file: TableFile | 'above' | NoFile;
}): ReactNode {
  if (file === 'above' || 'none' in file) return <TableFrame {...frame} />;
  return (
    <>
      <TableFrame {...frame} />
      <div className="pb-table-foot">
        <DownloadTable file={file} busy={frame.busy} />
      </div>
    </>
  );
}

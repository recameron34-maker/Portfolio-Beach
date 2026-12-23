import type { ReactNode } from 'react';
import type { ViewPage } from '@pb/contracts';
import type { TableFile } from '../lib/table-file.js';
import { DownloadTable } from './DownloadTable.js';
import { KeepView, KeptViews } from './KeptViews.js';
import { Toolbar } from './ui.js';

/**
 * What stands over the main list of a page (decision 0041, D31): the views that are kept of it, its
 * search and filters, how many rows they leave and the file of those rows, in one place and one
 * order on every page.
 */
export function ListBar({
  children,
  count,
  view,
  views,
  file,
  busy,
  action,
  className,
}: {
  /** The search box and the filters. */
  children: ReactNode;
  /** How many rows there are, in words. */
  count?: ReactNode;
  /** What changes how the rows are drawn, and not which there are. */
  view?: ReactNode;
  /** The page whose views stand here: over the first bar of a page that has two. */
  views?: ViewPage | undefined;
  /** Null while there is no row to take away. */
  file: TableFile | null;
  /** The rows are still those of other filters (`isBehind`): nothing is made of them. */
  busy: boolean;
  /** The one thing a page starts from its list, last. */
  action?: ReactNode;
  className?: string | undefined;
}): ReactNode {
  return (
    <>
      {views === undefined ? null : <KeptViews page={views} />}
      <Toolbar
        className={className === undefined ? 'pb-list-bar' : `pb-list-bar ${className}`}
        end={
          <>
            {count === undefined ? null : <span className="pb-meta">{count}</span>}
            {view}
            {views === undefined ? null : <KeepView page={views} />}
            {file === null ? null : <DownloadTable file={file} busy={busy} />}
            {action}
          </>
        }
      >
        {children}
      </Toolbar>
    </>
  );
}

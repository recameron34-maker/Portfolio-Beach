import type { ReactNode } from 'react';
import { Link } from '@tanstack/react-router';
import type { BookKind } from '@pb/contracts';
import { useMay } from './may.js';
import { useNoneOnRecord } from './nothing-on-record.js';

/**
 * The way out of a page with nothing on it: the files the team keeps fill it. It is there for the
 * roles that add files, and not in the demo, which takes in nobody's.
 */
export function AddFilesLine({
  purpose = 'to fill this page',
  without = [],
}: {
  /** What the files are for, after "Add files". */
  purpose?: string;
  /**
   * The kinds the page is drawn from, when it can be empty with some of them on record (nothing
   * flagged, nothing realized): the line is there while there is none of them.
   */
  without?: readonly BookKind[];
}): ReactNode {
  const mayRead = useMay('read');
  const { isNone } = useNoneOnRecord(without, mayRead);
  if (!mayRead || !isNone) return null;
  return (
    <p className="pb-meta">
      <Link to="/data/add">Add files</Link> {purpose} from the workbooks your team keeps.
    </p>
  );
}

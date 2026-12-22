import type { ReactNode } from 'react';

/** How the keyboard goes through a list of rows (useRowKeys), seen while the focus is on one. */
export function RowKeysHint(): ReactNode {
  return (
    <p className="pb-book-keys">
      <span>Arrow keys go from row to row</span>
    </p>
  );
}

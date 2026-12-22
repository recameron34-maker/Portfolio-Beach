import type { ReactNode } from 'react';
import { Link } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import { previewMode } from '../../app/env.js';
import { meQuery } from '../../app/queries.js';
import { canUse } from './book.js';

/**
 * The way out of a page with nothing on it: the files the team keeps fill it. It is there for the
 * roles that add files, and not in the demo, which takes in nobody's.
 */
export function AddFilesLine(): ReactNode {
  const me = useQuery(meQuery);
  if (previewMode || !canUse(me.data?.roles ?? [], 'read')) return null;
  return (
    <p className="pb-meta">
      <Link to="/data/add">Add files</Link> to fill this page from the workbooks your team keeps.
    </p>
  );
}

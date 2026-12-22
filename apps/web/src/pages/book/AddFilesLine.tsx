import type { ReactNode } from 'react';
import { Link } from '@tanstack/react-router';
import { useMay } from './may.js';

/**
 * The way out of a page with nothing on it: the files the team keeps fill it. It is there for the
 * roles that add files, and not in the demo, which takes in nobody's.
 */
export function AddFilesLine(): ReactNode {
  const mayRead = useMay('read');
  if (!mayRead) return null;
  return (
    <p className="pb-meta">
      <Link to="/data/add">Add files</Link> to fill this page from the workbooks your team keeps.
    </p>
  );
}

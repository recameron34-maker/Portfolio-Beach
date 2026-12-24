import type { ReactNode } from 'react';
import { Link } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import { Notice } from '../../components/ui.js';
import { plural } from '../../lib/format.js';
import { takenInQuery } from './api.js';
import type { TakenInFile } from './api.js';
import { count, undecided } from './book.js';
import { useMay } from './may.js';

/** Rows of a file that are not in the book, unless the file itself was taken back or set aside. */
const waits = ({ counts, outcome }: TakenInFile): boolean =>
  outcome === undefined && counts.flagged + undecided(counts) > 0;

/** How many rows wait and for what: an answer, or somebody who adds them. */
function rowsWords({ counts, fileName }: TakenInFile): string {
  const { flagged } = counts;
  const ready = undecided(counts);
  const rows = (n: number): string => `${count(n)} ${n === 1 ? 'row' : 'rows'} of ${fileName}`;
  return flagged > 0
    ? `${rows(flagged)} ${flagged === 1 ? 'waits' : 'wait'} for an answer. `
    : `${rows(ready)} ${ready === 1 ? 'is' : 'are'} not in the book until someone adds ${ready === 1 ? 'it' : 'them'}. `;
}

/**
 * Over Home (decision 0041, D52): the rows of a file that did not go into the book with the others.
 * A person who has just added a large file starts here, and nothing else on the page would say it.
 */
export function RowsWaiting(): ReactNode {
  const mayList = useMay('list');
  const files = useQuery({ ...takenInQuery, enabled: mayList });
  const waiting = (files.data?.items ?? []).filter(waits);
  const [first] = waiting;
  if (!mayList || first === undefined) return null;
  const others = waiting.length - 1;
  return (
    <Notice tone="watch" testId="rows-waiting">
      {rowsWords(first)}
      <Link to="/data/files/$id" params={{ id: first.id }}>
        Open the file
      </Link>
      {others === 0 ? null : (
        <>
          {'. '}
          {plural(others, 'more file')} {others === 1 ? 'has' : 'have'} rows that wait:{' '}
          <Link to="/data/add">see all</Link>
        </>
      )}
    </Notice>
  );
}

import type { MouseEvent, ReactNode } from 'react';
import { Link } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import type { BookKind } from '@pb/contracts';
import { Notice } from '../../components/ui.js';
import { doublesQuery } from './api.js';
import { count } from './book.js';
import { isDoubleKind, likelyWords } from './doubles.js';
import { useMay } from './may.js';

/** Over the kinds of record: what waits to be joined, and what looks like one record twice. */
export function DoublesLine(): ReactNode {
  const mayLook = useMay('doubles');
  const listed = useQuery({ ...doublesQuery, enabled: mayLook }).data;
  if (!mayLook) return null;
  const waits = listed?.waiting.length ?? 0;
  const likely = listed?.likelyInAll ?? 0;
  if (waits + likely === 0)
    return (
      <p className="pb-meta" data-testid="doubles-line">
        The same one twice? <Link to="/data/doubles">Join two records that are one</Link>
      </p>
    );
  return (
    <Notice tone="watch" testId="doubles-line">
      {waits === 0
        ? ''
        : `${count(waits)} ${waits === 1 ? 'request' : 'requests'} to join two records or part them ${waits === 1 ? 'waits' : 'wait'} for a decision. `}
      {likely === 0 ? '' : `${likelyWords(likely)} `}
      <Link to="/data/doubles">Look at them</Link>
    </Notice>
  );
}

/** From the panel of a record to its double. Nothing for a kind that is never joined. */
export function ToDoubles({
  kind,
  recordId,
  mayClose,
}: {
  kind: BookKind;
  recordId: string;
  /** Asked before the link leaves the page: false keeps the person where they are. */
  mayClose?: (() => boolean) | undefined;
}): ReactNode {
  const mayJoin = useMay('join');
  if (!mayJoin || !isDoubleKind(kind)) return null;
  return (
    <Link
      to="/data/doubles"
      search={{ kind, record: recordId }}
      onClick={(event: MouseEvent) => {
        // What is typed in the panel goes with the page, but for a new tab.
        const isNewTab = event.ctrlKey || event.metaKey || event.shiftKey;
        if (!isNewTab && mayClose?.() === false) event.preventDefault();
      }}
    >
      Entered twice?
    </Link>
  );
}

import type { MouseEvent, ReactNode } from 'react';
import { Link } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import { Button } from '@fluentui/react-components';
import type { BookKind, BookOrigin } from '@pb/contracts';
import { Subhead } from '../../components/ui.js';
import { originsQuery } from './api.js';
import { useMay } from './may.js';
import { goTo } from './row-views.js';
import { originTakeBackWords, originWords } from './take-back.js';

const ORIGINS_ID = 'record-origins';

function useOrigins(kind: BookKind, recordId: string): readonly BookOrigin[] {
  const mayOpen = useMay('open');
  return useQuery({ ...originsQuery(kind, recordId), enabled: mayOpen }).data?.items ?? [];
}

/** The way to them from the top of the panel: under a long form nobody would look for them. */
export function ToOrigins({ kind, recordId }: { kind: BookKind; recordId: string }): ReactNode {
  const mayTakeBack = useMay('takeBack');
  return useOrigins(kind, recordId).length === 0 ? null : (
    <Button
      appearance="subtle"
      size="small"
      onClick={() => goTo(document.getElementById(ORIGINS_ID))}
    >
      {mayTakeBack ? 'Take it back' : 'Where it came from'}
    </Button>
  );
}

/**
 * Where a record came from (decision 0041 D39): each file and form that added or changed it, the
 * newest first. What one of them wrote is taken back on its own page, which this leads to: a form
 * wrote this one record, a file is taken back with everything it wrote.
 */
export function Origins({
  kind,
  recordId,
  mayClose,
}: {
  kind: BookKind;
  recordId: string;
  /** Asked before a link leaves the page: false keeps the person where they are. */
  mayClose?: (() => boolean) | undefined;
}): ReactNode {
  const mayTakeBack = useMay('takeBack');
  const items = useOrigins(kind, recordId);
  if (items.length === 0) return null;
  const leave = (event: MouseEvent): void => {
    // What is typed in the panel goes with the page, but for a new tab.
    const isNewTab = event.ctrlKey || event.metaKey || event.shiftKey;
    if (!isNewTab && mayClose?.() === false) event.preventDefault();
  };
  const line = (one: BookOrigin): ReactNode => (
    <li key={one.fileId} className="pb-marker-row">
      <Link to="/data/files/$id" params={{ id: one.fileId }} onClick={leave}>
        {originWords(one)}
      </Link>
      {mayTakeBack ? (
        <Link
          to="/data/files/$id"
          params={{ id: one.fileId }}
          search={{ takeBack: true }}
          onClick={leave}
        >
          {originTakeBackWords(one)}
        </Link>
      ) : null}
    </li>
  );
  return (
    <div id={ORIGINS_ID} tabIndex={-1} className="pb-book-origins" data-testid="origins">
      <Subhead>Where it came from</Subhead>
      <ul className="pb-item-list" aria-label="Where it came from">
        {items.map(line)}
      </ul>
    </div>
  );
}

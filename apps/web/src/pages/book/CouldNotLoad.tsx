import type { ReactNode } from 'react';
import type { UseQueryResult } from '@tanstack/react-query';
import { Button } from '@fluentui/react-components';
import type { Principal } from '@pb/contracts';
import { Notice, PageSkeleton } from '../../components/ui.js';
import { UnavailableState } from '../../components/UnavailableState.js';
import { isUnavailable } from '../../lib/unavailable.js';
import type { UnavailableReason } from '../../lib/unavailable.js';

/**
 * In place of what could not be loaded, with the way to ask for it again: loading the whole page
 * again would let go of the files that wait on Add files.
 */
export function CouldNotLoad({
  query,
  subject,
  inline = false,
  forbidden,
}: {
  query: { error: unknown; isFetching: boolean; refetch: () => unknown };
  subject: string;
  /** In a section beside others, and not in place of a page. */
  inline?: boolean;
  forbidden?: UnavailableReason;
}): ReactNode {
  return (
    <>
      <UnavailableState
        error={query.error}
        subject={subject}
        inline={inline}
        forbidden={forbidden}
      />
      {isUnavailable(query.error) ? null : (
        <p>
          <Button disabledFocusable={query.isFetching} onClick={() => query.refetch()}>
            {query.isFetching ? 'Trying again' : 'Try again'}
          </Button>
        </p>
      )}
    </>
  );
}

/** Over what was loaded once and could not be loaded again: what may be out of date in it. */
export function MayBeBehind({
  onAgain,
  children,
}: {
  onAgain: () => void;
  children: ReactNode;
}): ReactNode {
  return (
    <Notice tone="watch" testId="may-be-behind">
      {children}{' '}
      <button type="button" className="pb-btn-quiet pb-notice-action" onClick={onAgain}>
        Try again
      </button>
    </Notice>
  );
}

/**
 * A page of the book until it is known who is signed in. That decides what the page offers, so
 * when the portal does not say, the page says so and refuses nobody.
 */
export function UntilKnown({
  me,
  rows,
}: {
  me: UseQueryResult<Principal>;
  rows: number;
}): ReactNode {
  return me.isPending ? (
    <PageSkeleton rows={rows} />
  ) : (
    <CouldNotLoad query={me} subject="This page" />
  );
}

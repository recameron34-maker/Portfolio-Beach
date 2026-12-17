import { Suspense, use } from 'react';
import type { ReactNode } from 'react';
import { EmptyState, PageHeader, PageSkeleton } from '../../components/ui.js';
import type { LivePage } from './live.js';
import { TeamHoldingsPage } from './TeamHoldings.js';

/*
 * The live Team holdings page (decision 0034, slice A6): the page of the portal (TeamHoldings.tsx)
 * on a page of its own, once live.ts has read the configuration and started the sign-in; or, when
 * it stopped first, the reason in a sentence and nothing to sign in to.
 */

function Started({ start }: { start: Promise<LivePage> }): ReactNode {
  const page = use(start);
  if (page.status === 'stopped')
    return (
      <>
        <PageHeader title="Team holdings" testId="team-holdings" />
        <EmptyState title="Nothing is read" detail={page.sentence} testId="team-holdings-stopped" />
      </>
    );
  return <TeamHoldingsPage environment={page.environment} notice={page.notice} />;
}

export function TeamHoldingsLivePage({ start }: { start: Promise<LivePage> }): ReactNode {
  return (
    <main id="main" className="pb-main pb-live-page">
      <Suspense fallback={<PageSkeleton />}>
        <Started start={start} />
      </Suspense>
    </main>
  );
}
